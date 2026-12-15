// The skinned soldier: "Rigged and Textured Mid-Poly Soldier" by DenisAlbu (CC BY-SA 4.0, adapted: see assets/soldier/).
// The game keeps animating its own joint rig (hitboxes, IK, ragdolls and gore all live there); this module puts a
// skinned body on top of it. Once, at load, the soldier's rest pose is calibrated against the rig's bind pose (arms
// down, fingers closed round a grip, limbs re-lengthened to the rig's). Every frame each mapped bone takes its joint's
// rotation, and a few bones (hips, neck, shoulders, hips sockets) are pinned to their joints so hands meet the weapon
// and the head sits in its hitbox. If the files cannot be loaded the game falls back to the built-in characters.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CabinLight } from './cabinlight.js';
import { lazyMatrices } from '../scenepass.js';

const DIR = 'assets/soldier/';
const K = 1.045;                       // the soldier is 1.72 m; the rig is 1.80 m
const LOOKS = {                        // atlas and which parts each look wears
  operator: { atlas: 'operator', parts: ['core', 'helmet'] },
  mercer: { atlas: 'operator', parts: ['core', 'hair'] },
  hijacker: { atlas: 'hijacker', parts: ['core'] },
  voss: { atlas: 'voss', parts: ['core', 'hair'] }
};
// rig joint -> soldier bone
const MAP = { pelvis: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head',
  shoulderL: 'LeftShoulder', upperArmL: 'LeftArm', foreArmL: 'LeftForeArm', handL: 'LeftHand',
  shoulderR: 'RightShoulder', upperArmR: 'RightArm', foreArmR: 'RightForeArm', handR: 'RightHand',
  thighL: 'LeftUpLeg', shinL: 'LeftLeg', footL: 'LeftFoot', thighR: 'RightUpLeg', shinR: 'RightLeg', footR: 'RightFoot' };
const JOINT_OF = Object.fromEntries(Object.entries(MAP).map(([j, b]) => [b, j]));
// bones held at their joint's position every frame (the rest hang off their parents)
const PIN = new Set(['Hips', 'Neck', 'LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg']);
// bones whose positions are reset to the rig's at calibration, so the arms are the rig's length
const RELENGTH = ['LeftForeArm', 'LeftHand', 'RightForeArm', 'RightHand'];
// the finger curl round a grip (degrees per phalanx); the trigger finger stays straighter
const CURL = { Index: [22, 28, 18], Middle: [52, 62, 42], Ring: [56, 64, 44], Pinky: [60, 64, 44], Thumb: [10, 22, 18] };

let SOLDIER = null;     // { scene, mats, order, offQ, pinOff, scl, parQ, parP, calibrated }

/** Load the model and its atlases. Resolves true when the soldier is ready, false to fall back (never rejects). */
export async function loadSoldier(timeoutMs = 20000) {
  if (SOLDIER) return true;
  if (new URLSearchParams(location.search).has('nosoldier')) return false;   // the built-in characters (testing, comparison)
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const tl = new THREE.TextureLoader();
    const tex = (name, srgb) => tl.loadAsync(DIR + name).then((t) => {
      t.flipY = false;                 // glTF UV convention
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    });
    // the simplified triangle lists for distance (optional: without them every body draws in full)
    const lodFile = fetch(DIR + 'soldier_lod.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    const work = Promise.all([loader.loadAsync(DIR + 'soldier.glb'), tex('soldier_operator.webp', true), tex('soldier_hijacker.webp', true),
      tex('soldier_voss.webp', true), tex('soldier_normal.webp', false), lodFile]);
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('soldier model timed out')), timeoutMs));
    const [gltf, op, hj, vo, nrm, lodBuf] = await Promise.race([work, timeout]);
    const mat = (map) => CabinLight.patch(new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.82, metalness: 0.04, alphaTest: 0.5, envMapIntensity: 0.45 }));
    SOLDIER = { scene: gltf.scene, mats: { operator: mat(op), hijacker: mat(hj), voss: mat(vo) }, calibrated: false, lods: null };
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; } });
    if (lodBuf) {
      try { SOLDIER.lods = buildLods(gltf.scene, lodBuf); } catch (e) { console.warn('Soldier LODs not used:', e && e.message); }
    }
    return true;
  } catch (e) {
    console.warn('Soldier model not loaded, using the built-in characters:', e && e.message);
    SOLDIER = null;
    return false;
  }
}
/**
 * soldier_lod.bin: a little-endian uint32 header length, a JSON header ({ part: [index counts per level] }), then each
 * part's levels as uint16 triangle lists into the part's own vertices (meshoptimizer's simplifier, about a third and
 * an eighth of the triangles). Each level is a geometry sharing the full one's vertex buffers, skin weights and jaw
 * morph: only the index list differs, so swapping levels costs nothing and needs no new shader.
 */
