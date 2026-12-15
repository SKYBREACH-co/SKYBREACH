// Freefall in the Airliner Frame: the airliner sits at the origin and the air streams past at +85 m/s along Z.
// F = m g - 0.5 rho CdA |vAir| vAir, semi-implicit Euler at 60 Hz. Body pose (arch, head-down, track, tuck) sets CdA.
// Also: the grapple aim preview, the Recruit aim assist, and the hazards around the airliner (shared with the tow).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { G } from '../state.js';
import { clamp, damp, lerp, nanGuard } from '../utils.js';
import { sweepVsAirliner, snapGrip, nearGrip, inIntake, inBlast, inVortex, roofY } from './collision.js';

const P = CONFIG.physics, GR = CONFIG.grapple, FF = CONFIG.freefall, HZ = CONFIG.hazards, AL = CONFIG.airliner;
const _vAir = new THREE.Vector3(), _f = new THREE.Vector3(), _right = new THREE.Vector3(), _l = new THREE.Vector3(), _t = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();

/** The current airspeed of the air stream (85 m/s, more in a gust). */
export function airSpeed() { return G.mission && G.mission.wind ? G.mission.wind.speed : P.AIR_SPEED; }

export function createBody() {
  return {
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), prevPos: new THREE.Vector3(),
    heading: Math.PI,                // yaw of the body's forward (0 looks along -Z)
    dive: 0, track: 0, tuck: 0, stream: 0, steerX: 0, steerY: 0,
    cda: P.CDA_ARCH, airspeed: 0, drag: 0,
    roll: 0, rollRate: 0, tumble: 0,
    ext: new THREE.Vector3(),        // external forces this step (hazards)
    hazard: { intake: null, blast: null, vortex: null, fatal: false },
    quat: new THREE.Quaternion()
  };
}

/** Body drag area from the blended pose. */
function poseCdA(b) {
  let cda = P.CDA_ARCH + (P.CDA_HEADDOWN - P.CDA_ARCH) * b.dive + (P.CDA_TRACK - P.CDA_ARCH) * Math.abs(b.track) * (1 - b.dive);
  cda = lerp(cda, P.CDA_TUCK, b.tuck);
  return cda;
}

/**
 * One fixed step of freefall. input: { x: -1..1 track left/right, y: -1..1 (+1 head-down dive, -1 belly arch), tuck: bool }.
 * body.heading must already follow the camera. External hazard forces are added from body.ext.
 */
export function stepFreefall(body, input, dt) {
  const k = 1 - Math.exp(-P.BODY_RATE * dt);
  const tumbling = body.tumble > 0;
  const ix = tumbling ? 0 : input.x, iy = tumbling ? 0 : input.y;
  body.dive += (Math.max(0, iy) - body.dive) * k;
  body.track += (ix - body.track) * k;
  body.tuck += ((input.tuck && !tumbling ? 1 : 0) - body.tuck) * k;
  body.cda = tumbling ? 0.45 + 0.25 * Math.sin(body.tumble * 9) : poseCdA(body);
  const air = airSpeed();
  _vAir.copy(body.vel); _vAir.z -= air;
  const speed = _vAir.length();
  body.airspeed = speed;
  const dragK = 0.5 * P.RHO * body.cda * speed;
  body.drag = dragK * speed;
  _f.copy(_vAir).multiplyScalar(-dragK);
  _f.y -= P.MASS * P.GRAVITY;
  // tracking: a sideways force along the body's right, fading as the sideways air speed reaches the cap
  if (Math.abs(body.track) > 0.01) {
    _right.set(Math.cos(body.heading), 0, -Math.sin(body.heading));
    const vLat = _vAir.dot(_right);
    let mag = P.TRACK_LIFT * body.drag * body.track;
    if (Math.sign(vLat) === Math.sign(body.track)) mag *= clamp(1 - Math.abs(vLat) / P.TRACK_MAX, 0, 1);
    _f.addScaledVector(_right, mag);
  }
  _f.add(body.ext);
  body.prevPos.copy(body.pos);
  body.vel.addScaledVector(_f, dt / P.MASS);
  body.pos.addScaledVector(body.vel, dt);
  // roll (vortex) and tumble
  body.roll += body.rollRate * dt;
  body.rollRate *= Math.exp(-3 * dt);
  if (!tumbling) body.roll = damp(body.roll, 0, 2.5, dt);
  if (body.tumble > 0) body.tumble = Math.max(0, body.tumble - dt);
  if (P.NAN_GUARD) { nanGuard('freefall.pos', body.pos, body.prevPos); nanGuard('freefall.vel', body.vel, null); }
}

/**
 * Hazards around the airliner, in the airliner's local frame: intake suction, jet blast, wingtip vortices.
 * Writes body.ext (world force) and body.hazard flags. Returns 'fatal' if the body is inside an intake's inner 2 m.
 */
