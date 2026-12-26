import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { JUGNU_PARTS, JUGNU_SHELL_DIMS, type JugnuPartId } from '../../data/jugnuParts';

export interface JugnuSceneCallbacks {
  onHoverPart: (partId: JugnuPartId | null, clientX: number, clientY: number) => void;
  onSelectPart: (partId: JugnuPartId | null) => void;
}

export interface JugnuVisualState {
  isOpen: boolean;
  explode: number; // 0..1
  xray: boolean;
  selectedId: JugnuPartId | null;
  flashAlertLed: boolean;
  highlightSensor: boolean;
  pulseMotor: boolean;
  pulseSiren: boolean;
}

/** Converts SCAD mm coordinates (Z-up, X=0..52, Y=0..36, Z=0..15) to right-handed Three.js (Y-up, centered). */
function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x - JUGNU_SHELL_DIMS.length / 2, z - JUGNU_SHELL_DIMS.height / 2, -(y - JUGNU_SHELL_DIMS.width / 2));
}

function roundedRectShape(l: number, w: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const rr = Math.min(r, l / 2, w / 2);
  s.moveTo(rr, 0);
  s.lineTo(l - rr, 0);
  s.quadraticCurveTo(l, 0, l, rr);
  s.lineTo(l, w - rr);
  s.quadraticCurveTo(l, w, l - rr, w);
  s.lineTo(rr, w);
  s.quadraticCurveTo(0, w, 0, w - rr);
  s.lineTo(0, rr);
  s.quadraticCurveTo(0, 0, rr, 0);
  return s;
}

function circleHole(cx: number, cy: number, radius: number): THREE.Path {
  const p = new THREE.Path();
  p.absarc(cx, cy, radius, 0, Math.PI * 2, true);
  return p;
}

function rectHole(x: number, y: number, l: number, w: number): THREE.Path {
  const p = new THREE.Path();
  p.moveTo(x, y);
  p.lineTo(x, y + w);
  p.lineTo(x + l, y + w);
  p.lineTo(x + l, y);
  p.closePath();
  return p;
}

/** Orients an ExtrudeGeometry (XY shape extruded along +Z) into SCAD frame (Z-up -> Three.js Y-up). */
function extrudeInScad(shape: THREE.Shape, height: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 24 });
  geo.rotateX(-Math.PI / 2);
  // After rotateX(-pi/2): (sx, sy, sz) -> (sx, sz, -sy)
  geo.translate(x - JUGNU_SHELL_DIMS.length / 2, z - JUGNU_SHELL_DIMS.height / 2, -(y - JUGNU_SHELL_DIMS.width / 2));
  return geo;
}

function boxInScad(l: number, w: number, h: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(l, h, w);
  const c = toThree(x + l / 2, y + w / 2, z + h / 2);
  geo.translate(c.x, c.y, c.z);
  return geo;
}

function cylInScad(d: number, h: number, cx: number, cy: number, z: number, radialSegments = 32): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(d / 2, d / 2, h, radialSegments);
  const c = toThree(cx, cy, z + h / 2);
  geo.translate(c.x, c.y, c.z);
  return geo;
}

function makeMat(hex: string, opts: { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number; emissive?: string; emissiveIntensity?: number } = {}) {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.52,
    metalness: opts.metalness ?? 0.12,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
}

