// Cockpit of the AX-900 (Airliner Frame, z -32 to -27.5): the nose's inner shell with real window openings, two
// seats with yokes and rudder pedals, glare shield and main panel with six glass displays redrawn at 10 Hz (the
// attitude indicator shows the airliner's real pitch and roll), an overhead panel of instanced lit buttons, the
// pedestal with thrust levers, the reinforced door and its keypad.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { fuselage } from './airliner.js';
import { merge, xform, roundedBox } from './geom.js';
import { clamp, lerp, mulberry32, DEG } from '../utils.js';

const FY = CONFIG.cabin.FLOOR_Y;
const TRIM = 0.15;                      // shell thickness (outer skin to inner trim)
export const COCKPIT = {
  Z_DOOR: -27.5,
  SEATS: [{ x: -0.55, z: -29.6, side: 'left' }, { x: 0.55, z: -29.6, side: 'right' }],
  VOSS: [0, -29.0],
  DOOR_X: [-0.45, 0.45], DOOR_H: 2.0,
  KEYPAD: [0.6, FY + 0.6],
  PANEL_Z: -30.5,
  EYE: 1.17                              // seated eye height above the floor
};

const rinAt = (z) => { const f = fuselage(z); return { r: Math.max(0.02, f.r - TRIM), R: f.r, cy: f.cy }; };
const inWindow = (thDeg, z) => {
  const a = Math.abs(thDeg);
  for (const [t0, t1, z0, z1] of CONFIG.airliner.COCKPIT_WINDOWS) if (a > t0 && a < t1 && z > z0 && z < z1) return true;
  return false;
};

// ---------------------------------------------------------------- display canvases
function screenTex(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.anisotropy = 4;
  return { c, g: c.getContext('2d'), t };
}
const MONO = '"SF Mono", Menlo, Consolas, monospace';

function drawPFD(s, v) {
  const g = s.g, W = 256, H = 256;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const cx = 128, cy = 118, ppd = 4.2;                       // pixels per degree of pitch
  g.save();
  g.beginPath(); g.rect(42, 22, 172, 192); g.clip();
  g.translate(cx, cy); g.rotate(-v.roll * DEG);
  const hy = v.pitch * ppd;
  g.fillStyle = '#1C6AD6'; g.fillRect(-260, -400 + hy, 520, 400);
  g.fillStyle = '#8A5A2A'; g.fillRect(-260, hy, 520, 400);
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-260, hy); g.lineTo(260, hy); g.stroke();
  g.lineWidth = 1.5; g.fillStyle = '#fff'; g.font = '10px ' + MONO; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let p = -30; p <= 30; p += 2.5) {
    if (p === 0) continue;
    const y = hy - p * ppd;
    const w = p % 10 === 0 ? 34 : p % 5 === 0 ? 20 : 9;
    g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke();
    if (p % 10 === 0) { g.fillText(String(Math.abs(p)), -w - 3, y); g.textAlign = 'left'; g.fillText(String(Math.abs(p)), w + 3, y); g.textAlign = 'right'; }
  }
  g.restore();
  // roll scale and pointer
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.beginPath(); g.arc(cx, cy, 82, -Math.PI / 2 - 60 * DEG, -Math.PI / 2 + 60 * DEG); g.stroke();
  for (const a of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const r0 = 82, r1 = Math.abs(a) % 30 === 0 ? 92 : 87, t = -Math.PI / 2 + a * DEG;
    g.beginPath(); g.moveTo(cx + Math.cos(t) * r0, cy + Math.sin(t) * r0); g.lineTo(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1); g.stroke();
  }
  g.save(); g.translate(cx, cy); g.rotate(-v.roll * DEG);
  g.fillStyle = Math.abs(v.roll) > 35 ? '#FFB547' : '#fff';
  g.beginPath(); g.moveTo(0, -80); g.lineTo(-7, -68); g.lineTo(7, -68); g.closePath(); g.fill();
  g.restore();
  // aircraft symbol
  g.fillStyle = '#000'; g.strokeStyle = '#FFD23A'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx - 52, cy); g.lineTo(cx - 20, cy); g.lineTo(cx - 20, cy + 8); g.stroke();
  g.beginPath(); g.moveTo(cx + 52, cy); g.lineTo(cx + 20, cy); g.lineTo(cx + 20, cy + 8); g.stroke();
  g.fillStyle = '#FFD23A'; g.fillRect(cx - 3, cy - 3, 6, 6);
  // speed tape
  tape(g, 2, 22, 38, 192, v.speed, 10, 1.6, '#FF4DD8', v.speedBug);
  // altitude tape
  tape(g, 216, 22, 38, 192, v.alt, 100, 0.16, '#56D8FF', v.altBug, true);
  // vertical speed and heading
  g.fillStyle = '#111'; g.fillRect(42, 220, 172, 34);
  g.strokeStyle = '#fff'; g.lineWidth = 1; g.font = '11px ' + MONO; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#fff';
  for (let d = -40; d <= 40; d += 5) {
    const hd = Math.round(v.heading / 5) * 5 + d, x = 128 + (hd - v.heading) * 2.1;
    if (x < 46 || x > 210) continue;
    g.beginPath(); g.moveTo(x, 222); g.lineTo(x, hd % 10 === 0 ? 230 : 226); g.stroke();
    if (hd % 30 === 0) g.fillText(String(((hd % 360) + 360) % 360 / 10 | 0).padStart(2, '0'), x, 232);
  }
  g.fillStyle = '#FFD23A'; g.beginPath(); g.moveTo(128, 222); g.lineTo(123, 216); g.lineTo(133, 216); g.closePath(); g.fill();
  g.font = 'bold 10px ' + MONO; g.textAlign = 'left'; g.fillStyle = '#7CFF7A'; g.fillText(v.modes || 'SPD  ALT  LNAV', 46, 6);
  if (v.warn) { g.fillStyle = '#FF3B3B'; g.font = 'bold 14px ' + MONO; g.textAlign = 'center'; g.fillText(v.warn, 128, 178); }
  s.t.needsUpdate = true;
}

