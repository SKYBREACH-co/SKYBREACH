// Collision queries. Exterior: analytic airliner shapes in airliner-local space (fuselage loft by Z, wing/fin/tailplane
// slabs, engine capsules, antennas, radome) for the hook sweep, body contacts and the line-chafe test.
// Interior: the cabin's 2D grid (0.25 m cells), wall/box raycasts and line of sight.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp } from '../utils.js';

const AL = CONFIG.airliner;
const ANCHOR_COS = Math.cos(AL.ROOF_ANCHOR_ANGLE_DEG * Math.PI / 180);
const _q = new THREE.Vector3(), _d = new THREE.Vector3(), _ab = new THREE.Vector3(), _r = new THREE.Vector3();
const _n = new THREE.Vector3(), _u = new THREE.Vector3();
const _hitLocal = new THREE.Vector3(), _hitN = new THREE.Vector3();
const ZAXIS = new THREE.Vector3(0, 0, 1);

// ---------------------------------------------------------------- shape tests (airliner-local)
// Each returns a penetration depth (> 0 inside) and writes an outward normal to outN.
function slabDepth(s, p, inflate, outN) {
  _ab.subVectors(s.b, s.a);
  const L = _ab.length();
  _u.copy(_ab).multiplyScalar(1 / L);
  const along = _r.subVectors(p, s.a).dot(_u);
  const ds = Math.min(along, L - along) + inflate;   // depth along the span (end caps)
  if (ds <= 0) return -1;
  _q.copy(s.a).addScaledVector(_u, clamp(along, 0, L));
  _r.subVectors(p, _q);
  _n.crossVectors(_u, ZAXIS);
  if (_n.lengthSq() < 1e-6) _n.set(0, 1, 0); else _n.normalize();
  const dc = s.halfChord + inflate - Math.abs(_r.z);   // chord runs along Z
  const dt = s.halfThick + inflate - Math.abs(_r.dot(_n));
  if (dc <= 0 || dt <= 0) return -1;
  if (dt <= dc && dt <= ds) outN.copy(_n).multiplyScalar(Math.sign(_r.dot(_n)) || 1);
  else if (dc <= ds) outN.set(0, 0, Math.sign(_r.z) || 1);
  else outN.copy(_u).multiplyScalar(along < L * 0.5 ? -1 : 1);
  return Math.min(dc, dt, ds);
}
function capsuleDepth(c, p, inflate, outN) {
  _ab.subVectors(c.b, c.a);
  const t = clamp(_r.subVectors(p, c.a).dot(_ab) / _ab.lengthSq(), 0, 1);
  _q.copy(c.a).addScaledVector(_ab, t);
  outN.subVectors(p, _q);
  const d = outN.length();
  const depth = c.r + inflate - d;
  if (depth <= 0) return -1;
  if (d > 1e-6) outN.multiplyScalar(1 / d); else outN.set(0, 1, 0);
  return depth;
}
function fuselageDepth(fus, p, inflate, outN) {
  if (p.z < -32 || p.z > 32) return -1;
  const f = fus(p.z);
  const dx = p.x, dy = p.y - f.cy;
  const d = Math.hypot(dx, dy);
  const depth = f.r + inflate - d;
  if (depth <= 0) return -1;
  if (d > 1e-6) outN.set(dx / d, dy / d, 0); else outN.set(0, 1, 0);
  return depth;
}
function boxDepth(b, p, inflate, outN) {
  const dx = b.half.x + inflate - Math.abs(p.x - b.p.x), dy = b.half.y + inflate - Math.abs(p.y - b.p.y), dz = b.half.z + inflate - Math.abs(p.z - b.p.z);
  if (dx <= 0 || dy <= 0 || dz <= 0) return -1;
  if (dx < dy && dx < dz) outN.set(Math.sign(p.x - b.p.x) || 1, 0, 0);
  else if (dy < dz) outN.set(0, Math.sign(p.y - b.p.y) || 1, 0);
  else outN.set(0, 0, Math.sign(p.z - b.p.z) || 1);
  return Math.min(dx, dy, dz);
}
function ellipsoidDepth(e, p, inflate, outN) {
  const sx = e.scale.x + inflate, sy = e.scale.y + inflate, sz = e.scale.z + inflate;
  const x = (p.x - e.p.x) / sx, y = (p.y - e.p.y) / sy, z = (p.z - e.p.z) / sz;
  const k = x * x + y * y + z * z;
  if (k >= 1) return -1;
  outN.set(x / sx, y / sy, z / sz).normalize();
  return (1 - Math.sqrt(k)) * Math.min(sx, sy, sz);
}

