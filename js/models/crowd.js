// The seated crowd: every passenger drawn from a few instanced meshes. Each seated pose is baked once by skinning the
// civilian body into the clip's first frame (relative to the hip); the female and heavier shapes ride along as
// vertex deltas, so one mesh per pose serves everyone. Heads (with every accessory, switched per passenger) and each
// hair style are instanced on the head joint. Per passenger: colours and clothing style, and a pose vector the
// vertex shader uses to lean, twist and sway the upper body about the hip (cowering, ducking, breathing).
import * as THREE from 'three';
import { JOINTS, PARENT, BIND, BIND_WORLD } from './skeleton.js';
import { getClip, sampleTrack, sampleScalar } from '../anim/clips.js';
import { bodyGeometry, headGeometry, hairGeometry, accessoryGeometry, phoneGeometry, blanketGeometry, hoodGeometry, makePaxMaterial, makeLook,
  lookStyle, HAIR_LIST, ACC, PAX_TEXELS } from './body.js';

/** Seated poses in the crowd, with how often each is picked. The promoted rig plays the same clip. */
export const CROWD_POSES = [['seatedIdle', 0.28], ['seatedIdle2', 0.2], ['seatedIdle3', 0.2], ['seatedArms', 0.16], ['seatedRest', 0.16]];
/** The hip in a seated pose: the pelvis joint height after the clips' -0.44 m drop. */
export const HIP_Y = BIND.pelvis[1] - 0.44;
const UPPER = new Set(['spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL', 'shoulderR', 'upperArmR', 'foreArmR', 'handR']);
const ONE = new THREE.Vector3(1, 1, 1);

/** Joint world matrices (character space) for a clip's pose at time t. */
export function poseMatrices(name, t = 0) {
  const clip = getClip(name), q = [0, 0, 0, 1], world = {};
  const rootY = clip && clip.rootY ? sampleScalar(clip.rootY, t) : 0;
  const quat = new THREE.Quaternion(), pos = new THREE.Vector3();
  JOINTS.forEach((n, i) => {
    quat.identity();
    if (clip && clip.tracks[i]) { sampleTrack(clip.tracks[i], t, q, 0); quat.fromArray(q); }
    const b = BIND[n];
    pos.set(b[0], b[1] + (n === 'pelvis' ? rootY : 0), b[2]);
    const local = new THREE.Matrix4().compose(pos, quat, ONE);
    world[n] = PARENT[n] ? world[PARENT[n]].clone().multiply(local) : local;
  });
  return world;
}

/** Skin a bind-pose body into a pose, relative to the seated hip. Writes the upper-body weight into aPax2.y. */
function bakeBody(geo, world) {
  const skinM = JOINTS.map((n) => world[n].clone().multiply(new THREE.Matrix4().makeTranslation(-BIND_WORLD[n][0], -BIND_WORLD[n][1], -BIND_WORLD[n][2])));
  const up = JOINTS.map((n) => (UPPER.has(n) ? 1 : 0));
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, a2 = geo.attributes.aPax2;
  const v = new THREE.Vector3(), acc = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    acc.set(0, 0, 0);
    let u = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      const j = si.getComponent(i, k);
      acc.addScaledVector(tmp.copy(v).applyMatrix4(skinM[j]), w);
      u += w * up[j];
    }
    pos.setXYZ(i, acc.x, acc.y - HIP_Y, acc.z);
    a2.setY(i, u);
  }
  geo.deleteAttribute('skinIndex');
  geo.deleteAttribute('skinWeight');
  geo.computeVertexNormals();
  return geo;
}
/** Place a rigid part (built in a joint's space) into the pose, relative to the hip, at a fixed upper weight. */
function bakeRigid(geo, m, upper) {
  geo.applyMatrix4(new THREE.Matrix4().makeTranslation(0, -HIP_Y, 0).multiply(m));
  const a2 = geo.attributes.aPax2;
  for (let i = 0; i < a2.count; i++) a2.setY(i, upper);
  return geo;
}
/** Join geometries with the same attributes (positions, normals, colours and the pax attributes). */
function join(geos) {
  const names = ['position', 'normal', 'color', 'aPax', 'aPax2'];
  let n = 0, ni = 0;
  for (const g of geos) { n += g.attributes.position.count; ni += g.index.count; }
  const out = new THREE.BufferGeometry(), idx = new Uint32Array(ni);
  for (const name of names) {
    const size = geos[0].attributes[name].itemSize, arr = new Float32Array(n * size);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].count * size; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  let o = 0, base = 0;
  for (const g of geos) { for (let i = 0; i < g.index.count; i++) idx[o++] = g.index.getX(i) + base; base += g.attributes.position.count; }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
/** Shape deltas: base, female and heavier builds of the same topology → aDF/aDH (positions) and aNF/aNH (normals). */
function morph(base, fem, heavy) {
  const d = (g, name) => {
    const a = g.attributes[name].array, b = base.attributes[name].array, out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] - b[i];
    return new THREE.BufferAttribute(out, 3);
  };
  base.setAttribute('aDF', d(fem, 'position'));
  base.setAttribute('aNF', d(fem, 'normal'));
  base.setAttribute('aDH', heavy ? d(heavy, 'position') : new THREE.BufferAttribute(new Float32Array(base.attributes.position.count * 3), 3));
  base.setAttribute('aNH', heavy ? d(heavy, 'normal') : new THREE.BufferAttribute(new Float32Array(base.attributes.position.count * 3), 3));
  base.computeBoundingSphere();
  return base;
}

