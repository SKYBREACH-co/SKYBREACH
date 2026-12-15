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

const GR = CONFIG.grapple;
const _sp = new THREE.Vector3(), _sb = new THREE.Vector3();
/** The grip point nearest pLocal within r metres: the crown (any roof point in the anchor zone) or a claw point. */
function nearestGrip(airliner, pLocal, r, out) {
  let best = r * r, claw = -2;
  const z = clamp(pLocal.z, AL.ROOF_ANCHOR_Z[0], AL.ROOF_ANCHOR_Z[1]);
  _sp.set(0, roofY(airliner, z), z);
  let d2 = _sp.distanceToSquared(pLocal);
  if (d2 < best) { best = d2; claw = -1; _sb.copy(_sp); }
  for (let i = 0; i < airliner.claws.length; i++) {
    d2 = airliner.claws[i].pos.distanceToSquared(pLocal);
    if (d2 < best) { best = d2; claw = i; _sb.copy(airliner.claws[i].pos); }
  }
  if (claw < -1) return false;
  out.claw = claw;
  out.grip = claw < 0 ? 'vacuum' : 'claw';
  out.part = claw < 0 ? 'fuselage' : claw < 3 ? 'antenna' : 'fin';
  out.local.copy(_sb); out.normal.set(0, 1, 0);
  airliner.toWorld(out.local, out.world);
  return true;
}
/**
 * The forgiving hook: a strike on the hull (the side, a wing root, the tailplane, glass) within r metres of a grip point
 * slides there and holds. Rewrites the sweep result sw as that grip and returns true; false leaves it a bounce.
 */
export function snapGrip(airliner, sw, r = GR.SNAP_R) {
  if (sw.grip) return true;
  return nearestGrip(airliner, sw.local, r, sw);
}
/**
 * A hook in flight that skims over the crown (or past a claw point) without touching it is pulled down onto it.
 * worldPos: the hook now. Returns null or a sweep-shaped result ({ part, grip, local, normal, world, claw }).
 */
