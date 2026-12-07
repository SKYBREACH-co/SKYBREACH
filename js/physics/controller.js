// Character controllers: walking in the transport's cargo bay (lobby and ramp), crawling prone on the airliner's roof,
// and (from the cabin milestone) the first-person capsule on the cabin grid.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { G } from '../state.js';
import { clamp, damp, dampAngle, angleDiff, lerp } from '../utils.js';
import { fuselage, fuselageSurface } from '../models/airliner.js';
import { CELL } from './collision.js';

const PL = CONFIG.player, RF = CONFIG.roof, T = CONFIG.transport, AL = CONFIG.airliner;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

// ---------------------------------------------------------------- Cargo bay (transport-local, floor at y = 0)
const BAY_OBSTACLES = [
  { min: [-0.85, -2.55], max: [0.85, -1.45] },   // holo briefing table
  { min: [-2.7, -9.1], max: [-1.95, -8.1] },     // gear lockers
  { min: [1.95, -9.1], max: [2.7, -8.1] }
];
export class BayWalker {
  constructor() {
    this.pos = new THREE.Vector3(0, 0, 2);
    this.vel = new THREE.Vector3();
    this.yaw = 0;          // body facing (0 = -Z)
    this.speed = 0;
    this.rampOpen = false;
  }
  /** move: {x, y} stick (y forward), relative to camYaw. Returns 'exit' when the body runs off the open ramp. */
  step(move, run, camYaw, dt) {
    const mag = Math.min(1, Math.hypot(move.x, move.y));
    const target = mag > 0.05 ? (run ? PL.RUN : PL.WALK) * mag : 0;
    let dx = 0, dz = 0;
    if (mag > 0.05) {
      const s = Math.sin(camYaw), c = Math.cos(camYaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      dx = (-s * move.y + c * move.x) / mag; dz = (-c * move.y - s * move.x) / mag;
      this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 10, dt);
    }
    this.vel.x = damp(this.vel.x, dx * target, PL.ACCEL, dt);
    this.vel.z = damp(this.vel.z, dz * target, PL.ACCEL, dt);
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // walls, front bulkhead and the ramp (closed: the hinge; open: run off the end)
    const r = PL.RADIUS;
    const halfW = this.pos.z > 10 ? 2.2 - r : T.BAY.x - 0.45 - r;
    this.pos.x = clamp(this.pos.x, -halfW, halfW);
    if (this.pos.z < -8.0 + r) this.pos.z = -8.0 + r;
    const zMax = this.rampOpen ? 99 : 9.75 - r;
    if (this.pos.z > zMax) this.pos.z = zMax;
    for (const o of BAY_OBSTACLES) pushOutBox(this.pos, o, r);
    if (this.rampOpen && this.pos.z > 16.0) return 'exit';
    return null;
  }
}
function pushOutBox(p, o, r) {
  const cx = clamp(p.x, o.min[0], o.max[0]), cz = clamp(p.z, o.min[1], o.max[1]);
  const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; }
  else {
    // inside: push out through the nearest face
    const l = p.x - o.min[0], rr = o.max[0] - p.x, b = p.z - o.min[1], f = o.max[1] - p.z, m = Math.min(l, rr, b, f);
    if (m === l) p.x = o.min[0] - r; else if (m === rr) p.x = o.max[0] + r; else if (m === b) p.z = o.min[1] - r; else p.z = o.max[1] + r;
  }
}

// ---------------------------------------------------------------- Roof (airliner-local surface coordinates)
/**
 * Prone on the crown. State is (theta, z): theta is the angle from the top towards -X (left), z along the fuselage.
 * heading: yaw on the surface (0 faces the nose, -Z). The body's centre sits 0.2 m off the skin.
 */
