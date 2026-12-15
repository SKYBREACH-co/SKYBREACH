// Camera rig: one PerspectiveCamera driven by modes (orbit, debug fly, follow, first person, cinematic).
// Poses are computed in an optional parent space (the airliner or the transport) and converted to world.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';
import { clamp, damp, dampAngle, noise, DEG } from './utils.js';

const C = CONFIG.camera;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _m = new THREE.Matrix4();

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'orbit';
    this.space = null;              // Object3D whose local frame the pose is expressed in
    this.yaw = 0; this.pitch = 0;   // radians, player-controlled look
    this.pitchLimits = C.TP_PITCH;
    this.lookMult = 1;
    this.lookEnabled = true;
    this.localPos = new THREE.Vector3(0, 5, 20);
    this.localQuat = new THREE.Quaternion();
    this.smoothPos = new THREE.Vector3();
    this.target = new THREE.Vector3();      // follow / orbit target (in space)
    this.prevTarget = new THREE.Vector3();
    this.dist = 4; this.up = 1.6; this.side = 0;
    this.heading = 0;                       // body heading for auto-centre
    this.autoCentre = true;
    this.fov = C.FP_FOV; this.fovTarget = C.FP_FOV;
    this.roll = 0; this.rollTarget = 0;
    this.trauma = 0;
    this.shakeAmp = 1;
    this.handheld = 0;
    this.orbitAngle = 0;
    this.orbitR = C.MENU_ORBIT_R;
    this.orbitH = 12;
    this.bounds = null;                     // {min: Vector3, max: Vector3} in space, for follow collision
    this.cine = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, roll: 0 };
    this.blend = null;                      // {from pos/quat (world), t, dur}
    this.fromPos = new THREE.Vector3(); this.fromQuat = new THREE.Quaternion();
    this.lastWorldPos = new THREE.Vector3(); this.lastWorldQuat = new THREE.Quaternion();
    this.firstFollow = true;
    this.offsetLocal = new THREE.Vector3(); // extra offset (lean etc.) for first person
    this.bob = new THREE.Vector3();
    this.kickPitch = 0; this.kickYaw = 0;    // recoil offsets (radians) added to the first-person view
  }

  setMode(mode, opts = {}) {
    if (opts.blend) {
      this.fromPos.copy(this.lastWorldPos); this.fromQuat.copy(this.lastWorldQuat);
      this.blend = { t: 0, dur: opts.blend };
    } else this.blend = null;
    this.mode = mode;
    if (opts.space !== undefined) this.space = opts.space;
    if (opts.dist !== undefined) this.dist = opts.dist;
    if (opts.up !== undefined) this.up = opts.up;
    if (opts.side !== undefined) this.side = opts.side;
    if (opts.yaw !== undefined) this.yaw = opts.yaw;
    if (opts.pitch !== undefined) this.pitch = opts.pitch;
    if (opts.fov !== undefined) { this.fovTarget = opts.fov; if (!opts.blend) this.fov = opts.fov; }
    if (opts.bounds !== undefined) this.bounds = opts.bounds;
    if (opts.autoCentre !== undefined) this.autoCentre = opts.autoCentre;
    this.pitchLimits = mode === 'first' ? C.FP_PITCH : C.TP_PITCH;
    if (opts.pitchLimits) this.pitchLimits = opts.pitchLimits;
    this.firstFollow = true;
  }

  addTrauma(a) { this.trauma = clamp(this.trauma + a, 0, 1); }

  // Fixed step: consume look input.
  step(dt) {
    const realDt = CONFIG.DT;
    if (this.mode === 'debug') { this.stepDebug(realDt); return; }
    if (this.lookEnabled && (this.mode === 'follow' || this.mode === 'first')) {
      const look = G.input.updateLook(realDt, this.lookMult);
      this.yaw -= look.yaw * DEG;
      this.pitch += look.pitch * DEG;
      this.pitch = clamp(this.pitch, this.pitchLimits[0] * DEG, this.pitchLimits[1] * DEG);
      if (this.mode === 'follow' && this.autoCentre && G.realTime - G.input.lastLookTime > C.AUTO_CENTRE_DELAY && this.moving) {
        const diff = Math.atan2(Math.sin(this.heading - this.yaw), Math.cos(this.heading - this.yaw));
        const maxStep = C.AUTO_CENTRE_RATE * DEG * realDt;
        this.yaw += clamp(diff, -maxStep, maxStep);
      }
    } else if (this.mode !== 'cine') G.input.updateLook(realDt, 0);
    this.trauma = Math.max(0, this.trauma - realDt * 0.9);
  }

  stepDebug(dt) {
    const look = G.input.updateLook(dt, 1);
    this.yaw -= look.yaw * DEG;
    this.pitch = clamp(this.pitch + look.pitch * DEG, -89 * DEG, 89 * DEG);
    const mv = G.input.axis('move');
    const speed = G.input.held('run') ? 60 : 12;
    _e.set(this.pitch, this.yaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    _v.set(mv.x, 0, -mv.y).applyQuaternion(_q).multiplyScalar(speed * dt);
    if (G.input.held('fire')) _v.y += speed * dt;
    if (G.input.held('crouch')) _v.y -= speed * dt;
    this.localPos.add(_v);
  }

  // Per render frame: build the final pose.
  frame(realDt) {
    const cam = this.camera;
    const t = G.realTime;
    switch (this.mode) {
      case 'orbit': {
        this.orbitAngle += C.MENU_ORBIT_RATE * realDt;
        const a = this.orbitAngle;
        this.localPos.set(this.target.x + Math.sin(a) * this.orbitR, this.target.y + this.orbitH + Math.sin(a * 0.7) * 4, this.target.z + Math.cos(a) * this.orbitR);
        lookAtQuat(this.localPos, this.target, this.localQuat, 0);
        break;
      }
      case 'debug': {
        _e.set(this.pitch, this.yaw, 0, 'YXZ');
        this.localQuat.setFromEuler(_e);
        break;
      }
      case 'follow': {
        // Orbit around the target at dist, with yaw/pitch, plus up offset.
        _e.set(this.pitch, this.yaw, 0, 'YXZ');
        _q.setFromEuler(_e);
        _v.set(this.side, 0, this.dist).applyQuaternion(_q);
        _v2.copy(this.target); _v2.y += this.up;
        _v3.copy(_v2).add(_v);
        if (this.bounds) _v3.clamp(this.bounds.min, this.bounds.max);
        if (this.firstFollow) { this.smoothPos.copy(_v3); this.firstFollow = false; }
        else this.smoothPos.x = damp(this.smoothPos.x, _v3.x, 18, realDt), this.smoothPos.y = damp(this.smoothPos.y, _v3.y, 18, realDt), this.smoothPos.z = damp(this.smoothPos.z, _v3.z, 18, realDt);
        this.localPos.copy(this.smoothPos);
        // look past the pivot along the aim so the crosshair sits on the aim line (recoil kicks the aim, not the camera)
        if (this.kickPitch || this.kickYaw) { _e.set(this.pitch + this.kickPitch, this.yaw + this.kickYaw, 0, 'YXZ'); _q.setFromEuler(_e); }
        _v3.set(0, 0, -30).applyQuaternion(_q).add(_v2);
        lookAtQuat(this.localPos, _v3, this.localQuat, this.roll);
        break;
      }
      case 'first': {
        _e.set(this.pitch + this.kickPitch, this.yaw + this.kickYaw, this.roll, 'YXZ');
        this.localQuat.setFromEuler(_e);
        // the head bob follows the camera-shake setting (off with the shake for those who need a still view)
        this.localPos.copy(this.target).add(this.offsetLocal).addScaledVector(this.bob, G.settings.shake !== undefined ? G.settings.shake : 1);
        break;
      }
      case 'cine': {
        this.localPos.copy(this.cine.pos);
        lookAtQuat(this.cine.pos, this.cine.look, this.localQuat, this.cine.roll);
        this.fovTarget = this.cine.fov;
        this.fov = this.cine.fov;
        break;
      }
      default: break;
    }

    this.roll = damp(this.roll, this.rollTarget, 8, realDt);
    this.fov = damp(this.fov, this.fovTarget, 6, realDt);

    // To world
    if (this.space) {
      this.space.updateWorldMatrix(true, false);
      _v.copy(this.localPos).applyMatrix4(this.space.matrixWorld);
      this.space.getWorldQuaternion(_q2);
      _q.copy(_q2).multiply(this.localQuat);
    } else { _v.copy(this.localPos); _q.copy(this.localQuat); }

    // Shake: offset = trauma^2 * noise, plus optional handheld drift.
    const shake = (G.settings.shake !== undefined ? G.settings.shake : 1) * this.shakeAmp;
    const tr = this.trauma * this.trauma * shake;
    const hh = this.handheld * shake;
    if (tr > 0.0001 || hh > 0.0001) {
      const s = t * 28, h = t * 0.9;
      _e.set(
        (noise.noise2(s, 1.3) * tr * 3 + noise.noise2(h, 7.1) * hh * 0.8) * DEG,
        (noise.noise2(s, 4.7) * tr * 3 + noise.noise2(h, 3.3) * hh * 0.8) * DEG,
        (noise.noise2(s, 9.1) * tr * 2.5 + noise.noise2(h, 5.5) * hh * 0.5) * DEG, 'YXZ');
      _q2.setFromEuler(_e);
      _q.multiply(_q2);
      _v.x += noise.noise2(s, 11.2) * tr * 0.08;
      _v.y += noise.noise2(s, 13.9) * tr * 0.08;
    }

    if (this.blend) {
      this.blend.t += realDt;
      const k = clamp(this.blend.t / this.blend.dur, 0, 1);
      const e = k * k * (3 - 2 * k);
      _v.lerpVectors(this.fromPos, _v, e);
      _q2.copy(this.fromQuat).slerp(_q, e);
      _q.copy(_q2);
      if (k >= 1) this.blend = null;
    }

    cam.position.copy(_v);
    cam.quaternion.copy(_q);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    this.lastWorldPos.copy(_v);
    this.lastWorldQuat.copy(_q);
  }

  // Direction the player is looking (recoil included), in the rig's space.
  lookDir(out) {
    _e.set(this.pitch + this.kickPitch, this.yaw + this.kickYaw, 0, 'YXZ');
    return out.set(0, 0, -1).applyEuler(_e);
  }
  // Camera world forward
  worldDir(out) { return out.set(0, 0, -1).applyQuaternion(this.camera.quaternion); }
}

// Quaternion looking from 'from' to 'to' (-Z forward), with roll, up +Y.
export function lookAtQuat(from, to, out, roll) {
  _m.lookAt(from, to, THREE.Object3D.DEFAULT_UP);
  out.setFromRotationMatrix(_m);
  if (roll) { _q2.setFromAxisAngle(_v3.set(0, 0, 1), roll); out.multiply(_q2); }
  return out;
}
