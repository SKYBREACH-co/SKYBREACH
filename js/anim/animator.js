// Animator: locomotion blend tree, full-body and upper-body layers with crossfades, additive layers,
// procedural aim/look, breathing, recoil and flinch springs, wind flutter, and the two-bone IK weapon hold.
import * as THREE from 'three';
import { JOINTS, JOINT_INDEX, BIND } from '../models/skeleton.js';
import { getClip, sampleTrack, sampleScalar, sampleIK, slerpArr } from './clips.js';
import { solveTwoBone, holdTransform, SLING, LOW_READY, selfWorld, chainWorld } from './ik.js';
import { noise } from '../utils.js';

const NJ = JOINTS.length;
const J = JOINT_INDEX;
const D = Math.PI / 180;
const IDENT = new Float32Array([0, 0, 0, 1]);
const LIMBS = [J.upperArmL, J.upperArmR, J.foreArmL, J.foreArmR, J.thighL, J.thighR, J.shinL, J.shinR, J.handL, J.handR];

function newPose() { return { q: new Float32Array(NJ * 4), rootY: 0, rootZ: 0, rot: new Float32Array([0, 0, 0, 1]), hasRot: false }; }
function identity(p) { for (let i = 0; i < NJ; i++) { p.q[i * 4] = 0; p.q[i * 4 + 1] = 0; p.q[i * 4 + 2] = 0; p.q[i * 4 + 3] = 1; } p.rootY = 0; p.rootZ = 0; p.rot.set(IDENT); p.hasRot = false; }

