// The tower's interiors, dressed on top of the structure tower.js builds (slabs, core, stairs). Each floor's visuals go
// into its level group so the floor visibility system can draw only the player's floor and its neighbours; each also
// fills its level's collision grid, round colliders, raised platforms and nav links.
//
// The Sky Lounge (floors 60 and 61): a double-height ballroom with a U-shaped mezzanine, white marble, gold-leaf ceiling
// coffers, five crystal chandeliers, eighteen round tables, a stage with the quartet's instruments, two bars on glass
// floored platforms and the kitchen with its service doors.
// The working floors: the floor 63 plant room (chillers, pumps, green pipe runs, cable trays, the main switchgear,
// steam vents, caged ladders and grated walkways), the floor 62 executive floor (open-plan desks, tempered-glass
// meeting rooms, reception, Rook's corner office with its CCTV wall and the access card), the L2 express shaft
// (concrete, guide rails, hoist cables, the counterweight, sills and landing doors, the car far below) and the floor 59
// vault floor (server racks in tempered-glass cages, status LEDs, cold-aisle fog, the vault door with the drill rig, the
// data core, the security office). Each returns setPower(k) for the power cut: its lamps, panels and screens dimmed,
// red emergency lamps lit (the CCTV walls run on battery).
import * as THREE from 'three';
import { HW, HW_MATERIALS } from '../config.js';
import { CELL } from '../space.js';
import { BAG, mat, basic, canvas, canvasTex, lightPoints, textCanvas } from './kit.js';
import { merge, roundedBox, xform, latheZ } from '../../../models/geom.js';
import { STORM_U } from '../systems/storm.js';
import { floorHoles, ceilHoles } from './tower.js';
import { mulberry32 } from '../../../utils.js';

const LV = HW.lounge, LEV = HW.levels;
const box = (w, h, d, pos, rot) => xform(new THREE.BoxGeometry(w, h, d), { pos, rot });
const cyl = (rt, rb, h, pos, rot, seg = 16) => xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos, rot });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

/**
 * The stretches of a beam 0.3 m wide running along axis ('x' or 'z') from a to b at the other coordinate c that keep
 * clear of the openings [x0, x1, z0, z1].
 */