function buildLods(scene, buf) {
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  let off = 4 + n;
  const lists = {};
  for (const name in head) lists[name] = head[name].map((c) => { const a = new Uint16Array(buf, off, c); off += c * 2; return a; });
  if (off !== buf.byteLength) throw new Error('LOD file length');
  const lods = {};
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || !lists[o.name]) return;
    const g0 = o.geometry, count = g0.attributes.position.count;
    lods[o.name] = [g0, ...lists[o.name].map((ix) => {
      for (let i = 0; i < ix.length; i++) if (ix[i] >= count) throw new Error('LOD index out of range');
      const g = new THREE.BufferGeometry();
      for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]);
      g.morphAttributes = g0.morphAttributes;
      g.morphTargetsRelative = g0.morphTargetsRelative;
      g.setIndex(new THREE.BufferAttribute(ix, 1));
      g.boundingBox = g0.boundingBox; g.boundingSphere = g0.boundingSphere;
      return g;
    })];
  });
  return lods;
}
/** Distances (m, at the normal field of view) beyond which a body draws its simpler levels; render.js sets the scale. */
export const SKIN_LOD = { near: 9, far: 22, scale: 1 };

export function soldierReady() { return !!SOLDIER; }
export function hasLook(kind) { return !!SOLDIER && !!LOOKS[kind]; }

// ---------------------------------------------------------------- calibration (once, against the first rig)
const _v = new THREE.Vector3(), _v3 = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

function bonesByName(root) { const m = {}; root.traverse((o) => { if (o.isBone) m[o.name] = o; }); return m; }
/** Turn a bone in world space by q (its children follow). */
function turnWorld(bone, q) {
  bone.updateWorldMatrix(true, false);
  const wq = bone.getWorldQuaternion(new THREE.Quaternion());
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(pq.invert().multiply(q.clone().multiply(wq)));
  bone.updateMatrixWorld(true);
}
function dirTo(bone, child, out) { return out.subVectors(child.getWorldPosition(_v3), bone.getWorldPosition(out.clone())).normalize(); }
function setWorldPos(bone, p) { bone.parent.updateWorldMatrix(true, false); bone.position.copy(bone.parent.worldToLocal(p.clone())); bone.updateMatrixWorld(true); }

