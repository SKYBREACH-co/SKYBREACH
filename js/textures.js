// Every texture in the game is drawn on a canvas here, once, at boot.
import * as THREE from 'three';
import { mulberry32, Simplex, clamp } from './utils.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c, { srgb = true, repeat = null, flipY = true, mip = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = flipY;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = aniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- Airliner livery
// UV convention (shared with models/airliner.js):
//   u = theta / 2PI, theta measured from the top, increasing towards -X (clockwise seen from the nose)
//   v = (z + 32) / 64. Canvas: x = u * W, y = (1 - v) * H (flipY true), so the tail is at the top of the canvas.
// Surface position for (theta, z): x = -r sin(theta), y = cy + r cos(theta).
export const LIVERY = {
  windowTheta: Math.acos(0.35 / 2.95),
  doors: [-25.9, -13.7, -1.6, 14.9],
  doorWidth: 1.07,
  windows: []          // filled by makeLivery: { z, lit } for every passenger window, so the cabin matches the blinds
};

export function makeLivery(size) {
  const H = size, W = size / 4;              // H along the fuselage, W around it
  const c = canvas(W, H), g = c.getContext('2d');
  const em = canvas(W, H), ge = em.getContext('2d');
  const rng = mulberry32(917);
  const xOf = (theta) => (theta / (Math.PI * 2)) * W;
  const yOf = (z) => (1 - (z + 32) / 64) * H;
  const pxPerM_v = H / 64;
  const pxPerRad = W / (Math.PI * 2);
  const D = Math.PI / 180;

  // base white
  g.fillStyle = '#F4F5F7';
  g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);

  // navy belly and sweeping teal/gold cheatline, rising towards the tail
  for (let row = 0; row < H; row++) {
    const z = 32 - (row / H) * 64;
    const sweep = clamp((z - 4) / 26, 0, 1);               // 0 forward of z=4, 1 at the tail
    const sw = sweep * sweep * 38 * D;                       // cheatline rises up the side
    const nose = clamp((-z - 22) / 10, 0, 1);                // dips slightly at the nose
    const belly0 = 104 * D - sw + nose * 6 * D;
    const teal0 = belly0 - 7 * D, gold0 = belly0 - 2.2 * D;
    for (const side of [1, -1]) {
      const a0 = side > 0 ? belly0 : 2 * Math.PI - belly0;
      const x0 = xOf(Math.min(a0, 2 * Math.PI - a0)), x1 = xOf(Math.max(a0, 2 * Math.PI - a0));
      if (side > 0) { g.fillStyle = '#14213D'; g.fillRect(x0, row, x1 - x0, 1); }
      // teal band
      const t0 = side > 0 ? teal0 : 2 * Math.PI - gold0;
      const t1 = side > 0 ? gold0 : 2 * Math.PI - teal0;
      g.fillStyle = '#12A3A8'; g.fillRect(xOf(t0), row, xOf(t1) - xOf(t0), 1);
      const g0 = side > 0 ? gold0 : 2 * Math.PI - belly0;
      const g1 = side > 0 ? belly0 : 2 * Math.PI - gold0;
      g.fillStyle = '#D4A64A'; g.fillRect(xOf(g0), row, xOf(g1) - xOf(g0) + 0.5, 1);
    }
  }

  // passenger windows (dark), with warm emissive where lit and blinds down on ~30%
  const wt = LIVERY.windowTheta;
  const ww = 0.25 * pxPerM_v, wh = (0.35 / 2.95) * pxPerRad;
  LIVERY.windows.length = 0;
  for (let z = -22; z <= 12.6; z += 0.53) {
    if (LIVERY.doors.some((d) => Math.abs(z - d) < 0.9)) continue;
    const lit = rng() > 0.3;
    LIVERY.windows.push({ z, lit });
    for (const theta of [wt, 2 * Math.PI - wt]) {
      const cx = xOf(theta), cy = yOf(z);
      roundRect(g, cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww, wh) * 0.4);
      g.fillStyle = '#0E1626'; g.fill();
      g.strokeStyle = 'rgba(120,130,140,0.6)'; g.lineWidth = Math.max(0.5, ww * 0.08); g.stroke();
      if (lit) {
        roundRect(ge, cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww, wh) * 0.4);
        ge.fillStyle = 'rgb(255,' + (170 + Math.floor(rng() * 30)) + ',' + (95 + Math.floor(rng() * 25)) + ')';
        ge.fill();
      }
    }
  }

  // door outlines and RESCUE corner marks
  const dh0 = Math.acos(1.2 / 2.95), dh1 = Math.acos(-0.7 / 2.95);
  for (const dz of LIVERY.doors) {
    for (const side of [1, -1]) {
      const a0 = side > 0 ? dh0 : 2 * Math.PI - dh1, a1 = side > 0 ? dh1 : 2 * Math.PI - dh0;
      const x0 = xOf(a0), x1 = xOf(a1);
      const w = dz === -1.6 ? 0.6 : LIVERY.doorWidth;
      const y0 = yOf(dz + w / 2), y1 = yOf(dz - w / 2);
      const top = side > 0 ? x0 : x1;
      g.strokeStyle = 'rgba(70,78,90,0.85)';
      g.lineWidth = Math.max(1, pxPerM_v * 0.025);
      roundRect(g, x0, y0, x1 - x0, y1 - y0, Math.min(x1 - x0, y1 - y0) * 0.15);
      g.stroke();
      // window in the door
      if (dz !== -1.6) {
        const cx = xOf(side > 0 ? wt : 2 * Math.PI - wt), cy = (y0 + y1) / 2;
        roundRect(g, cx - wh / 2, cy - ww / 2, wh, ww, ww * 0.4); g.fillStyle = '#0E1626'; g.fill();
      }
      // handle
      g.fillStyle = 'rgba(60,64,70,0.9)';
      g.fillRect((x0 + x1) / 2 - 1, y1 - (y1 - y0) * 0.25, 3, Math.max(2, pxPerM_v * 0.2));
      void top;
    }
  }
  const rescue = (zc, theta) => {
    const cx = xOf(theta), cy = yOf(zc);
    const sw = pxPerM_v * 0.6, sh = pxPerRad * (0.6 / 2.95), L = Math.min(sw, sh) * 0.35;
    g.strokeStyle = '#F2C230'; g.lineWidth = Math.max(1.5, pxPerM_v * 0.05);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const px = cx + sx * sh / 2, py = cy + sy * sw / 2;
      g.beginPath(); g.moveTo(px - sx * L, py); g.lineTo(px, py); g.lineTo(px, py - sy * L); g.stroke();
    }
  };
  rescue(6, 60 * D); rescue(6, 300 * D); rescue(-18, 60 * D); rescue(-18, 300 * D);

  // titles: AURORA ATLANTIC above the windows, both sides, reading nose to tail on the left and tail to nose on the right
  const titleTheta = 63 * D;
  const fontPx = (0.95 / 2.95) * pxPerRad;
  const drawSideText = (text, z0, z1, theta, side, font, colour) => {
    const cx = xOf(side > 0 ? theta : 2 * Math.PI - theta);
    const cy = yOf((z0 + z1) / 2);
    g.save();
    g.translate(cx, cy);
    g.rotate(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.font = font;
    g.fillStyle = colour;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const targetLen = Math.abs(z1 - z0) * pxPerM_v;
    const m = g.measureText(text).width;
    g.scale(targetLen / m, 1);
    g.fillText(text, 0, 0);
    g.restore();
  };
  for (const side of [1, -1]) {
    drawSideText('AURORA ATLANTIC', -21, -3, titleTheta, side, '900 ' + Math.round(fontPx) + 'px -apple-system, "Segoe UI", Arial, sans-serif', '#14213D');
    drawSideText('G-AURA', 19, 23.5, 72 * D, side, '700 ' + Math.round(fontPx * 0.45) + 'px "Segoe UI", Arial, sans-serif', '#14213D');
  }
  // aurora swirl near the nose on both sides
  for (const side of [1, -1]) {
    const cx = xOf(side > 0 ? titleTheta : 2 * Math.PI - titleTheta), cy = yOf(-23.4);
    g.save(); g.translate(cx, cy); g.scale(1, pxPerM_v / pxPerRad * 2.95);
    drawSwirl(g, fontPx * 0.7);
    g.restore();
  }

  // cockpit windows painted dark (glass meshes sit on top)
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const z0 = -29.6 + i * 0.75, th0 = 44 * D - i * 3 * D, th1 = 63 * D - i * 1 * D;
      const x0 = xOf(side > 0 ? th0 : 2 * Math.PI - th1), x1 = xOf(side > 0 ? th1 : 2 * Math.PI - th0);
      g.fillStyle = '#0B1220';
      g.fillRect(x0, yOf(z0 + 0.66), x1 - x0, yOf(z0) - yOf(z0 + 0.66));
    }
  }

  const map = tex(c, { aniso: 8 });
  const emissive = tex(em, { aniso: 8 });
  return { map, emissive, canvas: c };
}