function clipRun(a, b, c, holes, axis) {
  let segs = [[a, b]];
  for (const h of holes) {
    const [lo, hi, o0, o1] = axis === 'x' ? h : [h[2], h[3], h[0], h[1]];
    if (c + 0.15 <= o0 || c - 0.15 >= o1) continue;
    segs = segs.flatMap(([s0, s1]) => [[s0, Math.min(s1, lo)], [Math.max(s0, hi), s1]]).filter(([s0, s1]) => s1 - s0 > 0.05);
  }
  return segs;
}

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
  const fg = footPlane(0, floorHoles('f60'));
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
  const ceil = new THREE.Mesh(BAG.add(footPlane(0, ceilHoles('f61'), true)), mat({ colour: '#ffffff', roughness: 0.5, metalness: 0.3 }, { map: ct }));
  ceil.position.y = yC + 0.02;
  group.add(ceil);
  const beams = [];
  // (none across the stair wells' flights or the express shaft)
  const holes = ceilHoles('f61');
  for (let k = -18; k <= 18; k += 6) {
    for (const [a, b] of clipRun(-21, 21, k, holes, 'x')) beams.push(box(b - a, 0.35, 0.3, [(a + b) / 2, yC - 0.15, k]));
    for (const [a, b] of clipRun(-21, 21, k, holes, 'z')) beams.push(box(0.3, 0.35, b - a, [k, yC - 0.15, (a + b) / 2]));
  }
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
  // a violin-family instrument lying on its back, neck to -z (s: size, a violin's 0.356 m body at 1; d: rib depth): the
  // waisted body (upper and lower bouts, C-bouts) extruded with rounded edges, f-holes, the neck, fingerboard, pegbox
  // and scroll, the bridge, tailpiece and pegs (ebony)
  const outline = new THREE.SplineCurve([[0, 0], [0.07, 0.006], [0.102, 0.045], [0.103, 0.1], [0.085, 0.14], [0.06, 0.168], [0.062, 0.2], [0.082, 0.232],
    [0.086, 0.282], [0.07, 0.328], [0.032, 0.352], [0, 0.356]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(36);
  const bodyShape = new THREE.Shape([...outline, ...outline.slice(1, -1).reverse().map((v) => new THREE.Vector2(-v.x, v.y))]);
  const fiddle = (s, d = 1) => {
    const body = new THREE.ExtrudeGeometry(bodyShape, { depth: 0.026 * d, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.005, bevelSegments: 2, curveSegments: 4 })
      .rotateX(-Math.PI / 2).translate(0, -0.013 * d, 0.178);
    const top = 0.013 * d + 0.009;
    const w = [body, box(0.03, 0.022, 0.13, [0, top - 0.004, -0.24]), box(0.024, 0.03, 0.07, [0, top + 0.004, -0.34]),
      xform(new THREE.TorusGeometry(0.016, 0.006, 6, 12, Math.PI * 1.6), { pos: [0, top + 0.012, -0.385], rot: [0, Math.PI / 2, 0] })];
    const e = [box(0.044, 0.008, 0.27, [0, top + 0.018, -0.17], [-0.04, 0, 0]), box(0.036, 0.006, 0.11, [0, top + 0.006, 0.115]),
      box(0.04, 0.026, 0.004, [0, top + 0.013, 0.02]), box(0.003, 0.002, 0.06, [-0.042, top + 0.001, 0.02], [0, 0.12, 0]), box(0.003, 0.002, 0.06, [0.042, top + 0.001, 0.02], [0, -0.12, 0])];
    for (const k of [0, 1]) for (const sx of [-1, 1]) e.push(cyl(0.004, 0.006, 0.06, [sx * 0.03, top + 0.004, -0.325 - k * 0.025], [0, 0, Math.PI / 2], 6));
    const sc = { scale: [s, s * d, s] };
    return { wood: xform(merge(w), sc), ebony: xform(merge(e), sc) };
  };
  const instGeos = [], ebonyGeos = [], standGeos = [], chairGeos = [];
  const lay = (f, o) => { instGeos.push(xform(f.wood, o)); ebonyGeos.push(xform(f.ebony, o)); };
  const seats = [[-3, 9.0, 0.3], [-1, 9.4, 0.1], [1, 9.4, -0.1], [3, 9.0, -0.3]];
  seats.forEach(([x, z, yaw], i) => {
    chairGeos.push(box(0.45, 0.05, 0.45, [x, ST.y + 0.46, z]), box(0.45, 0.5, 0.05, [x, ST.y + 0.73, z + 0.22]));
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) chairGeos.push(box(0.03, 0.46, 0.03, [x + dx, ST.y + 0.23, z + dz]));
    standGeos.push(cyl(0.01, 0.01, 1.1, [x, ST.y + 0.55, z - 0.6], null, 6), box(0.5, 0.35, 0.02, [x, ST.y + 1.15, z - 0.6], [-0.45, 0, 0]));
    if (i < 3) lay(fiddle(i === 2 ? 1.15 : 1), { pos: [x, ST.y + 0.51, z], rot: [0, yaw + 0.4, 0] });
  });
  // the cello on its side by the fourth chair (its endpin out), the bow beside it
  lay(fiddle(2.1, 2.2), { pos: [3.6, ST.y + 0.225, 9.9], rot: [0, -0.9, Math.PI / 2] });
  // its endpin out of the tail (0.374 m from its centre along its length), the bow on the boards beside it
  ebonyGeos.push(box(0.008, 0.008, 0.12, [3.6 - 0.434 * Math.sin(0.9), ST.y + 0.225, 9.9 + 0.434 * Math.cos(0.9)], [0, -0.9, 0]));
  ebonyGeos.push(box(0.006, 0.008, 0.72, [3.1, ST.y + 0.006, 10.35], [0, 0.5, 0]));
  group.add(new THREE.Mesh(BAG.add(merge(instGeos)), wood));
  group.add(new THREE.Mesh(BAG.add(merge(ebonyGeos)), mat({ colour: '#0d0b0a', roughness: 0.35 })));
  group.add(new THREE.Mesh(BAG.add(merge(standGeos.concat(chairGeos))), mat({ colour: '#111111', roughness: 0.4, metalness: 0.6 })));

  // ---------------------------------------------------------------- the backdrop on the core's south face
  // a pleated midnight velvet drape from the stage to a gilt pelmet (it also closes the core's south entrance, a dead
  // end on this floor), the gala's banner on it, warm uplighters washing up the folds, and a tall arrangement of white
  // flowers on a plinth either side, clear of the stage steps
  const DR = { x: [-6.6, 6.6], y: [ST.y, ST.y + 6.0], z: 8.2 };
  {
    const w = DR.x[1] - DR.x[0], h = DR.y[1] - DR.y[0];
    const dg = new THREE.PlaneGeometry(w, h, 160, 1), dp = dg.attributes.position;
    for (let i = 0; i < dp.count; i++) { const x = dp.getX(i); dp.setZ(i, Math.sin(x * Math.PI * 2 / 0.34) * 0.045 + Math.sin(x * 1.3) * 0.012); }
    dg.computeVertexNormals();
    dg.translate((DR.x[0] + DR.x[1]) / 2, (DR.y[0] + DR.y[1]) / 2, DR.z);
    group.add(new THREE.Mesh(BAG.add(dg), mat({ colour: '#161b30', roughness: 0.92 }, { physical: true, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color('#5a6aa8') })));
    const gilt = mat({ colour: '#c9a352', roughness: 0.3, metalness: 1 });
    group.add(new THREE.Mesh(BAG.add(merge([
      roundedBox(w + 0.5, 0.26, 0.16, 0.03, 2).translate(0, DR.y[1] + 0.13, DR.z + 0.02),
      box(w + 0.5, 0.025, 0.03, [0, DR.y[1] - 0.02, DR.z + 0.1])
    ])), gilt));
    // the banner: the foundation's name over the night's title, gold on the velvet
    const bc = canvas(1024, 320), bg = bc.getContext('2d');
    bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillStyle = '#e8c97a'; bg.shadowColor = '#ffdf9a'; bg.shadowBlur = 10;
    bg.font = '300 44px "Helvetica Neue", Arial, sans-serif'; bg.fillText('T H E   H A L C Y O N   F O U N D A T I O N', 512, 62);
    bg.font = '300 128px Georgia, "Times New Roman", serif'; bg.fillText('Winter Gala', 512, 186);
    bg.fillRect(212, 112, 600, 2); bg.fillRect(312, 268, 400, 2);
    bg.beginPath(); bg.arc(512, 268, 7, 0, Math.PI * 2); bg.fill();
    const banner = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(4.8, 1.5)), basic(new THREE.Color(1.15, 1.08, 0.95), { map: canvasTex(bc), transparent: true, depthWrite: false, toneMapped: false }));
    banner.position.set(0, ST.y + 3.9, DR.z + 0.08);
    group.add(banner); emissive.push(banner.material);
    // the uplighters on the stage's back edge and the warm fans of light they throw up the folds
    const wc = canvas(64, 128), wg = wc.getContext('2d'), gr = wg.createRadialGradient(32, 128, 2, 32, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    wg.fillStyle = gr; wg.fillRect(0, 0, 64, 128);
    const washMat = basic(new THREE.Color(0.2, 0.12, 0.05), { map: canvasTex(wc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const washGeos = [], canGeos = [];
    for (let x = -5.85; x <= 5.86; x += 1.95) {
      washGeos.push(new THREE.PlaneGeometry(1.0, 3.0).translate(x, ST.y + 1.5, DR.z + 0.075));
      canGeos.push(cyl(0.06, 0.07, 0.12, [x, ST.y + 0.06, DR.z + 0.2], [-0.35, 0, 0], 10));
    }
    group.add(new THREE.Mesh(BAG.add(merge(washGeos)), washMat)); emissive.push(washMat);
    group.add(new THREE.Mesh(BAG.add(merge(canGeos)), mat({ colour: '#151515', roughness: 0.5, metalness: 0.7 })));
    // the flowers: a marble plinth, a gilt urn and a dome of white and blush blooms trailing ivy
    const plinthGeos = [], urnGeos = [], white = [], blush = [], ivy = [];
    const urn = latheZ([[0, 0], [0.1, 0], [0.08, 0.06], [0.15, 0.2], [0.19, 0.34], [0.17, 0.38], [0, 0.38]], 18).rotateX(-Math.PI / 2);
    for (const sx of [-1, 1]) {
      const px = sx * 6.95, pz = 8.58, top = y0 + 1.1;
      plinthGeos.push(cyl(0.2, 0.24, 1.0, [px, y0 + 0.5, pz], null, 20), cyl(0.27, 0.27, 0.06, [px, y0 + 1.03, pz], null, 20), cyl(0.28, 0.28, 0.05, [px, y0 + 0.025, pz], null, 20));
      urnGeos.push(urn.clone().translate(px, top - 0.04, pz));
      for (let i = 0; i < 70; i++) {
        const u = rng(), th = rng() * Math.PI * 2, el = Math.acos(1 - u * 1.15), r = 0.42 + rng() * 0.05;
        const x = px + Math.sin(el) * Math.cos(th) * r, y = top + 0.36 + Math.cos(el) * r * 0.9, z = pz + Math.sin(el) * Math.sin(th) * r;
        const s = 0.05 + rng() * 0.035, bloom = new THREE.IcosahedronGeometry(s, 1).scale(1, 0.8, 1).translate(x, y, z);
        (rng() < 0.3 ? blush : white).push(bloom);
      }
      for (let i = 0; i < 16; i++) {
        const th = rng() * Math.PI * 2, len = 0.3 + rng() * 0.45;
        for (let k = 0; k < 5; k++) {
          const f = k / 4, r = 0.36 + f * 0.1, y = top + 0.3 - f * len;
          ivy.push(new THREE.SphereGeometry(0.035, 6, 4).scale(1.4, 0.4, 1).rotateY(th + k).translate(px + Math.cos(th) * r, y, pz + Math.sin(th) * r));
        }
      }
      f60.cells(px - 0.32, px + 0.32, pz - 0.32, pz + 0.32, CELL.WALL);
    }
    group.add(new THREE.Mesh(BAG.add(merge(plinthGeos)), mat({ colour: '#ece8e0', roughness: 0.25 }, { physical: true, clearcoat: 0.6 })));
    group.add(new THREE.Mesh(BAG.add(merge(urnGeos)), gilt));
    group.add(new THREE.Mesh(BAG.add(merge(white)), mat({ colour: '#f6f3ea', roughness: 0.75 })));
    group.add(new THREE.Mesh(BAG.add(merge(blush)), mat({ colour: '#e9c3c0', roughness: 0.75 })));
    group.add(new THREE.Mesh(BAG.add(merge(ivy)), mat({ colour: '#2c4a26', roughness: 0.6 })));
    // the entrance behind the drape is shut to feet
    f60.cells(-1, 1, 7.7, DR.z + 0.1, CELL.WALL);
  }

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

  let power = 1, setPowerDone = false;
  return {
    group, chandeliers, lights, tables, doors, emissive, hemi,
    stage: { x: 0, y: ST.y, z: 10.4 },
    /**
     * 1 = lit, 0 = dark (the power cut: 10% red emergency light comes from the tower's own rig). here: how much the
     * hall's lights count (the power system fades them out while the camera is on another floor).
     */
    setPower(k, here = 1) {
      lights.forEach((l, i) => { l.intensity = baseI[i] * (l.isHemisphereLight ? 0.1 + 0.9 * k : k) * here; });
      if (k === power && emissive.length && setPowerDone) return;
      power = k; setPowerDone = true;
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

// ================================================================ the working floors: shared pieces
const CORE = HW.core, PL = HW.plant, EX = HW.exec, VA = HW.vault, SH = HW.shaft;
const TW = HW.tower;

/**
 * What the power cut switches: lamp materials (dimmed to offK), real lights (to 0), glows shown only with power, and
 * the red emergency lamps (lit only without it). set(k): 1 = power, 0 = cut.
 */
function powered() {
  const mats = [], lights = [], vis = [], emerg = [];
  return {
    mat(m, offK = 0.03) { mats.push({ m, c: m.color.clone(), offK }); return m; },
    light(l) { lights.push({ l, i: l.intensity }); return l; },
    show(o) { vis.push(o); return o; },
    emergency(m) { emerg.push({ m, c: m.color.clone() }); m.color.multiplyScalar(0.05); return m; },
    set(k) {
      for (const e of mats) e.m.color.copy(e.c).multiplyScalar(e.offK + (1 - e.offK) * k);
      for (const e of lights) e.l.intensity = e.i * k;
      for (const o of vis) o.visible = k > 0.2;
      for (const e of emerg) e.m.color.copy(e.c).multiplyScalar(0.05 + 0.95 * (1 - k));
    }
  };
}

/**
 * The floor plate's outline (chamfered square) as a flat plane at y 0 facing up (or down), with rectangular holes
 * [x0, x1, z0, z1]. UVs in metres / tile, or 0..1 over the footprint when tile is 0.
 */
function footPlane(tile, holes = [], down = false) {
  // facing down: build it facing up with the holes mirrored in z, then turn it over about the x axis
  if (down) return footPlane(tile, holes.map(([x0, x1, z0, z1]) => [x0, x1, -z1, -z0])).rotateX(Math.PI);
  const h = HW.tower.HALF, c = HW.tower.CHAMFER, sh = new THREE.Shape();
  // shape (x, y) with y = -z, so after rotateX(-90 deg) it lies in the TF xz plane facing up
  sh.moveTo(-h + c, h); sh.lineTo(h - c, h); sh.lineTo(h, h - c); sh.lineTo(h, -h + c); sh.lineTo(h - c, -h); sh.lineTo(-h + c, -h); sh.lineTo(-h, -h + c); sh.lineTo(-h, h - c); sh.closePath();
  for (const [x0, x1, z0, z1] of holes) { const p = new THREE.Path(); p.moveTo(x0, -z0); p.lineTo(x0, -z1); p.lineTo(x1, -z1); p.lineTo(x1, -z0); p.closePath(); sh.holes.push(p); }
  const g = new THREE.ShapeGeometry(sh, 1).rotateX(-Math.PI / 2);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, tile ? p.getX(i) / tile : (p.getX(i) + h) / (2 * h), tile ? p.getZ(i) / tile : (p.getZ(i) + h) / (2 * h));
  return g;
}

/** A tiling canvas texture: base colour, then draw(g, w, h, rnd) on top. */
function tileTex(w, h, base, draw, seed = 1) {
  const c = canvas(w, h), g = c.getContext('2d'), rnd = mulberry32(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  draw(g, w, h, rnd);
  const t = canvasTex(c, { repeat: [1, 1] });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function speckle(g, w, h, rnd, n, a, light = true) {
  for (let i = 0; i < n; i++) { const v = light ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${(rnd() * a).toFixed(3)})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
}
/** Steel floor grating: bearing bars and cross rods over a dark void. */
function gratingTexture() {
  return tileTex(128, 128, '#15171a', (g, w, h) => {
    g.fillStyle = '#5d6266';
    for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h);
    g.fillStyle = '#4a4f53';
    for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 2);
  }, 3);
}
function concreteTexture(base = '#55585b') {
  return tileTex(128, 128, base, (g, w, h, rnd) => { speckle(g, w, h, rnd, 900, 0.12, true); speckle(g, w, h, rnd, 900, 0.18, false); }, 7);
}
function carpetTexture() {
  return tileTex(128, 128, '#2b3340', (g, w, h, rnd) => {
    speckle(g, w, h, rnd, 2200, 0.1, true); speckle(g, w, h, rnd, 1600, 0.2, false);
    g.strokeStyle = 'rgba(120,140,170,0.12)'; g.lineWidth = 2;
    for (let i = -h; i < w; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); }
  }, 11);
}
/** Raised-floor tiles in the server hall: 0.6 m squares with perforations and dark seams. */
function raisedFloorTexture() {
  return tileTex(128, 128, '#9aa0a6', (g, w, h, rnd) => {
    speckle(g, w, h, rnd, 500, 0.08, false);
    g.fillStyle = 'rgba(40,44,48,0.55)';
    for (let y = 18; y < h - 12; y += 8) for (let x = 18; x < w - 12; x += 8) g.fillRect(x, y, 3, 3);
    g.fillStyle = '#2a2e33'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
  }, 13);
}
/** The switchgear's front: louvres, door seams, a label plate and a mimic line. */
function cabinetTexture() {
  return tileTex(128, 256, '#a9b0b6', (g, w, h, rnd) => {
    speckle(g, w, h, rnd, 300, 0.07, false);
    g.strokeStyle = '#6b7278'; g.lineWidth = 2; g.strokeRect(6, 6, w - 12, h - 12); g.beginPath(); g.moveTo(6, h * 0.55); g.lineTo(w - 6, h * 0.55); g.stroke();
    g.fillStyle = '#5e656b'; for (let y = h * 0.8; y < h - 14; y += 6) g.fillRect(20, y, w - 40, 3);
    g.fillStyle = '#f2f2ee'; g.fillRect(24, 20, w - 48, 16); g.fillStyle = '#222'; g.font = 'bold 11px monospace'; g.fillText('MV-' + (1 + Math.floor(rnd() * 9)) + '0' + (1 + Math.floor(rnd() * 9)), 30, 32);
    g.fillStyle = '#c2312b'; g.fillRect(20, 60, w - 40, 3); g.fillRect(w / 2 - 1, 60, 3, 60);
  }, 17);
}
/** A server rack's front: unit seams, vent mesh and the odd label. */
function rackTexture() {
  return tileTex(128, 256, '#121417', (g, w, h, rnd) => {
    for (let y = 8; y < h - 8; y += 11) {
      g.fillStyle = rnd() < 0.5 ? '#1b1e22' : '#202429'; g.fillRect(8, y, w - 16, 9);
      g.fillStyle = 'rgba(90,96,104,0.5)'; for (let x = 14; x < w - 30; x += 4) g.fillRect(x, y + 3, 2, 3);
      if (rnd() < 0.2) { g.fillStyle = '#e8e8e0'; g.fillRect(w - 26, y + 2, 12, 5); }
    }
    g.fillStyle = '#2b2f35'; g.fillRect(0, 0, 6, h); g.fillRect(w - 6, 0, 6, h);
  }, 19);
}
/** Diagonal hazard stripes, for floor markings and the breaker. */
function stripeTexture(a = '#d8b21e', b = '#141414') {
  return tileTex(64, 64, a, (g, w, h) => { g.fillStyle = b; for (let i = -h; i < w; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 + h, h); g.lineTo(i + h, h); g.closePath(); g.fill(); } }, 23);
}
function chainLinkTexture() {
  const c = canvas(64, 64), g = c.getContext('2d');
  g.strokeStyle = '#b8bcc0'; g.lineWidth = 3;
  for (let i = -64; i < 64; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
  const t = canvasTex(c, { repeat: [1, 1] });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** A green EXIT sign on battery, facing along +X of its own frame. */
function exitSign() {
  const t = canvasTex(textCanvas('EXIT', { w: 256, h: 96, font: '900 70px "Arial Black", Impact, sans-serif', colour: '#e8fff0', bg: '#0f8a3c' }));
  return BAG.add(new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false }));
}
/** A grid of flat light panels (x, z centres) at height y: one geometry. */
function panels(xs, zs, y, w, d, keep) {
  const geos = [];
  for (const x of xs) for (const z of zs) if (keep(x, z)) geos.push(box(w, 0.03, d, [x, y, z]));
  return merge(geos);
}
const range = (a, b, step) => { const out = []; for (let v = a; v <= b + 1e-6; v += step) out.push(+v.toFixed(3)); return out; };
const outsideCore = (x, z, m = 0.6) => Math.abs(x) > 8 + m || Math.abs(z) > 8 + m;

/**
 * A run of tempered glass from a to b ([x, z]) on a level: panes no wider than panelW (the glass system draws and
 * breaks them) from the floor to h, their grid cells GLASS until they break, and the slim frame (mullions, a head
 * rail that stops rounds) as geometry pushed to frames.
 */
function glassRun(space, lev, idBase, a, b, h, panelW, frames) {
  const [ax, az] = a, [bx, bz] = b, len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / panelW));
  const tx = (bx - ax) / len, tz = (bz - az) / len, y0 = lev.y, cw = 0.13;
  for (let k = 0; k < n; k++) {
    const m0 = k / n, m1 = (k + 1) / n, cx = ax + (bx - ax) * (m0 + m1) / 2, cz = az + (bz - az) * (m0 + m1) / 2;
    const xa = Math.min(ax + (bx - ax) * m0, ax + (bx - ax) * m1), xb = Math.max(ax + (bx - ax) * m0, ax + (bx - ax) * m1);
    const za = Math.min(az + (bz - az) * m0, az + (bz - az) * m1), zb = Math.max(az + (bz - az) * m0, az + (bz - az) * m1);
    const r = [xa - (tz ? cw : 0) + (tx ? 0.02 : 0), xb + (tz ? cw : 0) - (tx ? 0.02 : 0), za - (tx ? cw : 0) + (tz ? 0.02 : 0), zb + (tx ? cw : 0) - (tz ? 0.02 : 0)];
    lev.cells(r[0], r[1], r[2], r[3], GLASS_CELL);
    space.addPane({ id: idBase + k, kind: 'temp', centre: [cx, y0 + 0.03 + (h - 0.06) / 2, cz], normal: [-tz, 0, tx], up: [0, 1, 0], w: len / n - 0.04, h: h - 0.06, level: lev.id, cells: { level: lev.id, r } });
    if (k) frames.push(box(tx ? 0.04 : 0.05, h, tz ? 0.04 : 0.05, [ax + (bx - ax) * m0, y0 + h / 2, az + (bz - az) * m0]));
  }
  frames.push(box(tx ? len : 0.06, 0.06, tz ? len : 0.06, [(ax + bx) / 2, y0 + h, (az + bz) / 2]), box(tx ? len : 0.05, 0.04, tz ? len : 0.05, [(ax + bx) / 2, y0 + 0.02, (az + bz) / 2]));
  frames.push(box(0.06, h, 0.06, [ax, y0 + h / 2, az]), box(0.06, h, 0.06, [bx, y0 + h / 2, bz]));
  lev.box(Math.min(ax, bx) - 0.04, Math.max(ax, bx) + 0.04, y0 + h - 0.03, y0 + h + 0.03, Math.min(az, bz) - 0.04, Math.max(az, bz) + 0.04, 'metal', { kind: 'frame' });
}
const GLASS_CELL = HW.grid.GLASS;

/**
 * A barrier across the end of a stair lane: a chained chain-link gate (the plant room's flights) or a welded steel
 * plate wired with charges (the rigged flights below floor 60). x0..x1 at z, from floor y.
 */
