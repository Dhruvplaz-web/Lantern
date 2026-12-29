/**
 * Lantern Jugnu — SINGLE SOURCE OF TRUTH for all concept dimensions (mm),
 * positions, electrical notes, costs, sources, and concept tour steps.
 *
 * Matches hardware/jugnu/jugnu-shell.scad (Option A: 52.0 x 36.0 x 15.0 mm).
 * STATUS: Concept model, not a built device. Do not reuse legacy hardware/ files.
 */

export const JUGNU_SHELL_DIMS = {
  length: 52.0,
  width: 36.0,
  height: 15.0,
  wall: 1.6,
  floor: 1.6,
  lidThickness: 1.6,
  cornerRadius: 4.0,
  splitZ: 13.4, // height - lidThickness
  lipThickness: 1.2,
  lipHeight: 1.8,
  lipClearance: 0.2,
  shelfZ: 5.4,
  shelfThickness: 1.2,
  ribThickness: 1.6,
  motorRibX: 12.4,
  keyringLength: 8.0,
  keyringWidth: 10.0,
  keyringHeight: 3.2,
  keyringHoleRadius: 2.6,
  clipLength: 26.0,
  clipWidth: 12.0,
  clipHeight: 4.5,
  clipThickness: 1.8,
  usbcOpenWidth: 9.6,
  usbcOpenHeight: 4.0,
  usbcOpenZ: 7.4,
  btnHoleDiameter: 7.5,
  guardOuterDiameter: 13.0,
  guardInnerDiameter: 9.2,
  guardHeight: 1.8,
  soundHoleDiameter: 1.4,
  soundRingRadius: 3.4,
  sensorWindowLength: 8.0,
  sensorWindowWidth: 5.0,
  baffleThickness: 1.2,
  ledHoleDiameter: 5.4,
} as const;

export type JugnuPartId =
  | 'base_shell'
  | 'lid'
  | 'bag_strap_clip'
  | 'keyring_loop'
  | 'internal_shelf'
  | 'lipo_battery'
  | 'xiao_nrf52840'
  | 'vibration_motor'
  | 'motor_driver'
  | 'push_button'
  | 'ambient_light_sensor'
  | 'piezo_siren'
  | 'alert_led'
  | 'wires';

export interface JugnuPartSpec {
  id: JugnuPartId;
  name: string;
  shortLabel: string;
  role: string;
  sizeText: string;
  connection: string;
  costEstimate: string;
  costSource?: string;
  costDate?: string;
  status: string;
  color: string;
  isShell?: boolean;
  /** Concise 1-line hover description explaining what the part does & why it is used. */
  hoverSummary?: string;
  /** Center position in mm (matches SCAD frame: X=0..52, Y=0..36, Z=0..15) for camera focus. */
  focusMm: [number, number, number];
  /** Vertical offset multiplier when exploded (0 = stays put, 1.4 = lid top). */
  explodeLayer: number;
  note?: string;
}

