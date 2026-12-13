// Cabin interior of the AX-900, built from the Level layout data (Airliner Frame, metres, nose at -Z). Zones from the
// cockpit to the aft galley, sidewalls whose windows are real openings, bins, ceilings, class-divider bulkheads with
// curtained aisles, galleys, lavatories, instanced seats and business pods, exit signs, floor path lights, oxygen
// masks, the overhead crew rest with its stair, the lighting modes (Silent, Alarm, Dive) and the collision and nav grids.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ZONES, BREACH_POINTS } from '../config.js';
import { Grid, CELL } from '../physics/collision.js';
import { merge, xform, roundedBox } from './geom.js';
import { makeCarpet, makeSeatFabric, makeScreen, makeLabel, makeQuilt, LIVERY } from '../textures.js';
import { clamp, lerp, smoothstep, mulberry32, DEG } from '../utils.js';
import { fuselage } from './airliner.js';
import { buildCockpit, COCKPIT } from './cockpit.js';
import { CabinLight } from './cabinlight.js';
import { lazyMatrices } from '../scenepass.js';

const CB = CONFIG.cabin, A = CONFIG.airliner;
const FY = CB.FLOOR_Y, R = A.INNER_RADIUS, TRIM = A.RADIUS - A.INNER_RADIUS;
const CEIL_C = 1.65, CEIL_A = 1.75, BIN_Y0 = 1.05, BIN_Y1 = 1.55, BIN_X = 2.10;
const WIN_Y0 = CB.WINDOW_Y - CB.WINDOW_H / 2, WIN_Y1 = CB.WINDOW_Y + CB.WINDOW_H / 2, WIN_HW = CB.WINDOW_W / 2;
const CR_FLOOR = CB.CREW_REST_FLOOR, CR_Z = [12.4, 17.0];
const STAIR = { x: [0.6, 1.2], z: [CB.STAIR_DOOR_Z, 14.6], steps: 9 };

// ---------------------------------------------------------------- layout data (shared with AI and gameplay)
export const SEAT_X = { A: -2.46, B: -1.98, C: -1.50, D: -0.48, E: 0, F: 0.48, G: 1.50, H: 1.98, K: 2.46 };
export const POD_X = { A: -2.08, D: -0.52, F: 0.52, K: 2.08 };
export const AISLE_X = { economy: 0.99, business: 1.33 };
export function rowZ(row) {
  if (row <= 6) return -24.0 + 1.6 * (row - 1);
  if (row <= 18) return -12.2 + 0.81 * (row - 7);
  return -0.1 + 0.81 * (row - 30);
}
export const ROWS = { business: [1, 2, 3, 4, 5, 6], fwdEconomy: range(7, 18), aftEconomy: range(30, 45) };
// Class-divider bulkheads: the zone boundaries B2..B7, drawn just clear of the nearest seat backs.
export const BULKHEADS = { B2: { z: 12.68, aisle: 'economy' }, B3: { z: -0.4, aisle: 'economy' }, B4: { z: -2.66, aisle: 'economy' },
  B5: { z: -12.5, aisle: 'economy' }, B6: { z: -14.9, aisle: 'business' }, B7: { z: -24.5, aisle: 'business' } };
// Cross walls the light lattice keeps clear of.
const WALL_Z = [16.5, 15.9, 12.68, -0.4, -2.66, -12.5, -14.9, -24.5, -26.8, -27.5];
const OPENINGS = { economy: [[-1.25, -0.75], [0.75, 1.25]], business: [[-1.55, -1.0], [1.0, 1.55]] };
const GRID_AISLES = { economy: [[-1.25, -0.75], [0.75, 1.25]], business: [[-1.5, -1.0], [1.0, 1.5]] };
// Fixed structures (boxes: x range, z range), with the grid value they write.
export const MONUMENTS = [
  { id: 'aftGalleyRear', x: [-1.6, 1.6], z: [15.9, 16.5], kind: 'galleyRear', cell: CELL.WALL },
  { id: 'cartL', x: [-1.6, -0.9], z: [14.6, 15.4], kind: 'cart', cell: CELL.LOW },
  { id: 'cartR', x: [0.9, 1.6], z: [14.6, 15.4], kind: 'cart', cell: CELL.LOW },
  { id: 'lavAftL', x: [-2.5, -1.5], z: [12.8, 14.2], kind: 'lav', door: 1, cell: CELL.WALL },
  { id: 'lavAftR', x: [1.5, 2.5], z: [12.8, 14.2], kind: 'lav', door: -1, cell: CELL.WALL },
  { id: 'stair', x: STAIR.x, z: STAIR.z, kind: 'stair', cell: CELL.WALL },
  { id: 'midGalley', x: [-0.6, 0.6], z: [-2.4, -0.8], kind: 'galleyLow', cell: CELL.LOW },
  { id: 'door2Galley', x: [-0.8, 0.8], z: [-14.5, -13.0], kind: 'galleyLow', cell: CELL.LOW },
  { id: 'fwdGalleyL', x: [-2.4, -0.7], z: [-27.4, -26.8], kind: 'galley', cell: CELL.WALL },
  { id: 'fwdGalleyR', x: [0.7, 2.4], z: [-27.4, -26.8], kind: 'galley', cell: CELL.WALL },
  { id: 'lavFwd', x: [-2.5, -1.5], z: [-26.6, -25.2], kind: 'lav', door: 1, cell: CELL.WALL }
];
// Flight attendants on jump seats (the aft pair sit in recesses in the rear galley units, the forward pair face aft).
export const ATTENDANTS = [{ x: -1.2, z: 16.2, yaw: 0 }, { x: 1.2, z: 16.2, yaw: 0 }, { x: -1.2, z: -26.6, yaw: Math.PI }, { x: 1.2, z: -26.6, yaw: Math.PI }];
const DOORS = [{ z: -25.9, w: 1.07, sides: [1], name: 'door1' }, { z: -13.7, w: 1.07, sides: [-1, 1], name: 'door2' },
  { z: -1.6, w: 0.6, sides: [-1, 1], name: 'overwing', hatch: true }, { z: 14.9, w: 1.0, sides: [-1, 1], name: 'door4' }];
const CABIN_ZONES = new Set(['business', 'fwdEconomy', 'aftEconomy']);

function range(a, b) { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; }

// Inner trim section at z (the nose tapers forward of z = -25).
function sec(z) { const f = fuselage(z); return { r: f.r - TRIM, cy: f.cy }; }
function halfWidth(z, y) { const s = sec(z); const dy = y - s.cy; return Math.sqrt(Math.max(0, s.r * s.r - dy * dy)); }

// ---------------------------------------------------------------- geometry helpers
function geo(pos, nrm, uv, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv || new Array((pos.length / 3) * 2).fill(0), 2));
  if (idx) g.setIndex(idx);
  if (!nrm) g.computeVertexNormals();
  return g;
}
/** A profile [[x, y], ...] swept along z. Normals face towards ref, or away from it when away is true. */
function sweepZ(profile, z0, z1, ref, away = false, uvScale = 1) {
  const pos = [], nrm = [], uv = [], idx = [];
  let u = 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const [x0, y0] = profile[i], [x1, y1] = profile[i + 1];
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    let nx = -dy / l, ny = dx / l;
    const mx = ref[0] - (x0 + x1) / 2, my = ref[1] - (y0 + y1) / 2;
    const towards = nx * mx + ny * my > 0;
    if (away ? towards : !towards) { nx = -nx; ny = -ny; }
    const b = pos.length / 3;
    pos.push(x0, y0, z0, x1, y1, z0, x0, y0, z1, x1, y1, z1);
    for (let k = 0; k < 4; k++) nrm.push(nx, ny, 0);
    uv.push(u / uvScale, z0 / uvScale, (u + l) / uvScale, z0 / uvScale, u / uvScale, z1 / uvScale, (u + l) / uvScale, z1 / uvScale);
    u += l;
    if (dy * nx - dx * ny > 0) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    else idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  return geo(pos, nrm, uv, idx);
}
/** Horizontal strip at height y between z0 and z1 with half-width hw(z) (or [xa, xb] fixed), facing up or down. */
function flatStrip(y, z0, z1, hw, up, uvs = [1, 1], step = 0.25) {
  const pos = [], uv = [], idx = [];
  const n = Math.max(1, Math.ceil(Math.abs(z1 - z0) / step));
  for (let i = 0; i <= n; i++) {
    const z = lerp(z0, z1, i / n);
    const [xa, xb] = typeof hw === 'function' ? [-hw(z), hw(z)] : hw;
    pos.push(xa, y, z, xb, y, z);
    uv.push(xa / uvs[0], z / uvs[1], xb / uvs[0], z / uvs[1]);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    // (a, a+1, a+2): edge x then edge z; normal = (x) x (z) = -y when z increases
    const zUp = z1 > z0;
    if (up === zUp) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const nrm = []; for (let i = 0; i < pos.length / 3; i++) nrm.push(0, up ? 1 : -1, 0);
  return geo(pos, nrm, uv, idx);
}
/** UVs from world position (triplanar by face normal), so textures keep their scale on boxes of any size. */
function worldUV(g, scale = 1) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / scale; uv[i * 2 + 1] = v / scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function boxAt(x0, x1, y0, y1, z0, z1) { return xform(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), { pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] }); }
/** Cross-section wall at z: from the floor up to `top` (or the whole crown when top is null), with door-shaped notches. */
function crossWall(z, top, openings = [], thick = 0.06) {
  const s = sec(z);
  const hwF = halfWidth(z, FY);
  const shape = new THREE.Shape();
  shape.moveTo(-hwF, FY);
  for (const [xa, xb, h] of [...openings].sort((a, b) => a[0] - b[0])) { shape.lineTo(xa, FY); shape.lineTo(xa, FY + h); shape.lineTo(xb, FY + h); shape.lineTo(xb, FY); }
  shape.lineTo(hwF, FY);
  const a0 = Math.atan2(FY - s.cy, hwF);
  if (top == null) {
    const a1 = Math.PI - a0, N = 40;
    for (let i = 1; i < N; i++) { const a = lerp(a0, a1, i / N); shape.lineTo(s.r * Math.cos(a), s.cy + s.r * Math.sin(a)); }
  } else {
    const hwT = halfWidth(z, top);
    const a1 = Math.atan2(top - s.cy, hwT), N = 12;
    for (let i = 1; i <= N; i++) { const a = lerp(a0, a1, i / N); shape.lineTo(s.r * Math.cos(a), s.cy + s.r * Math.sin(a)); }
    shape.lineTo(-hwT, top);
    const b0 = Math.atan2(top - s.cy, -hwT); let b1 = Math.atan2(FY - s.cy, -hwF); if (b1 < b0) b1 += Math.PI * 2;
    for (let i = 1; i < N; i++) { const a = lerp(b0, b1, i / N); shape.lineTo(s.r * Math.cos(a), s.cy + s.r * Math.sin(a)); }
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, z - thick / 2);
  return g;
}

// ---------------------------------------------------------------- canvas textures local to the cabin
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.needsUpdate = true;
  return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// Window surround: white moulding with a rounded opening (alpha cut out).