/**
 * Deepest contact of a local point (with a radius) against every airliner shape.
 * Returns null or { part, depth, normal (local) }. part: fuselage | wing | fin | tailplane | engine | antenna | radome.
 */
const _best = { part: null, depth: 0, normal: new THREE.Vector3(), index: -1 };
const _tn = new THREE.Vector3();
export function contactAirliner(airliner, pLocal, radius = 0) {
  const p = pLocal;
  if (Math.abs(p.x) > 33 + radius || p.y < -6 - radius || p.y > 13 + radius || p.z < -33 - radius || p.z > 34 + radius) return null;
  const C = airliner.colliders;
  _best.part = null; _best.depth = 0; _best.index = -1;
  const consider = (depth, part, i) => { if (depth > _best.depth) { _best.depth = depth; _best.part = part; _best.normal.copy(_tn); _best.index = i; } };
  consider(fuselageDepth(C.fuselage, p, radius, _tn), 'fuselage', 0);
  if (Math.abs(p.x) > 2) for (let i = 0; i < C.wings.length; i++) consider(slabDepth(C.wings[i], p, radius, _tn), 'wing', i);
  if (p.z > 14) {
    for (let i = 0; i < C.fin.length; i++) consider(slabDepth(C.fin[i], p, radius, _tn), 'fin', i);
    for (let i = 0; i < C.tailplane.length; i++) consider(slabDepth(C.tailplane[i], p, radius, _tn), 'tailplane', i);
  }
  for (let i = 0; i < C.engines.length; i++) consider(capsuleDepth(C.engines[i], p, radius, _tn), 'engine', i);
  for (let i = 0; i < C.antennas.length; i++) consider(boxDepth(C.antennas[i], p, radius, _tn), 'antenna', i);
  consider(ellipsoidDepth(C.radome, p, radius, _tn), 'radome', 0);
  return _best.part ? _best : null;
}

/** Can a hook grip this surface? 'vacuum' on the roof (z -20..+22 within 60 degrees of the top) and the radome, 'claw' on antennas and the fin root. */
export function gripAt(airliner, part, pLocal, normalLocal) {
  if (part === 'antenna') return 'claw';
  if (part === 'radome') return 'vacuum';
  if (part === 'fin') return pLocal.y < 4.6 && pLocal.z < 26 ? 'claw' : null;
  if (part === 'fuselage') {
    if (pLocal.z < AL.ROOF_ANCHOR_Z[0] || pLocal.z > AL.ROOF_ANCHOR_Z[1]) return null;
    return normalLocal.y >= ANCHOR_COS ? 'vacuum' : null;
  }
  return null; // wings, engines, tailplane, glass: the hook bounces off
}

/**
 * Sweep a moving point from a to b (world, Airliner Frame) against the airliner. Claw points act as 0.6 m spheres so
 * antennas and the fin root are catchable. Returns null or { t, part, grip, local, normal (local), world }.
 */
