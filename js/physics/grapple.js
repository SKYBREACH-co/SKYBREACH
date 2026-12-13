// Grapple: the hook projectile, the tension-only line with its braking reel and winch, the towed flight,
// and the glowing line and hook meshes.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, damp, lerp, smoothstep, nanGuard } from '../utils.js';
import { sweepVsAirliner, snapGrip, nearGrip, lineHazards, contactAirliner, roofY } from './collision.js';
import { airSpeed, bestAnchorTarget } from './freefall.js';
import { buildHook } from '../models/weapons.js';

const P = CONFIG.physics, GR = CONFIG.grapple;
const _v = new THREE.Vector3(), _vAir = new THREE.Vector3(), _n = new THREE.Vector3(), _f = new THREE.Vector3(), _up = new THREE.Vector3();
const _right = new THREE.Vector3(), _lift = new THREE.Vector3(), _a = new THREE.Vector3(), _pl = new THREE.Vector3(), _t = new THREE.Vector3();
const _hd = new THREE.Vector3(), _sk = new THREE.Vector3();

// ---------------------------------------------------------------- Hook
export class Hook {
  constructor() {
    this.state = 'stowed';          // stowed | flying | locked | returning
    this.pos = new THREE.Vector3(); this.prev = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.local = new THREE.Vector3(); this.normal = new THREE.Vector3();
    this.part = ''; this.grip = null; this.t = 0; this.returnT = 0; this.missPos = new THREE.Vector3();
    this.firedFrom = 0;
  }
  launch(from, vel) {
    this.state = 'flying';
    this.pos.copy(from); this.prev.copy(from); this.origin.copy(from); this.vel.copy(vel);
    this.t = 0;
  }
  /**
   * Returns 'lock' | 'bounce' | 'miss' | 'reeled' | null. ownerPos: where the line comes from (to measure range and reel
   * back). seek: how hard the head steers itself onto an anchor ahead of it (radians a second; 0 = a plain projectile).
   */
  step(dt, airliner, ownerPos, seek = 0) {
    if (this.state === 'flying') {
      this.t += dt;
      const air = airSpeed();
      _vAir.copy(this.vel); _vAir.z -= air;
      this.vel.addScaledVector(_vAir, -GR.HOOK_DRAG * _vAir.length() * dt);
      this.vel.y -= P.GRAVITY * dt;
      // the seeker: turn the flight towards the best anchor in a cone ahead, speed kept
      if (seek > 0) {
        const sp = this.vel.length();
        _hd.copy(this.vel).multiplyScalar(1 / sp);
        if (bestAnchorTarget(this.pos, _hd, airliner, GR.SEEK_CONE_DEG, _sk)) {
          _sk.sub(this.pos).normalize();
          const ang = Math.acos(clamp(_hd.dot(_sk), -1, 1));
          if (ang > 1e-4) { _hd.lerp(_sk, Math.min(1, seek * dt / ang)).normalize(); this.vel.copy(_hd).multiplyScalar(sp); }
        }
      }
      this.prev.copy(this.pos);
      this.pos.addScaledVector(this.vel, dt);
      const sw = sweepVsAirliner(airliner, this.prev, this.pos, GR.CLAW_R);
      if (sw) {
        snapGrip(airliner, sw);
        this.pos.copy(sw.world);
        this.part = sw.part;
        if (sw.grip && this.vel.length() < GR.LOCK_SPEED_MAX) return this.lockOn(sw, airliner, ownerPos);
        this.startReturn();
        return 'bounce';
      }
      const near = nearGrip(airliner, this.pos);
      if (near) { this.pos.copy(near.world); this.part = near.part; return this.lockOn(near, airliner, ownerPos); }
      if (this.pos.distanceTo(ownerPos) > GR.RANGE || this.t > GR.HOOK_LIFE) { this.startReturn(); return 'miss'; }
      return null;
    }
    if (this.state === 'locked') { airliner.toWorld(this.local, this.pos); return null; }
    if (this.state === 'returning') {
      this.returnT += dt;
      const k = clamp(this.returnT / GR.MISS_REEL, 0, 1);
      const e = k * k;
      this.pos.lerpVectors(this.missPos, ownerPos, e);
      if (k >= 1) { this.state = 'stowed'; return 'reeled'; }
    }
    return null;
  }
  /** Grip at hit, unless the line back to ownerPos would run through an engine intake (it would be cut at once). */
  lockOn(hit, airliner, ownerPos) {
    if (lineHazards(airliner, ownerPos, hit.world, 1.5).intake) { this.startReturn(); return 'bounce'; }
    this.state = 'locked'; this.grip = hit.grip;
    this.local.copy(hit.local); this.normal.copy(hit.normal);
    return 'lock';
  }
  startReturn() { this.state = 'returning'; this.returnT = 0; this.missPos.copy(this.pos); this.grip = null; }
  stow() { this.state = 'stowed'; this.grip = null; }
}

