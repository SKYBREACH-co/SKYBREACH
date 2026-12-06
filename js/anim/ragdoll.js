// Verlet ragdoll: 15 particles with distance constraints, simulated in the character root's parent space
// (the cabin frame, where gravity is local -Y). The solved particles are mapped back onto the joint rig.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const P_NAMES = ['pelvis', 'chest', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
const PI = Object.fromEntries(P_NAMES.map((n, i) => [n, i]));
// particle -> rig joint whose world position seeds it (head/chest use offsets in the joint's frame)
const SEED = {
  pelvis: ['pelvis', [0, 0, 0]], chest: ['chest', [0, 0.14, 0]], head: ['head', [0, 0.11, 0]],
  shoulderL: ['upperArmL', [0, 0, 0]], shoulderR: ['upperArmR', [0, 0, 0]], elbowL: ['foreArmL', [0, 0, 0]], elbowR: ['foreArmR', [0, 0, 0]],
  wristL: ['handL', [0, 0, 0]], wristR: ['handR', [0, 0, 0]], hipL: ['thighL', [0, 0, 0]], hipR: ['thighR', [0, 0, 0]],
  kneeL: ['shinL', [0, 0, 0]], kneeR: ['shinR', [0, 0, 0]], ankleL: ['footL', [0, 0, 0]], ankleR: ['footR', [0, 0, 0]]
};
const RADIUS = [0.13, 0.15, 0.12, 0.07, 0.07, 0.05, 0.05, 0.05, 0.05, 0.08, 0.08, 0.06, 0.06, 0.06, 0.06];
const MASS = [12, 14, 5, 3, 3, 2, 2, 1, 1, 6, 6, 4, 4, 2, 2];
const BONES = [
  ['pelvis', 'chest'], ['chest', 'head'], ['chest', 'shoulderL'], ['chest', 'shoulderR'], ['shoulderL', 'elbowL'], ['elbowL', 'wristL'],
  ['shoulderR', 'elbowR'], ['elbowR', 'wristR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'],
  // stabilisers keep the torso box rigid and the neck stiff
  ['shoulderL', 'shoulderR'], ['hipL', 'hipR'], ['shoulderL', 'hipL'], ['shoulderR', 'hipR'], ['shoulderL', 'hipR'], ['shoulderR', 'hipL'],
  ['head', 'shoulderL'], ['head', 'shoulderR'], ['chest', 'hipL'], ['chest', 'hipR'], ['head', 'pelvis']
];
// soft limits: [a, b, minDistance] stop limbs folding through each other (elbows, knees, head to knees)
const MIN = [['shoulderL', 'wristL', 0.16], ['shoulderR', 'wristR', 0.16], ['hipL', 'ankleL', 0.3], ['hipR', 'ankleR', 0.3],
  ['kneeL', 'kneeR', 0.14], ['ankleL', 'ankleR', 0.12], ['head', 'kneeL', 0.35], ['head', 'kneeR', 0.35], ['wristL', 'chest', 0.12], ['wristR', 'chest', 0.12],
  ['elbowL', 'hipL', 0.12], ['elbowR', 'hipR', 0.12]];
// segment -> particles it moves with an impulse
const SEG_PARTICLES = {
  head: ['head'], neck: ['head', 'chest'], chest: ['chest', 'shoulderL', 'shoulderR'], belly: ['pelvis', 'chest'],
  upperArmL: ['elbowL'], upperArmR: ['elbowR'], foreArmL: ['wristL', 'elbowL'], foreArmR: ['wristR', 'elbowR'],
  thighL: ['kneeL', 'hipL'], thighR: ['kneeR', 'hipR'], shinL: ['ankleL', 'kneeL'], shinR: ['ankleR', 'kneeR']
};
// a severed segment drops the constraints to its far particle
const SEVER_DROP = { head: ['head'], upperArmL: ['elbowL', 'wristL'], upperArmR: ['elbowR', 'wristR'], foreArmL: ['wristL'], foreArmR: ['wristR'],
  thighL: ['kneeL', 'ankleL'], thighR: ['kneeR', 'ankleR'], shinL: ['ankleL'], shinR: ['ankleR'] };

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion();
const _L = Array.from({ length: 7 }, () => new THREE.Vector3());
const _bz = new THREE.Vector3();

export class Ragdoll {
  static active = [];
  static maxActive = 6;

  /**
   * Start a ragdoll from the character's current pose.
   * impulse: { dir: Vector3 (parent space), damage, part, velocity: Vector3 (parent space), floorY, collide(pos, radius) }
   */
  static fromPose(character, impulse = {}) {
    const r = new Ragdoll(character, impulse);
    Ragdoll.active.push(r);
    while (Ragdoll.active.filter((x) => !x.frozen).length > Ragdoll.maxActive) {
      const oldest = Ragdoll.active.find((x) => !x.frozen);
      oldest.freeze();
    }
    return r;
  }
  static update(dt) {
    for (let i = Ragdoll.active.length - 1; i >= 0; i--) {
      const r = Ragdoll.active[i];
      if (r.frozen) { Ragdoll.active.splice(i, 1); continue; }
      r.step(dt);
    }
  }
  static clear() { Ragdoll.active.length = 0; }