function drawSwirl(g, R) {
  const cols = ['#12A3A8', '#2FD4C0', '#D4A64A'];
  for (let k = 0; k < 3; k++) {
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, a = t * Math.PI * 1.6 + k * 2.1, r = R * (0.25 + 0.75 * t);
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.strokeStyle = cols[k]; g.lineWidth = R * 0.22; g.lineCap = 'round'; g.stroke();
  }
}

function roundRect(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// Panel lines and rivets as a subtle normal map. One tile = 4 seams around x 8 seams along.
export function makePanelNormal(size = 512, seamsU = 4, seamsV = 8, repeat = [5, 16]) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, size, size);
  const du = size / seamsU, dv = size / seamsV;
  for (let i = 0; i < seamsU; i++) {
    const x = Math.round(i * du);
    g.fillStyle = 'rgb(96,128,240)'; g.fillRect(x - 1, 0, 1, size);
    g.fillStyle = 'rgb(160,128,240)'; g.fillRect(x + 1, 0, 1, size);
  }
  for (let j = 0; j < seamsV; j++) {
    const y = Math.round(j * dv);
    g.fillStyle = 'rgb(128,96,240)'; g.fillRect(0, y - 1, size, 1);
    g.fillStyle = 'rgb(128,160,240)'; g.fillRect(0, y + 1, size, 1);
  }
  // rivet rows beside each seam
  for (let j = 0; j < seamsV; j++) {
    for (let x = 0; x < size; x += 6) {
      const y = Math.round(j * dv) + 4;
      g.fillStyle = 'rgb(112,112,250)'; g.fillRect(x, y, 1, 1);
      g.fillStyle = 'rgb(144,144,250)'; g.fillRect(x + 1, y + 1, 1, 1);
    }
  }
  return tex(c, { srgb: false, repeat });
}