// ---------------------------------------------------------------- Line and towed flight
export class Line {
  constructor() { this.reset(); }
  reset() {
    this.active = false;
    this.L = 0; this.payout = 0; this.brakeLocked = false; this.taut = false;
    this.tension = 0; this.stretchRate = 0; this.prevD = 0;
    this.slipTimer = 0; this.chafeTimer = 0; this.chafe = null; this.intake = false;
    this.anchorLocal = new THREE.Vector3(); this.anchorWorld = new THREE.Vector3(); this.anchorNormal = new THREE.Vector3();
    this.grip = null; this.part = '';
    this.reeling = false; this.paying = false; this.stalled = false;
    this.snatching = false; this.snatchPeak = 0;
    this.vib = 0;
  }
  attach(hook, bodyPos) {
    this.active = true;
    this.anchorLocal.copy(hook.local); this.anchorNormal.copy(hook.normal); this.grip = hook.grip; this.part = hook.part;
    this.anchorWorld.copy(hook.pos);
    this.L = Math.min(GR.LINE_MAX, Math.max(1, bodyPos.distanceTo(hook.pos)));
    this.prevD = this.L;
    this.payout = 0; this.brakeLocked = false; this.snatching = false; this.taut = false;
    this.slipTimer = 0; this.chafeTimer = 0;
  }
}

/**
 * One fixed step of towed flight on the line. input: { x: kite left/right, y: kite up/down, stream: bool, reel: bool, payout: bool }.
 * ctx: { airliner, assist: bool, winch: m/s, slipT: N (Infinity: the grip never slips), slipTime: s }. Returns an event: 'snatch' | 'brakeLock' | 'slip' | 'arrive' | 'cutIntake' | 'cutChafe' | null.
 */