const bezelTex = () => canvasTex(160, 212, (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#D6D3CC'); grd.addColorStop(0.5, '#F2F0EB'); grd.addColorStop(1, '#D6D3CC');
  rr(g, 2, 2, w - 4, h - 4, 34); g.fillStyle = grd; g.fill();
  g.globalCompositeOperation = 'destination-out';
  rr(g, (w - 92) / 2, (h - 128) / 2, 92, 128, 26); g.fill();
  g.globalCompositeOperation = 'source-over';
  rr(g, (w - 96) / 2, (h - 132) / 2, 96, 132, 28); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.stroke();
});
// Galley front: one 0.85 m wide module from the floor to the ceiling (2.4 m), drawn twice: the colour map and a
// roughness (G) / metalness (B) map, so the brushed steel, cart aluminium, oven glass and plastics each catch the
// reflections differently. Two cart bays and a drawer stack under the worktop, brewers and a breaker panel behind
// it, a pair of ovens above, stowage units at the top. The last 0.02 m is a plain seam strip that the sides and tops
// of the units sample.
export const GALLEY_MOD = [0.85, 2.4];
function galleyTex() {
  const W = 512, H = 1024, sx = W / GALLEY_MOD[0], sy = H / GALLEY_MOD[1];
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cc = mk(), co = mk(), g = cc.getContext('2d'), o = co.getContext('2d');
  const X = (m) => m * sx, Y = (m) => H - m * sy;                       // metres across, metres above the floor
  const ormStyle = (r, m) => `rgb(0,${Math.round(r * 255)},${Math.round(m * 255)})`;
  // a rectangle in metres (x0, h0) .. (x1, h1), painted in colour and in roughness/metalness
  const rect = (x0, h0, x1, h1, col, r, m, rad = 0) => {
    const x = X(x0), y = Y(h1), w = X(x1) - X(x0), h = Y(h0) - Y(h1);
    for (const [ctx, st] of [[g, col], [o, ormStyle(r, m)]]) {
      if (st === null) continue;
      ctx.fillStyle = st;
      if (rad > 0) { rr(ctx, x, y, w, h, rad); ctx.fill(); } else ctx.fillRect(x, y, w, h);
    }
  };
  const line = (x0, h0, x1, h1, col, wd = 2) => { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(X(x0), Y(h0)); g.lineTo(X(x1), Y(h1)); g.stroke(); };
  const frame = (x0, h0, x1, h1, col = 'rgba(20,24,30,0.7)', wd = 3) => { g.strokeStyle = col; g.lineWidth = wd; g.strokeRect(X(x0), Y(h1), X(x1) - X(x0), Y(h0) - Y(h1)); };
  const brushed = (x0, h0, x1, h1, a = 0.05, seed = 1) => {
    const rng = mulberry32(seed);
    for (let y = Y(h1); y < Y(h0); y++) { g.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${a * (0.4 + rng())})`; g.fillRect(X(x0), y, X(x1) - X(x0), 1); }
  };
  const text = (str, xm, hm, px, col = '#1A1C1F', align = 'center') => { g.fillStyle = col; g.font = `bold ${px}px Arial, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(str, X(xm), Y(hm)); };
  const placard = (x0, h0, x1, h1, str) => { rect(x0, h0, x1, h1, '#ECEAE4', 0.6, 0); text(str, (x0 + x1) / 2, (h0 + h1) / 2, Math.max(9, (Y(h0) - Y(h1)) * 0.62)); };
  const latch = (xm, hm, w = 0.05) => { rect(xm - w / 2, hm - 0.012, xm + w / 2, hm + 0.012, '#E8B400', 0.35, 0, 2); rect(xm - 0.008, hm - 0.008, xm + 0.008, hm + 0.008, '#6A5200', 0.5, 0, 2); };

  // the cabinet: brushed steel all over, with vertical panel seams
  rect(0, 0, 0.85, 2.4, '#B7BCC3', 0.36, 0.92);
  brushed(0, 0, 0.85, 2.4, 0.05, 44);
  rect(0.83, 0, 0.85, 2.4, '#AEB3BA', 0.4, 0.9);
  line(0.83, 0, 0.83, 2.4, 'rgba(30,34,40,0.6)', 2);
  // kick plate and the cart bays (two carts end-on, each with a latch, a handle slot, a card holder, a stripe and brakes)
  rect(0, 0, 0.83, 0.05, '#2A2D33', 0.7, 0.1);
  rect(0.01, 0.05, 0.665, 0.955, '#15181D', 0.8, 0.1);
  for (const [cx, seed] of [[0.02, 7], [0.345, 8]]) {
    const x0 = cx, x1 = cx + 0.31;
    rect(x0, 0.06, x1, 0.95, '#CDD1D6', 0.3, 0.88, 6);
    brushed(x0 + 0.005, 0.07, x1 - 0.005, 0.94, 0.04, seed);
    frame(x0 + 0.015, 0.08, x1 - 0.015, 0.93, 'rgba(40,46,54,0.45)', 2);
    rect(x0 + 0.08, 0.86, x1 - 0.08, 0.9, '#20242A', 0.6, 0.2, 4);                      // handle slot
    latch((x0 + x1) / 2, 0.81, 0.07);
    rect(x0 + 0.02, 0.55, x1 - 0.02, 0.6, '#3B356E', 0.5, 0.1);                           // stripe
    rect(x0 + 0.02, 0.535, x1 - 0.02, 0.545, '#8C7CF0', 0.45, 0.1);
    placard(x0 + 0.07, 0.66, x1 - 0.07, 0.74, cx < 0.1 ? 'MEALS 1A' : 'BAR 1B');         // card holder
    rect(x0 + 0.03, 0.085, x0 + 0.09, 0.105, '#C8281E', 0.5, 0, 3);                       // brake / release pedals
    rect(x1 - 0.09, 0.085, x1 - 0.03, 0.105, '#1E8A3A', 0.5, 0, 3);
  }
  // drawer stack beside the carts
  for (let i = 0; i < 4; i++) {
    const h0 = 0.06 + i * 0.2225, h1 = h0 + 0.21;
    rect(0.675, h0, 0.82, h1, '#C3C8CE', 0.33, 0.9, 4);
    frame(0.68, h0 + 0.005, 0.815, h1 - 0.005, 'rgba(40,46,54,0.5)', 2);
    latch(0.7475, h1 - 0.04, 0.045);
    if (i === 3) placard(0.69, h0 + 0.05, 0.805, h0 + 0.09, 'WASTE');
  }
  // worktop band, then the recessed work area: two brewers and a breaker panel
  rect(0, 0.955, 0.83, 1.02, '#1C1E22', 0.85, 0.05);
  rect(0, 1.02, 0.83, 1.47, '#8F959D', 0.42, 0.85);
  brushed(0, 1.02, 0.83, 1.47, 0.035, 9);
  for (const [bx, lbl] of [[0.03, 'COFFEE'], [0.31, 'WATER']]) {
    rect(bx, 1.03, bx + 0.24, 1.44, '#2B2F36', 0.5, 0.3, 8);
    rect(bx + 0.02, 1.22, bx + 0.22, 1.42, '#07090C', 0.08, 0);                             // glass face
    const gr = g.createLinearGradient(X(bx), Y(1.42), X(bx + 0.22), Y(1.22));
    gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.04)');
    g.fillStyle = gr; g.fillRect(X(bx + 0.02), Y(1.42), X(0.2), Y(1.22) - Y(1.42));
    text(lbl, bx + 0.12, 1.39, 13, '#9AA3AE');
    for (const [k, c] of [[0, '#FF9A2A'], [1, '#33D17A'], [2, '#33D17A']]) rect(bx + 0.05 + k * 0.05, 1.27, bx + 0.07 + k * 0.05, 1.285, c, 0.3, 0, 3);
    rect(bx + 0.06, 1.05, bx + 0.18, 1.07, '#B8BDC4', 0.3, 0.9);                            // drip tray
    rect(bx + 0.07, 1.075, bx + 0.17, 1.2, '#1A1D22', 0.2, 0.1, 10);                        // the pot
    rect(bx + 0.085, 1.09, bx + 0.155, 1.15, '#3A2414', 0.3, 0, 6);
  }
  rect(0.58, 1.05, 0.81, 1.44, '#D9D7D1', 0.55, 0);                                          // breaker panel
  frame(0.58, 1.05, 0.81, 1.44, 'rgba(30,34,40,0.6)', 2);
  text('GALLEY POWER', 0.695, 1.415, 11);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const x = 0.6 + c * 0.04, h = 1.08 + r * 0.06;
    rect(x, h, x + 0.025, h + 0.035, '#202328', 0.45, 0.1, 2);
    g.fillStyle = '#F2F2F2'; g.beginPath(); g.arc(X(x + 0.0125), Y(h + 0.024), 2.2, 0, Math.PI * 2); g.fill();
  }
  // the ovens: dark glass windows, handle bars, a control strip with a timer
  rect(0, 1.47, 0.83, 1.5, '#7E848C', 0.4, 0.85);
  for (const [ox, n] of [[0.03, 1], [0.43, 2]]) {
    rect(ox, 1.5, ox + 0.38, 1.93, '#C5CAD0', 0.28, 0.92, 6);
    brushed(ox + 0.01, 1.51, ox + 0.37, 1.92, 0.04, 20 + n);
    rect(ox + 0.035, 1.6, ox + 0.345, 1.82, '#050608', 0.06, 0, 6);
    const gr = g.createLinearGradient(X(ox), Y(1.82), X(ox + 0.38), Y(1.6));
    gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0.06)');
    g.fillStyle = gr; g.fillRect(X(ox + 0.035), Y(1.82), X(0.31), Y(1.6) - Y(1.82));
    rect(ox + 0.03, 1.515, ox + 0.35, 1.575, '#1E2126', 0.45, 0.2, 4);                       // control strip
    rect(ox + 0.05, 1.525, ox + 0.13, 1.565, '#020302', 0.1, 0);
    text('00:18', ox + 0.09, 1.545, 13, '#3CF08C');
    for (let k = 0; k < 4; k++) { g.fillStyle = '#9AA3AE'; g.beginPath(); g.arc(X(ox + 0.18 + k * 0.045), Y(1.545), 4, 0, Math.PI * 2); g.fill(); }
    rect(ox + 0.05, 1.86, ox + 0.33, 1.885, '#7D838B', 0.22, 0.95, 4);                       // handle bar (the geometry sits over it)
    placard(ox + 0.27, 1.895, ox + 0.36, 1.92, 'OVEN ' + n);
  }
  // stowage units at the top
  rect(0, 1.93, 0.83, 1.96, '#7E848C', 0.4, 0.85);
  const units = ['SPARE CUPS', 'BLANKETS', 'AMENITY'];
  for (let i = 0; i < 3; i++) {
    const x0 = 0.02 + i * 0.27, x1 = x0 + 0.25;
    rect(x0, 1.97, x1, 2.36, '#C9CED4', 0.32, 0.9, 6);
    brushed(x0 + 0.005, 1.98, x1 - 0.005, 2.35, 0.04, 30 + i);
    frame(x0 + 0.012, 1.98, x1 - 0.012, 2.35, 'rgba(40,46,54,0.45)', 2);
    latch((x0 + x1) / 2, 2.0, 0.06);
    placard(x0 + 0.03, 2.27, x1 - 0.03, 2.31, units[i]);
  }
  const map = new THREE.CanvasTexture(cc), orm = new THREE.CanvasTexture(co);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, orm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; }
  return { map, orm };
}
/** UVs for a galley unit: front and back faces lay the module out from x0 (the back faces mirrored, so placards read
 *  the right way round from either side), side faces either repeat the module along z (low units with carts on
 *  every side) or sample the plain seam strip, as do the tops. */
function galleyUV(g, x0, z0 = 0, sideFronts = false) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2), [mw, mh] = GALLEY_MOD, seam = 0.84 / mw;
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const v = (p.getY(i) - FY) / mh;
    let u;
    if (az >= ax && az >= ay) u = (nz >= 0 ? p.getX(i) - x0 : x0 - p.getX(i)) / mw;
    else if (ax >= ay && sideFronts) u = (nx >= 0 ? z0 - p.getZ(i) : p.getZ(i) - z0) / mw;
    else u = seam;
    uv[i * 2] = u; uv[i * 2 + 1] = ay > ax && ay > az ? 0.99 : v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// Class-divider curtain: navy wool with a fine woven twill, a slate pinstripe and a weighted hem (u repeats 3 times).
