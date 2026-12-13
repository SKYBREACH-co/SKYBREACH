// Fast-rope physics (New physics: Fast-rope). Each rope is a Verlet chain of 24 segments of 0.5 m (12 m), 40 mm thick,
// pinned at the top to a boom 1.1 m outboard of Wraith 1's door so it moves with the helicopter. Gravity, the wind and
// the rotor wash (down and outwards) act on every node, with damping 0.02 per step; the deck and the roof stop it, so
// the spare length coils. Segments never stretch but can bunch (the bag the rope is thrown from, the coil on the deck).
// A rider hangs from the rope at distance s below the boom: the rope above them is pulled straight by their weight,
// and they swing on it as a pendulum (the rider's point is kept exactly s from the boom), so they move with it.
// The slide itself is slideStep: a = 9.81 - brake, glove heat, the Recruit auto-brake and the 3 m spacing rule.
import * as THREE from 'three';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';
import { clamp } from '../../../utils.js';

const FR = HW.fastrope, GRAV = HW.frame.GRAVITY;
const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _w = new THREE.Vector3(), _v = new THREE.Vector3();
const _wash = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() };
const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _ref = new THREE.Vector3();

/**
 * The rope drawn as a lit tube through its nodes: SIDES around, a ring per node, with normals (it takes the storm's
 * light and the helicopter's red cabin glow). The frame around the line is carried along it so the tube never twists,
 * and nodes bunched on top of each other borrow the last good direction.
 */
export class RopeMesh {
  constructor(n, radius, material) {
    const R = 6;
    this.n = n; this.R = R; this.radius = radius;
    this.points = Array.from({ length: n }, () => new THREE.Vector3());
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * R * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * R * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + (j + 1) % R, c = (i + 1) * R + j, d = (i + 1) * R + (j + 1) % R;
      idx.push(a, c, b, b, c, d);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.cos = Array.from({ length: R }, (_, j) => Math.cos(j / R * Math.PI * 2));
    this.sin = Array.from({ length: R }, (_, j) => Math.sin(j / R * Math.PI * 2));
  }
  write() {
    const n = this.n, R = this.R, pts = this.points, g = this.mesh.geometry;
    const P = g.attributes.position.array, Nn = g.attributes.normal.array;
    _t.set(0, -1, 0);
    _ref.set(1, 0, 0);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      _d.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]);
      const L = _d.length();
      if (L > 1e-5) _t.copy(_d).multiplyScalar(1 / L);
      // carry the side vector along (parallel transport), re-seeding it if it lines up with the rope
      _n.copy(_ref).addScaledVector(_t, -_ref.dot(_t));
      if (_n.lengthSq() < 1e-6) { _ref.set(Math.abs(_t.x) < 0.9 ? 1 : 0, Math.abs(_t.x) < 0.9 ? 0 : 1, 0); _n.copy(_ref).addScaledVector(_t, -_ref.dot(_t)); }
      _n.normalize();
      _ref.copy(_n);
      _b.crossVectors(_t, _n);
      for (let j = 0; j < R; j++) {
        const c = this.cos[j], s = this.sin[j], k = (i * R + j) * 3;
        const nx = _n.x * c + _b.x * s, ny = _n.y * c + _b.y * s, nz = _n.z * c + _b.z * s;
        Nn[k] = nx; Nn[k + 1] = ny; Nn[k + 2] = nz;
        P[k] = p.x + nx * this.radius; P[k + 1] = p.y + ny * this.radius; P[k + 2] = p.z + nz * this.radius;
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  }
  hide() { this.mesh.visible = false; }
}

export class RopeChain {
  /** side: 'left' | 'right'; heli: the Heli controller whose boom (m.booms[side]) holds the top. */
  constructor(side, heli, parent) {
    this.side = side; this.heli = heli;
    const N = FR.SEGMENTS;
    this.N = N; this.seg = FR.SEG_LEN; this.len = N * FR.SEG_LEN;
    this.p = Array.from({ length: N + 1 }, () => new THREE.Vector3());
    this.q = Array.from({ length: N + 1 }, () => new THREE.Vector3());      // previous positions (Verlet)
    this.top = new THREE.Vector3();
    this.state = 'stowed';             // stowed | hanging | dropped | settled
    this.riders = [];                  // { id, s, pos (hands, TF), prev, local } sorted by s
    this.still = 0;
    // drawn as a lit tube through the nodes, in a matt, wet black braid
    this.mesh = new RopeMesh(N + 1, FR.THICK / 2, BAG.add(new THREE.MeshStandardMaterial({ color: '#2b2926', roughness: 0.55, metalness: 0.05 })));
    this.mesh.mesh.name = 'fastrope_' + side;
    this.mesh.mesh.castShadow = false;
    parent.add(this.mesh.mesh);
  }
  /** The boom tip in TF. */
  boom(out) { const b = this.heli.m.booms[this.side]; b.updateWorldMatrix(true, false); return out.setFromMatrixPosition(b.matrixWorld); }