function tape(g, x, y, w, h, value, step, ppu, bugCol, bug, right = false) {
  g.fillStyle = '#3A3E46'; g.fillRect(x, y, w, h);
  const mid = y + h / 2;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1; g.font = '10px ' + MONO; g.textBaseline = 'middle';
  g.textAlign = right ? 'left' : 'right';
  const base = Math.floor(value / step) * step;
  for (let k = -8; k <= 8; k++) {
    const val = base + k * step, py = mid - (val - value) * ppu;
    g.beginPath();
    if (right) { g.moveTo(x, py); g.lineTo(x + 5, py); } else { g.moveTo(x + w - 5, py); g.lineTo(x + w, py); }
    g.stroke();
    if (val % (step * (right ? 2 : 2)) === 0 && val >= 0) g.fillText(String(val), right ? x + 7 : x + w - 7, py);
  }
  if (bug != null) { const py = mid - (bug - value) * ppu; g.fillStyle = bugCol; g.fillRect(right ? x : x + w - 4, py - 4, 4, 8); }
  g.restore();
  g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.fillRect(x - 1, mid - 9, w + 2, 18); g.strokeRect(x - 1, mid - 9, w + 2, 18);
  g.fillStyle = '#fff'; g.font = 'bold 11px ' + MONO; g.textAlign = 'center'; g.fillText(String(Math.round(value)), x + w / 2, mid + 1);
}