/** Paint wear for an airliner skin (roughness in G): faint streaks along the airflow and a mottled polish. */
export function makePaintWear(size = 256, seed = 11) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(seed));
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, a = u * Math.PI * 2, b = v * Math.PI * 2;
    // streaks: fast across the flow (u), slow along it (v); tileable on a torus
    const streak = sx.noise3(Math.cos(a) * 9, Math.sin(a) * 9, Math.cos(b) * 0.8 + Math.sin(b) * 0.6);
    const mottle = sx.noise3(Math.cos(a) * 2.5 + 5, Math.sin(a) * 2.5, Math.sin(b) * 2.5 + Math.cos(b) * 1.5);
    const r = clamp(0.36 + streak * 0.09 + mottle * 0.06, 0.2, 0.6);
    const i = (y * size + x) * 4;
    img.data[i] = 255; img.data[i + 1] = Math.round(r * 255); img.data[i + 2] = 0; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, { srgb: false, repeat: [4, 3] });
}

export function makeCamo(colours, size = 512, seed = 7) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(seed));
  const img = g.createImageData(size, size);
  const cols = colours.map((h) => new THREE.Color(h));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      // tileable by sampling on a torus
      const a = u * Math.PI * 2, b = v * Math.PI * 2;
      const n1 = sx.noise3(Math.cos(a) * 1.6, Math.sin(a) * 1.6, Math.cos(b) * 1.6 + Math.sin(b) * 0.9);
      const n2 = sx.noise3(Math.cos(a) * 3.2 + 9, Math.sin(a) * 3.2, Math.sin(b) * 3.2 + 4);
      const n = n1 * 0.7 + n2 * 0.3;
      const col = n < -0.15 ? cols[0] : n < 0.25 ? cols[1] : cols[2];
      const grain = (sx.noise2(x * 0.9, y * 0.9) * 0.04);
      const i = (y * size + x) * 4;
      img.data[i] = clamp((col.r + grain) * 255, 0, 255);
      img.data[i + 1] = clamp((col.g + grain) * 255, 0, 255);
      img.data[i + 2] = clamp((col.b + grain) * 255, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // convert from linear-ish colour objects back to sRGB bytes: Color stores linear, so redraw with getStyle
  const out = canvas(size, size), go = out.getContext('2d');
  go.drawImage(c, 0, 0);
  const d = go.getImageData(0, 0, size, size);
  for (let i = 0; i < d.data.length; i += 4) {
    for (let k = 0; k < 3; k++) d.data[i + k] = Math.round(Math.pow(d.data[i + k] / 255, 1 / 2.2) * 255);
  }
  go.putImageData(d, 0, 0);
  return tex(out, { repeat: [2, 2] });
}

export function makeCarpet(size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#3A3F58'; g.fillRect(0, 0, size, size);
  const rng = mulberry32(31);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    g.fillRect(rng() * size, rng() * size, 1, 1);
  }
  g.strokeStyle = 'rgba(120,130,190,0.35)'; g.lineWidth = 2;
  for (let y = 0; y < size; y += 32) for (let x = 0; x < size; x += 32) {
    g.beginPath(); g.moveTo(x + 16, y + 4); g.lineTo(x + 28, y + 16); g.lineTo(x + 16, y + 28); g.lineTo(x + 4, y + 16); g.closePath(); g.stroke();
  }
  g.fillStyle = 'rgba(212,166,74,0.25)';
  for (let y = 0; y < size; y += 32) for (let x = 0; x < size; x += 32) g.fillRect(x + 15, y + 15, 2, 2);
  return tex(c, { repeat: [3, 40] });
}

export function makeSeatFabric(size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#2C3E66'; g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) { g.fillStyle = y % 4 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)'; g.fillRect(0, y, size, 1); }
  for (let x = 0; x < size; x += 2) { g.fillStyle = x % 4 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(x, 0, 1, size); }
  g.fillStyle = 'rgba(18,163,168,0.25)';
  for (let y = 8; y < size; y += 32) g.fillRect(0, y, size, 3);
  return tex(c, { repeat: [1, 1] });
}

// Seat-back moving map, shared by every screen; call update(t) at a low rate.
export function makeScreen() {
  const c = canvas(256, 160), g = c.getContext('2d');
  const t = tex(c, { mip: false });
  let lastDraw = -1;
  const draw = (time) => {
    g.fillStyle = '#071226'; g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#0E2A4A';
    g.beginPath(); g.moveTo(0, 110); g.bezierCurveTo(60, 90, 90, 130, 140, 100); g.bezierCurveTo(180, 80, 220, 120, 256, 95); g.lineTo(256, 160); g.lineTo(0, 160); g.fill();
    g.fillStyle = '#16364F';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(80, 0); g.bezierCurveTo(70, 30, 30, 50, 0, 40); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.setLineDash([4, 4]); g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(30, 30); g.quadraticCurveTo(128, -10, 230, 120); g.stroke(); g.setLineDash([]);
    const p = 0.55 + Math.sin(time * 0.01) * 0.02;
    const px = 30 + (230 - 30) * p, py = 30 + (120 - 30) * p * p - 20 * Math.sin(p * Math.PI);
    g.fillStyle = '#FFB547';
    g.save(); g.translate(px, py); g.rotate(0.6); g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.restore();
    g.fillStyle = '#9FC3E6'; g.font = '11px monospace';
    g.fillText('ALT 10000 FT   GS 165 KT', 8, 150);
    g.fillText('AURORA 917', 8, 14);
    t.needsUpdate = true;
  };
  draw(0);
  return { texture: t, update: (time) => { const k = Math.floor(time / 10); if (k !== lastDraw) { lastDraw = k; draw(time); } } };
}

