// =============================================================================
// Lantern Jugnu — Concept Enclosure (Option A: 52.0 x 36.0 x 15.0 mm)
// =============================================================================
// STATUS: CONCEPT MODEL — NOT A BUILT, PRINTED, OR TESTED DEVICE.
// WARNING: Not waterproof / not IP-rated. Not for final manufacturing until
//          real components (XIAO nRF52840, LiPo 302030, VEML7700, 6x6 switch,
//          1027 coin motor, piezo) are measured with calipers.
//
// Coordinate frame (mm):
//   X: 0..52.0  (left = USB-C opening, right = keyring loop)
//   Y: 0..36.0  (front/bottom..rear/top)
//   Z: 0..15.0  (outer bottom/back = 0, outer lid top = 15.0)
//
// Do NOT reuse older files in hardware/ — this is a separate concept design.
// =============================================================================

$fn = 48;

// --- Display / export toggles ---
SHOW_BASE   = true;
SHOW_SHELF  = true;
SHOW_LID    = true;
SHOW_PARTS  = true;   // Set false when exporting STL for 3D printing
EXPLODE_Z   = 0;      // Try 18 for exploded preview

// --- Primary shell dimensions (mm) ---
SHELL_L     = 52.0;
SHELL_W     = 36.0;
SHELL_H     = 15.0;
WALL        = 1.6;
FLOOR       = 1.6;
LID_T       = 1.6;
CORNER_R    = 4.0;
SPLIT_Z     = SHELL_H - LID_T; // 13.4 mm

// Derived inner cavity
CAVITY_L    = SHELL_L - 2 * WALL; // 48.8 mm
CAVITY_W    = SHELL_W - 2 * WALL; // 32.8 mm
CAVITY_H    = SPLIT_Z - FLOOR;    // 11.8 mm

// --- Lid inner lip ---
LIP_T       = 1.2;
LIP_H       = 1.8;
LIP_CLEAR   = 0.2;
LIP_INSET   = WALL + LIP_CLEAR;   // 1.8 mm

// --- Rigid internal shelf (keeps push button & board pressure off LiPo) ---
SHELF_Z     = 5.4;
SHELF_T     = 1.2;                // Top of shelf = 6.6 mm
RIB_T       = 1.6;
MOTOR_RIB_X = 12.4;               // Rib between coin motor and LiPo (x: 12.4..14.0)

// --- External keyring loop (right wall, +X) ---
KEYRING_L      = 8.0;
KEYRING_W      = 10.0;
KEYRING_H      = 3.2;
KEYRING_HOLE_R = 2.6;

// --- External bag-strap clip (rear face, -Z) ---
CLIP_L      = 26.0;
CLIP_W      = 12.0;
CLIP_H      = 4.5;
CLIP_T      = 1.8;
CLIP_X      = (SHELL_L - CLIP_L) / 2; // 13.0
CLIP_Y      = (SHELL_W - CLIP_W) / 2; // 12.0

// --- LiPo 302030 (estimate: 30x20x3 + 2mm protection PCB/wire allowance) ---
LIPO_L      = 32.0;
LIPO_W      = 20.0;
LIPO_H      = 3.0;
LIPO_X      = 14.0;
LIPO_Y      = 8.0;
LIPO_Z      = FLOOR; // 1.6

// --- Coin vibration motor (1027: Ø10.0 x 2.7 mm) ---
MOTOR_D     = 10.0;
MOTOR_H     = 2.7;
MOTOR_CX    = 7.4;
MOTOR_CY    = 18.0;
MOTOR_Z     = FLOOR; // 1.6

// --- Seeed XIAO nRF52840 (21.0 x 17.8 x ~4.5 mm incl. USB-C) ---
XIAO_L      = 21.0;
XIAO_W      = 17.8;
XIAO_PCB_T  = 1.2;
XIAO_H      = 4.5;
XIAO_X      = WALL;               // 1.6 (flush to left USB-C wall)
XIAO_Y      = (SHELL_W - XIAO_W) / 2; // 9.1
XIAO_Z      = SHELF_Z + SHELF_T;  // 6.6