export const JUGNU_PARTS: readonly JugnuPartSpec[] = [
  {
    id: 'base_shell',
    name: 'Base shell (Option A)',
    shortLabel: 'Base shell',
    role: 'Holds the battery, motor, shelf, and electronics. Includes rounded corners, 1.6 mm walls/floor, a USB-C opening cut through the left wall (x = 0), and an internal separator rib keeping the motor off the battery pouch.',
    sizeText: '52.0 × 36.0 × 13.4 mm to split (1.6 mm walls, estimate)',
    connection: 'Mechanical enclosure; lid seats onto inner perimeter rim.',
    costEstimate: 'Unknown',
    status: 'Concept geometry — not printed, not waterproof / not IP-rated',
    color: '#2d3542',
    isShell: true,
    hoverSummary: 'Protective enclosure holding the battery, motor, and electronics with a USB-C cutout and separator rib.',
    focusMm: [26, 18, 6.7],
    explodeLayer: 0,
  },
  {
    id: 'lid',
    name: 'Lid with inner lip & guard ring',
    shortLabel: 'Lid',
    role: 'Closes the top of the shell. Has a 1.8 mm inner lip (notched over the USB-C port and sensor baffle), button opening with raised Ø13 mm guard ring to reduce accidental strap presses, dedicated clear sensor window, 7 piezo sound holes, and alert LED lens opening.',
    sizeText: '52.0 × 36.0 × 1.6 mm plate (+1.8 mm lip, estimate)',
    connection: 'Press-fit / snap concept onto base shell rim (fasteners not yet designed).',
    costEstimate: 'Unknown',
    status: 'Concept geometry — not printed, not sealed or waterproof',
    color: '#3b4656',
    isShell: true,
    hoverSummary: 'Top cover with a raised button guard ring, clear light-sensor window, LED lens hole, and 7 piezo vents.',
    focusMm: [26, 18, 14.2],
    explodeLayer: 1.45,
  },
  {
    id: 'internal_shelf',
    name: 'Rigid internal shelf & light baffle',
    shortLabel: 'Internal shelf',
    role: 'Protects the soft LiPo pouch cell from any press force on the 6 × 6 button or board. Includes a wire pass-through slot on the right edge and an opaque 1.2 mm baffle wall isolating the ambient light sensor from the alert LED and status LED.',
    sizeText: '48.8 × 32.8 × 1.2 mm (sits at z = 5.4..6.6 mm, estimate)',
    connection: 'Rests on side wall ledges and the motor/battery separator rib.',
    costEstimate: 'Unknown',
    status: 'Concept safety partition — measure real parts before printing',
    color: '#475569',
    isShell: true,
    hoverSummary: 'Rigid safety shield keeping button press force off the LiPo battery, plus a baffle blocking internal LED light.',
    focusMm: [26, 18, 6.0],
    explodeLayer: 0.48,
  },
  {
    id: 'bag_strap_clip',
    name: 'Bag-strap clip',
    shortLabel: 'Strap clip',
    role: 'External rear clip intended to mount Jugnu outside a pocket on a backpack or sling strap (~20–25 mm wide) so the ambient light sensor sees street lighting unobstructed.',
    sizeText: '26.0 × 12.0 × 4.5 mm external on rear face (estimate)',
    connection: 'Molded onto the rear of the base shell (strength & flex not tested).',
    costEstimate: 'Unknown',
    status: 'Concept geometry — strap grip and fatigue untested',
    color: '#3f4754',
    isShell: true,
    hoverSummary: 'Rear breakaway clip mounting the charm on a strap so the light sensor stays unobstructed; separates if pulled.',
    focusMm: [26, 18, -2.25],
    explodeLayer: -0.25,
  },
  {
    id: 'keyring_loop',
    name: 'Keyring loop',
    shortLabel: 'Keyring loop',
    role: 'Integrated side eyelet for optional lanyard or keyring attachment.',
    sizeText: '8.0 × 10.0 × 3.2 mm external (+X edge, Ø5.2 mm hole, estimate)',
    connection: 'Integrated with the base shell right wall.',
    costEstimate: 'Unknown',
    status: 'Concept geometry — pull strength untested',
    color: '#3f4754',
    isShell: true,
    hoverSummary: 'Integrated side eyelet for attaching a lanyard or keyring.',
    focusMm: [56, 18, 1.6],
    explodeLayer: 0,
  },
  {
    id: 'lipo_battery',
    name: 'LiPo 302030 battery (estimate)',
    shortLabel: 'LiPo battery',
    role: 'Rechargeable 3.7 V single-cell pouch battery powering the tag. Actual runtime is NOT tested or claimed — capacity (~110–130 mAh) and protection-PCB length are estimates until a real cell is sourced and measured.',
    sizeText: '30.0 × 20.0 × 3.0 mm cell (+2.0 mm PCB/wire allowance, estimate)',
    connection: 'Illustrative leads to XIAO nRF52840 battery pads (BAT+ / BAT−). Protection PCB assumed.',
    costEstimate: '₹150–₹250 (estimate; exact 302030 stock varies)',
    costSource: 'https://robu.in/',
    costDate: '2026-12-26',
    status: 'Estimate — battery life NOT tested, protection PCB must be verified',
    color: '#9ca3af',
    hoverSummary: 'Rechargeable 3.7 V pouch cell (~120 mAh est.) powering the charm; runtime not yet tested.',
    focusMm: [30, 18, 3.1],
    explodeLayer: 0.22,
  },
  {
    id: 'xiao_nrf52840',
    name: 'Seeed XIAO nRF52840',
    shortLabel: 'XIAO nRF52840',
    role: 'Bluetooth Low Energy microcontroller board. Has USB-C charging/flashing port (flush at x = 1.6 mm wall opening), Nordic nRF52840 wireless module shield, and onboard status light. Pairs with the nearby Android phone app — NO SIM, NO GPS.',
    sizeText: '21.0 × 17.8 mm footprint; 1.2 mm PCB; ~4.46–4.5 mm max height over USB-C (official DXF/STEP ref)',
    connection: 'USB-C port faces left wall opening; pads connect illustratively to battery, I2C sensor, button, motor driver, piezo, and LED.',
    costEstimate: '₹900–₹1,242 (Evelta ₹900 ex. GST / ₹1,062 inc. GST; Seeed Store $10.99 excl. shipping/customs)',
    costSource: 'https://files.seeedstudio.com/wiki/XIAO-BLE/XIAO-nRF52840-Sense-DXF.zip',
    costDate: '2026-12-26',
    status: 'Concept candidate — verify real height with calipers before printing',
    color: '#15803d',
    hoverSummary: 'Bluetooth LE brain (no SIM/GPS) reading sensors, buttons, and sending SOS alerts to your paired phone.',
    focusMm: [12.1, 18, 8.85],
    explodeLayer: 0.85,
  },
  {
    id: 'vibration_motor',
    name: 'Coin vibration motor (1027)',
    shortLabel: 'Vibration motor',
    role: 'Tactile haptic feedback: 1 short buzz = "dark spot" saved on tag; reminder pulse on check-in timer; 2 long buzzes ONLY after the phone confirms an emergency alert was actually sent.',
    sizeText: 'Ø10.0 × 2.7 mm (3 V DC ~60–90 mA, estimate)',
    connection: 'Floor-mounted beside battery; driven by XIAO GPIO through the motor driver transistor and flyback diode (illustrative).',
    costEstimate: '₹20–₹30 (estimate)',
    costSource: 'https://robu.in/',
    costDate: '2026-12-26',
    status: 'Estimate — mounting adhesive and vibration feel untested',
    color: '#6b7280',
    hoverSummary: 'Silent haptic buzzer confirming saved dark spots and pulsing twice only after an SOS send is confirmed.',
    focusMm: [7.4, 18, 2.95],
    explodeLayer: 0.22,
  },
  {
    id: 'motor_driver',
    name: 'Motor driver transistor & diode',
    shortLabel: 'Driver (Q + D)',
    role: 'Switches battery current safely for the vibration motor (an nRF52840 GPIO pin cannot drive 60–90 mA directly) and protects the microcontroller from inductive flyback spikes.',
    sizeText: 'Illustrative ~10.0 × 6.0 × 2.0 mm carrier (e.g., SOT-23 transistor + SOD-123 diode)',
    connection: 'Illustrative low-side switch between XIAO GPIO, vibration motor, and ground.',
    costEstimate: 'Unknown',
    status: 'Illustrative placement only — schematic not finalized',
    color: '#0d9488',
    hoverSummary: 'Transistor + flyback diode safely switching motor current so the microcontroller GPIO pin is protected.',
    focusMm: [29, 5.5, 7.6],
    explodeLayer: 0.85,
  },
  {
    id: 'push_button',
    name: '6 × 6 mm push button + red cap',
    shortLabel: 'Push button',
    role: 'Main user control on the rigid shelf (never pressing on the battery). Planned gestures: short press = mark dark/unsafe spot; hold 3 s = SOS (with short cancel window); double press = silent alert to trusted contacts.',
    sizeText: '6.0 × 6.0 × 4.3 mm body; ~0.25 mm travel; red cap Ø6.5 mm to z = 16.0 mm (estimate)',
    connection: 'Illustrative momentary switch to XIAO GPIO + ground with pull-up.',
    costEstimate: 'Unknown',
    status: 'Concept candidate — tactile feel and strap-press resistance untested',
    color: '#dc2626',
    hoverSummary: 'Main physical control: quick press marks dark spots, 2s/3s hold starts cancellable SOS countdown.',
    focusMm: [34, 21.5, 11.3],
    explodeLayer: 0.85,
  },
  {
    id: 'ambient_light_sensor',
    name: 'Ambient light sensor (VEML7700 candidate)',
    shortLabel: 'Light sensor',
    role: 'Records ambient street light levels (lux) while walking so the phone can pair readings with GPS location for a future "measured light" map layer. It never claims a street is safe.',
    sizeText: 'Bare IC: 6.8 × 2.35 × 3.0 mm (Vishay) on illustrative 10.0 × 6.0 mm carrier',
    connection: 'Illustrative I2C (SDA/SCL/3V3/GND) to XIAO. Isolated in its own opaque baffle wall under a clear 8 × 5 mm lid window so the tag’s own LED cannot reach it.',
    costEstimate: 'Unknown (bare IC); 7Semi breakout ₹279–₹348',
    costSource: 'https://www.evelta.com/',
    costDate: '2026-12-26',
    status: 'Concept candidate — optical baffle & cosine accuracy untested',
    color: '#9333ea',
    hoverSummary: 'Measures ambient street light (lux) to log darkness with GPS for future map layers — never claims safety.',
    focusMm: [29, 30.5, 11.7],
    explodeLayer: 0.85,
  },
  {
    id: 'piezo_siren',
    name: 'Small passive piezo siren',
    shortLabel: 'Piezo siren',
    role: 'Local audible deterrent during an active SOS (planned behavior; silent in double-press mode). Positioned below 7 sound holes in the lid. NO real sound plays in this 3D explorer.',
    sizeText: 'Ø12.0 × 3.0 mm flat passive SMD piezo (estimate)',
    connection: 'Illustrative square-wave PWM output from XIAO (real SPL volume unknown without testing).',
    costEstimate: '₹30–₹60 (estimate, CLDZ SMD passive)',
    costSource: 'https://robu.in/',
    costDate: '2026-12-26',
    status: 'Estimate — real loudness (dB) NOT measured or guaranteed',
    color: '#ea580c',
    hoverSummary: 'Local audible deterrent during active SOS (silent in discreet mode); real loudness is untested.',
    focusMm: [43, 8.5, 11.7],
    explodeLayer: 0.9,
  },
  {
    id: 'alert_led',
    name: 'Bright alert LED',
    shortLabel: 'Alert LED',
    role: 'Visual alert flasher during SOS only (planned). Kept strictly OFF while measuring ambient light, and separated across the opaque baffle wall so internal light cannot contaminate readings. Flashes capped ≤3 Hz in the concept tour.',
    sizeText: 'Ø5.0 × 5.5 mm domed lens through Ø5.4 mm lid hole (estimate)',
    connection: 'Illustrative XIAO GPIO + current-limiting resistor (not shown separately).',
    costEstimate: 'Unknown',
    status: 'Concept candidate — brightness and power draw untested',
    color: '#facc15',
    hoverSummary: 'Flashing visual alert during SOS only; stays off while measuring ambient light so readings stay honest.',
    focusMm: [27, 6.0, 12.75],
    explodeLayer: 0.9,
  },
  {
    id: 'wires',
    name: 'Internal wires (illustrative, not a wiring diagram)',
    shortLabel: 'Wires',
    role: 'Conceptual routing paths connecting battery, board, sensor, button, vibration motor, driver, piezo siren, and alert LED. Do NOT use these paths as a solder guide or electrical schematic.',
    sizeText: '28–30 AWG silicone wire assumed (estimate)',
    connection: 'Illustrative only — not a wiring diagram, pinout, or PCB layout.',
    costEstimate: 'Unknown',
    status: 'Illustrative, not a wiring diagram',
    color: '#f97316',
    hoverSummary: 'Illustrative internal wire paths showing logical connections (not a soldering schematic).',
    focusMm: [26, 17, 7.8],
    explodeLayer: 0.65,
  },
] as const;