const curtainTex = () => canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#26345A'; g.fillRect(0, 0, w, h);
  const rng = mulberry32(57);
  for (let x = 0; x < w; x++) { g.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rng() * 0.05})`; g.fillRect(x, 0, 1, h); }
  for (let y = 0; y < h; y += 2) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, y, w, 1); }
  g.fillStyle = 'rgba(150,165,205,0.22)'; g.fillRect(w * 0.5 - 1, 0, 2, h);
  g.fillStyle = '#18213C'; g.fillRect(0, h - 18, w, 18);
  g.fillStyle = 'rgba(150,165,205,0.3)'; g.fillRect(0, h - 20, w, 2); g.fillRect(0, 6, w, 2);
}, { repeat: true });
// Flight-deck door face: an inset panel, a brushed kick plate and a push plate by the handle.
const flightDoorTex = () => canvasTex(256, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'rgba(40,40,44,0.35)'; g.lineWidth = 3; rr(g, 22, 26, w - 44, h * 0.56, 10); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5; rr(g, 24, 28, w - 48, h * 0.56 - 4, 9); g.stroke();
  const kg = g.createLinearGradient(0, 0, w, 0); kg.addColorStop(0, '#9CA2AA'); kg.addColorStop(0.5, '#C7CCD2'); kg.addColorStop(1, '#9CA2AA');
  g.fillStyle = kg; g.fillRect(8, h - 70, w - 16, 62);
  const rng = mulberry32(81); for (let y = h - 70; y < h - 8; y++) { g.fillStyle = `rgba(0,0,0,${rng() * 0.08})`; g.fillRect(8, y, w - 16, 1); }
  g.fillStyle = '#B9BEC5'; rr(g, w - 64, h * 0.42, 40, 92, 6); g.fill();
  g.strokeStyle = 'rgba(30,30,34,0.4)'; g.lineWidth = 2; rr(g, w - 64, h * 0.42, 40, 92, 6); g.stroke();
});

// ---------------------------------------------------------------- build
export function buildCabin(airliner) {
  const q = G.qualityCfg || {};
  const group = lazyMatrices(new THREE.Group()); group.name = 'cabin';
  const always = new THREE.Group(); always.name = 'cabinAlways'; group.add(always);

  // ---- materials (one per row of the materials table)
  const carpetT = makeCarpet(256); carpetT.repeat.set(1, 1);
  const galleyT = galleyTex();
  const screen = makeScreen();
  const M = {
    wall: new THREE.MeshStandardMaterial({ color: '#E8E6E1', roughness: 0.6, metalness: 0 }),
    reveal: new THREE.MeshStandardMaterial({ color: '#DCDAD4', roughness: 0.6, side: THREE.DoubleSide }),
    carpet: new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: carpetT, roughness: 1, metalness: 0 }),
    lino: new THREE.MeshStandardMaterial({ color: '#5E636B', roughness: 0.75, metalness: 0.05 }),
    fabric: new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: makeSeatFabric(128), roughness: 0.9, metalness: 0 }),
    leather: new THREE.MeshStandardMaterial({ color: '#3B2F2A', roughness: 0.55, metalness: 0 }),
    shell: new THREE.MeshStandardMaterial({ color: '#D9D5CC', roughness: 0.45, metalness: 0 }),
    steel: new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: galleyT.map, roughnessMap: galleyT.orm, metalnessMap: galleyT.orm, roughness: 1, metalness: 1 }),
    curtain: new THREE.MeshStandardMaterial({ color: '#FFFFFF', map: curtainTex(), roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
    led: new THREE.MeshBasicMaterial({ color: '#6A5ACD', toneMapped: false }),
    plastic: new THREE.MeshStandardMaterial({ color: '#2A2D33', roughness: 0.6, metalness: 0.05 }),
    trim: new THREE.MeshStandardMaterial({ color: '#9A9DA3', roughness: 0.4, metalness: 0.6 }),
    headrest: new THREE.MeshStandardMaterial({ color: '#E9E6DF', roughness: 0.9 }),
    screenOn: new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false }),
    screenOff: new THREE.MeshStandardMaterial({ color: '#07080B', roughness: 0.15, metalness: 0.2 }),
    path: new THREE.MeshBasicMaterial({ color: '#FF8A2A', toneMapped: false }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#C8DCFF', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, depthWrite: false }),
    bezel: new THREE.MeshStandardMaterial({ map: bezelTex(), roughness: 0.5, alphaTest: 0.5 }),
    blind: new THREE.MeshStandardMaterial({ color: '#D9D3C6', roughness: 0.85, side: THREE.DoubleSide }),
    door: new THREE.MeshStandardMaterial({ color: '#CFCCC5', roughness: 0.5, metalness: 0.05 }),
    red: new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.6 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#F2C200', roughness: 0.6 }),
    crew: new THREE.MeshStandardMaterial({ color: '#4B505B', roughness: 0.95 }),
    mattress: new THREE.MeshStandardMaterial({ color: '#2E3A55', roughness: 0.9 }),
    pillow: new THREE.MeshStandardMaterial({ color: '#E6E4DE', roughness: 0.9 }),
    nightLight: new THREE.MeshBasicMaterial({ color: '#FF4A2A', toneMapped: false }),
    reading: new THREE.MeshBasicMaterial({ color: '#FFD9A0', toneMapped: false })
  };
  const exitL = makeLabel('EXIT', '#FFFFFF', '#14A84A', 40);
  M.exit = new THREE.MeshBasicMaterial({ map: exitL.texture, toneMapped: false, side: THREE.DoubleSide });
  const occL = makeLabel('OCCUPIED', '#FFFFFF', '#C8281E', 28), vacL = makeLabel('VACANT', '#FFFFFF', '#1E8A3A', 28);
  M.occupied = new THREE.MeshBasicMaterial({ map: occL.texture, toneMapped: false });
  M.vacant = new THREE.MeshBasicMaterial({ map: vacL.texture, toneMapped: false });
  const crewL = makeLabel('CREW ONLY', '#1A1C1F', '#E6E3DC', 30);
  M.crewSign = new THREE.MeshStandardMaterial({ map: crewL.texture, roughness: 0.6 });
  M.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFE2B0').multiplyScalar(2.2), toneMapped: false });
  // the crew rest: quilted insulation lining, a dark cord carpet, a warm strip light along the crown
  const quilt = makeQuilt('#A7A9AE', 256, 21);
  quilt.map.repeat.set(1.4, 1.4); quilt.normalMap.repeat.set(1.4, 1.4);
  M.crewShell = new THREE.MeshStandardMaterial({ map: quilt.map, normalMap: quilt.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.92, side: THREE.DoubleSide });
  const crewCarpet = makeCarpet(256); crewCarpet.repeat.set(1, 1);
  M.crewFloor = new THREE.MeshStandardMaterial({ color: '#59606E', map: crewCarpet, roughness: 1 });
  M.crewStrip = new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFD6A8').multiplyScalar(0.32), toneMapped: false });
  // every lit cabin surface takes the light fields (the coves, reading lights, path lights, moonlight and the AO)
  for (const k in M) if (k !== 'glass') CabinLight.patch(M[k]);
  // the reflection map lights matte surfaces too: keep it faint on them, full on the metals
  const ENV_K = { wall: 0.3, reveal: 0.3, carpet: 0.15, lino: 0.4, fabric: 0.2, leather: 0.6, shell: 0.45, steel: 1.2, curtain: 0.15, plastic: 0.5,
    trim: 1.0, headrest: 0.2, screenOff: 0.9, bezel: 0.35, blind: 0.25, door: 0.4, red: 0.4, yellow: 0.4, crew: 0.3, mattress: 0.15, pillow: 0.2,
    crewSign: 0.3, crewShell: 0.25, crewFloor: 0.15 };
  for (const k in ENV_K) if (M[k] && M[k].envMapIntensity !== undefined) M[k].envMapIntensity = ENV_K[k];

  // ---- zones and per-zone geometry buckets (merged into one mesh per material per zone)
  const zones = {};
  for (const z of ZONES) {
    const zg = new THREE.Group(); zg.name = 'zone_' + z.id;
    group.add(zg);
    lazyMatrices(zg);
    zones[z.id] = { def: z, group: zg, buckets: new Map(), visible: true, index: ZONES.indexOf(z) };
  }
  const zoneOfZ = (z) => { for (const d of ZONES) if (d.id !== 'crewRest' && z >= d.z[0] && z < d.z[1]) return d.id; return z < -27.5 ? 'cockpit' : 'aftGalley'; };
  const add = (zoneId, mat, g) => { const zb = zones[zoneId].buckets; if (!zb.has(mat)) zb.set(mat, []); zb.get(mat).push(g); };
  const alwaysBuckets = new Map();
  const addAlways = (mat, g) => { if (!alwaysBuckets.has(mat)) alwaysBuckets.set(mat, []); alwaysBuckets.get(mat).push(g); };

  const windows = LIVERY.windows.length ? LIVERY.windows : [];
  const holeAt = (z) => windows.find((w) => Math.abs(w.z - z) < WIN_HW + 1e-4);

  // ---- main-deck shell, floor, bins and ceilings, zone by zone
  for (const d of ZONES) {
    if (d.id === 'cockpit' || d.id === 'crewRest') continue;
    const [z0, z1] = d.z, cabinZone = CABIN_ZONES.has(d.id);
    const top = cabinZone ? BIN_Y0 : CEIL_C;
    // sidewalls (indexed (y, z) grid with window holes)
    for (const s of [-1, 1]) {
      const ys = [FY, -0.45, -0.2, 0.0, WIN_Y0, WIN_Y1, 0.75, BIN_Y0, 1.35, CEIL_C].filter((y) => y <= top + 1e-6);
      const zset = new Set([z0, z1]);
      for (let z = Math.ceil(z0 * 2) / 2; z < z1; z += 0.5) if (z > z0) zset.add(z);
      for (const w of windows) if (w.z + WIN_HW > z0 && w.z - WIN_HW < z1) { zset.add(clamp(w.z - WIN_HW, z0, z1)); zset.add(clamp(w.z + WIN_HW, z0, z1)); }
      const zs = [...zset].sort((a, b) => a - b);
      const pos = [], nrm = [], uv = [], idx = [];
      for (const y of ys) for (const z of zs) {
        const sc = sec(z), dy = y - sc.cy, x = s * Math.sqrt(Math.max(0, sc.r * sc.r - dy * dy));
        pos.push(x, y, z); const l = Math.hypot(x, dy) || 1; nrm.push(-x / l, -dy / l, 0); uv.push(z, y);
      }
      const cols = zs.length;
      for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
        const yc = (ys[i] + ys[i + 1]) / 2, zc = (zs[j] + zs[j + 1]) / 2;
        if (yc > WIN_Y0 && yc < WIN_Y1 && holeAt(zc)) continue;
        const a = i * cols + j, b = a + 1, c = a + cols, e = c + 1;
        // a (y_i, z_j), b (y_i, z_j+1), c (y_i+1, z_j): face normal of (a, b, c) = dz x dy; flip by side
        if (s > 0) idx.push(a, b, c, b, e, c); else idx.push(a, c, b, b, c, e);
      }
      add(d.id, M.wall, geo(pos, nrm, uv, idx));
    }
    // floor
    add(d.id, cabinZone ? M.carpet : M.lino, flatStrip(FY, z0, z1, (z) => halfWidth(z, FY), true, [1.83, 1.6]));
    if (cabinZone) {
      // side bins, LED coves, centre bins (economy) and the stepped ceiling
      for (const s of [-1, 1]) {
        const prof = [[BIN_X + 0.03, BIN_Y1], [BIN_X - 0.03, (BIN_Y0 + BIN_Y1) / 2], [BIN_X, BIN_Y0], [halfWidth(0, BIN_Y0) + 0.02, BIN_Y0]].map(([x, y]) => [s * x, y]);
        add(d.id, M.wall, sweepZ(prof, z0, z1, [0, 0.3]));
        add(d.id, M.led, boxAt(s * 2.05 - 0.012, s * 2.05 + 0.012, 1.612, 1.624, z0, z1));
        // bin latches and door seams every 1.62 m
        for (let z = z0 + 0.81; z < z1 - 0.2; z += 1.62) {
          add(d.id, M.plastic, boxAt(s * (BIN_X - 0.035) - 0.012, s * (BIN_X - 0.035) + 0.012, BIN_Y0 + 0.05, BIN_Y0 + 0.08, z - 0.09, z + 0.09));
          add(d.id, M.plastic, boxAt(s * (BIN_X + 0.005) - 0.004, s * (BIN_X + 0.005) + 0.004, BIN_Y0 + 0.02, BIN_Y1 - 0.02, z + 0.8, z + 0.806));
        }
      }
      const economy = d.id !== 'business';
      if (economy) {
        add(d.id, M.wall, sweepZ([[-0.75, BIN_Y1], [-0.75, 1.27], [-0.68, 1.2], [0.68, 1.2], [0.75, 1.27], [0.75, BIN_Y1]], z0, z1, [0, 1.4], true));
        for (const s of [-1, 1]) add(d.id, M.led, boxAt(s * 0.79 - 0.006, s * 0.79 + 0.006, 1.6, 1.68, z0, z1));
      }
      const ceil = [[-BIN_X, BIN_Y1], [-1.95, CEIL_A], [-0.8, CEIL_A], [-0.75, CEIL_C], [0.75, CEIL_C], [0.8, CEIL_A], [1.95, CEIL_A], [BIN_X, BIN_Y1]];
      add(d.id, M.wall, sweepZ(ceil, z0, z1, [0, 0]));
    } else {
      add(d.id, M.wall, flatStrip(CEIL_C, z0, z1, (z) => halfWidth(z, CEIL_C) + 0.02, false));
      for (const s of [-1, 1]) add(d.id, M.led, boxAt(s * 1.0 - 0.012, s * 1.0 + 0.012, CEIL_C - 0.012, CEIL_C - 0.002, z0 + 0.15, z1 - 0.15));
    }
  }

  // ---- window reveals, surrounds, blinds and glass (instanced)
  {
    const bezGeo = new THREE.PlaneGeometry(0.4, 0.53);
    const blindGeo = new THREE.PlaneGeometry(CB.WINDOW_W, CB.WINDOW_H);
    const glassGeo = new THREE.PlaneGeometry(CB.WINDOW_W, CB.WINDOW_H);
    const n = windows.length * 2;
    const bez = new THREE.InstancedMesh(bezGeo, M.bezel, n), bl = new THREE.InstancedMesh(blindGeo, M.blind, n), gl = new THREE.InstancedMesh(glassGeo, M.glass, n);
    bez.frustumCulled = bl.frustumCulled = gl.frustumCulled = false;
    gl.renderOrder = 3;
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), nz = new THREE.Vector3(0, 0, 1), nn = new THREE.Vector3();
    let k = 0, kb = 0;
    for (const w of windows) for (const s of [-1, 1]) {
      const y = CB.WINDOW_Y, xi = s * halfWidth(w.z, y);
      nn.set(-xi, -y, 0).normalize();
      qq.setFromUnitVectors(nz, nn);
      p.set(xi, y, w.z).addScaledVector(nn, 0.016);
      bez.setMatrixAt(k, m.compose(p, qq, sc));
      p.set(s * Math.sqrt(A.RADIUS * A.RADIUS - y * y) * 0.995, y, w.z);
      gl.setMatrixAt(k, m.compose(p, qq, sc));
      // blinds: fully down on unlit windows, a raised edge showing at the top otherwise
      const xm = s * Math.sqrt((R + 0.07) ** 2 - y * y);
      if (!w.lit) { p.set(xm, y, w.z); bl.setMatrixAt(kb++, m.compose(p, qq, sc)); }
      else { p.set(xm, WIN_Y1 - 0.025, w.z); bl.setMatrixAt(kb++, m.compose(p, qq, new THREE.Vector3(1, 0.14, 1))); }
      k++;
      // reveal: four quads from the inner trim to the skin
      const zA = w.z - WIN_HW, zB = w.z + WIN_HW;
      const xin = (yy) => s * halfWidth(w.z, yy), xout = (yy) => s * Math.sqrt(A.RADIUS * A.RADIUS - yy * yy);
      const P = [];
      const quad = (a, b, c, d) => P.push(...a, ...b, ...c, ...a, ...c, ...d);
      quad([xin(WIN_Y0), WIN_Y0, zA], [xin(WIN_Y0), WIN_Y0, zB], [xout(WIN_Y0), WIN_Y0, zB], [xout(WIN_Y0), WIN_Y0, zA]);
      quad([xin(WIN_Y1), WIN_Y1, zA], [xin(WIN_Y1), WIN_Y1, zB], [xout(WIN_Y1), WIN_Y1, zB], [xout(WIN_Y1), WIN_Y1, zA]);
      quad([xin(WIN_Y0), WIN_Y0, zA], [xin(WIN_Y1), WIN_Y1, zA], [xout(WIN_Y1), WIN_Y1, zA], [xout(WIN_Y0), WIN_Y0, zA]);
      quad([xin(WIN_Y0), WIN_Y0, zB], [xin(WIN_Y1), WIN_Y1, zB], [xout(WIN_Y1), WIN_Y1, zB], [xout(WIN_Y0), WIN_Y0, zB]);
      add(zoneOfZ(w.z), M.reveal, geo(P, null, null, null));
    }
    bez.count = gl.count = k; bl.count = kb;
    for (const im of [bez, bl, gl]) { im.instanceMatrix.needsUpdate = true; always.add(im); }
  }

  // ---- doors on the sidewalls (panels, handles, red girt bars) with green EXIT signs
  const exitSigns = [];
  for (const dr of DOORS) for (const s of dr.sides) {
    const zone = zoneOfZ(dr.z);
    const z0 = dr.z - dr.w / 2, z1 = dr.z + dr.w / 2, y0 = dr.hatch ? -0.3 : FY + 0.02, y1 = dr.hatch ? 0.75 : 1.3;
    const ys = [], N = 8; for (let i = 0; i <= N; i++) ys.push(lerp(y0, y1, i / N));
    const prof = ys.map((y) => [s * (halfWidth(dr.z, y) - 0.025), y]);
    add(zone, M.door, sweepZ(prof, z0, z1, [0, 0.4]));
    const xh = s * (halfWidth(dr.z, 0.35) - 0.06);
    add(zone, M.trim, boxAt(xh - 0.02, xh + 0.02, 0.2, 0.26, dr.z - 0.22, dr.z + 0.12));
    if (!dr.hatch) {
      const xg = s * (halfWidth(dr.z, -0.35) - 0.05);
      add(zone, M.red, boxAt(xg - 0.015, xg + 0.015, -0.4, -0.36, z0 + 0.05, z1 - 0.05));
      add(zone, M.plastic, boxAt(s * (halfWidth(dr.z, 0.9) - 0.04) - 0.01, s * (halfWidth(dr.z, 0.9) - 0.04) + 0.01, 0.82, 0.98, dr.z - 0.09, dr.z + 0.09));
    }
    exitSigns.push([s * 1.75, CEIL_C - 0.12, dr.z + (dr.z > 0 ? -0.7 : 0.7)]);
  }
  {
    const eg = new THREE.PlaneGeometry(0.3, 0.3 / exitL.aspect);
    const im = new THREE.InstancedMesh(eg, M.exit, exitSigns.length);
    const m = new THREE.Matrix4();
    exitSigns.forEach(([x, y, z], i) => im.setMatrixAt(i, m.makeTranslation(x, y, z)));
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
    always.add(im);
  }

  // ---- bulkheads (zone boundaries B2..B7), the cockpit bulkhead and the aft end wall
  for (const id in BULKHEADS) {
    const b = BULKHEADS[id];
    addAlways(M.wall, crossWall(b.z, CEIL_A + 0.01, OPENINGS[b.aisle].map(([xa, xb]) => [xa, xb, 2.0]), 0.06));
    for (const [xa, xb] of OPENINGS[b.aisle]) addAlways(M.plastic, boxAt(xa, xb, FY + 1.98, FY + 2.02, b.z - 0.05, b.z + 0.05));
  }
  addAlways(M.wall, crossWall(COCKPIT.Z_DOOR, null, [[COCKPIT.DOOR_X[0] - 0.02, COCKPIT.DOOR_X[1] + 0.02, COCKPIT.DOOR_H + 0.01]], 0.08));
  addAlways(M.wall, crossWall(16.52, CEIL_C + 0.01, [], 0.04));

  // ---- galleys, carts, lavatories (doors facing inboard, OCCUPIED signs), the crew-rest stair
  const lavs = {};
  for (const mo of MONUMENTS) {
    const zone = zoneOfZ((mo.z[0] + mo.z[1]) / 2);
    const [x0, x1] = mo.x, [z0, z1] = mo.z;
    if (mo.kind === 'galley') {
      // the module runs out from the aisle end, so the full cart bays sit by the aisle and the part module by the wall
      const inb = x0 < 0 ? x1 : x0, x0m = x0 < 0 ? inb - Math.ceil((x1 - x0) / GALLEY_MOD[0]) * GALLEY_MOD[0] : inb;
      add(zone, M.steel, galleyUV(boxAt(x0, x1, FY, CEIL_C, z0, z1), x0m));
      // the worktop lip and the oven handle bars stand proud of the front
      add(zone, M.plastic, boxAt(x0, x1, FY + 0.955, FY + 1.02, z1, z1 + 0.04));
      for (let mx = x0m; mx < x1 - 0.1; mx += GALLEY_MOD[0]) for (const ox of [0.03, 0.43]) {
        const a = Math.max(x0, mx + ox + 0.05), b = Math.min(x1, mx + ox + 0.33);
        if (b - a > 0.1) add(zone, M.trim, boxAt(a, b, FY + 1.862, FY + 1.883, z1 + 0.012, z1 + 0.03));
      }
    }
    else if (mo.kind === 'galleyRear') {
      // back slab plus three front units, leaving two jump-seat recesses for the attendants
      add(zone, M.steel, galleyUV(boxAt(x0, x1, FY, CEIL_C, 16.3, z1), 0.95));
      for (const [a, b] of [[-1.6, -1.45], [-0.95, 0.95], [1.45, 1.6]]) add(zone, M.steel, galleyUV(boxAt(a, b, FY, CEIL_C, z0, 16.3), b - a < 0.3 ? b + 0.675 : b - 0.01));
      for (const sx of [-1.2, 1.2]) {
        add(zone, M.plastic, boxAt(sx - 0.22, sx + 0.22, FY + 0.4, FY + 0.47, 15.95, 16.3));
        add(zone, M.plastic, boxAt(sx - 0.22, sx + 0.22, FY + 0.5, FY + 1.05, 16.26, 16.3));
        add(zone, M.steel, galleyUV(boxAt(sx - 0.25, sx + 0.25, FY + 1.25, CEIL_C, 15.95, 16.3), sx + 0.6));
      }
      add(zone, M.plastic, boxAt(-0.95, 0.95, FY + 0.955, FY + 1.02, 15.85, 15.9));                  // worktop lip
    } else if (mo.kind === 'cart') {
      add(zone, M.steel, galleyUV(boxAt(x0 + 0.02, x1 - 0.02, FY + 0.04, FY + 0.95, z0 + 0.02, z1 - 0.02), x1));
      const hx = mo.x[0] < 0 ? x1 - 0.01 : x0 + 0.01;
      add(zone, M.plastic, boxAt(hx - 0.015, hx + 0.015, FY + 0.9, FY + 0.94, z0 + 0.1, z1 - 0.1));
      for (const wz of [z0 + 0.08, z1 - 0.08]) for (const wx of [x0 + 0.08, x1 - 0.08]) add(zone, M.plastic, boxAt(wx - 0.03, wx + 0.03, FY, FY + 0.05, wz - 0.03, wz + 0.03));
    } else if (mo.kind === 'galleyLow') {
      add(zone, M.steel, galleyUV(boxAt(x0, x1, FY, FY + 0.955, z0, z1), x0 - 0.01, z1 + 0.06, true));
      add(zone, M.plastic, boxAt(x0 - 0.02, x1 + 0.02, FY + 0.955, FY + 1.02, z0 - 0.02, z1 + 0.02));
    } else if (mo.kind === 'lav') {
      add(zone, M.wall, boxAt(x0, x1, FY, CEIL_C, z0, z1));
      const s = mo.door, fx = s > 0 ? x1 : x0;
      const dz0 = (z0 + z1) / 2 - 0.33, dz1 = (z0 + z1) / 2 + 0.33;
      const doorPivot = new THREE.Group();
      doorPivot.position.set(fx + s * 0.012, FY, dz0);
      const panel = new THREE.Mesh(boxAt(-0.012, 0.012, 0.02, 1.95, 0, dz1 - dz0), M.door);
      doorPivot.add(panel);
      const handle = new THREE.Mesh(boxAt(s * 0.012, s * 0.03, 0.95, 0.99, dz1 - dz0 - 0.12, dz1 - dz0 - 0.04), M.trim);
      doorPivot.add(handle);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14 / occL.aspect), M.vacant);
      sign.position.set(s * 0.016, 1.62, (dz1 - dz0) / 2);
      sign.rotation.y = s * Math.PI / 2;
      doorPivot.add(sign);
      zones[zone].group.add(doorPivot);
      lavs[mo.id] = { id: mo.id, pivot: doorPivot, sign, side: s, open: 0, occupied: false, centre: new THREE.Vector3((x0 + x1) / 2, FY, (z0 + z1) / 2), doorPos: new THREE.Vector3(fx + s * 0.35, FY, (z0 + z1) / 2) };
    }
  }

  // ---- the crew-rest stair: enclosure, steps, handrails and the door at the bottom (faces forward)
  let stairDoor;
  {
    const zone = 'aftGalley';
    const [sx0, sx1] = STAIR.x, [sz0, sz1] = STAIR.z;
    add(zone, M.wall, boxAt(sx0 - 0.04, sx0, FY, CEIL_C, sz0, sz1));
    add(zone, M.wall, boxAt(sx1, sx1 + 0.04, FY, CEIL_C, sz0, sz1));
    add(zone, M.wall, boxAt(sx0 - 0.04, sx1 + 0.04, FY + 2.0, CEIL_C, sz0 - 0.02, sz0 + 0.02));
    const rise = (CR_FLOOR - FY) / STAIR.steps, run = (sz1 - sz0) / STAIR.steps;
    for (let i = 0; i < STAIR.steps; i++) {
      const y = FY + (i + 1) * rise, z = sz0 + (i + 0.5) * run + 0.05;
      add(zone, M.lino, boxAt(sx0 + 0.01, sx1 - 0.01, y - 0.04, y, z - 0.11, z + 0.11));
      add(zone, M.yellow, boxAt(sx0 + 0.01, sx1 - 0.01, y - 0.004, y + 0.002, z - 0.115, z - 0.085));
    }
    const ang = Math.atan2(CR_FLOOR - FY, sz1 - sz0), len = Math.hypot(CR_FLOOR - FY, sz1 - sz0);
    for (const hx of [sx0 + 0.04, sx1 - 0.04]) add(zone, M.trim, xform(new THREE.CylinderGeometry(0.015, 0.015, len, 6), { pos: [hx, (FY + CR_FLOOR) / 2 + 0.85, (sz0 + sz1) / 2], rot: [Math.PI / 2 - ang, 0, 0] }));
    stairDoor = new THREE.Group();
    stairDoor.position.set(sx1, FY, sz0);
    const dp = new THREE.Mesh(boxAt(-(sx1 - sx0) + 0.01, 0, 0.01, 1.98, -0.02, 0.02), M.door);
    stairDoor.add(dp);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3 / crewL.aspect), M.crewSign);
    sign.position.set(-(sx1 - sx0) / 2, 1.45, -0.025); sign.rotation.y = Math.PI;
    stairDoor.add(sign);
    stairDoor.add(new THREE.Mesh(boxAt(-(sx1 - sx0) + 0.05, -(sx1 - sx0) + 0.09, 0.95, 0.99, -0.05, -0.02), M.trim));
    zones[zone].group.add(stairDoor);
  }

  // ---- seats (economy, instanced per part) and business pods (merged)
  const seats = [];
  const seatMats = { eco: [], ecoUp: [] };
  for (const zoneId of ['fwdEconomy', 'aftEconomy']) {
    const rows = ROWS[zoneId];
    for (const row of rows) {
      const z = rowZ(row);
      const upright = row === 18 || row === 45;            // rows in front of a bulkhead don't recline
      for (const L of 'ABCDEFGHK') seats.push({ id: row + L, row, letter: L, cls: 'economy', x: SEAT_X[L], z, zone: zoneId, upright });
    }
  }
  for (const row of ROWS.business) for (const L of 'ADFK') seats.push({ id: row + L, row, letter: L, cls: 'business', x: POD_X[L], z: rowZ(row), zone: 'business', upright: false });
  seats.forEach((s, i) => { s.index = i; s.hip = new THREE.Vector3(s.x, FY + 0.47, s.z + 0.32); s.occupied = false; s.passenger = null; });
  const eco = seats.filter((s) => s.cls === 'economy');
  {
    const parts = {
      cushion: xform(roundedBox(0.44, 0.11, 0.47, 0.03, 1), { pos: [0, 0.395, 0.255] }),
      back: xform(roundedBox(0.44, 0.71, 0.1, 0.035, 1), { pos: [0, 0.355, 0.05] }),
      head: xform(new THREE.BoxGeometry(0.3, 0.18, 0.012), { pos: [0, 0.6, -0.006] }),
      screen: xform(new THREE.PlaneGeometry(0.2, 0.125), { pos: [0, 0.47, 0.102] }),
      frame: merge([xform(new THREE.BoxGeometry(0.42, 0.05, 0.4), { pos: [0, 0.315, 0.27] }),
        xform(new THREE.BoxGeometry(0.035, 0.3, 0.035), { pos: [-0.17, 0.15, 0.08] }), xform(new THREE.BoxGeometry(0.035, 0.3, 0.035), { pos: [0.17, 0.15, 0.08] }),
        xform(new THREE.BoxGeometry(0.035, 0.3, 0.035), { pos: [-0.17, 0.15, 0.44] }), xform(new THREE.BoxGeometry(0.035, 0.3, 0.035), { pos: [0.17, 0.15, 0.44] }),
        xform(new THREE.BoxGeometry(0.04, 0.045, 0.4), { pos: [-0.24, 0.585, 0.26] }), xform(new THREE.BoxGeometry(0.03, 0.17, 0.03), { pos: [-0.24, 0.48, 0.42] })]),
      endArm: merge([xform(new THREE.BoxGeometry(0.04, 0.045, 0.4), { pos: [0.24, 0.585, 0.26] }), xform(new THREE.BoxGeometry(0.03, 0.17, 0.03), { pos: [0.24, 0.48, 0.42] })])
    };
    const n = eco.length;
    const ends = eco.filter((s) => s.letter === 'C' || s.letter === 'F' || s.letter === 'K');
    const rng = mulberry32(611);
    const on = eco.filter(() => rng() < 0.55);
    const off = eco.filter((s) => !on.includes(s));
    const IM = (g, mat, count) => { const im = new THREE.InstancedMesh(g, mat, count); im.frustumCulled = false; im.receiveShadow = true; return im; };
    const meshes = {
      cushion: IM(parts.cushion, M.fabric, n), back: IM(parts.back, M.fabric, n), head: IM(parts.head, M.headrest, n),
      frame: IM(parts.frame, M.plastic, n), endArm: IM(parts.endArm, M.plastic, ends.length),
      screenOn: IM(parts.screen, M.screenOn, on.length), screenOff: IM(parts.screen, M.screenOff, off.length)
    };
    const base = new THREE.Matrix4(), piv = new THREE.Matrix4(), rot = new THREE.Matrix4(), bm = new THREE.Matrix4();
    const backM = new Map();
    eco.forEach((s, i) => {
      base.makeTranslation(s.x, FY, s.z);
      meshes.cushion.setMatrixAt(i, base); meshes.frame.setMatrixAt(i, base);
      piv.makeTranslation(0, 0.4, 0.48); rot.makeRotationX((s.upright ? 4 : 18) * DEG);
      bm.copy(base).multiply(piv).multiply(rot);
      meshes.back.setMatrixAt(i, bm); meshes.head.setMatrixAt(i, bm);
      backM.set(s, bm.clone());
    });
    ends.forEach((s, i) => meshes.endArm.setMatrixAt(i, base.makeTranslation(s.x, FY, s.z)));
    on.forEach((s, i) => meshes.screenOn.setMatrixAt(i, backM.get(s)));
    off.forEach((s, i) => meshes.screenOff.setMatrixAt(i, backM.get(s)));
    for (const k in meshes) { meshes[k].instanceMatrix.needsUpdate = true; always.add(meshes[k]); }
  }
  // business pods: shell walls, leather seat, ottoman, console and screen (good cover)
  for (const s of seats.filter((x) => x.cls === 'business')) {
    const x = s.x, z = s.z, zf = z - 0.45, zb = z + 1.05, hw = 0.475, outboard = Math.abs(x) > 1.5, aisleSide = outboard ? -Math.sign(x) : Math.sign(x);
    const top = 0.45;
    // walls: outer (window or centre divider) full length, aisle side only behind the seat, front console
    add('business', M.shell, boxAt(x - aisleSide * hw - 0.025, x - aisleSide * hw + 0.025, FY, top, zf, zb));
    add('business', M.shell, boxAt(x + aisleSide * hw - 0.025, x + aisleSide * hw + 0.025, FY, top, z + 0.35, zb));
    add('business', M.shell, boxAt(x - hw, x + hw, FY, top - 0.25, zf - 0.03, zf + 0.03));
    add('business', M.shell, boxAt(x - hw, x + hw, FY, top, zb - 0.04, zb));
    add('business', M.leather, xform(roundedBox(0.56, 0.12, 0.6, 0.04, 1), { pos: [x, FY + 0.46, z + 0.3] }));
    add('business', M.leather, xform(roundedBox(0.56, 0.72, 0.13, 0.05, 1), { pos: [x, FY + 0.86, z + 0.72], rot: [15 * DEG, 0, 0] }));
    add('business', M.leather, xform(roundedBox(0.44, 0.34, 0.36, 0.05, 1), { pos: [x, FY + 0.17, zf + 0.22] }));
    add('business', M.plastic, boxAt(x - aisleSide * (hw - 0.14) - 0.1, x - aisleSide * (hw - 0.14) + 0.1, FY + 0.55, FY + 0.6, z - 0.05, z + 0.85));
    add('business', M.screenOn, xform(new THREE.PlaneGeometry(0.42, 0.26), { pos: [x, FY + 0.82, zf + 0.05] }));
    add('business', M.plastic, boxAt(x - 0.23, x + 0.23, FY + 0.67, FY + 0.97, zf + 0.025, zf + 0.04));
  }

  // ---- reading lights: about one seat in five has its lamp on (the light field draws the pool, this the lens)
  {
    const rng = mulberry32(907), on = [], lamps = [];
    const COL = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5, G: 6, H: 7, K: 8 };
    for (const s of seats) {
      if (rng() > (s.cls === 'business' ? 0.3 : 0.2)) continue;
      (on[s.row] = on[s.row] || [])[COL[s.letter]] = 1;
      const side = Math.abs(s.x) > 1.3;
      const lx = side ? Math.sign(s.x) * 2.14 : s.x, ly = side ? 1.04 : s.cls === 'business' ? 1.64 : 1.19;
      lamps.push([lx, ly - 0.004, s.z + 0.38]);
    }
    CabinLight.setReadingMap(on);
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.026, 0.008, 10), M.lamp, lamps.length);
    const m = new THREE.Matrix4();
    lamps.forEach(([x, y, z], i) => im.setMatrixAt(i, m.makeTranslation(x, y, z)));
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
    always.add(im);
  }

  // ---- floor path lights along the aisles
  {
    const pts = [];
    for (const zoneId of ['fwdEconomy', 'aftEconomy']) for (const row of ROWS[zoneId]) for (const x of [-1.21, -0.77, 0.77, 1.21]) pts.push([x, rowZ(row) + 0.3]);
    for (const row of ROWS.business) for (const x of [-1.58, -1.02, 1.02, 1.58]) for (const dz of [0, 0.8]) pts.push([x, rowZ(row) + dz]);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.012, 0.12), M.path, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach(([x, z], i) => im.setMatrixAt(i, m.makeTranslation(x, FY + 0.006, z)));
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
    always.add(im);
  }

  // ---- oxygen masks (hidden until the DIVE): a yellow cup on a clear tube above every seat
  const masks = { on: false, t: 0, list: [] };
  {
    const n = seats.length;
    masks.cups = new THREE.InstancedMesh(xform(new THREE.CylinderGeometry(0.045, 0.06, 0.07, 10, 1, true), { pos: [0, -0.035, 0] }), M.yellow, n);
    masks.tubes = new THREE.InstancedMesh(xform(new THREE.CylinderGeometry(0.005, 0.005, 1, 4), { pos: [0, -0.5, 0] }), new THREE.MeshStandardMaterial({ color: '#E8F0F0', roughness: 0.3, transparent: true, opacity: 0.6 }), n);
    for (const im of [masks.cups, masks.tubes]) { im.count = 0; im.frustumCulled = false; always.add(im); }
    const rng = mulberry32(33);
    for (const s of seats) masks.list.push({ x: s.x, z: s.z + 0.3, y0: 1.02, len: 0.42 + rng() * 0.08, swing: 0, vel: (rng() - 0.5) * 2, phase: rng() * 6, delay: rng() * 0.35 });
  }

  // ---- curtains across the aisles at B2..B7 (one dynamic mesh; they sway, part when walked through, and open on breach)
  const curtains = [];
  const CW = 29, CH = 11;   // vertices across, down (enough across for the pleats to read)
  for (const bp of BREACH_POINTS) {
    const b = BULKHEADS[bp.id]; if (!b) continue;
    OPENINGS[b.aisle].forEach(([xa, xb], k) => curtains.push({ id: bp.id + (k === 0 ? 'L' : 'R'), bp: bp.id, x0: xa + 0.01, x1: xb - 0.01, z: b.z - 0.05,
      zone: bp.to, open: 0, target: 0, breached: false, phase: k * 1.7 + curtains.length, side: k === 0 ? -1 : 1 }));
  }
  const curtainGeo = new THREE.BufferGeometry();
  {
    const nv = curtains.length * CW * CH;
    curtainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    curtainGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const uv = new Float32Array(nv * 2);
    curtains.forEach((c, ci) => { for (let i = 0; i < CH; i++) for (let j = 0; j < CW; j++) { const k = (ci * CW * CH + i * CW + j) * 2; uv[k] = j / (CW - 1) * 3; uv[k + 1] = 1 - i / (CH - 1); } });
    curtainGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = [];
    curtains.forEach((c, ci) => {
      const b = ci * CW * CH;
      for (let i = 0; i < CH - 1; i++) for (let j = 0; j < CW - 1; j++) { const a = b + i * CW + j; idx.push(a, a + CW, a + 1, a + 1, a + CW, a + CW + 1); }
    });
    curtainGeo.setIndex(idx);
  }
  const curtainMesh = new THREE.Mesh(curtainGeo, M.curtain);
  curtainMesh.frustumCulled = false;
  always.add(curtainMesh);
  const updateCurtains = (t) => {
    const P = curtainGeo.attributes.position.array;
    curtains.forEach((c, ci) => {
      const b = ci * CW * CH, w = c.x1 - c.x0, open = c.open;
      for (let i = 0; i < CH; i++) {
        const v = i / (CH - 1), y = FY + 2.0 - 0.02 - v * 1.78;
        for (let j = 0; j < CW; j++) {
          const u = j / (CW - 1);
          // gathered towards the outboard edge as it opens, with folds
          const gather = c.side < 0 ? c.x0 + (u * w) * (1 - open * 0.85) : c.x1 - ((1 - u) * w) * (1 - open * 0.85);
          // box pleats that deepen as it gathers, and a hem that swings less than the cloth above it
          const fold = (Math.sin(u * Math.PI * 9 + c.phase) * 0.8 + Math.sin(u * Math.PI * 23 + c.phase * 2) * 0.2) * (0.014 + open * 0.04) * (0.85 + 0.15 * v);
          const sway = Math.sin(t * 1.3 + c.phase + v * 1.6) * 0.012 * v * (1 - open * 0.6) + Math.sin(t * 0.7 + u * 3) * 0.004;
          const k = (b + i * CW + j) * 3;
          P[k] = gather; P[k + 1] = y + open * v * 0.25 * (c.side < 0 ? 1 - u : u); P[k + 2] = c.z + fold + sway;
        }
      }
    });
    curtainGeo.attributes.position.needsUpdate = true;
    curtainGeo.computeVertexNormals();
  };

  // ---- the overhead crew rest (z 12.4 to 17.0, floor y 1.75, crouch only): floor, crown shell with the hatch hole,
  // end walls, six bunks, the stairwell railing, a red night light
  {
    const zone = 'crewRest';
    const hw = halfWidth(14, CR_FLOOR);
    const [cz0, cz1] = CR_Z, [sx0, sx1] = STAIR.x, [sz0, sz1] = STAIR.z;
    add(zone, M.crewFloor, flatStrip(CR_FLOOR, cz0, sz0, [-hw, hw], true, [1.83, 1.6]));
    add(zone, M.crewFloor, flatStrip(CR_FLOOR, sz0, sz1, [-hw, sx0], true, [1.83, 1.6]));
    add(zone, M.crewFloor, flatStrip(CR_FLOOR, sz0, sz1, [sx1, hw], true, [1.83, 1.6]));
    add(zone, M.crewFloor, flatStrip(CR_FLOOR, sz1, cz1, [-hw, hw], true, [1.83, 1.6]));
    // crown shell (theta from the top), hole for the service hatch
    const tMax = Math.acos(CR_FLOOR / R) / DEG, tHatch = Math.asin(A.HATCH_SIZE / 2 / R) / DEG;
    const ths = [...new Set([...range(0, 12).map((i) => lerp(-tMax, tMax, i / 12)), -tHatch, tHatch])].sort((a, b) => a - b);
    const zs = [...new Set([cz0, A.HATCH_Z - A.HATCH_SIZE / 2, A.HATCH_Z + A.HATCH_SIZE / 2, cz1, 13.0, 15.0, 16.0])].sort((a, b) => a - b);
    const pos = [], nrm = [], idx = [], uvs = [];
    for (const z of zs) for (const t of ths) { const th = t * DEG; const x = -R * Math.sin(th), y = R * Math.cos(th); pos.push(x, y, z); nrm.push(-x / R, -y / R, 0); uvs.push(th * R, z); }
    const cols = ths.length;
    for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const tc = (ths[j] + ths[j + 1]) / 2, zc = (zs[i] + zs[i + 1]) / 2;
      if (Math.abs(tc) < tHatch && Math.abs(zc - A.HATCH_Z) < A.HATCH_SIZE / 2) continue;
      const a = i * cols + j, b = a + 1, c = a + cols, e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
    const shellG = geo(pos, nrm, uvs, idx);
    fixWinding(shellG);
    add(zone, M.crewShell, shellG);
    add(zone, M.crewStrip, boxAt(-0.02, 0.02, CB.CREW_REST_CEIL - 0.02, CB.CREW_REST_CEIL - 0.008, cz0 + 0.35, cz1 - 0.35));
    // end walls
    for (const [z, f] of [[cz0, 1], [cz1, -1]]) {
      const sh = new THREE.Shape();
      const a0 = Math.atan2(CR_FLOOR, hw);
      sh.moveTo(-hw, CR_FLOOR); sh.lineTo(hw, CR_FLOOR);
      for (let i = 1; i < 24; i++) { const a = lerp(a0, Math.PI - a0, i / 24); sh.lineTo(R * Math.cos(a), R * Math.sin(a)); }
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, z - (f > 0 ? 0.04 : 0));
      add(zone, M.crewShell, g);
    }
    // hatch frame (yellow and black) around the opening, seen from below
    const hz0 = A.HATCH_Z - A.HATCH_SIZE / 2, hz1 = A.HATCH_Z + A.HATCH_SIZE / 2, hx = A.HATCH_SIZE / 2, hy = R * Math.cos(tHatch * DEG) - 0.02;
    for (const [x0, x1, z0, z1, mat] of [[-hx - 0.06, hx + 0.06, hz0 - 0.06, hz0, M.yellow], [-hx - 0.06, hx + 0.06, hz1, hz1 + 0.06, M.yellow], [-hx - 0.06, -hx, hz0, hz1, M.plastic], [hx, hx + 0.06, hz0, hz1, M.plastic]]) add(zone, mat, boxAt(x0, x1, hy - 0.03, hy, z0, z1));
    // six bunks: outer pairs on both sides, inner aft pair
    const bunks = [[-1.85, -1.15, 12.55, 14.5], [-1.85, -1.15, 14.85, 16.85], [1.15, 1.85, 12.55, 14.5], [1.15, 1.85, 14.85, 16.85], [-1.2, -0.48, 14.85, 16.85], [0.48, 1.2, 14.95, 16.9]];
    for (const [x0, x1, z0, z1] of bunks) {
      add(zone, M.wall, boxAt(x0, x1, CR_FLOOR, CR_FLOOR + 0.22, z0, z1));
      add(zone, M.mattress, xform(roundedBox(x1 - x0 - 0.06, 0.1, z1 - z0 - 0.06, 0.04, 1), { pos: [(x0 + x1) / 2, CR_FLOOR + 0.27, (z0 + z1) / 2] }));
      add(zone, M.pillow, xform(roundedBox(x1 - x0 - 0.2, 0.08, 0.32, 0.04, 1), { pos: [(x0 + x1) / 2, CR_FLOOR + 0.36, z0 + 0.25] }));
      const inner = Math.abs(x0) < Math.abs(x1) ? x0 : x1;
      add(zone, M.reading, boxAt(inner - 0.02, inner + 0.02, CR_FLOOR + 0.5, CR_FLOOR + 0.53, z0 + 0.1, z0 + 0.16));
      add(zone, M.curtain, boxAt(inner - 0.01, inner + 0.01, CR_FLOOR + 0.22, Math.min(2.62, Math.sqrt(R * R - inner * inner) - 0.05), z0 + 0.6, z1 - 0.05));
    }
    // stairwell railing and the night light strip
    add(zone, M.trim, boxAt(sx0 - 0.03, sx0, CR_FLOOR + 0.55, CR_FLOOR + 0.58, sz0, sz1));
    add(zone, M.trim, boxAt(sx0 - 0.03, sx1, CR_FLOOR + 0.55, CR_FLOOR + 0.58, sz0 - 0.03, sz0));
    for (const pz of [sz0 + 0.05, (sz0 + sz1) / 2, sz1 - 0.05]) add(zone, M.trim, boxAt(sx0 - 0.025, sx0 - 0.005, CR_FLOOR, CR_FLOOR + 0.57, pz - 0.01, pz + 0.01));
    add(zone, M.nightLight, boxAt(-0.52, -0.5, CR_FLOOR + 0.002, CR_FLOOR + 0.012, cz0 + 0.2, cz1 - 0.2));
    add(zone, M.nightLight, boxAt(0.5, 0.52, CR_FLOOR + 0.002, CR_FLOOR + 0.012, sz1 + 0.2, cz1 - 0.2));
  }

  // ---- the cockpit
  const cockpit = buildCockpit();
  zones.cockpit.group.add(cockpit.group);
  {
    // the flight-deck door's galley face: inset panel, kick plate and push plate; it and its fittings take the light fields
    const w = COCKPIT.DOOR_X[1] - COCKPIT.DOOR_X[0];
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, COCKPIT.DOOR_H - 0.03),
      CabinLight.patch(new THREE.MeshStandardMaterial({ map: flightDoorTex(), transparent: true, depthWrite: false, roughness: 0.4, metalness: 0.3, envMapIntensity: 0.6 })));
    face.position.set(w / 2, COCKPIT.DOOR_H / 2, 0.0362);
    cockpit.doorPivot.add(face);
    cockpit.doorPivot.traverse((o) => { if (o.isMesh && o !== face) CabinLight.patch(o.material); });
  }

  // ---- merge buckets into meshes
  const finish = (buckets, parent) => {
    for (const [mat, list] of buckets) {
      const m = new THREE.Mesh(merge(list), mat);
      m.receiveShadow = true;
      m.castShadow = mat === M.shell || mat === M.steel;
      parent.add(m);
    }
    buckets.clear();
  };
  for (const id in zones) finish(zones[id].buckets, zones[id].group);
  finish(alwaysBuckets, always);

  // ---------------------------------------------------------------- collision and nav grids
  const grid = new Grid(CB.GRID_X0, CB.GRID_Z0, CB.GRID_COLS, CB.GRID_ROWS, CB.CELL);
  grid.data.fill(CELL.WALL);
  const fillC = (g, xa, xb, za, zb, v) => {
    let c0 = Math.round((Math.min(xa, xb) - g.x0) / g.cell), c1 = Math.round((Math.max(xa, xb) - g.x0) / g.cell) - 1;
    let r0 = Math.round((Math.min(za, zb) - g.z0) / g.cell), r1 = Math.round((Math.max(za, zb) - g.z0) / g.cell) - 1;
    if (c1 < c0) c0 = c1 = g.col((xa + xb) / 2);
    if (r1 < r0) r0 = r1 = g.row((za + zb) / 2);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) g.set(c, r, v);
  };
  // walkable floor: the main deck, and the cockpit where a standing body clears the nose
  for (let r = 0; r < grid.rows; r++) {
    const z = grid.centreZ(r);
    if (z < -31.2 || z > 16.5) continue;
    const lim = z < COCKPIT.Z_DOOR ? halfWidth(z, 0.55) - 0.35 : halfWidth(z, 0.6) - 0.12;
    for (let c = 0; c < grid.cols; c++) if (Math.abs(grid.centreX(c)) < lim) grid.set(c, r, CELL.FREE);
  }
  // cockpit furniture: seats, pedestal, side consoles, the panel and everything forward of it
  for (const s of COCKPIT.SEATS) fillC(grid, s.x - 0.28, s.x + 0.28, s.z - 0.3, s.z + 0.35, CELL.SEAT);
  fillC(grid, -0.22, 0.22, -30.35, -29.3, CELL.LOW);
  fillC(grid, -1.4, -1.0, -30.3, -28.6, CELL.WALL); fillC(grid, 1.0, 1.4, -30.3, -28.6, CELL.WALL);
  fillC(grid, -3, 3, -32, -30.3, CELL.WALL);
  // seat blocks (whole rows), business pods, monuments, attendants on jump seats
  for (const zoneId of ['fwdEconomy', 'aftEconomy']) {
    const rows = ROWS[zoneId], za = rowZ(rows[0]), zb = rowZ(rows[rows.length - 1]) + 0.62;
    for (const [xa, xb] of [[-2.73, -1.23], [-0.75, 0.75], [1.23, 2.73]]) fillC(grid, xa, xb, za, zb, CELL.SEAT);
  }
  for (const s of seats) if (s.cls === 'business') fillC(grid, s.x - 0.475, s.x + 0.475, s.z - 0.45, s.z + 1.05, CELL.SEAT);
  for (const mo of MONUMENTS) fillC(grid, mo.x[0], mo.x[1], mo.z[0], mo.z[1], mo.cell);
  for (const at of ATTENDANTS) fillC(grid, at.x - 0.25, at.x + 0.25, at.z - 0.25, at.z + 0.25, CELL.WALL);
  // bulkheads with curtained aisle cells, and the cockpit door
  const curtainCells = {};
  for (const id in BULKHEADS) {
    const b = BULKHEADS[id], r = grid.row(b.z);
    for (let c = 0; c < grid.cols; c++) grid.set(c, r, CELL.WALL);
    for (const [xa, xb] of GRID_AISLES[b.aisle]) {
      const c0 = grid.col(xa + 0.01), c1 = grid.col(xb - 0.01);
      for (let c = c0; c <= c1; c++) {
        grid.set(c, r, CELL.CURTAIN);
        const cur = curtains.find((k) => k.bp === id && (xa < 0 ? k.side < 0 : k.side > 0));
        const door = { kind: 'curtain', curtain: cur, get open() { return cur.open > 0.5; }, walkable: true };
        grid.doors.set(grid.idx(c, r), door);
        (curtainCells[id] = curtainCells[id] || []).push([c, r]);
      }
    }
  }
  const cockpitDoor = { kind: 'door', id: 'B8', open: false, walkable: false, t: 0 };
  {
    const r = grid.row(COCKPIT.Z_DOOR - 0.01);
    for (let c = 0; c < grid.cols; c++) grid.set(c, r, CELL.WALL);
    for (let c = grid.col(COCKPIT.DOOR_X[0] - 0.04); c <= grid.col(COCKPIT.DOOR_X[1] + 0.04); c++) { grid.set(c, r, CELL.CURTAIN); grid.doors.set(grid.idx(c, r), cockpitDoor); }
  }
  // crew-rest grid: the centre corridor plus the open area forward-left; the stairwell is a hole
  const crewGrid = new Grid(-2.0, 12.25, 16, 19, CB.CELL);
  crewGrid.data.fill(CELL.WALL);
  fillC(crewGrid, -0.5, 0.5, 12.5, 17.0, CELL.FREE);
  fillC(crewGrid, -1.15, -0.5, 12.5, 14.75, CELL.FREE);

  // ---------------------------------------------------------------- lights (6 zone PointLights on a lattice around the
  // camera, one shadow-casting SpotLight near the player on High and Ultra)
  const points = [];
  for (let i = 0; i < 6; i++) { const L = new THREE.PointLight(0xffffff, 0, 7.5, CB.LIGHT_DECAY); L.castShadow = false; group.add(L); points.push(L); }
  const spot = new THREE.SpotLight(0xffffff, 0, 14, 0.95, 0.75, 2);
  spot.castShadow = (q.shadows || 0) >= 2048;
  spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0006; spot.shadow.normalBias = 0.02; spot.shadow.camera.near = 0.2; spot.shadow.camera.far = 14;
  group.add(spot, spot.target);

  // ---------------------------------------------------------------- state and API
  const ledNow = new THREE.Color('#6A5ACD'), ledFrom = new THREE.Color(), ledTo = new THREE.Color();
  const lightCol = new THREE.Color(), pathCol = new THREE.Color('#FF8A2A');
  const st = { active: false, mode: 'silent', blend: 1, flicker: 0, t: 0, focusZ: 14, focusY: CR_FLOOR, crewRest: true, screenAcc: 0, cockpitClose: false, only: null };
  const modeVals = { intensity: CB.MODES.silent.intensity, ambient: CB.MODES.silent.ambient, path: CB.MODES.silent.path, spot: CB.MODES.silent.spot };
  const _v = new THREE.Vector3(), _d = new THREE.Vector3();
  const hemiSave = { on: false }, envSave = {};
  const moonField = new THREE.Color();

  const cabin = {
    group, zones, grid, crewGrid, seats, curtains, curtainCells, lavs, masks, cockpit, cockpitDoor, stairDoor, points, spot, materials: M, windows,
    /** Is (z, y) on the hull inside a window opening? */
    windowAt(z, y) { return Math.abs(y - CB.WINDOW_Y) < CB.WINDOW_H / 2 && !!holeAt(z); },
    stair: { x: STAIR.x, z: STAIR.z, top: new THREE.Vector3(0.3, CR_FLOOR, STAIR.z[1] + 0.2), bottom: new THREE.Vector3((STAIR.x[0] + STAIR.x[1]) / 2, FY, STAIR.z[0] - 0.35), open: 0 },
    get mode() { return st.mode; },
    get active() { return st.active; },
    halfWidth,
    /** Inner trim section at z: { r, cy }. */
    section: sec,
    /** Show the cabin (lights on, moon and exterior lights off) or hide it entirely. */
    setActive(on) {
      if (st.active === on) return;
      st.active = on;
      group.visible = on;
      CabinLight.uniforms.uCabOn.value = on ? 1 : 0;
      // reflections: the cabin's own environment while inside, the sky's outside
      const scene = G.world.scene;
      if (scene) {
        if (on) { if (envSave.v === undefined) envSave.v = scene.environment; scene.environment = CabinLight.envFor(G.render && G.render.r, st.mode); }
        else if (envSave.v !== undefined) { scene.environment = envSave.v; envSave.v = undefined; }
      }
      if (on) { const ft = fieldTargets(st.mode); for (const k in FIELD_U) CabinLight.uniforms[FIELD_U[k]].value.copy(ft[k]); moonField.copy(ft.moon); }
      const env = G.world.env;
      if (env) {
        if (on) {
          hemiSave.c = env.hemi.color.getHex(); hemiSave.g = env.hemi.groundColor.getHex(); hemiSave.i = env.hemi.intensity; hemiSave.moon = env.moonLight.intensity;
          env.moonLight.intensity = 0; env.moonLight.shadow.autoUpdate = false;
        } else if (hemiSave.c !== undefined) {
          env.hemi.color.setHex(hemiSave.c); env.hemi.groundColor.setHex(hemiSave.g); env.hemi.intensity = hemiSave.i; env.moonLight.intensity = hemiSave.moon;
          env.moonLight.shadow.autoUpdate = true;
        }
        env.setInterior(on);
      }
      if (airliner.setInteriorView) airliner.setInteriorView(on);
      // the transport (and its bay lights) is kilometres away while the cabin is drawn
      if (G.world.transport) G.world.transport.group.visible = !on;
      if (on) this.applyAmbient(1);
    },
    /** Lattice lights by quality: every visible scene light is shaded on every lit pixel. */
    setQuality(qq) {
      const n = qq.cabinLights || 6, lo = (6 - n) >> 1;
      points.forEach((L, i) => { L.visible = i >= lo && i < lo + n; });
    },
    /** Only draw one zone (a cutscene in the cockpit), or null for the normal distance rule. */
    focusOnly(zoneId) { st.only = zoneId; },
    /** Lighting mode: 'silent' (dim blue-purple), 'alarm' (bright white with a fluorescent flicker), 'dive' (red emergency), 'dark'. */
    setLighting(mode) {
      if (!CB.MODES[mode] || mode === st.mode) return;
      st.mode = mode;
      ledFrom.copy(ledNow); ledTo.set(CB.MODES[mode].led); st.blend = 0;
      if (st.active && G.world.scene) G.world.scene.environment = CabinLight.envFor(G.render && G.render.r, mode);
      if (mode === 'alarm') st.flicker = 0.7;
    },
    applyAmbient(k) {
      const env = G.world.env; if (!env || !st.active) return;
      const md = CB.MODES[st.mode];
      env.hemi.color.lerp(_c1.set(md.sky), k); env.hemi.groundColor.lerp(_c2.set(md.ground), k);
      env.hemi.intensity = lerp(env.hemi.intensity, md.ambient, k);
    },
    zoneAt(p) {
      if (p.y > 1.2 && p.z > CR_Z[0] - 0.2 && p.z < CR_Z[1] + 0.2) return 'crewRest';
      return zoneOfZ(p.z);
    },
    zoneDef(id) { return zones[id] ? zones[id].def : null; },
    /** Curtains of a breach point (B2..B7). */
    curtainsOf(bp) { return curtains.filter((c) => c.bp === bp); },
    openCurtains(bp, breach = false) { for (const c of curtains) if (c.bp === bp) { c.target = 1; if (breach) { c.breached = true; c.open = Math.max(c.open, 0.6); } } },
    setStairDoor(t) { this.stair.open = t; stairDoor.rotation.y = -t * 105 * DEG; },
    setLavDoor(id, t) { const l = lavs[id]; if (!l) return; l.open = t; l.pivot.rotation.y = l.side * t * 95 * DEG; },
    setLavSign(id, occupied) { const l = lavs[id]; if (!l) return; l.occupied = occupied; l.sign.material = occupied ? M.occupied : M.vacant; },
    setCockpitDoor(t) { cockpitDoor.t = t; cockpitDoor.open = t > 0.5; cockpitDoor.walkable = t > 0.5; cockpit.setDoor(t); },
    dropMasks() {
      if (masks.on) return;
      masks.on = true; masks.t = 0;
      masks.cups.count = masks.tubes.count = masks.list.length;
    },
    resetMasks() { masks.on = false; masks.cups.count = masks.tubes.count = 0; },
    /** Back to the start-of-mission state (closed curtains and doors, silent lighting, masks stowed). */
    reset() {
      for (const c of curtains) { c.open = 0; c.target = 0; c.breached = false; }
      this.setStairDoor(0); this.setCockpitDoor(0);
      for (const id in lavs) { this.setLavDoor(id, 0); this.setLavSign(id, false); }
      this.resetMasks();
      st.mode = 'silent'; ledNow.set(CB.MODES.silent.led); M.led.color.copy(ledNow); st.blend = 1; st.flicker = 0;
      if (st.active && G.world.scene) G.world.scene.environment = CabinLight.envFor(G.render && G.render.r, 'silent');
      cockpit.setAltOverride(null); cockpit.setAlerts([], '');
    },
    /** dt: sim seconds; cam: camera position in the airliner frame; fwd: its forward direction (airliner frame). */
    update(dt, cam, fwd) {
      if (!st.active) return;
      st.t += dt;
      const t = st.t;
      // which zones are drawn: those within VIS_DIST of the camera (bulkheads and curtains are always drawn)
      const inCrew = cam.y > 1.45 && cam.z > CR_Z[0] - 0.1 && cam.z < CR_Z[1] + 0.1;
      for (const id in zones) {
        const z = zones[id], [a, b] = z.def.z;
        let vis = st.only ? id === st.only || (st.only === 'cockpit' && id === 'fwdGalley') : (cam.z > a - CB.VIS_DIST && cam.z < b + CB.VIS_DIST);
        if (id === 'crewRest' && !st.only) vis = cam.z > 9 && cam.z < 20;
        if (z.visible !== vis) { z.visible = vis; z.group.visible = vis; }
      }
      always.visible = !st.only;
      // LED colour lerp and the alarm's fluorescent flicker
      if (st.blend < 1) { st.blend = Math.min(1, st.blend + dt / CB.LED_LERP); ledNow.copy(ledFrom).lerp(ledTo, st.blend); }
      let flick = 1;
      if (st.flicker > 0) { st.flicker -= dt; flick = Math.random() < 0.35 ? 0.15 : 1; if (st.flicker <= 0) flick = 1; }
      M.led.color.copy(ledNow).multiplyScalar(0.55 + 0.45 * flick);
      const md = CB.MODES[st.mode];
      const kk = 1 - Math.exp(-dt / Math.max(0.05, CB.LED_LERP * 0.5));
      modeVals.intensity = lerp(modeVals.intensity, md.intensity, kk);
      modeVals.path = lerp(modeVals.path, md.path, kk);
      modeVals.spot = lerp(modeVals.spot, md.spot, kk);
      this.applyAmbient(kk);
      M.path.color.copy(pathCol).multiplyScalar(modeVals.path * (st.mode === 'dive' ? 0.8 + 0.2 * Math.sin(t * 6) : 1));
      lightCol.copy(ledNow).lerp(_c1.set(md.light), 0.85);
      // the light fields follow the mode (and the alarm's flicker); the moon's side comes from the moonlight's direction
      const LU = CabinLight.uniforms, ft = fieldTargets(st.mode);
      for (const k in FIELD_U) {
        if (k === 'moon') continue;
        LU[FIELD_U[k]].value.lerp(_c2.copy(ft[k]).multiplyScalar(k === 'cove' || k === 'centre' || k === 'main' ? flick : 1), kk);
      }
      // the moon field also carries lightning and the wing-tip strobes through the windows (no scene lights for them)
      moonField.lerp(ft.moon, kk);
      const env0 = G.world.env, flash = (env0 ? env0.flashLevel : 0) * 3 + (airliner.strobeOn ? 0.5 : 0);
      LU.uMoon.value.copy(moonField);
      if (flash > 0) LU.uMoon.value.add(_c2.setRGB(0.78, 0.84, 1).multiplyScalar(flash));
      LU.uTime.value = t;
      // the cabin's own frame only (and its parents): the renderer updates everything inside it once a frame
      group.updateWorldMatrix(true, false);
      LU.uCabInv.value.copy(group.matrixWorld).invert();
      const env = G.world.env;
      if (env && env.moonLight) {
        _d.copy(env.moonLight.position).sub(env.moonLight.target.position).transformDirection(LU.uCabInv.value);
        LU.uMoonSide.value = _d.x >= 0 ? 1 : -1;
      }
      // the six point lights on a lattice around the camera, faded out at the ends so lattice jumps never pop
      const S = CB.LIGHT_SPACING;
      if (inCrew) {
        const cr = CB.CREW_REST_LIGHT;
        points.forEach((L, i) => {
          const z = clamp(cam.z + (i - 2.5) * 0.9, CR_Z[0] + 0.3, CR_Z[1] - 0.3);
          L.position.set(i % 2 ? 0.3 : -0.3, CR_FLOOR + 0.5, z);
          L.color.set(cr.colour); L.intensity = (i === 2 || i === 3 ? cr.intensity : cr.intensity * 0.3) * flick * (st.mode === 'alarm' ? 2 : 1); L.distance = 4;
        });
        spot.intensity = 0;
      } else {
        const base = Math.round(cam.z / S) * S;
        points.forEach((L, i) => {
          let z = base + (i - 2.5) * S;
          const w = smoothstep(S * 3.2, S * 1.5, Math.abs(z - cam.z));
          z = clamp(z, -30.4, 15.4);
          // keep clear of cross walls (bulkheads, galley fronts, the flight deck wall): no hot spots on near surfaces
          for (const wz of WALL_Z) if (Math.abs(z - wz) < 0.75) z = wz + (z < wz ? -0.75 : 0.75);
          const inCock = z < COCKPIT.Z_DOOR;
          const zoneId = zoneOfZ(z);
          const cabinZone = CABIN_ZONES.has(zoneId);
          const x = inCock ? (i % 2 ? 0.4 : -0.4) : cabinZone ? (zoneId === 'business' ? (i % 2 ? 1.3 : -1.3) : (i % 2 ? 0.99 : -0.99)) : (i % 2 ? 0.6 : -0.6);
          L.position.set(x, inCock ? 0.95 : cabinZone ? 1.22 : 1.05, z);
          L.color.copy(lightCol); L.distance = 7.5;
          L.intensity = modeVals.intensity * w * flick * (inCock && st.mode === 'silent' ? 0.45 : 1);
        });
        // shadow spot: a ceiling light a little ahead of the player, aimed along the view
        const fx = fwd ? fwd.x : 0, fz = fwd ? fwd.z : -1, fl = Math.hypot(fx, fz) || 1;
        spot.position.set(clamp(cam.x * 0.5, -1.2, 1.2), cam.z < COCKPIT.Z_DOOR ? 1.1 : 1.55, cam.z + fz / fl * 0.4);
        spot.target.position.set(cam.x + fx / fl * 3, FY, cam.z + fz / fl * 3);
        spot.color.copy(lightCol); spot.intensity = modeVals.spot * flick;
      }
      // curtains: sway, part when someone walks through, stay open once breached
      for (const c of curtains) {
        const tgt = c.breached ? 1 : c.target;
        c.open += (tgt - c.open) * Math.min(1, dt * (tgt > c.open ? 9 : 1.5));
        if (!c.breached && c.target > 0 && c.hold !== undefined) { c.hold -= dt; if (c.hold <= 0) { c.target = 0; c.hold = undefined; } }
      }
      st.screenAcc += dt;
      if (st.screenAcc > 1 / 15) { updateCurtains(t); st.screenAcc = 0; screen.update(t); }
      // oxygen masks: drop from the service units, then swing on their tubes with the aircraft's motion
      if (masks.on) {
        masks.t += dt;
        const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
        const shake = airliner.state ? airliner.state.diveExtra * 3 + airliner.state.turbPitch * 20 : 0;
        masks.list.forEach((mk, i) => {
          const k = clamp((masks.t - mk.delay) / 0.35, 0, 1);
          const drop = k * k * mk.len;
          mk.vel += (-mk.swing * 18 - mk.vel * 0.9 + Math.sin(t * 3 + mk.phase) * shake * 4) * dt;
          mk.swing += mk.vel * dt;
          e.set(mk.swing * 0.35, 0, Math.sin(t * 2.1 + mk.phase) * 0.12 * k);
          qq.setFromEuler(e);
          sc.set(1, Math.max(0.001, drop), 1);
          masks.tubes.setMatrixAt(i, m4.compose(_v.set(mk.x, mk.y0, mk.z), qq, sc));
          _d.set(0, -drop, 0).applyQuaternion(qq).add(_v);
          masks.cups.setMatrixAt(i, m4.compose(_d, qq, _v.set(1, 1, 1)));
        });
        masks.cups.instanceMatrix.needsUpdate = true; masks.tubes.instanceMatrix.needsUpdate = true;
      }
      // cockpit displays: 10 Hz while the cockpit is drawn and the camera is close enough to read them
      const close = zones.cockpit.visible && cam.z < -20;
      if (close) {
        const s = airliner.state;
        cockpit.updateDisplays(s.pitch / DEG, -s.roll / DEG, A.ALTITUDE_FT - (s.altLoss || 0), s.speedKt || A.SPEED_KT);
      }
      cockpit.update(dt, close);
    }
  };
  cabin.reset();
  cabin.setQuality(q);
  group.visible = false;
  return cabin;
}

const _c1 = new THREE.Color(), _c2 = new THREE.Color();
// light-field uniforms per mode key, and their target colours (colour x strength) per mode, built once
const FIELD_U = { cove: 'uCove', centre: 'uCentre', main: 'uMain', galley: 'uGalley', read: 'uRead', path: 'uPath', moon: 'uMoon', crew: 'uCrew', emerg: 'uEmerg' };
const _fieldT = {};
function fieldTargets(mode) {
  if (!_fieldT[mode]) {
    const f = CB.MODES[mode].fields, o = {};
    for (const k in FIELD_U) o[k] = new THREE.Color(f[k][0]).multiplyScalar(f[k][1]);
    _fieldT[mode] = o;
  }
  return _fieldT[mode];
}

// Flip an indexed geometry's winding when its first triangle faces away from its vertex normals.
function fixWinding(g) {
  const p = g.attributes.position, n = g.attributes.normal, idx = g.index.array;
  if (idx.length < 3) return;
  const a = new THREE.Vector3().fromBufferAttribute(p, idx[0]), b = new THREE.Vector3().fromBufferAttribute(p, idx[1]), c = new THREE.Vector3().fromBufferAttribute(p, idx[2]);
  const fn = b.sub(a).cross(c.sub(a));
  const vn = new THREE.Vector3().fromBufferAttribute(n, idx[0]);
  if (fn.dot(vn) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.index.needsUpdate = true; }
}