// USB-C cutout through left wall (x = 0)
USBC_OPEN_W = 9.6;
USBC_OPEN_H = 4.0;
USBC_OPEN_Z = 7.4;                // Bottom of slot; top = 11.4 (2.0 mm below split)

// --- Motor driver carrier (SOT-23 + SOD-123, illustrative) ---
DRV_L       = 10.0;
DRV_W       = 6.0;
DRV_H       = 2.0;
DRV_X       = 24.0;
DRV_Y       = 2.5;
DRV_Z       = SHELF_Z + SHELF_T;  // 6.6

// --- 6x6 tactile push button + red cap (on rigid shelf) ---
BTN_BODY_L  = 6.0;
BTN_BODY_W  = 6.0;
BTN_BODY_H  = 4.3;
BTN_X       = 31.0;
BTN_Y       = 18.5;
BTN_Z       = SHELF_Z + SHELF_T;  // 6.6
BTN_CX      = BTN_X + BTN_BODY_L / 2; // 34.0
BTN_CY      = BTN_Y + BTN_BODY_W / 2; // 21.5
BTN_CAP_D   = 6.5;
BTN_CAP_TOP = 16.0;               // Protrudes 1.0 mm above lid
BTN_HOLE_D  = 7.5;
GUARD_OD    = 13.0;
GUARD_ID    = 9.2;
GUARD_H     = 1.8;                // Guard rim top = 16.8 mm

// --- Passive piezo siren (Ø12.0 x 3.0 mm) + 7 sound holes ---
PIEZO_D     = 12.0;
PIEZO_H     = 3.0;
PIEZO_CX    = 43.0;
PIEZO_CY    = 8.5;
PIEZO_Z     = 10.2;
SOUND_HOLE_D = 1.4;
SOUND_RING_R = 3.4;

// --- VEML7700 bare IC (6.8 x 2.35 x 3.0) on tiny 10 x 6 carrier + opaque baffle ---
SENS_L      = 10.0;
SENS_W      = 6.0;
SENS_H      = 3.0;
SENS_X      = 24.0;
SENS_Y      = 27.5;
SENS_Z      = 10.2;
SENS_WIN_L  = 8.0;
SENS_WIN_W  = 5.0;
BAFFLE_T    = 1.2;

// --- Bright alert LED (off while measuring) ---
LED_D       = 5.0;
LED_H       = 5.5;
LED_CX      = 27.0;
LED_CY      = 6.0;
LED_Z       = 10.0;
LED_HOLE_D  = 5.4;

// =============================================================================
// Modules
// =============================================================================
module rounded_box(l, w, h, r) {
    hull() {
        for (px = [r, l - r], py = [r, w - r]) {
            translate([px, py, 0]) cylinder(r = r, h = h);
        }
    }
}

module base_shell() {
    difference() {
        union() {
            // Outer shell body to split line
            rounded_box(SHELL_L, SHELL_W, SPLIT_Z, CORNER_R);

            // Keyring loop on +X wall
            translate([SHELL_L - 1, SHELL_W / 2 - KEYRING_W / 2, 0])
                rounded_box(KEYRING_L + 1, KEYRING_W, KEYRING_H, KEYRING_W / 2);

            // Bag-strap clip on rear (-Z)
            translate([CLIP_X, CLIP_Y, -CLIP_H]) {
                cube([CLIP_L, CLIP_W, CLIP_T]);           // Back bar
                cube([CLIP_T + 1.0, CLIP_W, CLIP_H]);     // Anchor pillar
            }
        }

        // Main inner cavity
        translate([WALL, WALL, FLOOR])
            rounded_box(CAVITY_L, CAVITY_W, SPLIT_Z, max(1.0, CORNER_R - WALL));

        // USB-C opening through left wall (x = 0)
        translate([-0.5, SHELL_W / 2 - USBC_OPEN_W / 2, USBC_OPEN_Z])
            cube([WALL + 1.0, USBC_OPEN_W, USBC_OPEN_H]);

        // Keyring hole
        translate([SHELL_L + KEYRING_L / 2, SHELL_W / 2, -0.5])
            cylinder(r = KEYRING_HOLE_R, h = KEYRING_H + 1.0);
    }