  /** Thrown from the bag: every node starts at the boom (bunched) and falls. */
  deploy() {
    this.boom(this.top);
    for (let i = 0; i <= this.N; i++) {
      this.p[i].copy(this.top).add(_v.set(this.side === 'left' ? -0.02 * i : 0.02 * i, -0.04 * i, 0));
      this.q[i].copy(this.p[i]).add(_v.set(0, 0.05, 0));   // already falling a little
    }
    this.state = 'hanging'; this.still = 0; this.riders.length = 0;
    this.mesh.mesh.visible = true;
  }
  /** The crew chief lets go of the top: the whole rope falls and coils where it lands. */
  drop() { if (this.state === 'hanging') { this.state = 'dropped'; this.still = 0; this.riders.length = 0; } }
  stow() { this.state = 'stowed'; this.riders.length = 0; this.mesh.hide(); }

  /** A rider's hands on the rope at s (TF), for the slide state: register, then read back pos each step. */
  addRider(id, s, local = true) {
    let r = this.riders.find((x) => x.id === id);
    if (!r) { r = { id, s, local, pos: new THREE.Vector3(), prev: new THREE.Vector3() }; this.riders.push(r); }
    r.s = s; r.local = local;
    this.pointAt(s, r.pos); r.prev.copy(r.pos);
    this.riders.sort((a, b) => a.s - b.s);
    return r;
  }
  removeRider(id) { const i = this.riders.findIndex((x) => x.id === id); if (i >= 0) this.riders.splice(i, 1); }
  /** The rider nearest below s (another player on the same rope), or null. */
  riderBelow(s, exceptId) { let best = null; for (const r of this.riders) if (r.id !== exceptId && r.s > s && (!best || r.s < best.s)) best = r; return best; }
  /** The rider nearest above s, or null. */
  riderAbove(s, exceptId) { let best = null; for (const r of this.riders) if (r.id !== exceptId && r.s < s && (!best || r.s > best.s)) best = r; return best; }

  /** The point at distance s from the top along the chain (TF). */
  pointAt(s, out) {
    const f = clamp(s / this.seg, 0, this.N - 1e-6), i = Math.floor(f);
    return out.lerpVectors(this.p[i], this.p[Math.min(this.N, i + 1)], f - i);
  }
  /** Unit direction of the rope at s (downwards along it). */
  dirAt(s, out) {
    const i = clamp(Math.floor(s / this.seg), 0, this.N - 1);
    out.subVectors(this.p[i + 1], this.p[i]);
    const L = out.length();
    return L > 1e-5 ? out.multiplyScalar(1 / L) : out.set(0, -1, 0);
  }

