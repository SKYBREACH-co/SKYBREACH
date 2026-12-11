// The human joint rig every character shares: joint names, the hierarchy and the bind pose (standing, facing -Z,
// arms hanging, every joint rotation 0). Kept apart from characters.js so body and crowd builders can use it too.
export const JOINTS = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL',
  'shoulderR', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
export const JOINT_INDEX = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
export const PARENT = { pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', shoulderL: 'chest', upperArmL: 'shoulderL',
  foreArmL: 'upperArmL', handL: 'foreArmL', shoulderR: 'chest', upperArmR: 'shoulderR', foreArmR: 'upperArmR', handR: 'foreArmR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR' };
export const BIND = { // local offsets from the parent joint (metres, 1.80 m operator)
  pelvis: [0, 0.92, 0], spine: [0, 0.10, 0], chest: [0, 0.20, 0], neck: [0, 0.26, 0], head: [0, 0.08, 0],
  shoulderL: [-0.08, 0.22, 0], upperArmL: [-0.13, 0, 0], foreArmL: [0, -0.30, 0], handL: [0, -0.27, 0],
  shoulderR: [0.08, 0.22, 0], upperArmR: [0.13, 0, 0], foreArmR: [0, -0.30, 0], handR: [0, -0.27, 0],
  thighL: [-0.10, 0, 0], shinL: [0, -0.45, 0], footL: [0, -0.43, 0],
  thighR: [0.10, 0, 0], shinR: [0, -0.45, 0], footR: [0, -0.43, 0]
};
export const LIMB_LEN = { upperArm: 0.30, foreArm: 0.27, thigh: 0.45, shin: 0.43 };
/** Bind-pose joint positions in character space (scale 1, root at the origin). */
export const BIND_WORLD = (() => {
  const out = {};
  for (const n of JOINTS) {
    const p = PARENT[n] ? out[PARENT[n]] : [0, 0, 0], b = BIND[n];
    out[n] = [p[0] + b[0], p[1] + b[1], p[2] + b[2]];
  }
  return out;
})();