  constructor(character, imp) {
    this.c = character;
    this.root = character.root;
    this.space = this.root.parent; // simulation frame
    this.n = P_NAMES.length;
    this.pos = new Float32Array(this.n * 3);
    this.prev = new Float32Array(this.n * 3);
    this.frozen = false;
    this.t = 0;
    this.collide = imp.collide || null;
    this.floorY = imp.floorY ?? this.root.position.y;
    this.restOn = new Uint8Array(this.n);
    this.root.updateMatrixWorld(true);
    _inv.copy(this.space ? this.space.matrixWorld : _m.identity()).invert();
    const J = character.joints;
    for (let i = 0; i < this.n; i++) {
      const [jn, off] = SEED[P_NAMES[i]];
      _v.set(off[0], off[1], off[2]).applyMatrix4(J[jn].matrixWorld).applyMatrix4(_inv);
      this.pos[i * 3] = _v.x; this.pos[i * 3 + 1] = _v.y; this.pos[i * 3 + 2] = _v.z;
    }
    // rest lengths from the current pose
    const drop = new Set();
    for (const s of character.severed || []) for (const p of SEVER_DROP[s] || []) drop.add(PI[p]);
    this.dropped = drop;
    this.cons = [];
    for (const [a, b] of BONES) {
      const ia = PI[a], ib = PI[b];
      if (drop.has(ia) || drop.has(ib)) continue;
      this.cons.push([ia, ib, this.dist(ia, ib), 1]);
    }
    this.mins = MIN.map(([a, b, d]) => [PI[a], PI[b], d * (character.spec ? character.spec.scale : 1)]).filter(([a, b]) => !drop.has(a) && !drop.has(b));
    // initial velocity + impulse: dir * (150 + damage * 6) N·s spread over the chest and the hit segment (~40 kg each)
    const dt = CONFIG.DT;
    const vel = imp.velocity || _a.set(0, 0, 0);
    const dv = new Float32Array(this.n * 3);
    if (imp.dir) {
      const J0 = (150 + (imp.damage || 0) * 6) / 2 / 40;
      const mag = Math.min(J0, 6);
      const groups = [SEG_PARTICLES.chest, SEG_PARTICLES[imp.part] || SEG_PARTICLES.chest];
      for (const g of groups) for (const p of g) { const i = PI[p]; dv[i * 3] += imp.dir.x * mag; dv[i * 3 + 1] += imp.dir.y * mag; dv[i * 3 + 2] += imp.dir.z * mag; }
    }
    for (let i = 0; i < this.n; i++) {
      this.prev[i * 3] = this.pos[i * 3] - (vel.x + dv[i * 3]) * dt;
      this.prev[i * 3 + 1] = this.pos[i * 3 + 1] - (vel.y + dv[i * 3 + 1]) * dt;
      this.prev[i * 3 + 2] = this.pos[i * 3 + 2] - (vel.z + dv[i * 3 + 2]) * dt;
    }
    // freeze the root transform; the rig is driven from particle positions converted into root-local space
    this.rootInv = new THREE.Matrix4().copy(this.root.matrix).invert();
    this.scale = character.scaleRoot.scale.x;
    if (character.animator) character.animator.enabled = false;
  }

