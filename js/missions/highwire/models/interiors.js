// The tower's interiors, dressed on top of the structure tower.js builds (slabs, core, stairs). Each floor's visuals go
// into its level group so the floor visibility system can draw only the player's floor and its neighbours; each also
// fills its level's collision grid, round colliders, raised platforms and nav links.
//
// The Sky Lounge (floors 60 and 61): a double-height ballroom with a U-shaped mezzanine, white marble, gold-leaf ceiling
// coffers, five crystal chandeliers, eighteen round tables, a stage with the quartet's instruments, two bars on glass
// floored platforms and the kitchen with its service doors.
import * as THREE from 'three';
import { HW } from '../config.js';
import { CELL } from '../space.js';
import { BAG, mat, basic, canvas, canvasTex, lightPoints } from './kit.js';
import { merge, roundedBox, xform, latheZ } from '../../../models/geom.js';
import { STORM_U } from '../systems/storm.js';
import { mulberry32 } from '../../../utils.js';

const LV = HW.lounge, LEV = HW.levels;
const box = (w, h, d, pos, rot) => xform(new THREE.BoxGeometry(w, h, d), { pos, rot });
const cyl = (rt, rb, h, pos, rot, seg = 16) => xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos, rot });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

function marbleTexture() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#ecebe6'; g.fillRect(0, 0, S, S);
  const rng = mulberry32(61);
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(${120 + rng() * 40},${120 + rng() * 40},${125 + rng() * 40},${0.12 + rng() * 0.25})`; g.lineWidth = 0.6 + rng() * 2.2;
    g.beginPath(); let x = rng() * S, y = rng() * S; g.moveTo(x, y);
    for (let k = 0; k < 14; k++) { x += (rng() - 0.3) * 60; y += (rng() - 0.5) * 50; g.lineTo(x, y); }
    g.stroke();
  }
  // tile joints every 1.2 m (the texture spans 2.4 m)
  g.strokeStyle = 'rgba(150,146,138,0.55)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 1); g.lineTo(S, 1); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.moveTo(1, 0); g.lineTo(1, S); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
  return canvasTex(c, { repeat: [1, 1] });
}
function cofferTexture() {
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#efe6cf'; g.fillRect(0, 0, S, S);
  const grd = g.createLinearGradient(0, 0, S, S); grd.addColorStop(0, '#c9a24c'); grd.addColorStop(0.5, '#f0d488'); grd.addColorStop(1, '#a98232');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, 22); g.fillRect(0, 0, 22, S);
  g.strokeStyle = '#b8913e'; g.lineWidth = 4; g.strokeRect(46, 46, S - 92, S - 92);
  g.strokeStyle = 'rgba(184,145,62,0.6)'; g.lineWidth = 2; g.strokeRect(64, 64, S - 128, S - 128);
  g.fillStyle = '#d9b968'; g.beginPath(); g.arc(S / 2, S / 2, 16, 0, Math.PI * 2); g.fill();
  return canvasTex(c, { repeat: [1, 1] });
}
function clothTexture() {
  const c = canvas(64, 64), g = c.getContext('2d');
  g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 8) { g.fillStyle = 'rgba(200,196,188,0.35)'; g.fillRect(x, 0, 2, 64); }
  return canvasTex(c, { repeat: [6, 1] });
}

/** A crystal chandelier: a gilt frame, three rings of faceted drops, candle bulbs, a real light and a sparkle layer. */
function chandelier(seed) {
  const rng = mulberry32(seed);
  const root = new THREE.Group();
  const frameGeos = [cyl(0.02, 0.02, 1.7, [0, 0.85, 0], null, 6), cyl(0.12, 0.25, 0.5, [0, -0.1, 0]), xform(new THREE.SphereGeometry(0.16, 12, 8), { pos: [0, -0.45, 0] })];
  const rings = [[0.55, -0.15, 14], [0.9, -0.35, 20], [1.2, -0.6, 26]];
  for (const [r, y] of rings) frameGeos.push(xform(new THREE.TorusGeometry(r, 0.018, 6, 40), { pos: [0, y, 0], rot: [Math.PI / 2, 0, 0] }));
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; frameGeos.push(xform(new THREE.CylinderGeometry(0.012, 0.012, 1.22, 5), { pos: [Math.cos(a) * 0.6, -0.35, Math.sin(a) * 0.6], rot: [0, -a, Math.PI / 2 - 0.25] })); }
  const gilt = mat({ colour: '#c9a24c', roughness: 0.3, metalness: 1 });
  root.add(new THREE.Mesh(BAG.add(merge(frameGeos)), gilt));
  // the drops: elongated octahedra hanging in strands from every ring
  const dropGeo = BAG.add(new THREE.OctahedronGeometry(0.045, 0).scale(0.8, 2.1, 0.8));
  const drops = [];
  for (const [r, y, n] of rings) for (let i = 0; i < n; i++) {
    const a = (i + rng() * 0.2) / n * Math.PI * 2, len = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < len; k++) drops.push([Math.cos(a) * r, y - 0.07 - k * 0.11, Math.sin(a) * r, rng() * Math.PI]);
  }
  for (let k = 0; k < 9; k++) drops.push([0, -0.65 - k * 0.12, 0, k]);
  const crystal = mat({ colour: '#f4f8ff', roughness: 0.04, metalness: 0.1, emissive: '#fff4dc', emissiveIntensity: 0.35 }, { physical: true, clearcoat: 1, transparent: true, opacity: 0.85 });
  const inst = new THREE.InstancedMesh(dropGeo, crystal, drops.length);
  drops.forEach(([x, y, z, ry], i) => { _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(1, 1, 1)); inst.setMatrixAt(i, _m); });
  root.add(inst);
  // candle bulbs round the rings
  const bulbs = [], pts = [];
  for (const [r, y, n] of rings.slice(0, 2)) for (let i = 0; i < n; i += 2) {
    const a = i / n * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    bulbs.push(cyl(0.012, 0.012, 0.1, [x, y + 0.06, z], null, 6), xform(new THREE.SphereGeometry(0.025, 8, 6).scale(1, 1.6, 1), { pos: [x, y + 0.14, z] }));
    pts.push({ pos: [x, y + 0.14, z], colour: '#ffd9a0', size: 0.22, mode: 0 });
  }
  const bulbMat = basic(new THREE.Color(3.5, 2.8, 1.8), { toneMapped: false });
  root.add(new THREE.Mesh(BAG.add(merge(bulbs)), bulbMat));
  // the sparkle: tiny glints on the drops twinkling at different phases
  const glints = drops.filter((_, i) => i % 3 === 0).map(([x, y, z]) => ({ pos: [x, y, z], colour: '#ffffff', size: 0.05, mode: 1, phase: rng() }));
  const sparkle = lightPoints(glints.concat(pts), { hz: 2.3, time: STORM_U.uTime });
  root.add(sparkle);
  const light = new THREE.PointLight('#ffe0b0', 26, 18, 1.4);
  light.position.set(0, -0.6, 0);
  root.add(light);
  return { root, light, bulbMat, crystal, sparkle };
}

/** A round table: cloth, place settings, a candle; chairs round it (some knocked over). Returns instance transforms. */
function tableLayout(rng) {
  const tables = [];
  for (const sx of [-1, 1]) for (const x of [10, 13.3]) for (const z of [-6, -0.5, 5]) tables.push([sx * x, z]);
  for (const sx of [-1, 1]) tables.push([sx * 8.3, 11], [sx * 8.3, 16.3], [sx * 3.5, 18.9]);
  return tables.slice(0, LV.TABLES).map(([x, z]) => {
    const chairs = [];
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + rng() * 0.15, r = LV.TABLE_D / 2 + 0.42 + rng() * 0.15;
      chairs.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, yaw: -a - Math.PI / 2 + (rng() - 0.5) * 0.4, over: rng() < 0.18 });
    }
    return { x, z, chairs };
  });
}

/**
 * Dress floors 60 and 61 as the Sky Lounge. groups: the level groups from buildStructure. Returns { group,
 * chandeliers, lights, tables, doors, emissive (materials the power cut dims), setPower(k), setTidy(on), swing(i, amp, dir),
 * kickDoors(i, k), update(dt) }.
 */
export function buildSkyLounge(space, groups) {
  const f60 = space.level('f60'), f61 = space.level('f61');
  const y0 = LEV.f60.floor, yM = LEV.f61.floor, yC = LEV.f60.ceil;
  const group = new THREE.Group(); group.name = 'skyLounge';
  groups.f60.add(group);
  const rng = mulberry32(6061);
  const emissive = [];

  // ---------------------------------------------------------------- floor, ceiling, mezzanine edges
  const marble = marbleTexture(); marble.repeat.set(42 / 2.4, 42 / 2.4);
  const floorMat = mat({ colour: '#ffffff', roughness: 0.14, metalness: 0.05 }, { map: marble, physical: true, clearcoat: 0.6 });
  const floorShape = new THREE.Shape();
  { const h = HW.tower.HALF, c = HW.tower.CHAMFER; floorShape.moveTo(-h + c, -h); floorShape.lineTo(h - c, -h); floorShape.lineTo(h, -h + c); floorShape.lineTo(h, h - c); floorShape.lineTo(h - c, h); floorShape.lineTo(-h + c, h); floorShape.lineTo(-h, h - c); floorShape.lineTo(-h, -h + c); }
  const fg = new THREE.ShapeGeometry(floorShape, 1).rotateX(-Math.PI / 2);
  { const uv = fg.attributes.uv, p = fg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 21) / 42, (p.getZ(i) + 21) / 42); }
  const hallFloor = new THREE.Mesh(BAG.add(fg), floorMat);
  hallFloor.position.y = y0 + 0.006; hallFloor.receiveShadow = true;
  group.add(hallFloor);
  // the mezzanine's floor: the U, the bridge
  const mezzRects = [[-20.6, 20.6, LV.SOUTH_BALCONY.z[0], 20.6], [LV.WINGS.x[0], 20.6, LV.WINGS.z[0], LV.SOUTH_BALCONY.z[0]], [-20.6, -LV.WINGS.x[0], LV.WINGS.z[0], LV.SOUTH_BALCONY.z[0]], [LV.BRIDGE.x[0], LV.BRIDGE.x[1], LV.BRIDGE.z[0], LV.BRIDGE.z[1]]];
  const mg = merge(mezzRects.map(([x0, x1, z0, z1]) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 21) / 42, (p.getZ(i) + 21) / 42);
    return g;
  }));
  const mezz = new THREE.Mesh(BAG.add(mg), floorMat);
  mezz.position.y = yM + 0.006; mezz.receiveShadow = true;
  group.add(mezz);
  // the mezzanine's fascia (gold band) along its inner edges, and the underside
  const fascia = [
    box(2 * LV.WINGS.x[0], 0.45, 0.08, [0, yM - 0.22, LV.SOUTH_BALCONY.z[0]]),
    box(0.08, 0.45, LV.SOUTH_BALCONY.z[0] - LV.WINGS.z[0], [LV.WINGS.x[0], yM - 0.22, (LV.SOUTH_BALCONY.z[0] + LV.WINGS.z[0]) / 2]),
    box(0.08, 0.45, LV.SOUTH_BALCONY.z[0] - LV.WINGS.z[0], [-LV.WINGS.x[0], yM - 0.22, (LV.SOUTH_BALCONY.z[0] + LV.WINGS.z[0]) / 2]),
    box(LV.WINGS.x[1] - LV.WINGS.x[0], 0.45, 0.08, [(LV.WINGS.x[0] + LV.WINGS.x[1]) / 2, yM - 0.22, LV.WINGS.z[0]]),
    box(LV.WINGS.x[1] - LV.WINGS.x[0], 0.45, 0.08, [-(LV.WINGS.x[0] + LV.WINGS.x[1]) / 2, yM - 0.22, LV.WINGS.z[0]])
  ];
  const giltMat = mat({ colour: '#c9a24c', roughness: 0.32, metalness: 1 });
  group.add(new THREE.Mesh(BAG.add(merge(fascia)), giltMat));
  // the coffered ceiling over everything at -8.8: a cream plane with gold coffers (3 m) and gilt beams
  const ct = cofferTexture(); ct.repeat.set(14, 14);
  const ceil = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(42, 42).rotateX(Math.PI / 2)), mat({ colour: '#ffffff', roughness: 0.5, metalness: 0.3 }, { map: ct }));
  ceil.position.y = yC + 0.02;
  group.add(ceil);
  const beams = [];
  for (let k = -18; k <= 18; k += 6) { beams.push(box(42, 0.35, 0.3, [0, yC - 0.15, k]), box(0.3, 0.35, 42, [k, yC - 0.15, 0])); }
  group.add(new THREE.Mesh(BAG.add(merge(beams)), giltMat));
  // the mezzanine's soffit (under the U, over the hall's edge) with downlights
  const soffit = new THREE.Mesh(BAG.add(merge(mezzRects.map(([x0, x1, z0, z1]) => box(x1 - x0, 0.02, z1 - z0, [(x0 + x1) / 2, yM - 0.31, (z0 + z1) / 2])))), mat({ colour: '#e8e2d2', roughness: 0.8 }));
  group.add(soffit);
  const downs = [];
  for (let x = -19; x <= 19; x += 2.4) downs.push({ pos: [x, yM - 0.34, 18.8], colour: '#ffe3b4', size: 0.18, mode: 0 });
  for (const sx of [-1, 1]) for (let z = -8; z <= 16; z += 2.4) downs.push({ pos: [sx * 18.5, yM - 0.34, z], colour: '#ffe3b4', size: 0.18, mode: 0 });
  const downPts = lightPoints(downs, { time: STORM_U.uTime });
  group.add(downPts);

  // ---------------------------------------------------------------- balustrades: tempered glass with a gilt handrail
  const balLines = [
    [[-LV.WINGS.x[0], LV.SOUTH_BALCONY.z[0]], [LV.WINGS.x[0], LV.SOUTH_BALCONY.z[0]]],
    [[LV.WINGS.x[0], LV.WINGS.z[0]], [LV.WINGS.x[0], LV.MEZZ_STAIRS.top - 0.2]], [[LV.WINGS.x[0], LV.MEZZ_STAIRS.top + 1.4], [LV.WINGS.x[0], LV.SOUTH_BALCONY.z[0]]],
    [[-LV.WINGS.x[0], LV.WINGS.z[0]], [-LV.WINGS.x[0], LV.BRIDGE.z[0]]], [[-LV.WINGS.x[0], LV.BRIDGE.z[1]], [-LV.WINGS.x[0], LV.MEZZ_STAIRS.top - 0.2]], [[-LV.WINGS.x[0], LV.MEZZ_STAIRS.top + 1.4], [-LV.WINGS.x[0], LV.SOUTH_BALCONY.z[0]]],
    [[LV.WINGS.x[0], LV.WINGS.z[0]], [LV.WINGS.x[1], LV.WINGS.z[0]]], [[-LV.WINGS.x[1], LV.WINGS.z[0]], [-LV.WINGS.x[0], LV.WINGS.z[0]]],
    [[LV.BRIDGE.x[0], LV.BRIDGE.z[0]], [LV.BRIDGE.x[1], LV.BRIDGE.z[0]]], [[LV.BRIDGE.x[0], LV.BRIDGE.z[1]], [LV.BRIDGE.x[1], LV.BRIDGE.z[1]]]
  ];
  // each run is cut into tempered panes no wider than 1.2 m (the glass system draws and breaks them), with gilt posts
  // between them; the handrail stops rounds
  const rails = [];
  const BH = LV.BALUSTRADE, TW = HW.glass.TEMP_PANEL;
  let balN = 0;
  for (const [[ax, az], [bx, bz]] of balLines) {
    const len = Math.hypot(bx - ax, bz - az), cx = (ax + bx) / 2, cz = (az + bz) / 2, rot = [0, -Math.atan2(bz - az, bx - ax), 0];
    const n = Math.ceil(len / TW), tx = (bx - ax) / len, tz = (bz - az) / len;
    for (let k = 0; k < n; k++) {
      const m = (k + 0.5) / n;
      space.addPane({ id: 'bal' + balN++, kind: 'temp', centre: [ax + (bx - ax) * m, yM + 0.04 + (BH - 0.08) / 2, az + (bz - az) * m], normal: [-tz, 0, tx], up: [0, 1, 0], w: len / n - 0.03, h: BH - 0.08, level: 'f61' });
      if (k) rails.push(box(0.035, BH - 0.02, 0.035, [ax + (bx - ax) * k / n, yM + (BH - 0.02) / 2, az + (bz - az) * k / n]));
    }
    rails.push(box(len, 0.05, 0.08, [cx, yM + BH, cz], rot));
    const xa = Math.min(ax, bx) - 0.04, xb = Math.max(ax, bx) + 0.04, za = Math.min(az, bz) - 0.04, zb = Math.max(az, bz) + 0.04;
    f61.box(xa, xb, yM + BH - 0.03, yM + BH + 0.03, za, zb, 'metal', { kind: 'handrail' });
  }
  group.add(new THREE.Mesh(BAG.add(merge(rails)), giltMat));

  // ---------------------------------------------------------------- the mezzanine stairs (two straight flights)
  const MS = LV.MEZZ_STAIRS, stairGeos = [], landings = [];
  for (const sx of [-1, 1]) {
    const x = sx * MS.x, n = 21, rise = (yM - y0) / n, run = (MS.top - MS.bottom) / n;
    for (let i = 0; i < n; i++) stairGeos.push(box(1.4, rise * (i + 1), run + 0.01, [x, y0 + rise * (i + 1) / 2, MS.bottom + run * (i + 0.5)]));
    const lx0 = Math.min(x - 0.7, sx * LV.WINGS.x[0]), lx1 = Math.max(x + 0.7, sx * LV.WINGS.x[0]);
    stairGeos.push(box(lx1 - lx0, 0.3, 1.4, [(lx0 + lx1) / 2, yM - 0.15, MS.top + 0.7]));   // the landing into the wing
    landings.push([lx0, lx1, MS.top, MS.top + 1.4]);
    for (const side of [-0.72, 0.72]) {
      const len = Math.hypot(yM - y0, MS.top - MS.bottom);
      stairGeos.push(xform(new THREE.BoxGeometry(0.05, 0.05, len), { pos: [x + side, (y0 + yM) / 2 + BH, (MS.top + MS.bottom) / 2], rot: [-Math.atan2(yM - y0, MS.top - MS.bottom), 0, 0] }));
    }
    space.link('mezz' + (sx < 0 ? 'W' : 'E'), [[x, y0, MS.bottom - 0.4], [x, yM, MS.top], [x, yM, MS.top + 1.2], [sx * (LV.WINGS.x[0] + 0.6), yM, MS.top + 1.2]], 1.4, 'f61', 'f60', { kind: 'stairs' });
    f61.free(lx0, lx1, MS.top, MS.top + 1.4);
    f60.cells(x - 0.75, x + 0.75, MS.bottom + 1.5, MS.top, CELL.WALL);                // under the flight's high end
  }
  group.add(new THREE.Mesh(BAG.add(merge(stairGeos)), mat({ colour: '#e9e6de', roughness: 0.25, metalness: 0.05 })));
  { const a0 = f61.area; f61.area = (x, z) => a0(x, z) || landings.some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1); }

  // ---------------------------------------------------------------- the kitchen block and its service doors
  const K = LV.KITCHEN, kh = K.ceil - y0;
  // the spec's service doors at (±6, -8.5) would open against the core's north face 0.5 m away, so they sit on the
  // kitchen's east and west walls at the same corners, opening into the hall
  const kwalls = [], kdoorGap = 0.7;
  kwalls.push(box(K.x[1] - K.x[0], kh, 0.2, [0, y0 + kh / 2, K.z[1]]));
  const sideSegs = [];
  for (const [dx, dz] of K.doors) {
    const za = dz - kdoorGap, zb = dz + kdoorGap;
    sideSegs.push([dx, K.z[0], za], [dx, zb, K.z[1]]);
    kwalls.push(box(0.2, kh - 2.3, kdoorGap * 2, [dx, y0 + 2.3 + (kh - 2.3) / 2, dz]));
  }
  for (const [x, a, b] of sideSegs) kwalls.push(box(0.2, kh, b - a, [x, y0 + kh / 2, (a + b) / 2]));
  const panelMat = mat({ colour: '#d9d2c2', roughness: 0.6 });
  group.add(new THREE.Mesh(BAG.add(merge(kwalls)), panelMat));
  // wall panelling and gilt trim on the hall sides
  const trim = [];
  for (const sx of [-1, 1]) {
    for (let z = K.z[0] + 0.8; z < K.z[1] - 0.2; z += 1.6) if (Math.abs(z - K.doors[0][1]) > kdoorGap + 0.3) trim.push(box(0.03, 2.6, 0.04, [sx * (K.x[1] + 0.12), y0 + 1.6, z]));
    trim.push(box(0.04, 0.06, K.z[1] - K.z[0], [sx * (K.x[1] + 0.12), y0 + 3.0, (K.z[0] + K.z[1]) / 2]));
  }
  group.add(new THREE.Mesh(BAG.add(merge(trim)), giltMat));
  // the service doors: double swing doors with round portholes; they burst open in the cold open
  const doors = [];
  const doorMat = mat({ colour: '#2a2522', roughness: 0.45, metalness: 0.1 });
  const portMat = basic(new THREE.Color(1.5, 1.35, 1.1), { toneMapped: false });
  for (const [dx, dz] of K.doors) for (const s of [-1, 1]) {
    const sx = Math.sign(dx);
    const pivot = new THREE.Group(); pivot.position.set(dx, y0, dz + s * kdoorGap);
    const leaf = new THREE.Mesh(BAG.add(box(0.06, 2.25, kdoorGap - 0.02, [0, 1.13, -s * kdoorGap / 2])), doorMat);
    const port = new THREE.Mesh(BAG.add(new THREE.CircleGeometry(0.15, 16)), portMat);
    port.position.set(sx * 0.035, 1.55, -s * kdoorGap / 2); port.rotation.y = sx * Math.PI / 2;
    pivot.add(leaf, port);
    group.add(pivot);
    doors.push({ pivot, side: s, sx, open: 0, vel: 0, target: 0 });
  }
  f60.solid(K.x[0], K.x[1], K.z[1] - 0.1, K.z[1] + 0.1, kh, 'plastic');
  f60.cells(K.x[0], K.x[1], K.z[1], -7.9, CELL.WALL);                        // the sliver between the kitchen and the core
  for (const [x, a, b] of sideSegs) f60.solid(x - 0.1, x + 0.1, a, b, kh, 'plastic');
  f60.box(-8.1, -7.9, y0 + 2.3, y0 + kh, K.doors[0][1] - kdoorGap, K.doors[0][1] + kdoorGap, 'plastic');
  f60.box(7.9, 8.1, y0 + 2.3, y0 + kh, K.doors[1][1] - kdoorGap, K.doors[1][1] + kdoorGap, 'plastic');
  // inside the kitchen: stainless counters and a pass (walkable between them)
  f60.free(K.x[0] + 0.1, K.x[1] - 0.1, K.z[0], K.z[1] - 0.1);
  for (const [dx, dz] of K.doors) f60.free(dx - 0.2, dx + 0.2, dz - kdoorGap + 0.05, dz + kdoorGap - 0.05);
  const counters = [[-6.5, -4.5, -19.5, -11], [4.5, 6.5, -19.5, -11], [-2.5, 2.5, -15.5, -13.5]];
  const cg = [];
  for (const [x0, x1, z0, z1] of counters) { cg.push(box(x1 - x0, 0.9, z1 - z0, [(x0 + x1) / 2, y0 + 0.45, (z0 + z1) / 2])); f60.solid(x0, x1, z0, z1, 0.9, 'metal', CELL.LOW); }
  group.add(new THREE.Mesh(BAG.add(merge(cg)), mat({ colour: '#b9bdc0', roughness: 0.25, metalness: 0.9 })));
  const kl = new THREE.Mesh(BAG.add(box(10, 0.05, 0.3, [0, K.ceil - 0.06, -14])), basic(new THREE.Color(2.4, 2.4, 2.3), { toneMapped: false }));
  group.add(kl); emissive.push(kl.material);

  // ---------------------------------------------------------------- the bars on their glass-floored platforms
  const B = LV.BARS, barRise = B.y - y0;
  const platGlass = [], platFrame = [], barGeos = [], bottleSpots = [];
  for (const sx of [-1, 1]) {
    const x0 = sx * B.x[0], x1 = sx * B.x[1], xa = Math.min(x0, x1), xb = Math.max(x0, x1), cx = (xa + xb) / 2, zc = (B.z[0] + B.z[1]) / 2;
    platGlass.push(box(xb - xa, 0.05, B.z[1] - B.z[0], [cx, B.y - 0.025, zc]));
    platFrame.push(box(xb - xa, barRise - 0.05, 0.12, [cx, y0 + (barRise - 0.05) / 2, B.z[1]]), box(0.12, barRise - 0.05, B.z[1] - B.z[0], [sx > 0 ? xa : xb, y0 + (barRise - 0.05) / 2, zc]));
    // two steps up across the platform's south edge
    platFrame.push(box(xb - xa, barRise / 3, 0.35, [cx, y0 + barRise / 6, B.z[1] + 0.52]), box(xb - xa, barRise * 2 / 3, 0.35, [cx, y0 + barRise / 3, B.z[1] + 0.17]));
    f60.raise(xa, xb, B.z[1], B.z[1] + 0.35, y0 + barRise * 2 / 3); f60.raise(xa, xb, B.z[1] + 0.35, B.z[1] + 0.7, y0 + barRise / 3);
    f60.raise(xa, xb, B.z[0], B.z[1], B.y);
    // the bar counter (an L along the north wall) with the bottle shelves behind
    const ca = sx * 10, cb = sx * 19;
    barGeos.push(roundedBox(Math.abs(cb - ca), 1.1, 0.7, 0.05, 1).translate((ca + cb) / 2, B.y + 0.55, -15.5));
    f60.solid(Math.min(ca, cb), Math.max(ca, cb), -15.85, -15.15, B.y + 1.1 - y0, 'plastic', CELL.LOW);
    for (let k = 0; k < 3; k++) barGeos.push(box(Math.abs(cb - ca), 0.04, 0.35, [(ca + cb) / 2, B.y + 1.2 + k * 0.5, -20.2]));
    for (let k = 0; k < 3; k++) for (let x = Math.min(ca, cb) + 0.2; x < Math.max(ca, cb) - 0.2; x += 0.16 + rng() * 0.1) bottleSpots.push([x, B.y + 1.22 + k * 0.5, -20.2 + (rng() - 0.5) * 0.1, 0.8 + rng() * 0.5]);
    // behind the shelves, a tempered glass screen lit from behind (2.2 m tall, panes no wider than 1.2 m)
    f60.cells(Math.min(ca, cb), Math.max(ca, cb), -20.5, -20, CELL.WALL);
    const sw = Math.abs(cb - ca), sn = Math.ceil(sw / TW), sh = y0 + 2.8 - B.y;
    for (let k = 0; k < sn; k++) {
      space.addPane({ id: 'barBack' + (sx > 0 ? 'E' : 'W') + k, kind: 'temp', centre: [Math.min(ca, cb) + sw * (k + 0.5) / sn, B.y + sh / 2, -20.45], normal: [0, 0, 1], up: [0, 1, 0], w: sw / sn - 0.03, h: sh - 0.04, level: 'f60' });
      if (k) platFrame.push(box(0.04, sh, 0.06, [Math.min(ca, cb) + sw * k / sn, B.y + sh / 2, -20.45]));
    }
    platFrame.push(box(sw, 0.06, 0.08, [(ca + cb) / 2, B.y + sh, -20.45]));
    // the platform's edge rail on the hall side (north-south): tempered glass under a dark handrail
    const ex = sx > 0 ? xa : xb, rl = B.z[1] - B.z[0], rn = Math.ceil(rl / TW);
    for (let k = 0; k < rn; k++) {
      space.addPane({ id: 'barRail' + (sx > 0 ? 'E' : 'W') + k, kind: 'temp', centre: [ex, B.y + 0.03 + 0.47, B.z[0] + rl * (k + 0.5) / rn], normal: [1, 0, 0], up: [0, 1, 0], w: rl / rn - 0.03, h: 0.94, level: 'f60' });
      if (k) platFrame.push(box(0.04, 0.98, 0.04, [ex, B.y + 0.49, B.z[0] + rl * k / rn]));
    }
    platFrame.push(box(0.07, 0.05, rl, [ex, B.y + 1.0, zc]));
    f60.box(ex - 0.05, ex + 0.05, B.y + 0.97, B.y + 1.03, B.z[0], B.z[1], 'metal', { kind: 'handrail' });
    f60.cells(ex - 0.1, ex + 0.1, B.z[0], B.z[1], CELL.WALL);
    // the glass floor: 1.5 m panels in thin dark frames (they crack, never break)
    const FP = HW.glass.FLOOR_PANEL, fnx = Math.round((xb - xa) / FP), fnz = Math.round((B.z[1] - B.z[0]) / FP), fw = (xb - xa) / fnx, fd = (B.z[1] - B.z[0]) / fnz;
    for (let i = 0; i < fnx; i++) for (let j = 0; j < fnz; j++) {
      space.addPane({ id: 'barFloor' + (sx > 0 ? 'E' : 'W') + (i * fnz + j), kind: 'floor', centre: [xa + fw * (i + 0.5), B.y, B.z[0] + fd * (j + 0.5)], normal: [0, 1, 0], up: [0, 0, -1], w: fw, h: fd, level: 'f60' });
    }
    for (let i = 1; i < fnx; i++) platFrame.push(box(0.03, 0.008, B.z[1] - B.z[0], [xa + fw * i, B.y + 0.002, zc]));
    for (let j = 1; j < fnz; j++) platFrame.push(box(xb - xa, 0.008, 0.03, [cx, B.y + 0.002, B.z[0] + fd * j]));
  }
  const glassFloorMat = mat({ colour: '#bfe0e8', roughness: 0.05, metalness: 0 }, { physical: true, transparent: true, opacity: 0.35, depthWrite: false });
  const glassFloor = new THREE.Mesh(BAG.add(merge(platGlass)), glassFloorMat);
  glassFloor.renderOrder = 2;
  group.add(glassFloor);
  group.add(new THREE.Mesh(BAG.add(merge(platFrame)), mat({ colour: '#1b1d20', roughness: 0.35, metalness: 0.7 })));
  // under the glass floor: LED strips that light it from beneath
  const under = [];
  for (const sx of [-1, 1]) for (let z = B.z[0] + 1; z < B.z[1]; z += 2) under.push(box(B.x[1] - B.x[0] - 0.4, 0.03, 0.08, [sx * (B.x[0] + B.x[1]) / 2, y0 + 0.05, z]));
  const underMat = basic(new THREE.Color(0.6, 1.4, 1.8), { toneMapped: false });
  group.add(new THREE.Mesh(BAG.add(merge(under)), underMat)); emissive.push(underMat);
  const barMat = mat({ colour: '#151515', roughness: 0.2, metalness: 0.2 }, { physical: true, clearcoat: 1 });
  group.add(new THREE.Mesh(BAG.add(merge(barGeos)), barMat));
  const bottleGeo = BAG.add(latheZ([[0, 0], [0.035, 0], [0.036, 0.16], [0.012, 0.22], [0.012, 0.28], [0, 0.28]], 8).rotateX(-Math.PI / 2));
  const bottleMat = mat({ colour: '#ffffff', roughness: 0.1, metalness: 0.2 }, { transparent: true, opacity: 0.9 });
  const bottles = new THREE.InstancedMesh(bottleGeo, bottleMat, bottleSpots.length);
  const bc = new THREE.Color(), BOTTLE = ['#5a3a12', '#1f4a24', '#c8c4b8', '#7a1a1a', '#2a2a4a', '#c99a3a'];
  bottleSpots.forEach(([x, y, z, s], i) => { _m.compose(_p.set(x, y, z), _q.identity(), _s.set(1, s, 1)); bottles.setMatrixAt(i, _m); bottles.setColorAt(i, bc.set(BOTTLE[i % BOTTLE.length])); });
  group.add(bottles);

  // ---------------------------------------------------------------- the stage, with the quartet's instruments
  const ST = LV.STAGE, stRise = ST.y - y0;
  const stageGeos = [box(ST.x[1] - ST.x[0], stRise, ST.z[1] - ST.z[0], [(ST.x[0] + ST.x[1]) / 2, y0 + stRise / 2, (ST.z[0] + ST.z[1]) / 2])];
  stageGeos.push(box(1.2, stRise / 2, 0.5, [ST.x[0] - 0.6, y0 + stRise / 4, 9.5]), box(1.2, stRise / 2, 0.5, [ST.x[1] + 0.6, y0 + stRise / 4, 9.5]));
  group.add(new THREE.Mesh(BAG.add(merge(stageGeos)), mat({ colour: '#3a1f16', roughness: 0.4, metalness: 0.05 }, { physical: true, clearcoat: 0.8 })));
  f60.raise(ST.x[0], ST.x[1], ST.z[0], ST.z[1], ST.y);
  f60.raise(ST.x[0] - 1.2, ST.x[0], 9.25, 9.75, y0 + stRise / 2); f60.raise(ST.x[1], ST.x[1] + 1.2, 9.25, 9.75, y0 + stRise / 2);
  const stageEdge = new THREE.Mesh(BAG.add(box(ST.x[1] - ST.x[0], 0.03, 0.04, [0, ST.y - 0.04, ST.z[1] + 0.01])), basic(new THREE.Color(2.4, 1.9, 1.2), { toneMapped: false }));
  group.add(stageEdge); emissive.push(stageEdge.material);
  // a lectern with a microphone for Marsh's toast
  const lect = [box(0.5, 1.1, 0.4, [0, ST.y + 0.55, 10.4]), cyl(0.008, 0.008, 0.35, [0, ST.y + 1.25, 10.25], [0.5, 0, 0], 6), xform(new THREE.SphereGeometry(0.025, 8, 6).scale(1, 1.4, 1), { pos: [0, ST.y + 1.42, 10.17] })];
  group.add(new THREE.Mesh(BAG.add(merge(lect)), mat({ colour: '#20201f', roughness: 0.35, metalness: 0.4 })));
  // instruments: violins and a viola (scaled pear bodies) laid on chairs, a cello on its side, music stands
  const wood = mat({ colour: '#7a3a14', roughness: 0.3, metalness: 0.05 }, { physical: true, clearcoat: 1 });
  const fiddle = (s) => {
    const b = xform(new THREE.SphereGeometry(0.1, 14, 10).scale(1, 0.22, 1.75), {});
    const neck = box(0.035, 0.02, 0.28, [0, 0.015, -0.3]), scroll = xform(new THREE.TorusGeometry(0.02, 0.007, 5, 10), { pos: [0, 0.02, -0.46], rot: [0, Math.PI / 2, 0] });
    return xform(merge([b, neck, scroll]), { scale: [s, s, s] });
  };
  const instGeos = [], standGeos = [], chairGeos = [];
  const seats = [[-3, 9.0, 0.3], [-1, 9.4, 0.1], [1, 9.4, -0.1], [3, 9.0, -0.3]];
  seats.forEach(([x, z, yaw], i) => {
    chairGeos.push(box(0.45, 0.05, 0.45, [x, ST.y + 0.46, z]), box(0.45, 0.5, 0.05, [x, ST.y + 0.73, z + 0.22]));
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) chairGeos.push(box(0.03, 0.46, 0.03, [x + dx, ST.y + 0.23, z + dz]));
    standGeos.push(cyl(0.01, 0.01, 1.1, [x, ST.y + 0.55, z - 0.6], null, 6), box(0.5, 0.35, 0.02, [x, ST.y + 1.15, z - 0.6], [-0.45, 0, 0]));
    if (i < 3) instGeos.push(xform(fiddle(i === 2 ? 1.15 : 1), { pos: [x, ST.y + 0.5, z], rot: [0, yaw + 0.4, 0] }));
  });
  instGeos.push(xform(fiddle(3.4), { pos: [3.6, ST.y + 0.12, 9.9], rot: [0, -0.9, Math.PI / 2 - 0.05] }));
  group.add(new THREE.Mesh(BAG.add(merge(instGeos)), wood));
  group.add(new THREE.Mesh(BAG.add(merge(standGeos.concat(chairGeos))), mat({ colour: '#111111', roughness: 0.4, metalness: 0.6 })));

  // ---------------------------------------------------------------- the round tables, chairs and place settings
  const tables = tableLayout(rng);
  const clothGeo = BAG.add(latheZ([[0, 0.02], [LV.TABLE_D / 2 + 0.06, 0.02], [LV.TABLE_D / 2 + 0.03, 0.74], [LV.TABLE_D / 2, 0.76], [0, 0.76]], 32).rotateX(-Math.PI / 2));
  const clothMat = mat({ colour: '#ffffff', roughness: 0.85 }, { map: clothTexture() });
  const cloths = new THREE.InstancedMesh(clothGeo, clothMat, tables.length);
  const chairGeo = BAG.add(merge([roundedBox(0.44, 0.06, 0.44, 0.02, 1).translate(0, 0.46, 0), roundedBox(0.44, 0.52, 0.05, 0.02, 1).translate(0, 0.74, 0.2),
    box(0.03, 0.46, 0.03, [-0.19, 0.23, -0.19]), box(0.03, 0.46, 0.03, [0.19, 0.23, -0.19]), box(0.03, 0.46, 0.03, [-0.19, 0.23, 0.19]), box(0.03, 0.46, 0.03, [0.19, 0.23, 0.19])]));
  const nChairs = tables.reduce((n, t) => n + t.chairs.length, 0);
  const chairs = new THREE.InstancedMesh(chairGeo, mat({ colour: '#c8a45a', roughness: 0.35, metalness: 0.8 }), nChairs);
  const plateGeo = BAG.add(cyl(0.13, 0.1, 0.015, [0, 0, 0], null, 18));
  const glassGeo = BAG.add(latheZ([[0, 0], [0.035, 0], [0.004, 0.01], [0.004, 0.1], [0.02, 0.12], [0.03, 0.2], [0, 0.2]], 10).rotateX(-Math.PI / 2));
  const plates = new THREE.InstancedMesh(plateGeo, mat({ colour: '#f8f8f4', roughness: 0.2 }), tables.length * 8);
  const glasses = new THREE.InstancedMesh(glassGeo, mat({ colour: '#e8f4ff', roughness: 0.05 }, { transparent: true, opacity: 0.45, depthWrite: false }), tables.length * 8);
  const candleGeo = BAG.add(merge([cyl(0.06, 0.08, 0.04, [0, 0.02, 0]), cyl(0.02, 0.02, 0.18, [0, 0.13, 0], null, 8)]));
  const candles = new THREE.InstancedMesh(candleGeo, mat({ colour: '#d4b46a', roughness: 0.3, metalness: 0.9 }), tables.length);
  const flames = [];
  // two layouts for the chairs and glasses: laid for the gala, and knocked about after the takeover (the default)
  const tidy = { chairs: new Float32Array(nChairs * 16), glasses: new Float32Array(tables.length * 8 * 16) };
  let ci = 0, pi = 0;
  tables.forEach((t, i) => {
    _m.makeTranslation(t.x, y0, t.z); cloths.setMatrixAt(i, _m);
    _m.makeTranslation(t.x, y0 + 0.78, t.z); candles.setMatrixAt(i, _m);
    flames.push({ pos: [t.x, y0 + 1.03, t.z], colour: '#ffb060', size: 0.2, mode: 0 });
    for (const c of t.chairs) {
      _m.compose(_p.set(c.x, y0, c.z), _q.setFromEuler(_e.set(0, c.yaw, 0)), _s.set(1, 1, 1));
      _m.toArray(tidy.chairs, ci * 16);
      if (c.over) _m.compose(_p.set(c.x, y0 + 0.22, c.z), _q.setFromEuler(_e.set(-Math.PI / 2, c.yaw, 0, 'YXZ')), _s.set(1, 1, 1));
      chairs.setMatrixAt(ci++, _m);
    }
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, r = LV.TABLE_D / 2 - 0.22;
      _m.makeTranslation(t.x + Math.cos(a) * r, y0 + 0.775, t.z + Math.sin(a) * r); plates.setMatrixAt(pi, _m);
      const knocked = rng() < 0.25;
      _m.makeTranslation(t.x + Math.cos(a + 0.3) * (r - 0.12), y0 + 0.77, t.z + Math.sin(a + 0.3) * (r - 0.12));
      _m.toArray(tidy.glasses, pi * 16);
      if (knocked) _m.compose(_p.set(t.x + Math.cos(a + 0.3) * (r - 0.05), y0 + 0.8, t.z + Math.sin(a + 0.3) * (r - 0.05)), _q.setFromEuler(_e.set(Math.PI / 2, rng() * 6, 0, 'YXZ')), _s.set(1, 1, 1));
      glasses.setMatrixAt(pi++, _m);
    }
    f60.solid(t.x - LV.TABLE_D / 2, t.x + LV.TABLE_D / 2, t.z - LV.TABLE_D / 2, t.z + LV.TABLE_D / 2, 0.76, 'cloth', CELL.LOW);
  });
  for (const m of [cloths, chairs, plates, glasses, candles]) { m.instanceMatrix.needsUpdate = true; m.castShadow = false; m.receiveShadow = true; group.add(m); }
  const messy = { chairs: chairs.instanceMatrix.array.slice(), glasses: glasses.instanceMatrix.array.slice() };
  const candlePts = lightPoints(flames, { time: STORM_U.uTime });
  group.add(candlePts);

  // ---------------------------------------------------------------- the chandeliers
  const chandeliers = LV.CHANDELIERS.map(([x, y, z], i) => {
    const c = chandelier(100 + i);
    // hung from the ceiling: the pivot is at the ceiling, the body 1.7 m below
    const pivot = new THREE.Group(); pivot.position.set(x, yC, z);
    c.root.position.y = y - yC;
    pivot.add(c.root);
    group.add(pivot);
    emissive.push(c.bulbMat);
    return Object.assign(c, { pivot, ax: 0, az: 0, vx: 0, vz: 0, len: yC - y });
  });

  // ---------------------------------------------------------------- the hall's ambient light and window wash
  const hemi = new THREE.HemisphereLight('#ffe6c4', '#2a2420', 0.9);
  hemi.position.set(0, yM, 0);
  group.add(hemi);
  const lights = [hemi, ...chandeliers.map((c) => c.light)];
  const baseI = lights.map((l) => l.intensity);
  const baseCol = emissive.map((m) => m.color.clone());

  let power = 1;
  return {
    group, chandeliers, lights, tables, doors, emissive,
    stage: { x: 0, y: ST.y, z: 10.4 },
    /** 1 = lit, 0 = dark (the power cut: 10% red emergency light comes from the tower's own lighting). */
    setPower(k) {
      power = k;
      lights.forEach((l, i) => { l.intensity = baseI[i] * (l.isHemisphereLight ? 0.1 + 0.9 * k : k); });
      emissive.forEach((m, i) => m.color.copy(baseCol[i]).multiplyScalar(0.02 + 0.98 * k));
      for (const c of chandeliers) c.sparkle.visible = k > 0.2;
      downPts.visible = k > 0.2;
    },
    get power() { return power; },
    /** The tables as laid for the gala (true), or knocked about after the takeover (false, the default). */
    setTidy(on) {
      const src = on ? tidy : messy;
      chairs.instanceMatrix.array.set(src.chairs); chairs.instanceMatrix.needsUpdate = true;
      glasses.instanceMatrix.array.set(src.glasses); glasses.instanceMatrix.needsUpdate = true;
    },
    /** Set a chandelier swinging (a kick in radians). */
    swing(i, amp, dir = 0) { const c = chandeliers[i]; if (!c) return; c.vx += Math.cos(dir) * amp; c.vz += Math.sin(dir) * amp; },
    /** Open a service door pair (k 0..1; a kick swings them hard). */
    kickDoors(i, k = 1) { for (const d of doors.slice(i * 2, i * 2 + 2)) { d.vel += 9 * k; d.target = 0; } },
    update(dt) {
      if (!group.visible || !groups.f60.visible) return;
      const g = 9.81;
      for (const c of chandeliers) {
        c.vx += (-g / c.len * Math.sin(c.ax)) * dt; c.vz += (-g / c.len * Math.sin(c.az)) * dt;
        c.vx *= Math.exp(-0.12 * dt); c.vz *= Math.exp(-0.12 * dt);
        c.ax += c.vx * dt; c.az += c.vz * dt;
        c.pivot.rotation.set(c.az, 0, -c.ax);
      }
      for (const d of doors) {
        d.vel += (-24 * d.open - 3.5 * d.vel) * dt;
        d.open = Math.max(-1.7, Math.min(1.7, d.open + d.vel * dt));
        d.pivot.rotation.y = -d.side * d.sx * d.open;
      }
    }
  };
}