export function makeCloudPuff(size = 128, seed = 3) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(seed));
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 2 - 1, v = y / size * 2 - 1;
    const r = Math.sqrt(u * u + v * v * 1.3);
    const n = sx.fbm2(x * 0.045, y * 0.045, 4) * 0.5 + 0.5;
    let a = clamp(1 - r, 0, 1);
    a = Math.pow(a, 0.9) * clamp(n * 1.6 - 0.15, 0, 1);
    const i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
  }
  g.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}

export function makeMoon(size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(11));
  const R = size * 0.28, cx = size / 2, cy = size / 2;
  // glow
  const grd = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, size / 2);
  grd.addColorStop(0, 'rgba(200,215,255,0.35)'); grd.addColorStop(1, 'rgba(200,215,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x - cx) / R, dy = (y - cy) / R, d = dx * dx + dy * dy;
    if (d > 1) continue;
    const n = sx.fbm2(x * 0.03, y * 0.03, 5);
    let b = 0.86 + n * 0.18;
    // craters
    for (const [ux, uy, ur] of [[-0.3, -0.2, 0.22], [0.35, 0.3, 0.16], [0.1, -0.5, 0.12], [-0.45, 0.4, 0.1], [0.5, -0.15, 0.09]]) {
      const cd = Math.hypot(dx - ux, dy - uy) / ur;
      if (cd < 1) b -= 0.16 * (1 - cd * cd);
    }
    const limb = Math.sqrt(1 - d);
    b *= 0.75 + 0.25 * limb;
    const i = (y * size + x) * 4;
    const a = clamp((1 - d) * 12, 0, 1);
    img.data[i] = Math.round(lerpN(img.data[i], 235 * b, a));
    img.data[i + 1] = Math.round(lerpN(img.data[i + 1], 238 * b, a));
    img.data[i + 2] = Math.round(lerpN(img.data[i + 2], 248 * b, a));
    img.data[i + 3] = Math.round(lerpN(img.data[i + 3], 255, a));
  }
  g.putImageData(img, 0, 0);
  return tex(c);
}
function lerpN(a, b, t) { return a + (b - a) * t; }

export function makeGlow(size = 64, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = canvas(size, size), g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner); grd.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.5)')); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  return tex(c, { srgb: false });
}

export function makeFlare(size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  const h = size / 2;
  const grd = g.createRadialGradient(h, h, 0, h, h, h);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.08, 'rgba(255,255,255,0.8)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'lighter';
  const streak = g.createLinearGradient(0, h, size, h);
  streak.addColorStop(0, 'rgba(255,255,255,0)'); streak.addColorStop(0.5, 'rgba(255,255,255,0.55)'); streak.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = streak; g.fillRect(0, h - 1.5, size, 3);
  return tex(c, { srgb: false });
}

export function makeStar(size = 64) {
  const c = canvas(size, size), g = c.getContext('2d');
  const h = size / 2;
  g.translate(h, h);
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 4 * (i ? 1 : 0));
    const grd = g.createLinearGradient(-h, 0, h, 0);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.5, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(-h, -size * (i % 2 ? 0.03 : 0.06), size, size * (i % 2 ? 0.06 : 0.12));
  }
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, h * 0.5);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(0, 0, h * 0.5, 0, Math.PI * 2); g.fill();
  return tex(c, { srgb: false });
}

// Noise texture for dust beams, smoke and sea normals.
export function makeNoise(size = 128, scale = 0.06, seed = 5, srgb = false) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(seed));
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = x / size * Math.PI * 2, b = y / size * Math.PI * 2;
    const n = sx.noise3(Math.cos(a) * size * scale / 6.28, Math.sin(a) * size * scale / 6.28, Math.cos(b) * 2 + Math.sin(b) * 2) * 0.5 + 0.5;
    const i = (y * size + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(n * 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, { srgb, repeat: [1, 1] });
}

export function makeSeaNormal(size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(77));
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = x / size * Math.PI * 2, b = y / size * Math.PI * 2;
    h[y * size + x] = sx.noise3(Math.cos(a) * 3, Math.sin(a) * 3, Math.cos(b) * 3 + Math.sin(b) * 1.7) +
      0.5 * sx.noise3(Math.cos(a) * 7 + 3, Math.sin(a) * 7, Math.sin(b) * 7);
  }
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = h[y * size + ((x + size - 1) % size)], xr = h[y * size + ((x + 1) % size)];
    const yu = h[((y + size - 1) % size) * size + x], yd = h[((y + 1) % size) * size + x];
    let nx = (xl - xr) * 2.0, ny = (yu - yd) * 2.0, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, { srgb: false, repeat: [1, 1] });
}