// out = blend(a, b, t) over masked joints (all joints if mask null); root channels only when root is true
function blendPose(a, b, t, mask, root, out) {
  for (let i = 0; i < NJ; i++) {
    if (mask && !mask[i]) { if (out !== a) { out.q[i * 4] = a.q[i * 4]; out.q[i * 4 + 1] = a.q[i * 4 + 1]; out.q[i * 4 + 2] = a.q[i * 4 + 2]; out.q[i * 4 + 3] = a.q[i * 4 + 3]; } continue; }
    slerpArr(a.q, i * 4, b.q, i * 4, t, out.q, i * 4);
  }
  if (root) {
    out.rootY = a.rootY + (b.rootY - a.rootY) * t;
    out.rootZ = a.rootZ + (b.rootZ - a.rootZ) * t;
    if (a.hasRot || b.hasRot) { slerpArr(a.rot, 0, b.rot, 0, t, out.rot, 0); out.hasRot = true; } else out.hasRot = false;
  } else if (out !== a) { out.rootY = a.rootY; out.rootZ = a.rootZ; out.rot.set(a.rot); out.hasRot = a.hasRot; }
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _cq = new THREE.Quaternion(), _cp = new THREE.Vector3(), _cs = new THREE.Vector3();
const _wq = new THREE.Quaternion(), _wp = new THREE.Vector3(), _hq = new THREE.Quaternion();
const _tgt = new THREE.Vector3(), _pole = new THREE.Vector3();
const _refs = { hg: new THREE.Vector3(), grip: new THREE.Vector3(), magwell: new THREE.Vector3() };
const _lowAxis = new THREE.Vector3(1, 0, 0);
const _one = new THREE.Vector3(1, 1, 1);

// post-multiply joint i of pose p by a rotation of (x, y, z) radians, scaled by w
function addEuler(p, i, x, y, z) {
  if (x === 0 && y === 0 && z === 0) return;
  _qb.setFromEuler(_e.set(x, y, z, 'XYZ'));
  _qa.fromArray(p.q, i * 4).multiply(_qb).toArray(p.q, i * 4);
}

class Slot {
  constructor() { this.cur = null; this.prev = null; this.fade = 1; this.fadeDur = 0.2; }
}
function entry(clip, opts = {}) {
  return { clip, time: opts.time || 0, speed: opts.speed ?? (opts.duration ? clip.duration / opts.duration : 1), loop: opts.loop ?? clip.loop,
    hold: opts.hold ?? clip.hold, onEnd: opts.onEnd || null, ended: false, weight: opts.weight ?? 1, loco: false };
}

/**
 * Distance detail: characters further than sqrt(far2) metres from the camera (cam, world space; set once a frame by
 * the world) pose at half rate. 0 turns it off.
 */
export const ANIM_LOD = { cam: new THREE.Vector3(), far2: 0 };

export class Animator {
  constructor(character, opts = {}) {
    this.c = character;
    this.j = JOINTS.map((n) => character.joints[n]);
    this.seed = (opts.seed ?? Math.random() * 1000) % 1000;
    this.pose = newPose(); this.tmp = newPose(); this.tmp2 = newPose(); this.tmp3 = newPose();
    this.base = new Slot(); this.base.cur = { loco: true, clip: null, time: 0 };
    this.full = new Slot(); this.full.fade = 1;
    this.upper = new Slot();
    this.adds = [];           // one-shot additive clips
    this.steer = 0;           // kiteSteer additive weight (-1..1)
    this.speed = 0; this.crouch = 0; this.crouchTarget = 0; this.lean = 0; this.leanTarget = 0;
    this.phase = 0; this.idleT = 0; this.prevPhase = 0;
    this.aimPitch = 0; this.aimWeight = 0; this.lookYaw = 0; this.lookPitch = 0;
    this.combat = false;
    this.weapon = null; this.holdName = 'rifle'; this.shield = null; this.lowReady = 0; this.lowReadyTarget = 0;
    this.ikWL = 0; this.ikWR = 0; this.ikErrL = 0; this.ikErrR = 0;
    this.recoil = 0; this.recoilV = 0; this.flinchX = 0; this.flinchXV = 0; this.flinchZ = 0; this.flinchZV = 0;
    this.breathe = opts.breathe ?? true;
    this.time = 0;
    this.listeners = [];
    this.skip = 0; this.accum = 0;
    this.enabled = true;
    this.walkClip = opts.walk || 'walk'; this.runClip = opts.run || 'run'; this.idleClip = opts.idle || 'idle';
  }

  on(fn) { this.listeners.push(fn); return () => { const i = this.listeners.indexOf(fn); if (i >= 0) this.listeners.splice(i, 1); }; }
  emit(name, clip) { for (const fn of this.listeners) fn(name, clip, this); }

  // ---------------------------------------------------------------- control
  setLocomotion(speed, crouch = false) { this.speed = Math.max(0, speed); this.crouchTarget = crouch ? 1 : 0; }
  setLean(v) { this.leanTarget = Math.max(-1, Math.min(1, v)); }
  setAim(pitch, weight = 1) { this.aimPitch = pitch; this.aimWeight = weight; }
  setLook(yaw, pitch) { this.lookYaw = yaw; this.lookPitch = pitch; }
  setSteer(v) { this.steer = Math.max(-1, Math.min(1, v)); }
  setLowReady(on) { this.lowReadyTarget = on ? 1 : 0; }
  setLocoClips(idle = 'idle', walk = 'walk', run = 'run') { this.idleClip = idle; this.walkClip = walk; this.runClip = run; }

  /** Attach a weapon (Group from models/weapons.js) and hold type ('rifle' | 'pistol' | 'shield' | 'launcher'), or null to unarm. */
  setWeapon(weapon, holdName = 'rifle', shield = null) {
    if (this.weapon && this.weapon !== weapon && this.weapon.parent === this.c.root) this.c.root.remove(this.weapon);
    if (this.shield && this.shield !== shield && this.shield.parent === this.c.root) this.c.root.remove(this.shield);
    this.weapon = weapon; this.holdName = holdName; this.shield = shield;
    if (weapon) { this.c.root.add(weapon); weapon.matrixAutoUpdate = true; }
    if (shield) this.c.root.add(shield);
  }

  fadeTime(opts) { return opts.fade ?? (this.combat ? 0.1 : 0.2); }

  /** Play a clip on the slot its layer selects. opts: { fade, speed, duration, loop, hold, onEnd, mirror, time } */
  play(name, opts = {}) {
    const clip = getClip(opts.mirror ? name + '_m' : name);
    if (!clip) return null;
    const e = entry(clip, opts);
    if (clip.layer === 'add') { this.adds.push(e); return e; }
    const slot = clip.layer === 'base' ? this.base : clip.layer === 'full' ? this.full : this.upper;
    this._push(slot, e, this.fadeTime(opts));
    return e;
  }
  /** Set the base pose clip; null returns to the locomotion blend tree. */
  setBase(name, opts = {}) {
    const cur = this.base.cur;
    if (name === null) { if (cur && cur.loco) return; this._push(this.base, { loco: true, clip: null, time: 0 }, this.fadeTime(opts)); return; }
    const clipName = opts.mirror ? name + '_m' : name;
    if (cur && cur.clip && cur.clip.name === clipName) return;
    const clip = getClip(clipName);
    if (!clip) return;
    this._push(this.base, entry(clip, opts), this.fadeTime(opts));
  }
  stop(layer = 'full', fade) {
    const slot = layer === 'upper' ? this.upper : this.full;
    if (!slot.cur) return;
    slot.prev = slot.cur; slot.cur = null; slot.fade = 0; slot.fadeDur = fade ?? (this.combat ? 0.1 : 0.2);
  }
  stopAll(fade = 0.1) { this.stop('full', fade); this.stop('upper', fade); this.adds.length = 0; this.setBase(null, { fade }); }
  _push(slot, e, fade) {
    slot.prev = slot.cur;
    slot.cur = e;
    slot.fade = fade <= 0 ? 1 : 0;
    slot.fadeDur = Math.max(0.001, fade);
    if (fade <= 0) slot.prev = null;
  }
  isPlaying(name) {
    for (const s of [this.full, this.upper, this.base]) if (s.cur && s.cur.clip && (s.cur.clip.name === name || s.cur.clip.name === name + '_m') && !s.cur.ended) return true;
    return this.adds.some((a) => a.clip.name === name);
  }
  current(layer = 'full') { const s = layer === 'upper' ? this.upper : layer === 'base' ? this.base : this.full; return s.cur && s.cur.clip ? s.cur : null; }

  kick(amount = 1) { this.recoilV += amount * 6; }
  hit(frontBack = 1, side = 0, amount = 1) { this.flinchXV += frontBack * 12 * amount; this.flinchZV += side * 9 * amount; }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (!this.enabled || dt <= 0) return;
    const c = this.c;
    if (c.lod >= 2) return;
    if (ANIM_LOD.far2 > 0) {
      const e = c.root.matrixWorld.elements, dx = e[12] - ANIM_LOD.cam.x, dy = e[13] - ANIM_LOD.cam.y, dz = e[14] - ANIM_LOD.cam.z;
      c.lod = dx * dx + dy * dy + dz * dz > ANIM_LOD.far2 ? 1 : 0;
    } else if (c.lod === 1) c.lod = 0;
    // reduced update rate for mid-distance characters
    if (c.lod === 1) {
      this.accum += dt;
      if ((this.skip = (this.skip + 1) % 2) !== 0) {
        // the pose holds, but the body may have moved: its joints and kit follow (hits read their world matrices)
        this._jointMatrices();
        if (this.weapon) selfWorld(this.weapon);
        if (this.shield) selfWorld(this.shield);
        return;
      }
      dt = this.accum; this.accum = 0;
    }
    else if (this.accum) { dt += this.accum; this.accum = 0; }
    this.time += dt;
    const P = this.pose;

    // smoothed controls
    this.crouch += (this.crouchTarget - this.crouch) * Math.min(1, dt * 8);
    this.lean += (this.leanTarget - this.lean) * Math.min(1, dt * 10);
    this.lowReady += (this.lowReadyTarget - this.lowReady) * Math.min(1, dt * 8);

    // ---- base layer
    this._advanceSlot(this.base, dt);
    this._evalSlot(this.base, P, this.tmp, true);

    // ---- full-body action layer
    let fullW = 0;
    this._advanceSlot(this.full, dt);
    if (this.full.cur || this.full.prev) {
      fullW = this._evalSlot(this.full, this.tmp2, this.tmp3, false);
      if (fullW > 0) blendPose(P, this.tmp2, fullW, null, true, P);
    }

    // ---- upper-body override layer
    let upW = 0;
    this._advanceSlot(this.upper, dt);
    if (this.upper.cur || this.upper.prev) {
      upW = this._evalSlot(this.upper, this.tmp2, this.tmp3, false, P);
      if (upW > 0) blendPose(P, this.tmp2, upW, null, false, P);
    }

    // ---- additive layers
    if (Math.abs(this.lean) > 0.01) this._additive(getClip(this.lean > 0 ? 'leanLeft' : 'leanRight'), 0, Math.abs(this.lean), P);
    if (Math.abs(this.steer) > 0.01) this._additive(getClip(this.steer > 0 ? 'kiteSteer' : 'kiteSteer_m'), 0, Math.abs(this.steer), P);
    for (let i = this.adds.length - 1; i >= 0; i--) {
      const a = this.adds[i];
      const t0 = a.time;
      a.time += dt * a.speed;
      this._events(a.clip, t0, a.time);
      if (a.time >= a.clip.duration && !a.loop) { this.adds.splice(i, 1); continue; }
      this._additive(a.clip, a.loop ? a.time % a.clip.duration : a.time, a.weight, P);
    }

    // ---- procedural layers
    const flight = this._isFlight();
    if (!flight) this._secondary(dt, P, fullW);
    if (flight) {
      const t = this.time * 6;
      for (let k = 0; k < LIMBS.length; k++) {
        const i = LIMBS[k];
        addEuler(P, i, noise.noise2(this.seed + k * 7.1, t) * 2 * D, 0, noise.noise2(this.seed + k * 3.7 + 50, t) * 2 * D);
      }
    } else if (this.breathe) {
      const b = Math.sin(this.time * Math.PI * 2 * 0.25);
      addEuler(P, J.chest, b * 1.2 * D, 0, 0);
      addEuler(P, J.neck, -b * 0.6 * D, 0, 0);
    }
    // springs: recoil pitches the chest back, flinch rocks the spine
    const k = 60, damp = 12;
    this.recoilV += (-k * this.recoil - damp * this.recoilV) * dt; this.recoil += this.recoilV * dt;
    this.flinchXV += (-k * this.flinchX - damp * this.flinchXV) * dt; this.flinchX += this.flinchXV * dt;
    this.flinchZV += (-k * this.flinchZ - damp * this.flinchZV) * dt; this.flinchZ += this.flinchZV * dt;
    if (Math.abs(this.recoil) > 1e-4) { addEuler(P, J.chest, this.recoil * 0.06, 0, 0); addEuler(P, J.head, this.recoil * 0.04, 0, 0); }
    if (Math.abs(this.flinchX) + Math.abs(this.flinchZ) > 1e-4) { addEuler(P, J.spine, this.flinchX * 0.08, 0, this.flinchZ * 0.06); addEuler(P, J.chest, this.flinchX * 0.1, 0, this.flinchZ * 0.08); }

    // ---- IK weights (smoothed)
    const armed = !!this.weapon;
    let wR = armed ? 1 : 0, wL = armed && (this.holdName !== 'shield' || this.shield) ? 1 : 0;
    const baseE = this.base.cur;
    if (baseE && !baseE.loco && baseE.clip && !baseE.clip.armed) { wR = 0; wL = 0; }
    if (fullW > 0) { const fe = this.full.cur || this.full.prev; if (!fe.clip.armed) { wR *= 1 - fullW; wL *= 1 - fullW; } }
    const ue = this.upper.cur && !this.upper.cur.ended ? this.upper.cur : null;
    if (ue && upW > 0) {
      if (!ue.clip.armed) { wR *= 1 - upW; wL *= 1 - upW; }
      if (ue.clip.ikLW) wL *= sampleScalar(ue.clip.ikLW, ue.time);
      if (ue.clip.ikRW) wR *= sampleScalar(ue.clip.ikRW, ue.time);
    }
    for (const a of this.adds) { if (a.clip.ikLW) wL *= sampleScalar(a.clip.ikLW, a.time); }
    const rate = Math.min(1, dt * 14);
    this.ikWL += (wL - this.ikWL) * rate; this.ikWR += (wR - this.ikWR) * rate;

    // ---- aim: torso compensation for the weapon's hold angle, then the aim pitch (40% spine, 60% chest)
    const held = Math.max(this.ikWL, this.ikWR);
    let hold = null;
    if (this.weapon) {
      hold = holdTransform(this.weapon, this.holdName);
      if (held > 0.01) {
        const yawC = -hold.yaw * held, pitchC = -hold.pitch * held;
        addEuler(P, J.spine, 0, yawC * 0.5, 0);
        addEuler(P, J.chest, pitchC, yawC * 0.5, 0);
        // the head turns back towards the aim line
        addEuler(P, J.neck, -pitchC * 0.4, -yawC * 0.4, 0);
        addEuler(P, J.head, -pitchC * 0.5, -yawC * 0.6, 0);
      }
    }
    const aimW = this.aimWeight * (armed ? Math.max(held, 0.3) : 0.5) * (1 - fullW);
    if (aimW > 0.001 && this.aimPitch !== 0) {
      const ap = Math.max(-70 * D, Math.min(70 * D, this.aimPitch)) * aimW;
      if (armed) { addEuler(P, J.spine, ap * 0.4, 0, 0); addEuler(P, J.chest, ap * 0.6, 0, 0); }
      else { addEuler(P, J.neck, ap * 0.4, 0, 0); addEuler(P, J.head, ap * 0.6, 0, 0); }
    }
    if (this.lookYaw !== 0 || this.lookPitch !== 0) {
      const ly = Math.max(-80 * D, Math.min(80 * D, this.lookYaw)), lp = Math.max(-40 * D, Math.min(40 * D, this.lookPitch));
      addEuler(P, J.neck, lp * 0.4, ly * 0.4, 0);
      addEuler(P, J.head, lp * 0.6, ly * 0.6, 0);
    }

    // ---- write joints
    const j = this.j;
    for (let i = 0; i < NJ; i++) j[i].quaternion.fromArray(P.q, i * 4);
    const pelvis = j[J.pelvis];
    if (P.hasRot) { _qa.fromArray(P.rot, 0); pelvis.quaternion.premultiply(_qa); }
    pelvis.position.set(BIND.pelvis[0], BIND.pelvis[1] + P.rootY, BIND.pelvis[2] + P.rootZ);
    if (c.afterPose) c.afterPose(P);
    c.root.updateMatrixWorld(true);
    this._jointMatrices();

    // ---- weapon placement and hand IK
    if (this.weapon) this._weaponIK(hold, held, ue, dt);
    if (c.updateNVG) c.updateNVG(dt);
  }

  /**
   * Secondary motion from how the body is actually moving (measured from the root, whoever drives it): the torso
   * leans against acceleration and into turns on under-damped springs, so it overshoots and settles; the head leads
   * into turns and steadies against the lean; the hips drop over the swing leg in time with the gait; at rest the
   * weight drifts from foot to foot and the eyes wander.
   */
  _secondary(dt, P, fullW) {
    const r = this.c.root, sc = this._sec || (this._sec = { x: r.position.x, z: r.position.z, yaw: 0, vF: 0, vS: 0, yawRate: 0, aF: 0,
      px: 0, pv: 0, rz: 0, rv: 0, hy: 0, hv: 0, glance: 0, glanceT: 2 + Math.random() * 3, fresh: true });
    const q = r.quaternion, yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
    const dx = r.position.x - sc.x, dz = r.position.z - sc.z;
    sc.x = r.position.x; sc.z = r.position.z;
    let dy = yaw - sc.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); sc.yaw = yaw;
    const h = Math.max(dt, 1e-3);
    // teleports and the first frame give no impulse
    if (sc.fresh || dx * dx + dz * dz > (12 * h) ** 2) { sc.fresh = false; return; }
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const vF = (-dx * sy - dz * cy) / h, vS = (dx * cy - dz * sy) / h;
    const aF = Math.max(-25, Math.min(25, (vF - sc.vF) / h));
    sc.vF += (vF - sc.vF) * Math.min(1, dt * 12); sc.vS += (vS - sc.vS) * Math.min(1, dt * 12);
    sc.aF += (aF - sc.aF) * Math.min(1, dt * 10);
    sc.yawRate += (Math.max(-8, Math.min(8, dy / h)) - sc.yawRate) * Math.min(1, dt * 10);
    const free = 1 - fullW;
    // targets: pitch forward when speeding up (back when stopping), roll into the turn in proportion to speed
    const tPitch = Math.max(-0.14, Math.min(0.14, -sc.aF * 0.022)) * free;
    const tRoll = Math.max(-0.2, Math.min(0.2, sc.yawRate * Math.max(0, sc.vF) * 0.045 + sc.vS * 0.02)) * free;
    const w = this._locoWeights(), rest = w.wi * free;
    // at rest, with nothing else holding the eyes, they wander now and then
    if (rest > 0.05 && this.lookYaw === 0 && this.lookPitch === 0 && this.aimWeight < 0.5) {
      sc.glanceT -= dt;
      if (sc.glanceT <= 0) { sc.glanceT = 1.5 + Math.random() * 4; sc.glance = Math.random() < 0.6 ? (Math.random() - 0.5) * 0.9 : 0; }
    } else sc.glance = 0;
    const tHead = Math.max(-0.45, Math.min(0.45, sc.yawRate * 0.14 + sc.glance * rest)) * free * (1 - this.aimWeight * 0.7);
    const n = Math.min(8, Math.ceil(dt * 240)), hs = dt / n;
    for (let i = 0; i < n; i++) {
      sc.pv += ((tPitch - sc.px) * 55 - sc.pv * 8) * hs; sc.px += sc.pv * hs;
      sc.rv += ((tRoll - sc.rz) * 45 - sc.rv * 7.5) * hs; sc.rz += sc.rv * hs;
      sc.hv += ((tHead - sc.hy) * 70 - sc.hv * 13) * hs; sc.hy += sc.hv * hs;
    }
    addEuler(P, J.spine, sc.px * 0.45, 0, sc.rz * 0.5);
    addEuler(P, J.chest, sc.px * 0.55, 0, sc.rz * 0.4);
    // the head steadies against the lean and leads into the turn
    addEuler(P, J.neck, -sc.px * 0.4, sc.hy * 0.4, -sc.rz * 0.35);
    addEuler(P, J.head, -sc.px * 0.35, sc.hy * 0.6, -sc.rz * 0.45);
    // gait: the pelvis rolls down over the swing leg, the chest counters it
    const gait = (w.ww + w.wr * 0.6) * free;
    if (gait > 0.01) {
      const roll = Math.sin(this.phase * Math.PI * 2) * 3.2 * D * gait;
      addEuler(P, J.pelvis, 0, 0, roll);
      addEuler(P, J.chest, 0, 0, -roll * 0.7);
    }
    // at rest: the weight shifts from foot to foot
    if (rest > 0.05) {
      const t = this.time;
      const shift = noise.noise2(this.seed * 0.37, t * 0.18) * 2.6 * D * rest;
      addEuler(P, J.pelvis, 0, 0, shift);
      addEuler(P, J.spine, 0, 0, -shift * 0.6);
      addEuler(P, J.thighL, 0, 0, -shift * 0.5); addEuler(P, J.thighR, 0, 0, -shift * 0.5);
    }
  }

  _isFlight() {
    const b = this.base.cur, f = this.full.cur;
    return !!((b && b.clip && b.clip.flight) || (f && f.clip && f.clip.flight && !f.ended));
  }

  _advanceSlot(slot, dt) {
    if (slot.fade < 1) { slot.fade = Math.min(1, slot.fade + dt / slot.fadeDur); if (slot.fade >= 1) slot.prev = null; }
    for (const e of [slot.cur, slot.prev]) {
      if (!e) continue;
      if (e.loco) { if (e === slot.cur) this._advanceLoco(dt); continue; }
      const t0 = e.time;
      e.time += dt * e.speed;
      if (e === slot.cur) this._events(e.clip, t0, e.time);
      if (!e.loop && e.time >= e.clip.duration) {
        e.time = e.clip.duration;
        if (!e.ended) {
          e.ended = true;
          if (e === slot.cur && e.onEnd) e.onEnd(e);
          if (e === slot.cur && !e.hold && slot !== this.base) { slot.prev = slot.cur; slot.cur = null; slot.fade = 0; slot.fadeDur = this.combat ? 0.1 : 0.2; }
        }
      }
    }
  }

  // Evaluate a slot into out; returns the slot's weight. under: the pose below, which fills joints an upper/arm clip does not own.
  _evalSlot(slot, out, scratch, isBase, under = null) {
    const cur = slot.cur, prev = slot.prev;
    const f = slot.fade < 1 ? smooth(slot.fade) : 1;
    if (cur && prev) {
      this._evalEntry(prev, scratch, under);
      this._evalEntry(cur, out, under);
      blendPose(scratch, out, f, null, true, out);
      return 1;
    }
    if (cur) { this._evalEntry(cur, out, under); return isBase ? 1 : f; }
    if (prev) { this._evalEntry(prev, out, under); return isBase ? 1 : 1 - f; }
    identity(out);
    return 0;
  }

  _evalEntry(e, out, under) {
    if (e.loco) { this._evalLoco(out); return; }
    sampleClipInto(e.clip, e.loop ? e.time % e.clip.duration : e.time, out);
    if (under && (e.clip.layer === 'upper' || e.clip.layer === 'arm')) {
      const m = e.clip.mask;
      for (let i = 0; i < NJ; i++) if (!m[i]) { out.q[i * 4] = under.q[i * 4]; out.q[i * 4 + 1] = under.q[i * 4 + 1]; out.q[i * 4 + 2] = under.q[i * 4 + 2]; out.q[i * 4 + 3] = under.q[i * 4 + 3]; }
    }
  }

  // ---------------------------------------------------------------- locomotion blend tree
  _locoWeights() {
    const s = this.speed, cr = this.crouch;
    const walk = getClip(this.walkClip), run = getClip(this.runClip);
    const ws = walk.speed || 1.4, rs = run.speed || 3.5;
    let wi = 0, ww = 0, wr = 0;
    if (s <= ws) { ww = s / ws; wi = 1 - ww; } else { wr = Math.min(1, (s - ws) / (rs - ws)); ww = 1 - wr; }
    const cw = Math.min(1, s / 0.9);
    return { wi: wi * (1 - cr), ww: ww * (1 - cr), wr: wr * (1 - cr), wci: (1 - cw) * cr, wcw: cw * cr };
  }
  _advanceLoco(dt) {
    this.idleT += dt;
    const w = this._locoWeights();
    const s = this.speed;
    const moving = w.ww + w.wr + w.wcw;
    if (moving > 1e-3 && s > 0.02) {
      const walk = getClip(this.walkClip), run = getClip(this.runClip), cw = getClip('crouchWalk');
      const rate = (clip, wgt) => wgt * Math.min(1.6, Math.max(0.5, s / clip.speed)) / clip.duration;
      const r = (rate(walk, w.ww) + rate(run, w.wr) + rate(cw, w.wcw)) / moving;
      const p0 = this.phase;
      this.phase = (this.phase + r * dt) % 1;
      if (moving > 0.3) {
        // footstep events at the normalised phase of the dominant clip
        const dom = w.wr > w.ww && w.wr > w.wcw ? run : (w.wcw > w.ww ? cw : walk);
        const a = p0 * dom.duration, b = (p0 <= this.phase ? this.phase : this.phase + 1) * dom.duration;
        this._events(dom, a, b);
      }
    }
  }
  _evalLoco(out) {
    const w = this._locoWeights();
    const list = [[this.idleClip, w.wi, this.idleT], [this.walkClip, w.ww, -1], [this.runClip, w.wr, -1], ['crouchIdle', w.wci, this.idleT], ['crouchWalk', w.wcw, -1]];
    let acc = 0;
    for (const [name, wt, tt] of list) {
      if (wt < 1e-3) continue;
      const clip = getClip(name);
      const t = tt >= 0 ? tt % clip.duration : this.phase * clip.duration;
      if (acc === 0) { sampleClipInto(clip, t, out); acc = wt; continue; }
      sampleClipInto(clip, t, this.tmp3);
      acc += wt;
      blendPose(out, this.tmp3, wt / acc, null, true, out);
    }
    if (acc === 0) sampleClipInto(getClip(this.idleClip), this.idleT % 4, out);
  }

  _additive(clip, t, weight, P) {
    if (!clip) return;
    for (let i = 0; i < NJ; i++) {
      const tr = clip.tracks[i];
      if (!tr) continue;
      sampleTrack(tr, t, this.tmp3.q, 0);
      if (weight < 0.999) slerpArr(IDENT, 0, this.tmp3.q, 0, weight, this.tmp3.q, 0);
      _qb.fromArray(this.tmp3.q, 0);
      _qa.fromArray(P.q, i * 4).multiply(_qb).toArray(P.q, i * 4);
    }
  }

  _events(clip, t0, t1) {
    if (!clip.events.length || t1 <= t0) return;
    const d = clip.duration;
    if (clip.loop) {
      const n0 = Math.floor(t0 / d), n1 = Math.floor(t1 / d);
      for (let n = n0; n <= n1; n++) for (const [et, name] of clip.events) { const tt = n * d + et; if (tt > t0 && tt <= t1) this.emit(name, clip.name); }
      if (t0 === 0) for (const [et, name] of clip.events) if (et === 0) this.emit(name, clip.name);
    } else {
      for (const [et, name] of clip.events) if ((et > t0 && et <= t1) || (et === 0 && t0 === 0)) this.emit(name, clip.name);
    }
  }

  // ---------------------------------------------------------------- weapon + IK
  /**
   * World matrices for the root, its scale group and the 19 joints (parents first): all the hand IK, the weapon
   * placement, hit capsules and anchor reads need. The hundred-odd meshes riding the joints are left to the frame's
   * scene pass, which updates everything before it draws (a whole-rig update here cost seven times as much).
   */
  _jointMatrices() {
    const root = this.c.root, j = this.j;
    root.updateMatrix();
    if (root.parent) root.matrixWorld.multiplyMatrices(root.parent.matrixWorld, root.matrix); else root.matrixWorld.copy(root.matrix);
    const sr = j[0].parent;
    if (sr && sr !== root) { sr.updateMatrix(); sr.matrixWorld.multiplyMatrices(root.matrixWorld, sr.matrix); }
    for (let i = 0; i < j.length; i++) { const o = j[i]; o.updateMatrix(); o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); }
  }

  _weaponIK(hold, held, ue, dt) {
    const c = this.c, W = this.weapon, S = W.userData.sockets;
    const chest = this.j[J.chest];
    chest.matrixWorld.decompose(_cp, _cq, _cs);
    const sc = c.spec ? c.spec.scale : 1;
    // held transform in chest space (+ low ready about the right wrist, + clip weapon tilt, + recoil)
    _wp.copy(hold.pos).multiplyScalar(sc);
    _wq.copy(hold.quat);
    if (this.lowReady > 0.001) {
      _qa.setFromAxisAngle(_lowAxis, LOW_READY * this.lowReady);
      _v.copy(hold.R).multiplyScalar(sc);
      _wp.sub(_v).applyQuaternion(_qa).add(_v);
      _wq.premultiply(_qa);
    }
    if (ue && ue.clip.weapon) {
      sampleTrack(ue.clip.weapon, ue.time, this.tmp3.q, 0);
      _qa.fromArray(this.tmp3.q, 0);
      _wq.multiply(_qa);
    }
    if (Math.abs(this.recoil) > 1e-4) {
      _v.set(0, 0, 0.12 * this.recoil).applyQuaternion(_wq);
      _wp.add(_v);
      _qa.setFromAxisAngle(_lowAxis, this.recoil * 0.05);
      _wq.multiply(_qa);
    }
    // blend towards the sling when no hand holds it
    if (held < 0.999) {
      _v.copy(SLING.pos).multiplyScalar(sc);
      _wp.lerp(_v, 1 - held);
      _wq.slerp(SLING.quat, 1 - held);
    }
    // to world, then to root-local
    _v2.copy(_wp).applyQuaternion(_cq).add(_cp);
    _qc.copy(_cq).multiply(_wq);
    _m.compose(_v2, _qc, _one);
    _m2.copy(c.root.matrixWorld).invert().multiply(_m);
    _m2.decompose(W.position, W.quaternion, W.scale);
    W.scale.set(1, 1, 1);
    selfWorld(W);                          // the hand targets and sockets need only the weapon's own matrix

    // shield on the left forearm
    if (this.shield && hold.shieldPos) {
      _v.copy(hold.shieldPos).multiplyScalar(sc).applyQuaternion(_cq).add(_cp);
      _m.compose(_v, _cq, _one);
      _m2.copy(c.root.matrixWorld).invert().multiply(_m);
      _m2.decompose(this.shield.position, this.shield.quaternion, this.shield.scale);
      this.shield.scale.set(1, 1, 1);
      selfWorld(this.shield);
    }

    // hand targets
    const j = this.j;
    _refs.grip.copy(S.handR.pos);
    _refs.hg.copy(S.handL ? S.handL.pos : S.handR.pos);
    _refs.magwell.copy(S.magwell ? S.magwell.pos : S.handR.pos);
    if (this.ikWR > 0.001) {
      if (ue && ue.clip.ikR) sampleIK(ue.clip.ikR, ue.time, _refs, _tgt); else _tgt.copy(S.handR.pos);
      _tgt.applyMatrix4(W.matrixWorld);
      _hq.copy(_qc).multiply(S.handR.quat);
      _pole.copy(hold.poleR).applyQuaternion(_cq);
      reachShoulder(j[J.shoulderR], j[J.upperArmR], j[J.foreArmR], j[J.handR], _tgt, 1, this.ikWR);
      solveTwoBone(j[J.upperArmR], j[J.foreArmR], j[J.handR], _tgt, _pole, { flexSign: 1, endQuat: _hq, weight: this.ikWR });
      this.ikErrR = _v.setFromMatrixPosition(j[J.handR].matrixWorld).distanceTo(_tgt);
    }
    if (this.ikWL > 0.001) {
      if (this.shield && this.holdName === 'shield') {
        const SS = this.shield.userData.sockets.handL;
        _tgt.copy(SS.pos).applyMatrix4(this.shield.matrixWorld);
        this.shield.getWorldQuaternion(_hq).multiply(SS.quat);
      } else if (S.handL) {
        if (ue && ue.clip.ikL) sampleIK(ue.clip.ikL, ue.time, _refs, _tgt); else _tgt.copy(S.handL.pos);
        _tgt.applyMatrix4(W.matrixWorld);
        _hq.copy(_qc).multiply(S.handL.quat);
      } else { _tgt.copy(S.handR.pos).applyMatrix4(W.matrixWorld); _hq.copy(_qc).multiply(S.handR.quat); }
      _pole.copy(hold.poleL).applyQuaternion(_cq);
      reachShoulder(j[J.shoulderL], j[J.upperArmL], j[J.foreArmL], j[J.handL], _tgt, -1, this.ikWL);
      solveTwoBone(j[J.upperArmL], j[J.foreArmL], j[J.handL], _tgt, _pole, { flexSign: 1, endQuat: _hq, weight: this.ikWL });
      this.ikErrL = _v.setFromMatrixPosition(j[J.handL].matrixWorld).distanceTo(_tgt);
    }
    // the magazine leaves the gun with the left hand during reloads
    const mag = W.userData.magazine;
    if (mag && ue && ue.clip.ikL && (ue.clip.name.startsWith('reload') || ue.clip.name === 'magCheck')) {
      const t = ue.time;
      const out = ue.clip.name === 'magCheck' ? (t > 0.3 && t < 1.25) : (t > 0.35 && t < 1.35);
      if (!mag.userData.home) mag.userData.home = { p: mag.position.clone(), q: mag.quaternion.clone() };
      if (out) {
        // follow the left hand: place it under the left wrist, in weapon space
        _v.setFromMatrixPosition(j[J.handL].matrixWorld);
        W.worldToLocal(_v);
        mag.position.copy(_v).add(_v3.set(0, 0.02, 0));
        mag.visible = !(ue.clip.name === 'reloadEmpty' && t < 0.9) && !(ue.clip.name === 'reloadTactical' && t > 0.6 && t < 0.9);
      } else { mag.position.copy(mag.userData.home.p); mag.quaternion.copy(mag.userData.home.q); mag.visible = true; }
    } else if (mag && mag.userData.home && !mag.visible) { mag.position.copy(mag.userData.home.p); mag.visible = true; }
  }

  /** Snap both animators to start paired clips on the same clock. */
  static playPaired(a, clipA, b, clipB, opts = {}) {
    const ea = a.play(clipA, { fade: 0.1, ...opts }), eb = b.play(clipB, { fade: 0.1, ...opts });
    return [ea, eb];
  }
}