const _wa = new THREE.Vector3(), _wb = new THREE.Vector3(), _wm = new THREE.Vector3();
const _sweep = { t: 0, part: '', grip: null, local: new THREE.Vector3(), normal: new THREE.Vector3(), world: new THREE.Vector3(), claw: -1 };
export function sweepVsAirliner(airliner, a, b, clawRadius = 0.6) {
  airliner.toLocal(a, _wa);
  airliner.toLocal(b, _wb);
  const len = _wa.distanceTo(_wb);
  // claw spheres first (segment-sphere)
  let bestT = Infinity, clawIdx = -1;
  _d.subVectors(_wb, _wa);
  for (let i = 0; i < airliner.claws.length; i++) {
    const c = airliner.claws[i].pos;
    const L2 = _d.lengthSq();
    const t = L2 > 1e-9 ? clamp(_r.subVectors(c, _wa).dot(_d) / L2, 0, 1) : 0;
    _q.copy(_wa).addScaledVector(_d, t);
    if (_q.distanceToSquared(c) < clawRadius * clawRadius && t < bestT) { bestT = t; clawIdx = i; }
  }
  const steps = Math.max(1, Math.ceil(len / 0.2));
  let prevInside = false, hitT = -1;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    if (t > bestT) break;
    _wm.copy(_wa).addScaledVector(_d, t);
    if (contactAirliner(airliner, _wm, 0)) { hitT = t; break; }
  }
  if (hitT >= 0 && hitT <= bestT) {
    // bisect to the surface
    let lo = hitT - 1 / steps, hi = hitT;
    for (let k = 0; k < 8; k++) {
      const mid = (lo + hi) * 0.5;
      _wm.copy(_wa).addScaledVector(_d, mid);
      if (contactAirliner(airliner, _wm, 0)) hi = mid; else lo = mid;
    }
    _wm.copy(_wa).addScaledVector(_d, hi);
    const c = contactAirliner(airliner, _wm, 0.001);
    const part = c ? c.part : 'fuselage';
    _hitN.copy(c ? c.normal : _n.set(0, 1, 0));
    _hitLocal.copy(_wm).addScaledVector(_hitN, c ? c.depth : 0);
    _sweep.t = hi; _sweep.part = part; _sweep.claw = -1;
    _sweep.grip = gripAt(airliner, part, _hitLocal, _hitN);
    _sweep.local.copy(_hitLocal); _sweep.normal.copy(_hitN);
    airliner.toWorld(_sweep.local, _sweep.world);
    return _sweep;
  }
  if (clawIdx >= 0) {
    const cp = airliner.claws[clawIdx].pos;
    _sweep.t = bestT; _sweep.part = clawIdx < 3 ? 'antenna' : 'fin'; _sweep.grip = 'claw'; _sweep.claw = clawIdx;
    _sweep.local.copy(cp); _sweep.normal.set(0, 1, 0);
    airliner.toWorld(_sweep.local, _sweep.world);
    return _sweep;
  }
  return null;
}

// ---------------------------------------------------------------- hazard volumes (airliner-local)
const HZ = CONFIG.hazards;
/** Engine intake cone: returns null or { engine, axial, radial, dist (to the intake centre) }. */
export function inIntake(airliner, pLocal, extra = 0) {
  for (let i = 0; i < airliner.engines.length; i++) {
    const e = airliner.engines[i];
    const axial = e.intake.z - pLocal.z; // metres ahead of the intake lip
    if (axial < -0.6 || axial > HZ.INTAKE_LEN + extra) continue;
    const radial = Math.hypot(pLocal.x - e.intake.x, pLocal.y - e.intake.y);
    const allowed = HZ.INTAKE_R + extra;
    if (radial > allowed) continue;
    return { engine: i, axial, radial, dist: Math.hypot(axial, radial) };
  }
  return null;
}
/** Jet blast cylinder behind each engine. */
export function inBlast(airliner, pLocal) {
  for (let i = 0; i < airliner.engines.length; i++) {
    const e = airliner.engines[i];
    const behind = pLocal.z - e.exhaust.z;
    if (behind < 0 || behind > HZ.BLAST_LEN) continue;
    const radial = Math.hypot(pLocal.x - e.exhaust.x, pLocal.y - e.exhaust.y + behind * 0.03);
    if (radial < HZ.BLAST_R) return { engine: i, behind, radial, k: 1 - behind / HZ.BLAST_LEN };
  }
  return null;
}
/** Wingtip vortex tube: returns null or { side (-1 left, +1 right), radial, k }. */
export function inVortex(pLocal) {
  for (const side of [-1, 1]) {
    const tip = side < 0 ? AL.NAV.left : AL.NAV.right;
    const behind = pLocal.z - tip[2];
    if (behind < 0 || behind > HZ.VORTEX_LEN) continue;
    // the core drifts slightly inboard and sinks as it trails
    const cx = tip[0] - side * behind * 0.02, cy = tip[1] - behind * 0.04;
    const radial = Math.hypot(pLocal.x - cx, pLocal.y - cy);
    if (radial < HZ.VORTEX_R) return { side, radial, k: 1 - radial / HZ.VORTEX_R, cx, cy };
  }
  return null;
}
/** Does a straight line (world) chafe on the fin, tailplane or tail cone, or cross an intake? */
const _la = new THREE.Vector3(), _lb = new THREE.Vector3(), _lp = new THREE.Vector3();
export function lineHazards(airliner, aWorld, bWorld, skipNear = 1.2) {
  airliner.toLocal(aWorld, _la);
  airliner.toLocal(bWorld, _lb);
  const len = _la.distanceTo(_lb);
  const n = Math.max(4, Math.ceil(len / 0.5));
  let chafe = null, intake = false;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (t * len < skipNear || (1 - t) * len < skipNear) continue;
    _lp.lerpVectors(_la, _lb, t);
    if (!intake && inIntake(airliner, _lp)) intake = true;
    if (!chafe) {
      const c = contactAirliner(airliner, _lp, 0.05);
      // edges only: the fin, the tailplane, the tail cone and the wings (a line lying along the smooth roof skin is fine)
      if (c && (c.part === 'fin' || c.part === 'tailplane' || (c.part === 'fuselage' && _lp.z > 18))) chafe = c.part === 'fuselage' ? 'tailcone' : c.part;
      else if (c && c.part === 'wing') chafe = 'wing';
    }
    if (chafe && intake) break;
  }
  return { chafe, intake };
}