// Six blood splat shapes in one 3x2 atlas: drops, streak, smear, splash, spray, handprint.
export function makeBloodSplats(cell = 128) {
  const c = canvas(cell * 3, cell * 2), g = c.getContext('2d');
  const rng = mulberry32(666);
  const blob = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  g.fillStyle = '#fff';
  // 0: scattered drops
  for (let i = 0; i < 26; i++) { const a = rng() * 6.28, d = rng() * cell * 0.42; blob(cell / 2 + Math.cos(a) * d, cell / 2 + Math.sin(a) * d, 1 + rng() * cell * 0.05); }
  blob(cell / 2, cell / 2, cell * 0.16);
  // 1: streak
  g.save(); g.translate(cell * 1.5, cell / 2);
  for (let i = 0; i < 18; i++) { const t = i / 17; blob(-cell * 0.4 + t * cell * 0.8, (rng() - 0.5) * 6, cell * 0.11 * (1 - t * 0.85)); }
  for (let i = 0; i < 12; i++) blob(rng() * cell * 0.9 - cell * 0.45, (rng() - 0.5) * cell * 0.4, 1 + rng() * 3);
  g.restore();
  // 2: smear
  g.save(); g.translate(cell * 2.5, cell / 2); g.globalAlpha = 0.85;
  for (let i = 0; i < 40; i++) { const t = i / 39; g.fillRect(-cell * 0.42 + t * cell * 0.84, -cell * 0.18 + Math.sin(t * 5) * 4, 3, cell * 0.36 * (0.6 + rng() * 0.4)); }
  g.restore(); g.globalAlpha = 1;
  // 3: big splash
  g.save(); g.translate(cell * 0.5, cell * 1.5);
  blob(0, 0, cell * 0.22);
  for (let i = 0; i < 14; i++) { const a = rng() * 6.28, L = cell * (0.22 + rng() * 0.22); g.save(); g.rotate(a); g.fillRect(0, -2, L, 4 + rng() * 3); blob(L, 0, 2 + rng() * 4); g.restore(); }
  g.restore();
  // 4: fine spray (exit mist)
  g.save(); g.translate(cell * 1.5, cell * 1.5);
  for (let i = 0; i < 160; i++) { const a = rng() * 6.28, d = Math.pow(rng(), 0.6) * cell * 0.46; blob(Math.cos(a) * d, Math.sin(a) * d * 0.8, 0.6 + rng() * 2.2); }
  g.restore();
  // 5: handprint
  g.save(); g.translate(cell * 2.5, cell * 1.58);
  g.beginPath(); g.ellipse(0, 0, cell * 0.16, cell * 0.19, 0, 0, Math.PI * 2); g.fill();
  const fingers = [[-0.13, -0.3, -0.35], [-0.045, -0.36, -0.1], [0.045, -0.35, 0.08], [0.13, -0.29, 0.3]];
  for (const [fx, fy, rot] of fingers) { g.save(); g.translate(fx * cell, fy * cell); g.rotate(rot); g.beginPath(); g.ellipse(0, 0, cell * 0.035, cell * 0.12, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  g.save(); g.translate(cell * 0.18, cell * 0.02); g.rotate(1.0); g.beginPath(); g.ellipse(0, 0, cell * 0.04, cell * 0.1, 0, 0, Math.PI * 2); g.fill(); g.restore();
  g.restore();
  return tex(c, { srgb: false });
}

// Bullet holes (2 x 2 atlas, colour baked in): 0 plastic trim, 1 metal, 2 fabric, 3 cracked window.
export function makeBulletHoles(cell = 64) {
  const c = canvas(cell * 2, cell * 2), g = c.getContext('2d');
  const rng = mulberry32(911);
  const cx = (i) => (i % 2) * cell + cell / 2, cy = (i) => Math.floor(i / 2) * cell + cell / 2;
  const hole = (i, rim, ring, cracks) => {
    const x = cx(i), y = cy(i);
    const rg = g.createRadialGradient(x, y, 0, x, y, cell * 0.3);
    rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(0.22, 'rgba(8,8,8,1)'); rg.addColorStop(0.32, rim); rg.addColorStop(0.55, ring); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(x, y, cell * 0.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rim; g.lineWidth = 1;
    for (let k = 0; k < cracks; k++) {
      const a = rng() * Math.PI * 2, L = cell * (0.12 + rng() * 0.16);
      g.beginPath(); g.moveTo(x + Math.cos(a) * cell * 0.07, y + Math.sin(a) * cell * 0.07); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
    }
  };
  hole(0, 'rgba(120,118,112,0.9)', 'rgba(40,38,36,0.35)', 6);
  hole(1, 'rgba(210,205,190,0.95)', 'rgba(70,64,56,0.4)', 0);
  // fabric: ragged dark tear with lighter fluff
  { const x = cx(2), y = cy(2); g.fillStyle = 'rgba(5,5,6,1)';
    g.beginPath(); for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2, r = cell * (0.06 + rng() * 0.05); if (k) g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill();
    g.fillStyle = 'rgba(190,186,176,0.5)'; for (let k = 0; k < 20; k++) { const a = rng() * Math.PI * 2, r = cell * (0.1 + rng() * 0.08); g.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r, 1.5, 1.5); } }
  // window: a star crack with a frosted bruise
  { const x = cx(3), y = cy(3);
    const rg = g.createRadialGradient(x, y, 0, x, y, cell * 0.2); rg.addColorStop(0, 'rgba(230,235,240,0.85)'); rg.addColorStop(1, 'rgba(230,235,240,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(x, y, cell * 0.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(235,240,245,0.85)'; g.lineWidth = 1.2;
    for (let k = 0; k < 11; k++) { const a = k / 11 * Math.PI * 2 + rng() * 0.3, L = cell * (0.28 + rng() * 0.2); g.beginPath(); g.moveTo(x, y); let px = x, py = y; for (let s = 1; s <= 4; s++) { const r = L * s / 4, j = (rng() - 0.5) * 0.25; px = x + Math.cos(a + j) * r; py = y + Math.sin(a + j) * r; g.lineTo(px, py); } g.stroke(); }
    g.lineWidth = 0.8; for (const rr of [0.12, 0.22]) { g.beginPath(); g.arc(x, y, cell * rr, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,0.9)'; g.beginPath(); g.arc(x, y, cell * 0.035, 0, Math.PI * 2); g.fill(); }
  return tex(c);
}

// Body wound (colour baked in): a dark entry hole with a wet, glossy red rim, transparent outside.
export function makeWound(size = 64) {
  const c = canvas(size, size), g = c.getContext('2d');
  const rng = mulberry32(313), h = size / 2;
  const rg = g.createRadialGradient(h, h, 0, h, h, h);
  rg.addColorStop(0, 'rgba(6,0,0,1)'); rg.addColorStop(0.2, 'rgba(20,1,1,1)'); rg.addColorStop(0.34, 'rgba(110,10,10,1)');
  rg.addColorStop(0.5, 'rgba(84,6,6,0.9)'); rg.addColorStop(0.75, 'rgba(70,5,5,0.45)'); rg.addColorStop(1, 'rgba(60,4,4,0)');
  g.fillStyle = rg; g.beginPath(); g.arc(h, h, h, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(96,8,8,0.8)';
  for (let i = 0; i < 9; i++) { const a = rng() * 6.28, d = h * (0.45 + rng() * 0.4); g.beginPath(); g.arc(h + Math.cos(a) * d, h + Math.sin(a) * d, 1 + rng() * 2.5, 0, 6.28); g.fill(); }
  return tex(c);
}

// Blood pool alpha (white): a soft, lobed blob so a growing pool never reads as a perfect disc.
export function makePoolBlob(size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  const rng = mulberry32(4242), h = size / 2;
  g.fillStyle = '#fff';
  g.beginPath();
  const n = 28, ph = [rng() * 6, rng() * 6, rng() * 6];
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2;
    const r = h * (0.78 + 0.08 * Math.sin(a * 3 + ph[0]) + 0.06 * Math.sin(a * 5 + ph[1]) + 0.04 * Math.sin(a * 9 + ph[2]));
    if (i) g.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r); else g.moveTo(h + Math.cos(a) * r, h + Math.sin(a) * r);
  }
  g.closePath(); g.fill();
  for (let i = 0; i < 6; i++) { const a = rng() * 6.28, d = h * (0.75 + rng() * 0.12); g.beginPath(); g.arc(h + Math.cos(a) * d, h + Math.sin(a) * d, h * (0.06 + rng() * 0.08), 0, 6.28); g.fill(); }
  // feather the edge
  const d = g.getImageData(0, 0, size, size), px = d.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, rr = Math.hypot(x - h, y - h) / h;
    px[i + 3] = Math.round(px[i + 3] * Math.min(1, Math.max(0, (1.0 - rr) * 6)));
  }
  g.putImageData(d, 0, 0);
  return tex(c, { srgb: false });
}

// Stencil text decal (white on transparent), e.g. SERVICE HATCH, VIPER.
export function makeStencil(text, w = 512, h = 128, colour = '#fff', bg = null, font = '900 72px Impact, "Arial Black", sans-serif') {
  const c = canvas(w, h), g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = colour; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(text).width;
  g.save(); g.translate(w / 2, h / 2); if (m > w * 0.92) g.scale(w * 0.92 / m, 1);
  g.fillText(text, 0, 0); g.restore();
  // stencil bridges
  g.globalCompositeOperation = 'destination-out';
  for (let x = w * 0.1; x < w; x += w / Math.max(4, text.length)) g.fillRect(x, h * 0.48, 3, h * 0.06);
  return tex(c);
}

export function makeHatchDecal(size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#C9CDD2'; g.fillRect(0, 0, size, size);
  const b = size * 0.1;
  for (let i = -size; i < size * 2; i += size / 8) {
    g.fillStyle = '#F2C230';
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + size / 16, 0); g.lineTo(i + size / 16 - size, size); g.lineTo(i - size, size); g.fill();
  }
  g.fillStyle = '#111';
  for (let i = -size; i < size * 2; i += size / 8) {
    g.beginPath(); g.moveTo(i + size / 16, 0); g.lineTo(i + size / 8, 0); g.lineTo(i + size / 8 - size, size); g.lineTo(i + size / 16 - size, size); g.fill();
  }
  g.fillStyle = '#B8BDC3'; g.fillRect(b, b, size - 2 * b, size - 2 * b);
  g.strokeStyle = '#6B7076'; g.lineWidth = 3; g.strokeRect(b + 4, b + 4, size - 2 * b - 8, size - 2 * b - 8);
  g.fillStyle = '#1A1A1A'; g.font = '900 ' + Math.round(size * 0.075) + 'px Impact, "Arial Black", sans-serif'; g.textAlign = 'center';
  g.fillText('SERVICE', size / 2, size * 0.45); g.fillText('HATCH', size / 2, size * 0.56);
  g.fillStyle = '#3A3F44'; g.fillRect(size * 0.4, size * 0.68, size * 0.2, size * 0.06);
  return tex(c);
}

export function makeLogo(size = 512) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  drawSwirl(g, size * 0.42);
  return tex(c);
}

export function makeSpinner(size = 128) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#2A2C30'; g.fillRect(0, 0, size, size);
  g.strokeStyle = '#F4F5F7'; g.lineWidth = size * 0.06;
  g.beginPath();
  for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * Math.PI * 2.2, r = t * size * 0.48; const x = size / 2 + Math.cos(a) * r, y = size / 2 + Math.sin(a) * r; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  return tex(c);
}