  dist(a, b) {
    const p = this.pos;
    const dx = p[a * 3] - p[b * 3], dy = p[a * 3 + 1] - p[b * 3 + 1], dz = p[a * 3 + 2] - p[b * 3 + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  step(dt) {
    if (this.frozen) return;
    this.t += dt;
    const p = this.pos, q = this.prev, n = this.n;
    const g = -9.81 * dt * dt;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      const fr = this.restOn[i] ? 0.82 : 0.995;
      const vx = (p[o] - q[o]) * fr, vy = (p[o + 1] - q[o + 1]) * 0.995, vz = (p[o + 2] - q[o + 2]) * fr;
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      p[o] += vx; p[o + 1] += vy + g; p[o + 2] += vz;
      energy += vx * vx + vy * vy + vz * vz;
    }
    for (let it = 0; it < 8; it++) {
      for (const c of this.cons) {
        const a = c[0] * 3, b = c[1] * 3;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const wa = 1 / MASS[c[0]], wb = 1 / MASS[c[1]];
        const k = ((d - c[2]) / d) / (wa + wb) * c[3];
        p[a] += dx * k * wa; p[a + 1] += dy * k * wa; p[a + 2] += dz * k * wa;
        p[b] -= dx * k * wb; p[b + 1] -= dy * k * wb; p[b + 2] -= dz * k * wb;
      }
      for (const c of this.mins) {
        const a = c[0] * 3, b = c[1] * 3;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        if (d >= c[2]) continue;
        const k = ((d - c[2]) / d) * 0.5;
        p[a] += dx * k; p[a + 1] += dy * k; p[a + 2] += dz * k;
        p[b] -= dx * k; p[b + 1] -= dy * k; p[b + 2] -= dz * k;
      }
      for (let i = 0; i < n; i++) {
        const o = i * 3, r = RADIUS[i];
        if (p[o + 1] < this.floorY + r) { p[o + 1] = this.floorY + r; this.restOn[i] = 1; } else this.restOn[i] = 0;
        if (this.collide) {
          _v.set(p[o], p[o + 1], p[o + 2]);
          if (this.collide(_v, r)) { p[o] = _v.x; p[o + 1] = _v.y; p[o + 2] = _v.z; this.restOn[i] = 1; }
        }
      }
    }
    for (const d of this.dropped) { const o = d * 3; p[o] = q[o]; p[o + 1] = q[o + 1]; p[o + 2] = q[o + 2]; }
    this.apply();
    if (this.t > 3 || (this.t > 1.2 && energy < 1e-6 * n)) this.freeze();
  }

  freeze() { this.frozen = true; if (this.onFreeze) this.onFreeze(this); }

  // particle i in root-local space (the scaleRoot's frame divides out the character scale)
  local(i, out) { return out.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]).applyMatrix4(this.rootInv).divideScalar(this.scale); }

  apply() {
    const J = this.c.joints;
    const pel = this.local(PI.pelvis, _L[0]), ch = this.local(PI.chest, _L[1]), hd = this.local(PI.head, _L[2]);
    const sL = this.local(PI.shoulderL, _L[3]), sR = this.local(PI.shoulderR, _L[4]);
    const hL = this.local(PI.hipL, _L[5]), hR = this.local(PI.hipR, _L[6]);
    // pelvis: up along pelvis->chest, right along hipL->hipR
    J.pelvis.position.copy(pel);
    basisQuat(_Y.copy(ch).sub(pel), _X.copy(hR).sub(hL), _q);
    J.pelvis.quaternion.copy(_q);
    // chest: up along chest->head, right along the shoulders; spine takes half the twist
    basisQuat(_Y.copy(hd).sub(ch), _X.copy(sR).sub(sL), _q2);
    _wq.copy(_q).invert().multiply(_q2); // chest relative to pelvis
    _pq.identity().slerp(_wq, 0.5);
    J.spine.quaternion.copy(_pq);
    J.chest.quaternion.copy(_pq);
    J.neck.quaternion.identity();
    J.head.quaternion.identity();
    J.shoulderL.quaternion.identity(); J.shoulderR.quaternion.identity();
    this.c.root.updateMatrixWorld(true);
    // limbs: aim each segment at its child particle, hinge plane from the grandchild
    this.limb(J.upperArmL, J.foreArmL, PI.elbowL, PI.wristL, 1);
    this.limb(J.upperArmR, J.foreArmR, PI.elbowR, PI.wristR, 1);
    this.limb(J.thighL, J.shinL, PI.kneeL, PI.ankleL, -1);
    this.limb(J.thighR, J.shinR, PI.kneeR, PI.ankleR, -1);
  }

  limb(upper, lower, iMid, iEnd, flexSign) {
    _a.setFromMatrixPosition(upper.matrixWorld);
    _b.set(this.pos[iMid * 3], this.pos[iMid * 3 + 1], this.pos[iMid * 3 + 2]);
    _c.set(this.pos[iEnd * 3], this.pos[iEnd * 3 + 1], this.pos[iEnd * 3 + 2]);
    if (this.space) { _b.applyMatrix4(this.space.matrixWorld); _c.applyMatrix4(this.space.matrixWorld); }
    const e = _Y.copy(_b).sub(_a);
    if (e.lengthSq() < 1e-8) return;
    e.normalize();
    const f = _Z.copy(_c).sub(_b).normalize();
    const perp = _v.copy(f).addScaledVector(e, -e.dot(f));
    if (perp.lengthSq() < 1e-8) { upper.parent.getWorldQuaternion(_pq); perp.set(0, 0, -flexSign).applyQuaternion(_pq); perp.addScaledVector(e, -e.dot(perp)); }
    perp.normalize();
    const bend = Math.acos(Math.max(-1, Math.min(1, e.dot(f))));
    // basis: Y = -e, Z = -flexSign * perp
    const Y = e.negate();
    const Z = perp.multiplyScalar(-flexSign);
    _X.crossVectors(Y, Z).normalize();
    Z.crossVectors(_X, Y).normalize();
    _m.makeBasis(_X, Y, Z);
    _wq.setFromRotationMatrix(_m);
    upper.parent.getWorldQuaternion(_pq);
    upper.quaternion.copy(_pq.invert().multiply(_wq));
    lower.quaternion.setFromAxisAngle(_xAxis, flexSign * bend);
    upper.updateMatrixWorld(true);
  }
}
const _xAxis = new THREE.Vector3(1, 0, 0);

// quaternion for a frame with the given up (Y) and right (X) directions; Z = X × Y (backwards, as the rig faces -Z)
function basisQuat(up, right, out) {
  up.normalize();
  right.addScaledVector(up, -right.dot(up));
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  right.normalize();
  _bz.crossVectors(right, up);
  _m.makeBasis(right, up, _bz);
  return out.setFromRotationMatrix(_m);
}

export { P_NAMES };