export class RoofController {
  constructor() {
    this.theta = 0; this.z = 15; this.heading = 0;
    this.moving = 0; this.slideV = 0; this.sideV = 0;
    this.gripping = false; this.lastHand = null; this.pullT = 0; this.pullDist = 0;
    this.grabbed = null; this.grabT = 0;
    this.clipped = false; this.clipZ = [-20, 22];
    this.fumble = 0;
    this.local = new THREE.Vector3(); this.normal = new THREE.Vector3(); this.quat = new THREE.Quaternion();
  }
  placeAt(localPoint) {
    this.z = clamp(localPoint.z, -22, 22.5);
    const f = fuselage(this.z);
    this.theta = clamp(Math.atan2(-localPoint.x, localPoint.y - f.cy), -0.9, 0.9);
    this.slideV = 0; this.sideV = 0; this.grabbed = null;
    this.update();
  }
  /** Arc length per radian here. */
  radius() { return fuselage(this.z).r; }

  /**
   * input: { move: {x, y}, grip: bool, leftHand: pressed, rightHand: pressed, camYaw }
   * opts: { wind: m/s, gust: { active 0..1, slide: metres, dur }, crawlAssist: bool }
   * Returns 'fall' (slid off the side or the tail), 'grab' (caught an emergency handhold) or null.
   */
  step(input, opts, dt) {
    let event = null;
    const r = this.radius();
    // heading follows the camera while crawling
    const mv = input.move;
    const want = Math.hypot(mv.x, mv.y) > 0.1;
    if (want && Math.abs(mv.y) > 0.1) this.heading = dampAngle(this.heading, input.camYaw, 3, dt);
    // crawling: automatic hand-over-hand with assist; alternate Q/E on Tier One
    let fwd = 0;
    if (opts.crawlAssist) fwd = mv.y > 0.1 ? RF.CRAWL : mv.y < -0.1 ? -RF.CRAWL * 0.7 : 0;
    else {
      const hand = input.leftHand ? 'L' : input.rightHand ? 'R' : null;
      if (hand && Math.abs(mv.y) > 0.1) {
        if (hand !== this.lastHand) { this.pullT = 0.5; this.pullDist = 0.42 * Math.sign(mv.y); this.lastHand = hand; this.fumble = 0; }
        else { this.fumble = 0.4; this.pullT = 0; }
      }
      if (this.pullT > 0) { fwd = this.pullDist / 0.5 * 1.45 * (this.pullT / 0.5); this.pullT -= dt; }
      if (this.fumble > 0) this.fumble -= dt;
    }
    if (this.grabbed) { this.grabT -= dt; fwd = 0; if (this.grabT <= 0 && !(opts.gust && opts.gust.active > 0.05)) this.grabbed = null; }
    if (opts.blocked) fwd = 0;
    this.moving = Math.abs(fwd) > 0.01 || Math.abs(mv.x) > 0.1 ? 1 : 0;
    const side = mv.x * RF.SHIFT_SPEED;
    // displacement along the surface: forward = (-sin h, -cos h) in (x, z); right = (cos h, -sin h)
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    let dxs = (-sh * fwd + ch * side) * dt, dz = (-ch * fwd - sh * side) * dt;

    // wind: the gust slides you aft unless you GRIP (the vacuum pads hold the steady 85 m/s)
    this.gripping = !!input.grip;
    const g = opts.gust;
    if (g && g.active > 0 && !this.grabbed && !this.gripping) {
      const v = g.slide / g.dur * g.active;
      this.slideV = damp(this.slideV, v, 10, dt);
      this.sideV = damp(this.sideV, g.side * 0.35 * g.active, 6, dt);
    } else { this.slideV = damp(this.slideV, 0, 8, dt); this.sideV = damp(this.sideV, 0, 8, dt); }
    dz += this.slideV * dt;
    dxs += this.sideV * dt;

    // apply on the surface: x tangent displacement becomes an angle change (theta grows towards -X)
    let theta = this.theta - dxs / r;
    let z = this.z + dz;
    // clipped to the anchor line: can't fall off, swing back
    if (this.clipped) {
      const lim = (RF.MAX_ANGLE_DEG - 8) * Math.PI / 180;
      if (Math.abs(theta) > lim) { theta = Math.sign(theta) * lim; this.sideV = -this.sideV * 0.5; }
      z = clamp(z, this.clipZ[0], this.clipZ[1]);
    }
    // emergency handholds while sliding: blade antennas and the fin root
    if (this.slideV > 0.3 && !this.grabbed) {
      for (const hz of [-10, 2, 18, 22.5]) {
        if (this.z < hz - 0.6 && z >= hz - 0.6 && Math.abs(theta) < 0.22) { this.grabbed = hz; this.grabT = 1.0; z = hz - 0.6; this.slideV = 0; event = 'grab'; break; }
      }
    }
    // the nose slopes away: stop there
    z = Math.max(z, -23.5);
    this.theta = theta; this.z = z;
    if (Math.abs(theta) > RF.MAX_ANGLE_DEG * Math.PI / 180) event = 'fall';
    if (z > 24.2) event = 'fall';
    this.update();
    return event;
  }
  /** Recompute the local position, normal and prone orientation (head along heading, back up). */
  update() {
    fuselageSurface(this.theta, this.z, _p, _n);
    this.normal.copy(_n);
    this.local.copy(_p).addScaledVector(_n, 0.2);
    // forward on the surface from the heading
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const c = Math.cos(this.theta), s = Math.sin(this.theta);
    // tangent towards +X at this theta is (c, s, 0) (theta grows towards -X); along the body: (0, 0, 1)
    _y.set(-sh * c, -sh * s, -ch);         // head direction
    _y.addScaledVector(_n, -_y.dot(_n)).normalize();
    _z.copy(_n);                            // back faces out
    _x.crossVectors(_y, _z).normalize();
    _m.makeBasis(_x, _y, _z);
    this.quat.setFromRotationMatrix(_m);
  }
  /** Surface distance to a point on the roof (theta, z). */
  distTo(theta, z) { return Math.hypot((theta - this.theta) * this.radius(), z - this.z); }
}