export function makeDustBeam(w = 64, h = 256) {
  const c = canvas(w, h), g = c.getContext('2d');
  const sx = new Simplex(mulberry32(41));
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const edge = Math.sin(u * Math.PI);
    const n = sx.fbm2(x * 0.08, y * 0.04, 3) * 0.5 + 0.5;
    const a = edge * edge * (0.4 + 0.6 * n) * (1 - v * 0.7);
    const i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(clamp(a, 0, 1) * 255);
  }
  g.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}

export function makeHoloGrid(size = 256) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, size, size);
  g.strokeStyle = 'rgba(86,216,255,0.7)'; g.lineWidth = 1;
  for (let i = 0; i <= size; i += size / 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, size); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(size, i); g.stroke(); }
  g.strokeStyle = 'rgba(86,216,255,1)'; g.lineWidth = 3; g.strokeRect(2, 2, size - 4, size - 4);
  return tex(c, { srgb: false });
}

// Crisp text label (callsign tags, signs). Returns { texture, aspect }.
export function makeLabel(text, colour = '#fff', bg = 'rgba(0,0,0,0)', px = 48, font = '700 {px}px "SF Mono", Menlo, Consolas, monospace') {
  const f = font.replace('{px}', px);
  const tmp = canvas(4, 4).getContext('2d'); tmp.font = f;
  const w = Math.ceil(tmp.measureText(text).width + px * 0.6), h = Math.ceil(px * 1.4);
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.font = f; g.fillStyle = colour; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  return { texture: tex(c, { mip: false }), aspect: w / h };
}

