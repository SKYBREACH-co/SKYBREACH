// The tower's furnishings: everything a room holds beyond the structure tower.js builds and the set pieces
// interiors.js dresses. Each floor gets its own rooms, none alike: on floor 62 the boardroom, the video-conference
// room, the huddle room and the model room behind the meeting-room glass, the coffee point, the breakout lounge, the
// partners' lounge with its library wall and billiard table, the visitors' lounge behind reception, the clutter on
// every desk and the extras in Rook's office; on floor 63 the plant room's workshop, stores, water tanks, air handler,
// fire pumps, transformer and the engineers' desk; on floor 61 the VIP gallery over the kitchen and the window seats on
// the wings; in the kitchen its cook line, prep line, pass and stores; on floor 59 the CRAC units, the gas suppression
// bank, the UPS strings, the engineers' kit and the security office's furniture; in both stair wells handrails and
// floor signs; and on the office ceilings sprinklers, smoke heads and air grilles.
//
// Everything is procedural geometry merged per material (vertex-coloured, so a floor's furniture draws in a handful of
// calls), placed with a Dresser that turns a piece's local frame (front towards +z) into the Tower Frame and registers
// its footprint on the level's grid (LOW for what you can shoot over, WALL for what you can't) and as a box for rounds.
// In dev a footprint that lands on anything but open floor is reported, so nothing is placed through a wall, a desk or
// a walkway. The lamps and screens dim in the power cut with the floors' own (setPower).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { CELL, GLASS } from '../space.js';
import { BAG, mat, basic, canvas, canvasTex } from './kit.js';
import { merge, xform, roundedBox, tint } from '../../../models/geom.js';
import { mulberry32 } from '../../../utils.js';

const LEV = HW.levels, EX = HW.exec, LV = HW.lounge, VA = HW.vault, TW = HW.tower;
const _m = new THREE.Matrix4(), _c = new THREE.Color();
const PI = Math.PI, HP = Math.PI / 2;

// ---------------------------------------------------------------- shared materials
let M = null;
/** The furniture's materials, built once: vertex-coloured so one material draws many colours. */
function materials() {
  if (M) return M;
  const vc = { vertexColors: true };
  M = {
    matte: mat({ colour: '#ffffff', roughness: 0.92 }, vc),
    satin: mat({ colour: '#ffffff', roughness: 0.5, metalness: 0.05 }, vc),
    metal: mat({ colour: '#ffffff', roughness: 0.32, metalness: 0.85 }, vc),
    gloss: mat({ colour: '#ffffff', roughness: 0.14, metalness: 0.05 }, vc),
    wood: mat({ colour: '#ffffff', roughness: 0.55 }, { ...vc, map: grainTexture() }),
    leaf: mat({ colour: '#ffffff', roughness: 0.75 }, { ...vc, flatShading: true }),
    art: mat({ colour: '#ffffff', roughness: 0.75 }, { map: atlas() }),
    tile: mat({ colour: '#ffffff', roughness: 0.7 }, { map: quarryTexture() }),
    glass: mat({ colour: '#dfe9f0', roughness: 0.04, metalness: 0 }, { physical: true, transparent: true, opacity: 0.22, depthWrite: false }),
    glow: basic('#ffffff', { vertexColors: true, toneMapped: false })
  };
  return M;
}