/** rigBind: joint name -> bind position in the scale-root's space (from the first character built). */
function calibrate(rigBind) {
  const S = SOLDIER, sroot = new THREE.Group(), holder = new THREE.Group();
  holder.rotation.y = Math.PI; holder.scale.setScalar(K);
  sroot.add(holder); holder.add(S.scene);
  sroot.updateMatrixWorld(true);
  const B = bonesByName(S.scene);
  // fingers round a grip, while the hands are still palm-down in the T-pose
  for (const side of ['Left', 'Right']) {
    for (const f in CURL) {
      for (let i = 1; i <= 3; i++) {
        const b = B[side + 'Hand' + f + i], c = B[side + 'Hand' + f + (i + 1)];
        if (!b || !c) continue;
        const d = dirTo(b, c, new THREE.Vector3());
        const axis = new THREE.Vector3().crossVectors(d, DOWN);
        if (axis.lengthSq() < 1e-6) continue;
        turnWorld(b, new THREE.Quaternion().setFromAxisAngle(axis.normalize(), CURL[f][i - 1] * Math.PI / 180));
      }
    }
    // arms down by the sides, palms in (the rig's bind pose)
    const chain = [[side + 'Arm', side + 'ForeArm'], [side + 'ForeArm', side + 'Hand'], [side + 'Hand', side + 'HandMiddle1']];
    for (const [a, b] of chain) turnWorld(B[a], new THREE.Quaternion().setFromUnitVectors(dirTo(B[a], B[b], new THREE.Vector3()), DOWN));
    // straight legs
    for (const [a, b] of [[side + 'UpLeg', side + 'Leg'], [side + 'Leg', side + 'Foot']]) turnWorld(B[a], new THREE.Quaternion().setFromUnitVectors(dirTo(B[a], B[b], new THREE.Vector3()), DOWN));
  }
  // the rig's proportions where it matters: shoulder sockets and arm lengths
  for (const n of ['LeftArm', 'RightArm', ...RELENGTH]) setWorldPos(B[n], rigBind[JOINT_OF[n]]);
  sroot.updateMatrixWorld(true);
  // the bones we drive, parents first: mapped bones and anything between them
  const order = [];
  const want = new Set(Object.values(MAP));
  const walk = (b, parentIdx) => {
    const needed = want.has(b.name) || b.children.some((c) => c.isBone && subtreeHas(c, want));
    if (!needed) return;
    const i = order.length;
    order.push({ name: b.name, parent: parentIdx });
    for (const c of b.children) if (c.isBone) walk(c, i);
  };
  walk(B.Hips, -1);
  S.order = order;
  S.offQ = {}; S.pinOff = {}; S.scl = {};
  for (const o of order) {
    const b = B[o.name];
    S.scl[o.name] = b.getWorldScale(_v).x;
    if (want.has(o.name)) S.offQ[o.name] = b.getWorldQuaternion(new THREE.Quaternion());
    if (PIN.has(o.name)) S.pinOff[o.name] = b.getWorldPosition(new THREE.Vector3()).sub(rigBind[JOINT_OF[o.name]]);
  }
  S.parQ = B.Hips.parent.getWorldQuaternion(new THREE.Quaternion());
  S.parP = B.Hips.parent.getWorldPosition(new THREE.Vector3());
  S.parS = B.Hips.parent.getWorldScale(new THREE.Vector3()).x;
  holder.remove(S.scene);
  S.calibrated = true;
}
function subtreeHas(b, names) { if (names.has(b.name)) return true; for (const c of b.children) if (c.isBone && subtreeHas(c, names)) return true; return false; }

// ---------------------------------------------------------------- per character
/**
 * Put the soldier's body on a character's rig. joints: the rig's joints (in bind pose), scaleRoot: their parent.
 * Returns { root, update(), cut(joint), setVisible(on) } or null.
 */
// ---------------------------------------------------------------- camo variants (the Locker's camo picks)
// The operator atlas's uniform tiles (tops, bottoms, helmet) are repainted in the variant's three colours as blotches,
// keeping the cloth's shading and stitching from the original. Built on first use, then cached.
const CAMO_TILES = [[0, 0, 1024, 1024], [1024, 0, 512, 512], [1024, 512, 512, 512]];   // in the 2048 x 1024 atlas
const camoCache = {};
function camoMaterial(id, colours, atlas = 'operator', tiles = CAMO_TILES) {
  if (camoCache[id]) return camoCache[id];
  const base = SOLDIER.mats[atlas], img = base.map && base.map.image;
  if (!img || !colours) return base;
  const W = img.width, H = img.height, k = W / 2048;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const cols = colours.map((h) => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; });
  // value noise from a small random grid: two octaves make irregular blotches
  const N = 64, grid = new Float32Array(N * N);
  let seed = 0; for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = 0; i < grid.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; grid[i] = seed / 4294967296; }
  const vn = (u, v) => {
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = grid[((y0 & 63) * N) + (x0 & 63)], b = grid[((y0 & 63) * N) + ((x0 + 1) & 63)];
    const c = grid[(((y0 + 1) & 63) * N) + (x0 & 63)], d = grid[(((y0 + 1) & 63) * N) + ((x0 + 1) & 63)];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (const [tx, ty, tw, th] of tiles) {
    const x0 = Math.round(tx * k), y0 = Math.round(ty * k), w = Math.round(tw * k), h = Math.round(th * k);
    const im = g.getImageData(x0, y0, w, h), d = im.data;
    const scale = 9 / (1024 * k);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      const u = (x0 + x) * scale, v = (y0 + y) * scale;
      const n = vn(u, v) * 0.65 + vn(u * 2.4 + 17, v * 2.4 + 5) * 0.35;
      const c = cols[n < 0.43 ? 0 : n < 0.6 ? 1 : 2];
      const detail = Math.min(1.9, 0.6 + l * 5.5);
      d[i] = Math.min(255, c[0] * detail); d[i + 1] = Math.min(255, c[1] * detail); d[i + 2] = Math.min(255, c[2] * detail);
    }
    g.putImageData(im, x0, y0);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = CabinLight.patch(base.clone());
  m.map = tex;
  camoCache[id] = m;
  return m;
}