/** Roof surface height (airliner-local y of the crown) at z. */
export function roofY(airliner, z) { const f = airliner.fuselage(z); return f.cy + f.r; }

// ================================================================ Interior: cabin grid
export const CELL = { FREE: 0, WALL: 1, SEAT: 2, LOW: 3, CURTAIN: 4 };

/**
 * Grid over the main deck: x from X0 (cols), z from Z0 (rows), CELL-sized cells.
 * Built by models/cabin.js from the layout; this module only stores and queries it.
 */
export class Grid {
  constructor(x0, z0, cols, rows, cell) {
    this.x0 = x0; this.z0 = z0; this.cols = cols; this.rows = rows; this.cell = cell;
    this.data = new Uint8Array(cols * rows);
    this.doors = new Map(); // index -> door object with .open
  }
  idx(c, r) { return r * this.cols + c; }
  col(x) { return Math.floor((x - this.x0) / this.cell); }
  row(z) { return Math.floor((z - this.z0) / this.cell); }
  inside(c, r) { return c >= 0 && r >= 0 && c < this.cols && r < this.rows; }
  get(c, r) { return this.inside(c, r) ? this.data[r * this.cols + c] : CELL.WALL; }
  set(c, r, v) { if (this.inside(c, r)) this.data[r * this.cols + c] = v; }
  at(x, z) { return this.get(this.col(x), this.row(z)); }
  centreX(c) { return this.x0 + (c + 0.5) * this.cell; }
  centreZ(r) { return this.z0 + (r + 0.5) * this.cell; }
  /** Fill a box (world x/z range) with a value. */
  fill(xa, xb, za, zb, v) {
    const c0 = this.col(Math.min(xa, xb) + 1e-4), c1 = this.col(Math.max(xa, xb) - 1e-4);
    const r0 = this.row(Math.min(za, zb) + 1e-4), r1 = this.row(Math.max(za, zb) - 1e-4);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.set(c, r, v);
  }
  walkable(c, r) { const v = this.get(c, r); if (v === CELL.FREE) return true; if (v === CELL.CURTAIN) { const d = this.doors.get(this.idx(c, r)); return !d || d.walkable !== false; } return false; }
  /** Does a closed curtain or door block sight at this cell? */
  blocksSight(c, r) {
    const v = this.get(c, r);
    if (v === CELL.WALL) return true;
    if (v === CELL.CURTAIN) { const d = this.doors.get(this.idx(c, r)); return d ? !d.open : false; }
    return false;
  }
  /** Low cover (seat backs, carts) at this cell? */
  low(c, r) { const v = this.get(c, r); return v === CELL.SEAT || v === CELL.LOW; }
}

/**
 * Grid line of sight between two world points (x, z) using a DDA walk. Heights matter only for low cover:
 * if either end is below seat-back height, seat and cart cells block too.
 */