    // Internal rib separating coin motor from LiPo pouch
    translate([MOTOR_RIB_X, WALL + 2.0, FLOOR])
        cube([RIB_T, CAVITY_W - 4.0, SHELF_Z - FLOOR]);

    // Side shelf support ledges along front/rear walls
    translate([WALL, WALL, FLOOR])
        cube([CAVITY_L, 1.4, SHELF_Z - FLOOR]);
    translate([WALL, SHELL_W - WALL - 1.4, FLOOR])
        cube([CAVITY_L, 1.4, SHELF_Z - FLOOR]);
}

module internal_shelf() {
    difference() {
        translate([WALL, WALL, SHELF_Z])
            rounded_box(CAVITY_L, CAVITY_W, SHELF_T, max(1.0, CORNER_R - WALL));
        // Wire pass-through slot at right end (+X) for battery & motor leads
        translate([SHELL_L - WALL - 3.6, 12.0, SHELF_Z - 0.5])
            cube([2.6, 12.0, SHELF_T + 1.0]);
    }

    // Opaque optical baffle around VEML7700 chamber (prevents internal LED leak)
    difference() {
        translate([SENS_X - BAFFLE_T, SENS_Y - BAFFLE_T, SHELF_Z + SHELF_T])
            cube([SENS_L + 2 * BAFFLE_T, SENS_W + 2 * BAFFLE_T, SPLIT_Z - (SHELF_Z + SHELF_T)]);
        translate([SENS_X, SENS_Y, SHELF_Z + SHELF_T - 0.1])
            cube([SENS_L, SENS_W, SPLIT_Z]);
    }
}

module lid() {
    difference() {
        union() {
            // Outer lid plate
            translate([0, 0, SPLIT_Z])
                rounded_box(SHELL_L, SHELL_W, LID_T, CORNER_R);

            // Inner perimeter lip (notched cleanly over USB-C and sensor baffle)
            difference() {
                translate([LIP_INSET, LIP_INSET, SPLIT_Z - LIP_H])
                    rounded_box(SHELL_L - 2 * LIP_INSET, SHELL_W - 2 * LIP_INSET, LIP_H, max(1.0, CORNER_R - LIP_INSET));
                translate([LIP_INSET + LIP_T, LIP_INSET + LIP_T, SPLIT_Z - LIP_H - 0.5])
                    rounded_box(SHELL_L - 2 * (LIP_INSET + LIP_T), SHELL_W - 2 * (LIP_INSET + LIP_T), LIP_H + 1.0, 1.0);
                // Notch above USB-C port
                translate([0, SHELL_W / 2 - USBC_OPEN_W / 2 - 1.0, SPLIT_Z - LIP_H - 0.5])
                    cube([WALL + LIP_T + 2.0, USBC_OPEN_W + 2.0, LIP_H + 1.0]);
                // Notch over rear sensor baffle wall
                translate([SENS_X - BAFFLE_T - 0.5, SHELL_W - LIP_INSET - LIP_T - 1.5, SPLIT_Z - LIP_H - 0.5])
                    cube([SENS_L + 2 * BAFFLE_T + 1.0, LIP_T + 2.5, LIP_H + 1.0]);
            }

            // Button guard ring (reduces accidental strap presses)
            translate([BTN_CX, BTN_CY, SHELL_H])
                difference() {
                    cylinder(d = GUARD_OD, h = GUARD_H);
                    translate([0, 0, -0.1]) cylinder(d = GUARD_ID, h = GUARD_H + 0.2);
                }
        }

        // Button cap opening
        translate([BTN_CX, BTN_CY, SPLIT_Z - 0.5])
            cylinder(d = BTN_HOLE_D, h = LID_T + 1.0);

        // Dedicated clear ambient-light sensor window
        translate([SENS_X + (SENS_L - SENS_WIN_L) / 2, SENS_Y + (SENS_W - SENS_WIN_W) / 2, SPLIT_Z - 0.5])
            cube([SENS_WIN_L, SENS_WIN_W, LID_T + 1.0]);

        // 7 piezo siren sound holes
        translate([PIEZO_CX, PIEZO_CY, SPLIT_Z - 0.5])
            cylinder(d = SOUND_HOLE_D, h = LID_T + 1.0);
        for (i = [0 : 5]) {
            ang = i * 60;
            translate([PIEZO_CX + SOUND_RING_R * cos(ang), PIEZO_CY + SOUND_RING_R * sin(ang), SPLIT_Z - 0.5])
                cylinder(d = SOUND_HOLE_D, h = LID_T + 1.0);
        }

        // Alert LED lens opening
        translate([LED_CX, LED_CY, SPLIT_Z - 0.5])
            cylinder(d = LED_HOLE_D, h = LID_T + 1.0);
    }
}