function smooth(t) { return t * t * (3 - 2 * t); }

// Clavicle protraction: when the hand target is beyond 97% of the arm's reach, swing the shoulder forward
// (and slightly up) about the chest so the arm can get there. side: +1 right, -1 left.
const _sA = new THREE.Vector3(), _sB = new THREE.Vector3(), _sC = new THREE.Vector3(), _sq = new THREE.Quaternion(), _se = new THREE.Euler();
function reachShoulder(shoulder, upper, fore, hand, target, side, weight) {
  shoulder.quaternion.set(0, 0, 0, 1);
  chainWorld(shoulder, upper, fore, hand);
  _sA.setFromMatrixPosition(upper.matrixWorld);
  _sB.setFromMatrixPosition(fore.matrixWorld);
  _sC.setFromMatrixPosition(hand.matrixWorld);
  const reach = (_sA.distanceTo(_sB) + _sB.distanceTo(_sC)) * 0.97;
  const d = _sA.distanceTo(target);
  if (d <= reach) return;
  const arm = upper.position.length() * (_sA.distanceTo(_sB) / Math.max(1e-4, fore.position.length()));
  const a = Math.min(0.8, (d - reach) / Math.max(0.05, arm)) * weight;
  _sq.setFromEuler(_se.set(0, side * a, side * a * 0.35, 'XYZ'));
  shoulder.quaternion.copy(_sq);
  chainWorld(shoulder, upper, fore, hand);
}

// Sample every track of a clip (identity for joints without one) into a pose.
export function sampleClipInto(clip, t, out) {
  const q = out.q;
  for (let i = 0; i < NJ; i++) {
    const tr = clip.tracks[i];
    if (tr) sampleTrack(tr, t, q, i * 4);
    else { q[i * 4] = 0; q[i * 4 + 1] = 0; q[i * 4 + 2] = 0; q[i * 4 + 3] = 1; }
  }
  out.rootY = clip.rootY ? sampleScalar(clip.rootY, t) : 0;
  out.rootZ = clip.rootZ ? sampleScalar(clip.rootZ, t) : 0;
  if (clip.rootRot) { sampleTrack(clip.rootRot, t, out.rot, 0); out.hasRot = true; } else { out.rot.set(IDENT); out.hasRot = false; }
}