export function stepTow(body, line, input, dt, ctx) {
  const airliner = ctx.airliner;
  airliner.toWorld(line.anchorLocal, line.anchorWorld);
  let event = null;
  const air = airSpeed();
  // streamline: manual, or automatic in gusts with assist
  const gusting = air > P.AIR_SPEED + 4;
  const wantStream = input.stream || (ctx.assist && (gusting || line.snatching || line.stalled || line.slipTimer > 0));
  body.stream = damp(body.stream, wantStream ? 1 : 0, 6, dt);
  const cda = lerp(GR.CDA_SPREAD, GR.CDA_STREAM, body.stream);
  body.cda = cda;
  _vAir.copy(body.vel); _vAir.z -= air;
  const speed = _vAir.length();
  body.airspeed = speed;
  const dragMag = 0.5 * P.RHO * cda * speed * speed;
  body.drag = dragMag;
  _f.copy(_vAir).multiplyScalar(speed > 1e-4 ? -dragMag / speed : 0);
  _f.y -= P.MASS * P.GRAVITY;

  // lift: up to 1.2x drag (0.4x streamlined), at right angles to the airflow, aimed by the stick
  const liftK = lerp(GR.LIFT_SPREAD, GR.LIFT_STREAM, body.stream);
  if (speed > 1) {
    _n.copy(_vAir).multiplyScalar(1 / speed);
    _up.set(0, 1, 0).addScaledVector(_n, -_n.y).normalize();
    _right.crossVectors(_n, _up).normalize();
    body.steerX = damp(body.steerX, input.x, 5, dt);
    body.steerY = damp(body.steerY, input.y, 5, dt);
    let sx = body.steerX, sy = body.steerY;
    // assist: hold 8 m above the roofline in line with the anchor (offset beside the fin when the anchor is ahead of it)
    if (ctx.assist) {
      airliner.toLocal(body.pos, _pl);
      // the height comes down as the line shortens so the clamp lands on the roof
      // a little clearance stays until the last few metres so the body never drags along the curved side
      const targetY = Math.max(roofY(airliner, clamp(_pl.z, -25, 32)), 2.95) + GR.ASSIST_HEIGHT * smoothstep(2, 24, line.L) + 1.2 * smoothstep(0, 4, line.L);
      const side = Math.sign(_pl.x - line.anchorLocal.x) || 1;
      // beside the fin while the line would otherwise cross it; on the centreline once forward of it
      const finK = line.anchorLocal.z < 21 ? smoothstep(19, 23, _pl.z) : 0;
      const targetX = line.anchorLocal.x + side * GR.ASSIST_FIN_OFFSET * finK;
      const ey = (targetY - _pl.y) * 0.25 - body.vel.y * 0.12;
      const ex = (targetX - _pl.x) * 0.2 - body.vel.x * 0.12;
      if (Math.abs(input.y) < 0.1) sy = clamp(ey, -1, 1);
      if (Math.abs(input.x) < 0.1) sx = clamp(ex, -1, 1) * Math.sign(_right.x || 1);
      sx = clamp(sx, -1, 1); sy = clamp(sy, -1, 1);
      // and a firm hand beyond what lift alone could do, so a new player is never dragged into the tail
      // (a steady 4 m/s² carries part of the weight, so a streamlined body in a gust does not sag onto the side)
      _a.set(clamp((targetX - _pl.x) * 1.2 - body.vel.x * 1.5, -GR.ASSIST_ACCEL_X, GR.ASSIST_ACCEL_X),
        clamp((targetY - _pl.y) * 3.0 - body.vel.y * 2.2 + GR.ASSIST_CARRY, -GR.ASSIST_ACCEL_DOWN, GR.ASSIST_ACCEL_UP), 0);
      airliner.dirToWorld(_a, _a);
      _f.addScaledVector(_a, P.MASS);
    }
    const m = Math.min(1, Math.hypot(sx, sy));
    if (m > 0.001) {
      _lift.copy(_up).multiplyScalar(sy).addScaledVector(_right, sx).normalize().multiplyScalar(liftK * dragMag * m);
      _f.add(_lift);
    }
  }
  _f.add(body.ext);

  // reel and pay out
  line.reeling = !!input.reel && !input.payout;
  line.paying = !!input.payout;
  line.stalled = line.reeling && line.tension > GR.WINCH_STALL;
  if (line.reeling && !line.stalled) line.L = Math.max(0, line.L - ctx.winch * dt);
  if (line.paying) line.L = Math.min(GR.LINE_MAX, line.L + GR.PAYOUT_SPEED * dt);

  // line tension (tension-only spring-damper)
  _n.subVectors(body.pos, line.anchorWorld);
  let d = _n.length();
  if (d > 1e-5) _n.multiplyScalar(1 / d); else _n.set(0, 0, 1);
  const ddot = (d - line.prevD) / dt;
  line.prevD = d;
  line.stretchRate = ddot;
  let T = 0;
  if (d > line.L) {
    T = Math.max(0, GR.K * (d - line.L) + GR.C * ddot);
    if (!line.taut) { line.taut = true; if (!line.brakeLocked && !line.snatching) { line.snatching = true; event = 'snatch'; } }
    const canPay = line.payout < GR.PAYOUT_MAX - 1e-3 && line.L < GR.LINE_MAX - 1e-3;
    if (!line.brakeLocked && !canPay) { line.snatching = false; line.brakeLocked = true; if (!event) event = 'brakeLock'; } // bottomed out
    if (!line.brakeLocked && T > GR.BRAKE_T) {
      // the braking reel pays out instead of exceeding its setting
      // the reel keeps T at its setting: with a fast stretch the damper alone reaches it, so L tracks d
      const newL = d - Math.max(0, GR.BRAKE_T - GR.C * ddot) / GR.K;
      if (newL > line.L) {
        const add = Math.min(newL - line.L, GR.PAYOUT_MAX - line.payout, GR.LINE_MAX - line.L);
        line.L += add; line.payout += add;
      }
      T = GR.BRAKE_T;
    }
  } else line.taut = false;
  // the snatch ends when the stretch rate falls below 1 m/s: the brake locks
  if (line.snatching && line.taut && ddot < GR.SNATCH_END_RATE) { line.snatching = false; line.brakeLocked = true; if (!event) event = 'brakeLock'; }
  line.tension = T;
  line.snatchPeak = Math.max(line.snatchPeak, T);
  if (T > 0) _f.addScaledVector(_n, -T);
  line.vib = damp(line.vib, clamp((T - 1500) / 2500, 0, 1), 8, dt);

  // integrate
  body.prevPos.copy(body.pos);
  body.vel.addScaledVector(_f, dt / P.MASS);
  body.pos.addScaledVector(body.vel, dt);
  if (P.NAN_GUARD) { nanGuard('tow.pos', body.pos, body.prevPos); nanGuard('tow.vel', body.vel, null); }

  // anchor slip: tension above the grip's limit (4,000 N on Tier One) for longer than it can hold (1 s)
  const slipT = ctx.slipT ?? GR.SLIP_T, slipTime = ctx.slipTime ?? GR.SLIP_TIME;
  if (line.brakeLocked && T > slipT) { line.slipTimer += dt; if (line.slipTimer > slipTime) return 'slip'; }
  else line.slipTimer = Math.max(0, line.slipTimer - dt * 2);

  // chafe and intake crossing
  const hz = lineHazards(airliner, body.pos, line.anchorWorld, 1.5);
  line.chafe = hz.chafe; line.intake = hz.intake;
  if (hz.intake) return 'cutIntake';
  // rubbing only wears through once the brake has locked (during the snatch the line is running out)
  if (hz.chafe && line.brakeLocked) { line.chafeTimer += dt; if (line.chafeTimer > GR.CHAFE_TIME) return 'cutChafe'; }
  else line.chafeTimer = Math.max(0, line.chafeTimer - dt);

  // arrival at the anchor
  // (with the line fully in, its stretch under the full 85 m/s drag is about K / drag = 1.2 m, so that counts too)
  const dA = body.pos.distanceTo(line.anchorWorld);
  if (dA < GR.ARRIVE_DIST || (line.L < 0.25 && dA < GR.ARRIVE_DIST + 1.2)) return 'arrive';
  return event;
}