  /**
   * One fixed step. env: { storm, wash (RotorWash), floorAt(x, y, z) }.
   * Riders: each is a pendulum hanging (at its s) from the one above it, or from the boom; the rope between is straight.
   */
  step(dt, env) {
    if (this.state === 'stowed' || this.state === 'settled') return;
    const N = this.N, P = this.p, Q = this.q;
    const pinned = this.state === 'hanging';
    if (pinned) this.boom(this.top);
    // riders: Verlet pendulums with the slide's length constraint
    let above = this.top, aboveS = 0;
    for (const r of this.riders) {
      _v.subVectors(r.pos, r.prev).multiplyScalar(1 - FR.DAMPING);
      r.prev.copy(r.pos);
      _a.set(0, -GRAV, 0);
      env.storm.windAt(r.pos, _w);
      _a.addScaledVector(_w.sub(_d.copy(_v).divideScalar(dt)), FR.RIDER_DRAG);
      if (env.wash) { env.wash.at(r.pos, _wash); _a.addScaledVector(_wash.force, 1 / FR.MASS); }
      r.pos.add(_v).addScaledVector(_a, dt * dt);
      const L = Math.max(0.05, r.s - aboveS);
      _d.subVectors(r.pos, above);
      const d = _d.length();
      if (d > 1e-5) r.pos.copy(above).addScaledVector(_d, L / d);
      above = r.pos; aboveS = r.s;
    }
    // the free nodes
    const dt2 = dt * dt;
    for (let i = 0; i <= N; i++) {
      const p = P[i], q = Q[i];
      _v.subVectors(p, q).multiplyScalar(1 - FR.DAMPING);
      q.copy(p);
      _a.set(0, -GRAV, 0);
      env.storm.windAt(p, _w);
      _a.addScaledVector(_w.sub(_d.copy(_v).divideScalar(dt)), FR.WIND_K);
      if (env.wash) {
        env.wash.at(p, _wash);
        if (_wash.k > 0) { _a.y -= FR.WASH_DOWN * _wash.k; _a.addScaledVector(_wash.dir, FR.WASH_OUT * _wash.k); }
      }
      p.add(_v).addScaledVector(_a, dt2);
    }
    // constraints: the pin, the riders' straight runs, segment lengths (never longer, may bunch), the floor
    for (let it = 0; it < FR.ITER; it++) {
      if (pinned) P[0].copy(this.top);
      this.layRiders();
      for (let i = 0; i < N; i++) {
        const a = P[i], b = P[i + 1];
        _d.subVectors(b, a);
        const d = _d.length();
        if (d <= this.seg || d < 1e-6) continue;
        const fixA = this.fixed(i), fixB = this.fixed(i + 1);
        if (fixA && fixB) continue;
        const k = (d - this.seg) / d;
        if (fixA) b.addScaledVector(_d, -k);
        else if (fixB) a.addScaledVector(_d, k);
        else { a.addScaledVector(_d, k * 0.5); b.addScaledVector(_d, -k * 0.5); }
      }
    }
    if (pinned) P[0].copy(this.top);
    this.layRiders();
    let moving = 0;
    for (let i = 0; i <= N; i++) {
      const p = P[i];
      const fy = env.floorAt(p.x, p.y + 0.3, p.z) + FR.THICK / 2;
      if (p.y < fy) {
        p.y = fy;
        // friction on the deck: the coil stays where it lands
        const q = Q[i];
        q.x += (p.x - q.x) * FR.FLOOR_FRICTION; q.z += (p.z - q.z) * FR.FLOOR_FRICTION; q.y = Math.max(q.y, p.y - 0.001);
      }
      moving = Math.max(moving, p.distanceToSquared(Q[i]));
    }
    // a dropped rope that has stopped moving is left lying: no more stepping
    if (this.state === 'dropped') {
      this.still = moving < 1e-6 ? this.still + dt : 0;
      if (this.still > FR.SETTLE_T) this.state = 'settled';
    }
  }
  /** Is node i held by a rider's straight run (between the top and the lowest rider)? */
  fixed(i) {
    if (!this.riders.length) return i === 0 && this.state === 'hanging';
    return i * this.seg <= this.riders[this.riders.length - 1].s;
  }
  /** Lay the nodes above each rider on the straight line from the rider above (or the boom) to them. */
  layRiders() {
    if (!this.riders.length) return;
    let a = this.top, aS = 0;
    for (const r of this.riders) {
      const L = r.s - aS;
      for (let i = Math.ceil(aS / this.seg); i * this.seg <= r.s && i <= this.N; i++) {
        const k = L > 1e-4 ? (i * this.seg - aS) / L : 0;
        this.p[i].lerpVectors(a, r.pos, k);
      }
      a = r.pos; aS = r.s;
    }
  }
  /** Copy the chain into the tube and redraw it. */
  draw() {
    if (this.state === 'stowed') return;
    const pts = this.mesh.points;
    for (let i = 0; i <= this.N; i++) pts[i].copy(this.p[i]);
    this.mesh.write();
    this.mesh.mesh.visible = true;
  }
  dispose() { this.mesh.mesh.removeFromParent(); this.mesh.mesh.geometry.dispose(); }
}

/**
 * One step of a rider's slide (Fast-rope): a = 9.81 - brake. in: { slide (W), brake (Left Shift), recruit,
 * toDeck (metres from the feet to the deck), gap (metres to the rider below, or Infinity) }. s: { s, v, brake, heat }.
 * Returns { a, brakeForce, smoking }.
 */
export function slideStep(s, input, dt) {
  // the grip: Shift clamps down to the full 14 m/s^2, W eases right off, otherwise a working grip
  const want = input.brake ? 1 : input.slide ? 0 : FR.GRIP;
  s.brake += clamp(want - s.brake, -FR.BRAKE_RAMP * dt, FR.BRAKE_RAMP * dt);
  const hot = s.heat > FR.HEAT_LIMIT;
  let brake = s.brake * FR.BRAKE_MAX * (hot ? 0.5 : 1);
  // Recruit: the assist brings you down to 3 m/s over the last 3 m, however fast you come in (it is not held to the
  // gloves' 14 m/s^2, or it could not stop a free fall in 3 m)
  if (input.recruit && input.toDeck < FR.RECRUIT_BRAKE_LAST && s.v > FR.RECRUIT_BRAKE_TO) {
    const h = Math.max(0.05, input.toDeck);
    const need = GRAV + (s.v * s.v - FR.RECRUIT_BRAKE_TO * FR.RECRUIT_BRAKE_TO) / (2 * h);
    brake = Math.max(brake, need);
  }
  const a = GRAV - brake;
  s.v = Math.max(0, s.v + a * dt);
  // 3 m from the rider below: you cannot close on them
  if (input.gap < FR.SPACING + 0.5) s.v = Math.min(s.v, Math.max(0, input.gapV ?? 0) + Math.max(0, input.gap - FR.SPACING) * 2);
  s.s += s.v * dt;
  // glove heat: brake force x speed x 0.004 per step, cooling 15 per second
  s.heat = Math.max(0, s.heat + brake * s.v * FR.HEAT_K - FR.HEAT_COOL * dt);
  return { a, brakeForce: brake, smoking: s.heat > FR.HEAT_LIMIT };
}

/** The touchdown grade for a landing speed (m/s): clean | hard | heavy | downed. */
export function landingGrade(v) {
  const G = FR.GRADE;
  return v <= G.clean ? 'clean' : v <= G.hard ? 'hard' : v <= G.heavy ? 'heavy' : 'downed';
}