const _pl = new THREE.Vector3(), _dir = new THREE.Vector3();
export function applyHazards(body, airliner, dt) {
  body.ext.set(0, 0, 0);
  const H = body.hazard;
  H.intake = null; H.blast = null; H.vortex = null; H.fatal = false;
  airliner.toLocal(body.pos, _pl);
  const ia = inIntake(airliner, _pl);
  if (ia) {
    H.intake = ia;
    const e = airliner.engines[ia.engine];
    _dir.subVectors(e.intake, _pl).normalize();
    airliner.dirToWorld(_dir, _dir);
    const pull = HZ.INTAKE_PULL * (1 - clamp(ia.dist / (HZ.INTAKE_LEN + HZ.INTAKE_R), 0, 1) * 0.7);
    body.ext.addScaledVector(_dir, pull);
    if (ia.dist < HZ.INTAKE_FATAL_R) H.fatal = true;
  }
  const bl = inBlast(airliner, _pl);
  if (bl) {
    H.blast = bl;
    airliner.dirToWorld(_dir.set(0, -0.45, 1).normalize(), _dir);
    body.ext.addScaledVector(_dir, HZ.BLAST_PUSH * (0.4 + 0.6 * bl.k));
    if (body.tumble <= 0) body.tumble = HZ.BLAST_TUMBLE;
    body.rollRate += (Math.random() - 0.5) * 30 * dt;
  }
  const vx = inVortex(_pl);
  if (vx) {
    H.vortex = vx;
    // left tip spins clockwise seen from behind, right tip anticlockwise
    body.rollRate = lerp(body.rollRate, -vx.side * HZ.VORTEX_ROLL_DEG * Math.PI / 180, 1 - Math.exp(-6 * dt));
    // swirl: a tangential push around the core
    _dir.set(-(_pl.y - vx.cy), _pl.x - vx.cx, 0).normalize().multiplyScalar(vx.side);
    airliner.dirToWorld(_dir, _dir);
    body.ext.addScaledVector(_dir, 500 * vx.k);
  }
  return H.fatal ? 'fatal' : null;
}

/**
 * Aim preview: the hook's path for AIM_PREVIEW_T seconds (start velocity = body velocity + 120 m/s along aim, gravity,
 * light drag). Fills points (array of Vector3, reused) and returns { count, hit (sweep result copy or null), outOfRange index }.
 */
const _hit = { part: '', grip: null, local: new THREE.Vector3(), normal: new THREE.Vector3(), world: new THREE.Vector3(), dist: 0 };
export function predictHookArc(start, bodyVel, aimDir, airliner, points, maxPoints = 40) {
  const steps = maxPoints - 1;
  const dt = FF.AIM_PREVIEW_T / steps;
  const air = airSpeed();
  _a.copy(start);
  _v.copy(bodyVel).addScaledVector(aimDir, GR.LAUNCH);
  points[0].copy(_a);
  let count = 1, hit = null, rangeIdx = -1;
  for (let i = 1; i <= steps; i++) {
    _vAir.copy(_v); _vAir.z -= air;
    const s = _vAir.length();
    _v.addScaledVector(_vAir, -GR.HOOK_DRAG * s * dt);
    _v.y -= P.GRAVITY * dt;
    _b.copy(_a).addScaledVector(_v, dt);
    const sw = sweepVsAirliner(airliner, _a, _b, GR.CLAW_R) || nearGrip(airliner, _b);
    if (sw) {
      snapGrip(airliner, sw);
      points[count++].copy(sw.world);
      _hit.part = sw.part; _hit.grip = sw.grip; _hit.local.copy(sw.local); _hit.normal.copy(sw.normal); _hit.world.copy(sw.world);
      _hit.dist = sw.world.distanceTo(start);
      hit = _hit;
      if (rangeIdx < 0 && _hit.dist > GR.RANGE) rangeIdx = count - 1;
      break;
    }
    points[count++].copy(_b);
    if (rangeIdx < 0 && _b.distanceTo(start) > GR.RANGE) rangeIdx = count - 1;
    _a.copy(_b);
  }
  return { count, hit, rangeIdx };
}

/**
 * Valid anchor candidates (world): claw points, the radome and the roof crown point nearest the aim ray.
 * Returns the one closest in angle to aimDir within maxDeg and GRAPPLE.RANGE, or null. out receives the world point.
 */
