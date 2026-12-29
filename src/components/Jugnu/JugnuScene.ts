import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { JUGNU_PARTS, JUGNU_SHELL_DIMS, type JugnuPartId } from '../../data/jugnuParts';
import {
  makeLipoLabelTexture,
  makeMotorFaceTexture,
  makePiezoFaceTexture,
  makeRfShieldTexture,
  makeSensorBoardTexture,
  makeShellGrainTexture,
  makeXiaoPcbTexture,
} from './proceduralTextures';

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
  buttonPressed?: boolean;
  claspOpen?: boolean;
  bleConnected?: boolean;
  ambientLux?: number; // 0..100
}

/** Converts SCAD mm coordinates (Z-up, X=0..52, Y=0..36, Z=0..15) to right-handed Three.js (Y-up, centered). */
function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(
    x - JUGNU_SHELL_DIMS.length / 2,
    z - JUGNU_SHELL_DIMS.height / 2,
    -(y - JUGNU_SHELL_DIMS.width / 2)
  );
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
function extrudeInScad(
  shape: THREE.Shape,
  height: number,
  x = 0,
  y = 0,
  z = 0,
  bevel = false
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel,
    bevelThickness: bevel ? 0.35 : 0,
    bevelSize: bevel ? 0.35 : 0,
    bevelSegments: bevel ? 3 : 0,
    curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(
    x - JUGNU_SHELL_DIMS.length / 2,
    z - JUGNU_SHELL_DIMS.height / 2,
    -(y - JUGNU_SHELL_DIMS.width / 2)
  );
  return geo;
}

function boxInScad(l: number, w: number, h: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(l, h, w);
  const c = toThree(x + l / 2, y + w / 2, z + h / 2);
  geo.translate(c.x, c.y, c.z);
  return geo;
}

function cylInScad(d: number, h: number, cx: number, cy: number, z: number, radialSegments = 36): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(d / 2, d / 2, h, radialSegments);
  const c = toThree(cx, cy, z + h / 2);
  geo.translate(c.x, c.y, c.z);
  return geo;
}

function makeMat(
  hex: string,
  opts: {
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    opacity?: number;
    emissive?: string;
    emissiveIntensity?: number;
    map?: THREE.Texture;
    bumpMap?: THREE.Texture;
    bumpScale?: number;
  } = {}
) {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness: opts.roughness ?? 0.48,
    metalness: opts.metalness ?? 0.14,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    map: opts.map,
    bumpMap: opts.bumpMap,
    bumpScale: opts.bumpScale ?? 0.08,
  });
}