/** The body for one pose at one build, props included (L: the level of detail). */
function poseBody(name, shape, world, L) {
  const parts = [bakeBody(bodyGeometry(shape, L.body), world)];
  if (name === 'seatedIdle2') parts.push(bakeRigid(phoneGeometry(), world.handR, 1));
  if (name === 'seatedIdle3') parts.push(bakeRigid(blanketGeometry(L.blanket), world.pelvis, 0));
  if (L.lo !== 2) parts.push(bakeRigid(hoodGeometry(!!L.lo), world.chest, 1));
  return join(parts);
}
/** Head-worn accessories: each its own instanced mesh, drawn only for the passengers who wear it (none at a distance). */
const HEAD_ACC = [ACC.GLASSES, ACC.HEADPHONES, ACC.BEARD, ACC.PILLOW, ACC.MASK];

const BASE_SHAPE = { fem: 0, heavy: 0 }, FEM_SHAPE = { fem: 1, heavy: 0 }, HEAVY_SHAPE = { fem: 0, heavy: 1 };
/**
 * Levels of detail, each used out to its distance (metres): full faces, hands and accessories close up; then a lighter
 * body with simple hands; then, beyond the middle of a cabin, a few hundred triangles of body and a plain head (the
 * seat rows hide most of them anyway). About 16k, 4.5k and 1.3k triangles a passenger.
 */
const LODS = [{ body: 0.7, lo: false, blanket: 1, to: 3.5 }, { body: 0.4, lo: true, blanket: 0.5, to: 8 }, { body: 0.2, lo: 2, blanket: 0.3, to: Infinity }];
let ASSETS = null;
/** Baked once per session for each level of detail: the posed bodies, the head and the hair styles. */
function assets() {
  if (ASSETS) return ASSETS;
  const worlds = Object.fromEntries(CROWD_POSES.map(([name]) => [name, poseMatrices(name, 0)]));
  const heads = {};
  for (const [name] of CROWD_POSES) heads[name] = worlds[name].head.clone().premultiply(new THREE.Matrix4().makeTranslation(0, -HIP_Y, 0));
  const levels = LODS.map((L) => {
    const lo = L.lo, bodies = {};
    for (const [name] of CROWD_POSES) {
      const w = worlds[name];
      bodies[name] = morph(poseBody(name, BASE_SHAPE, w, L), poseBody(name, FEM_SHAPE, w, L), poseBody(name, HEAVY_SHAPE, w, L));
    }
    const hair = {}, acc = {};
    for (const st of HAIR_LIST) { const a = hairGeometry(st, 0, lo), b = hairGeometry(st, 1, lo); if (a) hair[st] = morph(a, b, null); }
    if (lo !== 2) for (const a of HEAD_ACC) { const g0 = accessoryGeometry(a, 0, lo), g1 = accessoryGeometry(a, 1, lo); if (g0) acc[a] = morph(g0, g1, null); }
    return { bodies, head: morph(headGeometry(0, lo), headGeometry(1, lo), null), hair, acc };
  });
  ASSETS = { levels, heads };
  return ASSETS;
}

