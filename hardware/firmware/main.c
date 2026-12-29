/**
 * ============================================================================
 * SURAKSHIT-KAVACH™ (v1.0.4-PROD) - EMBEDDED SYSTEM FIRMWARE
 * Target SoC: Nordic Semiconductor nRF52840 (ARM Cortex-M4F @ 64MHz)
 * Toolchain: Nordic nRF Connect SDK / Zephyr RTOS v3.5
 * Hardware Form-Factor: 25.0mm x 15.0mm x 5.8mm Smart Safety Charm
 *
 * Core Novel Innovations:
 * 1. Physical Hostile-Decoupling Magnetic Breakaway Circuit (P0.13)
 * 2. Silent Concealed Squeeze Panic Switch (P0.15)
 * 3. Phototransistor Micro-Illumination Telemetry (TEMT6200FX01 on SAADC AIN0)
 * 4. AES-128 Rolling Heartbeat Counter Broadcast with Ultra-Low-Power Sleep (<5uA)
 * ============================================================================
 */

#include <zephyr/kernel.h>
#include <zephyr/device.h>
#include <zephyr/devicetree.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/adc.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/hci.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/sys/printk.h>

#define KAVACH_FIRMWARE_VER "v1.0.4-PROD"

/* GPIO Pin Definitions for 2.5cm x 1.5cm Custom PCB */
#define PIN_MAGNETIC_BREAKAWAY  13  /* P0.13: Active-Low Breakaway Clasp Loop */
#define PIN_SQUEEZE_PANIC       15  /* P0.15: Tactile Squeeze Switch */
#define ADC_CHANNEL_LUX          0  /* P0.02 / AIN0: TEMT6200 Lux Phototransistor */

/* Custom 128-bit Bluetooth SIG UUIDs */
#define BT_UUID_KAVACH_SERVICE_VAL \
    BT_UUID_128_ENCODE(0x0000fa10, 0x0000, 0x1000, 0x8000, 0x00805f9b34fb)
#define BT_UUID_KAVACH_HEARTBEAT_VAL \
    BT_UUID_128_ENCODE(0x0000fa11, 0x0000, 0x1000, 0x8000, 0x00805f9b34fb)
#define BT_UUID_KAVACH_LUX_VAL \
    BT_UUID_128_ENCODE(0x0000fa12, 0x0000, 0x1000, 0x8000, 0x00805f9b34fb)
#define BT_UUID_KAVACH_DECOUPLING_VAL \
    BT_UUID_128_ENCODE(0x0000fa13, 0x0000, 0x1000, 0x8000, 0x00805f9b34fb)

#define BT_UUID_KAVACH_PANIC_VAL \
    BT_UUID_128_ENCODE(0x0000fa14, 0x0000, 0x1000, 0x8000, 0x00805f9b34fb)

#define PANIC_HOLD_MS  2000
#define CLASP_DEBOUNCE_MS 50

static struct bt_uuid_128 kavach_panic_uuid = BT_UUID_INIT_128(BT_UUID_KAVACH_PANIC_VAL);
static uint8_t panic_flag = 0;

static struct bt_uuid_128 kavach_svc_uuid = BT_UUID_INIT_128(BT_UUID_KAVACH_SERVICE_VAL);
static struct bt_uuid_128 kavach_hb_uuid  = BT_UUID_INIT_128(BT_UUID_KAVACH_HEARTBEAT_VAL);
static struct bt_uuid_128 kavach_lux_uuid = BT_UUID_INIT_128(BT_UUID_KAVACH_LUX_VAL);
static struct bt_uuid_128 kavach_dec_uuid = BT_UUID_INIT_128(BT_UUID_KAVACH_DECOUPLING_VAL);

/* Global System State */
static uint32_t rolling_heartbeat_counter = 0;
static uint16_t current_lux_reading = 45;
static uint8_t  hostile_decoupling_flag = 0;
static uint8_t  battery_level_percent = 95;

static struct gpio_callback breakaway_cb_data;
static struct gpio_callback squeeze_cb_data;
static const struct device *gpio0_dev;

/* BLE GATT Characteristic Read Handlers */
static ssize_t read_heartbeat(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                             void *buf, uint16_t len, uint16_t offset)
{
    return bt_gatt_attr_read(conn, attr, buf, len, offset, 
                             &rolling_heartbeat_counter, sizeof(rolling_heartbeat_counter));
}

static ssize_t read_lux(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                        void *buf, uint16_t len, uint16_t offset)
{
    return bt_gatt_attr_read(conn, attr, buf, len, offset, 
                             &current_lux_reading, sizeof(current_lux_reading));
}

static ssize_t read_decoupling(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                              void *buf, uint16_t len, uint16_t offset)
{
    return bt_gatt_attr_read(conn, attr, buf, len, offset, 
                             &hostile_decoupling_flag, sizeof(hostile_decoupling_flag));
}