/**
 * opts.camo: { id, colours } for an operator's camo variant ('night' is the original atlas).
 * opts.parts: the model parts to show in place of the look's own (a hijacker in the operator's helmet, say).
 * opts.paint: { id, colours, tiles } repaints tiles of the look's own atlas (indices into CAMO_TILES: 0 tops,
 * 1 bottoms, 2 helmet) in the colours given, as camo does (a dark helmet for a hijacker atlas that never had one).
 */
export function attachSoldier(kind, joints, scaleRoot, jointOrder, opts = {}) {
  const S = SOLDIER, look = LOOKS[kind];
  if (!S || !look) return null;
  // rig bind positions in the scale-root's space
  const bind = {};
  for (const n of jointOrder) {
    const j = joints[n], par = j.parent;
    bind[n] = (par === scaleRoot ? new THREE.Vector3() : bind[par.name]).clone().add(j.position);
  }
  if (!S.calibrated) calibrate(bind);
  const inst = lazyMatrices(SkeletonUtils.clone(S.scene));    // culled out of view: its 70-odd bones skip the matrix pass
  const holder = new THREE.Group();
  holder.name = 'soldier';
  holder.rotation.y = Math.PI; holder.scale.setScalar(K);
  holder.add(inst);
  scaleRoot.add(holder);
  const mat = kind === 'operator' && opts.camo && opts.camo.id !== 'night' ? camoMaterial(opts.camo.id, opts.camo.colours)
    : opts.paint ? camoMaterial(opts.paint.id, opts.paint.colours, look.atlas, opts.paint.tiles.map((i) => CAMO_TILES[i]))
      : S.mats[look.atlas];
  const parts = opts.parts || look.parts;
  inst.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.material = mat;
    o.visible = parts.includes(o.name);
    o.castShadow = true; o.frustumCulled = false;
  });
  const B = bonesByName(inst);
  let core = null;
  inst.traverse((o) => { if (o.isSkinnedMesh && o.name === 'core') core = o; });
  const parts = [];
  if (S.lods) inst.traverse((o) => { if (o.isSkinnedMesh && S.lods[o.name]) parts.push(o); });
  const order = S.order.map((o) => ({ bone: B[o.name], name: o.name, parent: o.parent, joint: JOINT_OF[o.name] || null,
    offQ: S.offQ[o.name] || null, pin: S.pinOff[o.name] || null, scl: S.scl[o.name] }));
  const n = order.length;
  const Qs = Array.from({ length: n }, () => new THREE.Quaternion()), Ps = Array.from({ length: n }, () => new THREE.Vector3());
  const myQ = {}, myP = {};
  for (const j of jointOrder) { myQ[j] = new THREE.Quaternion(); myP[j] = new THREE.Vector3(); }
  const parQ = S.parQ, parP = S.parP, parS = S.parS;
  const inv = new THREE.Quaternion();

  function update() {
    // the rig in the scale-root's space
    for (const j of jointOrder) {
      const jt = joints[j], par = jt.parent;
      if (par === scaleRoot) { myQ[j].copy(jt.quaternion); myP[j].copy(jt.position); }
      else { const pn = par.name; myQ[j].multiplyQuaternions(myQ[pn], jt.quaternion); myP[j].copy(jt.position).applyQuaternion(myQ[pn]).add(myP[pn]); }
    }
    for (let i = 0; i < n; i++) {
      const o = order[i], b = o.bone;
      const pq = o.parent < 0 ? parQ : Qs[o.parent], pp = o.parent < 0 ? parP : Ps[o.parent];
      const ps = o.parent < 0 ? parS : order[o.parent].scl;
      if (o.offQ) {
        Qs[i].multiplyQuaternions(myQ[o.joint], o.offQ);
        b.quaternion.multiplyQuaternions(inv.copy(pq).invert(), Qs[i]);
      } else Qs[i].multiplyQuaternions(pq, b.quaternion);
      if (o.pin) {
        Ps[i].copy(o.pin).applyQuaternion(myQ[o.joint]).add(myP[o.joint]);
        b.position.subVectors(Ps[i], pp).applyQuaternion(inv.copy(pq).invert()).divideScalar(ps);
      } else Ps[i].copy(b.position).multiplyScalar(ps).applyQuaternion(pq).add(pp);
    }
  }
  update();
  const skin = {
    root: holder, owner: scaleRoot, inst, pelvis: joints.pelvis, parts, lod: 0,
    update,
    /** Dismemberment: the bone carrying that joint collapses into its pivot (the rig's stump and gib take over). */
    cut(joint) { const b = B[MAP[joint]]; if (!b) return; if (!b.userData.scale0) b.userData.scale0 = b.scale.clone(); b.scale.setScalar(1e-4); },
    /** The replay rewinding past a cut: the bone comes back to its rest scale. */
    uncut(joint) { const b = B[MAP[joint]]; if (b && b.userData.scale0) b.scale.copy(b.userData.scale0); },
    setVisible(on) { holder.visible = on; },
    /** Lip-sync: 0 closed .. 1 open (the jaw morph on the body). */
    setJaw(k) { if (core && core.morphTargetInfluences) core.morphTargetInfluences[0] = k; },
    dispose() {
      LIVE.delete(skin);
      if (holder.parent) holder.parent.remove(holder);
      // each clone has its own skeletons, and each skeleton its own bone texture on the GPU (the geometry is shared)
      inst.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); });
    }
  };
  LIVE.add(skin);
  return skin;
}