function stairBarrier(kind, x0, x1, y, z) {
  const g = new THREE.Group(), w = x1 - x0, cx = (x0 + x1) / 2;
  if (kind === 'chained') {
    const frame = mat({ colour: '#c9a51c', roughness: 0.55, metalness: 0.4 });
    g.add(new THREE.Mesh(BAG.add(merge([box(0.05, 2.0, 0.05, [x0 + 0.03, y + 1.0, z]), box(0.05, 2.0, 0.05, [x1 - 0.03, y + 1.0, z]), box(w, 0.05, 0.05, [cx, y + 2.0, z]), box(w, 0.05, 0.05, [cx, y + 0.08, z]), box(w, 0.04, 0.04, [cx, y + 1.05, z])])), frame));
    const t = chainLinkTexture(); t.repeat.set(w / 0.25, 2 / 0.25);
    g.add(new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(w - 0.06, 1.9).translate(cx, y + 1.04, z)), BAG.add(new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }))));
    // a chain wrapped round the latch post and a padlock
    const links = [];
    for (let i = 0; i < 9; i++) links.push(xform(new THREE.TorusGeometry(0.028, 0.007, 4, 8), { pos: [x1 - 0.03, y + 1.25 - i * 0.04, z + (i % 2 ? 0.03 : -0.03)], rot: [i % 2 ? Math.PI / 2 : 0, 0, 0] }));
    links.push(box(0.06, 0.07, 0.03, [x1 - 0.03, y + 0.86, z + 0.05]));
    g.add(new THREE.Mesh(BAG.add(merge(links)), mat({ colour: '#8a8e92', roughness: 0.4, metalness: 0.9 })));
  } else {
    const plate = mat({ colour: '#4a4c4f', roughness: 0.6, metalness: 0.7 }, { map: concreteTexture('#5a5c5e') });
    g.add(new THREE.Mesh(BAG.add(box(w, 2.3, 0.04, [cx, y + 1.15, z])), plate));
    // weld beads round the edge, a strip of charges and a det cord along it, a small red LED
    const bead = [box(w, 0.03, 0.05, [cx, y + 2.29, z]), box(0.03, 2.3, 0.05, [x0, y + 1.15, z]), box(0.03, 2.3, 0.05, [x1, y + 1.15, z])];
    g.add(new THREE.Mesh(BAG.add(merge(bead)), mat({ colour: '#2d2b28', roughness: 0.9, metalness: 0.5 })));
    const charges = [];
    for (let i = 0; i < 3; i++) charges.push(box(0.18, 0.1, 0.06, [x0 + 0.3 + i * (w - 0.6) / 2, y + 1.3, z + 0.05]));
    charges.push(box(w - 0.4, 0.012, 0.012, [cx, y + 1.3, z + 0.08]));
    g.add(new THREE.Mesh(BAG.add(merge(charges)), mat({ colour: '#6b6448', roughness: 0.85 })));
    const led = new THREE.Mesh(BAG.add(new THREE.SphereGeometry(0.012, 6, 4)), basic(new THREE.Color(3, 0.1, 0.08), { toneMapped: false }));
    led.position.set(x0 + 0.3, y + 1.38, z + 0.09); g.add(led);
  }
  return g;
}
/** Steam rising off a vent: soft sprites cycling up a column, widening and fading (one Points per floor). */
function steamColumns(list, time) {
  const S = PL.STEAM, n = list.length * S.n;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  let i = 0;
  for (const v of list) for (let k = 0; k < S.n; k++, i++) { pos.set(v, i * 3); seed[i] = k / S.n + Math.random() * 0.02; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = BAG.add(new THREE.ShaderMaterial({
    uniforms: { uTime: time, uH: { value: S.h }, uR: { value: S.r }, uSpeed: { value: S.speed }, uScale: { value: 600 }, uTint: { value: new THREE.Color(0.82, 0.84, 0.86) } },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute float aSeed; uniform float uTime, uH, uR, uSpeed, uScale; varying float vA;
      void main(){
        float p = fract(aSeed + uTime * uSpeed / uH);
        float a = aSeed * 91.7 + uTime * 0.7;
        vec3 q = position + vec3(cos(a) * uR * (0.3 + p * 1.4), p * uH, sin(a * 1.3) * uR * (0.3 + p * 1.4));
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        vA = sin(p * 3.14159) * 0.22 * smoothstep(0.3, 1.2, -mv.z);
        gl_PointSize = clamp((0.35 + p * 1.1) * uScale / max(0.5, -mv.z), 2.0, 220.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uTint; varying float vA;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; float a = (1.0 - r) * vA; if (a < 0.005) discard; gl_FragColor = vec4(uTint, a); }`
  }));
  const pts = new THREE.Points(BAG.add(g), m);
  pts.frustumCulled = false;
  return pts;
}

// ================================================================ floor 63: the plant room
/**
 * Floor 63: chillers (two 8 x 3 x 3 m units in each block, full cover), pumps along z -12 (low cover), the green pipe
 * runs under the slab (instanced segments and elbow fittings), cable trays, the main switchgear along the north with
 * the breaker handle to pull, two steam vents, caged ladders and grated walkways on the chillers, and the chained
 * gates on the flights down to floor 62. Returns { group, breaker (setBreaker(k): 0 up .. 1 pulled down),
 * setPower(k), noise: the vents and machines for the hearing rules }.
 */
export function buildPlant(space, groups) {
  const lev = space.level('f63'), y0 = LEV.f63.floor, yC = LEV.f63.ceil;
  const group = new THREE.Group(); group.name = 'plant';
  groups.f63.add(group);
  const pw = powered();
  // ---- the floor (grating over a dark plenum) and the bare slab overhead
  const grate = gratingTexture(); grate.repeat.set(1, 1);
  const floor = new THREE.Mesh(BAG.add(footPlane(1.2, floorHoles('f63')).translate(0, y0 + 0.006, 0)), mat({ colour: '#ffffff', roughness: 0.55, metalness: 0.65 }, { map: grate }));
  floor.receiveShadow = true;
  group.add(floor);
  if (lev.ceilMesh) lev.ceilMesh.visible = false;
  const soffitTex = concreteTexture('#3c3f42'); soffitTex.repeat.set(1, 1);
  group.add(new THREE.Mesh(BAG.add(footPlane(3, ceilHoles('f63'), true).translate(0, -0.32, 0)), mat({ colour: '#ffffff', roughness: 0.95 }, { map: soffitTex })));
  const machine = mat('machine'), pipeMat = mat('pipe'), dark = mat({ colour: '#2a2d30', roughness: 0.7, metalness: 0.4 });
  const yellow = mat({ colour: '#d6ad1c', roughness: 0.6, metalness: 0.2 });
  const mg = [], dg = [], yg = [], pg = [];
  // ---- chillers: two units per block, an aisle between them with a grated walkway over it
  const CH = PL.CHILLER, walkways = [];
  for (const [x0, x1, z0, z1] of PL.CHILLERS) {
    const cx = (x0 + x1) / 2;
    for (const zc of [z0 + CH.w / 2, z1 - CH.w / 2]) {
      dg.push(box(CH.len, 0.25, CH.w, [cx, y0 + 0.125, zc]));
      for (const dz of [-0.72, 0.72]) {
        mg.push(cyl(0.66, 0.66, CH.len - 0.9, [cx, y0 + 0.93, zc + dz], [0, 0, Math.PI / 2], 20));
        for (const sx of [-1, 1]) dg.push(cyl(0.7, 0.7, 0.12, [cx + sx * (CH.len - 0.9) / 2, y0 + 0.93, zc + dz], [0, 0, Math.PI / 2], 20));
      }
      mg.push(box(2.4, 1.0, 1.5, [cx + 1.2, y0 + 2.1, zc]), cyl(0.38, 0.38, 1.4, [cx - 1.6, y0 + 2.0, zc], [0, 0, Math.PI / 2], 14));
      // the frame that carries the deck over the unit
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) dg.push(box(0.1, CH.h - 0.25, 0.1, [cx + sx * (CH.len / 2 - 0.08), y0 + 0.25 + (CH.h - 0.25) / 2, zc + sz * (CH.w / 2 - 0.08)]));
      for (const sz of [-1, 1]) dg.push(box(CH.len, 0.12, 0.1, [cx, y0 + CH.h - 0.06, zc + sz * (CH.w / 2 - 0.08)]));
      dg.push(box(0.5, 2.1, 1.3, [x0 + 0.3, y0 + 1.05, zc]));
      // pipe stubs up to the runs under the slab
      for (const dx of [-2.6, 2.8]) pg.push(cyl(0.12, 0.12, yC - y0 - 1.5, [cx + dx, (y0 + 1.5 + yC) / 2, zc], null, 12));
      // a caged ladder up the east end
      const lx = x1 + 0.12;
      yg.push(box(0.04, 3.4, 0.04, [lx, y0 + 1.7, zc - 0.25]), box(0.04, 3.4, 0.04, [lx, y0 + 1.7, zc + 0.25]));
      for (let r = 0.3; r < 3.3; r += 0.3) yg.push(box(0.03, 0.03, 0.5, [lx, y0 + r, zc]));
      for (let r = 1.2; r < 3.4; r += 0.55) yg.push(xform(new THREE.TorusGeometry(0.36, 0.015, 4, 12, Math.PI), { pos: [lx + 0.02, y0 + r, zc], rot: [Math.PI / 2, 0, -Math.PI / 2] }));
      lev.solid(x0, x1, zc - CH.w / 2, zc + CH.w / 2, CH.h, 'metal', CELL.WALL);
    }
    // the grated walkway deck over both units and the aisle between them, with handrails
    walkways.push(box(CH.len, 0.05, z1 - z0, [cx, y0 + CH.h + 0.025, (z0 + z1) / 2]));
    for (const z of [z0 + 0.03, z1 - 0.03]) yg.push(box(CH.len, 0.04, 0.04, [cx, y0 + CH.h + 1.05, z]), box(CH.len, 0.04, 0.04, [cx, y0 + CH.h + 0.55, z]));
    for (let x = x0; x <= x1 + 1e-6; x += 2) for (const z of [z0 + 0.03, z1 - 0.03]) yg.push(box(0.04, 1.05, 0.04, [x, y0 + CH.h + 0.55, z]));
    dg.push(box(CH.len, 0.12, 0.1, [cx, y0 + CH.h - 0.06, (z0 + z1) / 2]));
  }
  const walkTex = gratingTexture(); walkTex.repeat.set(6, 6);
  group.add(new THREE.Mesh(BAG.add(merge(walkways)), mat({ colour: '#ffffff', roughness: 0.55, metalness: 0.6 }, { map: walkTex })));
  // ---- pumps along z -12 (low cover), each with its riser
  for (const x of PL.PUMPS_X) {
    const z = PL.PUMPS_Z, [pw0, ph, pd] = PL.PUMP;
    dg.push(box(pw0 + 0.1, 0.12, pd + 0.1, [x, y0 + 0.06, z]));
    mg.push(cyl(0.24, 0.24, 0.62, [x - 0.25, y0 + 0.46, z], [0, 0, Math.PI / 2], 14), box(0.3, 0.5, 0.5, [x - 0.62, y0 + 0.37, z]));
    pg.push(cyl(0.3, 0.3, 0.26, [x + 0.32, y0 + 0.5, z], [Math.PI / 2, 0, 0], 16), cyl(0.11, 0.11, yC - y0 - 0.75, [x + 0.32, (y0 + 0.75 + yC) / 2, z], null, 10));
    lev.solid(x - pw0 / 2 - 0.05, x + pw0 / 2 + 0.05, z - pd / 2 - 0.05, z + pd / 2 + 0.05, ph, 'metal', CELL.LOW);
  }
  // ---- the main switchgear: eight cabinets with breaker handles, the main breaker in the middle (hazard striped)
  const SG = PL.SWITCHGEAR, CB = PL.CABINET, cw = (SG.x[1] - SG.x[0]) / CB.n, zf = SG.z + CB.d / 2;
  const cabMat = mat({ colour: '#ffffff', roughness: 0.55, metalness: 0.35 }, { map: cabinetTexture() });
  const cabs = [];
  for (let i = 0; i < CB.n; i++) cabs.push(box(cw - 0.03, CB.h, CB.d, [SG.x[0] + cw * (i + 0.5), y0 + CB.h / 2, SG.z]));
  group.add(new THREE.Mesh(BAG.add(merge(cabs)), cabMat));
  const lamps = { ok: [], trip: [] }, handles = [];
  for (let i = 0; i < CB.n; i++) {
    const x = SG.x[0] + cw * (i + 0.5);
    if (Math.abs(x - PL.BREAKER[0]) > 0.6) handles.push(box(0.08, 0.32, 0.06, [x + 0.25, y0 + 1.35, zf + 0.04]), box(0.14, 0.06, 0.05, [x + 0.25, y0 + 1.5, zf + 0.08]));
    lamps.ok.push(cyl(0.025, 0.025, 0.02, [x - 0.2, y0 + 1.9, zf + 0.01], [Math.PI / 2, 0, 0], 8));
    lamps.trip.push(cyl(0.025, 0.025, 0.02, [x - 0.1, y0 + 1.9, zf + 0.01], [Math.PI / 2, 0, 0], 8));
  }
  dg.push(...handles);
  group.add(new THREE.Mesh(BAG.add(merge(lamps.ok)), pw.mat(basic(new THREE.Color(0.3, 2.4, 0.5), { toneMapped: false }), 0.02)));
  group.add(new THREE.Mesh(BAG.add(merge(lamps.trip)), pw.emergency(basic(new THREE.Color(3.0, 0.25, 0.15), { toneMapped: false }))));
  // the main breaker: a long red-gripped lever on a pivot, pulled down through 100 degrees
  const [bx, , bz] = PL.BREAKER;
  const stripe = stripeTexture(); stripe.repeat.set(2, 1);
  group.add(new THREE.Mesh(BAG.add(box(0.7, 0.9, 0.02, [bx, y0 + 1.35, zf + 0.012])), mat({ colour: '#ffffff', roughness: 0.6 }, { map: stripe })));
  const pivot = new THREE.Group(); pivot.position.set(bx, y0 + 1.45, zf + 0.12);
  pivot.add(new THREE.Mesh(BAG.add(merge([box(0.06, 0.5, 0.06, [0, 0.25, 0]), cyl(0.06, 0.06, 0.2, [0, 0, 0], [0, 0, Math.PI / 2], 10)])), dark));
  pivot.add(new THREE.Mesh(BAG.add(cyl(0.045, 0.045, 0.24, [0, 0.52, 0], [0, 0, Math.PI / 2], 10)), mat({ colour: '#b3261e', roughness: 0.5 })));
  group.add(pivot);
  dg.push(box(0.3, 0.2, 0.16, [bx, y0 + 1.45, zf + 0.06]));
  const floorStripe = stripeTexture(); floorStripe.repeat.set(16, 1.5);
  group.add(new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(SG.x[1] - SG.x[0], 0.9).rotateX(-Math.PI / 2).translate((SG.x[0] + SG.x[1]) / 2, y0 + 0.01, zf + 0.55)), mat({ colour: '#ffffff', roughness: 0.7 }, { map: floorStripe })));
  lev.solid(SG.x[0], SG.x[1], SG.z - CB.d / 2, SG.z + CB.d / 2, CB.h, 'metal', CELL.WALL);
  // ---- steam vents: a floor grille and a valve riser; the steam column itself
  for (const [x, , z] of PL.VENTS) {
    dg.push(box(1.0, 0.05, 1.0, [x, y0 + 0.025, z]));
    pg.push(cyl(0.12, 0.12, 1.1, [x + 0.7, y0 + 0.55, z], null, 10), xform(new THREE.TorusGeometry(0.16, 0.02, 4, 14), { pos: [x + 0.7, y0 + 1.15, z], rot: [Math.PI / 2, 0, 0] }));
    lev.solid(x + 0.55, x + 0.85, z - 0.15, z + 0.15, 1.2, 'metal', CELL.LOW);
  }
  const steam = steamColumns(PL.VENTS.map(([x, y, z]) => [x, y + 0.05, z]), STORM_U.uTime);
  group.add(steam);
  // ---- pipe runs under the slab: instanced segments and elbow fittings (headers north and south, risers, drops)
  const yH = yC - 0.05, yL = yC - 0.45;
  const runs = [
    { r: 0.18, pts: [[-19.5, yH, -10], [19.5, yH, -10]] },
    { r: 0.18, pts: [[-19.5, yH, 9.3], [19.5, yH, 9.3]] },
    { r: 0.14, pts: [[-19.5, yH, -10], [-19.5, yH, 9.3]] },
    { r: 0.14, pts: [[19.5, yH, -10], [19.5, yH, 9.3]] },
    { r: 0.12, pts: [[-16, yL, -18.5], [16, yL, -18.5]] },
    { r: 0.12, pts: [[-16, yL, -18.5], [-16, yL, -10.6], [-16, y0 + 0.9, -10.6]] },
    { r: 0.12, pts: [[16, yL, -18.5], [16, yL, -10.6], [16, y0 + 0.9, -10.6]] },
    { r: 0.1, pts: [[-12, yH, -6], [-12, yH, -9.4]] },
    { r: 0.1, pts: [[12, yH, -6], [12, yH, -9.4]] }
  ];
  for (const x of PL.PUMPS_X) runs.push({ r: 0.1, pts: [[x + 0.32, yH, -12], [x + 0.32, yH, -10.2]] });
  for (const [x0, x1] of PL.CHILLERS) for (const dx of [-2.6, 2.8]) runs.push({ r: 0.12, pts: [[(x0 + x1) / 2 + dx, yH, 9.3], [(x0 + x1) / 2 + dx, yH, 16.5]] });
  const segs = [], joints = [];
  for (const run of runs) {
    for (let i = 1; i < run.pts.length; i++) segs.push([run.pts[i - 1], run.pts[i], run.r]);
    for (let i = 1; i < run.pts.length - 1; i++) joints.push([run.pts[i], run.r]);
    joints.push([run.pts[0], run.r], [run.pts[run.pts.length - 1], run.r]);
  }
  const segMesh = new THREE.InstancedMesh(BAG.add(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true)), pipeMat, segs.length);
  const up = new THREE.Vector3(0, 1, 0), da = new THREE.Vector3(), pa = new THREE.Vector3(), pb = new THREE.Vector3();
  segs.forEach(([a, b, r], i) => {
    pa.set(...a); pb.set(...b); da.subVectors(pb, pa); const len = da.length();
    _q.setFromUnitVectors(up, da.normalize());
    _m.compose(_p.addVectors(pa, pb).multiplyScalar(0.5), _q, _s.set(r, len, r));
    segMesh.setMatrixAt(i, _m);
  });
  const jointMesh = new THREE.InstancedMesh(BAG.add(new THREE.SphereGeometry(1, 10, 8)), pipeMat, joints.length);
  joints.forEach(([p, r], i) => { _m.compose(_p.set(...p), _q.identity(), _s.setScalar(r * 1.28)); jointMesh.setMatrixAt(i, _m); });
  for (const m of [segMesh, jointMesh]) { m.instanceMatrix.needsUpdate = true; group.add(m); }
  // ---- cable trays (ladder type) with cables, on drop rods
  const trays = [], cables = [];
  for (const z of [-14, 4.2]) {
    const yT = yC - 0.25, rod = -0.33 - yT;
    for (const dz of [-0.2, 0.2]) trays.push(box(39, 0.08, 0.02, [0, yT, z + dz]));
    for (let x = -19.4; x <= 19.4; x += 0.35) trays.push(box(0.03, 0.02, 0.4, [x, yT - 0.03, z]));
    for (let x = -18; x <= 18; x += 3) for (const dz of [-0.22, 0.22]) trays.push(box(0.015, rod, 0.015, [x, yT + rod / 2, z + dz]));
    for (let k = 0; k < 5; k++) cables.push(cyl(0.022, 0.022, 39, [0, yT + 0.02, z - 0.14 + k * 0.07], [0, 0, Math.PI / 2], 6));
  }
  group.add(new THREE.Mesh(BAG.add(merge(trays)), dark));
  group.add(new THREE.Mesh(BAG.add(merge(cables)), mat({ colour: '#1a1a1a', roughness: 0.8 })));
  // ---- fluorescent battens on chains, the red emergency lamps, EXIT signs (battery); the real lights are the tower's
  // shared interior rig (rig below)
  const battens = panels(range(-18, 18, 4), range(-17, 17, 4), yC - 0.42, 1.25, 0.1, (x, z) => outsideCore(x, z) && Math.abs(x) + Math.abs(z) < 36.5);
  group.add(new THREE.Mesh(BAG.add(battens), pw.mat(basic(new THREE.Color(1.7, 1.85, 2.0), { toneMapped: false }))));
  const housings = panels(range(-18, 18, 4), range(-17, 17, 4), yC - 0.38, 1.3, 0.16, (x, z) => outsideCore(x, z) && Math.abs(x) + Math.abs(z) < 36.5);
  group.add(new THREE.Mesh(BAG.add(housings), dark));
  const emerg = [];
  for (const [x, z] of [[-8.1, -6], [8.1, -6], [-8.1, 6], [8.1, 6], [0, -8.1], [-19.5, 0], [19.5, 0], [0, 19.5], [0, -19.5], [14, -15.6]]) emerg.push(box(0.22, 0.12, 0.08, [x, y0 + 2.7, z]));
  group.add(new THREE.Mesh(BAG.add(merge(emerg)), pw.emergency(basic(new THREE.Color(3.2, 0.25, 0.12), { toneMapped: false }))));
  const exitMat = exitSign();
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(0.42, 0.16)), exitMat);
    s.position.set(sx * 8.13, y0 + 2.45, -3); s.rotation.y = sx * Math.PI / 2;
    group.add(s);
  }
  // ---- the chained gates on the flights down to floor 62
  for (const id of PL.GATES) { const l = space.links.find((k) => k.id === id); if (l) l.blocked = 'chained'; }
  group.add(stairBarrier('chained', -7.9, -6.1, y0, -4.35), stairBarrier('chained', 6.1, 7.9, y0, -4.35));
  groups.f62.add(stairBarrier('chained', -5.9, -4.1, LEV.f62.floor, -4.35), stairBarrier('chained', 4.1, 5.9, LEV.f62.floor, -4.35));
  // ---- merge the rest
  group.add(new THREE.Mesh(BAG.add(merge(mg)), machine), new THREE.Mesh(BAG.add(merge(dg)), dark), new THREE.Mesh(BAG.add(merge(yg)), yellow), new THREE.Mesh(BAG.add(merge(pg)), pipeMat));
  let breakerK = 0;
  return {
    group, steam,
    /** The shared interior lights on this floor: cold fluorescent over grey machinery. */
    rig: { sky: '#cfdced', ground: '#30343a', i: 0.55, points: [{ pos: [-12, yC - 0.6, -2], colour: '#dcecff', i: 22, d: 22 }, { pos: [12, yC - 0.6, -2], colour: '#dcecff', i: 22, d: 22 }, { pos: [-10, yC - 0.6, 14], colour: '#d8e8ff', i: 16, d: 16 }, { pos: [10, yC - 0.6, 14], colour: '#d8e8ff', i: 16, d: 16 }] },
    breaker: { pos: new THREE.Vector3(bx, y0, PL.BREAKER[2]), pivot },
    /** The main breaker's handle: 0 up, 1 pulled all the way down. */
    setBreaker(k) { breakerK = Math.max(0, Math.min(1, k)); pivot.rotation.x = -breakerK * 1.75; },
    get breakerK() { return breakerK; },
    setPower(k) { pw.set(k); steam.material.uniforms.uTint.value.setRGB(0.3 + 0.52 * k, 0.05 + 0.79 * k, 0.05 + 0.81 * k); }
  };
}

// ================================================================ floor 62: the executive floor
function woodTexture(base = '#5a3a24') {
  return tileTex(256, 64, base, (g, w, h, rnd) => {
    for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(${rnd() < 0.5 ? '30,18,10' : '140,96,60'},${(0.08 + rnd() * 0.12).toFixed(3)})`; g.lineWidth = 0.6 + rnd() * 1.6; g.beginPath(); const y = rnd() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (rnd() - 0.5) * 8, w * 0.7, y + (rnd() - 0.5) * 8, w, y + (rnd() - 0.5) * 4); g.stroke(); }
  }, 29);
}
/** The feature wall's lettering: the company name, backlit. */
function halcyonSign() {
  const c = textCanvas('HALCYON', { w: 1024, h: 160, font: '300 118px "Helvetica Neue", Arial, sans-serif', colour: '#f6f1e6', glow: '#ffe7b8' });
  return canvasTex(c);
}
/** A monitor's idle screen: a dark desktop with a few windows (dims in the cut). */
function screenTexture(seed) {
  return tileTex(128, 80, '#0e1a2a', (g, w, h, rnd) => {
    g.fillStyle = '#1d3554'; g.fillRect(0, h - 8, w, 8);
    for (let i = 0; i < 3; i++) { const x = rnd() * w * 0.6, y = rnd() * h * 0.5, ww = 30 + rnd() * 50, hh = 20 + rnd() * 30; g.fillStyle = '#d9e2ec'; g.fillRect(x, y, ww, hh); g.fillStyle = '#3b6ea5'; g.fillRect(x, y, ww, 5); g.fillStyle = 'rgba(40,50,60,0.6)'; for (let k = 10; k < hh - 4; k += 5) g.fillRect(x + 4, y + k, ww * (0.4 + rnd() * 0.5), 2); }
  }, seed);
}

/**
 * Floor 62: four tempered-glass meeting rooms along the north side (furnished in furnish.js), open-plan desks in the west
 * and east zones (instanced, low cover; their chairs and clutter in furnish.js), the reception desk with the HALCYON wall behind it, and Rook's corner office (south-east):
 * glass on two sides, a panelled west wall carrying the 12-screen CCTV wall, the big desk with its drawer and the access
 * card, the whisky decanter, a sofa and a desk lamp. Returns { group, office: { card, setDrawer(k), setCard(on) },
 * cctv: the 12 screen meshes (the CCTV system gives them their feeds), rig, setPower(k) }.
 */
export function buildExec(space, groups) {
  const lev = space.level('f62'), y0 = LEV.f62.floor, yC = LEV.f62.ceil;
  const group = new THREE.Group(); group.name = 'exec';
  groups.f62.add(group);
  const pw = powered(), rng = mulberry32(6262);
  // ---- carpet, ceiling panels
  const carpet = carpetTexture();
  const floor = new THREE.Mesh(BAG.add(footPlane(2, floorHoles('f62')).translate(0, y0 + 0.006, 0)), mat({ colour: '#ffffff', roughness: 0.95 }, { map: carpet }));
  floor.receiveShadow = true;
  group.add(floor);
  const keep = (x, z) => outsideCore(x, z, 0.8) && Math.abs(x) + Math.abs(z) < 36.5 && Math.abs(x) < 20 && Math.abs(z) < 20;
  group.add(new THREE.Mesh(BAG.add(panels(range(-18, 18, 3.6), range(-18, 18, 3.6), yC + 0.02, 1.2, 0.6, keep)), pw.mat(basic(new THREE.Color(1.9, 1.85, 1.75), { toneMapped: false }))));
  const glassFrame = mat({ colour: '#2b2e33', roughness: 0.5, metalness: 0.7 });
  const frames = [], wood = mat({ colour: '#ffffff', roughness: 0.55 }, { map: woodTexture() }), woodG = [];
  const steel = mat({ colour: '#9da3a8', roughness: 0.4, metalness: 0.8 }), steelG = [];
  const black = mat({ colour: '#141518', roughness: 0.45, metalness: 0.3 }), blackG = [];
  const white = mat({ colour: '#e9e7e2', roughness: 0.6 }), whiteG = [];
  // ---- the meeting rooms: glass fronts with a door gap, glass sides to the curtain wall, a table along the west side
  const M = EX.MEETING, GH = EX.GLASS_H, GP = EX.GLASS_PANEL, D = EX.ROOM_DOOR;
  const edgeZ = (x) => -Math.min(20.5, 2 * TW.HALF - TW.CHAMFER - 0.71 - Math.abs(x)) + 0.12;
  M.x.forEach((cx, i) => {
    const x0 = cx - M.w / 2, x1 = cx + M.w / 2, zf = M.z[1];
    const dc = cx + (cx < 0 ? 1.8 : -1.8);
    glassRun(space, lev, `mr${i}f`, [x0, zf], [dc - D / 2, zf], GH, GP, frames);
    glassRun(space, lev, `mr${i}g`, [dc + D / 2, zf], [x1, zf], GH, GP, frames);
    glassRun(space, lev, `mr${i}w`, [x0, edgeZ(x0)], [x0, zf], GH, GP, frames);
    glassRun(space, lev, `mr${i}e`, [x1, zf], [x1, edgeZ(x1)], GH, GP, frames);
    // over the door: a glass transom's frame; a frameless glass door standing open against the front
    frames.push(box(D, 0.06, 0.08, [dc, y0 + 2.2, zf]), box(D + 0.1, GH - 2.2, 0.03, [dc, y0 + 2.2 + (GH - 2.2) / 2, zf]));
    lev.box(dc - D / 2, dc + D / 2, y0 + 2.17, y0 + GH, zf - 0.05, zf + 0.05, 'plastic', { kind: 'frame' });
    // each room's furniture is its own (the boardroom, the video-conference room, the huddle room, the model room):
    // see furnish.js
  });
  // ---- open-plan desks (instanced): blocks of four (two facing two) in four rows in each zone, screens between them
  const deskGeo = BAG.add(merge([box(1.6, 0.04, 0.8, [0, 0.73, 0]), box(0.04, 0.71, 0.74, [-0.77, 0.355, 0]), box(0.04, 0.71, 0.74, [0.77, 0.355, 0]), box(1.5, 0.35, 0.02, [0, 0.45, 0.36])]));
  const monGeo = BAG.add(merge([box(0.58, 0.34, 0.02, [0, 1.06, 0.18]), box(0.04, 0.2, 0.04, [0, 0.84, 0.2]), box(0.22, 0.015, 0.16, [0, 0.755, 0.2])]));
  const deskXf = [];
  for (const [zx0, zx1, zz0, zz1] of EX.DESK_ZONES) {
    const cxz = (zx0 + zx1) / 2;
    for (let z = zz0 + 1.8; z < zz1; z += 3.4) {
      for (const dx of [-0.8, 0.8]) for (const face of [-1, 1]) deskXf.push([cxz + dx, z + face * 0.4, face > 0 ? Math.PI : 0, rng()]);
      lev.solid(cxz - 1.6, cxz + 1.6, z - 0.8, z + 0.8, 0.76, 'plastic', CELL.LOW);
      whiteG.push(box(3.2, 0.42, 0.04, [cxz, y0 + 0.95, z]));
      lev.box(cxz - 1.6, cxz + 1.6, y0 + 0.76, y0 + 1.16, z - 0.03, z + 0.03, 'fabric');
    }
  }
  const instanced = (geo, material, list, yaw) => {
    const m = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach(([x, z, r, j], i) => { _m.compose(_p.set(x, y0, z), _q.setFromEuler(_e.set(0, r + (yaw ? (j - 0.5) * yaw : 0), 0)), _s.set(1, 1, 1)); m.setMatrixAt(i, _m); });
    m.instanceMatrix.needsUpdate = true; m.receiveShadow = true;
    group.add(m);
    return m;
  };
  instanced(deskGeo, white, deskXf);
  instanced(monGeo, pw.mat(mat({ colour: '#ffffff', roughness: 0.3 }, { map: screenTexture(43) }), 0.02), deskXf);
  // ---- reception: the counter facing the lifts, the HALCYON wall behind it
  const R = EX.RECEPTION, rz = R.z;
  woodG.push(box(R.x[1] - R.x[0], 1.1, 0.7, [0, y0 + 0.55, rz]), box(R.x[1] - R.x[0] + 0.1, 0.04, 0.85, [0, y0 + 1.12, rz - 0.05]));
  whiteG.push(box(R.x[1] - R.x[0] - 0.6, 0.04, 0.5, [0, y0 + 0.74, rz + 0.55]));
  lev.solid(R.x[0], R.x[1], rz - 0.4, rz + 0.4, 1.12, 'plastic', CELL.LOW);
  const fwz = 12.6;
  woodG.push(box(8, yC - y0, 0.3, [0, y0 + (yC - y0) / 2, fwz]));
  lev.solid(-4, 4, fwz - 0.15, fwz + 0.15, yC - y0, 'plastic');
  const sign = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(4.4, 0.69)), pw.mat(new THREE.MeshBasicMaterial({ map: halcyonSign(), transparent: true, color: new THREE.Color(1.5, 1.45, 1.35), toneMapped: false, depthWrite: false }), 0.0));
  BAG.add(sign.material);
  sign.position.set(0, y0 + 2.2, fwz - 0.16); sign.rotation.y = Math.PI;
  group.add(sign);
  blackG.push(box(0.5, 0.32, 0.03, [-1.2, y0 + 1.33, rz + 0.1]));
  // ---- Rook's office: the glass north wall, the west wall (glass, door, panelling with the CCTV wall)
  const O = EX.OFFICE, OW = EX.OFFICE_WALL, ox = O.x[0], oz = O.z[0];
  glassRun(space, lev, 'rookN', [ox, oz], [O.x[1], oz], GH, GP, frames);
  glassRun(space, lev, 'rookW', [ox, OW.glass[0]], [ox, OW.glass[1]], GH, GP, frames);
  frames.push(box(0.08, GH - 2.2, EX.OFFICE_WALL.door[1] - OW.door[0], [ox, y0 + 2.2 + (GH - 2.2) / 2, (OW.door[0] + OW.door[1]) / 2]));
  lev.box(ox - 0.05, ox + 0.05, y0 + 2.17, y0 + GH, OW.door[0], OW.door[1], 'plastic', { kind: 'frame' });
  // the door itself, swung open into the office against the glass
  const door = new THREE.Mesh(BAG.add(box(0.05, 2.15, OW.door[1] - OW.door[0] - 0.04, [0, 1.075, -(OW.door[1] - OW.door[0]) / 2])), wood);
  door.position.set(ox + 0.06, y0, OW.door[1]); door.rotation.y = -1.45;
  group.add(door);
  // above the glass (to the ceiling) the office is closed with a bulkhead
  whiteG.push(box(O.x[1] - ox, yC - y0 - GH, 0.12, [(ox + O.x[1]) / 2, y0 + GH + (yC - y0 - GH) / 2, oz]), box(0.12, yC - y0 - GH, OW.solid[0] - oz, [ox, y0 + GH + (yC - y0 - GH) / 2, (oz + OW.solid[0]) / 2]));
  // the panelled wall
  const sw0 = OW.solid[0], sw1 = OW.solid[1];
  woodG.push(box(0.2, yC - y0, sw1 - sw0, [ox, y0 + (yC - y0) / 2, (sw0 + sw1) / 2]));
  lev.solid(ox - 0.1, ox + 0.1, sw0, sw1, yC - y0, 'plastic');
  // the CCTV wall: 4 x 3 screens in a black frame on the panelling's inside face (x = 12.2)
  const cx0 = O.cctvX, cctv = [], sW = 1.22, sH = 0.69, gap = 0.07, cols = 4, rows = 3;
  const wallW = cols * sW + (cols - 1) * gap, wallH = rows * sH + (rows - 1) * gap, wz0 = (sw0 + sw1) / 2 - wallW / 2, wy0 = y0 + 0.95;
  blackG.push(box(0.06, wallH + 0.14, wallW + 0.14, [cx0 - 0.07, wy0 + wallH / 2, wz0 + wallW / 2]));
  const darkScreen = basic('#050607');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const s = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(sW, sH)), darkScreen);
    s.position.set(cx0 - 0.035, wy0 + sH / 2 + (rows - 1 - r) * (sH + gap), wz0 + sW / 2 + c * (sW + gap));
    s.rotation.y = Math.PI / 2;
    s.userData.cell = [r, c];
    group.add(s);
    cctv.push(s);
  }
  // the desk (long along z, facing the CCTV wall), Rook's chair behind it, the drawer with the card
  const [dx, , dz] = O.desk, dw = 1.1, dl = 2.4;
  woodG.push(box(dw, 0.06, dl, [dx, y0 + 0.75, dz]), box(0.06, 0.72, dl - 0.1, [dx - dw / 2 + 0.05, y0 + 0.36, dz]), box(dw - 0.1, 0.72, 0.06, [dx, y0 + 0.36, dz - dl / 2 + 0.05]), box(dw - 0.1, 0.72, 0.06, [dx, y0 + 0.36, dz + dl / 2 - 0.05]));
  woodG.push(box(dw - 0.2, 0.62, 0.5, [dx + 0.02, y0 + 0.36, dz + dl / 2 - 0.35]));     // the drawer pedestal (south end)
  lev.solid(dx - dw / 2, dx + dw / 2, dz - dl / 2, dz + dl / 2, 0.78, 'plastic', CELL.LOW);
  const drawer = new THREE.Group();
  drawer.position.set(dx + dw / 2 - 0.1, y0 + 0.62, dz + dl / 2 - 0.35);
  drawer.add(new THREE.Mesh(BAG.add(merge([box(0.5, 0.02, 0.44, [-0.25, -0.06, 0]), box(0.5, 0.1, 0.02, [-0.25, 0, -0.22]), box(0.5, 0.1, 0.02, [-0.25, 0, 0.22]), box(0.02, 0.1, 0.44, [-0.5, 0, 0])])), wood));
  drawer.add(new THREE.Mesh(BAG.add(merge([box(0.03, 0.12, 0.48, [0.015, 0, 0]), box(0.02, 0.02, 0.16, [0.04, 0, 0])])), wood));
  const card = new THREE.Mesh(BAG.add(new THREE.BoxGeometry(0.054, 0.004, 0.085)), mat({ colour: '#e8e4da', roughness: 0.4 }, { map: canvasTex(textCanvas('HALCYON · R', { w: 256, h: 160, font: '700 34px Arial, sans-serif', colour: '#1b2a3a', bg: '#e8e4da' })) }));
  card.position.set(-0.2, -0.045, 0.05); card.rotation.y = 0.3;
  drawer.add(card);
  group.add(drawer);
  const chairX = dx + dw / 2 + 0.55;
  const exec = [box(0.62, 0.1, 0.6, [chairX, y0 + 0.5, dz]), box(0.1, 0.85, 0.6, [chairX + 0.32, y0 + 1.0, dz]), box(0.5, 0.06, 0.06, [chairX, y0 + 0.66, dz - 0.3]), box(0.5, 0.06, 0.06, [chairX, y0 + 0.66, dz + 0.3])];
  group.add(new THREE.Mesh(BAG.add(merge(exec)), mat({ colour: '#1c1512', roughness: 0.55 })));
  blackG.push(cyl(0.03, 0.03, 0.42, [chairX, y0 + 0.24, dz], null, 8), box(0.62, 0.03, 0.06, [chairX, y0 + 0.03, dz]), box(0.06, 0.03, 0.62, [chairX, y0 + 0.03, dz]));
  // on the desk: a laptop, a desk lamp, the decanter and two tumblers
  blackG.push(box(0.26, 0.015, 0.36, [dx + 0.1, y0 + 0.79, dz - 0.4]), xform(new THREE.BoxGeometry(0.01, 0.24, 0.36), { pos: [dx - 0.03, y0 + 0.9, dz - 0.4], rot: [0, 0, -0.3] }));
  steelG.push(cyl(0.07, 0.08, 0.02, [dx - 0.3, y0 + 0.79, dz - 0.95], null, 12), cyl(0.008, 0.008, 0.42, [dx - 0.3, y0 + 1.0, dz - 0.95], null, 6));
  const shade = new THREE.Mesh(BAG.add(cyl(0.06, 0.13, 0.14, [dx - 0.3, y0 + 1.22, dz - 0.95], null, 14)), pw.mat(basic(new THREE.Color(2.6, 2.1, 1.4), { toneMapped: false }), 0.0));
  group.add(shade);
  const decanter = new THREE.LatheGeometry([[0.001, 0], [0.07, 0], [0.075, 0.02], [0.075, 0.12], [0.06, 0.16], [0.02, 0.19], [0.018, 0.23], [0.03, 0.235], [0.03, 0.27], [0.001, 0.27]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
  const glassM = mat({ colour: '#f2f4f6', roughness: 0.05, metalness: 0 }, { physical: true, transparent: true, opacity: 0.35 });
  const whisky = mat({ colour: '#9a5a14', roughness: 0.1, emissive: '#3a1a04', emissiveIntensity: 0.2 }, { transparent: true, opacity: 0.85 });
  group.add(new THREE.Mesh(BAG.add(decanter.translate(dx - 0.2, y0 + 0.78, dz + 0.75)), glassM));
  const liquids = [cyl(0.066, 0.066, 0.1, [dx - 0.2, y0 + 0.84, dz + 0.75], null, 14)];
  for (const [ax, az] of [[0.02, 0.95], [-0.36, 0.92]]) { group.add(new THREE.Mesh(BAG.add(cyl(0.036, 0.034, 0.09, [dx + ax, y0 + 0.825, dz + az], null, 12)), glassM)); liquids.push(cyl(0.031, 0.031, 0.025, [dx + ax, y0 + 0.795, dz + az], null, 12)); }
  group.add(new THREE.Mesh(BAG.add(merge(liquids)), whisky));
  // the sofa under the north glass, a low table, a rug
  const sofa = [box(2.4, 0.42, 0.85, [16.8, y0 + 0.21, oz + 0.75]), box(2.4, 0.45, 0.18, [16.8, y0 + 0.62, oz + 0.3]), box(0.18, 0.62, 0.85, [15.6, y0 + 0.31, oz + 0.75]), box(0.18, 0.62, 0.85, [18.0, y0 + 0.31, oz + 0.75])];
  group.add(new THREE.Mesh(BAG.add(merge(sofa)), mat({ colour: '#2a1c16', roughness: 0.6 })));
  lev.solid(15.5, 18.1, oz + 0.2, oz + 1.2, 0.62, 'fabric', CELL.LOW);
  blackG.push(box(1.2, 0.04, 0.6, [16.8, y0 + 0.4, oz + 1.9]), box(1.1, 0.38, 0.04, [16.8, y0 + 0.19, oz + 1.9]));
  lev.solid(16.2, 17.4, oz + 1.6, oz + 2.2, 0.42, 'plastic', CELL.LOW);
  group.add(new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(4, 3).rotateX(-Math.PI / 2).translate(16.6, y0 + 0.012, dz - 0.4)), mat({ colour: '#5a1e22', roughness: 1 })));
  // ---- red emergency lamps and EXIT signs (battery), the chained gate's twin on this floor is built with the plant room
  const emerg = [];
  for (const [x, z] of [[-8.1, -6], [8.1, -6], [-8.1, 6], [8.1, 6], [0, 8.1], [-19.6, 0], [19.6, 0], [0, -19.6], [11.9, 13.2], [-10, -15.4], [10, -15.4]]) emerg.push(box(0.22, 0.12, 0.08, [x, y0 + 2.75, z]));
  group.add(new THREE.Mesh(BAG.add(merge(emerg)), pw.emergency(basic(new THREE.Color(3.2, 0.25, 0.12), { toneMapped: false }))));
  const exitMat = exitSign();
  for (const sx of [-1, 1]) { const s = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(0.42, 0.16)), exitMat); s.position.set(sx * 8.13, y0 + 2.45, -3); s.rotation.y = sx * Math.PI / 2; group.add(s); }
  // ---- merge
  group.add(new THREE.Mesh(BAG.add(merge(frames)), glassFrame), new THREE.Mesh(BAG.add(merge(woodG)), wood), new THREE.Mesh(BAG.add(merge(steelG)), steel),
    new THREE.Mesh(BAG.add(merge(blackG)), black), new THREE.Mesh(BAG.add(merge(whiteG)), white));
  let drawerK = 0;
  return {
    group, cctv,
    /** The open-plan desks: [x, z, yaw, jitter] each (furnish.js gives each its chair, turned by the jitter, and clutter). */
    desks: deskXf,
    office: {
      card, drawer,
      /** Where you stand to open the drawer (behind the desk, Rook's side) and the drawer itself. */
      spot: new THREE.Vector3(chairX + 0.2, y0, dz + dl / 2 - 0.35),
      at: new THREE.Vector3(dx + dw / 2, y0 + 0.62, dz + dl / 2 - 0.35),
      setDrawer(k) { drawerK = Math.max(0, Math.min(1, k)); drawer.position.x = dx + dw / 2 - 0.1 + drawerK * 0.34; },
      get drawerK() { return drawerK; },
      setCard(on) { card.visible = on; }
    },
    /** The shared interior lights on this floor: warm-neutral office light, warmer in Rook's corner. */
    rig: { sky: '#fff3e2', ground: '#3a342e', i: 0.62, points: [{ pos: [-14, yC - 0.5, -1], colour: '#fff0dc', i: 18, d: 20 }, { pos: [14, yC - 0.5, -1], colour: '#fff0dc', i: 18, d: 20 }, { pos: [0, yC - 0.5, 14], colour: '#fff2e0', i: 16, d: 18 }, { pos: [16.5, yC - 0.7, 16.5], colour: '#ffcf96', i: 14, d: 11 }] },
    setPower(k) { pw.set(k); }
  };
}