export class JugnuSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private partGroups = new Map<JugnuPartId, THREE.Group>();
  private shellMaterials: THREE.MeshStandardMaterial[] = [];
  private allMeshes: THREE.Mesh[] = [];
  private alertLedMat!: THREE.MeshStandardMaterial;
  private sensorGlowMat!: THREE.MeshStandardMaterial;
  private sirenRingMesh!: THREE.Mesh;
  private motorGroup!: THREE.Group;
  private resizeObserver: ResizeObserver;
  private rafId = 0;
  private disposed = false;
  private reducedMotion = false;
  private callbacks: JugnuSceneCallbacks;

  private state: JugnuVisualState = {
    isOpen: false,
    explode: 0,
    xray: false,
    selectedId: null,
    flashAlertLed: false,
    highlightSensor: false,
    pulseMotor: false,
    pulseSiren: false,
  };

  private hoveredId: JugnuPartId | null = null;
  private currentOpen = 0;
  private currentExplode = 0;
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private downPos = { x: 0, y: 0 };

  private readonly defaultCamPos = new THREE.Vector3(-48, 52, 62);
  private readonly defaultTarget = new THREE.Vector3(0, 0, 0);

  constructor(container: HTMLElement, callbacks: JugnuSceneCallbacks, reducedMotion: boolean) {
    this.container = container;
    this.callbacks = callbacks;
    this.reducedMotion = reducedMotion;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'jugnu-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D concept model of Lantern Jugnu tag');
    this.renderer.domElement.setAttribute('role', 'img');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 500);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 26;
    this.controls.maxDistance = 170;
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();

    // Lighting
    this.scene.add(new THREE.HemisphereLight('#f8fafc', '#1e293b', 1.15));
    const key = new THREE.DirectionalLight('#ffffff', 1.55);
    key.position.set(-40, 80, 50);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#93c5fd', 0.65);
    rim.position.set(55, 25, -45);
    this.scene.add(rim);

    // Subtle reference grid under the rear clip
    const grid = new THREE.GridHelper(120, 12, '#334155', '#1e293b');
    grid.position.y = -13;
    this.scene.add(grid);

    this.buildParts();

    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('pointerleave', this.handlePointerLeave);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);

    this.animate(0);
  }

  private addMesh(group: THREE.Group, partId: JugnuPartId, geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, isShell = false) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData = { partId, baseColor: mat.color.getHex() };
    group.add(mesh);
    this.allMeshes.push(mesh);
    if (isShell) this.shellMaterials.push(mat);
    return mesh;
  }

  private createPartGroup(id: JugnuPartId): THREE.Group {
    const g = new THREE.Group();
    g.name = id;
    g.userData = { partId: id };
    this.partGroups.set(id, g);
    this.scene.add(g);
    return g;
  }

  private buildParts() {
    const D = JUGNU_SHELL_DIMS;

    // 1. Base shell (1.6 mm floor + walls with real USB-C opening at x=0)
    const baseG = this.createPartGroup('base_shell');
    const baseMat = makeMat('#2c3442', { roughness: 0.62, metalness: 0.15 });
    const floorShape = roundedRectShape(D.length, D.width, D.cornerRadius);
    this.addMesh(baseG, 'base_shell', extrudeInScad(floorShape, D.floor, 0, 0, 0), baseMat, true);

    // Front/Back/Right/Left walls built with a real gap for the USB-C opening (y: 13.2..22.8, z: 7.4..11.4)
    const wallH = D.splitZ - D.floor;
    this.addMesh(baseG, 'base_shell', boxInScad(D.length, D.wall, wallH, 0, 0, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.length, D.wall, wallH, 0, D.width - D.wall, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.width - 2 * D.wall, wallH, D.length - D.wall, D.wall, D.floor), baseMat, true);
    // Left wall around USB-C opening
    const usbcY0 = D.width / 2 - D.usbcOpenWidth / 2;
    const usbcY1 = D.width / 2 + D.usbcOpenWidth / 2;
    const usbcZ1 = D.usbcOpenZ + D.usbcOpenHeight;
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, usbcY0 - D.wall, wallH, 0, D.wall, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.width - D.wall - usbcY1, wallH, 0, usbcY1, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.usbcOpenWidth, D.usbcOpenZ - D.floor, 0, usbcY0, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.usbcOpenWidth, D.splitZ - usbcZ1, 0, usbcY0, usbcZ1), baseMat, true);
    // Motor/battery separator rib
    this.addMesh(baseG, 'base_shell', boxInScad(D.ribThickness, D.width - 2 * D.wall - 4, D.shelfZ - D.floor, D.motorRibX, D.wall + 2, D.floor), baseMat, true);

    // 2. Bag-strap clip (rear -Z)
    const clipG = this.createPartGroup('bag_strap_clip');
    const clipMat = makeMat('#3f4857', { roughness: 0.55, metalness: 0.12 });
    const cx = (D.length - D.clipLength) / 2;
    const cy = (D.width - D.clipWidth) / 2;
    this.addMesh(clipG, 'bag_strap_clip', boxInScad(D.clipLength, D.clipWidth, D.clipThickness, cx, cy, -D.clipHeight), clipMat, true);
    this.addMesh(clipG, 'bag_strap_clip', boxInScad(D.clipThickness + 1.0, D.clipWidth, D.clipHeight, cx, cy, -D.clipHeight), clipMat, true);

    // 3. Keyring loop (+X wall with circular hole)
    const ringG = this.createPartGroup('keyring_loop');
    const ringMat = makeMat('#3f4857', { roughness: 0.55, metalness: 0.15 });
    const ringShape = roundedRectShape(D.keyringLength + 1, D.keyringWidth, D.keyringWidth / 2);
    ringShape.holes.push(circleHole(D.keyringLength / 2 + 1, D.keyringWidth / 2, D.keyringHoleRadius));
    this.addMesh(ringG, 'keyring_loop', extrudeInScad(ringShape, D.keyringHeight, D.length - 1, D.width / 2 - D.keyringWidth / 2, 0), ringMat, true);

    // 4. Internal rigid shelf + opaque light baffle
    const shelfG = this.createPartGroup('internal_shelf');
    const shelfMat = makeMat('#475569', { roughness: 0.65, metalness: 0.08 });
    const shelfShape = roundedRectShape(D.length - 2 * D.wall, D.width - 2 * D.wall, Math.max(1, D.cornerRadius - D.wall));
    shelfShape.holes.push(rectHole(D.length - 2 * D.wall - 3.6, 10.4, 2.6, 12.0));
    this.addMesh(shelfG, 'internal_shelf', extrudeInScad(shelfShape, D.shelfThickness, D.wall, D.wall, D.shelfZ), shelfMat, true);
    // Opaque black baffle chamber isolating VEML7700 sensor (24..34, 27.5..33.5)
    const baffleMat = makeMat('#111827', { roughness: 0.85, metalness: 0.0 });
    const bTop = D.splitZ - (D.shelfZ + D.shelfThickness);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(10 + 2 * D.baffleThickness, D.baffleThickness, bTop, 24 - D.baffleThickness, 27.5 - D.baffleThickness, 6.6), baffleMat, true);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(D.baffleThickness, 6 + 2 * D.baffleThickness, bTop, 24 - D.baffleThickness, 27.5 - D.baffleThickness, 6.6), baffleMat, true);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(D.baffleThickness, 6 + 2 * D.baffleThickness, bTop, 34, 27.5 - D.baffleThickness, 6.6), baffleMat, true);

    // 5. LiPo 302030 (30x20x3 + 2mm Kapton protection PCB allowance)
    const lipoG = this.createPartGroup('lipo_battery');
    const foilMat = makeMat('#cbd5e1', { roughness: 0.25, metalness: 0.82 });
    const kaptonMat = makeMat('#d97706', { roughness: 0.4, metalness: 0.2 });
    this.addMesh(lipoG, 'lipo_battery', boxInScad(30, 20, 3.0, 14, 8, 1.6), foilMat);
    this.addMesh(lipoG, 'lipo_battery', boxInScad(2.0, 20, 3.0, 44, 8, 1.6), kaptonMat);

    // 6. Coin vibration motor (1027: Ø10 × 2.7 mm)
    const motorG = this.createPartGroup('vibration_motor');
    this.motorGroup = motorG;
    const motorMat = makeMat('#94a3b8', { roughness: 0.3, metalness: 0.88 });
    this.addMesh(motorG, 'vibration_motor', cylInScad(10.0, 2.7, 7.4, 18.0, 1.6), motorMat);
    this.addMesh(motorG, 'vibration_motor', cylInScad(4.2, 2.85, 7.4, 18.0, 1.6), makeMat('#334155', { roughness: 0.5 }));

    // 7. Seeed XIAO nRF52840 (21.0 × 17.8 mm, PCB 1.2 mm, max ~4.5 mm over USB-C)
    const xiaoG = this.createPartGroup('xiao_nrf52840');
    const pcbMat = makeMat('#15803d', { roughness: 0.55, metalness: 0.1 });
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(21.0, 17.8, 1.2, D.wall, (D.width - 17.8) / 2, 6.6), pcbMat);
    // USB-C metal shell flush at x=1.6
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(7.3, 8.9, 3.2, D.wall, D.width / 2 - 4.45, 7.8), makeMat('#d4d4d8', { roughness: 0.22, metalness: 0.9 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(0.5, 6.5, 1.8, D.wall - 0.05, D.width / 2 - 3.25, 8.5), makeMat('#09090b', { roughness: 0.9 }));
    // nRF52840 RF shield can
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(9.0, 9.0, 1.9, D.wall + 9.2, D.width / 2 - 4.5, 7.8), makeMat('#e5e7eb', { roughness: 0.28, metalness: 0.86 }));
    // Status LED
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(1.6, 0.8, 0.7, D.wall + 18.8, D.width / 2 + 5.0, 7.8), makeMat('#38bdf8', { emissive: '#0ea5e9', emissiveIntensity: 0.6 }));

    // 8. Motor driver (SOT-23 transistor + SOD-123 flyback diode, illustrative)
    const drvG = this.createPartGroup('motor_driver');
    this.addMesh(drvG, 'motor_driver', boxInScad(10.0, 6.0, 0.8, 24.0, 2.5, 6.6), makeMat('#0f766e', { roughness: 0.55 }));
    this.addMesh(drvG, 'motor_driver', boxInScad(2.9, 1.4, 1.1, 25.5, 4.5, 7.4), makeMat('#18181b', { roughness: 0.45 }));
    this.addMesh(drvG, 'motor_driver', boxInScad(3.7, 1.6, 1.2, 29.4, 4.4, 7.4), makeMat('#27272a', { roughness: 0.45 }));

    // 9. 6x6 tactile push button + red cap (on rigid shelf)
    const btnG = this.createPartGroup('push_button');
    this.addMesh(btnG, 'push_button', boxInScad(6.0, 6.0, 4.3, 31.0, 18.5, 6.6), makeMat('#334155', { roughness: 0.5 }));
    this.addMesh(btnG, 'push_button', cylInScad(6.5, 5.1, 34.0, 21.5, 10.9), makeMat('#dc2626', { roughness: 0.35, metalness: 0.05 }));

    // 10. VEML7700 bare IC candidate (6.8 × 2.35 × 3.0) on 10 × 6 carrier
    const sensG = this.createPartGroup('ambient_light_sensor');
    this.addMesh(sensG, 'ambient_light_sensor', boxInScad(10.0, 6.0, 0.8, 24.0, 27.5, 10.2), makeMat('#7e22ce', { roughness: 0.5 }));
    this.sensorGlowMat = makeMat('#1e1b4b', { roughness: 0.25, metalness: 0.2, emissive: '#6366f1', emissiveIntensity: 0 });
    this.addMesh(sensG, 'ambient_light_sensor', boxInScad(6.8, 2.35, 2.2, 25.6, 29.3, 11.0), this.sensorGlowMat);

    // 11. Piezo siren (Ø12 × 3.0 mm flat passive SMD piezo)
    const piezoG = this.createPartGroup('piezo_siren');
    this.addMesh(piezoG, 'piezo_siren', cylInScad(12.0, 3.0, 43.0, 8.5, 10.2), makeMat('#ea580c', { roughness: 0.42, metalness: 0.2 }));
    this.addMesh(piezoG, 'piezo_siren', cylInScad(6.5, 3.12, 43.0, 8.5, 10.2), makeMat('#fde68a', { roughness: 0.25, metalness: 0.85 }));
    // Visual-only pulsing ring during Emergency tour (never plays real sound)
    const ringGeo = new THREE.TorusGeometry(6.8, 0.35, 10, 32);
    ringGeo.rotateX(Math.PI / 2);
    const ringPos = toThree(43.0, 8.5, 15.6);
    ringGeo.translate(ringPos.x, ringPos.y, ringPos.z);
    this.sirenRingMesh = new THREE.Mesh(ringGeo, makeMat('#f97316', { transparent: true, opacity: 0, emissive: '#f97316', emissiveIntensity: 1.2 }));
    this.sirenRingMesh.userData = { partId: 'piezo_siren', baseColor: 0xf97316 };
    piezoG.add(this.sirenRingMesh);

    // 12. Bright alert LED (strictly OFF while measuring)
    const ledG = this.createPartGroup('alert_led');
    this.alertLedMat = makeMat('#fef08a', { roughness: 0.2, metalness: 0.05, emissive: '#facc15', emissiveIntensity: 0 });
    this.addMesh(ledG, 'alert_led', cylInScad(5.0, 3.8, 27.0, 6.0, 10.0), this.alertLedMat);
    const domeGeo = new THREE.SphereGeometry(2.5, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const domePos = toThree(27.0, 6.0, 13.8);
    domeGeo.translate(domePos.x, domePos.y, domePos.z);
    this.addMesh(ledG, 'alert_led', domeGeo, this.alertLedMat);

    // 13. Lid plate with real punched holes + inner lip (notched) + guard ring + clear sensor pane
    const lidG = this.createPartGroup('lid');
    const lidMat = makeMat('#3a4556', { roughness: 0.55, metalness: 0.14 });
    const lidShape = roundedRectShape(D.length, D.width, D.cornerRadius);
    lidShape.holes.push(circleHole(34.0, 21.5, D.btnHoleDiameter / 2));
    lidShape.holes.push(rectHole(24 + (10 - D.sensorWindowLength) / 2, 27.5 + (6 - D.sensorWindowWidth) / 2, D.sensorWindowLength, D.sensorWindowWidth));
    lidShape.holes.push(circleHole(43.0, 8.5, D.soundHoleDiameter / 2));
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      lidShape.holes.push(circleHole(43.0 + D.soundRingRadius * Math.cos(ang), 8.5 + D.soundRingRadius * Math.sin(ang), D.soundHoleDiameter / 2));
    }
    lidShape.holes.push(circleHole(27.0, 6.0, D.ledHoleDiameter / 2));
    this.addMesh(lidG, 'lid', extrudeInScad(lidShape, D.lidThickness, 0, 0, D.splitZ), lidMat, true);

    // Clear sensor window lens
    const paneMat = makeMat('#e0f2fe', { roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.35 });
    const paneMesh = new THREE.Mesh(boxInScad(D.sensorWindowLength, D.sensorWindowWidth, 0.5, 25.0, 28.0, D.splitZ + 0.55), paneMat);
    paneMesh.userData = { partId: 'lid', baseColor: paneMat.color.getHex() };
    lidG.add(paneMesh);

    // Raised button guard ring
    const guardShape = new THREE.Shape();
    guardShape.absarc(0, 0, D.guardOuterDiameter / 2, 0, Math.PI * 2, false);
    guardShape.holes.push(circleHole(0, 0, D.guardInnerDiameter / 2));
    this.addMesh(lidG, 'lid', extrudeInScad(guardShape, D.guardHeight, 34.0, 21.5, D.height), lidMat, true);

    // Lid inner lip strips
    const ins = D.wall + D.lipClearance;
    const lipZ = D.splitZ - D.lipHeight;
    this.addMesh(lidG, 'lid', boxInScad(D.length - 2 * ins, D.lipThickness, D.lipHeight, ins, ins, lipZ), lidMat, true);
    this.addMesh(lidG, 'lid', boxInScad(D.length - 2 * ins, D.lipThickness, D.lipHeight, ins, D.width - ins - D.lipThickness, lipZ), lidMat, true);
    this.addMesh(lidG, 'lid', boxInScad(D.lipThickness, D.width - 2 * ins - 2 * D.lipThickness, D.lipHeight, D.length - ins - D.lipThickness, ins + D.lipThickness, lipZ), lidMat, true);

    // 14. Illustrative wires (NOT a wiring diagram)
    const wireG = this.createPartGroup('wires');
    const runs: Array<{ pts: [number, number, number][]; color: string }> = [
      { pts: [[45, 16, 4.0], [48.2, 16, 6.2], [44, 16, 7.6], [22.6, 15, 7.6]], color: '#ef4444' }, // BAT+
      { pts: [[45, 20, 4.0], [48.2, 20, 6.2], [44, 20, 7.4], [22.6, 19, 7.4]], color: '#18181b' }, // BAT-
      { pts: [[12, 18, 3.0], [47.5, 18, 4.0], [47.5, 10, 7.2], [29, 5.5, 7.2]], color: '#f97316' }, // Motor
      { pts: [[22.6, 22, 7.8], [26, 25, 8.6], [29, 28.5, 10.6]], color: '#3b82f6' },               // I2C sensor
      { pts: [[22.6, 20, 7.8], [27, 21.5, 8.4], [31, 21.5, 8.4]], color: '#22c55e' },              // Button
      { pts: [[22.6, 11, 7.8], [34, 10, 8.6], [42, 8.5, 10.6]], color: '#a855f7' },                // Piezo
      { pts: [[22.6, 13, 7.8], [25, 7.0, 8.8], [27, 6.0, 10.1]], color: '#eab308' },               // Alert LED
    ];
    for (const r of runs) {
      const curve = new THREE.CatmullRomCurve3(r.pts.map(([x, y, z]) => toThree(x, y, z)));
      const geo = new THREE.TubeGeometry(curve, 20, 0.32, 8, false);
      this.addMesh(wireG, 'wires', geo, makeMat(r.color, { roughness: 0.55, metalness: 0.05 }));
    }
  }

  public setState(next: JugnuVisualState) {
    this.state = { ...next };
    // Apply shell xray immediately
    for (const mat of this.shellMaterials) {
      mat.transparent = next.xray;
      mat.opacity = next.xray ? 0.22 : 1.0;
      mat.depthWrite = !next.xray;
      mat.needsUpdate = true;
    }
  }

  public focusPart(partId: JugnuPartId) {
    const spec = JUGNU_PARTS.find(p => p.id === partId);
    if (!spec) return;
    const exOffset = this.state.explode * 28 * spec.explodeLayer + (partId === 'lid' && this.state.isOpen ? 24 : 0);
    const target = toThree(spec.focusMm[0], spec.focusMm[1], spec.focusMm[2] + exOffset);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const pos = target.clone().add(dir.multiplyScalar(48));
    if (this.reducedMotion) {
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.controls.update();
      this.camGoalPos = null;
      this.camGoalTarget = null;
    } else {
      this.camGoalTarget = target;
      this.camGoalPos = pos;
    }
  }

  public resetView() {
    if (this.reducedMotion) {
      this.camera.position.copy(this.defaultCamPos);
      this.controls.target.copy(this.defaultTarget);
      this.controls.update();
      this.camGoalPos = null;
      this.camGoalTarget = null;
    } else {
      this.camGoalPos = this.defaultCamPos.clone();
      this.camGoalTarget = this.defaultTarget.clone();
    }
  }

  private pickPart(clientX: number, clientY: number): JugnuPartId | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.allMeshes, false);
    if (hits.length === 0) return null;
    return (hits[0].object.userData?.partId as JugnuPartId) ?? null;
  }

  private handlePointerMove = (e: PointerEvent) => {
    const hit = this.pickPart(e.clientX, e.clientY);
    if (hit !== this.hoveredId) {
      this.hoveredId = hit;
      this.renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    }
    this.callbacks.onHoverPart(hit, e.clientX, e.clientY);
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.downPos = { x: e.clientX, y: e.clientY };
    this.camGoalPos = null;
    this.camGoalTarget = null;
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y) > 5) return;
    const hit = this.pickPart(e.clientX, e.clientY);
    this.callbacks.onSelectPart(hit);
    if (hit) this.focusPart(hit);
  };

  private handlePointerLeave = () => {
    this.hoveredId = null;
    this.callbacks.onHoverPart(null, 0, 0);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = (timeMs: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const openTarget = this.state.isOpen ? 1 : 0;
    const step = this.reducedMotion ? 1 : 0.12;
    this.currentOpen += (openTarget - this.currentOpen) * step;
    this.currentExplode += (this.state.explode - this.currentExplode) * step;

    for (const spec of JUGNU_PARTS) {
      const g = this.partGroups.get(spec.id);
      if (!g) continue;
      let yOff = this.currentExplode * 28 * spec.explodeLayer;
      if (spec.id === 'lid') yOff += this.currentOpen * 24;
      g.position.y = yOff;
    }

    // Motor buzz preview (visual only)
    if (this.state.pulseMotor && !this.reducedMotion) {
      this.motorGroup.position.x = Math.sin(timeMs * 0.05) * 0.35;
    } else {
      this.motorGroup.position.x = 0;
    }

    // Alert LED flash strictly capped at 2.0 Hz (under 3 Hz safety limit)
    if (this.state.flashAlertLed) {
      const on = this.reducedMotion ? true : Math.floor(timeMs / 250) % 2 === 0;
      this.alertLedMat.emissiveIntensity = on ? 2.1 : 0.1;
    } else {
      this.alertLedMat.emissiveIntensity = 0;
    }

    // Sensor highlight during Mapping tour
    this.sensorGlowMat.emissiveIntensity = this.state.highlightSensor ? 1.0 : 0;

    // Visual siren pulse (NO real sound)
    const sMat = this.sirenRingMesh.material as THREE.MeshStandardMaterial;
    if (this.state.pulseSiren) {
      sMat.opacity = this.reducedMotion ? 0.65 : 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(timeMs * 0.008));
      const sc = this.reducedMotion ? 1 : 1 + 0.25 * (0.5 + 0.5 * Math.sin(timeMs * 0.008));
      this.sirenRingMesh.scale.set(sc, 1, sc);
    } else {
      sMat.opacity = 0;
    }

    // Highlight hovered / selected part
    for (const m of this.allMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat === this.alertLedMat || mat === this.sensorGlowMat) continue;
      const pid = m.userData.partId as JugnuPartId;
      if (pid === this.state.selectedId) {
        mat.emissive.set('#f59e0b');
        mat.emissiveIntensity = 0.28;
      } else if (pid === this.hoveredId) {
        mat.emissive.set('#fbbf24');
        mat.emissiveIntensity = 0.18;
      } else {
        mat.emissiveIntensity = 0;
      }
    }

    if (this.camGoalPos && this.camGoalTarget) {
      this.camera.position.lerp(this.camGoalPos, 0.1);
      this.controls.target.lerp(this.camGoalTarget, 0.1);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.35) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointerleave', this.handlePointerLeave);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.controls.dispose();
    const seenMats = new Set<THREE.Material>();
    this.scene.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mt of mats) {
          if (!seenMats.has(mt)) {
            seenMats.add(mt);
            mt.dispose();
          }
        }
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