function drawND(s, v, rng) {
  const g = s.g;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  const cx = 128, cy = 226;
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.beginPath(); g.arc(cx, cy, 190, -Math.PI / 2 - 50 * DEG, -Math.PI / 2 + 50 * DEG); g.stroke();
  g.setLineDash([3, 5]); g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.beginPath(); g.arc(cx, cy, 95, -Math.PI / 2 - 50 * DEG, -Math.PI / 2 + 50 * DEG); g.stroke(); g.setLineDash([]);
  g.font = '10px ' + MONO; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = -50; d <= 50; d += 5) {
    const hd = Math.round(v.heading / 5) * 5 + d, a = -Math.PI / 2 + (hd - v.heading) * DEG;
    if (Math.abs(hd - v.heading) > 50) continue;
    const r1 = hd % 10 === 0 ? 180 : 184;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * 190, cy + Math.sin(a) * 190); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
    if (hd % 30 === 0) g.fillText(String(((hd % 360) + 360) % 360 / 10 | 0), cx + Math.cos(a) * 168, cy + Math.sin(a) * 168);
  }
  // weather returns in a storm
  if (v.storm) {
    for (let i = 0; i < 14; i++) {
      const x = 40 + rng() * 180, y = 40 + rng() * 120, r = 6 + rng() * 14;
      g.fillStyle = i % 4 === 0 ? 'rgba(255,200,40,0.55)' : 'rgba(40,200,60,0.45)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  // route: magenta line ahead with waypoints
  const off = (v.heading - v.track) * 3;
  g.strokeStyle = '#FF4DD8'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + off, 20); g.stroke();
  g.fillStyle = '#FF4DD8'; g.font = 'bold 10px ' + MONO; g.textAlign = 'left';
  for (const [k, name] of [[0.38, 'NJR01'], [0.78, 'KESTR']]) {
    const x = cx + off * k * 1.2, y = cy - (cy - 20) * k;
    g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.strokeRect(-4, -4, 8, 8); g.restore();
    g.fillText(name, x + 8, y);
  }
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - 12); g.lineTo(cx - 7, cy + 4); g.lineTo(cx + 7, cy + 4); g.closePath(); g.fill();
  g.fillStyle = '#7CFF7A'; g.font = '10px ' + MONO; g.textAlign = 'left'; g.fillText('GS ' + Math.round(v.speed + 18) + '  TAS ' + Math.round(v.speed + 22), 6, 10);
  g.textAlign = 'right'; g.fillText('TRK ' + String(Math.round(((v.track % 360) + 360) % 360)).padStart(3, '0') + '°', 250, 10);
  s.t.needsUpdate = true;
}

function drawEICAS(s, v) {
  const g = s.g;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  g.lineWidth = 3;
  for (const [i, x] of [[0, 70], [1, 186]]) {
    const n1 = v.n1[i], a0 = Math.PI * 0.75, a1 = a0 + Math.PI * 1.2 * clamp(n1 / 110, 0, 1);
    g.strokeStyle = '#555'; g.beginPath(); g.arc(x, 64, 40, a0, a0 + Math.PI * 1.2); g.stroke();
    g.strokeStyle = n1 > 100 ? '#FF3B3B' : '#fff'; g.beginPath(); g.arc(x, 64, 40, a0, a1); g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 14px ' + MONO; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n1.toFixed(1), x, 70);
    g.font = '10px ' + MONO; g.fillStyle = '#56D8FF'; g.fillText('N1', x, 112);
    // EGT bar
    g.fillStyle = '#333'; g.fillRect(x - 30, 128, 60, 8); g.fillStyle = '#7CFF7A'; g.fillRect(x - 30, 128, 60 * v.egt[i], 8);
  }
  g.fillStyle = '#56D8FF'; g.font = '10px ' + MONO; g.textAlign = 'center'; g.fillText('EGT', 128, 132);
  g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText('FUEL  ' + v.fuel.toFixed(1) + ' T', 12, 160);
  g.fillText('FLAPS UP   GEAR UP', 12, 176);
  g.textAlign = 'left'; g.font = 'bold 11px ' + MONO;
  let y = 198;
  for (const [txt, col] of v.alerts) { g.fillStyle = col; g.fillText(txt, 12, y); y += 15; }
  s.t.needsUpdate = true;
}

function drawMFD(s, v) {
  const g = s.g;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  // aircraft outline with doors
  g.beginPath(); g.moveTo(128, 20); g.quadraticCurveTo(152, 34, 152, 70); g.lineTo(152, 210); g.quadraticCurveTo(140, 240, 128, 246);
  g.quadraticCurveTo(116, 240, 104, 210); g.lineTo(104, 70); g.quadraticCurveTo(104, 34, 128, 20); g.stroke();
  g.font = '9px ' + MONO; g.textBaseline = 'middle';
  for (const [y, lbl] of [[56, '1'], [104, '2'], [150, '3'], [200, '4']]) {
    for (const x of [100, 152]) { g.fillStyle = '#7CFF7A'; g.fillRect(x - 2, y - 6, 6, 12); }
    g.fillStyle = '#aaa'; g.textAlign = 'center'; g.fillText(lbl, 128, y);
  }
  g.fillStyle = v.doorLocked ? '#FFB547' : '#FF3B3B'; g.fillRect(124, 36, 8, 4);
  g.textAlign = 'left'; g.font = 'bold 10px ' + MONO;
  g.fillStyle = v.doorLocked ? '#FFB547' : '#FF3B3B'; g.fillText(v.doorLocked ? 'FLT DK DOOR LOCKED' : 'FLT DK DOOR OPEN', 8, 10);
  g.fillStyle = '#fff'; g.font = '10px ' + MONO;
  g.fillText('CABIN ALT  ' + v.cabinAlt, 164, 60); g.fillText('RATE  ' + v.cabinRate, 164, 76); g.fillText('ΔP  8.1', 164, 92);
  g.fillText('PAX  OXY', 164, 130); g.fillStyle = v.masks ? '#FFB547' : '#7CFF7A'; g.fillText(v.masks ? 'DEPLOYED' : 'NORM', 164, 146);
  s.t.needsUpdate = true;
}

