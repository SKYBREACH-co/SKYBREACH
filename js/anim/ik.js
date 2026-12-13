// Two-bone IK (law of cosines) for hanging limbs, and the weapon holds from the spec.
// Limbs hang along local -Y. Arms flex the middle joint about +X (forearm swings towards the upper arm's -Z);
// legs flex about -X (shin swings towards +Z). flexSign selects which.
import * as THREE from 'three';

const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _T = new THREE.Vector3();
const _n = new THREE.Vector3(), _u = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _pq = new THREE.Quaternion(), _wa = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _tmp = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);

/**
 * Solve a two-bone chain so joint c lands on target.
 * a, b, c: Object3D joints (root of chain, middle, end). target: world-space Vector3. pole: world-space direction the middle joint should bulge towards.
 * opts: { flexSign: +1 arms / -1 legs, endQuat: desired world quaternion for c, weight: 0..1 blend with the current pose }
 * World matrices of a, b, c must be current. Returns true if the target was reachable.
 */
export function solveTwoBone(a, b, c, target, pole, opts = {}) {
  const flexSign = opts.flexSign ?? 1;
  const weight = opts.weight ?? 1;
  if (weight <= 0.0001) return false;
  _A.setFromMatrixPosition(a.matrixWorld);
  _B.setFromMatrixPosition(b.matrixWorld);
  _C.setFromMatrixPosition(c.matrixWorld);
  const L1 = _A.distanceTo(_B), L2 = _B.distanceTo(_C);
  if (L1 < 1e-5 || L2 < 1e-5) return false;
  _T.copy(target).sub(_A);
  let d = _T.length();
  const reachable = d <= L1 + L2;
  const dMin = Math.abs(L1 - L2) + 1e-3, dMax = L1 + L2 - 1e-4;
  if (d < 1e-6) _T.set(0, -1, 0), d = dMin;
  _n.copy(_T).normalize();
  d = Math.min(dMax, Math.max(dMin, d));
  // pole direction perpendicular to the chain axis
  _u.copy(pole).addScaledVector(_n, -pole.dot(_n));
  if (_u.lengthSq() < 1e-8) { _u.set(0, 0, -1).applyQuaternion(a.parent.getWorldQuaternion(_pq)); _u.addScaledVector(_n, -_u.dot(_n)); }
  _u.normalize();
  const cosA = Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  _e.copy(_n).multiplyScalar(cosA).addScaledVector(_u, sinA); // upper segment direction
  // lower segment direction: from the elbow to the clamped target
  _f.copy(_n).multiplyScalar(d).addScaledVector(_e, -L1).normalize();
  _p.copy(_f).addScaledVector(_e, -_e.dot(_f));
  if (_p.lengthSq() < 1e-8) _p.copy(_u).negate();
  _p.normalize();
  _Y.copy(_e).negate();
  _Z.copy(_p).multiplyScalar(-flexSign);
  _X.crossVectors(_Y, _Z).normalize();
  _Z.crossVectors(_X, _Y).normalize();
  _m.makeBasis(_X, _Y, _Z);
  _wa.setFromRotationMatrix(_m);
  a.parent.getWorldQuaternion(_pq);
  _qa.copy(_pq).invert().multiply(_wa);
  const bend = Math.acos(Math.min(1, Math.max(-1, _e.dot(_f))));
  _qb.setFromAxisAngle(_xAxis, flexSign * bend);
  if (weight >= 0.999) { a.quaternion.copy(_qa); b.quaternion.copy(_qb); }
  else { a.quaternion.slerp(_qa, weight); b.quaternion.slerp(_qb, weight); }
  if (opts.endQuat) {
    // c's parent world rotation = parent(a) * a * b
    _tmp.copy(_pq).multiply(a.quaternion).multiply(b.quaternion).invert();
    _qc.copy(_tmp).multiply(opts.endQuat);
    if (weight >= 0.999) c.quaternion.copy(_qc); else c.quaternion.slerp(_qc, weight);
  }
  // the chain's own world matrices (its meshes and gear are only drawn: the scene's matrix pass updates them)
  chainWorld(a, b, c);
  return reachable;
}

/** One object's world matrix from its parent's (which must be current), its children left to the scene's pass. */
export function selfWorld(o) { o.updateMatrix(); o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); }
/** World matrices of a parent-to-child chain of joints (two to four), from the first one's parent. */
export function chainWorld(a, b, c, d) { selfWorld(a); selfWorld(b); if (c) selfWorld(c); if (d) selfWorld(d); }

// ---------------------------------------------------------------- Weapon holds (chest space: +X right, +Y up, -Z forward)
export const HOLDS = {
  rifle: { R: [0.12, 0.10, -0.28], L: [0.02, 0.13, -0.58], poleR: [0.4, -1, 0.2], poleL: [-0.4, -1, 0] },
  pistol: { R: [0.05, 0.08, -0.40], L: [0.02, 0.06, -0.38], poleR: [0.3, -1, 0], poleL: [-0.3, -1, 0] },
  // Pointman: one-handed pistol over the shield's right edge, the shield on the left forearm
  shield: { R: [0.13, 0.12, -0.44], L: null, poleR: [0.3, -1, 0], poleL: [-0.6, -1, 0.2], shieldPos: [-0.08, -0.08, -0.4] },
  // Grapple launcher and lance are held like the rifle
  launcher: { R: [0.12, 0.08, -0.3], L: [0.02, 0.1, -0.5], poleR: [0.4, -1, 0.2], poleL: [-0.4, -1, 0] }
};
export const LOW_READY = -35 * Math.PI / 180;
// Slung: across the chest, muzzle down and to the left
export const SLING = { pos: new THREE.Vector3(0.05, -0.02, -0.25), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.15, 0.0, 0.75, 'ZXY')) };

const HOLD_CACHE = new Map();
/**
 * Weapon placement for a hold, in chest space: { pos, quat, yaw, pitch, poleR, poleL }.
 * The weapon origin is placed so the right wrist socket lands on R, oriented so the left wrist socket points at L.
 * yaw/pitch are the weapon's angles off chest-forward (the animator turns the torso by the opposite to aim it).
 */
export function holdTransform(weapon, holdName) {
  const kind = weapon.userData.kind;
  const key = kind + ':' + holdName;
  let h = HOLD_CACHE.get(key);
  if (h) return h;
  const H = HOLDS[holdName] || HOLDS.rifle;
  const S = weapon.userData.sockets;
  const R = new THREE.Vector3(...H.R);
  const quat = new THREE.Quaternion();
  if (H.L && S.handL) {
    const dW = S.handL.pos.clone().sub(S.handR.pos).normalize();
    const dC = new THREE.Vector3(...H.L).sub(R).normalize();
    quat.setFromUnitVectors(dW, dC);
  }
  const pos = R.clone().sub(S.handR.pos.clone().applyQuaternion(quat));
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
  h = {
    pos, quat, R,
    yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(Math.max(-1, Math.min(1, f.y))),
    poleR: new THREE.Vector3(...H.poleR).normalize(), poleL: new THREE.Vector3(...H.poleL).normalize(),
    shieldPos: H.shieldPos ? new THREE.Vector3(...H.shieldPos) : null
  };
  HOLD_CACHE.set(key, h);
  return h;
}