const _near = { t: 1, part: '', grip: null, local: new THREE.Vector3(), normal: new THREE.Vector3(), world: new THREE.Vector3(), claw: -1 };
export function nearGrip(airliner, worldPos, r = GR.NEAR_ROOF) {
  airliner.toLocal(worldPos, _hitLocal);
  if (_hitLocal.y < roofY(airliner, clamp(_hitLocal.z, -30, 30)) - 1.5) return null;   // below the crown: the side, not the top
  return nearestGrip(airliner, _hitLocal, r, _near) ? _near : null;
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

// ---------------------------------------------------------------- bullets and blasts in the cabin (Airliner Frame)
const CB = CONFIG.cabin;
const GALLEY_Z = [[12.6, 16.6], [-2.8, -0.4], [-14.9, -12.5], [-27.5, -24.5]];
const SURFACE_OF_CELL = (z, v) => {
  if (v === CELL.SEAT) return 'fabric';
  if (v === CELL.LOW) return 'steel';
  for (const [a, b] of GALLEY_Z) if (z > a && z < b) return 'steel';
  return 'plastic';
};
const CELL_TOP = { [CELL.WALL]: CB.CEIL_Y + 0.1, [CELL.SEAT]: CB.FLOOR_Y + CB.SEAT_BACK_H, [CELL.LOW]: CB.FLOOR_Y + 0.95 };

/** Shell hit: the inner trim (a circle of the section's radius about its centre line), refined in the nose taper. */
function shellT(cab, ro, rd, maxT) {
  let s = cab.section(ro.z), t = -1;
  for (let k = 0; k < 3; k++) {
    const oy = ro.y - s.cy;
    const a = rd.x * rd.x + rd.y * rd.y;
    if (a < 1e-9) return -1;
    const b = 2 * (ro.x * rd.x + oy * rd.y), c = ro.x * ro.x + oy * oy - s.r * s.r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    t = (-b + Math.sqrt(disc)) / (2 * a);
    if (t <= 0) return -1;
    const z = ro.z + rd.z * t;
    const s2 = cab.section(z);
    if (Math.abs(s2.r - s.r) < 0.005 && Math.abs(s2.cy - s.cy) < 0.005) break;
    s = s2;
  }
  return t > 0 && t < maxT ? t : -1;
}

/**
 * A round through the cabin from ro along unit rd (Airliner Frame). Tests the floor, the ceiling, the hull trim (and
 * its windows) and the collision grid's solid cells at their heights: walls and monuments are full height, seat
 * backs and carts low. Closed curtains let rounds through (listed in out.curtains); the closed cockpit door stops them.
 * Returns out = { t, point, normal, surface } or null. Surfaces: carpet, ceiling, hull, window, plastic, steel, fabric, door.
 */
export function raycastCabin(cab, ro, rd, maxT, out = {}) {
  if (cab.raycast) return cab.raycast(ro, rd, maxT, out);
  const crew = ro.y > CB.CREW_REST_FLOOR - 0.05 && ro.z > 12.2 && ro.z < 17.1 && Math.abs(ro.x) < 1.7;
  const grid = crew ? cab.crewGrid : cab.grid;
  const floorY = crew ? CB.CREW_REST_FLOOR : CB.FLOOR_Y;
  let bestT = maxT, surface = null;
  if (!out.normal) out.normal = new THREE.Vector3();
  if (!out.point) out.point = new THREE.Vector3();
  out.curtains = out.curtains || [];
  out.curtains.length = 0;
  // floor and ceiling (the crew rest's ceiling is the crown shell)
  if (rd.y < -1e-6) { const t = (floorY - ro.y) / rd.y; if (t > 0 && t < bestT) { bestT = t; surface = crew ? 'fabric' : 'carpet'; out.normal.set(0, 1, 0); } }
  if (!crew && rd.y > 1e-6) { const t = (CB.CEIL_Y - ro.y) / rd.y; if (t > 0 && t < bestT) { bestT = t; surface = 'ceiling'; out.normal.set(0, -1, 0); } }
  const ts = shellT(cab, ro, rd, bestT);
  if (ts > 0) {
    bestT = ts; const hx = ro.x + rd.x * ts, hy = ro.y + rd.y * ts, hz = ro.z + rd.z * ts;
    const s = cab.section(hz);
    surface = !crew && cab.windowAt(hz, hy) ? 'window' : 'hull';
    out.normal.set(-hx, -(hy - s.cy), 0).normalize();
  }
  // grid cells along the ray (xz DDA) up to bestT
  const dx = rd.x, dz = rd.z, cell = grid.cell;
  let c = grid.col(ro.x), r = grid.row(ro.z);
  const stepC = dx > 0 ? 1 : -1, stepR = dz > 0 ? 1 : -1;
  const tdC = Math.abs(dx) > 1e-9 ? Math.abs(cell / dx) : Infinity, tdR = Math.abs(dz) > 1e-9 ? Math.abs(cell / dz) : Infinity;
  let tC = Math.abs(dx) > 1e-9 ? ((dx > 0 ? grid.x0 + (c + 1) * cell : grid.x0 + c * cell) - ro.x) / dx : Infinity;
  let tR = Math.abs(dz) > 1e-9 ? ((dz > 0 ? grid.z0 + (r + 1) * cell : grid.z0 + r * cell) - ro.z) / dz : Infinity;
  let tIn = 0, axis = -1, guard = 0;
  while (tIn < bestT && guard++ < 400) {
    const tOut = Math.min(tC, tR);
    if (tIn > 0 && grid.inside(c, r)) {
      const v = grid.data[r * grid.cols + c];
      let solid = false, top = 0, surf = null;
      if (v === CELL.WALL) { solid = true; top = crew ? 9 : CELL_TOP[CELL.WALL]; surf = SURFACE_OF_CELL(ro.z + dz * tIn, v); }
      else if (v === CELL.SEAT || v === CELL.LOW) { solid = !crew; top = CELL_TOP[v]; surf = SURFACE_OF_CELL(ro.z + dz * tIn, v); }
      else if (v === CELL.CURTAIN) {
        const d = grid.doors.get(r * grid.cols + c);
        if (d && d.kind === 'door' && !d.open) { solid = true; top = CB.FLOOR_Y + 2.0; surf = 'door'; }
        else if (d && d.curtain && !d.open && out.curtains.indexOf(d.curtain) < 0) out.curtains.push(d.curtain);
      }
      if (solid) {
        const yIn = ro.y + rd.y * tIn;
        if (yIn <= top && yIn >= floorY - 0.01) {
          bestT = tIn; surface = surf;
          if (axis === 0) out.normal.set(-stepC, 0, 0); else out.normal.set(0, 0, -stepR);
          break;
        }
        if (rd.y < -1e-6) {
          const tTop = (top - ro.y) / rd.y;
          if (tTop > tIn && tTop < tOut && tTop < bestT) { bestT = tTop; surface = surf; out.normal.set(0, 1, 0); break; }
        }
      }
    } else if (tIn === 0 && !grid.inside(c, r)) break;
    if (tC < tR) { c += stepC; tIn = tC; tC += tdC; axis = 0; } else { r += stepR; tIn = tR; tR += tdR; axis = 1; }
    if (!grid.inside(c, r)) break;
  }
  if (!surface) return null;
  out.t = bestT; out.surface = surface;
  out.point.copy(ro).addScaledVector(rd, bestT);
  return out;
}

/**
 * A ray (world space) against characters' hitbox capsules. targets: objects with { c (character), hittable }.
 * Hitboxes are refreshed from the last rendered pose. Returns { target, hb, t } for the nearest, or null.
 */
const _hc = new THREE.Vector3();
export function raycastTargets(targets, roW, rdW, maxT, ignore = null) {
  let best = null, bestT = maxT;
  for (const tg of targets) {
    if (tg === ignore || tg.hittable === false || !tg.c || !tg.c.root.visible) continue;
    tg.c.root.getWorldPosition(_hc);
    // broad phase: a 1.3 m sphere about the hips
    _hc.y += 0.9 * (tg.c.spec ? tg.c.spec.scale : 1);
    const ox = roW.x - _hc.x, oy = roW.y - _hc.y, oz = roW.z - _hc.z;
    const b = ox * rdW.x + oy * rdW.y + oz * rdW.z, cc = ox * ox + oy * oy + oz * oz - 1.69;
    if (b * b - cc < 0 || (b > 0 && cc > 0)) continue;
    tg.c.updateHitboxes();
    for (const hb of tg.c.hitboxes) {
      if (tg.c.severed && tg.c.severed.has(hb.seg)) continue;
      if (hb.seg === 'head' && tg.c.headless) continue;
      const t = rayCapsuleT(roW, rdW, hb.wa, hb.wb, hb.r);
      if (t >= 0 && t < bestT) { bestT = t; best = { target: tg, hb, t }; }
    }
  }
  return best;
}

// ray vs capsule (segment a-b, radius r): entry distance or -1 (same maths as utils.rayCapsule, kept local)
function rayCapsuleT(ro, rd, a, b, r) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const oax = ro.x - a.x, oay = ro.y - a.y, oaz = ro.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz, bard = bax * rd.x + bay * rd.y + baz * rd.z;
  const baoa = bax * oax + bay * oay + baz * oaz, rdoa = rd.x * oax + rd.y * oay + rd.z * oaz, oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba;
  let h = B * B - A * C;
  if (h >= 0 && A > 1e-9) {
    const t = (-B - Math.sqrt(h)) / A, y = baoa + t * bard;
    if (y > 0 && y < baba && t >= 0) return t;
  }
  // end caps
  let best = -1;
  for (const e of [a, b]) {
    const ox = ro.x - e.x, oy = ro.y - e.y, oz = ro.z - e.z;
    const bb = rd.x * ox + rd.y * oy + rd.z * oz, cc = ox * ox + oy * oy + oz * oz - r * r;
    h = bb * bb - cc;
    if (h > 0) { const t2 = -bb - Math.sqrt(h); if (t2 >= 0 && (best < 0 || t2 < best)) best = t2; }
  }
  return best;
}

/** Clear straight line between two cabin points (Airliner Frame)? Walls, monuments and closed doors block; seats only below their tops. */
const _los = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] }, _ld = new THREE.Vector3();
export function cabinLOS(cab, a, b, curtainsBlock = true) {
  if (cab.los) return cab.los(a, b, curtainsBlock);
  _ld.subVectors(b, a);
  const L = _ld.length();
  if (L < 1e-4) return true;
  _ld.multiplyScalar(1 / L);
  const hit = raycastCabin(cab, a, _ld, L - 0.02, _los);
  if (hit) return false;
  return !(curtainsBlock && _los.curtains.length);
}