// ---------------------------------------------------------------- Transport hold (after the reference photos of C-17 and C-130 holds)
/** A height field (Float32Array, size x size, 0..1, tiling) to a tangent-space normal map. */
function heightNormal(h, size, strength) {
  const c = canvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = h[y * size + ((x + size - 1) % size)], xr = h[y * size + ((x + 1) % size)];
    const yu = h[((y + size - 1) % size) * size + x], yd = h[((y + 1) % size) * size + x];
    let nx = (xl - xr) * strength, ny = (yd - yu) * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/**
 * Quilted insulation blankets between the frames: one tile is 1 m x 1 m holding 2 x 2 pads, each stitched into
 * smaller puffs. Returns { map, normalMap }, both tiling; UVs are in metres (u round the wall, v along the hold).
 */
export function makeQuilt(base = '#5F6453', size = 256, seed = 12) {
  const rng = mulberry32(seed), sx = new Simplex(rng);
  const h = new Float32Array(size * size);
  const pad = size / 2, puffU = 3, puffV = 2;
  const c = canvas(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const b = new THREE.Color(base);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // distance into the pad from its seam (0 at the seam), and into the stitched puff
    const px = (x % pad) / pad, py = (y % pad) / pad;
    const ex = Math.sin(px * Math.PI), ey = Math.sin(py * Math.PI);
    const qx = Math.sin(((px * puffU) % 1) * Math.PI), qy = Math.sin(((py * puffV) % 1) * Math.PI);
    const puff = Math.pow(ex * ey, 0.55) * (0.72 + 0.28 * Math.pow(qx * qy, 0.6));
    const n = sx.noise2(x * 0.05, y * 0.05) * 0.5 + 0.5;
    h[y * size + x] = puff + n * 0.04;
    const k = 0.42 + 0.58 * puff + (n - 0.5) * 0.08;
    const i = (y * size + x) * 4;
    img.data[i] = clamp(b.r * k * 255, 0, 255); img.data[i + 1] = clamp(b.g * k * 255, 0, 255); img.data[i + 2] = clamp(b.b * k * 255, 0, 255); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // stitch lines along the seams, a stencilled panel number here and there
  g.strokeStyle = 'rgba(30,30,26,0.6)'; g.setLineDash([4, 3]); g.lineWidth = 2;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * pad + 3, 0); g.lineTo(i * pad + 3, size); g.stroke(); g.beginPath(); g.moveTo(0, i * pad + 3); g.lineTo(size, i * pad + 3); g.stroke(); }
  g.setLineDash([]);
  g.fillStyle = 'rgba(25,25,22,0.5)'; g.font = '700 9px monospace';
  g.fillText('INS-' + (100 + Math.floor(rng() * 800)), pad + 14, pad - 12);
  return { map: tex(c, { repeat: [1, 1] }), normalMap: tex(heightNormal(h, size, 3.2), { srgb: false, repeat: [1, 1] }) };
}