/** A pale wood grain that the vertex colour tints (oak, walnut, ash). */
function grainTexture() {
  const c = canvas(256, 64), g = c.getContext('2d'), rnd = mulberry32(31);
  g.fillStyle = '#d8c2a4'; g.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 80; i++) {
    g.strokeStyle = `rgba(${rnd() < 0.6 ? '70,44,22' : '255,240,220'},${(0.06 + rnd() * 0.14).toFixed(3)})`;
    g.lineWidth = 0.5 + rnd() * 1.8;
    const y = rnd() * 64;
    g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + (rnd() - 0.5) * 10, 170, y + (rnd() - 0.5) * 10, 256, y + (rnd() - 0.5) * 4); g.stroke();
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** Red quarry tiles with pale grout, for the kitchen floor (1 m per repeat). */
function quarryTexture() {
  const c = canvas(128, 128), g = c.getContext('2d'), rnd = mulberry32(37);
  g.fillStyle = '#b9b1a4'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 0.85 + rnd() * 0.25;
    g.fillStyle = `rgb(${Math.round(132 * v)},${Math.round(58 * v)},${Math.round(42 * v)})`;
    g.fillRect(x * 32 + 1.5, y * 32 + 1.5, 29, 29);
    for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(0,0,0,${(rnd() * 0.12).toFixed(3)})`; g.fillRect(x * 32 + 2 + rnd() * 27, y * 32 + 2 + rnd() * 27, 2, 2); }
  }
  const t = canvasTex(c, { repeat: [1, 1] });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- the art atlas
// One 1024 x 1024 canvas, 4 x 4 cells: paintings, prints, the whiteboards, drawings of the tower, the plant room's
// signs, the floor numbers in the stair wells, the BMS screen and the security office's rota.
const CELLS = { warm: 0, blue: 1, skyline: 2, board: 3, plan: 4, chart: 5, volts: 6, ppe: 7, f59: 8, f60: 9, f61: 10, f62: 11, f63: 12, bms: 13, rota: 14, ink: 15 };
let atlasTex = null;
function atlas() {
  if (atlasTex) return atlasTex;
  const S = 256, c = canvas(S * 4, S * 4), g = c.getContext('2d'), rnd = mulberry32(4242);
  const cell = (i, draw) => { const x = (i % 4) * S, y = Math.floor(i / 4) * S; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, S, S); g.clip(); draw(); g.restore(); };
  const text = (s, x, y, font, colour, align = 'center') => { g.font = font; g.fillStyle = colour; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); };
  // a warm abstract: overlapping blocks of ochre, rust and cream
  cell(CELLS.warm, () => {
    g.fillStyle = '#efe6d6'; g.fillRect(0, 0, S, S);
    for (const [x, y, w, h, col] of [[20, 30, 140, 120, '#c2622d'], [100, 90, 130, 140, '#d9a441'], [40, 150, 90, 80, '#5b2f22'], [150, 20, 80, 60, '#2f4a5a']]) { g.globalAlpha = 0.85; g.fillStyle = col; g.fillRect(x, y, w, h); }
    g.globalAlpha = 1; g.strokeStyle = '#1b1b1b'; g.lineWidth = 3; g.beginPath(); g.moveTo(10, 200); g.bezierCurveTo(90, 120, 160, 240, 246, 70); g.stroke();
  });
  // a blue abstract: layered waves
  cell(CELLS.blue, () => {
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, '#0d1d33'); gr.addColorStop(1, '#2c5d8a'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 7; k++) { g.strokeStyle = `rgba(${150 + k * 12},${200 + k * 6},255,${0.25 + k * 0.08})`; g.lineWidth = 6 - k * 0.6; g.beginPath(); for (let x = 0; x <= S; x += 8) g.lineTo(x, 60 + k * 26 + Math.sin(x * 0.03 + k) * 18); g.stroke(); }
  });
  // a black-and-white print of Port Calder's skyline at dusk
  cell(CELLS.skyline, () => {
    const gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, '#d4d4d4'); gr.addColorStop(1, '#6d6d6d'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    let x = 0;
    while (x < S) { const w = 12 + rnd() * 26, h = 40 + rnd() * 140; g.fillStyle = `rgb(${30 + rnd() * 30 | 0},${30 + rnd() * 30 | 0},${34 + rnd() * 30 | 0})`; g.fillRect(x, S - h, w, h); for (let wy = S - h + 6; wy < S - 4; wy += 8) for (let wx = x + 3; wx < x + w - 3; wx += 5) if (rnd() < 0.3) { g.fillStyle = 'rgba(240,240,220,0.7)'; g.fillRect(wx, wy, 2, 3); } x += w + 1; }
    g.fillStyle = '#1a1a1a'; g.fillRect(118, 18, 20, S - 18); g.fillRect(124, 4, 8, 16);
  });
  // a whiteboard: boxes, arrows, a timeline and scrawl in three markers
  cell(CELLS.board, () => {
    g.fillStyle = '#f4f6f6'; g.fillRect(0, 0, S, S);
    const pens = ['#1f3d8a', '#b0242a', '#1d7a3a'];
    g.lineWidth = 3;
    for (let k = 0; k < 5; k++) { g.strokeStyle = pens[k % 3]; const x = 20 + rnd() * 160, y = 20 + rnd() * 160; g.strokeRect(x, y, 40 + rnd() * 30, 24 + rnd() * 16); g.beginPath(); g.moveTo(x + 50, y + 12); g.lineTo(x + 90, y + 40 + rnd() * 30); g.stroke(); }
    g.strokeStyle = '#1f3d8a'; g.beginPath(); g.moveTo(16, 222); g.lineTo(240, 222); g.stroke();
    for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(26 + k * 40, 214); g.lineTo(26 + k * 40, 230); g.stroke(); }
    for (let k = 0; k < 14; k++) { g.strokeStyle = pens[k % 3]; g.lineWidth = 2; g.beginPath(); const x = 14 + rnd() * 200, y = 16 + rnd() * 190; g.moveTo(x, y); for (let j = 0; j < 6; j++) g.lineTo(x + j * 5, y + (rnd() - 0.5) * 6); g.stroke(); }
    for (const [x, y, col] of [[200, 30, '#ffe066'], [222, 58, '#ff9fb2'], [196, 86, '#9be3ff']]) { g.fillStyle = col; g.fillRect(x, y, 26, 26); }
  });
  // the tower's architectural drawing: elevation lines and the crown
  cell(CELLS.plan, () => {
    g.fillStyle = '#16314f'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(220,235,255,0.85)'; g.lineWidth = 1.5;
    g.strokeRect(96, 30, 64, 206);
    for (let y = 40; y < 236; y += 7) { g.beginPath(); g.moveTo(96, y); g.lineTo(160, y); g.stroke(); }
    for (let x = 104; x < 160; x += 8) { g.beginPath(); g.moveTo(x, 30); g.lineTo(x, 236); g.stroke(); }
    g.beginPath(); g.moveTo(96, 30); g.lineTo(128, 10); g.lineTo(160, 30); g.stroke();
    g.beginPath(); g.moveTo(20, 236); g.lineTo(236, 236); g.stroke();
    text('HALCYON TOWER', 128, 248, '600 12px Arial, sans-serif', 'rgba(220,235,255,0.9)');
    text('ELEVATION N', 40, 20, '600 9px Arial, sans-serif', 'rgba(220,235,255,0.7)', 'left');
  });
  // a quarterly chart on a poster
  cell(CELLS.chart, () => {
    g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, S, S);
    text('Q3 PORTFOLIO', 128, 24, '700 18px Arial, sans-serif', '#1c2a3a');
    g.strokeStyle = '#c9ccd0'; g.lineWidth = 1; for (let y = 60; y <= 220; y += 32) { g.beginPath(); g.moveTo(30, y); g.lineTo(236, y); g.stroke(); }
    const bars = [70, 110, 90, 140, 125, 160];
    bars.forEach((h, i) => { g.fillStyle = i === 5 ? '#c9a44a' : '#2d5b86'; g.fillRect(40 + i * 32, 220 - h, 20, h); });
    g.strokeStyle = '#b0242a'; g.lineWidth = 3; g.beginPath(); bars.forEach((h, i) => g.lineTo(50 + i * 32, 200 - h * 0.9)); g.stroke();
  });
  // warning signs
  cell(CELLS.volts, () => {
    g.fillStyle = '#f2c230'; g.fillRect(0, 0, S, S); g.fillStyle = '#111'; g.fillRect(0, 170, S, 86);
    g.beginPath(); g.moveTo(128, 20); g.lineTo(218, 160); g.lineTo(38, 160); g.closePath(); g.fillStyle = '#111'; g.fill();
    g.beginPath(); g.moveTo(128, 40); g.lineTo(200, 150); g.lineTo(56, 150); g.closePath(); g.fillStyle = '#f2c230'; g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(138, 62); g.lineTo(112, 108); g.lineTo(130, 108); g.lineTo(116, 142); g.lineTo(148, 96); g.lineTo(130, 96); g.closePath(); g.fill();
    text('DANGER', 128, 196, '900 34px Arial, sans-serif', '#f2c230'); text('HIGH VOLTAGE', 128, 232, '800 24px Arial, sans-serif', '#f2c230');
  });
  cell(CELLS.ppe, () => {
    g.fillStyle = '#f7f7f7'; g.fillRect(0, 0, S, S); g.fillStyle = '#1658a8'; g.beginPath(); g.arc(128, 100, 78, 0, PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 104, 34, PI, 0); g.fill(); g.fillRect(84, 102, 88, 10); g.fillRect(90, 112, 18, 28); g.fillRect(148, 112, 18, 28);
    text('EAR PROTECTION', 128, 204, '800 22px Arial, sans-serif', '#1658a8'); text('MUST BE WORN', 128, 232, '700 20px Arial, sans-serif', '#1658a8');
  });
  // the stair wells' floor numbers
  for (const n of [59, 60, 61, 62, 63]) cell(CELLS['f' + n], () => {
    g.fillStyle = '#1d2127'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#f2c230'; g.fillRect(0, 0, S, 14);
    text(String(n), 128, 112, '900 140px Arial, sans-serif', '#f4f1ea');
    text(n === 59 ? 'VAULT · DATA' : n === 60 ? 'SKY LOUNGE' : n === 61 ? 'MEZZANINE' : n === 62 ? 'EXECUTIVE' : 'PLANT', 128, 200, '700 24px Arial, sans-serif', '#c9d1da');
    text('STAIRS ▲ 64 · ▼ 59', 128, 234, '600 16px Arial, sans-serif', '#8a94a0');
  });
  // the building management system on the engineers' monitor: a chiller loop schematic in green
  cell(CELLS.bms, () => {
    g.fillStyle = '#04120a'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#38e07a'; g.lineWidth = 2;
    for (const [x, y] of [[30, 60], [30, 150], [150, 60], [150, 150]]) g.strokeRect(x, y, 70, 50);
    g.beginPath(); g.moveTo(100, 85); g.lineTo(150, 85); g.moveTo(100, 175); g.lineTo(150, 175); g.moveTo(65, 110); g.lineTo(65, 150); g.moveTo(185, 110); g.lineTo(185, 150); g.stroke();
    text('CHW SUPPLY 6.4°C', 20, 24, '700 14px monospace', '#38e07a', 'left'); text('LOAD 61%  ALARMS 0', 20, 236, '700 14px monospace', '#38e07a', 'left');
  });
  // the guards' rota: a printed grid with names and ticks
  cell(CELLS.rota, () => {
    g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, S, S);
    text('SECURITY ROTA — LEVEL 59', 128, 18, '700 13px Arial, sans-serif', '#222');
    g.strokeStyle = '#999'; g.lineWidth = 1;
    for (let r = 0; r < 9; r++) { g.beginPath(); g.moveTo(10, 34 + r * 24); g.lineTo(246, 34 + r * 24); g.stroke(); }
    for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(10 + k * 34, 34); g.lineTo(10 + k * 34, 226); g.stroke(); }
    const names = ['OKAFOR', 'BRENNAN', 'SILVA', 'MARR', 'DUBOIS', 'KHAN', 'HALE', 'IVES'];
    names.forEach((n, i) => { text(n, 14, 46 + i * 24, '600 9px Arial, sans-serif', '#333', 'left'); for (let d = 1; d < 7; d++) if (rnd() < 0.6) text('✓', 27 + d * 34, 46 + i * 24, '700 12px Arial, sans-serif', '#1d4f9a'); });
  });
  // a framed ink drawing (a heron in reeds)
  cell(CELLS.ink, () => {
    g.fillStyle = '#efe9dc'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#2a2622'; g.lineWidth = 2;
    for (let k = 0; k < 26; k++) { const x = 20 + rnd() * 216; g.beginPath(); g.moveTo(x, 250); g.quadraticCurveTo(x + (rnd() - 0.5) * 30, 190, x + (rnd() - 0.5) * 40, 120 + rnd() * 60); g.stroke(); }
    g.lineWidth = 4; g.beginPath(); g.moveTo(150, 200); g.lineTo(146, 120); g.quadraticCurveTo(140, 80, 160, 70); g.lineTo(196, 78); g.moveTo(146, 130); g.quadraticCurveTo(120, 140, 112, 118); g.stroke();
    g.fillStyle = '#9c2a22'; g.fillRect(210, 210, 18, 18);
  });
  atlasTex = canvasTex(c);
  return atlasTex;
}
/** A plane w x h facing +z with the UVs of atlas cell i (inset a texel so neighbours never bleed). */
function artPlane(i, w, h) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, e = 1 / 1024;
  const u0 = (i % 4) / 4 + e, v1 = 1 - Math.floor(i / 4) / 4 - e, du = 0.25 - 2 * e, dv = 0.25 - 2 * e;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * du, v1 - dv + uv.getY(k) * dv);
  return g;
}

// ---------------------------------------------------------------- the dresser
/** Reports clashes (a footprint on anything but open floor) in dev only. */
const devMode = () => typeof location !== 'undefined' && /[?&]dev\b/.test(location.search);
/**
 * Places furniture on one level. at(x, z, yaw) sets the frame for what follows: a piece's local +z (its front) turns
 * to (sin yaw, cos yaw) in TF, so yaw 0 faces south, PI north, PI/2 east and -PI/2 west. Geometry goes into material
 * buckets and is merged by flush(); solid() registers a footprint given in the local frame.
 */
class Dresser {
  constructor(space, levId, group) {
    this.space = space; this.lev = space.level(levId); this.id = levId;
    this.y0 = this.lev.y; this.group = group; this.b = {}; this.clashes = [];
    this.at(0, 0, 0);
  }
  at(x, z, yaw = 0, y = 0) { this.ox = x; this.oz = z; this.oy = y; this.yaw = yaw; this.cs = Math.cos(yaw); this.sn = Math.sin(yaw); return this; }
  /** Local (x, z) to TF. */
  tx(lx, lz) { return this.ox + lx * this.cs + lz * this.sn; }
  tz(lx, lz) { return this.oz - lx * this.sn + lz * this.cs; }
  /** Add a geometry built in the local frame (y up from the floor) to a bucket, painted with colour. */
  geo(bucket, g, colour) {
    if (colour !== undefined && colour !== null) tint(g, colour);
    _m.makeRotationY(this.yaw).setPosition(this.ox, this.y0 + this.oy, this.oz);
    g.applyMatrix4(_m);
    (this.b[bucket] || (this.b[bucket] = [])).push(g);
    return g;
  }
  box(bucket, colour, w, h, d, x, y, z, rot) { return this.geo(bucket, xform(new THREE.BoxGeometry(w, h, d), { pos: [x, y, z], rot }), colour); }
  rbox(bucket, colour, w, h, d, r, x, y, z, rot) { return this.geo(bucket, xform(roundedBox(w, h, d, r, 1), { pos: [x, y, z], rot }), colour); }
  cyl(bucket, colour, rt, rb, h, x, y, z, seg = 12, rot) { return this.geo(bucket, xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos: [x, y, z], rot }), colour); }
  sph(bucket, colour, r, x, y, z, sx = 1, sy = 1, sz = 1, ws = 10, hs = 6) { return this.geo(bucket, xform(new THREE.SphereGeometry(r, ws, hs), { pos: [x, y, z], scale: [sx, sy, sz] }), colour); }
  /** A footprint [lx0, lx1] x [lz0, lz1] in the local frame, h tall: grid cells and a box for rounds. */
  solid(lx0, lx1, lz0, lz1, h, surface = 'plastic', cell = CELL.LOW, name = '') {
    const xs = [this.tx(lx0, lz0), this.tx(lx1, lz0), this.tx(lx0, lz1), this.tx(lx1, lz1)];
    const zs = [this.tz(lx0, lz0), this.tz(lx1, lz0), this.tz(lx0, lz1), this.tz(lx1, lz1)];
    const xa = Math.min(...xs), xb = Math.max(...xs), za = Math.min(...zs), zb = Math.max(...zs);
    if (devMode()) this.check(xa, xb, za, zb, name);
    this.lev.solid(xa, xb, za, zb, h, surface, cell, { bottom: this.y0 + this.oy, top: this.y0 + this.oy + h });
    return [xa, xb, za, zb];
  }
  /** Anything but open floor under a new footprint (at the cell centres it covers) is a clash: logged with its name. */
  check(xa, xb, za, zb, name) {
    const gr = this.lev.grid, e = 0.12, mx = (xa + xb) / 2, mz = (za + zb) / 2;
    const c0 = gr.col(Math.min(mx, xa + e)), c1 = gr.col(Math.max(mx, xb - e)), r0 = gr.row(Math.min(mz, za + e)), r1 = gr.row(Math.max(mz, zb - e));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (gr.get(c, r) !== CELL.FREE) { this.clashes.push(`${this.id} ${name} [${xa.toFixed(2)}, ${xb.toFixed(2)}] x [${za.toFixed(2)}, ${zb.toFixed(2)}] on cell ${gr.get(c, r)} at (${gr.centreX(c).toFixed(2)}, ${gr.centreZ(r).toFixed(2)})`); return; }
  }
  /** Merge each bucket into one mesh on the floor's group. */
  flush() {
    const Mt = materials();
    for (const [k, geos] of Object.entries(this.b)) {
      if (!geos.length) continue;
      const mesh = new THREE.Mesh(BAG.add(merge(geos)), Mt[k]);
      mesh.receiveShadow = true;
      mesh.name = 'furnish_' + k;
      if (k === 'glass') mesh.renderOrder = 2;
      this.group.add(mesh);
    }
    this.b = {};
    if (this.clashes.length) { for (const c of this.clashes) console.warn('[furnish] clash:', c); G.furnishClashes = (G.furnishClashes || []).concat(this.clashes); }
  }
}

// ---------------------------------------------------------------- palettes
const C = {
  oak: '#b48a5e', walnut: '#5e3b24', ash: '#d9c7a8', ebony: '#2a1d16', cherry: '#7a3b26',
  charcoal: '#33363b', slate: '#4a5260', navy: '#1f2d45', teal: '#21575a', ochre: '#b8862f', rust: '#8e3b24', cream: '#e9e0cf', sand: '#c9b89a', moss: '#4d5b37', plum: '#4a2b3d', blush: '#c9958a',
  leather: '#4a2618', tan: '#9a6438', black: '#151618', white: '#eceae5', steel: '#9da3a8', chrome: '#d8dde2', brass: '#c9a44a', gold: '#c9a44a', red: '#b3241c', green: '#2c6e3f', yellow: '#e0b51e', blue: '#2353a0', orange: '#d9681e',
  felt: '#1f5a3a', terracotta: '#9a5236', concrete: '#9a9893', ceramic: '#f1efe9', paper: '#f4f1ea'
};
const BOOKS = ['#7a2a24', '#1f3d5a', '#2d4a32', '#c9b07a', '#4a3a5a', '#a86a2a', '#e8e1d0', '#202326', '#6b1f2f', '#3c6e78', '#8a8a82', '#b74a2a'];
const LEAVES = ['#2f5a2a', '#3e6b2e', '#24462a', '#4f7a34', '#36602f'];
/** A colour pushed above 1 for the glow material (the bloom picks it up). */
const lit = (hex, k = 2) => _c.set(hex).multiplyScalar(k).clone();
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

// ---------------------------------------------------------------- pieces (each in its local frame, front +z)
/** Run fn with the frame moved to local (lx, lz) and turned by lyaw, then put it back. */
function sub(D, lx, lz, lyaw, fn) {
  const s = [D.ox, D.oz, D.yaw, D.oy];
  D.at(D.tx(lx, lz), D.tz(lx, lz), D.yaw + lyaw, D.oy);
  fn(D);
  D.at(s[0], s[1], s[2], s[3]);
}
/** at() then a piece: place(D, x, z, yaw, piece, ...args). */
function place(D, x, z, yaw, fn, ...args) { D.at(x, z, yaw); return fn(D, ...args); }

/** A sofa w wide and 0.88 deep: plinth, seat and back cushions, arms and short legs (armchair: w about 0.95). */
function sofa(D, w = 2.0, o = {}) {
  const col = o.colour || C.charcoal, bk = o.bucket || 'matte', leg = o.leg || C.walnut;
  const iw = w - 0.36, n = Math.max(1, Math.round(iw / 0.75)), cw = iw / n;
  D.rbox(bk, col, w, 0.24, 0.86, 0.03, 0, 0.21, 0);
  for (let i = 0; i < n; i++) {
    const x = -iw / 2 + cw * (i + 0.5);
    D.rbox(bk, col, cw - 0.02, 0.14, 0.64, 0.05, x, 0.4, 0.09);
    D.rbox(bk, col, cw - 0.03, 0.44, 0.2, 0.06, x, 0.66, -0.26, [-0.14, 0, 0]);
  }
  D.rbox(bk, col, w, 0.5, 0.16, 0.03, 0, 0.58, -0.36);
  for (const s of [-1, 1]) D.rbox(bk, col, 0.18, 0.36, 0.86, 0.05, s * (w / 2 - 0.09), 0.5, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('wood', leg, 0.05, 0.09, 0.05, sx * (w / 2 - 0.08), 0.045, sz * 0.36);
  if (o.cushions) for (const s of [-1, 1]) D.rbox('matte', o.cushions, 0.4, 0.38, 0.12, 0.05, s * (iw / 2 - 0.24), 0.66, -0.12, [-0.3, s * 0.3, 0]);
  if (!o.noSolid) D.solid(-w / 2, w / 2, -0.44, 0.44, 0.84, 'fabric', CELL.LOW, o.name || 'sofa');
}
const armchair = (D, o = {}) => sofa(D, 0.95, Object.assign({ name: 'armchair' }, o));

/** A low table w x d: a top (wood, glass or stone) on a frame, a shelf under it. */
function lowTable(D, w = 1.2, d = 0.6, o = {}) {
  const h = o.h || 0.42, frame = o.frame || C.black;
  if (o.glass) { D.box('glass', null, w, 0.02, d, 0, h - 0.01, 0); D.box('metal', frame, w - 0.04, 0.03, 0.03, 0, h - 0.035, d / 2 - 0.03); D.box('metal', frame, w - 0.04, 0.03, 0.03, 0, h - 0.035, -d / 2 + 0.03); }
  else if (o.stone) D.rbox('gloss', o.stone, w, 0.04, d, 0.015, 0, h - 0.02, 0);
  else D.rbox('wood', o.top || C.walnut, w, 0.04, d, 0.012, 0, h - 0.02, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('metal', frame, 0.03, h - 0.04, 0.03, sx * (w / 2 - 0.05), (h - 0.04) / 2, sz * (d / 2 - 0.05));
  D.box(o.glass ? 'wood' : 'satin', o.glass ? C.walnut : frame, w - 0.12, 0.02, d - 0.12, 0, 0.12, 0);
  if (!o.noSolid) D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'plastic', CELL.LOW, o.name || 'low table');
}
/** A side table (round top on a stem). */
function sideTable(D, o = {}) {
  D.cyl(o.glass ? 'gloss' : 'wood', o.top || C.walnut, 0.24, 0.24, 0.03, 0, 0.54, 0, 20);
  D.cyl('metal', o.frame || C.brass, 0.02, 0.02, 0.52, 0, 0.27, 0, 8);
  D.cyl('metal', o.frame || C.brass, 0.16, 0.18, 0.02, 0, 0.01, 0, 18);
  if (!o.noSolid) D.solid(-0.25, 0.25, -0.25, 0.25, 0.56, 'plastic', CELL.LOW, 'side table');
}
/** A dining or meeting chair: seat, back and four legs; the sitter faces +z. */
function chair(D, o = {}) {
  const col = o.colour || C.charcoal, frame = o.frame || C.black;
  D.rbox('matte', col, 0.46, 0.06, 0.46, 0.02, 0, 0.47, 0.02);
  D.rbox('matte', col, 0.44, 0.44, 0.06, 0.025, 0, 0.76, -0.21, [-0.1, 0, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('metal', frame, 0.025, 0.45, 0.025, sx * 0.19, 0.225, sz * 0.19 + 0.02);
  D.box('metal', frame, 0.025, 0.3, 0.025, -0.19, 0.6, -0.2); D.box('metal', frame, 0.025, 0.3, 0.025, 0.19, 0.6, -0.2);
}
/** A task chair: seat and back on a gas column, five spokes and casters; the sitter faces +z. */
function officeChair(D, o = {}) {
  const col = o.colour || C.charcoal;
  D.rbox('matte', col, 0.5, 0.08, 0.48, 0.03, 0, 0.48, 0.02);
  D.rbox('matte', col, 0.46, 0.55, 0.07, 0.03, 0, 0.84, -0.24, [-0.08, 0, 0]);
  D.box('metal', C.black, 0.05, 0.36, 0.03, 0, 0.62, -0.25);
  for (const s of [-1, 1]) D.box('metal', C.black, 0.04, 0.2, 0.26, s * 0.27, 0.6, 0.0);
  D.cyl('metal', C.chrome, 0.025, 0.025, 0.36, 0, 0.26, 0, 8);
  for (let k = 0; k < 5; k++) { const a = k / 5 * PI * 2; D.box('metal', C.black, 0.05, 0.03, 0.3, Math.sin(a) * 0.14, 0.06, Math.cos(a) * 0.14, [0, a, 0]); D.sph('gloss', C.black, 0.028, Math.sin(a) * 0.28, 0.028, Math.cos(a) * 0.28, 1, 1, 1, 6, 4); }
}
/** A bar stool: round seat, column, foot ring and base. */
function stool(D, o = {}) {
  D.cyl('satin', o.colour || C.leather, 0.19, 0.17, 0.07, 0, 0.75, 0, 18);
  D.cyl('metal', C.chrome, 0.025, 0.025, 0.7, 0, 0.37, 0, 8);
  D.geo('metal', xform(new THREE.TorusGeometry(0.17, 0.012, 5, 18), { pos: [0, 0.3, 0], rot: [HP, 0, 0] }), C.chrome);
  D.cyl('metal', C.chrome, 0.2, 0.22, 0.03, 0, 0.015, 0, 18);
}
/** A rug w x d: a field and a border (no collider). */
function rug(D, w, d, field, border) {
  D.box('matte', field, w, 0.012, d, 0, 0.012, 0);
  if (border) { const b = 0.14; for (const s of [-1, 1]) { D.box('matte', border, w, 0.014, b, 0, 0.013, s * (d / 2 - b / 2)); D.box('matte', border, b, 0.014, d - 2 * b, s * (w / 2 - b / 2), 0.013, 0); } }
}
/** A credenza w wide (0.46 deep, 0.74 tall): doors, a plinth, things on top by the caller. */
function credenza(D, w = 1.8, o = {}) {
  const col = o.colour || C.walnut, d = o.d || 0.46, h = o.h || 0.74;
  D.rbox('wood', col, w, h - 0.08, d, 0.01, 0, 0.08 + (h - 0.08) / 2, 0);
  D.box('satin', C.black, w - 0.06, 0.08, d - 0.06, 0, 0.04, 0);
  const n = Math.max(2, Math.round(w / 0.45));
  for (let i = 1; i < n; i++) D.box('satin', C.ebony, 0.006, h - 0.16, 0.004, -w / 2 + i * w / n, 0.08 + (h - 0.08) / 2, d / 2 + 0.002);
  for (let i = 0; i < n; i++) D.box('metal', C.brass, 0.012, 0.12, 0.02, -w / 2 + (i + 0.5) * w / n + (i % 2 ? -0.15 : 0.15) * w / n, h * 0.62, d / 2 + 0.012);
  if (!o.noSolid) D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'plastic', CELL.LOW, o.name || 'credenza');
}
/** A bookcase w x h (d deep): carcass, shelves and books (both faces when double), an ornament here and there. */
function bookcase(D, w, h, d, rng, o = {}) {
  const col = o.colour || C.walnut, faces = o.double ? [-1, 1] : [1], shelves = Math.max(3, Math.floor((h - 0.1) / 0.36));
  D.box('wood', col, 0.04, h, d, -w / 2 + 0.02, h / 2, 0); D.box('wood', col, 0.04, h, d, w / 2 - 0.02, h / 2, 0);
  D.box('wood', col, w, 0.04, d, 0, h - 0.02, 0); D.box('wood', col, w, 0.08, d, 0, 0.04, 0);
  D.box('wood', col, w - 0.08, h - 0.12, 0.02, 0, h / 2, o.double ? 0 : -d / 2 + 0.01);
  const bays = Math.max(1, Math.round(w / 0.9)), bw = (w - 0.08) / bays;
  for (let b = 1; b < bays; b++) D.box('wood', col, 0.03, h - 0.12, d, -w / 2 + 0.04 + b * bw, h / 2, 0);
  const sh = (h - 0.12) / shelves;
  for (let s = 1; s < shelves; s++) D.box('wood', col, w - 0.08, 0.025, d, 0, 0.08 + s * sh, 0);
  const depth = o.double ? d / 2 - 0.02 : d - 0.04;
  for (const f of faces) for (let s = 0; s < shelves; s++) for (let b = 0; b < bays; b++) {
    const y0 = 0.08 + s * sh + (s ? 0.0125 : 0), x1 = -w / 2 + 0.04 + (b + 1) * bw - 0.02;
    let x = -w / 2 + 0.04 + b * bw + 0.02;
    while (x < x1 - 0.06) {
      if (rng() < 0.06 && x1 - x > 0.3) {            // an ornament: a vase or a little box, and a gap
        if (rng() < 0.5) D.cyl('gloss', pick(rng, [C.ceramic, C.navy, C.terracotta, C.teal]), 0.05, 0.035, 0.18, x + 0.08, y0 + 0.09, f * depth / 2, 12);
        else D.box('satin', pick(rng, [C.brass, C.ebony, C.cream]), 0.12, 0.08, 0.1, x + 0.08, y0 + 0.04, f * depth / 2);
        x += 0.2; continue;
      }
      const t = 0.025 + rng() * 0.035, bh = Math.min(sh - 0.05, 0.19 + rng() * 0.11), bd = Math.min(depth - 0.01, 0.15 + rng() * 0.07);
      const lean = rng() < 0.05 && x1 - x > 0.2;
      D.box('satin', pick(rng, BOOKS), t, bh, bd, x + t / 2 + (lean ? bh * 0.18 : 0), y0 + bh / 2 * (lean ? 0.97 : 1), f * (depth - bd / 2 - 0.005) * (o.double ? 1 : 0) + (o.double ? 0 : -d / 2 + 0.03 + bd / 2), lean ? [0, 0, -0.35] : undefined);
      x += t + (lean ? bh * 0.4 : 0.002);
    }
  }
  if (!o.noSolid) D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'plastic', CELL.WALL, o.name || 'bookcase');
}
/** A potted plant: 'leafy' (broad leaves on stems), 'snake' (upright blades) or 'tree' (a small ficus). s scales it. */
function plant(D, kind, s, rng, o = {}) {
  const potR = 0.2 * s, potH = 0.38 * s;
  D.cyl('satin', o.pot || C.charcoal, potR, potR * 0.78, potH, 0, potH / 2, 0, 16);
  D.cyl('matte', '#2b1f17', potR * 0.92, potR * 0.92, 0.02, 0, potH - 0.03, 0, 14);
  if (kind === 'snake') {
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = rng() * PI * 2, r = rng() * potR * 0.6, hh = (0.45 + rng() * 0.45) * s, tilt = 0.05 + rng() * 0.18;
      D.geo('leaf', xform(new THREE.CylinderGeometry(0.004, 0.035 * s, hh, 3), { pos: [Math.sin(a) * r, potH + hh / 2 - 0.02, Math.cos(a) * r], rot: new THREE.Euler(tilt, a, 0, 'YXZ'), scale: [1, 1, 0.35] }), pick(rng, ['#3d6a33', '#566f2c', '#2d5527']));
    }
  } else if (kind === 'tree') {
    const th = 1.0 * s;
    D.cyl('wood', '#6a5038', 0.025 * s, 0.035 * s, th, 0, potH + th / 2, 0, 7);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * PI * 2 + rng(), r = (0.12 + rng() * 0.16) * s, y = potH + th * (0.72 + rng() * 0.45);
      D.geo('leaf', xform(new THREE.IcosahedronGeometry((0.17 + rng() * 0.08) * s, 0), { pos: [Math.sin(a) * r, y, Math.cos(a) * r], scale: [1, 0.8, 1] }), pick(rng, LEAVES));
    }
  } else {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = i / n * PI * 2 + rng() * 0.5, e = 0.5 + rng() * 0.7, L = (0.35 + rng() * 0.35) * s;
      const tip = [Math.sin(a) * Math.cos(e) * L, potH + Math.sin(e) * L, Math.cos(a) * Math.cos(e) * L];
      D.geo('leaf', xform(new THREE.CylinderGeometry(0.006, 0.008, L, 4), { pos: [tip[0] / 2, potH + (tip[1] - potH) / 2, tip[2] / 2], rot: new THREE.Euler(PI / 2 - e, a, 0, 'YXZ') }), '#4a6b2e');
      D.geo('leaf', xform(new THREE.OctahedronGeometry(1, 0), { pos: tip, rot: new THREE.Euler(-(e - 0.9) - 0.2, a, (rng() - 0.5) * 0.4, 'YXZ'), scale: [0.12 * s, 0.012, 0.2 * s] }), pick(rng, LEAVES));
    }
  }
  if (!o.noSolid) D.solid(-potR, potR, -potR, potR, potH + 0.3, 'plastic', CELL.LOW, 'plant');
}
/** A floor lamp: base, stem and a glowing fabric shade. */
function floorLamp(D, o = {}) {
  D.cyl('metal', o.frame || C.brass, 0.15, 0.16, 0.025, 0, 0.0125, 0, 18);
  D.cyl('metal', o.frame || C.brass, 0.012, 0.012, 1.42, 0, 0.72, 0, 6);
  D.cyl('glow', lit(o.shade || '#f3e2c0', 0.85), 0.17, 0.22, 0.3, 0, 1.52, 0, 18);
  if (!o.noSolid) D.solid(-0.16, 0.16, -0.16, 0.16, 1.7, 'plastic', CELL.LOW, 'floor lamp');
}
/** A pendant lamp hanging from the ceiling (height top) to y: cord, metal shade, a glowing disc under it. */
function pendant(D, y, top, o = {}) {
  D.cyl('metal', C.black, 0.004, 0.004, top - y - 0.12, 0, (top + y + 0.12) / 2, 0, 4);
  D.cyl('metal', o.colour || C.brass, 0.05, o.r || 0.22, 0.16, 0, y + 0.04, 0, 18);
  D.cyl('glow', lit('#ffe2b0', 1.1), (o.r || 0.22) * 0.85, (o.r || 0.22) * 0.85, 0.01, 0, y - 0.046, 0, 18);
}
/** A four-drawer filing cabinet. */
function filing(D, o = {}) {
  const col = o.colour || '#b9bec3';
  D.box('satin', col, 0.47, 1.32, 0.62, 0, 0.66, 0);
  for (let i = 0; i < 4; i++) { const y = 0.18 + i * 0.32; D.box('satin', '#8c9196', 0.44, 0.006, 0.004, 0, y + 0.15, 0.312); D.box('metal', C.chrome, 0.16, 0.025, 0.03, 0, y + 0.06, 0.32); D.box('matte', C.paper, 0.08, 0.04, 0.004, 0, y + 0.11, 0.313); }
  if (!o.noSolid) D.solid(-0.24, 0.24, -0.31, 0.31, 1.32, 'metal', CELL.WALL, 'filing');
}
/** A multifunction copier: paper trays, the body, the scanner lid, the output tray and its touch screen. */
function copier(D) {
  D.box('satin', '#d9dbdc', 0.62, 0.42, 0.62, 0, 0.21, 0);
  for (let i = 0; i < 2; i++) D.box('satin', '#bfc2c4', 0.58, 0.004, 0.004, 0, 0.14 + i * 0.14, 0.312);
  D.box('satin', '#e8e9ea', 0.62, 0.48, 0.6, 0, 0.66, -0.01);
  D.box('satin', '#7d8287', 0.5, 0.02, 0.3, 0, 0.62, 0.2);
  D.box('satin', '#2f3235', 0.62, 0.1, 0.58, 0, 0.95, -0.01);
  D.box('satin', '#3a3d40', 0.24, 0.03, 0.16, 0.18, 1.03, 0.22, [0.4, 0, 0]);
  D.box('glow', lit('#7fb6ff', 1.2), 0.2, 0.004, 0.12, 0.18, 1.047, 0.225, [0.4, 0, 0]);
  D.box('matte', C.paper, 0.21, 0.02, 0.3, 0, 0.64, 0.24);
  D.solid(-0.31, 0.31, -0.31, 0.31, 1.05, 'plastic', CELL.WALL, 'copier');
}
/** A water cooler: white cabinet, blue bottle, two taps and a cup holder. */
function waterCooler(D) {
  D.box('satin', '#eef0f1', 0.32, 0.95, 0.32, 0, 0.475, 0);
  D.cyl('gloss', '#7fb3d9', 0.13, 0.13, 0.42, 0, 1.17, 0, 16); D.cyl('gloss', '#7fb3d9', 0.05, 0.13, 0.08, 0, 0.99, 0, 16);
  D.box('satin', C.red, 0.04, 0.05, 0.04, -0.06, 0.78, 0.17); D.box('satin', C.blue, 0.04, 0.05, 0.04, 0.06, 0.78, 0.17);
  D.box('metal', C.steel, 0.22, 0.02, 0.1, 0, 0.66, 0.17);
  D.cyl('matte', C.white, 0.035, 0.035, 0.25, 0.2, 0.7, 0.0, 8);
  D.solid(-0.2, 0.25, -0.16, 0.2, 1.4, 'plastic', CELL.LOW, 'water cooler');
}
/** A red extinguisher on a stand with its sign. */
function extinguisher(D) {
  D.box('metal', C.steel, 0.3, 0.04, 0.24, 0, 0.02, 0);
  D.cyl('gloss', C.red, 0.08, 0.08, 0.5, 0, 0.29, 0, 12); D.sph('gloss', C.red, 0.08, 0, 0.54, 0, 1, 0.6, 1, 10, 5);
  D.box('metal', C.black, 0.05, 0.08, 0.05, 0, 0.6, 0); D.cyl('matte', C.black, 0.012, 0.012, 0.35, 0.07, 0.42, 0.05, 5, [0.2, 0, 0.2]);
  D.box('metal', C.steel, 0.03, 1.4, 0.03, 0, 0.7, -0.1);
  D.box('gloss', C.red, 0.2, 0.2, 0.01, 0, 1.3, -0.08);
  D.solid(-0.15, 0.15, -0.13, 0.13, 1.4, 'metal', CELL.LOW, 'extinguisher');
}
/** A framed picture (atlas cell) w x h, its face at local z 0 on a wall behind it; y is its centre. */
function picture(D, cell, w, h, y, o = {}) {
  const f = o.frame || C.ebony, t = 0.035;
  D.box('satin', f, w + 2 * t, t, 0.03, 0, y + h / 2 + t / 2, 0.015); D.box('satin', f, w + 2 * t, t, 0.03, 0, y - h / 2 - t / 2, 0.015);
  D.box('satin', f, t, h, 0.03, -w / 2 - t / 2, y, 0.015); D.box('satin', f, t, h, 0.03, w / 2 + t / 2, y, 0.015);
  D.box('matte', C.cream, w, h, 0.01, 0, y, 0.005);
  D.geo('art', xform(artPlane(cell, w - (o.mat ? 0.12 : 0), h - (o.mat ? 0.12 : 0)), { pos: [0, y, 0.012] }));
}
/** A mobile whiteboard on legs and casters. */
function whiteboard(D, w = 1.6) {
  D.box('metal', C.steel, w + 0.06, 0.04, 0.04, 0, 1.97, 0); D.box('metal', C.steel, w + 0.06, 0.04, 0.04, 0, 0.93, 0);
  D.box('satin', '#d2d5d8', w, 1.0, 0.02, 0, 1.45, -0.005);
  D.geo('art', xform(artPlane(CELLS.board, w - 0.04, 0.96), { pos: [0, 1.45, 0.007] }));
  for (const s of [-1, 1]) { D.box('metal', C.steel, 0.04, 1.9, 0.04, s * (w / 2 + 0.05), 1.0, 0); D.box('metal', C.steel, 0.05, 0.04, 0.55, s * (w / 2 + 0.05), 0.08, 0); for (const z of [-0.25, 0.25]) D.sph('gloss', C.black, 0.03, s * (w / 2 + 0.05), 0.03, z, 1, 1, 1, 6, 4); }
  D.box('metal', C.steel, w * 0.6, 0.02, 0.06, 0, 0.92, 0.04);
  for (let k = 0; k < 3; k++) D.cyl('satin', [C.blue, C.red, C.green][k], 0.008, 0.008, 0.13, -0.2 + k * 0.1, 0.94, 0.05, 6, [0, 0, HP]);
  D.solid(-w / 2 - 0.08, w / 2 + 0.08, -0.28, 0.28, 2.0, 'plastic', CELL.WALL, 'whiteboard');
}
/** A screen on a floor stand (the meeting rooms'): base, column, the panel and its lit face; a camera bar on top. */
function screenStand(D, w = 1.65, o = {}) {
  D.box('metal', C.black, 0.8, 0.04, 0.5, 0, 0.02, 0);
  D.box('metal', C.black, 0.12, 1.3, 0.06, 0, 0.67, -0.02);
  D.rbox('gloss', C.black, w, w * 0.57, 0.06, 0.01, 0, 1.4, 0.02);
  D.box('glow', lit(o.tint || '#1d3554', 1.0), w - 0.04, w * 0.57 - 0.04, 0.004, 0, 1.4, 0.052);
  if (o.camera) { D.rbox('gloss', C.black, 0.5, 0.06, 0.06, 0.02, 0, 1.4 + w * 0.285 + 0.04, 0.03); D.cyl('gloss', '#223344', 0.018, 0.018, 0.01, 0, 1.4 + w * 0.285 + 0.04, 0.06, 10, [HP, 0, 0]); }
  D.solid(-0.4, 0.4, -0.25, 0.25, 1.4 + w * 0.3, 'plastic', CELL.WALL, 'screen stand');
}
/** A mug (cylinder and handle) at local (x, y, z). */
function mug(D, x, y, z, col) { D.cyl('gloss', col, 0.04, 0.036, 0.095, x, y + 0.0475, z, 10); D.geo('gloss', xform(new THREE.TorusGeometry(0.025, 0.007, 4, 8, PI), { pos: [x + 0.04, y + 0.05, z], rot: [0, 0, -HP] }), col); }
/** A fruit bowl. */
function fruitBowl(D, x, y, z, rng) {
  D.geo('gloss', xform(new THREE.SphereGeometry(0.15, 14, 6, 0, PI * 2, PI / 2, PI / 2), { pos: [x, y + 0.1, z], scale: [1, 0.6, 1] }), C.ceramic);
  for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2, r = 0.07; D.sph('gloss', pick(rng, ['#d9681e', '#8db33a', '#b3241c', '#e8c43a']), 0.045, x + Math.sin(a) * r, y + 0.07 + (i % 2) * 0.03, z + Math.cos(a) * r, 1, 1, 1, 8, 6); }
}
/** A stack of n plates. */
function plates(D, x, y, z, n, r = 0.13) { D.cyl('gloss', C.ceramic, r, r * 0.8, 0.012 * n, x, y + 0.006 * n, z, 16); }
/** A billiard table (2.54 x 1.42): apron, rails, green cloth, six pockets, turned legs, a rack of balls on the spot. */
function billiards(D, rng) {
  const W = 2.54, Dp = 1.42, top = 0.8;
  D.rbox('wood', C.cherry, W, 0.2, Dp, 0.02, 0, top - 0.12, 0);
  D.box('matte', C.felt, W - 0.24, 0.02, Dp - 0.24, 0, top - 0.01, 0);
  for (const s of [-1, 1]) { D.rbox('wood', C.cherry, W, 0.06, 0.12, 0.015, 0, top + 0.02, s * (Dp / 2 - 0.06)); D.rbox('wood', C.cherry, 0.12, 0.06, Dp - 0.24, 0.015, s * (W / 2 - 0.06), top + 0.02, 0); D.box('matte', '#174a2f', W - 0.32, 0.035, 0.03, 0, top + 0.012, s * (Dp / 2 - 0.135)); }
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) D.cyl('matte', C.black, 0.055, 0.055, 0.03, sx * (W / 2 - 0.1), top + 0.005, sz * (Dp / 2 - 0.1), 12);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { D.cyl('wood', C.cherry, 0.07, 0.05, 0.58, sx * (W / 2 - 0.18), 0.29, sz * (Dp / 2 - 0.18), 10); D.sph('wood', C.cherry, 0.08, sx * (W / 2 - 0.18), 0.5, sz * (Dp / 2 - 0.18), 1, 0.7, 1, 10, 6); }
  const cols = ['#e8c43a', '#2353a0', '#b3241c', '#4a2b6a', '#d9681e', '#1d7a3a', '#6b1f1f', '#111111', '#e8c43a', '#2353a0'];
  let i = 0;
  for (let row = 0; row < 4; row++) for (let k = 0; k <= row; k++) D.sph('gloss', cols[i++ % cols.length], 0.028, 0.6 + row * 0.049, top + 0.028, (k - row / 2) * 0.057, 1, 1, 1, 10, 6);
  D.sph('gloss', C.ceramic, 0.028, -0.62, top + 0.028, 0.05, 1, 1, 1, 10, 6);
  D.cyl('wood', C.ash, 0.006, 0.011, 1.45, -0.2, top + 0.03, 0.32, 6, [0, 0, HP - 0.01]);
  D.solid(-W / 2, W / 2, -Dp / 2, Dp / 2, top + 0.05, 'plastic', CELL.LOW, 'billiards');
}
/** A cue stand: a wooden rack holding four cues and the triangle. */
function cueRack(D) {
  D.box('wood', C.cherry, 0.9, 0.06, 0.3, 0, 0.03, 0); D.box('wood', C.cherry, 0.9, 0.05, 0.08, 0, 1.25, -0.08); D.box('wood', C.cherry, 0.06, 1.25, 0.06, -0.42, 0.63, -0.1); D.box('wood', C.cherry, 0.06, 1.25, 0.06, 0.42, 0.63, -0.1);
  for (let k = 0; k < 4; k++) D.cyl('wood', k % 2 ? C.ash : '#3a2418', 0.006, 0.014, 1.47, -0.3 + k * 0.2, 0.75, -0.03, 6, [-0.06, 0, 0]);
  D.solid(-0.46, 0.46, -0.16, 0.16, 1.3, 'plastic', CELL.WALL, 'cue rack');
}
/** The tower's architectural model in a glass case on a plinth. */
function towerModel(D, rng) {
  D.box('satin', C.white, 1.1, 0.9, 1.1, 0, 0.45, 0);
  D.box('satin', '#2a2d31', 1.12, 0.04, 1.12, 0, 0.92, 0);
  D.box('matte', '#7c8288', 1.0, 0.02, 1.0, 0, 0.95, 0);
  const y = 0.96;
  D.geo('gloss', xform(new THREE.CylinderGeometry(0.16, 0.16, 0.78, 8), { pos: [0, y + 0.39, 0], rot: [0, PI / 8, 0] }), '#9fb7c9');
  D.geo('glow', xform(new THREE.CylinderGeometry(0.163, 0.163, 0.02, 8), { pos: [0, y + 0.72, 0], rot: [0, PI / 8, 0] }), lit(TW.CROWN_COLOUR, 1.8));
  for (let k = 1; k < 14; k++) D.geo('satin', xform(new THREE.CylinderGeometry(0.162, 0.162, 0.006, 8), { pos: [0, y + k * 0.05, 0], rot: [0, PI / 8, 0] }), '#5d7488');
  D.cyl('satin', '#2a2d31', 0.06, 0.06, 0.02, 0, y + 0.79, 0, 8);
  for (let k = 0; k < 9; k++) { const x = (rng() - 0.5) * 0.8, z = (rng() - 0.5) * 0.8; if (Math.hypot(x, z) < 0.24) continue; const h = 0.05 + rng() * 0.25; D.box('matte', pick(rng, ['#c9c6bf', '#a9aeb3', '#d8d4cc']), 0.08 + rng() * 0.08, h, 0.08 + rng() * 0.08, x, y + h / 2, z); }
  D.box('glass', null, 1.02, 1.0, 1.02, 0, 1.44, 0);
  D.box('metal', C.chrome, 1.03, 0.02, 1.03, 0, 1.95, 0);
  D.solid(-0.56, 0.56, -0.56, 0.56, 1.96, 'plastic', CELL.WALL, 'tower model');
}
/** A bronze ring sculpture on a plinth. */
function sculpture(D) {
  D.box('satin', C.ceramic, 0.7, 0.9, 0.7, 0, 0.45, 0);
  D.geo('metal', xform(new THREE.TorusGeometry(0.42, 0.05, 10, 36), { pos: [0, 1.38, 0] }), '#9a6a3a');
  D.geo('metal', xform(new THREE.TorusGeometry(0.27, 0.035, 8, 28), { pos: [0, 1.38, 0], rot: [0, HP, 0] }), '#b88a4a');
  D.box('metal', '#9a6a3a', 0.06, 0.08, 0.06, 0, 0.94, 0);
  D.solid(-0.45, 0.45, -0.45, 0.45, 1.85, 'plastic', CELL.WALL, 'sculpture');
}
/** A run of kitchen base units w wide (0.62 deep, 0.92 high): doors, drawers, plinth and a stone worktop. */
function baseUnits(D, w, o = {}) {
  const d = o.d || 0.62, front = o.front || C.white;
  D.box('satin', front, w, 0.82, d - 0.03, 0, 0.49, -0.015);
  D.box('satin', '#2a2d31', w - 0.02, 0.08, d - 0.08, 0, 0.04, -0.04);
  D.rbox('gloss', o.top || '#3a3d42', w + 0.02, 0.04, d, 0.008, 0, 0.92, 0);
  const n = Math.max(1, Math.round(w / 0.6));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * w / n;
    D.box('satin', '#bdbab3', 0.004, 0.8, 0.003, -w / 2 + i * w / n, 0.49, d / 2 - 0.028);
    D.box('satin', '#bdbab3', w / n - 0.01, 0.004, 0.003, x, 0.74, d / 2 - 0.028);
    D.box('metal', C.chrome, 0.16, 0.012, 0.02, x, 0.8, d / 2 - 0.02);
  }
  if (!o.noSolid) D.solid(-w / 2, w / 2, -d / 2, d / 2, 0.94, 'plastic', CELL.LOW, o.name || 'base units');
}
/** A tall fridge (or freezer): steel, door seam, long handles; double-door when wide. */
function fridge(D, w = 0.75, h = 1.85, o = {}) {
  const col = o.colour || '#c7ccd0';
  D.rbox('metal', col, w, h, 0.7, 0.02, 0, h / 2, 0);
  if (w > 1.0) { D.box('satin', '#5a5f64', 0.006, h - 0.1, 0.004, 0, h / 2, 0.352); for (const s of [-1, 1]) D.box('metal', C.chrome, 0.025, 0.9, 0.04, s * 0.06, h * 0.55, 0.37); }
  else { D.box('satin', '#5a5f64', w - 0.04, 0.006, 0.004, 0, h * 0.62, 0.352); D.box('metal', C.chrome, 0.025, 0.5, 0.04, w / 2 - 0.08, h * 0.8, 0.37); D.box('metal', C.chrome, 0.025, 0.3, 0.04, w / 2 - 0.08, h * 0.45, 0.37); }
  if (o.glow) D.box('glow', lit('#9fd4ff', 1.1), 0.08, 0.04, 0.004, -w / 2 + 0.12, h - 0.15, 0.352);
  if (!o.noSolid) D.solid(-w / 2, w / 2, -0.35, 0.35, h, 'metal', CELL.WALL, o.name || 'fridge');
}
/** On a worktop at height y: a bean-to-cup coffee machine. */
function coffeeMachine(D, x, y, z) {
  D.rbox('gloss', C.black, 0.3, 0.42, 0.38, 0.02, x, y + 0.21, z);
  D.box('metal', C.chrome, 0.22, 0.02, 0.12, x, y + 0.03, z + 0.17);
  D.box('metal', C.chrome, 0.08, 0.05, 0.05, x, y + 0.26, z + 0.19);
  D.box('glow', lit('#7fd0ff', 1.3), 0.1, 0.05, 0.004, x, y + 0.36, z + 0.192);
  mug(D, x, y + 0.04, z + 0.15, C.ceramic);
}
/** A microwave on a worktop. */
function microwave(D, x, y, z) {
  D.rbox('satin', '#d0d3d6', 0.5, 0.3, 0.38, 0.01, x, y + 0.15, z);
  D.box('gloss', '#141618', 0.34, 0.22, 0.004, x - 0.05, y + 0.15, z + 0.19);
  D.box('satin', '#2a2d31', 0.1, 0.24, 0.004, x + 0.19, y + 0.15, z + 0.19);
  D.box('glow', lit('#38e07a', 1.2), 0.06, 0.02, 0.004, x + 0.19, y + 0.24, z + 0.193);
}
/** A kettle on a worktop. */
function kettle(D, x, y, z, col = C.chrome) {
  D.cyl('metal', col, 0.075, 0.09, 0.22, x, y + 0.12, z, 14); D.cyl('satin', C.black, 0.1, 0.1, 0.012, x, y + 0.006, z, 14);
  D.geo('satin', xform(new THREE.TorusGeometry(0.07, 0.012, 4, 10, PI), { pos: [x - 0.06, y + 0.15, z], rot: [0, HP, HP] }), C.black);
  D.cyl('metal', col, 0.012, 0.02, 0.1, x + 0.1, y + 0.16, z, 6, [0, 0, -0.9]);
}
/** Waste and recycling bins, side by side. */
function bins(D, n = 3) {
  const cols = [C.charcoal, '#2b6a3c', '#2353a0', '#c9a01c'];
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.36; D.rbox('satin', cols[i % 4], 0.33, 0.66, 0.4, 0.03, x, 0.33, 0); D.rbox('satin', C.charcoal, 0.34, 0.04, 0.41, 0.015, x, 0.68, 0); }
  D.solid(-n * 0.18, n * 0.18, -0.2, 0.2, 0.7, 'plastic', CELL.LOW, 'bins');
}

// ---------------------------------------------------------------- the plant room's kit
/** A workbench w wide: steel frame, beech top, a shelf with boxes, the pegboard behind with tools, a vice. */
function workbench(D, w, rng) {
  const d = 0.75, top = 0.92;
  D.rbox('wood', '#c9a77a', w, 0.05, d, 0.01, 0, top - 0.025, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('metal', '#3a5a8a', 0.05, top - 0.05, 0.05, sx * (w / 2 - 0.05), (top - 0.05) / 2, sz * (d / 2 - 0.05));
  D.box('metal', '#3a5a8a', w - 0.1, 0.03, d - 0.1, 0, 0.2, 0);
  for (let x = -w / 2 + 0.3; x < w / 2 - 0.3; x += 0.5) D.box('matte', pick(rng, ['#a8865a', '#b89a6a', '#8a6a44']), 0.4, 0.22 + rng() * 0.08, 0.5, x, 0.33, 0);
  // the pegboard on two uprights, its tools in silhouette
  for (const s of [-1, 1]) D.box('metal', '#3a5a8a', 0.05, 1.1, 0.05, s * (w / 2 - 0.05), top + 0.55, -d / 2 + 0.03);
  D.box('matte', '#c8b48e', w - 0.1, 0.9, 0.02, 0, top + 0.6, -d / 2 + 0.03);
  for (let x = -w / 2 + 0.2; x < w / 2 - 0.2; x += 0.16 + rng() * 0.1) {
    const k = rng(), y = top + 0.35 + rng() * 0.5, z = -d / 2 + 0.05;
    if (k < 0.3) { D.box('metal', C.steel, 0.025, 0.22, 0.015, x, y, z); D.box('satin', C.red, 0.035, 0.09, 0.02, x, y - 0.14, z); }        // screwdriver
    else if (k < 0.55) { D.box('metal', C.steel, 0.03, 0.26, 0.015, x, y, z); D.box('metal', C.steel, 0.07, 0.03, 0.015, x, y + 0.13, z); }  // spanner
    else if (k < 0.75) { D.box('satin', C.black, 0.035, 0.18, 0.02, x, y, z); D.box('metal', C.steel, 0.12, 0.035, 0.02, x, y + 0.1, z); }    // hammer
    else D.geo('metal', xform(new THREE.TorusGeometry(0.06, 0.012, 4, 12), { pos: [x, y, z] }), C.orange);                           // a coil of tape
  }
  D.box('metal', '#3a5a8a', 0.14, 0.1, 0.18, w / 2 - 0.25, top + 0.05, d / 2 - 0.12); D.box('metal', C.steel, 0.16, 0.04, 0.02, w / 2 - 0.25, top + 0.12, d / 2 - 0.02);
  D.box('satin', C.yellow, 0.2, 0.12, 0.12, -w / 2 + 0.35, top + 0.06, 0.05);           // a power drill's case
  mug(D, 0.2, top, 0.12, C.ceramic);
  D.solid(-w / 2, w / 2, -d / 2, d / 2, top + 1.05, 'metal', CELL.LOW, 'workbench');
}
/** A red roller tool chest: drawers, handles and a top box. */
function toolChest(D) {
  D.rbox('gloss', C.red, 0.72, 0.9, 0.46, 0.01, 0, 0.53, 0);
  for (let i = 0; i < 6; i++) { const y = 0.16 + i * 0.14; D.box('satin', '#7a1a14', 0.68, 0.006, 0.004, 0, y + 0.07, 0.232); D.box('metal', C.chrome, 0.5, 0.015, 0.02, 0, y + 0.03, 0.24); }
  D.rbox('gloss', C.red, 0.7, 0.35, 0.44, 0.01, 0, 1.16, 0); D.box('metal', C.chrome, 0.5, 0.015, 0.02, 0, 1.24, 0.23);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.sph('gloss', C.black, 0.04, sx * 0.3, 0.04, sz * 0.17, 1, 1, 1, 6, 4);
  D.solid(-0.36, 0.36, -0.23, 0.23, 1.34, 'metal', CELL.LOW, 'tool chest');
}
/** Steel shelving w x h x d: orange uprights, blue beams, cardboard boxes and tubs on every level. */
function racking(D, w, h, d, rng, o = {}) {
  const levels = Math.max(3, Math.floor(h / 0.55));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('metal', o.upright || C.orange, 0.06, h, 0.06, sx * (w / 2 - 0.03), h / 2, sz * (d / 2 - 0.03));
  for (let l = 0; l < levels; l++) {
    const y = 0.1 + l * (h - 0.15) / (levels - 1);
    for (const sz of [-1, 1]) D.box('metal', o.beam || C.blue, w, 0.06, 0.04, 0, y, sz * (d / 2 - 0.03));
    D.box('metal', '#8a9096', w - 0.06, 0.015, d - 0.04, 0, y + 0.035, 0);
    if (l === levels - 1) break;
    const room = (h - 0.15) / (levels - 1) - 0.1;
    let x = -w / 2 + 0.08;
    while (x < w / 2 - 0.3) {
      const bw = 0.25 + rng() * 0.35, bh = Math.min(room, 0.18 + rng() * 0.3), bd = d - 0.1 - rng() * 0.15;
      if (x + bw > w / 2 - 0.06) break;
      if (rng() < 0.15) { x += bw * 0.6; continue; }
      const tub = rng() < 0.25;
      D.box(tub ? 'gloss' : 'matte', tub ? pick(rng, ['#2f5f9a', '#c9a01c', '#3a3d42']) : pick(rng, ['#b08a5a', '#a37b4c', '#c09a68', '#9a7650']), bw, bh, bd, x + bw / 2, y + 0.043 + bh / 2, (rng() - 0.5) * 0.06);
      if (!tub && rng() < 0.5) D.box('matte', C.paper, bw * 0.4, bh * 0.25, 0.004, x + bw / 2, y + 0.043 + bh * 0.6, bd / 2 + 0.002);
      x += bw + 0.03;
    }
  }
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'metal', CELL.WALL, o.name || 'racking');
}
/** An oil drum (205 l) with its rolling rings, lid and bung. */
function drum(D, col = '#2a5a8a', solid = true) {
  D.cyl('satin', col, 0.29, 0.29, 0.88, 0, 0.44, 0, 18);
  for (const y of [0.3, 0.58]) D.cyl('satin', col, 0.3, 0.3, 0.03, 0, y, 0, 18);
  D.cyl('metal', C.steel, 0.27, 0.27, 0.01, 0, 0.885, 0, 18); D.cyl('metal', C.steel, 0.03, 0.03, 0.02, 0.15, 0.89, 0, 8);
  if (solid) D.solid(-0.3, 0.3, -0.3, 0.3, 0.9, 'metal', CELL.LOW, 'drum');
}
/** A wooden pallet (1.2 x 1.0) carrying boxes (wrapped or stacked). */
function pallet(D, rng, load = 'boxes', o = {}) {
  for (const z of [-0.45, 0, 0.45]) D.box('wood', '#b89a6a', 1.2, 0.08, 0.1, 0, 0.04, z);
  for (let i = 0; i < 7; i++) D.box('wood', '#c4a676', 0.12, 0.025, 1.0, -0.54 + i * 0.18, 0.093, 0);
  let h = 0.11;
  if (load === 'boxes') {
    const rows = 1 + Math.floor(rng() * 2);
    for (let r = 0; r < rows; r++) for (const [x, z] of [[-0.3, -0.25], [0.3, -0.25], [-0.3, 0.25], [0.3, 0.25]]) { if (r && rng() < 0.3) continue; D.box('matte', pick(rng, ['#b08a5a', '#a37b4c', '#c09a68']), 0.58, 0.38, 0.48, x, h + 0.19 + r * 0.38, z); }
    h += rows * 0.38;
  } else if (load === 'servers') {
    for (let r = 0; r < 3; r++) for (const x of [-0.3, 0.3]) { D.box('matte', '#e8e4da', 0.56, 0.22, 0.95, x, h + 0.11 + r * 0.22, 0); D.box('matte', C.blue, 0.3, 0.08, 0.004, x, h + 0.13 + r * 0.22, 0.477); }
    h += 0.66;
  } else if (load === 'wrapped') {
    D.rbox('gloss', '#c9d6dc', 1.16, 0.9, 0.96, 0.04, 0, h + 0.45, 0); h += 0.9;
  }
  if (!o.noSolid) D.solid(-0.6, 0.6, -0.5, 0.5, h, 'plastic', h > 1.0 ? CELL.WALL : CELL.LOW, 'pallet');
}
/** A cage of gas cylinders (welding gases) chained to its back rail. */
function gasCage(D) {
  const w = 1.5, d = 0.6, h = 1.7;
  D.box('metal', C.steel, w, 0.04, d, 0, 0.02, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box('metal', C.steel, 0.04, h, 0.04, sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02));
  for (const y of [0.8, 1.3, h - 0.02]) D.box('metal', C.steel, w, 0.03, 0.03, 0, y, -d / 2 + 0.02);
  D.box('metal', C.steel, w, 0.03, 0.03, 0, h - 0.02, d / 2 - 0.02);
  const cols = ['#2a2d30', '#3c6e3a', '#b3241c', '#1d4f9a'];
  for (let i = 0; i < 4; i++) { const x = -0.54 + i * 0.36; D.cyl('gloss', cols[i], 0.11, 0.11, 1.3, x, 0.69, -0.05, 14); D.sph('gloss', cols[i], 0.11, x, 1.34, -0.05, 1, 0.7, 1, 12, 5); D.cyl('metal', C.brass, 0.03, 0.03, 0.12, x, 1.47, -0.05, 8); }
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'metal', CELL.WALL, 'gas cage');
}
/** A sectional water tank (panels with flanged seams) on a plinth, with its ladder, gauge and pipes. */
function waterTank(D, w, d, h) {
  D.box('satin', C.concrete, w + 0.2, 0.15, d + 0.2, 0, 0.075, 0);
  D.box('satin', '#3e6b8a', w, h, d, 0, 0.15 + h / 2, 0);
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += 1) for (const s of [-1, 1]) D.box('satin', '#2f5873', 0.05, h, 0.04, x, 0.15 + h / 2, s * (d / 2 + 0.015));
  for (let z = -d / 2; z <= d / 2 + 1e-6; z += 1) for (const s of [-1, 1]) D.box('satin', '#2f5873', 0.04, h, 0.05, s * (w / 2 + 0.015), 0.15 + h / 2, z);
  for (let y = 0.15; y <= 0.15 + h + 1e-6; y += 1) { D.box('satin', '#2f5873', w + 0.04, 0.05, 0.04, 0, y, d / 2 + 0.015); D.box('satin', '#2f5873', w + 0.04, 0.05, 0.04, 0, y, -d / 2 - 0.015); }
  // the ladder up its front, a level gauge, the outlet pipe and valve
  for (const s of [-1, 1]) D.box('metal', C.steel, 0.04, h + 0.4, 0.04, w / 2 - 0.5 + s * 0.22, 0.15 + (h + 0.4) / 2, d / 2 + 0.1);
  for (let y = 0.45; y < h + 0.4; y += 0.3) D.box('metal', C.steel, 0.44, 0.03, 0.03, w / 2 - 0.5, 0.15 + y, d / 2 + 0.1);
  D.cyl('gloss', '#e8eef2', 0.02, 0.02, h * 0.8, -w / 2 + 0.35, 0.15 + h / 2, d / 2 + 0.06, 8);
  D.cyl('metal', '#2f7a3a', 0.08, 0.08, 0.6, -w / 2 + 0.8, 0.5, d / 2 + 0.3, 12, [HP, 0, 0]);
  D.cyl('metal', C.red, 0.12, 0.12, 0.04, -w / 2 + 0.8, 0.5, d / 2 + 0.45, 14, [HP, 0, 0]);
  D.solid(-w / 2 - 0.1, w / 2 + 0.1, -d / 2 - 0.1, d / 2 + 0.6, 0.15 + h, 'metal', CELL.WALL, 'water tank');
}
/**
 * An air handling unit len long (along local x): panelled casing, access doors, the fan section, and its duct rising
 * to ductH (under the pipe headers) then running back (local -z) for back metres to the facade louvre.
 */
function airHandler(D, len, ductH, back) {
  const w = 1.9, h = 2.2;
  D.box('satin', C.concrete, len, 0.12, w, 0, 0.06, 0);
  D.box('satin', '#c4c8c4', len, h, w, 0, 0.12 + h / 2, 0);
  for (let x = -len / 2 + 1.2; x < len / 2; x += 1.2) D.box('satin', '#9aa09c', 0.04, h, w + 0.02, x, 0.12 + h / 2, 0);
  for (let i = 0; i < 3; i++) {
    const x = -len / 2 + 0.9 + i * 1.9;
    D.box('satin', '#b2b7b2', 0.8, 1.8, 0.02, x, 1.1, w / 2 + 0.01);
    for (const y of [0.6, 1.6]) D.box('metal', C.black, 0.04, 0.12, 0.05, x + 0.32, y, w / 2 + 0.04);
    D.box('matte', C.paper, 0.2, 0.12, 0.004, x - 0.15, 1.6, w / 2 + 0.022);
  }
  D.box('satin', '#2a2d30', 1.0, 1.0, 0.02, len / 2 - 0.9, 1.2, w / 2 + 0.01);
  for (let k = 0; k < 8; k++) D.box('metal', '#55595c', 0.9, 0.03, 0.03, len / 2 - 0.9, 0.78 + k * 0.12, w / 2 + 0.025);
  const top = 0.12 + h, dx = len / 2 - 0.9, dd = 0.9;
  D.box('metal', '#a9afb3', 1.1, ductH - top, dd, dx, top + (ductH - top) / 2, -0.2);
  D.box('metal', '#8c9296', 1.2, 0.06, dd + 0.1, dx, top + 0.03, -0.2);
  const run = back + w / 2 - 0.2;
  D.box('metal', '#a9afb3', 1.1, 0.6, run, dx, ductH - 0.3, -0.2 - run / 2);
  for (let z = -0.6; z > -0.2 - run; z -= 0.8) D.box('metal', '#8c9296', 1.16, 0.66, 0.04, dx, ductH - 0.3, z);
  D.box('metal', '#55595c', 1.0, 0.5, 0.02, dx, ductH - 0.3, -0.2 - run + 0.01);
  D.solid(-len / 2, len / 2, -w / 2, w / 2, ductH, 'metal', CELL.WALL, 'air handler');
}
/** The sprinkler system's fire pumps: a skid with two pump sets and the controller between them. */
function firePumps(D) {
  D.box('satin', C.concrete, 3.2, 0.15, 1.2, 0, 0.075, 0);
  for (const s of [-1, 1]) {
    const x = s * 0.95;
    D.cyl('gloss', C.red, 0.26, 0.26, 0.62, x - s * 0.25, 0.6, 0, 16, [0, 0, HP]);
    D.cyl('gloss', '#8a1a14', 0.3, 0.3, 0.08, x - s * 0.58, 0.6, 0, 16, [0, 0, HP]);
    D.rbox('gloss', C.red, 0.5, 0.5, 0.5, 0.06, x + s * 0.3, 0.55, 0);
    D.cyl('metal', C.red, 0.1, 0.1, 1.5, x + s * 0.3, 1.5, 0, 12);
    D.cyl('metal', '#8a1a14', 0.16, 0.16, 0.06, x + s * 0.3, 1.1, 0, 12);
  }
  D.box('satin', '#d8d9d6', 0.7, 1.7, 0.4, 0, 1.0, -0.2);
  D.box('glow', lit('#38e07a', 1.6), 0.06, 0.06, 0.004, -0.15, 1.6, 0.003); D.box('glow', lit('#ff4a3a', 1.2), 0.06, 0.06, 0.004, 0, 1.6, 0.003); D.box('glow', lit('#ffd24a', 1.2), 0.06, 0.06, 0.004, 0.15, 1.6, 0.003);
  D.box('matte', C.paper, 0.4, 0.3, 0.004, 0, 1.25, 0.002);
  D.solid(-1.6, 1.6, -0.6, 0.6, 1.85, 'metal', CELL.WALL, 'fire pumps');
}
/** The house transformer in a mesh cage: tank with cooling fins, bushings, the danger sign on the cage door. */
function transformer(D, signs) {
  const w = 1.6, d = 2.6, h = 2.1;
  D.box('satin', '#5a6b5a', 1.1, 1.5, 1.6, 0, 0.75, 0);
  for (let k = 0; k < 9; k++) for (const s of [-1, 1]) D.box('satin', '#4c5c4c', 0.22, 1.25, 0.03, s * 0.66, 0.7, -0.7 + k * 0.175);
  for (let k = 0; k < 3; k++) { D.cyl('gloss', '#7a3a24', 0.05, 0.07, 0.3, -0.3 + k * 0.3, 1.65, -0.5, 10); D.cyl('gloss', '#e8e4da', 0.04, 0.06, 0.25, -0.3 + k * 0.3, 1.65, 0.5, 10); }
  // the cage: posts, rails and see-through mesh panels
  for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) D.box('metal', '#e0b51e', 0.05, h, 0.05, x, h / 2, z);
  for (const y of [0.1, h - 0.02]) { D.box('metal', '#e0b51e', w, 0.04, 0.04, 0, y, d / 2); D.box('metal', '#e0b51e', w, 0.04, 0.04, 0, y, -d / 2); D.box('metal', '#e0b51e', 0.04, 0.04, d, w / 2, y, 0); D.box('metal', '#e0b51e', 0.04, 0.04, d, -w / 2, y, 0); }
  for (let x = -w / 2 + 0.1; x < w / 2; x += 0.1) for (const z of [-d / 2, d / 2]) D.box('metal', '#6a6d70', 0.008, h - 0.12, 0.008, x, h / 2 + 0.04, z);
  for (let z = -d / 2 + 0.1; z < d / 2; z += 0.1) for (const x of [-w / 2, w / 2]) D.box('metal', '#6a6d70', 0.008, h - 0.12, 0.008, x, h / 2 + 0.04, z);
  if (signs) sub(D, 0, d / 2 + 0.03, 0, (E) => picture(E, CELLS.volts, 0.4, 0.4, 1.45, { frame: '#e0b51e' }));
  D.solid(-w / 2 - 0.03, w / 2 + 0.03, -d / 2 - 0.03, d / 2 + 0.05, h, 'metal', CELL.WALL, 'transformer');
}
/** A row of n UPS / battery cabinets: black, grilles, lit status panels. */
function upsCabinets(D, n) {
  const cw = 0.6, w = n * cw, h = 2.0, d = 0.8;
  D.box('satin', '#1d1f22', w, h, d, 0, h / 2, 0);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + cw * (i + 0.5);
    D.box('satin', '#2a2d31', cw - 0.03, h - 0.06, 0.01, x, h / 2, d / 2 + 0.004);
    for (let k = 0; k < 10; k++) D.box('satin', '#121315', cw - 0.12, 0.02, 0.006, x, 0.3 + k * 0.06, d / 2 + 0.012);
    if (i % 2 === 0) { D.box('glow', lit('#7fd0ff', 1.2), 0.22, 0.12, 0.004, x, 1.55, d / 2 + 0.012); D.box('glow', lit('#38e07a', 1.6), 0.03, 0.03, 0.004, x - 0.2, 1.75, d / 2 + 0.012); }
    else D.box('glow', lit('#38e07a', 1.6), 0.03, 0.03, 0.004, x - 0.2, 1.75, d / 2 + 0.012);
  }
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'metal', CELL.WALL, 'UPS');
}
/** The engineers' desk (user at +z): steel desk, two monitors (the BMS and a log), keyboard, phone, binders, a chair. */
function engineersDesk(D, rng) {
  const w = 1.8, d = 0.8, top = 0.74;
  D.rbox('satin', '#c9ccc9', w, 0.035, d, 0.01, 0, top - 0.018, 0);
  for (const s of [-1, 1]) D.box('satin', '#7c8288', 0.04, top - 0.04, d - 0.06, s * (w / 2 - 0.04), (top - 0.04) / 2, 0);
  D.box('satin', '#7c8288', w - 0.1, 0.4, 0.02, 0, 0.45, -d / 2 + 0.04);
  for (const [x, cell, glow] of [[-0.35, CELLS.bms, null], [0.35, null, '#0a2a18']]) {
    D.box('satin', C.black, 0.2, 0.015, 0.16, x, top + 0.008, -0.2); D.box('satin', C.black, 0.04, 0.22, 0.04, x, top + 0.12, -0.22);
    D.rbox('satin', C.black, 0.6, 0.36, 0.03, 0.008, x, top + 0.4, -0.2, [0, -Math.sign(x) * 0.12, 0]);
    if (cell !== null) D.geo('art', xform(artPlane(cell, 0.56, 0.32), { pos: [x + Math.sign(x) * 0.002, top + 0.4, -0.183], rot: [0, -Math.sign(x) * 0.12, 0] }));
    else D.box('glow', lit('#38e07a', 0.8), 0.56, 0.32, 0.002, x, top + 0.4, -0.184, [0, -Math.sign(x) * 0.12, 0]);
  }
  D.box('satin', C.black, 0.44, 0.02, 0.14, 0, top + 0.01, 0.1); D.box('satin', C.black, 0.06, 0.02, 0.1, 0.32, top + 0.01, 0.1);
  D.box('satin', '#2a2d31', 0.2, 0.06, 0.2, -0.7, top + 0.03, 0.05);
  for (let k = 0; k < 4; k++) D.box('satin', pick(rng, ['#1f3d8a', '#b3241c', '#2c6e3f', '#e0b51e']), 0.06, 0.3, 0.26, 0.62 + k * 0.065, top + 0.15, -0.22);
  mug(D, -0.5, top, 0.25, '#e0b51e');
  sub(D, 0, 0.6, PI, (E) => officeChair(E, { colour: '#2a2d31' }));
  D.solid(-w / 2, w / 2, -d / 2, d / 2, top + 0.6, 'metal', CELL.LOW, 'engineers desk');
}
/** A hose reel on a post. */
function hoseReel(D) {
  D.box('metal', C.red, 0.08, 1.4, 0.08, 0, 0.7, -0.1);
  D.geo('gloss', xform(new THREE.TorusGeometry(0.24, 0.07, 8, 20), { pos: [0, 1.2, 0.02] }), C.red);
  D.cyl('metal', C.steel, 0.06, 0.06, 0.12, 0, 1.2, 0.02, 10, [HP, 0, 0]);
  D.cyl('satin', C.black, 0.02, 0.02, 0.2, 0.2, 0.95, 0.06, 6, [0, 0, 0.4]);
  D.solid(-0.32, 0.32, -0.15, 0.15, 1.5, 'metal', CELL.LOW, 'hose reel');
}
/** An aluminium step ladder, standing open. */
function stepladder(D) {
  const h = 1.6;
  for (const s of [-1, 1]) for (const f of [-1, 1]) D.box('metal', '#c9ced2', 0.05, h, 0.025, s * 0.22, h / 2 - 0.02, f * 0.22, [f * -0.14, 0, 0]);
  for (let k = 1; k < 5; k++) D.box('metal', '#aeb4b9', 0.42, 0.025, 0.09, 0, k * 0.32, 0.22 - k * 0.045);
  D.box('satin', C.orange, 0.48, 0.05, 0.16, 0, h - 0.02, 0);
  D.solid(-0.27, 0.27, -0.3, 0.3, h, 'metal', CELL.LOW, 'stepladder');
}
/** A hard hat at local (x, y, z). */
function hardHat(D, x, y, z, col) { D.geo('gloss', xform(new THREE.SphereGeometry(0.13, 12, 6, 0, PI * 2, 0, PI / 2), { pos: [x, y, z], scale: [1, 0.85, 1.12] }), col); D.cyl('gloss', col, 0.15, 0.15, 0.01, x, y + 0.005, z + 0.02, 14); }

// ---------------------------------------------------------------- the data floor's kit
/** A computer-room air conditioner: cream cabinet, louvred front, the controller's lit display. */
function crac(D, w = 2.0) {
  const h = 1.95, d = 0.88;
  D.box('satin', '#e2e0d8', w, h, d, 0, h / 2, 0);
  for (let i = 0; i < 3; i++) { const x = -w / 2 + w / 3 * (i + 0.5); D.box('satin', '#cfcdc4', w / 3 - 0.04, h - 0.1, 0.01, x, h / 2, d / 2 + 0.005); for (let k = 0; k < 14; k++) D.box('satin', '#a9a79f', w / 3 - 0.16, 0.025, 0.012, x, 0.2 + k * 0.1, d / 2 + 0.012); }
  D.box('satin', '#2a2d31', 0.3, 0.2, 0.01, -w / 2 + w / 6, 1.65, d / 2 + 0.014);
  D.box('glow', lit('#7fd0ff', 1.2), 0.24, 0.12, 0.004, -w / 2 + w / 6, 1.66, d / 2 + 0.02);
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'metal', CELL.WALL, 'CRAC');
}
/** The gas suppression bank: n red cylinders in a rack, the manifold over them, the warning sign. */
function gasBank(D, n) {
  const w = n * 0.34 + 0.1, h = 1.9, d = 0.42;
  for (const sx of [-1, 1]) D.box('metal', C.steel, 0.05, h, 0.05, sx * w / 2, h / 2, -d / 2 + 0.03);
  for (const y of [0.5, 1.2]) D.box('metal', C.steel, w, 0.05, 0.04, 0, y, d / 2 - 0.04);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.22 + i * 0.34;
    D.cyl('gloss', C.red, 0.14, 0.14, 1.4, x, 0.72, 0, 16); D.sph('gloss', C.red, 0.14, x, 1.42, 0, 1, 0.7, 1, 14, 5);
    D.cyl('metal', C.brass, 0.04, 0.04, 0.14, x, 1.58, 0, 8); D.cyl('metal', C.steel, 0.015, 0.015, 0.22, x, 1.72, 0, 6);
    D.box('matte', C.paper, 0.12, 0.2, 0.004, x, 0.9, 0.141);
  }
  D.cyl('metal', C.steel, 0.04, 0.04, w, 0, 1.84, 0, 10, [0, 0, HP]);
  D.solid(-w / 2 - 0.03, w / 2 + 0.03, -d / 2, d / 2, h, 'metal', CELL.WALL, 'gas bank');
}
/** A crash cart: a trolley with a monitor and keyboard on top and a spare on the shelf. */
function crashCart(D) {
  D.box('metal', C.steel, 0.6, 0.03, 0.45, 0, 0.9, 0); D.box('metal', C.steel, 0.6, 0.03, 0.45, 0, 0.25, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { D.box('metal', C.steel, 0.03, 0.9, 0.03, sx * 0.28, 0.5, sz * 0.2); D.sph('gloss', C.black, 0.04, sx * 0.28, 0.04, sz * 0.2, 1, 1, 1, 6, 4); }
  D.rbox('satin', C.black, 0.48, 0.3, 0.03, 0.01, 0, 1.15, -0.12, [-0.1, 0, 0]); D.box('glow', lit('#38e07a', 0.7), 0.44, 0.26, 0.002, 0, 1.15, -0.103, [-0.1, 0, 0]);
  D.box('satin', C.black, 0.42, 0.02, 0.14, 0, 0.925, 0.1);
  D.box('satin', '#e8e4da', 0.5, 0.12, 0.4, 0, 0.33, 0);
  D.solid(-0.32, 0.32, -0.25, 0.25, 1.3, 'metal', CELL.LOW, 'crash cart');
}
/** A cable drum on its side with cable wound on it. */
function cableReel(D) {
  for (const s of [-1, 1]) D.cyl('wood', '#b89a6a', 0.5, 0.5, 0.05, s * 0.3, 0.5, 0, 18, [0, 0, HP]);
  D.cyl('satin', '#1d4f9a', 0.36, 0.36, 0.55, 0, 0.5, 0, 18, [0, 0, HP]);
  D.solid(-0.35, 0.35, -0.5, 0.5, 1.0, 'plastic', CELL.LOW, 'cable reel');
}
/** A bank of n steel lockers (0.4 wide each): vents, handles, name cards. */
function lockers(D, n, rng) {
  const lw = 0.4, w = n * lw, h = 1.85, d = 0.5;
  D.box('satin', '#5a6470', w, h, d, 0, h / 2, 0);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + lw * (i + 0.5);
    D.box('satin', '#6b7683', lw - 0.02, h - 0.12, 0.01, x, h / 2 + 0.03, d / 2 + 0.004);
    for (let k = 0; k < 4; k++) D.box('satin', '#3e4650', lw - 0.14, 0.012, 0.006, x, h - 0.22 - k * 0.04, d / 2 + 0.01);
    D.box('metal', C.chrome, 0.02, 0.12, 0.03, x + lw / 2 - 0.06, 1.05, d / 2 + 0.02);
    D.box('matte', C.paper, 0.12, 0.05, 0.004, x, 1.35, d / 2 + 0.011);
    if (rng() < 0.25) D.box('matte', pick(rng, ['#e8c43a', '#9be3ff', '#ff9fb2']), 0.08, 0.08, 0.003, x - 0.08, 1.5, d / 2 + 0.012);
  }
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'metal', CELL.WALL, 'lockers');
}

// ---------------------------------------------------------------- the kitchen's kit
/** The cook line on a counter top: n burner grates in pairs with pans and pots, along local x, at height y. */
function burners(D, len, y, rng) {
  D.box('metal', '#2a2d30', len - 0.1, 0.02, 1.7, 0, y + 0.01, 0);
  for (let x = -len / 2 + 0.4; x < len / 2 - 0.3; x += 0.6) for (const z of [-0.4, 0.4]) {
    D.geo('metal', xform(new THREE.TorusGeometry(0.11, 0.012, 4, 14), { pos: [x, y + 0.035, z], rot: [HP, 0, 0] }), '#111214');
    for (let k = 0; k < 4; k++) D.box('metal', '#111214', 0.3, 0.02, 0.02, x, y + 0.04, z, [0, k * PI / 4, 0]);
    const r = rng();
    if (r < 0.35) { D.cyl('metal', '#b8bec4', 0.16, 0.15, 0.26, x, y + 0.18, z, 16); D.cyl('metal', '#9aa0a6', 0.165, 0.165, 0.015, x, y + 0.31, z, 16); }
    else if (r < 0.65) { D.cyl('metal', '#2a2d30', 0.14, 0.12, 0.05, x, y + 0.07, z, 16); D.box('metal', '#2a2d30', 0.03, 0.02, 0.28, x, y + 0.08, z + Math.sign(z) * 0.25); }
    else if (r < 0.8) { D.cyl('metal', '#c9ced2', 0.12, 0.1, 0.12, x, y + 0.1, z, 14); D.box('metal', C.black, 0.03, 0.02, 0.2, x, y + 0.13, z + Math.sign(z) * 0.2); }
  }
  D.box('metal', '#9aa0a6', len - 0.1, 0.12, 0.12, 0, y + 0.06, 0);
}
/** The front of a stainless cook line or prep counter (len along local x, face +z): oven doors or drawers and cupboards. */
function counterFront(D, len, h, kind) {
  const n = Math.max(1, Math.round(len / (kind === 'ovens' ? 0.9 : 0.6)));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * len / n, cw = len / n - 0.04;
    if (kind === 'ovens') {
      D.box('metal', '#c9ced2', cw, h - 0.25, 0.012, x, 0.12 + (h - 0.25) / 2, 0.006);
      D.box('gloss', '#1a1c1e', cw * 0.6, 0.28, 0.006, x, 0.48, 0.014);
      D.box('metal', C.chrome, cw * 0.7, 0.025, 0.04, x, h - 0.2, 0.03);
      for (let k = 0; k < 3; k++) D.cyl('satin', C.black, 0.02, 0.02, 0.03, x - 0.15 + k * 0.15, h - 0.08, 0.016, 8, [HP, 0, 0]);
    } else {
      D.box('metal', '#c9ced2', cw, 0.18, 0.012, x, h - 0.14, 0.006); D.box('metal', C.chrome, 0.2, 0.015, 0.025, x, h - 0.14, 0.02);
      D.box('metal', '#c9ced2', cw, h - 0.4, 0.012, x, 0.12 + (h - 0.4) / 2, 0.006); D.box('metal', C.chrome, 0.015, 0.2, 0.025, x + cw / 2 - 0.06, h - 0.45, 0.02);
    }
  }
  D.box('satin', '#2a2d30', len, 0.1, 0.02, 0, 0.05, 0.005);
}
/** A canopy hood over the cook line (len along local x, 2.2 wide) at height y, on rods to the ceiling at top. */
function hood(D, len, y, top) {
  D.box('metal', '#b8bec4', len, 0.5, 2.2, 0, y + 0.25, 0);
  D.box('metal', '#8c9296', len - 0.1, 0.02, 2.1, 0, y + 0.01, 0);
  for (let x = -len / 2 + 0.5; x < len / 2 - 0.3; x += 0.5) for (const z of [-0.6, 0.6]) D.box('metal', '#6b7176', 0.46, 0.01, 0.5, x, y - 0.001, z);
  D.box('glow', lit('#fff3d8', 1.6), len - 0.4, 0.01, 0.08, 0, y - 0.004, 0);
  for (const x of [-len / 2 + 0.3, len / 2 - 0.3]) for (const z of [-0.9, 0.9]) D.cyl('metal', C.steel, 0.01, 0.01, top - y - 0.5, x, (top + y + 0.5) / 2, z, 5);
  D.box('metal', '#a9afb3', 0.8, top - y - 0.5, 0.6, 0, (top + y + 0.5) / 2, 0);
}
/** The pass on the island: two posts and a heated gantry with lamps, a ticket rail, plates waiting under it. */
function passGantry(D, len, y, rng) {
  for (const s of [-1, 1]) D.box('metal', C.steel, 0.05, 0.75, 0.05, s * (len / 2 - 0.1), y + 0.375, 0);
  D.box('metal', '#b8bec4', len, 0.06, 0.45, 0, y + 0.76, 0);
  for (let x = -len / 2 + 0.4; x < len / 2 - 0.3; x += 0.55) D.box('glow', lit('#ff8a3a', 1.7), 0.4, 0.012, 0.08, x, y + 0.725, 0);
  D.box('metal', C.chrome, len - 0.3, 0.02, 0.03, 0, y + 0.68, 0.24);
  for (let x = -len / 2 + 0.3; x < len / 2 - 0.2; x += 0.3) if (rng() < 0.6) D.box('matte', C.paper, 0.08, 0.14, 0.003, x, y + 0.6, 0.26);
  for (let x = -len / 2 + 0.35; x < len / 2 - 0.25; x += 0.42) { D.cyl('gloss', C.ceramic, 0.14, 0.1, 0.02, x, y + 0.01, 0.4 * (rng() < 0.5 ? 1 : -1) * 0.5, 18); }
}
/** Wall shelving (len along local x, 0.35 deep) at two heights with stock: tins, jars, bags and stacked trays. */
function stockShelves(D, len, ys, rng) {
  for (const y of ys) {
    D.box('metal', '#b8bec4', len, 0.025, 0.35, 0, y, 0);
    for (let x = -len / 2 + 0.6; x < len / 2; x += 1.2) D.box('metal', '#8c9296', 0.03, 0.2, 0.3, x, y - 0.11, -0.02);
    let x = -len / 2 + 0.06;
    while (x < len / 2 - 0.2) {
      const k = rng(), w = 0.08 + rng() * 0.22;
      if (k < 0.35) { const n = 1 + Math.floor(rng() * 3); for (let i = 0; i < n; i++) D.cyl('metal', pick(rng, ['#c9ced2', '#b3241c', '#2c6e3f', '#e0b51e']), 0.05, 0.05, 0.12, x + 0.05 + i * 0.11, y + 0.07, 0, 10); x += n * 0.11; }
      else if (k < 0.6) { D.cyl('gloss', pick(rng, ['#e8e1d0', '#c9a01c', '#7a2a24']), 0.045, 0.045, 0.16, x + 0.05, y + 0.09, 0.05, 10); x += 0.11; }
      else if (k < 0.85) { D.rbox('matte', pick(rng, [C.paper, '#e8d8b0', '#c9b89a']), w, 0.22, 0.24, 0.03, x + w / 2, y + 0.12, 0); x += w + 0.02; }
      else { for (let i = 0; i < 4; i++) D.box('metal', '#c9ced2', 0.3, 0.02, 0.28, x + 0.15, y + 0.025 + i * 0.025, 0); x += 0.34; }
    }
  }
}

// ---------------------------------------------------------------- more furniture
/** A rectangular table w x d (h 0.74): a top (wood or stone) on two slab legs or four. */
function table(D, w, d, o = {}) {
  const h = o.h || 0.74, top = o.top || C.walnut, leg = o.leg || C.black;
  if (o.stone) D.rbox('gloss', o.stone, w, 0.05, d, 0.012, 0, h - 0.025, 0); else D.rbox('wood', top, w, 0.05, d, 0.012, 0, h - 0.025, 0);
  if (o.slab) for (const s of [-1, 1]) { D.box('metal', leg, 0.08, h - 0.05, d * 0.6, s * (w / 2 - 0.45), (h - 0.05) / 2, 0); D.box('metal', leg, 0.12, 0.02, d * 0.75, s * (w / 2 - 0.45), 0.01, 0); }
  else for (const sx of [-1, 1]) for (const sz of [-1, 1]) D.box(o.woodLegs ? 'wood' : 'metal', o.woodLegs ? top : leg, 0.05, h - 0.05, 0.05, sx * (w / 2 - 0.08), (h - 0.05) / 2, sz * (d / 2 - 0.08));
  if (!o.noSolid) D.solid(-w / 2, w / 2, -d / 2, d / 2, h, 'plastic', CELL.LOW, o.name || 'table');
}
/** A round table r on a pedestal. */
function roundTable(D, r, o = {}) {
  const h = o.h || 0.74;
  if (o.stone) D.cyl('gloss', o.stone, r, r, 0.04, 0, h - 0.02, 0, 28); else D.cyl('wood', o.top || C.oak, r, r, 0.04, 0, h - 0.02, 0, 28);
  D.cyl('metal', o.leg || C.black, 0.05, 0.05, h - 0.06, 0, (h - 0.04) / 2, 0, 10);
  D.cyl('metal', o.leg || C.black, r * 0.55, r * 0.6, 0.03, 0, 0.015, 0, 20);
  if (!o.noSolid) D.solid(-r, r, -r, r, h, 'plastic', CELL.LOW, 'round table');
}
/** A linear pendant (len along local x) hung at y from the ceiling at top. */
function linearPendant(D, len, y, top) {
  for (const s of [-1, 1]) D.cyl('metal', C.black, 0.003, 0.003, top - y, s * (len / 2 - 0.15), (top + y) / 2, 0, 4);
  D.box('metal', C.black, len, 0.05, 0.09, 0, y, 0);
  D.box('glow', lit('#fff1dc', 1.0), len - 0.04, 0.006, 0.07, 0, y - 0.027, 0);
}
/** An easel holding a drawing (atlas cell), its face towards +z. */
function easel(D, cell) {
  for (const s of [-1, 1]) D.box('wood', C.ash, 0.035, 1.75, 0.03, s * 0.32, 0.86, 0.05, [-0.12, 0, s * -0.08]);
  D.box('wood', C.ash, 0.03, 1.7, 0.03, 0, 0.84, -0.18, [0.2, 0, 0]);
  D.box('wood', C.ash, 0.8, 0.04, 0.08, 0, 0.82, 0.12);
  D.box('matte', C.white, 0.74, 0.74, 0.02, 0, 1.21, 0.09, [-0.12, 0, 0]);
  D.geo('art', xform(artPlane(cell, 0.7, 0.7), { pos: [0, 1.21, 0.101], rot: [-0.12, 0, 0] }));
  D.solid(-0.38, 0.38, -0.25, 0.2, 1.8, 'plastic', CELL.LOW, 'easel');
}
/** An architect's plan chest (wide shallow drawers) with rolled drawings on it. */
function planChest(D, w, rng) {
  const d = 0.8, h = 0.9;
  D.box('wood', C.ash, w, h - 0.08, d, 0, 0.08 + (h - 0.08) / 2, 0); D.box('satin', C.black, w - 0.06, 0.08, d - 0.06, 0, 0.04, 0);
  for (let i = 0; i < 6; i++) { const y = 0.14 + i * 0.125; D.box('satin', '#b8a07c', w - 0.04, 0.004, 0.004, 0, y + 0.06, d / 2 + 0.002); D.box('metal', C.brass, 0.18, 0.015, 0.02, 0, y, d / 2 + 0.01); }
  for (let k = 0; k < 5; k++) D.cyl('matte', pick(rng, [C.paper, '#dfe8f0', '#efe3c8']), 0.04, 0.04, 0.6 + rng() * 0.3, -w / 2 + 0.3 + k * 0.22, h + 0.04, (rng() - 0.5) * 0.3, 10, [0, (rng() - 0.5) * 0.6, HP]);
  D.solid(-w / 2, w / 2, -d / 2, d / 2, h + 0.1, 'plastic', CELL.LOW, 'plan chest');
}
/** A padded bench w long. */
function bench(D, w, o = {}) {
  D.rbox('matte', o.colour || C.cream, w, 0.12, 0.45, 0.03, 0, 0.42, 0);
  for (const s of [-1, 1]) D.box('metal', o.frame || C.chrome, 0.04, 0.36, 0.4, s * (w / 2 - 0.1), 0.18, 0);
  D.solid(-w / 2, w / 2, -0.23, 0.23, 0.48, 'fabric', CELL.LOW, 'bench');
}
/** A high table with two stools, for standing meetings. */
function highTable(D, w, rng) {
  D.rbox('wood', C.oak, w, 0.04, 0.6, 0.01, 0, 1.03, 0);
  for (const s of [-1, 1]) D.box('metal', C.black, 0.06, 1.0, 0.5, s * (w / 2 - 0.08), 0.5, 0);
  D.solid(-w / 2, w / 2, -0.3, 0.3, 1.05, 'plastic', CELL.LOW, 'high table');
  for (const s of [-1, 1]) sub(D, s * 0.25, 0.55, 0, (E) => stool(E, { colour: C.black }));
}
/** A globe on a wooden stand (a drinks globe, lid shut). */
function globeBar(D) {
  for (let k = 0; k < 4; k++) { const a = k * HP + PI / 4; D.box('wood', C.walnut, 0.04, 0.62, 0.04, Math.sin(a) * 0.22, 0.31, Math.cos(a) * 0.22, [Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25]); }
  D.geo('metal', xform(new THREE.TorusGeometry(0.38, 0.012, 4, 28), { pos: [0, 0.86, 0], rot: [HP, 0, 0] }), C.brass);
  D.sph('satin', '#a88a5a', 0.33, 0, 0.86, 0, 1, 1, 1, 20, 14);
  D.geo('metal', xform(new THREE.TorusGeometry(0.35, 0.01, 4, 28), { pos: [0, 0.86, 0], rot: [0, 0, 0.4] }), C.brass);
  D.solid(-0.38, 0.38, -0.38, 0.38, 1.2, 'plastic', CELL.LOW, 'globe');
}
/** A coat stand with a coat and an umbrella. */
function coatStand(D) {
  D.cyl('metal', C.black, 0.025, 0.025, 1.8, 0, 0.9, 0, 8); D.cyl('metal', C.black, 0.2, 0.22, 0.03, 0, 0.015, 0, 14);
  for (let k = 0; k < 4; k++) D.box('metal', C.black, 0.02, 0.02, 0.2, Math.sin(k * HP) * 0.08, 1.72, Math.cos(k * HP) * 0.08, [0.6, k * HP, 0]);
  D.rbox('matte', C.navy, 0.42, 0.9, 0.16, 0.06, 0, 1.25, 0.13);
  D.cyl('matte', C.black, 0.012, 0.05, 0.85, 0.2, 0.43, -0.1, 8, [0, 0, 0.12]);
  D.solid(-0.22, 0.22, -0.22, 0.22, 1.8, 'plastic', CELL.LOW, 'coat stand');
}
/** Bottles and glasses on a surface at y (a bar top): n bottles, a row of tumblers, an ice bucket. */
function barTop(D, w, y, rng, champagne) {
  for (let i = 0; i < 6; i++) {
    const x = -w / 2 + 0.15 + i * (w - 0.3) / 5;
    const col = champagne ? '#1f3a24' : pick(rng, ['#6b3a14', '#2a4a2a', '#c9d6dc', '#4a1a14', '#9a6a1a']);
    D.cyl('gloss', col, 0.038, 0.038, 0.24, x, y + 0.12, -0.08, 10); D.cyl('gloss', col, 0.012, 0.036, 0.1, x, y + 0.29, -0.08, 10);
    D.cyl('gloss', champagne ? C.gold : C.black, 0.014, 0.014, 0.03, x, y + 0.355, -0.08, 8);
  }
  for (let i = 0; i < 6; i++) D.cyl('glass', null, champagne ? 0.03 : 0.04, champagne ? 0.012 : 0.035, champagne ? 0.16 : 0.09, -w / 2 + 0.2 + i * 0.14, y + (champagne ? 0.08 : 0.045), 0.1, 10);
  D.cyl('metal', C.chrome, 0.11, 0.09, 0.22, w / 2 - 0.25, y + 0.11, 0.05, 16);
  if (champagne) D.cyl('gloss', '#1f3a24', 0.035, 0.035, 0.3, w / 2 - 0.25, y + 0.25, 0.05, 10, [0.3, 0, 0]);
}
/** A candelabra (three arms, glowing flames) at local (x, y, z). */
function candelabra(D, x, y, z) {
  D.cyl('metal', C.brass, 0.07, 0.08, 0.02, x, y + 0.01, z, 12); D.cyl('metal', C.brass, 0.012, 0.012, 0.3, x, y + 0.16, z, 6);
  D.box('metal', C.brass, 0.3, 0.012, 0.012, x, y + 0.28, z);
  for (const dx of [-0.15, 0, 0.15]) { D.cyl('matte', C.cream, 0.012, 0.012, 0.14, x + dx, y + 0.36 + (dx ? 0 : 0.04), z, 6); D.sph('glow', lit('#ffb24a', 2.4), 0.012, x + dx, y + 0.45 + (dx ? 0 : 0.04), z, 1, 2, 1, 6, 4); }
}
/** A place setting at local (x, y, z) facing +z: plate, cutlery, two glasses, a napkin. */
function placeSetting(D, x, y, z, yaw) {
  const s = Math.sin(yaw), c = Math.cos(yaw), p = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  let [px, pz] = p(0, 0); D.cyl('gloss', C.ceramic, 0.13, 0.11, 0.015, px, y + 0.008, pz, 18);
  [px, pz] = p(0, 0); D.box('matte', C.cream, 0.1, 0.012, 0.1, px, y + 0.022, pz, [0, yaw + PI / 4, 0]);
  for (const lx of [-0.17, 0.17]) { [px, pz] = p(lx, 0); D.box('metal', C.chrome, 0.015, 0.006, 0.2, px, y + 0.003, pz, [0, yaw, 0]); }
  [px, pz] = p(0.12, -0.18); D.cyl('glass', null, 0.035, 0.01, 0.15, px, y + 0.075, pz, 10);
  [px, pz] = p(0.2, -0.13); D.cyl('glass', null, 0.025, 0.01, 0.17, px, y + 0.085, pz, 10);
}
/** A low wall-side planter box w long with a row of clipped shrubs. */
function planterBox(D, w, rng) {
  D.box('satin', C.charcoal, w, 0.55, 0.45, 0, 0.275, 0); D.box('matte', '#2b1f17', w - 0.06, 0.02, 0.39, 0, 0.54, 0);
  for (let x = -w / 2 + 0.25; x < w / 2 - 0.15; x += 0.32) D.geo('leaf', xform(new THREE.IcosahedronGeometry(0.2 + rng() * 0.05, 0), { pos: [x, 0.72, (rng() - 0.5) * 0.08], scale: [1, 0.85, 0.9] }), pick(rng, LEAVES));
  D.solid(-w / 2, w / 2, -0.23, 0.23, 0.9, 'plastic', CELL.LOW, 'planter');
}

// ---------------------------------------------------------------- floor 62: the executive floor
/** On one open-plan desk (local frame of the instanced desk: the sitter at -z): its task chair and the clutter on it. */
function deskSet(D, rng, i) {
  const y = 0.75;
  D.box('satin', '#2a2d31', 0.44, 0.018, 0.14, 0, y + 0.009, -0.12, [0, (rng() - 0.5) * 0.1, 0]);
  D.box('satin', '#2a2d31', 0.06, 0.02, 0.1, 0.32, y + 0.01, -0.13);
  D.box('satin', '#bfc4c8', 0.32, 0.55, 0.52, 0.58, 0.3, -0.02);                               // the drawer pedestal
  for (const yy of [0.2, 0.38, 0.5]) D.box('metal', C.chrome, 0.12, 0.012, 0.015, 0.58, yy, -0.285);
  const k = i % 6;
  if (k === 0 || k === 3) mug(D, -0.45, y, -0.15, pick(rng, [C.ceramic, C.navy, C.red, '#e0b51e']));
  if (k === 1) { D.cyl('satin', C.white, 0.06, 0.05, 0.11, -0.6, y + 0.055, 0.15, 10); for (let n = 0; n < 5; n++) D.geo('leaf', xform(new THREE.CylinderGeometry(0.003, 0.018, 0.2 + rng() * 0.1, 3), { pos: [-0.6 + (rng() - 0.5) * 0.04, y + 0.2, 0.15 + (rng() - 0.5) * 0.04], rot: [(rng() - 0.5) * 0.4, rng() * PI, (rng() - 0.5) * 0.4], scale: [1, 1, 0.4] }), '#3d6a33'); }
  if (k === 2 || k === 5) for (let n = 0; n < 3; n++) D.box('matte', n === 2 ? '#e8d8a0' : C.paper, 0.21, 0.006, 0.3, -0.42 + rng() * 0.04, y + 0.003 + n * 0.006, 0.02, [0, (rng() - 0.5) * 0.3, 0]);
  if (k === 3) { D.box('satin', C.black, 0.18, 0.05, 0.2, -0.62, y + 0.025, 0.12); D.box('satin', C.black, 0.05, 0.03, 0.18, -0.62, y + 0.06, 0.12, [0, 0, 0.3]); }
  if (k === 4) { D.cyl('metal', C.black, 0.07, 0.08, 0.02, -0.62, y + 0.01, 0.18, 12); D.cyl('metal', C.black, 0.008, 0.008, 0.36, -0.62, y + 0.19, 0.18, 6, [0.25, 0, 0]); D.cyl('glow', lit('#fff1dc', 0.9), 0.04, 0.08, 0.1, -0.62, y + 0.38, 0.12, 12); }
  if (k === 5) { D.box('satin', C.black, 0.12, 0.16, 0.012, 0.55, y + 0.08, 0.15, [-0.2, 0.4, 0]); D.box('matte', '#8aa0b4', 0.1, 0.13, 0.002, 0.55, y + 0.08, 0.157, [-0.2, 0.4, 0]); }
  if (k === 0) D.geo('satin', xform(new THREE.TorusGeometry(0.08, 0.018, 6, 14, PI), { pos: [0.5, y + 0.02, 0.15], rot: [HP, 0, 0.6] }), C.black);
  sub(D, 0, -0.55, 0, (E) => officeChair(E, { colour: pick(rng, [C.charcoal, '#3b3f47', C.slate]) }));
}
/** The executive floor's rooms and corners (see the header). exec carries the open-plan desks' placements. */
function furnishExec(space, group, exec) {
  const D = new Dresser(space, 'f62', group), rng = mulberry32(6200), H = LEV.f62.ceil - LEV.f62.floor;
  // -- R0, the boardroom: a long walnut table for eight, leather chairs, a screen at its head, a credenza
  D.at(-15.0, -18.0, 0);
  table(D, 3.4, 1.2, { top: C.walnut, slab: true, name: 'boardroom table' });
  for (const lx of [-1.1, 0, 1.1]) { sub(D, lx, -0.95, 0, (E) => officeChair(E, { colour: C.leather })); sub(D, lx, 0.95, PI, (E) => officeChair(E, { colour: C.leather })); }
  sub(D, 2.25, 0, -HP, (E) => officeChair(E, { colour: C.leather }));
  for (const lx of [-1.1, 0, 1.1]) for (const s of [-1, 1]) { D.box('matte', C.paper, 0.21, 0.01, 0.3, lx, 0.745, s * 0.32); D.cyl('glass', null, 0.035, 0.03, 0.1, lx + 0.22, 0.79, s * 0.36, 10); }
  D.geo('satin', xform(new THREE.CylinderGeometry(0.06, 0.16, 0.05, 3), { pos: [0, 0.765, 0] }), C.black);
  linearPendant(D, 2.6, 2.35, H);
  place(D, -17.3, -18.0, HP, screenStand, 1.65, { tint: '#203a5c' });
  place(D, -16.3, -16.03, PI, credenza, 2.6, { colour: C.walnut, name: 'boardroom credenza' });
  D.at(-16.3, -16.03, PI); barTop(D, 1.6, 0.74, rng, false);
  place(D, -12.65, -19.75, 0, plant, 'tree', 1.1, rng);
  // -- R1, the video-conference room: a round table, four chairs, the screen with its camera bar, a sideboard
  D.at(-8.4, -17.8, 0);
  roundTable(D, 0.65, { top: C.ash });
  for (let k = 0; k < 4; k++) { const a = PI / 4 + k * HP; sub(D, Math.sin(a) * 0.95, Math.cos(a) * 0.95, a + PI, (E) => chair(E, { colour: C.teal })); }
  D.geo('satin', xform(new THREE.CylinderGeometry(0.07, 0.15, 0.05, 3), { pos: [0, 0.765, 0] }), C.black);
  place(D, -8.4, -19.92, 0, screenStand, 1.9, { camera: true, tint: '#1f2f40' });
  place(D, -8.55, -16.03, PI, credenza, 2.2, { colour: C.ash, name: 'sideboard' });
  D.at(-8.55, -16.03, PI); for (let k = 0; k < 4; k++) D.cyl('glass', null, 0.035, 0.03, 0.1, -0.6 + k * 0.12, 0.79, 0.05, 10); D.cyl('glass', null, 0.06, 0.05, 0.25, 0.4, 0.865, 0, 12);
  place(D, -4.62, -19.85, 0, plant, 'snake', 1.0, rng);
  // -- R2, the huddle room: two sofas face to face, a coffee table, the whiteboard, a standing table
  place(D, 7.6, -19.45, 0, sofa, 1.8, { colour: C.ochre, cushions: C.cream, name: 'huddle sofa' });
  place(D, 7.6, -16.55, PI, sofa, 1.8, { colour: C.ochre, cushions: C.teal, name: 'huddle sofa' });
  place(D, 7.6, -18.0, 0, lowTable, 1.0, 0.55, { top: C.oak, name: 'huddle table' });
  D.at(7.6, -18.0, 0); mug(D, -0.2, 0.42, 0.05, C.ceramic); mug(D, 0.25, 0.42, -0.1, C.navy); D.box('matte', C.paper, 0.3, 0.01, 0.21, 0.05, 0.425, 0.08, [0, 0.3, 0]);
  place(D, 9.45, -18.0, -HP, whiteboard, 1.6);
  place(D, 4.95, -19.3, 0, highTable, 1.0, rng);
  // -- R3, the model room: the tower in its case, the plan chest, an easel with the elevation, a bench
  place(D, 15.4, -18.0, 0, towerModel, rng);
  place(D, 13.4, -19.65, 0, planChest, 1.6, rng);
  place(D, 17.05, -18.9, -0.7, easel, CELLS.plan);
  place(D, 15.3, -16.25, PI, bench, 1.4, { colour: C.slate });
  place(D, 17.35, -16.1, 0, plant, 'tree', 1.0, rng);
  // -- the coffee point between R1 and R2: the window counter, the island with its stools, fridge and bins
  D.at(0, -19.75, 0);
  baseUnits(D, 6.0, { front: C.white, top: '#e8e6e0', name: 'coffee counter' });
  coffeeMachine(D, -2.2, 0.94, -0.05); microwave(D, 1.9, 0.94, -0.05); kettle(D, 0.9, 0.94, 0.05);
  D.box('metal', C.steel, 0.5, 0.012, 0.38, -0.5, 0.942, 0); D.box('gloss', '#3a3f44', 0.44, 0.01, 0.32, -0.5, 0.945, 0);
  D.cyl('metal', C.chrome, 0.012, 0.012, 0.28, -0.5, 1.08, -0.2, 6); D.box('metal', C.chrome, 0.02, 0.02, 0.16, -0.5, 1.21, -0.13);
  for (let k = 0; k < 4; k++) mug(D, 2.55 - k * 0.12, 0.94, 0.12, [C.ceramic, C.navy, C.ochre, C.ceramic][k]);
  fruitBowl(D, -1.3, 0.94, 0.0, rng);
  D.at(0, -17.9, PI);
  baseUnits(D, 3.2, { front: C.charcoal, top: '#e8e6e0', noSolid: true });
  D.rbox('wood', C.oak, 3.3, 0.04, 0.45, 0.01, 0, 0.96, -0.52);
  for (const s of [-1, 1]) D.box('metal', C.black, 0.03, 0.2, 0.3, s * 1.4, 0.86, -0.4);
  D.solid(-1.6, 1.6, -0.75, 0.31, 0.98, 'plastic', CELL.LOW, 'island');
  for (const lx of [-1.0, 0, 1.0]) sub(D, lx, -1.05, 0, (E) => stool(E, { colour: C.charcoal }));
  plates(D, 0.6, 0.94, 0.05, 6); fruitBowl(D, -0.6, 0.94, 0.0, rng);
  place(D, 3.35, -18.3, -HP, fridge, 0.75, 1.85, { glow: true });
  place(D, -3.45, -18.0, HP, bins, 3);
  place(D, -3.45, -16.35, HP, waterCooler);
  // -- the breakout lounge north of the core: rug, sofa, armchairs, a table, art on the core wall, the print room
  place(D, 0, -12.3, 0, rug, 4.4, 3.2, C.slate, C.ochre);
  place(D, 0, -13.65, 0, sofa, 2.2, { colour: C.teal, cushions: C.ochre, name: 'breakout sofa' });
  place(D, -1.95, -12.2, HP, armchair, { colour: C.rust });
  place(D, 1.95, -12.2, -HP, armchair, { colour: C.rust });
  place(D, 0, -12.35, 0, lowTable, 1.2, 0.6, { stone: '#d8d4cc', name: 'breakout table' });
  D.at(0, -12.35, 0); D.box('matte', C.paper, 0.24, 0.02, 0.32, -0.3, 0.43, 0.05); D.box('matte', C.navy, 0.24, 0.02, 0.32, -0.28, 0.45, 0.06, [0, 0.2, 0]); D.cyl('gloss', C.terracotta, 0.06, 0.08, 0.2, 0.35, 0.52, 0, 12);
  place(D, -1.5, -13.85, 0, floorLamp, {});
  place(D, -2.6, -8.1, PI, picture, CELLS.warm, 1.6, 1.1, 1.65);
  place(D, 2.6, -8.1, PI, picture, CELLS.blue, 1.6, 1.1, 1.65);
  for (const [x, n] of [[-6.5, 0], [-5.9, 1], [-5.3, 2]]) { D.at(x, -8.46, PI); filing(D, { colour: n === 1 ? '#a9aeb3' : '#b9bec3' }); }
  place(D, 5.6, -8.46, PI, copier);
  D.at(6.55, -8.35, PI); D.box('satin', C.white, 0.5, 0.75, 0.4, 0, 0.375, 0); for (let k = 0; k < 5; k++) D.box('matte', C.paper, 0.3, 0.05, 0.22, 0, 0.78 + k * 0.05, 0, [0, (rng() - 0.5) * 0.2, 0]); D.solid(-0.25, 0.25, -0.2, 0.2, 1.0, 'plastic', CELL.LOW, 'paper stack');
  place(D, -11.0, -14.9, 0, plant, 'leafy', 1.3, rng);
  place(D, 11.0, -14.9, 0, plant, 'leafy', 1.3, rng);
  // -- the core's sides: a water cooler, extinguishers
  place(D, -8.45, -6.8, -HP, waterCooler);
  place(D, -8.3, 6.0, -HP, extinguisher); place(D, 8.3, 6.0, HP, extinguisher);
  // -- along the west and east windows: low credenzas with books and planters between
  for (const s of [-1, 1]) for (const z of [-6.2, 1.8]) {
    D.at(s * 20.2, z, -s * HP);
    credenza(D, 2.4, { colour: C.oak, d: 0.44, h: 0.62, name: 'window credenza' });
    for (let k = 0; k < 8; k++) D.box('satin', pick(rng, BOOKS), 0.04, 0.24, 0.17, -0.9 + k * 0.045, 0.74, 0);
    D.cyl('gloss', C.ceramic, 0.08, 0.06, 0.32, 0.6, 0.78, 0, 14);
    place(D, s * 20.15, z + 2.0, 0, plant, 'snake', 1.0, rng);
  }
  // -- the open-plan desks: a task chair each and their clutter
  exec.desks.forEach(([x, z, r, j], i) => { D.at(x, z, r + (j - 0.5) * 0.7); deskSet(D, rng, i); });
  // -- reception: the receptionist's chair, phone, orchid and visitors' book
  D.at(0, 10, 0);
  sub(D, -1.2, 1.0, PI, (E) => officeChair(E, { colour: C.black }));
  D.box('satin', C.black, 0.2, 0.06, 0.18, 0.9, 0.79, 0.5);
  D.cyl('gloss', C.white, 0.07, 0.06, 0.14, 2.1, 1.14 + 0.07, -0.15, 12); for (let k = 0; k < 4; k++) { D.cyl('leaf', '#3d6a33', 0.006, 0.006, 0.4, 2.1 + (k - 1.5) * 0.02, 1.48, -0.15, 4); D.sph('matte', '#f4e8f0', 0.03, 2.1 + (k - 1.5) * 0.05, 1.6 + k * 0.04, -0.15 + (k % 2) * 0.04, 1, 0.5, 1, 6, 4); }
  D.box('matte', C.navy, 0.3, 0.02, 0.22, -0.5, 1.15, -0.2, [0, 0.2, 0]); D.box('matte', C.paper, 0.28, 0.004, 0.2, -0.5, 1.161, -0.2, [0, 0.2, 0]);
  // -- the partners' lounge (south-west): library wall, chesterfield, club chairs, the billiard room, the bar
  place(D, -16.8, 9.63, 0, bookcase, 5.2, 2.1, 0.45, rng, { double: true, colour: C.walnut, name: 'library wall' });
  place(D, -15.5, 14.2, 0, rug, 4.2, 3.2, '#5a1e22', C.ochre);
  place(D, -15.5, 15.6, PI, sofa, 2.3, { colour: C.leather, bucket: 'satin', cushions: C.ochre, name: 'chesterfield' });
  place(D, -15.5, 14.2, 0, lowTable, 1.3, 0.7, { top: C.walnut, frame: C.brass, name: 'partners table' });
  D.at(-15.5, 14.2, 0); D.box('matte', C.navy, 0.3, 0.05, 0.24, -0.3, 0.445, 0); D.box('matte', '#7a2a24', 0.28, 0.04, 0.22, -0.28, 0.49, 0.02, [0, 0.3, 0]); D.cyl('glass', null, 0.1, 0.06, 0.22, 0.35, 0.53, 0, 14);
  place(D, -17.35, 13.9, HP, armchair, { colour: C.tan, bucket: 'satin' });
  place(D, -13.65, 13.9, -HP, armchair, { colour: C.tan, bucket: 'satin' });
  place(D, -17.2, 15.8, 0, floorLamp, { shade: '#e8d2a8' });
  place(D, -15.0, 19.75, PI, bookcase, 4.0, 2.2, 0.45, rng, { colour: C.walnut, name: 'south bookcase' });
  place(D, -19.55, 12.4, 0, plant, 'tree', 1.2, rng); place(D, -19.0, 16.9, 0, plant, 'leafy', 1.1, rng);
  place(D, -8.8, 15.2, 0, billiards, rng);
  D.at(-8.8, 15.2, 0); for (const lx of [-0.6, 0.6]) sub(D, lx, 0, 0, (E) => pendant(E, 1.65, H, { colour: '#1f4a2f', r: 0.26 }));
  place(D, -8.8, 18.6, PI, cueRack);
  place(D, -5.0, 19.75, PI, credenza, 1.4, { colour: C.ebony, name: 'drinks cabinet' });
  D.at(-5.0, 19.75, PI); barTop(D, 1.2, 0.74, rng, false);
  place(D, -11.2, 18.9, 0.4, armchair, { colour: C.leather, bucket: 'satin' });
  // -- the visitors' lounge behind reception: art on the HALCYON wall, a sofa facing it, armchairs, a console
  place(D, 0, 12.76, 0, picture, CELLS.skyline, 2.2, 1.3, 1.7, { mat: true });
  place(D, 0, 16.4, 0, rug, 4.6, 3.4, C.cream, C.slate);
  place(D, 0, 17.4, PI, sofa, 2.4, { colour: C.navy, cushions: C.blush, name: 'visitors sofa' });
  place(D, 0, 16.0, 0, lowTable, 1.2, 0.7, { glass: true, frame: C.chrome, name: 'visitors table' });
  D.at(0, 16.0, 0); D.box('matte', C.cream, 0.3, 0.03, 0.24, -0.25, 0.44, 0); fruitBowl(D, 0.3, 0.42, 0, rng);
  place(D, -1.95, 15.7, HP, armchair, { colour: C.blush });
  place(D, 1.95, 15.7, -HP, armchair, { colour: C.blush });
  place(D, -3.5, 13.3, 0, plant, 'snake', 1.1, rng); place(D, 3.5, 13.3, 0, plant, 'snake', 1.1, rng);
  place(D, 0, 19.95, PI, credenza, 3.0, { colour: C.ash, h: 0.6, name: 'south console' });
  D.at(0, 19.95, PI); D.cyl('gloss', C.navy, 0.1, 0.08, 0.36, -0.8, 0.78, 0, 14); D.cyl('gloss', C.ceramic, 0.07, 0.07, 0.24, -0.55, 0.72, 0, 14); for (let k = 0; k < 6; k++) D.box('satin', pick(rng, BOOKS), 0.28, 0.035, 0.2, 0.6, 0.62 + k * 0.036, 0, [0, (rng() - 0.5) * 0.3, 0]);
  place(D, 6.8, 16.5, 0, sculpture);
  // -- Rook's office: visitors' chairs at the desk, the credenza under the south glass, the globe, a lamp, a plant
  for (const z of [16.45, 17.55]) { D.at(15.75, z, HP); chair(D, { colour: C.leather, frame: C.brass }); }
  place(D, 14.2, 20.0, PI, credenza, 2.4, { colour: C.ebony, name: 'Rook credenza' });
  D.at(14.2, 20.0, PI); for (let k = 0; k < 9; k++) D.box('satin', pick(rng, BOOKS), 0.045, 0.26, 0.18, -1.0 + k * 0.05, 0.87, 0); D.cyl('metal', C.gold, 0.06, 0.08, 0.04, 0.5, 0.76, 0, 12); D.box('metal', C.gold, 0.04, 0.3, 0.04, 0.5, 0.93, 0); D.sph('metal', C.gold, 0.06, 0.5, 1.1, 0, 1, 1, 1, 10, 6);
  place(D, 13.9, 18.7, 0, globeBar);
  place(D, 15.1, 12.6, 0, floorLamp, { shade: '#f0dcb4', frame: C.black });
  place(D, 19.6, 12.75, 0, plant, 'tree', 1.25, rng);
  D.flush();
  return D;
}

// ---------------------------------------------------------------- floor 63: the plant room
function furnishPlant(space, group) {
  const D = new Dresser(space, 'f63', group), rng = mulberry32(6300), H = LEV.f63.ceil - LEV.f63.floor;
  // -- the workshop (north-west): bench and pegboard, tool chest with hard hats, racking, gas cage, drums, a pallet
  place(D, -14.6, -19.75, 0, workbench, 2.4, rng);
  place(D, -12.6, -19.85, 0, toolChest);
  D.at(-12.6, -19.85, 0); hardHat(D, -0.18, 1.34, 0, C.white); hardHat(D, 0.16, 1.34, 0.02, C.yellow);
  place(D, -20.1, -15.0, HP, racking, 2.6, 2.4, 0.6, rng);
  place(D, -10.6, -19.8, 0, gasCage);
  D.at(-11.9, -16.9, 0.2);
  D.box('satin', C.yellow, 1.3, 0.15, 1.3, 0, 0.075, 0); D.box('satin', '#2a2d30', 1.2, 0.02, 1.2, 0, 0.16, 0);
  for (const [x, z, col] of [[-0.31, -0.31, '#2a5a8a'], [0.31, -0.31, '#b3241c'], [-0.31, 0.31, '#2c6e3f'], [0.31, 0.31, '#2a5a8a']]) sub(D, x, z, rng() * 3, (E) => { E.oy = 0.17; drum(E, col, false); E.oy = 0; });
  D.solid(-0.65, 0.65, -0.65, 0.65, 1.07, 'metal', CELL.LOW, 'spill pallet');
  place(D, -16.0, -17.6, 0.1, pallet, rng, 'wrapped');
  place(D, -9.9, -16.4, 0.35, stepladder);
  place(D, -18.6, -12.0, HP, extinguisher);
  // -- north: the sectional water tank, the sprinkler pumps, the expansion vessel, a pallet of filters
  place(D, -4.5, -18.9, 0, waterTank, 4, 2, 2.3);
  place(D, 3.2, -19.3, 0, firePumps);
  D.at(6.6, -19.45, 0); D.box('satin', C.concrete, 0.8, 0.1, 0.8, 0, 0.05, 0); D.cyl('gloss', C.red, 0.34, 0.34, 1.0, 0, 0.7, 0, 18); D.sph('gloss', C.red, 0.34, 0, 1.2, 0, 1, 0.45, 1, 18, 6); D.sph('gloss', C.red, 0.34, 0, 0.2, 0, 1, 0.45, 1, 18, 6); D.cyl('metal', C.steel, 0.04, 0.04, 0.3, 0, 1.45, 0, 8); D.solid(-0.4, 0.4, -0.4, 0.4, 1.6, 'metal', CELL.WALL, 'expansion vessel');
  place(D, 8.2, -19.25, 0, pallet, rng, 'boxes');
  // -- west: the air handler, its duct out through the facade louvre
  D.at(-18.2, -2.0, HP);
  airHandler(D, 6.5, 2.95, 1.25);
  // -- east: the house transformer in its cage, the UPS strings, hose reel
  place(D, 19.0, -3.0, -HP, transformer, true);
  place(D, 20.0, 1.6, -HP, upsCabinets, 4);
  place(D, 20.05, 5.2, -HP, hoseReel);
  // -- signs on the core: ear protection on its north face, the floor plan by the east door
  place(D, -5.5, -8.1, PI, picture, CELLS.ppe, 0.55, 0.55, 1.6, { frame: C.white });
  place(D, 5.5, -8.1, PI, picture, CELLS.ppe, 0.55, 0.55, 1.6, { frame: C.white });
  place(D, 2.5, -8.42, PI, hoseReel);
  place(D, -8.3, -6.4, -HP, extinguisher); place(D, 8.3, -6.4, HP, extinguisher);
  // -- the engineers' corner between the chillers: desk with the BMS, a rota board, lockers, the brew station, a tired sofa
  place(D, -1.0, 12.6, 0, engineersDesk, rng);
  place(D, 1.0, 12.3, 0, filing, {});
  place(D, 3.2, 12.4, 0, whiteboard, 1.6);
  place(D, -3.6, 17.2, 0, lockers, 4, rng);
  D.at(-4.1, 12.3, 0); baseUnits(D, 1.2, { front: '#7c8288', top: '#3a3d42', name: 'brew counter' }); kettle(D, -0.35, 0.94, 0); microwave(D, 0.25, 0.94, -0.02); mug(D, -0.1, 0.94, 0.15, C.ceramic); mug(D, 0.05, 0.94, 0.2, '#2c6e3f');
  place(D, 3.0, 17.2, PI, sofa, 1.9, { colour: '#4a4038', name: 'engineers sofa' });
  place(D, 3.0, 15.9, 0, lowTable, 1.0, 0.5, { top: '#6a5038', name: 'engineers table' });
  D.at(3.0, 15.9, 0); mug(D, -0.2, 0.42, 0, C.ceramic); D.box('matte', C.paper, 0.3, 0.008, 0.21, 0.2, 0.424, 0, [0, 0.5, 0]);
  place(D, 0.6, 15.9, HP, chair, { colour: '#2a2d31' });
  place(D, -2.0, 14.9, 0, plant, 'snake', 0.9, rng);
  D.flush();
}

// ---------------------------------------------------------------- floor 59: the data floor
function furnishVault(space, group) {
  const D = new Dresser(space, 'f59', group), rng = mulberry32(5900);
  // -- CRAC units at both ends of the cross aisle and beside the vault room
  for (const s of [-1, 1]) for (const z of [-2.2, 2.2]) place(D, s * 19.95, z, -s * HP, crac, 2.0);
  for (const s of [-1, 1]) place(D, s * 7.05, -18.55, s * HP, crac, 2.0);
  // -- the gas suppression bank (north-east), pallets of servers still boxed, the crash cart and a cable drum (north-west)
  place(D, 14.0, -19.6, 0, gasBank, 10);
  place(D, -14.0, -19.3, 0, pallet, rng, 'servers');
  place(D, -10.4, -18.6, 0.4, crashCart);
  place(D, -9.0, -19.7, HP, cableReel);
  place(D, 10.0, -19.2, 0, racking, 2.0, 2.2, 0.6, rng, { upright: C.steel, beam: C.charcoal });
  // -- the cross aisle: the UPS string by the core (east), a battery rack (west)
  place(D, 10.05, 2.3, PI, upsCabinets, 4);
  place(D, -10.05, 2.55, PI, racking, 2.4, 1.8, 0.6, rng, { upright: C.charcoal, beam: C.steel, name: 'battery rack' });
  // -- the south strip: spares shelving, the engineers' bench, a wrapped pallet, a cable drum, extinguishers
  place(D, -6.0, 19.9, PI, racking, 3.0, 2.2, 0.5, rng, { upright: C.steel, beam: C.blue, name: 'spares shelving' });
  place(D, 6.0, 19.8, PI, workbench, 2.0, rng);
  place(D, -13.5, 19.0, 0.2, pallet, rng, 'wrapped');
  place(D, 13.5, 18.8, 0.3, cableReel);
  for (const s of [-1, 1]) place(D, s * 8.3, 6.0, s * HP, extinguisher);
  // -- the security office: lockers, the brew counter and fridge, chairs at the monitor desk, the rota, a table
  place(D, -5.47, 12.6, HP, lockers, 6, rng);
  D.at(5.44, 11.7, -HP); baseUnits(D, 1.6, { front: '#5a6470', top: '#2a2d31', name: 'office counter' }); kettle(D, -0.4, 0.94, 0); microwave(D, 0.3, 0.94, -0.02); for (let k = 0; k < 3; k++) mug(D, -0.1 + k * 0.1, 0.94, 0.18, [C.ceramic, C.navy, C.red][k]);
  place(D, 5.4, 13.05, -HP, fridge, 0.6, 0.85, {});
  for (const x of [-1.2, 1.2]) { D.at(x, 14.35, 0); officeChair(D, { colour: C.black }); }
  place(D, 5.84, 14.3, -HP, picture, CELLS.rota, 0.8, 0.8, 1.5, { frame: C.black });
  place(D, -3.2, 12.0, 0, roundTable, 0.45, { top: '#bfc4c8' });
  for (const s of [-1, 1]) { D.at(-3.2 + s * 0.75, 12.0, -s * HP); chair(D, { colour: C.slate }); }
  D.at(-3.2, 12.0, 0); mug(D, 0.1, 0.74, 0.1, C.ceramic); D.box('matte', C.paper, 0.21, 0.006, 0.3, -0.1, 0.743, -0.05, [0, 0.4, 0]);
  place(D, -5.3, 15.4, 0, coatStand);
  place(D, 4.3, 15.45, PI, waterCooler);
  D.flush();
}

// ---------------------------------------------------------------- floor 60: the kitchen
function furnishKitchen(space, group) {
  const D = new Dresser(space, 'f60', group), rng = mulberry32(6000), K = LV.KITCHEN, kh = K.ceil - LEV.f60.floor;
  // the floor: red quarry tiles
  const fw = K.x[1] - K.x[0] - 0.2, fd = K.z[1] - K.z[0] - 0.15, fz = (K.z[0] + K.z[1]) / 2 - 0.05;
  const fl = new THREE.PlaneGeometry(fw, fd).rotateX(-HP);
  { const uv = fl.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * fw, uv.getY(i) * fd); }
  D.at(0, fz, 0); D.geo('tile', xform(fl, { pos: [0, 0.012, 0] }));
  // the cook line (west counter): burners and pans on top, ovens west, drawers east, the canopy over it
  D.at(-5.5, -15.25, HP); burners(D, 8.5, 0.9, rng); hood(D, 8.5, 2.3, kh);
  D.at(-6.5, -15.25, -HP); counterFront(D, 8.5, 0.9, 'ovens');
  D.at(-4.5, -15.25, HP); counterFront(D, 8.5, 0.9, 'drawers');
  // the prep line (east counter): boards, sinks, stock pots, plates; drawers both sides; a shelf gantry over it
  D.at(5.5, -15.25, HP);
  for (let k = 0; k < 4; k++) { const lx = -3.4 + k * 2.2; D.box('wood', k % 2 ? '#d8c2a4' : '#e9e0cf', 0.6, 0.03, 0.4, lx, 0.915, -0.45); D.box('metal', C.steel, 0.25, 0.01, 0.03, lx + 0.15, 0.935, -0.4, [0, 0.4, 0]); }
  for (const lx of [-1.4, 1.6]) { D.box('metal', '#9aa0a6', 0.7, 0.01, 0.55, lx, 0.902, 0.45); D.box('gloss', '#2a2d30', 0.62, 0.01, 0.47, lx, 0.905, 0.45); D.cyl('metal', C.chrome, 0.015, 0.015, 0.35, lx, 1.08, 0.75, 6); D.box('metal', C.chrome, 0.02, 0.02, 0.22, lx, 1.25, 0.66); }
  for (const lx of [-2.6, 0.5, 2.7]) { D.cyl('metal', '#b8bec4', 0.18, 0.17, 0.34, lx, 1.07, 0.35, 16); }
  for (const lx of [-0.4, 3.6]) plates(D, lx, 0.9, -0.4, 10, 0.14);
  for (const s of [-1, 1]) for (const lx of [-4.1, 4.1]) D.box('metal', C.steel, 0.05, 0.9, 0.05, lx, 1.35, s * 0.85);
  for (const y of [1.55, 1.8]) D.box('metal', '#b8bec4', 8.3, 0.025, 1.7, 0, y, 0);
  for (let lx = -3.8; lx < 3.8; lx += 0.35) { plates(D, lx, 1.565, (rng() - 0.5) * 1.0, 3 + Math.floor(rng() * 5), 0.12); if (rng() < 0.5) D.cyl('metal', '#c9ced2', 0.09, 0.08, 0.14, lx + 0.15, 1.88, (rng() - 0.5) * 1.2, 12); }
  D.at(6.5, -15.25, -HP); counterFront(D, 8.5, 0.9, 'drawers');
  D.at(4.5, -15.25, HP); counterFront(D, 8.5, 0.9, 'drawers');
  // the pass (the island): heat lamps on a gantry, plates waiting, tickets; drawers both sides
  D.at(0, -14.5, 0); passGantry(D, 5.0, 0.9, rng);
  D.at(0, -13.5, 0); counterFront(D, 5.0, 0.9, 'drawers');
  D.at(0, -15.5, PI); counterFront(D, 5.0, 0.9, 'drawers');
  // the north ends of the aisles: two-door fridges; shelves of stock along the side walls
  for (const s of [-1, 1]) place(D, s * 7.05, -19.95, 0, fridge, 1.25, 2.0, { glow: true, name: 'kitchen fridge' });
  for (const s of [-1, 1]) { D.at(s * 7.72, -14.9, -s * HP); stockShelves(D, 8.4, [1.85, 2.25], rng); }
  D.flush();
}

// ---------------------------------------------------------------- floor 61: the VIP gallery over the kitchen, window seats, balcony planters
function furnishGallery(space, group) {
  const D = new Dresser(space, 'f61', group), rng = mulberry32(6100), K = LV.KITCHEN, H = LEV.f61.ceil - LEV.f61.floor;
  const z0 = K.z[0] + 0.05, z1 = -8.1, BH = LV.BALUSTRADE;
  // the carpet: claret with a gold border
  D.at(0, (z0 + z1) / 2, 0); rug(D, 15.9, z1 - z0, '#4a1620', '#a8823a');
  // balustrades along both open sides: tempered panes (the glass system draws and breaks them), gilt posts and rail
  for (const s of [-1, 1]) {
    const x = s * 7.95, len = z1 - z0, n = Math.ceil(len / HW.glass.TEMP_PANEL);
    for (let k = 0; k < n; k++) {
      const zc = z0 + (k + 0.5) * len / n;
      space.addPane({ id: `galBal${s < 0 ? 'W' : 'E'}${k}`, kind: 'temp', centre: [x, LEV.f61.floor + 0.04 + (BH - 0.08) / 2, zc], normal: [-s, 0, 0], up: [0, 1, 0], w: len / n - 0.03, h: BH - 0.08, level: 'f61' });
    }
    D.at(x, (z0 + z1) / 2, 0);
    for (let k = 0; k <= n; k++) D.box('metal', C.gold, 0.035, BH - 0.02, 0.035, 0, (BH - 0.02) / 2, -len / 2 + k * len / n);
    D.box('metal', C.gold, 0.08, 0.05, len, 0, BH, 0);
    D.lev.box(x - 0.04, x + 0.04, LEV.f61.floor + BH - 0.03, LEV.f61.floor + BH + 0.03, z0, z1, 'metal', { kind: 'handrail' });
    D.lev.cells(x - 0.15, x + 0.15, z0, z1, GLASS);
  }
  // the long table for ten: candelabras, place settings, a pendant row
  D.at(0, -15.6, HP);
  table(D, 5.2, 1.2, { top: C.ebony, woodLegs: true, name: 'gallery table' });
  for (let i = 0; i < 4; i++) { const lx = -1.8 + i * 1.2; sub(D, lx, -0.9, 0, (E) => chair(E, { colour: C.cream, frame: C.gold })); sub(D, lx, 0.9, PI, (E) => chair(E, { colour: C.cream, frame: C.gold })); placeSetting(D, lx, 0.74, -0.36, 0); placeSetting(D, lx, 0.74, 0.36, PI); }
  for (const s of [-1, 1]) { sub(D, s * 2.95, 0, -s * HP, (E) => chair(E, { colour: C.cream, frame: C.gold })); placeSetting(D, s * 2.3, 0.74, 0, -s * HP); }
  for (const lx of [-1.2, 1.2]) candelabra(D, lx, 0.74, 0);
  for (const lx of [-1.6, 0, 1.6]) sub(D, lx, 0, 0, (E) => pendant(E, 2.3, H, { colour: C.gold, r: 0.2 }));
  // the champagne counter at the north window
  place(D, 0, -19.95, 0, credenza, 3.0, { colour: C.ebony, h: 1.0, d: 0.55, name: 'champagne counter' });
  D.at(0, -19.95, 0); barTop(D, 2.6, 1.0, rng, true);
  // two lounge corners at the south end
  for (const s of [-1, 1]) {
    const x = s * 4.5;
    place(D, x, -9.0, PI, sofa, 2.2, { colour: '#2a1f3d', cushions: C.gold, name: 'gallery sofa' });
    place(D, x, -10.35, 0, lowTable, 1.1, 0.6, { stone: '#e8e4dc', frame: C.gold, name: 'gallery table low' });
    place(D, x - 1.4, -10.35, HP, armchair, { colour: C.plum });
    place(D, x + 1.4, -10.35, -HP, armchair, { colour: C.plum });
    D.at(x, -10.35, 0); D.cyl('glass', null, 0.08, 0.06, 0.2, 0, 0.52, 0, 12); D.cyl('glass', null, 0.03, 0.012, 0.16, 0.3, 0.5, 0.1, 10); D.cyl('glass', null, 0.03, 0.012, 0.16, -0.3, 0.5, -0.1, 10);
  }
  for (const [x, z] of [[-7.2, -19.85], [7.2, -19.85], [-7.25, -12.6], [7.25, -12.6]]) place(D, x, z, 0, plant, 'leafy', 1.3, rng, { pot: C.gold });
  place(D, 0, -8.1, PI, picture, CELLS.ink, 1.4, 1.0, 1.7, { frame: C.gold, mat: true });
  // the wings: window benches with planters between; the south balcony's planters (the breach lane kept clear)
  for (const s of [-1, 1]) {
    for (const z of [-6, 0, 6]) { D.at(s * 19.85, z, -s * HP); bench(D, 1.8, { colour: '#3a2b4a', frame: C.gold }); }
    for (const z of [-3, 3, 9]) place(D, s * 19.95, z, 0, plant, 'snake', 1.1, rng, { pot: C.gold });
    for (const x of [8.5, 12.5]) { D.at(s * x, 20.0, PI); planterBox(D, 1.6, rng); }
  }
  D.flush();
}

// ---------------------------------------------------------------- both stair wells: handrails, floor signs, hose cabinets
/** A rail from a to b (TF, y from the level's floor) as a cylinder of radius r. */
function rail(D, a, b, r, colour) {
  const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = v.length();
  const g = new THREE.CylinderGeometry(r, r, len, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  D.geo('metal', g, colour);
}
function furnishStairs(space, groups) {
  const order = ['roof', 'f63', 'f62', 'f61', 'f60', 'f59'], ys = { roof: 0, f63: LEV.f63.floor, f62: LEV.f62.floor, f61: LEV.f61.floor, f60: LEV.f60.floor, f59: LEV.f59.floor };
  const Ds = [];
  for (let i = 1; i < order.length; i++) {
    const up = order[i - 1], lo = order[i], id = lo, D = new Dresser(space, id, groups[id]);
    const yU = ys[up] - ys[lo], mid = yU / 2, h = 0.95;            // y relative to the lower floor
    D.at(0, 0, 0);
    for (const s of [-1, 1]) {
      // the centre balustrade between the two flights: a rail over each, posts, a mid rail
      const xa = s * 6.05, xb = s * 5.95;
      rail(D, [xa, yU + h, -4.4], [xa, mid + h, -7.0], 0.022, C.steel);
      rail(D, [xb, mid + h, -7.0], [xb, h, -4.4], 0.022, C.steel);
      rail(D, [xa, yU + h * 0.5, -4.4], [xa, mid + h * 0.5, -7.0], 0.012, C.steel);
      rail(D, [xb, mid + h * 0.5, -7.0], [xb, h * 0.5, -4.4], 0.012, C.steel);
      for (let k = 0; k <= 3; k++) { const z = -4.4 - k * 2.6 / 3, t = k / 3; rail(D, [xa, yU + (mid - yU) * t, z], [xa, yU + (mid - yU) * t + h, z], 0.018, C.steel); rail(D, [xb, mid * t, z], [xb, mid * t + h, z], 0.018, C.steel); }
      rail(D, [s * 6, mid + h, -7.0], [s * 6, mid + h, -7.9], 0.022, C.steel);
      // wall rails on brackets along the outer walls
      rail(D, [s * 7.86, yU + h, -4.4], [s * 7.86, mid + h, -7.0], 0.02, C.charcoal);
      rail(D, [s * 4.14, mid + h, -7.0], [s * 4.14, h, -4.4], 0.02, C.charcoal);
      rail(D, [s * 7.86, mid + h, -7.0], [s * 7.86, mid + h, -7.86], 0.02, C.charcoal);
      rail(D, [s * 7.86, mid + h, -7.86], [s * 4.14, mid + h, -7.86], 0.02, C.charcoal);
      rail(D, [s * 4.14, mid + h, -7.86], [s * 4.14, mid + h, -7.0], 0.02, C.charcoal);
    }
    Ds.push(D);
  }
  // the floor signs on each landing's south wall and a hose cabinet by each door
  for (const id of ['f63', 'f62', 'f61', 'f60', 'f59']) {
    const D = Ds.find((d) => d.id === id);
    for (const s of [-1, 1]) {
      place(D, s * 6.0, 1.9, PI, picture, CELLS[id], 0.9, 0.9, 1.65, { frame: '#1d2127' });
      D.at(s * 7.9, 0.6, -s * HP); D.rbox('gloss', C.red, 0.7, 0.9, 0.18, 0.02, 0, 1.25, 0.09); D.box('gloss', '#e8e4da', 0.5, 0.6, 0.004, 0, 1.25, 0.182); D.geo('gloss', xform(new THREE.TorusGeometry(0.18, 0.05, 8, 18), { pos: [0, 1.25, 0.12] }), C.red);
    }
  }
  for (const D of Ds) D.flush();
}

// ---------------------------------------------------------------- the entry point
/**
 * Furnish the tower (before space.finish(), so the pathfinders and the cover see every footprint). floors: the
 * per-floor groups; interiors: { exec } (the open-plan desks' placements). Returns { setPower(k) }: lamps, screens and
 * the lit glass of fridges and cabinets go dark in the cut.
 */
export function furnishTower(space, floors, interiors) {
  G.furnishClashes = [];
  furnishPlant(space, floors.f63);
  furnishExec(space, floors.f62, interiors.exec);
  furnishGallery(space, floors.f61);
  furnishKitchen(space, floors.f60);
  furnishVault(space, floors.f59);
  furnishStairs(space, floors);
  const glow = materials().glow;
  return { setPower(k) { glow.color.setScalar(0.03 + 0.97 * k); } };
}