/** Surface contact while towed or falling: pushes the body out, returns the part hit and the impact speed, or null. */
const _cl = new THREE.Vector3(), _cn = new THREE.Vector3();
export function bodyContact(body, airliner, radius = 0.45) {
  airliner.toLocal(body.pos, _cl);
  const c = contactAirliner(airliner, _cl, radius);
  if (!c) return null;
  airliner.dirToWorld(_cn.copy(c.normal), _cn);
  body.pos.addScaledVector(_cn, c.depth + 0.01);
  const vn = body.vel.dot(_cn);
  const impact = vn < 0 ? -vn : 0;
  if (vn < 0) body.vel.addScaledVector(_cn, -vn * 1.4); // bounce off
  body.vel.multiplyScalar(0.85);
  return { part: c.part, impact, normal: _cn };
}

// ---------------------------------------------------------------- Line rendering: a thin glowing tube of 24 segments
export class LineMesh {
  constructor(colour = '#B6FF3A', radius = 0.022) {
    const S = GR.LINE_SEGMENTS, R = 5;
    this.S = S; this.R = R; this.radius = radius;
    this.points = Array.from({ length: S + 1 }, () => new THREE.Vector3());
    const pos = new Float32Array((S + 1) * R * 3);
    const idx = [];
    for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + (j + 1) % R, c = (i + 1) * R + j, d = (i + 1) * R + (j + 1) % R;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.colour = new THREE.Color(colour);
    this.mat = new THREE.MeshBasicMaterial({ color: this.colour.clone().multiplyScalar(1.6), toneMapped: true, fog: false });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'grappleLine';
    this.t = 0;
  }
  setColour(c) { this.colour.set(c); this.mat.color.copy(this.colour).multiplyScalar(1.6); }
  /**
   * Shape the line from a to b. slack: extra length beyond the straight distance (sags down and aft in the wind).
   * vib: 0..1 vibration at high tension.
   */
  update(a, b, slack, vib, dt) {
    this.t += dt;
    const S = this.S, pts = this.points;
    const dist = a.distanceTo(b);
    const sag = slack > 0 ? Math.min(12, Math.sqrt(Math.max(0, slack) * Math.max(dist, 1)) * 0.45) : 0;
    _t.subVectors(b, a);
    for (let i = 0; i <= S; i++) {
      const u = i / S;
      const p = pts[i].copy(a).addScaledVector(_t, u);
      const w = 4 * u * (1 - u);
      if (sag > 0) { p.y -= sag * w; p.z += sag * 0.6 * w; }
      if (vib > 0.01) { const s = Math.sin(u * Math.PI * 3 + this.t * 90) * vib * 0.06 * w; p.x += s; p.y += s * 0.6; }
    }
    this.writeTube();
    this.mesh.visible = true;
  }
  writeTube() {
    const S = this.S, R = this.R, pts = this.points, arr = this.mesh.geometry.attributes.position.array;
    for (let i = 0; i <= S; i++) {
      const p = pts[i];
      const q = pts[Math.min(S, i + 1)], o = pts[Math.max(0, i - 1)];
      _a.subVectors(q, o).normalize();
      _up.set(0, 1, 0);
      if (Math.abs(_a.y) > 0.95) _up.set(1, 0, 0);
      _right.crossVectors(_a, _up).normalize();
      _up.crossVectors(_right, _a).normalize();
      for (let j = 0; j < R; j++) {
        const ang = (j / R) * Math.PI * 2;
        const cx = Math.cos(ang) * this.radius, cy = Math.sin(ang) * this.radius;
        const k = (i * R + j) * 3;
        arr[k] = p.x + _right.x * cx + _up.x * cy;
        arr[k + 1] = p.y + _right.y * cx + _up.y * cy;
        arr[k + 2] = p.z + _right.z * cx + _up.z * cy;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
  hide() { this.mesh.visible = false; }
}

/** The hook head plus an LED that flashes on lock. */
export class HookMesh {
  constructor() {
    this.group = buildHook();
    this.group.visible = false;
    this.group.name = 'hookHead';
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38FF8A').multiplyScalar(3) });
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glowMat);
    this.group.add(this.led);
    this.flash = 0;
  }
  place(pos, vel, normal, dt) {
    this.group.visible = true;
    this.group.position.copy(pos);
    if (normal) { _v.copy(pos).add(normal); this.group.up.set(0, 0, 1); this.group.lookAt(_v); this.group.rotateX(-Math.PI / 2); }
    else if (vel && vel.lengthSq() > 1) { _v.copy(pos).add(vel); this.group.lookAt(_v); this.group.rotateX(Math.PI / 2); }
    this.flash = Math.max(0, this.flash - dt);
    this.led.visible = this.flash > 0 ? Math.floor(this.flash * 12) % 2 === 0 : true;
    this.led.scale.setScalar(this.flash > 0 ? 2.2 : 1);
  }
  hide() { this.group.visible = false; }
}
