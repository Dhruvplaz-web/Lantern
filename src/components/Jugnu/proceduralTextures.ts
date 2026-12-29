import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Matte green FR-4 PCB with silkscreen traces, pin labels, and copper pads for Seeed XIAO nRF52840. */
export function makeXiaoPcbTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 434);
  ctx.fillStyle = '#0f5c30';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle woven fiberglass FR-4 grain
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < c.height; y += 6) ctx.fillRect(0, y, c.width, 1);
  for (let x = 0; x < c.width; x += 6) ctx.fillRect(x, 0, 1, c.height);

  // Copper routing traces under solder mask
  ctx.strokeStyle = '#187842';
  ctx.lineWidth = 4;
  const traces: number[][][] = [
    [[70, 50], [160, 50], [210, 100], [320, 100]],
    [[140, 380], [220, 300], [340, 300]],
    [[260, 50], [260, 140], [360, 140]],
    [[180, 390], [180, 330], [390, 330]],
    [[410, 60], [410, 160], [470, 160]],
  ];
  for (const pts of traces) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  // Gold edge castellated pads (7 per long edge)
  for (let i = 0; i < 7; i++) {
    const px = 42 + i * 68;
    for (const py of [0, c.height - 26]) {
      ctx.fillStyle = '#eab308';
      ctx.fillRect(px, py, 34, 26);
      ctx.fillStyle = '#a16207';
      ctx.fillRect(px + 6, py + (py === 0 ? 4 : 6), 22, 16);
    }
  }

  // Silkscreen border & text
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(200, 96, 224, 236);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('XIAO', 428, 175);
  ctx.font = 'bold 14px monospace';
  ctx.fillText('nRF52840', 424, 200);
  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('BLE 5.3', 426, 224);

  const topLabels = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6'];
  const botLabels = ['5V', 'GND', '3V3', 'D10', 'D9', 'D8', 'D7'];
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 15px monospace';
  topLabels.forEach((lbl, i) => ctx.fillText(lbl, 47 + i * 68, 46));
  botLabels.forEach((lbl, i) => ctx.fillText(lbl, 40 + i * 68, c.height - 34));

  return toTex(c);
}

/** Laser-etched brushed aluminum shield can for Nordic nRF52840 module. */
export function makeRfShieldTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#e5e7eb');
  g.addColorStop(0.5, '#cbd5e1');
  g.addColorStop(1, '#94a3b8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 256; i += 3) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('NORDIC', 64, 96);
  ctx.font = 'bold 28px monospace';
  ctx.fillText('nRF52840', 48, 134);
  ctx.font = '16px monospace';
  ctx.fillText('2.4GHz BLE 5.3', 56, 168);
  ctx.font = '12px monospace';
  ctx.fillText('FCC / CONCEPT', 76, 198);
  return toTex(c);
}

/** Realistic silver foil LiPo 302030 pouch label with warning markings. */
export function makeLipoLabelTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 340);
  const g = ctx.createLinearGradient(0, 0, 0, 340);
  g.addColorStop(0, '#d8dde6');
  g.addColorStop(0.45, '#eef2f6');
  g.addColorStop(1, '#b8c1cf');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle horizontal brushed sheen
  ctx.fillStyle = 'rgba(0,0,0,0.03)';
  for (let y = 0; y < 340; y += 4) ctx.fillRect(0, y, 512, 1);

  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 38px monospace';
  ctx.fillText('Li-Po  302030', 54, 98);
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('3.7V   ~120mAh (est.)', 54, 152);
  ctx.fillStyle = '#475569';
  ctx.font = '20px monospace';
  ctx.fillText('0.44 Wh · PCM PROTECTED', 54, 198);
  ctx.fillText('CONCEPT ESTIMATE — UNTESTED', 54, 232);

  // Polarity badges near protection end
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('+', 440, 128);
  ctx.fillStyle = '#0f172a';
  ctx.fillText('−', 440, 224);

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, 472, 300);
  return toTex(c);
}

/** Deep-purple VEML7700 breakout PCB silkscreen. */
export function makeSensorBoardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 160);
  ctx.fillStyle = '#581c87';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 236, 140);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('VEML7700', 22, 46);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#e9d5ff';
  ctx.fillText('I2C LUX SENSOR', 22, 70);
  ctx.fillStyle = '#eab308';
  ['VIN', 'GND', 'SCL', 'SDA'].forEach((lbl, i) => {
    const x = 32 + i * 56;
    ctx.beginPath();
    ctx.arc(x, 126, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#581c87';
    ctx.beginPath();
    ctx.arc(x, 126, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(lbl, x - 12, 108);
    ctx.fillStyle = '#eab308';
  });
  return toTex(c);
}

/** Brushed brass piezo acoustic diaphragm texture. */
export function makePiezoFaceTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;
  const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 124);
  g.addColorStop(0, '#fef3c7');
  g.addColorStop(0.54, '#e2e8f0');
  g.addColorStop(0.58, '#d97706');
  g.addColorStop(0.95, '#b45309');
  g.addColorStop(1, '#78350f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 2;
  for (const r of [24, 52, 74, 96, 114]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return toTex(c);
}

/** Stainless coin vibration motor etched top cap. */
export function makeMotorFaceTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 128);
  g.addColorStop(0, '#cbd5e1');
  g.addColorStop(0.7, '#94a3b8');
  g.addColorStop(1, '#475569');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  for (const r of [34, 66, 98, 118]) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('1027', 92, 102);
  ctx.font = 'bold 18px monospace';
  ctx.fillText('3V DC', 96, 178);
  return toTex(c);
}

/** Micro-textured matte nylon / SLS enclosure bump map so shells look physically molded. */
export function makeShellGrainTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const img = ctx.createImageData(256, 256);
  // Deterministic LCG noise (zero Math.random flicker across rebuilds)
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = 112 + (seed % 32);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = toTex(c, false);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}