export interface JugnuTourStep {
  title: string;
  body: string;
  partId: JugnuPartId;
  /** Optional visual state during this step (always safe: no real sound, flash <= 3 Hz). */
  flashAlertLed?: boolean;
  highlightSensor?: boolean;
  pulseMotor?: boolean;
  pulseSiren?: boolean;
}

export const JUGNU_TOURS: Record<'mapping' | 'emergency', { label: string; steps: JugnuTourStep[] }> = {
  mapping: {
    label: 'Mapping your walk',
    steps: [
      {
        title: '1. Clipped outside the pocket',
        body: 'Jugnu clips onto your bag strap (~20–25 mm wide) so the sensor faces outward toward street lamps instead of inside a pocket.',
        partId: 'bag_strap_clip',
      },
      {
        title: '2. Reading ambient light (LED off)',
        body: 'The VEML7700 candidate records lux through its clear 8 × 5 mm window. An opaque baffle keeps internal LEDs out, and the alert LED stays strictly off while measuring.',
        partId: 'ambient_light_sensor',
        highlightSensor: true,
      },
      {
        title: '3. Phone supplies GPS & context',
        body: 'The XIAO nRF52840 sends light readings over BLE to your nearby charged Android phone (the tag has NO SIM or GPS). Combined walks build a "measured light" layer — never a safety guarantee.',
        partId: 'xiao_nrf52840',
      },
      {
        title: '4. Short press marks a dark spot',
        body: 'Tap the red button once to log a "dark or unsafe spot". One short vibration confirms it was saved on the tag.',
        partId: 'push_button',
        pulseMotor: true,
      },
    ],
  },
  emergency: {
    label: 'Emergency (planned behaviour)',
    steps: [
      {
        title: '1. Hold 3 s for SOS (or double press silently)',
        body: 'Hold the guarded red button for 3 seconds to start SOS after a short cancel window. Double press sends a silent alert with no sound or light. Check-in timer reminders also vibrate here.',
        partId: 'push_button',
      },
      {
        title: '2. Local siren & alert LED start',
        body: 'In standard SOS mode, the passive piezo siren (shown visually only — no real sound here) and bright alert LED activate (preview flash ≤3 Hz).',
        partId: 'piezo_siren',
        flashAlertLed: true,
        pulseSiren: true,
      },
      {
        title: '3. Phone shares location & offers 112',
        body: 'Requires a nearby charged phone with the Lantern Android app running and a network connection. The phone shares live location with trusted contacts and offers a 112 call (never calls police automatically).',
        partId: 'xiao_nrf52840',
        flashAlertLed: true,
      },
      {
        title: '4. Two long vibrations = confirmed sent',
        body: 'The coin vibration motor triggers two long pulses ONLY after the phone confirms the alert was actually sent — never before.',
        partId: 'vibration_motor',
        pulseMotor: true,
      },
    ],
  },
};

export const JUGNU_HONEST_LIMITS: readonly string[] = [
  'Concept model, not a built, printed, or tested device.',
  'No SIM and no GPS inside the tag — alerts require a nearby charged phone with the Android app running and a network.',
  'Does not automatically call police (112 requires user confirmation on the phone).',
  'Not waterproof or IP-rated; no patents claimed; battery life is not tested.',
  'Measured light never says a street is safe.',
  'All dimensions, capacities, costs, and wire paths are estimates — measure real parts before 3D printing.',
];
