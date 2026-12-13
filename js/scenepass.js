// SKYBREACH: the once-a-frame world-matrix pass, in place of three's scene.updateMatrixWorld().
//
// three recomputes every object's world matrix every frame, whether or not anything moved. scenePass recomputes
// only what changed. Each object remembers the position, rotation and scale it was last composed from, and is
// recomposed only when those differ (updateMatrix, which every explicit matrix update in three and in game code goes
// through, forgets them if it composes from anything else), when it was added to a parent since (three moves objects
// only through remove), or when an ancestor was recomputed: then the whole subtree below is recomputed, as in three.
// Objects with matrixAutoUpdate off follow three's matrixWorldNeedsUpdate. Objects with their own updateMatrixWorld
// (cameras, skinned meshes, audio) get that method, as in three's own pass.
//
// Hidden subtrees that opt in (lazyMatrices) are skipped while hidden and caught up in full the first frame they are
// drawn again. Explicit updateMatrixWorld calls from game code are never skipped.
import * as THREE from 'three';

const PASS = { on: false };
const O3D = THREE.Object3D.prototype, BASE_UMW = O3D.updateMatrixWorld, BASE_UM = O3D.updateMatrix, BASE_REMOVE = O3D.remove;

O3D.updateMatrix = function () {
  // composed from a transform other than the one the pass remembers: the pass must compose it again
  const c = this._mc;
  if (c !== undefined && !same(c, this)) c[0] = NaN;
  BASE_UM.call(this);
};
function same(c, o) {
  const p = o.position, q = o.quaternion, s = o.scale;
  return c[0] === p.x && c[1] === p.y && c[2] === p.z && c[3] === q._x && c[4] === q._y && c[5] === q._z && c[6] === q._w &&
    c[7] === s.x && c[8] === s.y && c[9] === s.z;
}
O3D.remove = function (object) {
  for (let i = 0; i < arguments.length; i++) { const o = arguments[i]; if (o && o.isObject3D) o._mp = undefined; }
  return BASE_REMOVE.apply(this, arguments);
};

/** Opts a subtree out of the frame's matrix pass while it is hidden (see above). Returns the object. */
export function lazyMatrices(obj) {
  if (obj._lazy) return obj;
  obj._lazy = true;
  obj._lazyStale = false;
  obj.updateMatrixWorld = function (force) {
    if (PASS.on && !this.visible) { this._lazyStale = true; return; }
    if (this._lazyStale) { this._lazyStale = false; force = true; }
    BASE_UMW.call(this, force);
  };
  return obj;
}

function passNode(o, force) {
  const parent = o.parent;
  if (force) {
    // an ancestor moved: recompute, as three would (and forget the remembered transform rather than copy it)
    if (o.matrixAutoUpdate) {
      o.matrix.compose(o.position, o.quaternion, o.scale);
      const c = o._mc;
      if (c !== undefined) c[0] = NaN;
    }
  } else {
    if (o.matrixAutoUpdate) {
      let c = o._mc;
      if (c === undefined) { c = o._mc = new Float64Array(10); c[0] = NaN; }
      if (!same(c, o)) {
        const p = o.position, q = o.quaternion, s = o.scale;
        c[0] = p.x; c[1] = p.y; c[2] = p.z; c[3] = q._x; c[4] = q._y; c[5] = q._z; c[6] = q._w; c[7] = s.x; c[8] = s.y; c[9] = s.z;
        o.matrix.compose(p, q, s);
        force = true;
      }
    } else if (o.matrixWorldNeedsUpdate) force = true;
    if (o._mp !== parent) force = true;
  }
  if (force) {
    if (parent === null) o.matrixWorld.copy(o.matrix); else o.matrixWorld.multiplyMatrices(parent.matrixWorld, o.matrix);
    o.matrixWorldNeedsUpdate = false;
    o._mp = parent;
  }
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) {
    const k = ch[i];
    if (k.matrixWorldAutoUpdate !== true && force !== true) continue;
    if (k.updateMatrixWorld === BASE_UMW) { passNode(k, force); continue; }
    if (k._lazy === true) {
      if (!k.visible) { k._lazyStale = true; continue; }
      if (k._lazyStale) { k._lazyStale = false; passNode(k, true); } else passNode(k, force);
      continue;
    }
    k.updateMatrixWorld(force);
  }
}

/** The frame's world-matrix pass over a scene: the same matrices as scene.updateMatrixWorld(). */
export function scenePass(scene) {
  PASS.on = true;
  passNode(scene, false);
  PASS.on = false;
}