module internal_parts_reference() {
    // LiPo 302030 (estimate)
    color("silver") translate([LIPO_X, LIPO_Y, LIPO_Z]) cube([LIPO_L, LIPO_W, LIPO_H]);
    // 1027 coin vibration motor
    color("dimgray") translate([MOTOR_CX, MOTOR_CY, MOTOR_Z]) cylinder(d = MOTOR_D, h = MOTOR_H);
    // Seeed XIAO nRF52840
    color("darkgreen") translate([XIAO_X, XIAO_Y, XIAO_Z]) cube([XIAO_L, XIAO_W, XIAO_PCB_T]);
    color("lightgray") translate([XIAO_X, SHELL_W / 2 - 3.65, XIAO_Z + XIAO_PCB_T]) cube([7.3, 7.3, 3.2]);
    // Driver carrier (illustrative)
    color("teal") translate([DRV_X, DRV_Y, DRV_Z]) cube([DRV_L, DRV_W, DRV_H]);
    // 6x6 tactile switch + red cap
    color("darkslategray") translate([BTN_X, BTN_Y, BTN_Z]) cube([BTN_BODY_L, BTN_BODY_W, BTN_BODY_H]);
    color("crimson") translate([BTN_CX, BTN_CY, BTN_Z + BTN_BODY_H]) cylinder(d = BTN_CAP_D, h = BTN_CAP_TOP - (BTN_Z + BTN_BODY_H));
    // Piezo siren
    color("orange") translate([PIEZO_CX, PIEZO_CY, PIEZO_Z]) cylinder(d = PIEZO_D, h = PIEZO_H);
    // VEML7700 bare IC carrier
    color("purple") translate([SENS_X, SENS_Y, SENS_Z]) cube([SENS_L, SENS_W, SENS_H]);
    // Alert LED
    color("yellow") translate([LED_CX, LED_CY, LED_Z]) cylinder(d = LED_D, h = LED_H);
}

// =============================================================================
// Assembly
// =============================================================================
if (SHOW_BASE)  color([0.16, 0.19, 0.24, 0.95]) base_shell();
if (SHOW_SHELF) color([0.24, 0.28, 0.34, 0.95]) translate([0, 0, EXPLODE_Z * 0.45]) internal_shelf();
if (SHOW_PARTS) translate([0, 0, EXPLODE_Z * 0.75]) internal_parts_reference();
if (SHOW_LID)   color([0.20, 0.24, 0.30, 0.85]) translate([0, 0, EXPLODE_Z * 1.4]) lid();