function instanced(geo, material, cap) {
  const g = new THREE.BufferGeometry();
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setIndex(geo.index);
  g.boundingSphere = geo.boundingSphere;
  const id = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap)), 1);
  id.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iId', id);
  const m = new THREE.InstancedMesh(g, material, Math.max(1, cap));
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.count = 0;
  m.visible = false;
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = false;
  m.name = 'crowd';
  m.userData.n = 0;
  return m;
}
const _c = new THREE.Color();
/** Write a look into its row of the data texture. */
function writeLook(data, i, look) {
  const o = i * PAX_TEXELS * 4;
  const rgb = (k, hex, w) => { _c.set(hex); data[o + k * 4] = _c.r; data[o + k * 4 + 1] = _c.g; data[o + k * 4 + 2] = _c.b; data[o + k * 4 + 3] = w; };
  const [st, st2, st3] = lookStyle(look);
  data[o] = st2[0]; data[o + 1] = st2[1]; data[o + 2] = st2[2]; data[o + 3] = 0;
  rgb(2, look.top, st[0]); rgb(3, look.bottom, st[1]); rgb(4, look.skin, st[2]); rgb(5, look.outerOn ? look.outer : look.blanket, st[3]);
  rgb(6, look.shoe, st2[3]); rgb(7, look.hair === 'cap' ? look.capColour : look.hairColour, 0);
  data.set(st3, o + 32);
}

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _s = new THREE.Matrix4(), _e = new THREE.Euler(), _pm = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const _fr = new THREE.Frustum(), _sp = new THREE.Sphere(), _cam = new THREE.Vector3();

/**
 * Seat a crowd: one look and one pose per seat. Returns { meshes, people, place(p, upper, breathe, head), hide(p),
 * cull(camera, group), dispose() }. place() takes Euler angles (x pitch, y yaw, z roll; YXZ order) for the upper body
 * about the hip and for the head on top; cull() draws only those in view, the nearest in full detail.
 */