// ---------------------------------------------------------------- build
export function buildCockpit(opts = {}) {
  const group = new THREE.Group(); group.name = 'cockpit';
  const mats = {
    shell: new THREE.MeshStandardMaterial({ color: '#4C5058', roughness: 0.8, metalness: 0.05 }),
    frame: new THREE.MeshStandardMaterial({ color: '#24272C', roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide }),
    floor: new THREE.MeshStandardMaterial({ color: '#30343A', roughness: 0.95 }),
    panel: new THREE.MeshStandardMaterial({ color: '#2B2E33', roughness: 0.65, metalness: 0.1 }),
    black: new THREE.MeshStandardMaterial({ color: '#111316', roughness: 0.5, metalness: 0.1 }),
    seat: new THREE.MeshStandardMaterial({ color: '#C2B196', roughness: 0.95 }),
    grey: new THREE.MeshStandardMaterial({ color: '#7A7E86', roughness: 0.45, metalness: 0.5 }),
    door: new THREE.MeshStandardMaterial({ color: '#868A90', roughness: 0.45, metalness: 0.55 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#9FC4FF', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
    buttons: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  };

  // ---- inner shell with window holes: an indexed (theta, z) grid whose breakpoints include every window edge
  {
    const ths = new Set(), zs = new Set();
    for (let t = -180; t <= 180; t += 6) ths.add(t);
    for (const [t0, t1, z0, z1] of CONFIG.airliner.COCKPIT_WINDOWS) { ths.add(t0); ths.add(t1); ths.add(-t0); ths.add(-t1); zs.add(z0); zs.add(z1); }
    for (let z = COCKPIT.Z_DOOR; z >= -31.98; z -= 0.12) zs.add(+z.toFixed(3));
    zs.add(-31.98);
    const T = [...ths].sort((a, b) => a - b), Z = [...zs].sort((a, b) => b - a); // Z from the door forwards
    const pos = [], idx = [];
    const cols = T.length;
    for (const z of Z) { const s = rinAt(z); for (const t of T) { const th = t * DEG; pos.push(-s.r * Math.sin(th), s.cy + s.r * Math.cos(th), z); } }
    for (let i = 0; i < Z.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const tc = (T[j] + T[j + 1]) / 2, zc = (Z[i] + Z[i + 1]) / 2;
      if (inWindow(tc, zc)) continue;
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      const ys = [pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1], pos[d * 3 + 1]];
      if (Math.max(...ys) < FY - 0.04) continue;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // make sure the faces look inwards: the first triangle's normal must point at the axis (0, cy, z)
    {
      const p = g.attributes.position, a = new THREE.Vector3().fromBufferAttribute(p, idx[0]), b = new THREE.Vector3().fromBufferAttribute(p, idx[1]), c = new THREE.Vector3().fromBufferAttribute(p, idx[2]);
      const fn = b.clone().sub(a).cross(c.clone().sub(a));
      const toAxis = new THREE.Vector3(0, rinAt(a.z).cy, a.z).sub(a);
      if (fn.dot(toAxis) < 0) { for (let i = 0; i < idx.length; i += 3) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; } g.setIndex(idx); g.computeVertexNormals(); }
    }
    const shell = new THREE.Mesh(g, mats.shell); shell.receiveShadow = true;
    group.add(shell);
  }

  // ---- window reveals (inner trim to outer skin), frames and faint inner glass
  {
    const rev = [], glass = [], fr = [];
    const P = (th, z, outer) => { const s = rinAt(z); const r = outer ? s.R - 0.005 : s.r; return new THREE.Vector3(-r * Math.sin(th * DEG), s.cy + r * Math.cos(th * DEG), z); };
    for (const sd of [1, -1]) for (const [t0, t1, z0, z1] of CONFIG.airliner.COCKPIT_WINDOWS) {
      const a0 = t0 * sd, a1 = t1 * sd;
      const edge = [];
      const N = 8;
      for (let i = 0; i <= N; i++) edge.push([lerp(a0, a1, i / N), z0]);
      for (let i = 1; i <= 4; i++) edge.push([a1, lerp(z0, z1, i / 4)]);
      for (let i = 1; i <= N; i++) edge.push([lerp(a1, a0, i / N), z1]);
      for (let i = 1; i < 4; i++) edge.push([a0, lerp(z1, z0, i / 4)]);
      const pos = [];
      for (let i = 0; i < edge.length; i++) {
        const [ta, za] = edge[i], [tb, zb] = edge[(i + 1) % edge.length];
        const A = P(ta, za, false), B = P(tb, zb, false), C = P(tb, zb, true), D = P(ta, za, true);
        pos.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z, A.x, A.y, A.z, C.x, C.y, C.z, D.x, D.y, D.z);
        // a 3 cm frame lip on the inside face
        const A2 = A.clone().lerp(new THREE.Vector3(0, rinAt(za).cy, za), 0.018), B2 = B.clone().lerp(new THREE.Vector3(0, rinAt(zb).cy, zb), 0.018);
        fr.push(A.x, A.y, A.z, B.x, B.y, B.z, B2.x, B2.y, B2.z, A.x, A.y, A.z, B2.x, B2.y, B2.z, A2.x, A2.y, A2.z);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); rev.push(g);
      const gf = new THREE.BufferGeometry(); gf.setAttribute('position', new THREE.Float32BufferAttribute(fr.splice(0), 3)); gf.computeVertexNormals(); rev.push(gf);
      // inner glass: a 6 x 4 patch at the outer skin
      const gp = [], gi = [];
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 6; j++) { const v = P(lerp(a0, a1, j / 6), lerp(z0, z1, i / 4), true); v.lerp(new THREE.Vector3(0, rinAt(v.z).cy, v.z), 0.01); gp.push(v.x, v.y, v.z); }
      for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) { const a = i * 7 + j; gi.push(a, a + 7, a + 1, a + 1, a + 7, a + 8); }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.setIndex(gi); gg.computeVertexNormals(); glass.push(gg);
    }
    group.add(new THREE.Mesh(merge(rev), mats.frame));
    const gm = new THREE.Mesh(merge(glass), mats.glass); gm.renderOrder = 2; group.add(gm);
  }

  // ---- floor (from the door to where the nose rises above it)
  {
    const pos = [], idx = [];
    let n = 0;
    for (let z = COCKPIT.Z_DOOR; z >= -31.9; z -= 0.1) {
      const s = rinAt(z), dy = FY - s.cy, hw = Math.sqrt(Math.max(0, s.r * s.r - dy * dy));
      pos.push(-hw, FY, z, hw, FY, z); n++;
    }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { idx.reverse(); g.setIndex(idx); g.computeVertexNormals(); }
    const m = new THREE.Mesh(g, mats.floor); m.receiveShadow = true; group.add(m);
  }

  // ---- main panel, glare shield, displays, pedestal, overhead panel, side consoles
  const panelGeos = [], blackGeos = [], greyGeos = [];
  const panel = new THREE.Group();
  panel.position.set(0, FY + 0.73, COCKPIT.PANEL_Z);
  panel.rotation.x = -10 * DEG;
  group.add(panel);
  panelGeos.push(roundedBox(2.1, 0.44, 0.12, 0.02));
  panelGeos.push(xform(roundedBox(0.42, 0.36, 0.12, 0.02), { pos: [0, -0.34, 0.02] }));      // centre stack for the lower display
  const panelMesh = new THREE.Mesh(merge(panelGeos), mats.panel); panelMesh.receiveShadow = true; panel.add(panelMesh);
  // glare shield with the mode control panel
  blackGeos.push(box3(2.14, 0.05, 0.34, [0, FY + 1.0, COCKPIT.PANEL_Z + 0.08]));
  blackGeos.push(box3(2.14, 0.08, 0.03, [0, FY + 0.955, COCKPIT.PANEL_Z + 0.24]));
  const mcp = screenTex(512, 48);
  {
    const g = mcp.g; g.fillStyle = '#1A1C20'; g.fillRect(0, 0, 512, 48);
    g.font = 'bold 20px ' + MONO; g.fillStyle = '#FFB547'; g.textBaseline = 'middle';
    [['SPD 165', 20], ['HDG 284', 140], ['ALT 10000', 270], ['V/S +0000', 400]].forEach(([t, x]) => g.fillText(t, x, 24));
    mcp.t.needsUpdate = true;
  }
  const mcpMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.06), new THREE.MeshBasicMaterial({ map: mcp.t, toneMapped: false }));
  mcpMesh.position.set(0, FY + 0.955, COCKPIT.PANEL_Z + 0.256);
  group.add(mcpMesh);
  // pedestal with thrust levers and radio panels
  blackGeos.push(box3(0.44, 0.58, 1.05, [0, FY + 0.29, -29.82]));
  panelGeos.length = 0;
  const ped = xform(roundedBox(0.46, 0.06, 1.0, 0.02), { pos: [0, FY + 0.6, -29.82], rot: [6 * DEG, 0, 0] });
  for (const x of [-0.06, 0.06]) {
    greyGeos.push(xform(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6), { pos: [x, FY + 0.72, -30.0], rot: [-38 * DEG, 0, 0] }));
    blackGeos.push(box3(0.07, 0.035, 0.05, [x, FY + 0.82, -30.09]));
  }
  greyGeos.push(xform(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6), { pos: [0.17, FY + 0.68, -29.9], rot: [-20 * DEG, 0, 0] }));
  blackGeos.push(ped);
  // side consoles
  for (const sx of [-1, 1]) blackGeos.push(box3(0.34, 0.52, 1.6, [sx * 1.18, FY + 0.26, -29.4]));
  // overhead panel (sloping up towards the back)
  const ohp = new THREE.Group();
  ohp.position.set(0, 1.24, -29.7);
  ohp.rotation.x = 13 * DEG;
  group.add(ohp);
  ohp.add(new THREE.Mesh(roundedBox(0.92, 0.07, 1.3, 0.02), mats.panel));
  {
    const rng = mulberry32(77);
    const pos = [];
    for (let gx = -4; gx <= 4; gx++) for (let gz = -9; gz <= 9; gz++) {
      if (rng() < 0.28) continue;
      pos.push([gx * 0.095 + (rng() - 0.5) * 0.01, gz * 0.065]);
    }
    const bt = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.012, 0.018), mats.buttons, pos.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    // mostly unlit grey push-buttons, a few dim annunciators (night cockpit: nothing on the overhead is bright)
    const palette = [['#2C2E33', 1, 0.62], ['#3A3D43', 1, 0.16], ['#FFFFFF', 0.22, 0.12], ['#FFB547', 0.32, 0.07], ['#7CFF7A', 0.22, 0.02], ['#56D8FF', 0.22, 0.01]];
    pos.forEach(([x, z], i) => {
      m.makeTranslation(x, -0.04, z); bt.setMatrixAt(i, m);
      let r = rng(), pick = palette[0];
      for (const p of palette) { if (r < p[2]) { pick = p; break; } r -= p[2]; }
      bt.setColorAt(i, c.set(pick[0]).multiplyScalar(pick[1]));
    });
    bt.instanceMatrix.needsUpdate = true; bt.instanceColor.needsUpdate = true;
    ohp.add(bt);
  }

  // ---- seats, yokes, rudder pedals
  const seatGeos = [];
  for (const s of COCKPIT.SEATS) {
    const x = s.x, z = s.z;
    blackGeos.push(box3(0.3, 0.32, 0.4, [x, FY + 0.16, z + 0.02]));
    seatGeos.push(xform(roundedBox(0.5, 0.12, 0.52, 0.04), { pos: [x, FY + 0.46, z] }));
    seatGeos.push(xform(roundedBox(0.5, 0.82, 0.13, 0.05), { pos: [x, FY + 0.92, z + 0.3], rot: [10 * DEG, 0, 0] }));
    seatGeos.push(xform(roundedBox(0.3, 0.2, 0.1, 0.04), { pos: [x, FY + 1.42, z + 0.4], rot: [10 * DEG, 0, 0] }));
    for (const ax of [-0.28, 0.28]) blackGeos.push(box3(0.06, 0.05, 0.36, [x + ax, FY + 0.7, z + 0.04]));
    // yoke column and wheel
    greyGeos.push(xform(new THREE.CylinderGeometry(0.03, 0.035, 0.8, 8), { pos: [x, FY + 0.43, -30.22], rot: [-12 * DEG, 0, 0] }));
    blackGeos.push(box3(0.4, 0.035, 0.035, [x, FY + 0.84, -30.13]));
    for (const hx of [-0.19, 0.19]) blackGeos.push(xform(roundedBox(0.035, 0.14, 0.04, 0.012), { pos: [x + hx, FY + 0.9, -30.13] }));
    blackGeos.push(box3(0.08, 0.08, 0.05, [x, FY + 0.84, -30.15]));
    for (const px of [-0.1, 0.1]) greyGeos.push(xform(new THREE.BoxGeometry(0.08, 0.16, 0.03), { pos: [x + px, FY + 0.12, -30.55], rot: [-35 * DEG, 0, 0] }));
  }
  group.add(new THREE.Mesh(merge(seatGeos), mats.seat));
  const blackMesh = new THREE.Mesh(merge(blackGeos), mats.black); blackMesh.receiveShadow = true; group.add(blackMesh);
  group.add(new THREE.Mesh(merge(greyGeos), mats.grey));

  // ---- displays: captain PFD + ND, upper EICAS, lower MFD, first officer ND + PFD
  const disp = {
    pfdL: screenTex(256, 256), ndL: screenTex(256, 256), eicas: screenTex(256, 256), mfd: screenTex(256, 256), ndR: screenTex(256, 256), pfdR: screenTex(256, 256)
  };
  const dispPos = { pfdL: [-0.82, 0], ndL: [-0.55, 0], eicas: [0, 0.02], mfd: [0, -0.34], ndR: [0.55, 0], pfdR: [0.82, 0] };
  const dispMeshes = {};
  for (const k in disp) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: disp[k].t, toneMapped: false }));
    m.position.set(dispPos[k][0], dispPos[k][1], 0.083);
    panel.add(m);
    dispMeshes[k] = m;
  }

  // ---- the bulkhead and the reinforced door with its keypad (the galley side faces +Z)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(COCKPIT.DOOR_X[0], FY, COCKPIT.Z_DOOR);
  {
    const w = COCKPIT.DOOR_X[1] - COCKPIT.DOOR_X[0];
    const dg = [xform(roundedBox(w - 0.02, COCKPIT.DOOR_H - 0.02, 0.07, 0.01), { pos: [w / 2, COCKPIT.DOOR_H / 2, 0] })];
    const door = new THREE.Mesh(merge(dg), mats.door); door.castShadow = true;
    doorPivot.add(door);
    const det = [];
    for (const hy of [0.35, 1.0, 1.65]) det.push(box3(0.06, 0.16, 0.09, [0.03, hy, 0]));      // hinges (the lance cuts these)
    det.push(box3(0.14, 0.04, 0.05, [w - 0.14, 1.0, 0.055]));                                // handle
    det.push(xform(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 12), { pos: [w / 2, 1.55, 0], rot: [Math.PI / 2, 0, 0] })); // viewer
    doorPivot.add(new THREE.Mesh(merge(det), mats.black));
    const label = screenTex(256, 64);
    label.g.clearRect(0, 0, 256, 64); label.g.fillStyle = '#1A1C1F'; label.g.font = 'bold 34px ' + MONO; label.g.textAlign = 'center'; label.g.textBaseline = 'middle';
    label.g.fillText('FLIGHT DECK', 128, 32); label.t.needsUpdate = true;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), new THREE.MeshStandardMaterial({ map: label.t, transparent: true, roughness: 0.6 }));
    lab.position.set(w / 2, 1.3, 0.037);
    doorPivot.add(lab);
    group.add(doorPivot);
  }
  const keypadTex = screenTex(64, 96);
  {
    const g = keypadTex.g; g.fillStyle = '#202226'; g.fillRect(0, 0, 64, 96);
    g.fillStyle = '#FF3B3B'; g.fillRect(24, 6, 16, 6);
    g.fillStyle = '#9AA0A8'; g.font = 'bold 12px ' + MONO; g.textAlign = 'center'; g.textBaseline = 'middle';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    keys.forEach((k, i) => { const x = 12 + (i % 3) * 20, y = 26 + Math.floor(i / 3) * 18; g.fillStyle = '#3A3D44'; g.fillRect(x - 7, y - 7, 14, 14); g.fillStyle = '#D0D4DA'; g.fillText(k, x, y); });
    keypadTex.t.needsUpdate = true;
  }
  const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.025), [mats.black, mats.black, mats.black, mats.black, new THREE.MeshBasicMaterial({ map: keypadTex.t }), mats.black]);
  keypad.position.set(COCKPIT.KEYPAD[0], COCKPIT.KEYPAD[1], COCKPIT.Z_DOOR + 0.05);
  group.add(keypad);

  // ---------------------------------------------------------------- live values
  const v = { pitch: 0, roll: 0, alt: CONFIG.airliner.ALTITUDE_FT, speed: CONFIG.airliner.SPEED_KT, heading: 284, track: 284, n1: [86.4, 86.1], egt: [0.62, 0.6],
    fuel: 41.6, alerts: [], warn: '', modes: 'SPD  ALT  LNAV', speedBug: CONFIG.airliner.SPEED_KT, altBug: CONFIG.airliner.ALTITUDE_FT, storm: false,
    doorLocked: true, cabinAlt: 6000, cabinRate: '+0', masks: false };
  const override = { alt: null };
  let acc = 1, drawStep = 0;
  const cockpit = {
    group, mats, doorPivot, displays: disp, dispMeshes, values: v, panel,
    /** Feed the displays (degrees, feet, knots). Values are drawn at the next 10 Hz tick. */
    updateDisplays(pitch, roll, alt, speed) { v.pitch = pitch; v.roll = roll; v.alt = alt; v.speed = speed; },
    /** Cutscenes can pin the altitude readout (the briefing's altimeter close-up). */
    setAltOverride(ft) { override.alt = ft; },
    setAlerts(list, warn = '') { v.alerts = list; v.warn = warn; },
    setDoor(open) { doorPivot.rotation.y = -open * 100 * DEG; v.doorLocked = open < 0.05; },
    /** dt: sim seconds; visible: is the cockpit drawn and close enough to read? Redraws one display per tick (10 Hz each). */
    update(dt, visible) {
      if (!visible) return;
      acc += dt;
      if (acc < 1 / 60) return;
      acc = 0;
      const vv = override.alt != null ? Object.assign({}, v, { alt: override.alt }) : v;
      // 6 displays at 10 Hz: one display per 1/60 s tick
      switch (drawStep++ % 6) {
        case 0: drawPFD(disp.pfdL, vv); break;
        case 1: drawND(disp.ndL, vv, mulberry32(5)); break;
        case 2: drawEICAS(disp.eicas, vv); break;
        case 3: drawMFD(disp.mfd, vv); break;
        case 4: drawND(disp.ndR, vv, mulberry32(5)); break;
        case 5: drawPFD(disp.pfdR, vv); break;
      }
    },
    /**
     * A point on a display in the cockpit group's frame (= the Airliner Frame): u, v in metres from the display centre
     * (right, up), lifted `out` metres off the glass along its normal. For framing close-ups.
     */
    displayPoint(id, u, vv, lift, target) {
      const mesh = dispMeshes[id];
      group.updateWorldMatrix(true, true);
      _rel.copy(group.matrixWorld).invert().multiply(mesh.matrixWorld);
      _nrm.set(0, 0, 1).transformDirection(_rel);
      return target.set(u, vv, 0).applyMatrix4(_rel).addScaledVector(_nrm, lift);
    },
    /** Draw every display now (first frame, or a cut to a close-up). */
    redrawAll() { const vv = override.alt != null ? Object.assign({}, v, { alt: override.alt }) : v; drawPFD(disp.pfdL, vv); drawND(disp.ndL, vv, mulberry32(5)); drawEICAS(disp.eicas, vv); drawMFD(disp.mfd, vv); drawND(disp.ndR, vv, mulberry32(5)); drawPFD(disp.pfdR, vv); }
  };
  cockpit.redrawAll();
  return cockpit;
}

const _rel = new THREE.Matrix4(), _nrm = new THREE.Vector3();
function box3(w, h, d, pos, rot) { return xform(new THREE.BoxGeometry(w, h, d), { pos, rot }); }