// ---------------------------------------------------------------- Cabin capsule on the grid (first person)
/**
 * Capsule radius 0.3 m on the cabin's 0.25 m grid. Walk 1.4, run 3.5, crouch-walk 0.9 m/s. Seats, monuments and
 * walls block; curtains and open doors don't. Lean offsets the eye without moving the capsule.
 */
export class CharacterController {
  constructor() {
    this.pos = new THREE.Vector3();     // feet, airliner-local
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.crouch = false; this.crouchK = 0; this.lean = 0; this.speed = 0; this.running = false;
    this.grid = null; this.crewRest = false; this.bounds = null;
    this.stepPhase = 0; this.onStep = null;
    this.runBlock = 0;                 // seconds before running is allowed again (firing stops a sprint)
  }
  setGrid(grid, opts = {}) { this.grid = grid; this.crewRest = !!opts.crewRest; this.bounds = opts.bounds || null; this.floorY = opts.floorY ?? CONFIG.cabin.FLOOR_Y; }
  /** input: { move: {x, y}, run, crouchToggle, leanL, leanR }, yaw: camera yaw. speedMult scales (stagger, carry). */
  move(input, yaw, dt, speedMult = 1) {
    this.yaw = yaw;
    if (input.crouchToggle) this.crouch = !this.crouch;
    const forcedCrouch = this.crewRest;
    const crouched = this.crouch || forcedCrouch;
    this.crouchK = damp(this.crouchK, crouched ? 1 : 0, 10, dt);
    const mv = input.move, mag = Math.min(1, Math.hypot(mv.x, mv.y));
    if (this.runBlock > 0) this.runBlock -= dt;
    this.running = !!input.run && !crouched && mv.y > 0.3 && this.runBlock <= 0;
    const speed = (crouched ? PL.CROUCH_WALK : this.running ? PL.RUN : PL.WALK) * mag * speedMult;
    let dx = 0, dz = 0;
    if (mag > 0.05) {
      const s = Math.sin(yaw), c = Math.cos(yaw);
      dx = (-s * mv.y + c * mv.x) / mag; dz = (-c * mv.y - s * mv.x) / mag;
    }
    this.vel.x = damp(this.vel.x, dx * speed, PL.ACCEL, dt);
    this.vel.z = damp(this.vel.z, dz * speed, PL.ACCEL, dt);
    this.slide(this.vel.x * dt, this.vel.z * dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    const leanT = (input.leanL ? 1 : 0) - (input.leanR ? 1 : 0);
    this.lean = damp(this.lean, leanT, 10, dt);
    // footsteps
    if (this.speed > 0.2) {
      const prev = this.stepPhase;
      this.stepPhase += this.speed * dt / (this.running ? 1.2 : 0.75);
      if (Math.floor(prev) !== Math.floor(this.stepPhase) && this.onStep) this.onStep(this.running, crouched);
    }
  }
  /** Move by (dx, dz) in small sub-steps, pushing the body out of blocked cells after each (slides along walls). */
  slide(dx, dz) {
    const sub = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.06));
    for (let i = 0; i < sub; i++) {
      this.pos.x += dx / sub; this.pos.z += dz / sub;
      this.resolve();
    }
    if (this.bounds) { this.pos.x = clamp(this.pos.x, this.bounds.min.x, this.bounds.max.x); this.pos.z = clamp(this.pos.z, this.bounds.min.z, this.bounds.max.z); }
  }
  /**
   * Circle (CONFIG.cabin.COLLIDE_RADIUS) against every blocked cell nearby: push out along the separation from the
   * cell's nearest point. Neighbouring cells of one wall give the same face normal, so there are no snags on seams.
   */
  resolve() {
    const g = this.grid;
    if (!g) return;
    const rad = CONFIG.cabin.COLLIDE_RADIUS, cell = g.cell;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      const c0 = g.col(this.pos.x - rad - 0.01), c1 = g.col(this.pos.x + rad + 0.01), r0 = g.row(this.pos.z - rad - 0.01), r1 = g.row(this.pos.z + rad + 0.01);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        if (g.walkable(c, r)) continue;
        const bx0 = g.x0 + c * cell, bz0 = g.z0 + r * cell;
        const nx = clamp(this.pos.x, bx0, bx0 + cell), nz = clamp(this.pos.z, bz0, bz0 + cell);
        let ox = this.pos.x - nx, oz = this.pos.z - nz;
        const d2 = ox * ox + oz * oz;
        if (d2 >= rad * rad) continue;
        if (d2 < 1e-10) {
          // centre inside the cell: leave by the nearest face
          const l = this.pos.x - bx0, rr = bx0 + cell - this.pos.x, b = this.pos.z - bz0, f = bz0 + cell - this.pos.z;
          const m = Math.min(l, rr, b, f);
          if (m === l) this.pos.x = bx0 - rad; else if (m === rr) this.pos.x = bx0 + cell + rad; else if (m === b) this.pos.z = bz0 - rad; else this.pos.z = bz0 + cell + rad;
        } else {
          const d = Math.sqrt(d2), push = rad - d + 1e-4;
          this.pos.x += (ox / d) * push; this.pos.z += (oz / d) * push;
        }
        moved = true;
      }
      if (!moved) break;
    }
  }
  /** Would a body centred at (x, z) overlap a blocked cell? (AI and spawn checks.) */
  blocked(x, z) {
    if (!this.grid) return false;
    const r = CONFIG.cabin.COLLIDE_RADIUS, g = this.grid;
    for (const ox of [-r, 0, r]) for (const oz of [-r, 0, r]) {
      if (ox !== 0 && oz !== 0 && Math.hypot(ox, oz) > r) {
        const k = r / Math.hypot(ox, oz);
        if (!g.walkable(g.col(x + ox * k), g.row(z + oz * k))) return true;
        continue;
      }
      if (!g.walkable(g.col(x + ox), g.row(z + oz))) return true;
    }
    return false;
  }
  height() { return lerp(PL.HEIGHT, PL.CROUCH_HEIGHT, this.crouchK); }
  eye() { return lerp(PL.EYE, PL.CROUCH_EYE, this.crouchK); }
  isLowCover() { if (!this.grid) return false; const g = this.grid; for (const [ox, oz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { const v = g.at(this.pos.x + ox, this.pos.z + oz); if (v === CELL.SEAT || v === CELL.LOW) return true; } return false; }
}