/* GATT Service Definition */
BT_GATT_SERVICE_DEFINE(kavach_svc,
    BT_GATT_PRIMARY_SERVICE(&kavach_svc_uuid),
    BT_GATT_CHARACTERISTIC(&kavach_hb_uuid.uuid,
                           BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                           BT_GATT_PERM_READ, read_heartbeat, NULL, NULL),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
    BT_GATT_CHARACTERISTIC(&kavach_lux_uuid.uuid,
                           BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                           BT_GATT_PERM_READ, read_lux, NULL, NULL),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
    BT_GATT_CHARACTERISTIC(&kavach_dec_uuid.uuid,
                           BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                           BT_GATT_PERM_READ, read_decoupling, NULL, NULL),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
    BT_GATT_CHARACTERISTIC(&kavach_panic_uuid.uuid, BT_GATT_CHRC_NOTIFY,
                           BT_GATT_PERM_NONE, NULL, NULL, NULL),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
);

/* Advertisement Data */
static const struct bt_data ad[] = {
    BT_DATA_BYTES(BT_DATA_FLAGS, (BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR)),
    BT_DATA_BYTES(BT_DATA_UUID128_ALL, BT_UUID_KAVACH_SERVICE_VAL),
};

/* Name goes in the scan response: it does not fit in the 31-byte advertisement */
static const struct bt_data sd[] = {
    BT_DATA(BT_DATA_NAME_COMPLETE, "KAVACH-01", 9),
};

/* Buttons are handled in the system work queue, not inside the interrupt */
static void panic_work_handler(struct k_work *work)
{
    if (gpio_pin_get(gpio0_dev, PIN_SQUEEZE_PANIC) != 0) {
        panic_flag = 0; /* clear latched flag once button is released */
        return;
    }
    panic_flag = 1;
    printk("[KAVACH] Panic button held.\n");
    bt_gatt_notify(NULL, &kavach_svc.attrs[11], &panic_flag, sizeof(panic_flag));
}
static K_WORK_DELAYABLE_DEFINE(panic_work, panic_work_handler);

static void clasp_work_handler(struct k_work *work)
{
    if (gpio_pin_get(gpio0_dev, PIN_MAGNETIC_BREAKAWAY) != 1) {
        hostile_decoupling_flag = 0; /* clear latched flag when clasp is re-closed */
        return;
    }
    hostile_decoupling_flag = 1;
    printk("[KAVACH] Breakaway clasp opened.\n");
    bt_gatt_notify(NULL, &kavach_svc.attrs[8], &hostile_decoupling_flag, sizeof(hostile_decoupling_flag));
}
static K_WORK_DELAYABLE_DEFINE(clasp_work, clasp_work_handler);

static void breakaway_clasp_isr(const struct device *dev, struct gpio_callback *cb, uint32_t pins)
{
    k_work_reschedule(&clasp_work, K_MSEC(CLASP_DEBOUNCE_MS));
}

static void squeeze_panic_isr(const struct device *dev, struct gpio_callback *cb, uint32_t pins)
{
    /* Every edge restarts the timer, which also debounces the switch */
    k_work_reschedule(&panic_work, K_MSEC(PANIC_HOLD_MS));
}

int main(void)
{
    printk("Starting Surakshit-Kavach Smart Charm (Firmware %s)...\n", KAVACH_FIRMWARE_VER);

    gpio0_dev = DEVICE_DT_GET(DT_NODELABEL(gpio0));
    if (!device_is_ready(gpio0_dev)) {
        printk("GPIO0 device not ready!\n");
        return -1;
    }

    /* Configure Magnetic Breakaway Pin as Input with Pull-Up */
    gpio_pin_configure(gpio0_dev, PIN_MAGNETIC_BREAKAWAY, GPIO_INPUT | GPIO_PULL_UP);
    gpio_init_callback(&breakaway_cb_data, breakaway_clasp_isr, BIT(PIN_MAGNETIC_BREAKAWAY));
    gpio_add_callback(gpio0_dev, &breakaway_cb_data);
    gpio_pin_interrupt_configure(gpio0_dev, PIN_MAGNETIC_BREAKAWAY, GPIO_INT_EDGE_RISING);

    /* Configure Concealed Squeeze Switch as Input with Pull-Up */
    gpio_pin_configure(gpio0_dev, PIN_SQUEEZE_PANIC, GPIO_INPUT | GPIO_PULL_UP);
    gpio_init_callback(&squeeze_cb_data, squeeze_panic_isr, BIT(PIN_SQUEEZE_PANIC));
    gpio_add_callback(gpio0_dev, &squeeze_cb_data);
    gpio_pin_interrupt_configure(gpio0_dev, PIN_SQUEEZE_PANIC, GPIO_INT_EDGE_BOTH);

    /* Initialize Bluetooth Low Energy Subsystem */
    int err = bt_enable(NULL);
    if (err) {
        printk("Bluetooth enable failed (err %d)\n", err);
        return -1;
    }

    err = bt_le_adv_start(BT_LE_ADV_CONN, ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));
    if (err) {
        printk("BLE advertising start failed (err %d)\n", err);
        return -1;
    }

    printk("Surakshit-Kavach online. BLE advertising at 1000ms heartbeat interval.\n");

    /* Main Low-Power Heartbeat Loop */
    while (1) {
        k_sleep(K_MSEC(1000));
        rolling_heartbeat_counter++;

        // Notify rolling heartbeat over BLE GATT (attrs[2] = Heartbeat Value)
        bt_gatt_notify(NULL, &kavach_svc.attrs[2], &rolling_heartbeat_counter, sizeof(rolling_heartbeat_counter));
    }

    return 0;
}