// ================================================================ the express lift shaft (L2)
/**
 * The L2 shaft from the car parked far below up to the plant room's slab: a concrete lining, the landing walls with
 * their stainless door surrounds and centre-opening doors on every floor (the floor 62 pair pries open, the floor 59
 * pair is blown in), threshold sills, the car's guide rails with their brackets, the four hoist cables and the
 * counterweight's (both obstacles for a body on a rope), the steel beam over the floor 62 doors with an eye per rope,
 * caged work lamps at every landing and the car's roof at y -80. In its own group under the root (drawn whenever the
 * camera is inside the tower). Returns { group, beam, cables, counterweight, setDoor(floor, k), blowDoors(floor, dir),
 * resetDoors(), lamps, rig, setPower(k), update(dt) }.
 */
export function buildShaft(space, root) {
  const group = new THREE.Group(); group.name = 'shaft';
  root.add(group);
  const pw = powered();
  const [x0, x1] = SH.x, [z0, z1] = SH.z, top = LEV.f63.floor - 0.3, bottom = SH.CAR_Y - 2, T = 0.12, zi = z1 - T;
  const cx = (x0 + x1) / 2;
  const conc = concreteTexture('#6a6c6e'); conc.repeat.set(1, 1);
  const concMat = mat({ colour: '#ffffff', roughness: 0.92 }, { map: conc });
  // ---- the lining: west, east and back walls as planes facing in (UVs in 2 m tiles)
  const H = top - bottom, lin = [];
  const plane = (w, pos, ry) => { const g = new THREE.PlaneGeometry(w, H); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2, uv.getY(i) * H / 2); return xform(g, { pos, rot: [0, ry, 0] }); };
  lin.push(plane(z1 - z0, [x0 + 0.02, bottom + H / 2, (z0 + z1) / 2], Math.PI / 2), plane(z1 - z0, [x1 - 0.02, bottom + H / 2, (z0 + z1) / 2], -Math.PI / 2), plane(x1 - x0, [cx, bottom + H / 2, z0 + 0.12], 0));
  group.add(new THREE.Mesh(BAG.add(merge(lin)), concMat));
  // ---- the landing walls (the shaft's front, facing the lift lobby on each floor) with the door openings
  const floors = ['f63', 'f62', 'f61', 'f60', 'f59'], DW = SH.DOOR_LEAF * 2, DH = SH.DOOR_H, front = [], trims = [], sills = [];
  const lobbyMat = mat({ colour: '#b9b4aa', roughness: 0.85 }), stainless = mat({ colour: '#c4c8cc', roughness: 0.28, metalness: 1 });
  const zf = z1 - T / 2, inner = [];
  // each piece of wall: the lobby's plaster on the landing side, a skin of the shaft's concrete on the inside
  const wall = (w, h, pos) => { front.push(box(w, h, T, pos)); inner.push(box(w, h, 0.01, [pos[0], pos[1], zi - 0.005])); };
  for (let i = 0; i < floors.length; i++) {
    const y = LEV[floors[i]].floor, yTop = i === 0 ? -0.3 : LEV[floors[i - 1]].floor;
    wall(x1 - x0, yTop - (y + DH), [cx, (y + DH + yTop) / 2, zf]);
    for (const [a, b] of [[x0, cx - DW / 2], [cx + DW / 2, x1]]) wall(b - a, DH, [(a + b) / 2, y + DH / 2, zf]);
    // the stainless surround on the lobby face and the threshold sill (0.15 m into the shaft)
    trims.push(box(DW + 0.16, 0.08, 0.03, [cx, y + DH + 0.04, z1 + 0.015]), box(0.08, DH, 0.03, [cx - DW / 2 - 0.04, y + DH / 2, z1 + 0.015]), box(0.08, DH, 0.03, [cx + DW / 2 + 0.04, y + DH / 2, z1 + 0.015]));
    const sd = SH.SILL + T + 0.02;
    sills.push(box(DW + 0.1, 0.05, sd, [cx, y - 0.025, z1 + 0.02 - sd / 2]));
    // the floor indicator over the doors (dark: the lifts are cut)
    trims.push(box(0.3, 0.1, 0.02, [cx, y + DH + 0.25, z1 + 0.01]));
  }
  wall(x1 - x0, LEV.f59.floor - bottom, [cx, (LEV.f59.floor + bottom) / 2, zf]);
  group.add(new THREE.Mesh(BAG.add(merge(front)), lobbyMat));
  group.add(new THREE.Mesh(BAG.add(merge(inner)), concMat));
  group.add(new THREE.Mesh(BAG.add(merge(trims)), stainless));
  group.add(new THREE.Mesh(BAG.add(merge(sills)), mat({ colour: '#8d9296', roughness: 0.45, metalness: 0.9 })));
  // ---- the landing doors: a pair of leaves per floor (centre opening), stainless with a brushed look (rough enough that
  //      a work lamp behind you doesn't mirror off them when you're on the sill)
  const leafGeo = BAG.add(merge([box(SH.DOOR_LEAF, DH, 0.035, [0, DH / 2, 0]), box(SH.DOOR_LEAF - 0.06, 0.02, 0.01, [0, DH * 0.62, 0.02])]));
  const leafMat = mat({ colour: '#aeb3b8', roughness: 0.55, metalness: 0.85 });
  const doors = {};
  for (const f of floors) {
    const y = LEV[f].floor, pair = [];
    for (const s of [-1, 1]) {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(cx + s * SH.DOOR_LEAF / 2, y, z1 - T / 2);
      leaf.userData.rest = leaf.position.clone();
      group.add(leaf);
      pair.push({ mesh: leaf, s, vel: new THREE.Vector3(), spin: new THREE.Vector3(), flying: false, y });
    }
    doors[f] = { pair, k: 0 };
  }
  // ---- guide rails (car on the side walls, counterweight on the back), brackets every 2.1 m
  const rails = [];
  for (const x of [x0 + 0.08, x1 - 0.08]) {
    rails.push(box(0.06, H, 0.12, [x, bottom + H / 2, -6.75]), box(0.12, H, 0.02, [x + (x < cx ? -0.03 : 0.03), bottom + H / 2, -6.75]));
    for (let y = bottom + 1; y < top; y += 2.1) rails.push(box(0.1, 0.08, 0.3, [x + (x < cx ? -0.02 : 0.02), y, -6.75]));
  }
  for (const x of [-0.95, 0.35]) rails.push(box(0.05, H, 0.08, [x, bottom + H / 2, z0 + 0.2]));
  group.add(new THREE.Mesh(BAG.add(merge(rails)), mat({ colour: '#3b3e41', roughness: 0.55, metalness: 0.8 })));
  // ---- the hoist cables (car side) and the counterweight's ropes
  const C = SH.CABLES, cables = [], ropes = [];
  for (let i = 0; i < C.n; i++) {
    const x = C.x[0] + (C.x[1] - C.x[0]) * i / (C.n - 1);
    cables.push({ x, z: C.z, r: C.r });
    ropes.push(cyl(C.r, C.r, top - (SH.CAR_Y + 2.8), [x, (top + SH.CAR_Y + 2.8) / 2, C.z], null, 5));
  }
  const CW = SH.COUNTERWEIGHT, [cwx, cwy, cwz] = CW.pos, [cww, cwh, cwd] = CW.size;
  for (let i = 0; i < 4; i++) ropes.push(cyl(0.015, 0.015, top - (cwy + cwh / 2), [cwx - 0.3 + i * 0.2, (top + cwy + cwh / 2) / 2, cwz], null, 5));
  group.add(new THREE.Mesh(BAG.add(merge(ropes)), mat({ colour: '#2a2b2c', roughness: 0.35, metalness: 0.9 })));
  // ---- the counterweight: a frame of stacked steel blocks (its east end runs in a pocket in the shaft wall)
  const cwG = [box(cww, 0.12, cwd + 0.04, [cwx, cwy + cwh / 2 - 0.06, cwz]), box(cww, 0.12, cwd + 0.04, [cwx, cwy - cwh / 2 + 0.06, cwz]), box(0.08, cwh, cwd + 0.04, [cwx - cww / 2 + 0.04, cwy, cwz]), box(0.08, cwh, cwd + 0.04, [cwx + cww / 2 - 0.04, cwy, cwz])];
  for (let k = 0; k < 12; k++) cwG.push(box(cww - 0.18, cwh / 12 - 0.02, cwd, [cwx, cwy - cwh / 2 + 0.12 + (k + 0.5) * (cwh - 0.24) / 12, cwz]));
  group.add(new THREE.Mesh(BAG.add(merge(cwG)), mat({ colour: '#4a4d50', roughness: 0.7, metalness: 0.6 })));
  const cwBox = space.solid([cwx - cww / 2, cwy - cwh / 2, cwz - cwd / 2], [cwx + cww / 2, cwy + cwh / 2, cwz + cwd / 2], 'metal');
  // ---- the beam over the floor 62 doors, with an eye for each rope
  const [bx, by, bz] = SH.BEAM, beamG = [box(x1 - x0, 0.02, 0.2, [cx, by + 0.14, bz]), box(x1 - x0, 0.02, 0.2, [cx, by - 0.14, bz]), box(x1 - x0, 0.26, 0.015, [cx, by, bz])];
  for (const rx of SH.ROPES_X) beamG.push(xform(new THREE.TorusGeometry(0.035, 0.008, 5, 10), { pos: [rx, by - 0.19, bz], rot: [0, Math.PI / 2, 0] }));
  group.add(new THREE.Mesh(BAG.add(merge(beamG)), mat({ colour: '#9a4a1c', roughness: 0.6, metalness: 0.5 })));
  // ---- caged work lamps at every landing (sodium; off in the cut) and the car far below
  const lamps = [], lampG = [], cageG = [];
  for (let y = LEV.f59.floor + 2.6; y <= LEV.f62.floor + 2.7; y += SH.LAMP_EVERY) {
    const p = [x0 + 0.1, y, z0 + 0.5];
    lamps.push(new THREE.Vector3(...p));
    lampG.push(xform(new THREE.SphereGeometry(0.05, 8, 6), { pos: p }));
    cageG.push(box(0.04, 0.16, 0.16, [x0 + 0.04, y, z0 + 0.5]), xform(new THREE.TorusGeometry(0.075, 0.006, 4, 10), { pos: p, rot: [0, Math.PI / 2, 0] }), xform(new THREE.TorusGeometry(0.075, 0.006, 4, 10), { pos: p, rot: [Math.PI / 2, 0, 0] }));
  }
  group.add(new THREE.Mesh(BAG.add(merge(lampG)), pw.mat(basic(new THREE.Color(3.2, 1.9, 0.7), { toneMapped: false }), 0.0)));
  group.add(new THREE.Mesh(BAG.add(merge(cageG)), mat({ colour: '#222', roughness: 0.6, metalness: 0.6 })));
  const car = [box(x1 - x0 - 0.12, 0.1, z1 - z0 - 0.24, [cx, SH.CAR_Y + 2.7, (z0 + z1) / 2]), box(x1 - x0 - 0.1, 2.7, z1 - z0 - 0.22, [cx, SH.CAR_Y + 1.35, (z0 + z1) / 2]), box(1.3, 0.3, 0.2, [cx, SH.CAR_Y + 2.9, C.z + 0.2]), box(0.5, 0.35, 0.4, [cx + 0.5, SH.CAR_Y + 2.92, -6.4])];
  group.add(new THREE.Mesh(BAG.add(merge(car)), mat({ colour: '#5c6064', roughness: 0.6, metalness: 0.6 })));
  const carLamp = new THREE.Mesh(BAG.add(new THREE.SphereGeometry(0.06, 8, 6)), basic(new THREE.Color(3, 0.35, 0.1), { toneMapped: false }));
  carLamp.position.set(cx - 0.5, SH.CAR_Y + 2.85, -6.3);
  group.add(carLamp);
  // the car's roof and the shaft's pit stop rounds; the rest of the shaft is the lining
  space.solid([x0, SH.CAR_Y - 1, z0], [x1, SH.CAR_Y + 2.8, z1], 'metal');
  const blown = [];
  return {
    group, doors, lamps, cwBox,
    beam: new THREE.Vector3(bx, by, bz),
    /** Obstacles for a body hanging in the shaft: the hoist cables (vertical capsules) and the counterweight's box. */
    cables,
    counterweight: { min: cwBox.min, max: cwBox.max },
    /** Slide a floor's leaves apart (k 0 shut .. 1 the full leaf width). */
    setDoor(f, k) {
      const d = doors[f];
      d.k = k;
      for (const l of d.pair) if (!l.flying) l.mesh.position.x = l.mesh.userData.rest.x + l.s * k * SH.DOOR_LEAF * 0.9;
    },
    /** A door charge blows a floor's leaves out of their tracks into the lobby (dir: unit plan vector, +z). */
    blowDoors(f, dir = new THREE.Vector3(0, 0, 1)) {
      const d = doors[f];
      for (const l of d.pair) {
        l.flying = true;
        l.vel.set(l.s * (1.2 + Math.random()), 2.2 + Math.random(), 0).addScaledVector(dir, 7 + Math.random() * 2);
        l.spin.set((Math.random() - 0.5) * 3, l.s * (2 + Math.random() * 2), (Math.random() - 0.5) * 2);
        blown.push(l);
      }
      d.k = 1;
    },
    resetDoors() {
      for (const f of floors) for (const l of doors[f].pair) { l.flying = false; l.mesh.position.copy(l.mesh.userData.rest); l.mesh.rotation.set(0, 0, 0); l.vel.set(0, 0, 0); }
      for (const f of floors) doors[f].k = 0;
      blown.length = 0;
    },
    /** A floor's leaves already blown, lying flat in the lift lobby where they came to rest (a checkpoint restart). */
    layBlown(f) {
      const d = doors[f];
      for (const l of d.pair) {
        l.flying = false; l.vel.set(0, 0, 0);
        l.mesh.position.set(cx + l.s * (0.7 + 0.25 * (l.s + 1)), l.y + 0.02, z1 + 2.1 + (l.s > 0 ? 0.9 : 0));
        l.mesh.rotation.set(Math.PI / 2, l.s * 0.35, 0);
      }
      d.k = 1;
    },
    /** The shared interior lights in the shaft: almost none (the nearest work lamp, the light spilling in). */
    rig: { sky: '#6a7280', ground: '#141414', i: 0.16, points: [] },
    setPower(k) { pw.set(k); },
    update(dt) {
      // blown leaves: tumble into the lobby, land flat and skid to a stop
      for (const l of blown) {
        if (!l.flying) continue;
        const m = l.mesh;
        l.vel.y -= 9.81 * dt;
        m.position.addScaledVector(l.vel, dt);
        m.rotation.x += l.spin.x * dt; m.rotation.y += l.spin.y * dt; m.rotation.z += l.spin.z * dt;
        if (m.position.y < l.y + 0.03 && l.vel.y < 0) {
          m.position.y = l.y + 0.03; l.vel.y *= -0.2; l.vel.x *= 0.5; l.vel.z *= 0.5; l.spin.multiplyScalar(0.4);
          // settle flat, lying away from the shaft
          m.rotation.x += (Math.PI / 2 - m.rotation.x) * 0.5; m.rotation.z *= 0.5;
          if (Math.hypot(l.vel.x, l.vel.z) < 0.2) { l.flying = false; m.rotation.set(Math.PI / 2, m.rotation.y, 0); m.position.y = l.y + 0.02; }
        }
        // the lobby's walls stop them
        m.position.x = Math.max(CORE.lobby.x[0] + 0.3, Math.min(CORE.lobby.x[1] - 0.3, m.position.x));
        if (m.position.z > CORE.lobby.z[1] + 1) { m.position.z = CORE.lobby.z[1] + 1; l.vel.z *= -0.3; }
      }
    }
  };
}