export function gridLOS(grid, ax, az, bx, bz, lowBlocks = false) {
  let c = grid.col(ax), r = grid.row(az);
  const c1 = grid.col(bx), r1 = grid.row(bz);
  const dx = bx - ax, dz = bz - az;
  const stepC = dx > 0 ? 1 : -1, stepR = dz > 0 ? 1 : -1;
  const tdC = dx !== 0 ? Math.abs(grid.cell / dx) : Infinity, tdR = dz !== 0 ? Math.abs(grid.cell / dz) : Infinity;
  let tC = dx !== 0 ? ((dx > 0 ? grid.x0 + (c + 1) * grid.cell : grid.x0 + c * grid.cell) - ax) / dx : Infinity;
  let tR = dz !== 0 ? ((dz > 0 ? grid.z0 + (r + 1) * grid.cell : grid.z0 + r * grid.cell) - az) / dz : Infinity;
  let guard = 0;
  while ((c !== c1 || r !== r1) && guard++ < 600) {
    if (tC < tR) { c += stepC; tC += tdC; } else { r += stepR; tR += tdR; }
    if (c === c1 && r === r1) break;
    if (grid.blocksSight(c, r)) return false;
    if (lowBlocks && grid.low(c, r)) return false;
  }
  return true;
}

/**
 * Ray against a list of axis-aligned boxes { min: Vector3, max: Vector3, material, kind }.
 * Returns the nearest { t, box, normal } or null.
 */
const _rn = new THREE.Vector3();
export function raycastBoxes(boxes, ro, rd, maxT) {
  let best = null, bestT = maxT;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.enabled === false) continue;
    let tmin = 0, tmax = bestT, axis = -1, sgn = 0;
    let ok = true;
    for (let k = 0; k < 3; k++) {
      const o = k === 0 ? ro.x : k === 1 ? ro.y : ro.z, d = k === 0 ? rd.x : k === 1 ? rd.y : rd.z;
      const lo = k === 0 ? b.min.x : k === 1 ? b.min.y : b.min.z, hi = k === 0 ? b.max.x : k === 1 ? b.max.y : b.max.z;
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let t1 = (lo - o) / d, t2 = (hi - o) / d, s = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = k; sgn = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) { ok = false; break; }
    }
    if (!ok || tmin >= bestT || axis < 0) continue;
    bestT = tmin;
    _rn.set(0, 0, 0);
    if (axis === 0) _rn.x = sgn; else if (axis === 1) _rn.y = sgn; else _rn.z = sgn;
    best = { t: tmin, box: b, normal: _rn.clone() };
  }
  return best;
}

/**
 * Ray against the cabin hull from the inside: the inner trim cylinder (radius R about the z axis at y = 0), the floor
 * and the ceiling. Returns { t, kind: 'hull' | 'window' | 'floor' | 'ceiling', normal } or null.
 */
export function raycastCabinShell(ro, rd, maxT, opts) {
  const R = opts.radius, floorY = opts.floorY, ceilY = opts.ceilY;
  let best = null;
  // cylinder x^2 + y^2 = R^2 (ray starts inside)
  const a = rd.x * rd.x + rd.y * rd.y;
  if (a > 1e-9) {
    const b = 2 * (ro.x * rd.x + ro.y * rd.y), c = ro.x * ro.x + ro.y * ro.y - R * R;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b + Math.sqrt(disc)) / (2 * a);
      if (t > 0 && t < maxT) {
        const hy = ro.y + rd.y * t, hz = ro.z + rd.z * t, hx = ro.x + rd.x * t;
        let kind = 'hull';
        if (opts.isWindow && opts.isWindow(hx, hy, hz)) kind = 'window';
        best = { t, kind, normal: new THREE.Vector3(-hx, -hy, 0).normalize() };
      }
    }
  }
  if (rd.y < -1e-6) { const t = (floorY - ro.y) / rd.y; if (t > 0 && t < maxT && (!best || t < best.t)) best = { t, kind: 'floor', normal: new THREE.Vector3(0, 1, 0) }; }
  if (rd.y > 1e-6 && ceilY !== undefined) { const t = (ceilY - ro.y) / rd.y; if (t > 0 && t < maxT && (!best || t < best.t)) best = { t, kind: 'ceiling', normal: new THREE.Vector3(0, -1, 0) }; }
  return best;
}