const LIVE = new Set();
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere(), _cam = new THREE.Vector3();
/**
 * Once a frame before rendering: every skin on screen follows its rig (animator, ragdoll, cutscene or IK). With a
 * camera, skins out of its view are neither posed nor drawn: skinned meshes skip three's own culling (their bounds do
 * not follow the bones), so without this every body in the level is skinned every frame. A 2.5 m sphere round each
 * body keeps limbs and shadows at the frame's edge. Another view of the scene (Mission 2's CCTV) calls this with its own
 * camera just before it draws; the main view's call then culls for the main camera again. cull false: every skin is
 * posed and drawn.
 */
export function updateSoldiers(camera = null, cull = true) {
  const culling = !!camera && cull;
  let near2 = 0, far2 = 0;
  if (culling && SOLDIER && SOLDIER.lods) {
    // a zoomed view (aiming down sights) brings bodies closer: the distances shrink with the field of view
    const zk = camera.fov ? Math.tan(Math.min(camera.fov, 75) * Math.PI / 360) / Math.tan(75 * Math.PI / 360) : 1;
    near2 = (SKIN_LOD.near * SKIN_LOD.scale / zk) ** 2; far2 = (SKIN_LOD.far * SKIN_LOD.scale / zk) ** 2;
  }
  if (culling) { camera.updateMatrixWorld(); _cam.setFromMatrixPosition(camera.matrixWorld); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm); }
  for (const s of LIVE) {
    // only the ones in the scene and showing
    let o = s.root, shown = true;
    while (o) { if (!o.visible) { shown = false; break; } if (!o.parent) break; o = o.parent; }
    if (!shown || !o.isScene) continue;
    if (culling) {
      // round the pelvis, wherever the rig (or a ragdoll) has put it
      s.owner.updateWorldMatrix(true, false);
      _sph.center.copy(s.pelvis.position).applyMatrix4(s.owner.matrixWorld);
      _sph.radius = 2.5;
      // a body close behind the camera can still throw its shadow into view
      const d2 = _sph.center.distanceToSquared(_cam);
      const inView = d2 < 36 || _fr.intersectsSphere(_sph);
      const was = s.inst.visible;
      s.inst.visible = inView;
      if (!inView) continue;
      if (far2) {
        const lv = d2 > far2 ? 2 : d2 > near2 ? 1 : 0;
        if (lv !== s.lod) { s.lod = lv; for (const m of s.parts) m.geometry = SOLDIER.lods[m.name][lv]; }
      }
      s.update();
      // back in view: the bones skipped the matrix pass while culled, and a view drawn after the frame's pass (CCTV)
      // needs them now
      if (!was) s.root.updateMatrixWorld(true);
      continue;
    }
    s.inst.visible = true;
    s.update();
  }
}