// ================================================================ floor 59: the vault floor
/** The cold-aisle fog: wide, faint sprites drifting low over the floor (one Points for the floor). */
function floorFog(list, time) {
  const F = VA.FOG, n = list.length;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  list.forEach((p, i) => { pos.set(p, i * 3); seed[i] = Math.random(); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const m = BAG.add(new THREE.ShaderMaterial({
    uniforms: { uTime: time, uDrift: { value: F.drift }, uScale: { value: 600 }, uTint: { value: new THREE.Color(0.62, 0.72, 0.86) } },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute float aSeed; uniform float uTime, uDrift, uScale; varying float vA;
      void main(){
        float a = aSeed * 6.2832;
        vec3 q = position + vec3(sin(uTime * uDrift + a) * 0.9, 0.0, cos(uTime * uDrift * 0.7 + a * 1.7) * 0.9);
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        vA = (0.07 + 0.05 * sin(uTime * 0.3 + a)) * smoothstep(0.4, 2.0, -mv.z);
        gl_PointSize = clamp((1.4 + aSeed) * uScale / max(0.5, -mv.z), 2.0, 300.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uTint; varying float vA;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; float a = (1.0 - r) * (1.0 - r) * vA; if (a < 0.004) discard; gl_FragColor = vec4(uTint, a); }`
  }));
  const pts = new THREE.Points(BAG.add(g), m);
  pts.frustumCulled = false;
  return pts;
}

/**
 * Floor 59: the server hall (six rows of black racks in tempered-glass cages either side of the cross aisle, blinking
 * status LEDs, cold fog low over the floor), the vault room (open to the hall at its entry; the strongroom wall inside
 * it with the round door 3.2 m across, the drill rig bolted to it, the crew's generator, floodlight and laptop stand;
 * the data core on its pedestal behind the door), the security office with its CCTV monitors, and both stair doors
 * welded shut and rigged. Returns { group, drill: { bit, tip }, core, monitors, rigged, rig, setPower(k), update(dt) }.
 */
export function buildVault(space, groups) {
  const lev = space.level('f59'), y0 = LEV.f59.floor, yC = LEV.f59.ceil;
  const group = new THREE.Group(); group.name = 'vault';
  groups.f59.add(group);
  const pw = powered(), rng = mulberry32(5959);
  // ---- the raised floor and the ceiling's light panels
  const tiles = raisedFloorTexture();
  const floor = new THREE.Mesh(BAG.add(footPlane(0.6, floorHoles('f59')).translate(0, y0 + 0.006, 0)), mat({ colour: '#ffffff', roughness: 0.6, metalness: 0.25 }, { map: tiles }));
  floor.receiveShadow = true;
  group.add(floor);
  const keep = (x, z) => outsideCore(x, z, 0.8) && Math.abs(x) + Math.abs(z) < 36.5 && Math.abs(x) < 20 && Math.abs(z) < 20 && !(Math.abs(x) < 6.2 && z < -9.8);
  group.add(new THREE.Mesh(BAG.add(panels(range(-18, 18, 4), range(-18, 18, 3), yC + 0.02, 0.3, 2.4, keep)), pw.mat(basic(new THREE.Color(1.7, 1.85, 2.1), { toneMapped: false }))));
  const steel = mat({ colour: '#2c3034', roughness: 0.5, metalness: 0.75 }), steelG = [];
  const concrete = concreteTexture('#7b7e80'); concrete.repeat.set(1, 1);
  const wallMat = mat({ colour: '#ffffff', roughness: 0.9 }, { map: concrete }), wallG = [];
  const frames = [], trayG = [];
  // ---- the racks in their cages
  const C = VA.CAGE, R = VA.RACK, rackList = [], leds = [];
  let cageN = 0;
  for (const rx of VA.RACK_X) for (const [za, zb] of VA.RACK_Z) {
    const xa = rx - C.w / 2, xb = rx + C.w / 2;
    glassRun(space, lev, `cage${cageN}w`, [xa, za], [xa, zb], C.h, C.panel, frames);
    glassRun(space, lev, `cage${cageN}e`, [xb, za], [xb, zb], C.h, C.panel, frames);
    cageN++;
    // the steel end doors and the mesh roof
    for (const z of [za, zb]) {
      steelG.push(box(C.w, C.h, 0.05, [rx, y0 + C.h / 2, z]), box(0.03, C.h - 0.2, 0.02, [rx + 0.35, y0 + C.h / 2, z + (z === za ? -0.035 : 0.035)]));
      lev.solid(xa, xb, z - 0.05, z + 0.05, C.h, 'metal');
    }
    frames.push(box(C.w, 0.03, zb - za, [rx, y0 + C.h + 0.015, (za + zb) / 2]));
    // the racks: 0.6 m units along the row, 1 m deep, the aisles either side free (behind the glass)
    const n = Math.floor((zb - za - 0.6) / 0.6);
    for (let i = 0; i < n; i++) {
      const z = za + 0.6 + i * 0.6;
      rackList.push([rx, z]);
      for (const sx of [-1, 1]) for (let k = 0; k < 7; k++) {
        const red = rng() < 0.12;
        leds.push({ pos: [rx + sx * (R.d / 2 + 0.006), y0 + 0.25 + rng() * (R.h - 0.4), z + (rng() - 0.5) * 0.44], colour: red ? HW_MATERIALS.rack.red : HW_MATERIALS.rack.green, size: 0.028, mode: rng() < 0.55 ? 1 : 0, phase: rng() });
      }
    }
    lev.solid(rx - R.d / 2, rx + R.d / 2, za + 0.3, za + 0.3 + n * 0.6, R.h, 'metal');
    // cable trays over the row
    trayG.push(box(0.5, 0.06, zb - za, [rx, y0 + C.h + 0.45, (za + zb) / 2]), box(0.5, 0.1, 0.02, [rx, y0 + C.h + 0.5, za]));
    for (let z = za + 1; z < zb; z += 2) trayG.push(box(0.02, yC - (y0 + C.h + 0.45), 0.02, [rx, (yC + y0 + C.h + 0.45) / 2, z]));
  }
  const rackMesh = new THREE.InstancedMesh(BAG.add(new THREE.BoxGeometry(R.d, R.h, 0.58)), mat('rack', { map: rackTexture() }), rackList.length);
  rackList.forEach(([x, z], i) => { _m.compose(_p.set(x, y0 + R.h / 2, z), _q.identity(), _s.set(1, 1, 1)); rackMesh.setMatrixAt(i, _m); });
  rackMesh.instanceMatrix.needsUpdate = true;
  group.add(rackMesh);
  const ledPts = lightPoints(leds, { hz: 1.7, time: STORM_U.uTime, size: 0.028, near: [0, 0] });
  group.add(ledPts);
  // the cold fog in the aisles and the cages, low over the floor
  const fog = [];
  for (const sx of [-1, 1]) for (let i = 0; i < VA.FOG.n; i++) fog.push([sx * (8.6 + rng() * 11.6), y0 + rng() * VA.FOG.h, -17 + rng() * 34]);
  const fogPts = floorFog(fog, STORM_U.uTime);
  group.add(fogPts);
  // ---- the vault room: outer walls open at the entry; the strongroom wall and the round door inside it
  const V = VA.ROOM, h = yC - y0, sz = VA.STRONG_Z, wt = 0.3;
  for (const x of V.x) { wallG.push(box(wt, h, V.z[1] - V.z[0], [x, y0 + h / 2, (V.z[0] + V.z[1]) / 2])); lev.solid(x - wt / 2, x + wt / 2, V.z[0], V.z[1] + wt / 2, h, 'plastic'); }
  for (const [a, b] of [[V.x[0], VA.ENTRY[0]], [VA.ENTRY[1], V.x[1]]]) { wallG.push(box(b - a, h, wt, [(a + b) / 2, y0 + h / 2, V.z[1]])); lev.solid(a, b, V.z[1] - wt / 2, V.z[1] + wt / 2, h, 'plastic'); }
  wallG.push(box(VA.ENTRY[1] - VA.ENTRY[0], h - 2.6, wt, [0, y0 + 2.6 + (h - 2.6) / 2, V.z[1]]));
  lev.box(VA.ENTRY[0], VA.ENTRY[1], y0 + 2.6, yC, V.z[1] - wt / 2, V.z[1] + wt / 2, 'plastic');
  // the strongroom wall, steel clad, with the door's ring; the door is shut (H12 opens it)
  const DR = VA.DOOR, dr = DR.d / 2, [, dcy] = DR.pos, vaultSteel = mat('vaultDoor');
  const swall = [];
  for (const [a, b] of [[V.x[0], -dr - 0.25], [dr + 0.25, V.x[1]]]) swall.push(box(b - a, h, 0.4, [(a + b) / 2, y0 + h / 2, sz]));
  swall.push(box(2 * dr + 0.5, yC - (dcy + dr + 0.25), 0.4, [0, (yC + dcy + dr + 0.25) / 2, sz]));
  const ringShape = new THREE.Shape(); ringShape.moveTo(-dr - 0.25, y0 - dcy); ringShape.lineTo(dr + 0.25, y0 - dcy); ringShape.lineTo(dr + 0.25, dr + 0.25); ringShape.lineTo(-dr - 0.25, dr + 0.25); ringShape.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, dr + 0.02, 0, Math.PI * 2, true); ringShape.holes.push(hole);
  swall.push(new THREE.ExtrudeGeometry(ringShape, { depth: 0.4, bevelEnabled: false, curveSegments: 40 }).translate(0, dcy, sz - 0.2));
  group.add(new THREE.Mesh(BAG.add(merge(swall)), mat({ colour: '#5d6166', roughness: 0.55, metalness: 0.6 })));
  lev.solid(V.x[0], V.x[1], sz - 0.2, sz + 0.2, h, 'metal');
  const doorG = [xform(new THREE.CylinderGeometry(dr, dr, 0.55, 48), { pos: [0, dcy, sz + 0.1], rot: [Math.PI / 2, 0, 0] }), xform(new THREE.TorusGeometry(dr + 0.04, 0.07, 8, 48), { pos: [0, dcy, sz + 0.24] })];
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; doorG.push(xform(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10), { pos: [Math.cos(a) * (dr - 0.22), dcy + Math.sin(a) * (dr - 0.22), sz + 0.4], rot: [Math.PI / 2, 0, 0] })); }
  doorG.push(xform(new THREE.TorusGeometry(0.46, 0.04, 8, 32), { pos: [0, dcy, sz + 0.55] }), cyl(0.09, 0.09, 0.2, [0, dcy, sz + 0.47], [Math.PI / 2, 0, 0], 14));
  for (let i = 0; i < 3; i++) doorG.push(xform(new THREE.BoxGeometry(0.92, 0.05, 0.05), { pos: [0, dcy, sz + 0.55], rot: [0, 0, i * Math.PI / 3] }));
  doorG.push(box(0.5, 1.6, 0.5, [dr + 0.1, dcy, sz + 0.35]));          // the hinge block
  group.add(new THREE.Mesh(BAG.add(merge(doorG)), vaultSteel));
  // ---- the drill rig: a base plate clamped to the door, a mast and feed, the motor and its spinning bit
  const rigX = -0.55, rigY = dcy + 0.35;
  const rigG = [box(0.5, 0.9, 0.06, [rigX, rigY - 0.1, sz + 0.41]), box(0.12, 0.9, 0.12, [rigX - 0.22, rigY - 0.1, sz + 0.5]), box(0.28, 0.12, 0.5, [rigX, rigY + 0.4, sz + 0.62]), cyl(0.12, 0.12, 0.4, [rigX, rigY, sz + 0.95], [Math.PI / 2, 0, 0], 16), box(0.2, 0.18, 0.22, [rigX, rigY + 0.17, sz + 0.98])];
  group.add(new THREE.Mesh(BAG.add(merge(rigG)), mat({ colour: '#c9481c', roughness: 0.5, metalness: 0.4 })));
  const bit = new THREE.Mesh(BAG.add(merge([cyl(0.028, 0.028, 0.34, [0, 0, 0], [Math.PI / 2, 0, 0], 6), box(0.07, 0.012, 0.3, [0, 0, 0])])), mat({ colour: '#d6d9dc', roughness: 0.2, metalness: 1 }));
  bit.position.set(rigX, rigY, sz + 0.6);
  group.add(bit);
  // the generator (its own power: the cut leaves the drill running), the floodlight, the laptop on its stand, cables
  const gen = [box(1.2, 0.8, 0.7, [-4.5, y0 + 0.45, -12.4]), box(1.24, 0.1, 0.74, [-4.5, y0 + 0.05, -12.4]), cyl(0.05, 0.05, 0.4, [-4.0, y0 + 1.05, -12.6], null, 8)];
  group.add(new THREE.Mesh(BAG.add(merge(gen)), mat({ colour: '#d8b21e', roughness: 0.55, metalness: 0.3 })));
  lev.solid(-5.1, -3.9, -12.75, -12.05, 0.9, 'metal', CELL.LOW);
  const flood = [cyl(0.015, 0.015, 1.7, [3.0, y0 + 0.85, -11.2], [0.25, 0, 0], 6), cyl(0.015, 0.015, 1.7, [3.2, y0 + 0.85, -10.9], [-0.15, 0, 0.25], 6), cyl(0.015, 0.015, 1.7, [2.8, y0 + 0.85, -10.9], [-0.15, 0, -0.25], 6), box(0.36, 0.28, 0.16, [3.0, y0 + 1.8, -11.1])];
  steelG.push(...flood);
  const lens = new THREE.Mesh(BAG.add(box(0.3, 0.22, 0.01, [3.0, y0 + 1.8, -11.19])), basic(new THREE.Color(3, 2.7, 2.2), { toneMapped: false }));
  lens.rotation.y = 0;
  group.add(lens);
  const [lx, lz] = [0.8, -11.3];
  steelG.push(cyl(0.02, 0.02, 0.95, [lx, y0 + 0.48, lz], null, 6), box(0.4, 0.02, 0.3, [lx, y0 + 0.96, lz]), box(0.34, 0.015, 0.24, [lx, y0 + 0.98, lz + 0.02]));
  const lapScreen = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(0.33, 0.21)), mat({ colour: '#ffffff', roughness: 0.3 }, { map: canvasTex(textCanvas('DRILL  ▮▮▮▮▮▯▯  RPM 1840', { w: 512, h: 320, font: '700 40px monospace', colour: '#5cff8a', bg: '#06140a' })), emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.9 }));
  lapScreen.material.emissiveMap = lapScreen.material.map;
  lapScreen.position.set(lx, y0 + 1.09, lz - 0.1); lapScreen.rotation.set(-0.25, Math.PI, 0);
  group.add(lapScreen);
  lev.solid(lx - 0.2, lx + 0.2, lz - 0.15, lz + 0.15, 1.0, 'plastic', CELL.LOW);
  steelG.push(box(0.03, 0.03, 1.6, [-3.0, y0 + 0.02, -12.0]), box(3.6, 0.03, 0.03, [-2.2, y0 + 0.02, -12.8]), box(0.03, 0.03, 1.4, [0.2, y0 + 0.02, -11.6]));
  // ---- the data core behind the door: a glass cylinder full of light on its pedestal
  const [kx, ky, kz] = VA.CORE;
  steelG.push(cyl(0.6, 0.7, ky - y0, [kx, (y0 + ky) / 2, kz], null, 24), cyl(0.45, 0.45, 0.05, [kx, ky + 1.04, kz], null, 24));
  const core = new THREE.Mesh(BAG.add(cyl(0.34, 0.34, 1.0, [kx, ky + 0.52, kz], null, 32)), mat('core', { transparent: true, opacity: 0.9 }));
  group.add(core);
  const coreGlow = lightPoints([{ pos: [kx, ky + 0.5, kz], colour: '#5fe0ff', size: 2.4, mode: 0 }], { time: STORM_U.uTime, near: [0, 0] });
  group.add(coreGlow);
  // ---- the security office: solid walls, glass towards the hall either side of the door, the CCTV monitors
  const SO = VA.OFFICE, oh = h, gH = EX.GLASS_H;
  for (const x of SO.x) { wallG.push(box(wt, oh, SO.z[1] - SO.z[0], [x, y0 + oh / 2, (SO.z[0] + SO.z[1]) / 2])); lev.solid(x - wt / 2, x + wt / 2, SO.z[0], SO.z[1], oh, 'plastic'); }
  wallG.push(box(SO.x[1] - SO.x[0] + wt, oh, wt, [0, y0 + oh / 2, SO.z[1]])); lev.solid(SO.x[0], SO.x[1], SO.z[1] - wt / 2, SO.z[1] + wt / 2, oh, 'plastic');
  glassRun(space, lev, 'secW', [SO.x[0] + wt / 2, SO.z[0]], [VA.OFFICE_DOOR[0], SO.z[0]], gH, EX.GLASS_PANEL, frames);
  glassRun(space, lev, 'secE', [VA.OFFICE_DOOR[1], SO.z[0]], [SO.x[1] - wt / 2, SO.z[0]], gH, EX.GLASS_PANEL, frames);
  wallG.push(box(SO.x[1] - SO.x[0], oh - gH, wt, [0, y0 + gH + (oh - gH) / 2, SO.z[0]]));
  const secDesk = [box(6, 0.05, 0.8, [0, y0 + 0.74, SO.z[1] - 0.6]), box(6, 0.7, 0.04, [0, y0 + 0.36, SO.z[1] - 0.95])];
  steelG.push(...secDesk);
  lev.solid(-3, 3, SO.z[1] - 1.0, SO.z[1] - 0.15, 0.76, 'plastic', CELL.LOW);
  const monitors = [], mW = 0.96, mH = 0.54;
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const s = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(mW, mH)), basic('#050607'));
    s.position.set((c - 1) * (mW + 0.08), y0 + 1.25 + (1 - r) * (mH + 0.06), SO.z[1] - wt / 2 - 0.03);
    s.rotation.y = Math.PI;
    s.userData.cell = [r, c];
    group.add(s);
    monitors.push(s);
  }
  steelG.push(box(3 * mW + 0.3, 2 * mH + 0.22, 0.04, [0, y0 + 1.25 + (mH + 0.06) / 2, SO.z[1] - wt / 2 - 0.01]));
  // ---- the stair doors: welded steel plates over both, rigged with charges (and the flights above them blocked)
  const rigged = [];
  for (const sx of [-1, 1]) {
    const g = stairBarrier('rigged', -0.65, 0.65, y0, 0);
    g.rotation.y = sx * Math.PI / 2; g.position.set(sx * 8.12, 0, CORE.stairA.door[1]);
    group.add(g);
    lev.solid(sx * 8 - 0.12, sx * 8 + 0.12, -3.65, -2.35, 2.3, 'metal');
    rigged.push({ level: 'f59', pos: new THREE.Vector3(sx * 8.4, y0, CORE.stairA.door[1]) });
  }
  const yU = LEV.f60.floor;
  for (const [xa, xb] of [[-7.9, -6.1], [6.1, 7.9]]) { groups.f60.add(stairBarrier('rigged', xa, xb, yU, -4.4)); rigged.push({ level: 'f60', pos: new THREE.Vector3((xa + xb) / 2, yU, -4.0) }); }
  // ---- red emergency lamps, EXIT signs, dome cameras for the CCTV
  const emerg = [];
  for (const [x, z] of [[-8.1, -6], [8.1, -6], [-8.1, 6], [8.1, 6], [0, 8.1], [-19.6, 0], [19.6, 0], [0, -9.8], [0, 9.8]]) emerg.push(box(0.22, 0.12, 0.08, [x, y0 + 2.75, z]));
  group.add(new THREE.Mesh(BAG.add(merge(emerg)), pw.emergency(basic(new THREE.Color(3.2, 0.25, 0.12), { toneMapped: false }))));
  const domes = [];
  for (const c of HW.cctv.CAMS) if (c.level === 'f59') domes.push(xform(new THREE.SphereGeometry(0.09, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), { pos: [c.pos[0], yC - 0.01, c.pos[2]] }), cyl(0.11, 0.11, 0.03, [c.pos[0], yC - 0.015, c.pos[2]], null, 14));
  group.add(new THREE.Mesh(BAG.add(merge(domes)), mat({ colour: '#1a1c1e', roughness: 0.2, metalness: 0.4 })));
  // ---- merge
  group.add(new THREE.Mesh(BAG.add(merge(frames)), mat({ colour: '#2b2e33', roughness: 0.5, metalness: 0.7 })), new THREE.Mesh(BAG.add(merge(steelG)), steel), new THREE.Mesh(BAG.add(merge(wallG)), wallMat), new THREE.Mesh(BAG.add(merge(trayG)), mat({ colour: '#6a6e72', roughness: 0.5, metalness: 0.7 })));
  let drillOn = true;
  return {
    group, monitors, rigged, core, fog: fogPts, leds: ledPts,
    drill: { bit, tip: new THREE.Vector3(rigX, rigY, sz + 0.42), get on() { return drillOn; }, set on(v) { drillOn = v; } },
    /** The shared interior lights on this floor: cold white over the hall, the crew's floodlight on the generator. */
    rig: { sky: '#d2e2ff', ground: '#151a22', i: 0.42, points: [{ pos: [3.0, y0 + 1.9, -11.0], colour: '#ffe2b8', i: 14, d: 9, gen: true }, { pos: [-14, yC - 0.5, -10], colour: '#cfe4ff', i: 14, d: 16 }, { pos: [14, yC - 0.5, 10], colour: '#cfe4ff', i: 14, d: 16 }, { pos: [-2, yC - 0.5, -3.5], colour: '#e4ecff', i: 9, d: 10 }] },
    setPower(k) { pw.set(k); },
    update(dt) {
      if (drillOn) bit.rotation.z += 32 * dt;
    }
  };
}