/**
 * The cargo floor: dark anti-slip panels in a grid of aluminium strips, with a recessed tie-down pocket at every
 * crossing. One tile is 1 m x 1 m (2 x 2 panels). Returns { map, normalMap, roughnessMap }.
 */
export function makeCargoFloor(size = 512) {
  const c = canvas(size, size), g = c.getContext('2d');
  const rng = mulberry32(57);
  const cell = size / 2, strip = Math.round(size * 0.012);
  g.fillStyle = '#4C5157'; g.fillRect(0, 0, size, size);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * cell + strip, y = j * cell + strip, w = cell - strip * 2;
    g.fillStyle = '#262B33'; g.fillRect(x, y, w, w);
    // grit
    for (let k = 0; k < 2200; k++) { g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.25)'; g.fillRect(x + rng() * w, y + rng() * w, 1, 1); }
    // scuffs
    g.strokeStyle = 'rgba(160,165,170,0.08)'; g.lineWidth = 2;
    for (let k = 0; k < 5; k++) { g.beginPath(); const sx0 = x + rng() * w, sy0 = y + rng() * w; g.moveTo(sx0, sy0); g.lineTo(sx0 + (rng() - 0.5) * 60, sy0 + (rng() - 0.5) * 20); g.stroke(); }
  }
  // rivets along the strips
  g.fillStyle = 'rgba(40,44,50,0.8)';
  for (let t = 0; t < size; t += 16) for (let s = 0; s < size; s += cell) { g.fillRect(s + strip * 0.5 - 1, t, 2, 2); g.fillRect(t, s + strip * 0.5 - 1, 2, 2); }
  // tie-down pockets: a stadium recess with a ring across it, at each crossing (the tile wraps, so draw at the corners too)
  const pocket = (cx, cy) => {
    const pw = size * 0.075, ph = size * 0.04;
    g.fillStyle = '#7A8086'; roundRect(g, cx - pw / 2 - 3, cy - ph / 2 - 3, pw + 6, ph + 6, ph / 2 + 3); g.fill();
    g.fillStyle = '#0B0D10'; roundRect(g, cx - pw / 2, cy - ph / 2, pw, ph, ph / 2); g.fill();
    g.fillStyle = '#80868C'; g.fillRect(cx - pw * 0.32, cy - 2, pw * 0.64, 4);
  };
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) pocket(i * cell, j * cell);
  const map = tex(c, { repeat: [1, 1] });
  // normals: the strips stand proud of the panels, the pockets sink
  const n = 256, hh = new Float32Array(n * n), k = size / n;
  const px = g.getImageData(0, 0, size, size).data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = ((y * k | 0) * size + (x * k | 0)) * 4;
    const l = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
    hh[y * n + x] = l < 0.06 ? 0 : l > 0.27 ? 1 : 0.55;
  }
  return { map, normalMap: tex(heightNormal(hh, n, 1.6), { srgb: false, repeat: [1, 1] }) };
}

/** Red nylon troop-seat webbing: woven straps with gaps between (alpha), tiling every 0.5 m. */
export function makeWebbing(size = 128, colour = '#8E1F1C', strap = 0.2) {
  const c = canvas(size, size), g = c.getContext('2d');
  g.clearRect(0, 0, size, size);
  const col = new THREE.Color(colour);
  const css = (k) => `rgb(${Math.round(col.r * 255 * k)},${Math.round(col.g * 255 * k)},${Math.round(col.b * 255 * k)})`;
  const sw = size * strap, step = size / 2;
  // vertical straps under, horizontal over (a basket weave)
  for (let i = 0; i < 2; i++) { const x = i * step + step / 2 - sw / 2; g.fillStyle = css(0.8); g.fillRect(x, 0, sw, size); g.fillStyle = css(0.6); g.fillRect(x, 0, 1.5, size); g.fillRect(x + sw - 1.5, 0, 1.5, size); }
  for (let j = 0; j < 2; j++) { const y = j * step + step / 2 - sw / 2; g.fillStyle = css(1); g.fillRect(0, y, size, sw); g.fillStyle = css(0.7); g.fillRect(0, y, size, 1.5); g.fillRect(0, y + sw - 1.5, size, 1.5); }
  // the weave texture
  for (let y = 0; y < size; y += 2) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y, size, 1); }
  // bar-tack stitching where the straps cross
  g.fillStyle = 'rgba(230,220,200,0.55)';
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const cx = i * step + step / 2, cy = j * step + step / 2; for (let k = -3; k <= 3; k++) g.fillRect(cx - sw * 0.35, cy + k * 2, sw * 0.7, 1); }
  // keep the gaps fully clear for alphaTest
  const im = g.getImageData(0, 0, size, size);
  for (let i = 3; i < im.data.length; i += 4) im.data[i] = im.data[i] > 10 ? 255 : 0;
  g.putImageData(im, 0, 0);
  return tex(c, { repeat: [1, 1] });
}