export function buildCrowd(seats, rng) {
  const A = assets();
  const material = makePaxMaterial({ instanced: true, morph: true });
  const n = seats.length;
  const data = new Float32Array(Math.max(1, n) * PAX_TEXELS * 4);
  const tex = new THREE.DataTexture(data, PAX_TEXELS, Math.max(1, n), THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  material.userData.pax.uPaxData.value = tex;
  const people = [];
  let tot = 0; for (const [, w] of CROWD_POSES) tot += w;
  const byPose = Object.fromEntries(CROWD_POSES.map(([k]) => [k, 0])), byHair = {}, byAcc = {};
  for (let i = 0; i < n; i++) {
    const look = makeLook(rng);
    let r = rng() * tot, variant = CROWD_POSES[0][0];
    for (const [k, w] of CROWD_POSES) { r -= w; if (r <= 0) { variant = k; break; } }
    // asleep: sometimes under a blanket, with an eye mask or a neck pillow
    if (variant === 'seatedIdle3') {
      look.blanketOn = rng() < 0.6;
      look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES);
      if (rng() < 0.3) look.acc.push(ACC.MASK); else if (rng() < 0.35) look.acc.push(ACC.PILLOW);
    }
    if (variant === 'seatedIdle2' && rng() < 0.4 && !look.acc.includes(ACC.HEADPHONES) && look.hair !== 'afro' && look.hair !== 'cap') look.acc.push(ACC.HEADPHONES);
    const scale = (look.shape.fem ? 0.9 : 0.95) + rng() * 0.11;
    byPose[variant]++;
    if (A.levels[0].hair[look.hair]) byHair[look.hair] = (byHair[look.hair] || 0) + 1;
    for (const a of look.acc) if (A.levels[0].acc[a]) byAcc[a] = (byAcc[a] || 0) + 1;
    writeLook(data, i, look);
    people.push({
      seat: seats[i], index: i, look, variant, scale, vis: false, bm: new THREE.Matrix4(), hm: new THREE.Matrix4(),
      phase: rng() * 100, duck: 0, cower: 0, hit: false, dirty: true, headYaw: 0, headPitch: 0, glance: 0, glanceT: rng() * 6
    });
  }
  const sets = A.levels.map((L) => ({
    bodies: Object.fromEntries(Object.keys(byPose).map((k) => [k, instanced(L.bodies[k], material, byPose[k])])),
    head: instanced(L.head, material, n),
    hair: Object.fromEntries(Object.keys(byHair).map((k) => [k, instanced(L.hair[k], material, byHair[k])])),
    acc: Object.fromEntries(Object.keys(byAcc).filter((k) => L.acc[k]).map((k) => [k, instanced(L.acc[k], material, byAcc[k])]))
  }));
  const meshes = [];
  for (const S of sets) meshes.push(...Object.values(S.bodies), S.head, ...Object.values(S.hair), ...Object.values(S.acc));
  const slot = (mesh, m, id) => { const k = mesh.userData.n++; mesh.setMatrixAt(k, m); mesh.geometry.attributes.iId.array[k] = id; };
  let texDirty = true;
  return {
    meshes, people, material,
    /** Seat p: upper-body lean/twist/sway about the hip (YXZ), breathing (0 = rest), and the head's own turn on top. */
    place(p, upper, breathe, headE) {
      const s = p.seat, o = p.index * PAX_TEXELS * 4 + 4;
      p.bm.makeTranslation(s.hip.x, s.hip.y, s.hip.z).multiply(_s.makeScale(p.scale, p.scale, p.scale));
      data[o] = upper.x; data[o + 1] = upper.y; data[o + 2] = upper.z; data[o + 3] = breathe;
      _e.set(upper.x, upper.y, upper.z, 'YXZ');
      p.hm.copy(p.bm).multiply(_r.makeRotationFromEuler(_e)).multiply(_s.makeScale(1, 1 + breathe, 1 + breathe * 0.6)).multiply(A.heads[p.variant]);
      _e.set(headE.x, headE.y, headE.z, 'YXZ');
      p.hm.multiply(_r.makeRotationFromEuler(_e));
      p.vis = true;
      texDirty = true;
    },
    hide(p) { p.vis = false; },
    /** Each frame: fill the instance lists with the passengers in view, the nearest from the detailed set. */
    cull(camera, group) {
      camera.updateMatrixWorld();
      group.updateWorldMatrix(true, false);
      _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(group.matrixWorld);
      _fr.setFromProjectionMatrix(_pm);
      _cam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(_inv.copy(group.matrixWorld).invert());
      for (const m of meshes) m.userData.n = 0;
      for (const p of people) {
        if (!p.vis) continue;
        const h = p.seat.hip;
        _sp.center.set(h.x, h.y + 0.2, h.z - 0.15);
        _sp.radius = 0.95;
        if (!_fr.intersectsSphere(_sp)) continue;
        const dx = h.x - _cam.x, dy = h.y - _cam.y, dz = h.z - _cam.z, d2 = dx * dx + dy * dy + dz * dz;
        let lv = 0;
        while (d2 > LODS[lv].to * LODS[lv].to) lv++;
        const S = sets[lv];
        slot(S.bodies[p.variant], p.bm, p.index);
        slot(S.head, p.hm, p.index);
        const hm = S.hair[p.look.hair];
        if (hm) slot(hm, p.hm, p.index);
        for (const a of p.look.acc) { const am = S.acc[a]; if (am) slot(am, p.hm, p.index); }
      }
      for (const m of meshes) {
        const k = m.userData.n;
        m.count = k; m.visible = k > 0;
        if (k) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iId.needsUpdate = true; }
      }
      if (texDirty) { tex.needsUpdate = true; texDirty = false; }
    },
    dispose() {
      for (const m of meshes) { m.geometry.dispose(); m.dispose(); }
      material.dispose();
      tex.dispose();
    }
  };
}