export class JugnuSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private partGroups = new Map<JugnuPartId, THREE.Group>();
  private shellMaterials: THREE.MeshStandardMaterial[] = [];
  private textures: THREE.Texture[] = [];
  private allMeshes: THREE.Mesh[] = [];
  private alertLedMat!: THREE.MeshStandardMaterial;
  private bleLedMat!: THREE.MeshStandardMaterial;
  private sensorGlowMat!: THREE.MeshStandardMaterial;
  private sirenRingMesh!: THREE.Mesh;
  private motorGroup!: THREE.Group;
  private buttonCapGroup!: THREE.Group;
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
    buttonPressed: false,
    claspOpen: false,
    bleConnected: true,
    ambientLux: 45,
  };

  private hoveredId: JugnuPartId | null = null;
  private currentOpen = 0;
  private currentExplode = 0;
  private currentBtnPress = 0;
  private currentClaspOpen = 0;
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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.domElement.className = 'jugnu-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D concept model of Lantern Kavach / Jugnu tag');
    this.renderer.domElement.setAttribute('role', 'img');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 500);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 24;
    this.controls.maxDistance = 170;
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();

    // Studio 3-point lighting tuned for metallic PCBs, brass piezo, and matte SLS polymer
    this.hemiLight = new THREE.HemisphereLight('#f8fafc', '#0f172a', 1.15);
    this.scene.add(this.hemiLight);
    this.keyLight = new THREE.DirectionalLight('#fffbeb', 1.85);
    this.keyLight.position.set(-38, 82, 52);
    this.scene.add(this.keyLight);
    const fill = new THREE.DirectionalLight('#bae6fd', 0.85);
    fill.position.set(48, 36, 44);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight('#60a5fa', 0.9);
    rim.position.set(55, 22, -48);
    this.scene.add(rim);

    // Subtle workbench grid + soft shadow base disc
    const grid = new THREE.GridHelper(130, 13, '#334155', '#1b2230');
    grid.position.y = -13.2;
    this.scene.add(grid);

    const shadowGeo = new THREE.CircleGeometry(36, 48);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ color: '#020617', transparent: true, opacity: 0.42 });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = -13.15;
    this.scene.add(shadow);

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

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private addMesh(
    group: THREE.Group,
    partId: JugnuPartId,
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    isShell = false
  ) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData = { partId };
    group.add(mesh);
    this.allMeshes.push(mesh);
    if (isShell && mat instanceof THREE.MeshStandardMaterial) this.shellMaterials.push(mat);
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
    const shellGrain = this.trackTex(makeShellGrainTexture());

    // 1. Base shell — matte SLS nylon finish + beveled floor + separator rib + brass corner inserts
    const baseG = this.createPartGroup('base_shell');
    const baseMat = makeMat('#2b3340', { roughness: 0.68, metalness: 0.14, bumpMap: shellGrain, bumpScale: 0.12 });
    const floorShape = roundedRectShape(D.length, D.width, D.cornerRadius);
    this.addMesh(baseG, 'base_shell', extrudeInScad(floorShape, D.floor, 0, 0, 0, true), baseMat, true);

    const wallH = D.splitZ - D.floor;
    this.addMesh(baseG, 'base_shell', boxInScad(D.length, D.wall, wallH, 0, 0, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.length, D.wall, wallH, 0, D.width - D.wall, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.width - 2 * D.wall, wallH, D.length - D.wall, D.wall, D.floor), baseMat, true);
    const usbcY0 = D.width / 2 - D.usbcOpenWidth / 2;
    const usbcY1 = D.width / 2 + D.usbcOpenWidth / 2;
    const usbcZ1 = D.usbcOpenZ + D.usbcOpenHeight;
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, usbcY0 - D.wall, wallH, 0, D.wall, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.width - D.wall - usbcY1, wallH, 0, usbcY1, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.usbcOpenWidth, D.usbcOpenZ - D.floor, 0, usbcY0, D.floor), baseMat, true);
    this.addMesh(baseG, 'base_shell', boxInScad(D.wall, D.usbcOpenWidth, D.splitZ - usbcZ1, 0, usbcY0, usbcZ1), baseMat, true);
    // Separator rib + rubberized USB-C trim ring
    this.addMesh(baseG, 'base_shell', boxInScad(D.ribThickness, D.width - 2 * D.wall - 4, D.shelfZ - D.floor, D.motorRibX, D.wall + 2, D.floor), baseMat, true);
    const brassInsertMat = makeMat('#d9a441', { roughness: 0.28, metalness: 0.92 });
    for (const [bx, by] of [[3.2, 3.2], [48.8, 3.2], [3.2, 32.8], [48.8, 32.8]]) {
      this.addMesh(baseG, 'base_shell', cylInScad(2.8, 3.2, bx, by, D.splitZ - 3.2, 18), brassInsertMat, false);
    }

    // 2. Magnetic breakaway bag-strap clip (slides away when claspOpen = true!)
    const clipG = this.createPartGroup('bag_strap_clip');
    const clipMat = makeMat('#3b4554', { roughness: 0.56, metalness: 0.16, bumpMap: shellGrain, bumpScale: 0.08 });
    const cx = (D.length - D.clipLength) / 2;
    const cy = (D.width - D.clipWidth) / 2;
    this.addMesh(clipG, 'bag_strap_clip', boxInScad(D.clipLength, D.clipWidth, D.clipThickness, cx, cy, -D.clipHeight), clipMat, true);
    this.addMesh(clipG, 'bag_strap_clip', boxInScad(D.clipThickness + 1.0, D.clipWidth, D.clipHeight, cx, cy, -D.clipHeight), clipMat, true);
    // Dual neodymium breakaway magnet discs (visual realism!)
    const magMat = makeMat('#e2e8f0', { roughness: 0.14, metalness: 0.96 });
    this.addMesh(clipG, 'bag_strap_clip', cylInScad(4.2, 1.0, D.length / 2 - 6, D.width / 2, -1.0, 24), magMat);
    this.addMesh(clipG, 'bag_strap_clip', cylInScad(4.2, 1.0, D.length / 2 + 6, D.width / 2, -1.0, 24), magMat);

    // 3. Keyring loop with metallic inner eyelet sleeve
    const ringG = this.createPartGroup('keyring_loop');
    const ringMat = makeMat('#3b4554', { roughness: 0.56, metalness: 0.18, bumpMap: shellGrain, bumpScale: 0.08 });
    const ringShape = roundedRectShape(D.keyringLength + 1, D.keyringWidth, D.keyringWidth / 2);
    ringShape.holes.push(circleHole(D.keyringLength / 2 + 1, D.keyringWidth / 2, D.keyringHoleRadius));
    this.addMesh(ringG, 'keyring_loop', extrudeInScad(ringShape, D.keyringHeight, D.length - 1, D.width / 2 - D.keyringWidth / 2, 0), ringMat, true);
    const ringCollar = new THREE.TorusGeometry(D.keyringHoleRadius + 0.15, 0.35, 10, 28);
    ringCollar.rotateX(Math.PI / 2);
    const rcp = toThree(D.length + D.keyringLength / 2, D.width / 2, D.keyringHeight / 2);
    ringCollar.translate(rcp.x, rcp.y, rcp.z);
    this.addMesh(ringG, 'keyring_loop', ringCollar, makeMat('#cbd5e1', { roughness: 0.2, metalness: 0.92 }));

    // 4. Internal rigid shelf + opaque light baffle
    const shelfG = this.createPartGroup('internal_shelf');
    const shelfMat = makeMat('#475569', { roughness: 0.65, metalness: 0.1, bumpMap: shellGrain, bumpScale: 0.06 });
    const shelfShape = roundedRectShape(D.length - 2 * D.wall, D.width - 2 * D.wall, Math.max(1, D.cornerRadius - D.wall));
    shelfShape.holes.push(rectHole(D.length - 2 * D.wall - 3.6, 10.4, 2.6, 12.0));
    this.addMesh(shelfG, 'internal_shelf', extrudeInScad(shelfShape, D.shelfThickness, D.wall, D.wall, D.shelfZ), shelfMat, true);
    const baffleMat = makeMat('#090d16', { roughness: 0.92, metalness: 0.0 });
    const bTop = D.splitZ - (D.shelfZ + D.shelfThickness);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(10 + 2 * D.baffleThickness, D.baffleThickness, bTop, 24 - D.baffleThickness, 27.5 - D.baffleThickness, 6.6), baffleMat, true);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(D.baffleThickness, 6 + 2 * D.baffleThickness, bTop, 24 - D.baffleThickness, 27.5 - D.baffleThickness, 6.6), baffleMat, true);
    this.addMesh(shelfG, 'internal_shelf', boxInScad(D.baffleThickness, 6 + 2 * D.baffleThickness, bTop, 34, 27.5 - D.baffleThickness, 6.6), baffleMat, true);

    // 5. LiPo 302030 — brushed foil pouch with crimped edges + printed specs + translucent Kapton tape
    const lipoG = this.createPartGroup('lipo_battery');
    const foilSideMat = makeMat('#cbd5e1', { roughness: 0.24, metalness: 0.88 });
    const lipoTopMat = makeMat('#ffffff', { roughness: 0.28, metalness: 0.42, map: this.trackTex(makeLipoLabelTexture()) });
    const lipoBodyMats = [foilSideMat, foilSideMat, lipoTopMat, foilSideMat, foilSideMat, foilSideMat];
    this.addMesh(lipoG, 'lipo_battery', boxInScad(29.2, 19.0, 3.0, 14.4, 8.5, 1.6), lipoBodyMats);
    // Heat-sealed crimped aluminum flange around pouch
    this.addMesh(lipoG, 'lipo_battery', boxInScad(30.4, 20.6, 0.4, 13.8, 7.7, 2.9), foilSideMat);
    // Amber translucent Kapton tape wrapping PCM protection strip
    this.addMesh(lipoG, 'lipo_battery', boxInScad(3.0, 20.2, 3.25, 43.2, 7.9, 1.55), makeMat('#f59e0b', { roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.86 }));

    // 6. Coin vibration motor 1027 — etched stainless top + chamfered rim + eccentric pad ring
    const motorG = this.createPartGroup('vibration_motor');
    this.motorGroup = motorG;
    const motorSideMat = makeMat('#94a3b8', { roughness: 0.26, metalness: 0.9 });
    const motorCapMat = makeMat('#ffffff', { roughness: 0.3, metalness: 0.72, map: this.trackTex(makeMotorFaceTexture()) });
    this.addMesh(motorG, 'vibration_motor', cylInScad(10.0, 2.7, 7.4, 18.0, 1.6), [motorSideMat, motorCapMat, motorSideMat]);
    this.addMesh(motorG, 'vibration_motor', cylInScad(4.0, 2.9, 7.4, 18.0, 1.6), makeMat('#475569', { roughness: 0.42, metalness: 0.6 }));

    // 7. Seeed XIAO nRF52840 — silkscreen PCB, gold castellated pads, laser-etched RF shield, USB-C, U.FL, reset btn, SMD caps
    const xiaoG = this.createPartGroup('xiao_nrf52840');
    const pcbEdgeMat = makeMat('#0d5129', { roughness: 0.6, metalness: 0.1 });
    const pcbTopMat = makeMat('#ffffff', { roughness: 0.46, metalness: 0.12, map: this.trackTex(makeXiaoPcbTexture()) });
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(21.0, 17.8, 1.2, D.wall, (D.width - 17.8) / 2, 6.6), [pcbEdgeMat, pcbEdgeMat, pcbTopMat, pcbEdgeMat, pcbEdgeMat, pcbEdgeMat]);

    // 14 gold castellated edge pads (7 each side)
    const goldMat = makeMat('#eab308', { roughness: 0.22, metalness: 0.94 });
    const pcbY0 = (D.width - 17.8) / 2;
    for (let i = 0; i < 7; i++) {
      const px = D.wall + 2.4 + i * 2.54;
      this.addMesh(xiaoG, 'xiao_nrf52840', cylInScad(1.3, 1.25, px, pcbY0, 6.6, 12), goldMat);
      this.addMesh(xiaoG, 'xiao_nrf52840', cylInScad(1.3, 1.25, px, pcbY0 + 17.8, 6.6, 12), goldMat);
    }

    // Stainless USB-C receptacle with black tongue + gold contact bar
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(7.4, 8.9, 3.2, D.wall, D.width / 2 - 4.45, 7.8), makeMat('#e2e8f0', { roughness: 0.18, metalness: 0.94 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(0.6, 6.7, 1.8, D.wall - 0.06, D.width / 2 - 3.35, 8.5), makeMat('#09090b', { roughness: 0.85 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(0.4, 5.2, 0.35, D.wall - 0.08, D.width / 2 - 2.6, 9.2), goldMat);

    // Laser-etched Nordic nRF52840 RF shield can
    const shieldSideMat = makeMat('#cbd5e1', { roughness: 0.25, metalness: 0.88 });
    const shieldTopMat = makeMat('#ffffff', { roughness: 0.28, metalness: 0.72, map: this.trackTex(makeRfShieldTexture()) });
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(9.2, 9.2, 2.0, D.wall + 8.8, D.width / 2 - 4.6, 7.8), [shieldSideMat, shieldSideMat, shieldTopMat, shieldSideMat, shieldSideMat, shieldSideMat]);

    // Tiny SMD tactile RESET button + U.FL antenna jack + ceramic 2.4GHz chip antenna + decoupling caps
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(2.4, 1.8, 0.9, D.wall + 5.2, D.width / 2 - 6.6, 7.8), makeMat('#e5e7eb', { roughness: 0.3, metalness: 0.8 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', cylInScad(1.8, 0.9, D.wall + 19.2, D.width / 2 - 4.8, 7.8, 16), goldMat);
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(3.2, 1.6, 1.0, D.wall + 17.5, D.width / 2 + 1.0, 7.8), makeMat('#b45309', { roughness: 0.38, metalness: 0.2 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(1.6, 0.8, 0.6, D.wall + 5.4, D.width / 2 + 4.8, 7.8), makeMat('#d97706', { roughness: 0.4 }));
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(1.6, 0.8, 0.6, D.wall + 7.4, D.width / 2 + 4.8, 7.8), makeMat('#18181b', { roughness: 0.5 }));

    // Onboard cyan BLE status LED (glows softly when connected, OFF when BLE lost!)
    this.bleLedMat = makeMat('#38bdf8', { roughness: 0.2, emissive: '#0ea5e9', emissiveIntensity: 1.4 });
    this.addMesh(xiaoG, 'xiao_nrf52840', boxInScad(1.6, 0.85, 0.7, D.wall + 18.8, D.width / 2 + 5.2, 7.8), this.bleLedMat);

    // 8. Motor driver — green/teal breakout, SOT-23 transistor with 3 silver gull-wing legs, SOD-123 diode w/ silver cathode band
    const drvG = this.createPartGroup('motor_driver');
    this.addMesh(drvG, 'motor_driver', boxInScad(10.0, 6.0, 0.85, 24.0, 2.5, 6.6), makeMat('#0f766e', { roughness: 0.5 }));
    this.addMesh(drvG, 'motor_driver', boxInScad(2.9, 1.4, 1.1, 25.5, 4.5, 7.45), makeMat('#18181b', { roughness: 0.38 }));
    const legMat = makeMat('#e5e7eb', { roughness: 0.2, metalness: 0.94 });
    for (const [lx, ly] of [[25.8, 4.0], [27.9, 4.0], [26.85, 5.95]]) {
      this.addMesh(drvG, 'motor_driver', boxInScad(0.5, 0.6, 0.25, lx, ly, 7.45), legMat);
    }
    this.addMesh(drvG, 'motor_driver', boxInScad(3.7, 1.6, 1.2, 29.4, 4.4, 7.45), makeMat('#27272a', { roughness: 0.38 }));
    this.addMesh(drvG, 'motor_driver', boxInScad(0.6, 1.62, 1.22, 32.1, 4.4, 7.45), legMat); // cathode stripe

    // 9. 6x6 tactile push button + metallic retaining bracket + beveled red cap (animates on press!)
    const btnG = this.createPartGroup('push_button');
    this.addMesh(btnG, 'push_button', boxInScad(6.0, 6.0, 3.6, 31.0, 18.5, 6.6), makeMat('#334155', { roughness: 0.52 }));
    this.addMesh(btnG, 'push_button', boxInScad(6.15, 6.15, 0.75, 30.92, 18.42, 10.2), makeMat('#cbd5e1', { roughness: 0.22, metalness: 0.92 }));
    for (const [tx, ty] of [[31.2, 18.7], [36.8, 18.7], [31.2, 24.3], [36.8, 24.3]]) {
      this.addMesh(btnG, 'push_button', cylInScad(0.9, 0.85, tx, ty, 10.2, 12), legMat);
    }
    this.buttonCapGroup = new THREE.Group();
    btnG.add(this.buttonCapGroup);
    const capMat = makeMat('#dc2626', { roughness: 0.32, metalness: 0.06 });
    this.addMesh(this.buttonCapGroup, 'push_button', cylInScad(6.6, 4.7, 34.0, 21.5, 10.95, 32), capMat);
    const capBevel = new THREE.TorusGeometry(2.8, 0.55, 10, 32);
    capBevel.rotateX(Math.PI / 2);
    const cbp = toThree(34.0, 21.5, 15.6);
    capBevel.translate(cbp.x, cbp.y, cbp.z);
    this.addMesh(this.buttonCapGroup, 'push_button', capBevel, capMat);

    // 10. VEML7700 light sensor — purple silkscreen PCB + glossy photodiode aperture + gold header pins
    const sensG = this.createPartGroup('ambient_light_sensor');
    const sensSideMat = makeMat('#4c1d95', { roughness: 0.55 });
    const sensTopMat = makeMat('#ffffff', { roughness: 0.45, metalness: 0.12, map: this.trackTex(makeSensorBoardTexture()) });
    this.addMesh(sensG, 'ambient_light_sensor', boxInScad(10.0, 6.0, 0.85, 24.0, 27.5, 10.2), [sensSideMat, sensSideMat, sensTopMat, sensSideMat, sensSideMat, sensSideMat]);
    this.sensorGlowMat = makeMat('#0f172a', { roughness: 0.14, metalness: 0.35, emissive: '#6366f1', emissiveIntensity: 0 });
    this.addMesh(sensG, 'ambient_light_sensor', boxInScad(6.8, 2.35, 2.1, 25.6, 29.3, 11.05), this.sensorGlowMat);
    // Tiny SMD decoupling cap beside IC
    this.addMesh(sensG, 'ambient_light_sensor', boxInScad(1.2, 0.7, 0.6, 32.6, 30.2, 11.05), makeMat('#d97706', { roughness: 0.4 }));

    // 11. Piezo siren — brushed brass diaphragm texture + outer housing + visual pulse ring
    const piezoG = this.createPartGroup('piezo_siren');
    const piezoSideMat = makeMat('#c2410c', { roughness: 0.42, metalness: 0.25 });
    const piezoFaceMat = makeMat('#ffffff', { roughness: 0.26, metalness: 0.78, map: this.trackTex(makePiezoFaceTexture()) });
    this.addMesh(piezoG, 'piezo_siren', cylInScad(12.0, 3.0, 43.0, 8.5, 10.2), [piezoSideMat, piezoFaceMat, piezoSideMat]);
    const ringGeo = new THREE.TorusGeometry(6.8, 0.38, 12, 36);
    ringGeo.rotateX(Math.PI / 2);
    const ringPos = toThree(43.0, 8.5, 15.8);
    ringGeo.translate(ringPos.x, ringPos.y, ringPos.z);
    this.sirenRingMesh = new THREE.Mesh(ringGeo, makeMat('#f97316', { transparent: true, opacity: 0, emissive: '#f97316', emissiveIntensity: 1.4 }));
    this.sirenRingMesh.userData = { partId: 'piezo_siren' };
    piezoG.add(this.sirenRingMesh);

    // 12. Alert LED — translucent warm glass dome with visible internal emitter cup
    const ledG = this.createPartGroup('alert_led');
    this.addMesh(ledG, 'alert_led', cylInScad(2.2, 2.0, 27.0, 6.0, 10.2, 16), legMat); // internal emitter cup
    this.alertLedMat = makeMat('#fef08a', { roughness: 0.14, metalness: 0.08, transparent: true, opacity: 0.88, emissive: '#facc15', emissiveIntensity: 0 });
    this.addMesh(ledG, 'alert_led', cylInScad(5.0, 3.8, 27.0, 6.0, 10.0), this.alertLedMat);
    const domeGeo = new THREE.SphereGeometry(2.5, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const domePos = toThree(27.0, 6.0, 13.8);
    domeGeo.translate(domePos.x, domePos.y, domePos.z);
    this.addMesh(ledG, 'alert_led', domeGeo, this.alertLedMat);

    // 13. Lid plate — grain texture, chamfered outer bezel, raised button guard ring, optical lens, 7 piezo holes
    const lidG = this.createPartGroup('lid');
    const lidMat = makeMat('#394454', { roughness: 0.6, metalness: 0.16, bumpMap: shellGrain, bumpScale: 0.1 });
    const lidShape = roundedRectShape(D.length, D.width, D.cornerRadius);
    lidShape.holes.push(circleHole(34.0, 21.5, D.btnHoleDiameter / 2));
    lidShape.holes.push(rectHole(24 + (10 - D.sensorWindowLength) / 2, 27.5 + (6 - D.sensorWindowWidth) / 2, D.sensorWindowLength, D.sensorWindowWidth));
    lidShape.holes.push(circleHole(43.0, 8.5, D.soundHoleDiameter / 2));
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      lidShape.holes.push(circleHole(43.0 + D.soundRingRadius * Math.cos(ang), 8.5 + D.soundRingRadius * Math.sin(ang), D.soundHoleDiameter / 2));
    }
    lidShape.holes.push(circleHole(27.0, 6.0, D.ledHoleDiameter / 2));
    this.addMesh(lidG, 'lid', extrudeInScad(lidShape, D.lidThickness, 0, 0, D.splitZ, true), lidMat, true);

    const paneMat = makeMat('#e0f2fe', { roughness: 0.08, metalness: 0.12, transparent: true, opacity: 0.36 });
    const paneMesh = new THREE.Mesh(boxInScad(D.sensorWindowLength, D.sensorWindowWidth, 0.5, 25.0, 28.0, D.splitZ + 0.55), paneMat);
    paneMesh.userData = { partId: 'lid' };
    lidG.add(paneMesh);

    const guardShape = new THREE.Shape();
    guardShape.absarc(0, 0, D.guardOuterDiameter / 2, 0, Math.PI * 2, false);
    guardShape.holes.push(circleHole(0, 0, D.guardInnerDiameter / 2));
    this.addMesh(lidG, 'lid', extrudeInScad(guardShape, D.guardHeight, 34.0, 21.5, D.height), lidMat, true);

    const ins = D.wall + D.lipClearance;
    const lipZ = D.splitZ - D.lipHeight;
    this.addMesh(lidG, 'lid', boxInScad(D.length - 2 * ins, D.lipThickness, D.lipHeight, ins, ins, lipZ), lidMat, true);
    this.addMesh(lidG, 'lid', boxInScad(D.length - 2 * ins, D.lipThickness, D.lipHeight, ins, D.width - ins - D.lipThickness, lipZ), lidMat, true);
    this.addMesh(lidG, 'lid', boxInScad(D.lipThickness, D.width - 2 * ins - 2 * D.lipThickness, D.lipHeight, D.length - ins - D.lipThickness, ins + D.lipThickness, lipZ), lidMat, true);

    // 14. Illustrative wires (NOT a wiring diagram)
    const wireG = this.createPartGroup('wires');
    const runs: Array<{ pts: [number, number, number][]; color: string }> = [
      { pts: [[45, 16, 4.0], [48.2, 16, 6.2], [44, 16, 7.6], [22.6, 15, 7.6]], color: '#ef4444' },
      { pts: [[45, 20, 4.0], [48.2, 20, 6.2], [44, 20, 7.4], [22.6, 19, 7.4]], color: '#1e293b' },
      { pts: [[12, 18, 3.0], [47.5, 18, 4.0], [47.5, 10, 7.2], [29, 5.5, 7.2]], color: '#f97316' },
      { pts: [[22.6, 22, 7.8], [26, 25, 8.6], [29, 28.5, 10.6]], color: '#3b82f6' },
      { pts: [[22.6, 20, 7.8], [27, 21.5, 8.4], [31, 21.5, 8.4]], color: '#22c55e' },
      { pts: [[22.6, 11, 7.8], [34, 10, 8.6], [42, 8.5, 10.6]], color: '#a855f7' },
      { pts: [[22.6, 13, 7.8], [25, 7.0, 8.8], [27, 6.0, 10.1]], color: '#eab308' },
    ];
    for (const r of runs) {
      const curve = new THREE.CatmullRomCurve3(r.pts.map(([x, y, z]) => toThree(x, y, z)));
      const geo = new THREE.TubeGeometry(curve, 24, 0.34, 10, false);
      this.addMesh(wireG, 'wires', geo, makeMat(r.color, { roughness: 0.48, metalness: 0.08 }));
    }
  }

  public setState(next: JugnuVisualState) {
    this.state = { ...next };
    for (const mat of this.shellMaterials) {
      mat.transparent = next.xray;
      mat.opacity = next.xray ? 0.2 : 1.0;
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
    const pos = target.clone().add(dir.multiplyScalar(64));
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
    this.currentBtnPress += ((this.state.buttonPressed ? 1 : 0) - this.currentBtnPress) * 0.25;
    this.currentClaspOpen += ((this.state.claspOpen ? 1 : 0) - this.currentClaspOpen) * 0.15;

    for (const spec of JUGNU_PARTS) {
      const g = this.partGroups.get(spec.id);
      if (!g) continue;
      let yOff = this.currentExplode * 28 * spec.explodeLayer;
      if (spec.id === 'lid') yOff += this.currentOpen * 24;
      if (spec.id === 'bag_strap_clip') yOff -= this.currentClaspOpen * 18;
      g.position.y = yOff;
    }

    // Physical button depression
    this.buttonCapGroup.position.y = -this.currentBtnPress * 1.4;

    // Live ambient light slider subtly dims/brightens studio lighting over the tag
    const luxNorm = Math.max(0, Math.min(1, (this.state.ambientLux ?? 45) / 100));
    this.keyLight.intensity = 0.55 + luxNorm * 1.85;
    this.hemiLight.intensity = 0.65 + luxNorm * 0.7;

    // Onboard cyan BLE status LED
    const bleOn = this.state.bleConnected !== false;
    this.bleLedMat.emissiveIntensity = bleOn
      ? (this.reducedMotion ? 1.2 : 0.45 + 1.1 * (0.5 + 0.5 * Math.sin(timeMs * 0.004)))
      : 0;

    // Motor buzz preview (visual only)
    if (this.state.pulseMotor && !this.reducedMotion) {
      this.motorGroup.position.x = Math.sin(timeMs * 0.055) * 0.4;
      this.motorGroup.position.z = Math.cos(timeMs * 0.048) * 0.22;
    } else {
      this.motorGroup.position.x = 0;
      this.motorGroup.position.z = 0;
    }

    // Alert LED flash strictly capped at 2.0 Hz (under 3 Hz safety limit)
    if (this.state.flashAlertLed) {
      const on = this.reducedMotion ? true : Math.floor(timeMs / 250) % 2 === 0;
      this.alertLedMat.emissiveIntensity = on ? 2.4 : 0.1;
    } else {
      this.alertLedMat.emissiveIntensity = 0;
    }

    // Light sensor reacts softly when measuring dark conditions or during mapping tour
    this.sensorGlowMat.emissiveIntensity = this.state.highlightSensor
      ? 1.15
      : (luxNorm < 0.08 ? 0.55 : 0);

    // Visual siren pulse (NO real sound)
    const sMat = this.sirenRingMesh.material as THREE.MeshStandardMaterial;
    if (this.state.pulseSiren) {
      sMat.opacity = this.reducedMotion ? 0.65 : 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(timeMs * 0.009));
      const sc = this.reducedMotion ? 1 : 1 + 0.32 * (0.5 + 0.5 * Math.sin(timeMs * 0.009));
      this.sirenRingMesh.scale.set(sc, 1, sc);
    } else {
      sMat.opacity = 0;
    }

    // Highlight hovered / selected part across multi-material meshes too
    for (const m of this.allMeshes) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const pid = m.userData.partId as JugnuPartId;
      for (const raw of mats) {
        const mat = raw as THREE.MeshStandardMaterial;
        if (mat === this.alertLedMat || mat === this.sensorGlowMat || mat === this.bleLedMat) continue;
        if (pid === this.state.selectedId) {
          mat.emissive.set('#f59e0b');
          mat.emissiveIntensity = 0.28;
        } else if (pid === this.hoveredId) {
          mat.emissive.set('#fbbf24');
          mat.emissiveIntensity = 0.16;
        } else {
          mat.emissiveIntensity = 0;
        }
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
    for (const tex of this.textures) tex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