const _cand = new THREE.Vector3(), _ro = new THREE.Vector3(), _rd = new THREE.Vector3();
export function bestAnchorTarget(start, aimDir, airliner, maxDeg, out) {
  let best = -1, bestCos = Math.cos(maxDeg * Math.PI / 180);
  const test = (pLocal) => {
    airliner.toWorld(pLocal, _cand);
    _d.subVectors(_cand, start);
    const dist = _d.length();
    if (dist > GR.RANGE || dist < 2) return;
    const c = _d.dot(aimDir) / dist;
    if (c > bestCos) { bestCos = c; best = 1; out.copy(_cand); }
  };
  for (const cl of airliner.claws) test(cl.pos);
  test(_c.set(AL.RADOME[0], AL.RADOME[1] + 0.2, AL.RADOME[2]));
  // crown point nearest the aim ray
  airliner.toLocal(start, _ro);
  airliner.dirToLocal(aimDir, _rd);
  let bz = 0, bc = -2;
  for (let z = AL.ROOF_ANCHOR_Z[0]; z <= AL.ROOF_ANCHOR_Z[1]; z += 1) {
    _c.set(0, roofY(airliner, z), z).sub(_ro);
    const c = _c.dot(_rd) / _c.length();
    if (c > bc) { bc = c; bz = z; }
  }
  test(_c.set(0, roofY(airliner, bz), bz));
  return best > 0;
}

/**
 * Launch direction that makes the hook pass through target, accounting for the body's velocity, gravity and drag
 * (a few iterations of simulate-and-correct). Writes outDir.
 */
const _aimPt = new THREE.Vector3(), _cl = new THREE.Vector3(), _pts = Array.from({ length: 41 }, () => new THREE.Vector3());
export function solveLaunch(start, bodyVel, target, airliner, outDir) {
  _aimPt.copy(target);
  for (let it = 0; it < 4; it++) {
    // no-drag closed form towards the virtual aim point
    let t = _aimPt.distanceTo(start) / GR.LAUNCH;
    for (let k = 0; k < 3; k++) {
      _d.subVectors(_aimPt, start).addScaledVector(bodyVel, -t);
      _d.y += 0.5 * P.GRAVITY * t * t;
      t = _d.length() / GR.LAUNCH;
    }
    outDir.copy(_d).normalize();
    // simulate with drag and correct by the miss
    const r = simulateClosest(start, bodyVel, outDir, target, _cl);
    if (r < 0.15) break;
    _aimPt.add(_d.subVectors(target, _cl));
  }
  return outDir;
}
function simulateClosest(start, bodyVel, dir, target, outClosest) {
  const air = airSpeed();
  const dt = 1 / 120;
  _a.copy(start);
  _v.copy(bodyVel).addScaledVector(dir, GR.LAUNCH);
  let best = Infinity;
  for (let i = 0; i < 120; i++) {
    _vAir.copy(_v); _vAir.z -= air;
    _v.addScaledVector(_vAir, -GR.HOOK_DRAG * _vAir.length() * dt);
    _v.y -= P.GRAVITY * dt;
    _a.addScaledVector(_v, dt);
    const d = _a.distanceTo(target);
    if (d < best) { best = d; outClosest.copy(_a); } else if (d > best + 2) break;
  }
  return best;
}

/** Height above the roof crown under the body (airliner-local), distance to the airliner centre, closure speed. */
export function interceptInfo(body, airliner, out) {
  airliner.toLocal(body.pos, _pl);
  const z = clamp(_pl.z, -25, 22);
  out.aboveRoof = _pl.y - roofY(airliner, z);
  out.dist = body.pos.length();
  out.closure = -body.vel.dot(_t.copy(body.pos).normalize());
  out.localZ = _pl.z; out.localX = _pl.x; out.localY = _pl.y;
  return out;
}

/** Orientation for a flying body: head along the heading, belly down; dive pitches the head down; roll about the long axis. */
const _fwd = new THREE.Vector3(), _up = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _rq = new THREE.Quaternion();
export function flyingQuat(heading, dive, roll, out) {
  _fwd.set(-Math.sin(heading), 0, -Math.cos(heading));
  const a = dive * 70 * Math.PI / 180;
  _up.set(0, 1, 0);
  const yAxis = _l.copy(_fwd).multiplyScalar(Math.cos(a)).addScaledVector(_up, -Math.sin(a));
  const zAxis = _t.copy(_up).multiplyScalar(Math.cos(a)).addScaledVector(_fwd, Math.sin(a));
  _x.crossVectors(yAxis, zAxis).normalize();
  _m.makeBasis(_x, yAxis, zAxis);
  out.setFromRotationMatrix(_m);
  if (roll) { _rq.setFromAxisAngle(_d.set(0, 1, 0), roll); out.multiply(_rq); }
  return out;
}
/** Orientation with the head pointing along dir and the back facing up (towed or prone). */
export function alongQuat(dir, upHint, roll, out) {
  _fwd.copy(dir).normalize();
  _up.copy(upHint).addScaledVector(_fwd, -upHint.dot(_fwd));
  if (_up.lengthSq() < 1e-6) _up.set(0, 0, 1);
  _up.normalize();
  _x.crossVectors(_fwd, _up).normalize();
  _m.makeBasis(_x, _fwd, _up);
  out.setFromRotationMatrix(_m);
  if (roll) { _rq.setFromAxisAngle(_d.set(0, 1, 0), roll); out.multiply(_rq); }
  return out;
}
