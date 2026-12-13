// Gore and damage visuals (18+). One hit pipeline drives everything: every bullet, blade or blast hit builds a
// HitInfo { victim, part, seg, point, normal, dir, damage, weapon, distance, lethal, throughAndThrough } (Airliner
// Frame) and onHit() turns it into entry sprays, exit mist and spatter, wounds with tinted clothing, decals, head
// destruction and severed limbs, so the gore always matches where, from which direction and how hard a body was hit.
// Settings -> Gore: full (everything), reduced (no dismemberment, at most 100 decals), off (sparks and dust only).
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';
import { DecalSet } from './particles.js';
import { makeBloodSplats, makeWound, makePoolBlob } from './textures.js';
import { raycastCabin, CELL } from './physics/collision.js';
import { coneDir } from './effects.js';

const GO = CONFIG.gore, CB = CONFIG.cabin;
const RED0 = '#7A0A0A', RED1 = '#4A0505', DRY = new THREE.Color('#3A0606'), FRESH = new THREE.Color('#5E0808');
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3(), _a = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();
const _ray = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
const Z = new THREE.Vector3(0, 0, 1);
const rnd = (a, b) => a + Math.random() * (b - a);

// Limb segments (hitbox names) and where each can be cut: [proximal joint, distal joint]
const LIMBS = { upperArmL: ['upperArmL', 'foreArmL'], upperArmR: ['upperArmR', 'foreArmR'], foreArmL: ['foreArmL', 'handL'], foreArmR: ['foreArmR', 'handR'],
  thighL: ['thighL', 'shinL'], thighR: ['thighR', 'shinR'], shinL: ['shinL', 'footL'], shinR: ['shinR', 'footR'] };
const BONE_LEN = { upperArmL: 0.30, upperArmR: 0.30, foreArmL: 0.27, foreArmR: 0.27, thighL: 0.45, thighR: 0.45, shinL: 0.43, shinR: 0.43 };
// joint -> the joints it carries
const SUBTREE = { upperArmL: ['upperArmL', 'foreArmL', 'handL'], foreArmL: ['foreArmL', 'handL'], handL: ['handL'],
  upperArmR: ['upperArmR', 'foreArmR', 'handR'], foreArmR: ['foreArmR', 'handR'], handR: ['handR'],
  thighL: ['thighL', 'shinL', 'footL'], shinL: ['shinL', 'footL'], footL: ['footL'],
  thighR: ['thighR', 'shinR', 'footR'], shinR: ['shinR', 'footR'], footR: ['footR'], head: ['head'] };
const HOSTILE = new Set(['hijacker', 'voss']);

export class Gore {
  constructor(airliner, cabin, fx) {
    this.al = airliner; this.cab = cabin; this.fx = fx;
    this.group = new THREE.Group(); this.group.name = 'gore';
    cabin.group.add(this.group);
    this.splats = new DecalSet(this.group, makeBloodSplats(), 3, 2, GO.DECALS_FULL, { roughness: 0.22 });
    this.glassDecals = 0;                 // splats drawn on panes of glass (Mission 2): they count towards the cap
    // blood pools: glossy lobed discs, one instance per corpse
    const pg = new THREE.CircleGeometry(1, 28); pg.rotateX(-Math.PI / 2);
    this.poolMesh = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: '#FFFFFF', alphaMap: makePoolBlob(), roughness: 0.15, metalness: 0.05,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 40);
    this.poolMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poolMesh.count = 0; this.poolMesh.frustumCulled = false; this.poolMesh.receiveShadow = true; this.poolMesh.renderOrder = 1;
    for (let i = 0; i < 40; i++) this.poolMesh.setColorAt(i, FRESH);
    this.group.add(this.poolMesh);
    this.pools = [];
    // wounds and stump caps
    this.woundGeo = new THREE.CircleGeometry(0.5, 10);
    this.woundMat = new THREE.MeshStandardMaterial({ map: makeWound(), transparent: true, depthWrite: false, roughness: 0.18, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.capGeo = new THREE.CircleGeometry(1, 14); this.capGeo.rotateX(Math.PI / 2); // faces -Y (along a hanging bone)
    const ringGeo = new THREE.RingGeometry(0.62, 0.82, 14); ringGeo.rotateX(Math.PI / 2); ringGeo.translate(0, -0.002, 0);
    this.ringGeo = ringGeo;
    this.capMat = new THREE.MeshStandardMaterial({ color: '#6A0808', roughness: 0.25, side: THREE.DoubleSide });
    this.boneMat = new THREE.MeshStandardMaterial({ color: '#E2D8C6', roughness: 0.5, side: THREE.DoubleSide });
    // head gibs: three chunk shapes, flesh / bone / mask
    this.chunkGeos = [new THREE.IcosahedronGeometry(0.035, 0), new THREE.DodecahedronGeometry(0.028, 0), new THREE.TetrahedronGeometry(0.04, 0)];
    this.chunkMats = { flesh: new THREE.MeshStandardMaterial({ color: '#5A0A0A', roughness: 0.3 }), bone: this.boneMat };
    this.gibs = [];
    this.spurts = [];
    this.lensDrops = Array.from({ length: 12 }, () => new THREE.Vector4());
    this.lensT = 0; this.lensOn = false;
    this.gear = { amount: 0, age: 0 };
    this.plume = null;
    this.dropT = 0;
    this.mode = null;
    this.fx.blood.onFloor = (x, y, z) => this.floorDrop(x, y, z);
    G.bus.on('player:ingested', (d) => { if (this.setting !== 'off') this.plume = { engine: d.engine || 0, t: 1.5 }; });
  }

  get setting() { return G.settings.gore || 'full'; }

  // ---------------------------------------------------------------- the hit pipeline
  /**
   * Apply a HitInfo. Returns { headDestroyed, severed } so the body's owner can treat either as a kill.
   * h.headGib forces head destruction (any headshot during a Sync Breach).
   */
  onHit(h) {
    const mode = this.setting, out = { headDestroyed: false, severed: null };
    const v = h.victim, c = v && v.c;
    const fx = this.fx;
    // armour that stops the round (a mission's helmets and visors): sparks off the steel, no blood
    if (h.blunt) { fx.impact(h.point, h.normal, 'metal', h.dir); return out; }
    // a blast's damage: its gore is the blast's own (blast() below), for every body it caught at once
    if (h.blast) return out;
    if (mode === 'off') { fx.impact(h.point, h.normal, 'body', h.dir); return out; }
    const civ = !v || !HOSTILE.has(v.kind);
    const big = h.weapon === 'mk7' || h.weapon === 'p9' || h.weapon === 'smg' || h.weapon === 'pistol';
    // sound: a 60 ms flesh burst, plus a crack for bone on limbs and heads
    fx.sfx(h.weapon === 'knife' ? 'wetHit' : 'flesh', h.point, { gain: 0.9, rate: rnd(0.85, 1.15) });
    if (h.part === 'head' || (LIMBS[h.seg] && h.damage > 25)) fx.sfx('bone', h.point, { gain: 0.5, rate: rnd(0.9, 1.1) });
    // entry spray: back towards the shooter in a 25 degree cone
    _n.copy(h.dir).negate();
    const n = civ ? 8 : 12 + Math.floor(Math.random() * 9);
    for (let i = 0; i < n; i++) {
      coneDir(_n, 25, _d).multiplyScalar(rnd(2, 5));
      fx.blood.emit(h.point.x, h.point.y, h.point.z, _d.x, _d.y, _d.z, rnd(0.4, 0.8), rnd(0.012, 0.03), 0.01, RED0, RED1, 1, 9.81, 0.4, Math.random() < 0.35 ? 1 : 0);
    }
    if (c) this.wound(c, h, false);
    // exit mist and the spatter behind
    if (h.throughAndThrough && big && !civ && h.distance <= GO.EXIT_RANGE) {
      _a.copy(h.point).addScaledVector(h.dir, h.part === 'head' ? 0.2 : 0.3);
      this.mist(_a, h.dir, 30, 4, 9);
      if (c) this.wound(c, h, true);
      this.spatter(_a, h.dir, 3, h.part === 'head' ? 3 : 4, rnd(0.3, 0.6));
    }
    if (c && mode === 'full' && !civ) {
      c.gore = c.gore || { wounds: [], limb: {} };
      // a carbine or pistol headshot within 6 m (or any headshot during a Sync Breach) destroys the head
      if (h.part === 'head' && !c.headless && (h.headGib || ((h.weapon === 'mk7' || h.weapon === 'p9') && h.distance <= GO.HEAD_GIB_RANGE))) {
        this.destroyHead(v, h); out.headDestroyed = true;
      } else if (LIMBS[h.seg] && !c.severed.has(h.seg)) {
        const dmg = (c.gore.limb[h.seg] || 0) + h.damage;
        c.gore.limb[h.seg] = dmg;
        if (dmg >= GO.LIMB_SEVER) out.severed = this.sever(v, h);
      }
    }
    // a kill within 2 m of the camera splatters the lens
    if ((h.lethal || out.headDestroyed || out.severed) && G.rig) {
      this.al.toLocal(G.rig.camera.position, _w2);
      if (_w2.distanceTo(h.point) < GO.LENS_RANGE) this.splashLens(out.headDestroyed ? 1 : 0.7);
    }
    return out;
  }

  /** A fine mist of n particles blown along dir. */
  mist(p, dir, n, v0, v1) {
    for (let i = 0; i < n; i++) {
      coneDir(dir, 18, _d).multiplyScalar(rnd(v0, v1));
      this.fx.blood.emit(p.x, p.y, p.z, _d.x, _d.y, _d.z, rnd(0.25, 0.6), rnd(0.008, 0.02), rnd(0.03, 0.06), '#8A0C0C', '#5A0606', 0.85, 6, 1.2, Math.random() < 0.15 ? 1 : 0);
    }
  }

  /** Continue a ray up to `range` metres and paint a spatter on whatever is behind. */
  spatter(from, dir, range, cell, size) {
    const hit = raycastCabin(this.cab, from, dir, range, _ray);
    if (!hit) return false;
    // a pane of glass (Mission 2) takes the splat itself: drawn on the pane, counted towards the decal cap
    if (hit.pane && this.cab.glass && this.cab.glass.bleed(hit.pane, hit.point, size, dir)) return true;
    this.splats.add(hit.point, hit.normal, size, cell, _c.set(Math.random() < 0.5 ? '#6A0808' : '#7A0A0A'), 1);
    return true;
  }

  /** The decal cap for the current gore setting (Mission 1's caps; blood on glass counts towards them). */
  decalCap() { const m = this.setting; return m === 'full' ? GO.DECALS_FULL : m === 'reduced' ? GO.DECALS_REDUCED : 0; }
  /**
   * A splat drawn on a pane of glass takes one decal from the cap: the other decals' share shrinks to make room (the
   * oldest fade). Glass may hold at most half the cap; false when it is full (or gore is off).
   */
  takeGlassDecal() {
    const cap = this.decalCap();
    if (this.glassDecals >= cap / 2) return false;
    this.glassDecals++;
    this.splats.setCap(cap - this.glassDecals);
    return true;
  }
  /** The splats on glass now (a pane with blood on it broke, or a checkpoint put them back): the other decals get the rest of the cap. */
  setGlassDecals(n) {
    this.glassDecals = Math.max(0, n);
    this.splats.setCap(Math.max(0, this.decalCap() - this.glassDecals));
  }

  /** A blood drop reaching the floor leaves a small decal (throttled so sprays don't flood the cap). */
  floorDrop(x, y, z) {
    if (this.dropT > 0 || this.setting === 'off') return;
    this.dropT = 0.06;
    _a.set(x, y, z);
    this.splats.add(_a, _n.set(0, 1, 0), rnd(0.06, 0.14), 0, _c.set('#5A0606'), 0.95);
  }

  // ---------------------------------------------------------------- wounds on bodies
  /** A wound decal parented to the hit segment, plus clothing within 0.12 m tinted towards blood. exit: the far side. */
  wound(c, h, exit) {
    if (this.setting === 'off') return;
    c.gore = c.gore || { wounds: [], limb: {} };
    const joint = c.joints[h.seg];
    if (!joint) return;
    if (c.gore.wounds.length >= GO.WOUNDS_PER_CHAR) {
      const old = c.gore.wounds.shift();
      if (old.parent) old.parent.remove(old);
    }
    joint.updateMatrixWorld(true);
    _mi.copy(joint.matrixWorld).invert();
    const lp = this.al.toWorld(h.point, _a).applyMatrix4(_mi);
    let ln = this.al.dirToWorld(_n.copy(h.normal), _d);
    joint.getWorldQuaternion(_q).invert();
    ln.applyQuaternion(_q).normalize();
    if (exit) {
      // mirror through the bone axis to the far side
      const hb = c.hitboxes.find((x) => x.seg === h.seg);
      if (hb) {
        const ab = _w.subVectors(hb.b, hb.a), L2 = ab.lengthSq() || 1;
        const t = Math.max(0, Math.min(1, _w2.subVectors(lp, hb.a).dot(ab) / L2));
        const cp = _w2.copy(hb.a).addScaledVector(ab, t);
        lp.multiplyScalar(-1).addScaledVector(cp, 2);
        ln.subVectors(lp, cp).normalize();
      }
    }
    const scale = c.spec ? c.spec.scale : 1;
    const m = new THREE.Mesh(this.woundGeo, this.woundMat);
    const size = (exit ? rnd(0.05, 0.07) : rnd(0.03, 0.045)) / scale;
    m.scale.setScalar(size);
    m.quaternion.setFromUnitVectors(Z, ln);
    m.position.copy(lp).addScaledVector(ln, 0.004 / scale);
    m.renderOrder = 3; m.castShadow = false;
    joint.add(m);
    c.gore.wounds.push(m);
    this.tintClothing(c, h.seg, lp, 0.12 / scale);
  }

  tintClothing(c, seg, lp, radius) {
    if (c.skin && c.skin.stain) { c.skin.stain(seg, lp, radius * 1.3); return; }
    const mesh = c.segments[seg];
    if (!mesh) return;
    const col = mesh.geometry.getAttribute('color'), pos = mesh.geometry.getAttribute('position');
    if (!col || !pos) return;
    _c.set('#4A0505');
    const r2 = radius * radius;
    let any = false;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - lp.x, dy = pos.getY(i) - lp.y, dz = pos.getZ(i) - lp.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const k = 0.85 * (1 - Math.sqrt(d2) / radius);
      col.setXYZ(i, col.getX(i) + (_c.r - col.getX(i)) * k, col.getY(i) + (_c.g - col.getY(i)) * k, col.getZ(i) + (_c.b - col.getZ(i)) * k);
      any = true;
    }
    if (any) col.needsUpdate = true;
  }

  // ---------------------------------------------------------------- dismemberment (Full only, hijackers only)
  destroyHead(v, h) {
    const c = v.c, fx = this.fx;
    c.headless = true;
    c.severed.add('head');
    const head = c.joints.head;
    head.updateMatrixWorld(true);
    const centre = _w.set(0, 0.11, 0).applyMatrix4(head.matrixWorld);
    const cAF = this.al.toLocal(centre, new THREE.Vector3());
    const hidden = [];
    for (const ch of head.children) { hidden.push([ch, ch.visible]); ch.visible = false; }
    if (c.skin) c.skin.cut('head');
    const cap = this.stump(c, 'head', true);
    // the replay can put it back for the moments before the shot
    (c.cuts || (c.cuts = [])).push({ t: G.time, cut: 'head', hidden, cap });
    // 6 to 8 gibs: flesh, bone and mask
    const mask = new THREE.MeshStandardMaterial({ color: c.spec.maskColour || c.spec.skin || '#222', roughness: 0.7 });
    const n = 6 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const mat = i % 3 === 0 ? mask : i % 3 === 1 ? this.chunkMats.bone : this.chunkMats.flesh;
      const mesh = new THREE.Mesh(this.chunkGeos[i % 3], mat);
      mesh.castShadow = true;
      const vel = coneDir(h.dir, 45, new THREE.Vector3()).multiplyScalar(rnd(2.5, 6.5));
      vel.y += rnd(0.5, 2.2);
      this.addGib(mesh, _a.copy(cAF).add(_d.set(rnd(-0.05, 0.05), rnd(-0.05, 0.05), rnd(-0.05, 0.05))), null, vel, 0.035);
    }
    // a big mist burst and a large spatter behind
    this.mist(cAF, h.dir, 60, 3, 10);
    for (let i = 0; i < 20; i++) { coneDir(_n.set(0, 1, 0), 60, _d).multiplyScalar(rnd(1.5, 4)); fx.blood.emit(cAF.x, cAF.y, cAF.z, _d.x, _d.y, _d.z, rnd(0.5, 1), rnd(0.02, 0.04), 0.012, RED0, RED1, 1, 9.81, 0.3, 1); }
    const fy = this.floorAt(cAF);
    if (!this.spatter(cAF, h.dir, 3.5, 3, rnd(0.7, 1.0))) this.splats.add(_a.set(cAF.x, fy, cAF.z).addScaledVector(h.dir, 1.2).setY(fy), _n.set(0, 1, 0), 0.9, 3, _c.set('#6A0808'));
    this.spatter(cAF, coneDir(h.dir, 20, _d), 3.5, 4, rnd(0.5, 0.8));
    fx.sfx('gibSplat', cAF, { gain: 1 }); fx.sfx('bone', cAF, { gain: 0.8, rate: 0.8 });
    if (v.onHeadDestroyed) v.onHeadDestroyed();
  }

  /** Sever the limb hit by h at the nearer joint. Returns the cut joint's name. */
  sever(v, h) {
    const c = v.c, [prox, dist] = LIMBS[h.seg];
    const joint = c.joints[h.seg];
    joint.updateMatrixWorld(true);
    _mi.copy(joint.matrixWorld).invert();
    const lp = this.al.toWorld(h.point, _a).applyMatrix4(_mi);
    const along = Math.max(0, Math.min(1, -lp.y / BONE_LEN[h.seg]));
    const cut = along < 0.5 ? prox : dist;
    const sub = SUBTREE[cut];
    // the gib: copies of every mesh hanging off the cut joints, placed relative to the cut joint
    const cj = c.joints[cut];
    cj.updateMatrixWorld(true);
    const gib = new THREE.Group(), hidden = [];
    _mi.copy(cj.matrixWorld).invert();
    for (const jn of sub) {
      const j = c.joints[jn];
      for (const ch of j.children) {
        // a skinned soldier's limb flies as its hidden rig segment (the skin's bone collapses below)
        if (!ch.isMesh || !(ch.visible || (c.skin && ch.userData.seg))) continue;
        const copy = new THREE.Mesh(ch.geometry, ch.material);
        copy.castShadow = true; copy.renderOrder = ch.renderOrder;
        _m.multiplyMatrices(_mi, ch.matrixWorld);
        _m.decompose(copy.position, copy.quaternion, copy.scale);
        gib.add(copy);
        hidden.push([ch, ch.visible]);
        ch.visible = false;
      }
      c.severed.add(jn);
    }
    if (c.skin) c.skin.cut(cut);
    // gib root in AF
    this.group.updateMatrixWorld(true);
    _m.copy(this.group.matrixWorld).invert().multiply(cj.matrixWorld);
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    _m.decompose(pos, quat, scl);
    gib.scale.copy(scl);
    const vel = coneDir(h.dir, 30, new THREE.Vector3()).multiplyScalar(rnd(2, 4)); vel.y += rnd(1, 2);
    this.addGib(gib, pos, quat, vel, cut.startsWith('thigh') ? 0.09 : cut.startsWith('hand') || cut.startsWith('foot') ? 0.05 : 0.06);
    const cap = this.stump(c, cut, false);
    (c.cuts || (c.cuts = [])).push({ t: G.time, cut, hidden, cap });
    this.fx.sfx('gibSplat', h.point, { gain: 0.9 }); this.fx.sfx('bone', h.point, { gain: 1, rate: 0.9 });
    this.mist(h.point, h.dir, 24, 2, 6);
    if (v.onSevered) v.onSevered(cut);
    return cut;
  }

  /** A stump cap (red disc with a bone-white ring) on the cut joint, with 3 arterial spurts over 2 s. */
  stump(c, jointName, up) {
    const j = c.joints[jointName];
    const scale = c.spec ? c.spec.scale : 1;
    const r = (jointName === 'head' ? 0.06 : jointName.startsWith('thigh') ? 0.075 : jointName.startsWith('shin') ? 0.055 : 0.045) / scale;
    const cap = new THREE.Group();
    const disc = new THREE.Mesh(this.capGeo, this.capMat); disc.scale.setScalar(r);
    const ring = new THREE.Mesh(this.ringGeo, this.boneMat); ring.scale.setScalar(r * 0.55);
    ring.position.y = -0.003;
    cap.add(disc, ring);
    if (up) cap.rotation.x = Math.PI; // the neck cap faces up
    j.add(cap);
    this.spurts.push({ obj: cap, t: 0, up });
    this.fx.sfx('spurt', this.al.toLocal(cap.getWorldPosition(_w), _a), { gain: 0.8 });
    return cap;
  }

  // ---------------------------------------------------------------- gibs: capsule-ish bodies that bounce in the cabin
  addGib(obj, pos, quat, vel, radius) {
    obj.position.copy(pos);
    if (quat) obj.quaternion.copy(quat); else obj.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
    this.group.add(obj);
    const g = { obj, v: vel.clone(), w: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), r: radius, t: 0, frozen: false, rest: 0 };
    this.gibs.push(g);
    // at most GO.GIBS in the world: the oldest goes (it has long since come to rest somewhere behind the player)
    while (this.gibs.length > GO.GIBS) {
      const old = this.gibs.shift();
      this.group.remove(old.obj); // geometry is shared with the chunk set or the body it came from
    }
    return g;
  }

  stepGib(g, dt) {
    g.t += dt;
    if (g.t > GO.GIB_FREEZE) { g.frozen = true; return; }
    const o = g.obj, p = o.position;
    g.v.y -= 9.81 * dt;
    const ox = p.x, oz = p.z;
    p.addScaledVector(g.v, dt);
    const fy = this.floorAt(p), cy = this.cab.ceilAt ? this.cab.ceilAt(p.x, p.y, p.z) : CB.CEIL_Y;
    const floor = fy + g.r * 0.7;
    let hit = false;
    if (p.y < floor) {
      p.y = floor;
      if (g.v.y < -0.8) {
        if (g.clean) { if (g.v.y < -1.5) this.fx.sfx('metal', p, { gain: 0.4, rate: 0.7 }); }
        else { if (g.v.y < -2) this.fx.sfx('gibSplat', p, { gain: 0.35, rate: 1.3 }); if (this.setting !== 'off') this.splats.add(_a.set(p.x, fy, p.z), _n.set(0, 1, 0), rnd(0.12, 0.25), 0, _c.set('#5A0606'), 0.9); }
      }
      g.v.y = -g.v.y * 0.25; g.v.x *= 0.55; g.v.z *= 0.55; g.w.multiplyScalar(0.5);
      hit = true;
    }
    if (p.y > cy - g.r) { p.y = cy - g.r; g.v.y = -Math.abs(g.v.y) * 0.3; }
    // the hull trim
    const s = this.cab.section(p.z), dy = p.y - s.cy, rr = Math.hypot(p.x, dy), lim = s.r - g.r;
    if (rr > lim) { const k = lim / rr; p.x *= k; const nx = -p.x / lim, ny = -dy / lim; const vn = g.v.x * nx + g.v.y * ny; if (vn < 0) { g.v.x -= 1.5 * vn * nx; g.v.y -= 1.5 * vn * ny; } p.y = s.cy + dy * k; hit = true; }
    // solid grid cells below their tops
    const grid = this.cab.gridAt ? this.cab.gridAt(p.y) : this.cab.grid, cc = grid.col(p.x), cr = grid.row(p.z);
    if (grid.inside(cc, cr)) {
      const val = grid.data[cr * grid.cols + cc];
      const top = val === CELL.WALL ? 99 : val === CELL.SEAT ? fy + CB.SEAT_BACK_H : val === CELL.LOW ? fy + 0.95 : -99;
      if (p.y - g.r < top) {
        if (val !== CELL.WALL && p.y > top - 0.15 && g.v.y < 0) { p.y = top + g.r * 0.7; g.v.y = -g.v.y * 0.2; g.v.x *= 0.6; g.v.z *= 0.6; }
        else {
          const bc = grid.col(ox) !== cc, br = grid.row(oz) !== cr;
          p.x = ox; p.z = oz;
          if (bc || !br) g.v.x *= -0.3;
          if (br || !bc) g.v.z *= -0.3;
        }
        hit = true;
      }
    }
    const wl = g.w.length();
    if (wl > 1e-3) { _q.setFromAxisAngle(_d.copy(g.w).multiplyScalar(1 / wl), wl * dt); o.quaternion.premultiply(_q); }
    if (hit) g.w.multiplyScalar(0.9);
    if (g.v.lengthSq() < 0.02 && p.y <= floor + 0.01) { g.rest += dt; if (g.rest > 0.5) g.frozen = true; } else g.rest = 0;
  }

  /** The floor under a point (the cabin's one deck, or the space's own answer in a building with several). */
  floorAt(p) { return this.cab.floorAt ? this.cab.floorAt(p.x, p.y, p.z) : CB.FLOOR_Y; }

  // ---------------------------------------------------------------- explosions (Mission 2's BlastInfo)
  /**
   * A BlastInfo { point, radius, damage, source, close } and the bodies it caught: [{ v, d, dir }] (d the distance,
   * dir outward; close the fraction of the radius that tears bodies apart). Full: a black scorch, smoke and dust, a
   * ring of blood spray from each body; within close x radius each hostile loses 2 to 4 limbs, with gibs. Reduced:
   * the scorch and the blood, no severing. Off: the scorch and the dust.
   */
  blast(b, bodies = []) {
    const mode = this.setting, fx = this.fx, P = b.point, R = b.radius;
    const fy = this.floorAt(_a.set(P.x, P.y + 0.3, P.z));
    // the scorch and the dust (every setting)
    if (P.y - fy < 1.2) this.splats.add(_a.set(P.x, fy, P.z), _n.set(0, 1, 0), R * rnd(0.3, 0.36), 3, _c.set('#0c0a08'), 0.95, Math.random() * 6.28);
    for (let i = 0; i < 22; i++) {
      _d.set(rnd(-1, 1), rnd(0.1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.6, 3.2));
      fx.smoke.emit(P.x, P.y + 0.1, P.z, _d.x, _d.y, _d.z, rnd(2.5, 4.5), 0.35, rnd(1.4, 2.6), '#3c3a36', '#77736C', 0.55, -0.05, 1.4);
    }
    for (let i = 0; i < 26; i++) {
      _d.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(4, 12));
      fx.glow.emit(P.x, P.y + 0.1, P.z, _d.x, _d.y, _d.z, rnd(0.15, 0.45), 0.03, 0.012, '#FFE6B0', '#FF5A10', 1, 9.81, 0.5);
    }
    fx.dust(_a.set(P.x, fy + 0.05, P.z), _n.set(0, 1, 0), '#6E6A62', 10);
    if (mode === 'off') return;
    const close = R * b.close;
    for (const hit of bodies) {
      const v = hit.v, c = v && v.c;
      if (!c) continue;
      const civ = !HOSTILE.has(v.kind);
      c.root.updateMatrixWorld(true);
      const chest = this.al.toLocal(c.joints.chest.getWorldPosition(_w), new THREE.Vector3());
      // the ring of spray (and a pool's worth of splats round the body)
      const n = hit.d < close ? 36 : 14;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd(-0.15, 0.15);
        _d.set(Math.cos(a), rnd(0.05, 0.6), Math.sin(a)).addScaledVector(hit.dir, 0.8).normalize().multiplyScalar(rnd(2.5, 6.5));
        fx.blood.emit(chest.x, chest.y, chest.z, _d.x, _d.y, _d.z, rnd(0.5, 1.0), rnd(0.015, 0.035), 0.012, RED0, RED1, 1, 9.81, 0.3, Math.random() < 0.4 ? 1 : 0);
      }
      this.mist(chest, hit.dir, hit.d < close ? 40 : 16, 2, 7);
      const bfy = this.floorAt(chest);
      for (let i = 0; i < (hit.d < close ? 4 : 2); i++) this.splats.add(_a.set(chest.x + rnd(-0.9, 0.9), bfy, chest.z + rnd(-0.9, 0.9)).addScaledVector(hit.dir, rnd(0.3, 1.4)).setY(bfy), _n.set(0, 1, 0), rnd(0.3, 0.7), 3, _c.set('#5A0606'), 0.92);
      if (mode !== 'full' || hit.d >= close || civ) continue;
      // 2 to 4 limbs, the nearer joint of each, flung outward; then chunks
      c.gore = c.gore || { wounds: [], limb: {} };
      const limbs = Object.keys(LIMBS).filter((k) => !c.severed.has(k) && !c.severed.has(LIMBS[k][0]));
      for (let k = 2 + Math.floor(Math.random() * 3); k > 0 && limbs.length; k--) {
        const seg = limbs.splice(Math.floor(Math.random() * limbs.length), 1)[0];
        if (c.severed.has(seg)) continue;
        const j = c.joints[seg];
        j.updateMatrixWorld(true);
        const pt = this.al.toLocal(_w.set(0, -BONE_LEN[seg] * 0.25, 0).applyMatrix4(j.matrixWorld), new THREE.Vector3());
        this.sever(v, { seg, point: pt, dir: _d.copy(hit.dir).setY(hit.dir.y + 0.35).normalize().clone() });
        // a limb gone takes the one below it with it: never cut the same chain twice
        for (const x of [...limbs]) if (c.severed.has(x) || c.severed.has(LIMBS[x][0])) limbs.splice(limbs.indexOf(x), 1);
      }
      for (let i = 0; i < 5; i++) {
        const mesh = new THREE.Mesh(this.chunkGeos[i % 3], i % 2 ? this.chunkMats.flesh : this.chunkMats.bone);
        mesh.castShadow = true;
        const vel = coneDir(hit.dir, 60, new THREE.Vector3()).multiplyScalar(rnd(3, 8)); vel.y += rnd(1, 3);
        this.addGib(mesh, _a.copy(chest).add(_d.set(rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(-0.1, 0.1))), null, vel, 0.035);
      }
      fx.sfx('gibSplat', chest, { gain: 1 });
    }
    // a blast within 2 m of the camera spatters the lens
    if (G.rig && bodies.some((x) => x.d < close)) {
      this.al.toLocal(G.rig.camera.position, _w2);
      if (_w2.distanceTo(P) < GO.LENS_RANGE + 1) this.splashLens(0.8);
    }
  }
  /**
   * Many small cuts from flying glass on the side of a body facing a pane (a frame charge going off beside them):
   * n wound decals on Full, a third as many on Reduced, none on Off. toward: the unit direction to the glass.
   */
  glassCuts(v, toward, n) {
    const mode = this.setting, c = v && v.c;
    if (!c || mode === 'off') return;
    if (mode === 'reduced') n = Math.ceil(n / 3);
    c.root.updateMatrixWorld(true);
    c.updateHitboxes();
    const boxes = c.hitboxes.filter((hb) => !c.severed.has(hb.seg));
    for (let i = 0; i < n && boxes.length; i++) {
      const hb = boxes[Math.floor(Math.random() * boxes.length)];
      _w.lerpVectors(hb.wa, hb.wb, Math.random());
      const nw = _d.copy(toward).addScaledVector(_n.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)), 0.6).normalize();
      _w.addScaledVector(nw, hb.r * 0.9);
      const point = this.al.toLocal(_w, new THREE.Vector3()), normal = this.al.dirToLocal(nw, new THREE.Vector3()).normalize();
      this.wound(c, { seg: hb.seg, point, normal }, false);
      if (i % 2 === 0) for (let k = 0; k < 3; k++) { coneDir(normal, 40, _a).multiplyScalar(rnd(0.6, 2)); this.fx.blood.emit(point.x, point.y, point.z, _a.x, _a.y, _a.z, rnd(0.3, 0.6), rnd(0.008, 0.016), 0.008, RED0, RED1, 1, 9.81, 0.4); }
    }
  }

  // ---------------------------------------------------------------- close kills, knife, takedowns
  /** Blood arc along a knife's path (AF points). */
  knifeArc(from, to, dir) {
    if (this.setting === 'off') return;
    for (let i = 0; i < 18; i++) {
      const k = i / 17;
      _a.lerpVectors(from, to, k);
      coneDir(dir, 35, _d).multiplyScalar(rnd(1.5, 3.5));
      this.fx.blood.emit(_a.x, _a.y, _a.z, _d.x, _d.y, _d.z, rnd(0.4, 0.8), rnd(0.012, 0.025), 0.01, RED0, RED1, 1, 9.81, 0.4, Math.random() < 0.25 ? 1 : 0);
    }
  }
  /** Heavy spray from the neck for the lethal takedown (the attacker's lens and gear get blood). */
  takedownSpray(v, dir, local) {
    if (this.setting === 'off') return;
    const c = v.c;
    c.joints.neck.updateMatrixWorld(true);
    const p = this.al.toLocal(c.joints.neck.getWorldPosition(_w), new THREE.Vector3());
    p.y += 0.04;
    this.wound(c, { seg: 'neck', point: p, normal: _n.copy(dir).negate(), dir }, false);
    for (let i = 0; i < 50; i++) {
      coneDir(dir, 40, _d).multiplyScalar(rnd(1.5, 4.5)); _d.y += rnd(0, 1);
      this.fx.blood.emit(p.x, p.y, p.z, _d.x, _d.y, _d.z, rnd(0.5, 1.0), rnd(0.012, 0.035), 0.012, RED0, RED1, 1, 9.81, 0.35, Math.random() < 0.3 ? 1 : 0);
    }
    this.spatter(p, coneDir(dir, 30, _d), 2.5, 1, rnd(0.4, 0.6));
    this.fx.sfx('spurt', p, { gain: 0.9 });
    if (local) { this.splashLens(0.8); this.bloodyGear(); }
  }
  bloodyGear() { if (this.setting === 'off') return; this.gear.amount = 1; this.gear.age = 0; }
  /** 0..1 fresh-blood amount on the gloves and weapon (dries to dark specks over 60 s). */
  gearBlood() { return { amount: this.gear.amount, dry: Math.min(1, this.gear.age / GO.SPECK_DRY) }; }

  // ---------------------------------------------------------------- pools and trails
  /** A pool growing under a corpse at an AF floor point. */
  pool(x, z, floorY = CB.FLOOR_Y) {
    if (this.setting === 'off') return;
    let p = this.pools.find((q) => Math.hypot(q.x - x, q.z - z) < 0.3);
    if (p) return p;
    if (this.pools.length >= 40) return null;
    p = { i: this.pools.length, x, z, y: floorY + 0.003 + this.pools.length * 0.0004, t: 0, spin: Math.random() * 6.28, s: rnd(0.85, 1.1) };
    this.pools.push(p);
    this.poolMesh.count = this.pools.length;
    return p;
  }
  /** A wounded body dragging itself leaves a smear (AF floor point, movement direction). */
  trail(x, z, dx, dz, floorY = CB.FLOOR_Y) {
    if (this.setting === 'off') return;
    const l = Math.hypot(dx, dz) || 1;
    this.splats.add(_a.set(x, floorY, z), _n.set(0, 1, 0), rnd(0.35, 0.5), 2, _c.set('#4E0606'), 0.85, Math.atan2(-dz / l, dx / l));
  }

  // ---------------------------------------------------------------- lens blood
  /** Droplets on the camera lens that run down and clear in 2 s. */
  splashLens(k = 1) {
    if (this.setting === 'off' || !G.render || !G.render.lens.blood) return;
    const n = Math.round(5 + 7 * k);
    for (let i = 0; i < 12; i++) {
      const d = this.lensDrops[i];
      if (i >= n) { d.set(0, 0, 0, 0); continue; }
      const side = Math.random() < 0.5 ? rnd(0.08, 0.38) : rnd(0.62, 0.92);
      d.set(i < 3 ? rnd(0.3, 0.7) : side, rnd(0.35, 0.95), rnd(0.012, 0.045) * (0.7 + k * 0.5), rnd(0.03, 0.14));
    }
    this.lensT = 0; this.lensOn = true;
    G.render.lens.drops.value = this.lensDrops;
  }

  // ---------------------------------------------------------------- per step
  update(dt) {
    const mode = this.setting;
    if (mode !== this.mode) { this.mode = mode; this.splats.setCap(Math.max(0, this.decalCap() - this.glassDecals)); }
    if (this.dropT > 0) this.dropT -= dt;
    this.splats.update(dt);
    for (const g of this.gibs) if (!g.frozen) this.stepGib(g, dt);
    // arterial spurts: three pulses over 2 s at 3 m/s
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      const s = this.spurts[i];
      s.t += dt;
      if (s.t > 2.1 || !s.obj.parent) { this.spurts.splice(i, 1); continue; }
      const ph = s.t % 0.7;
      if (ph > 0.35) continue;
      s.obj.updateMatrixWorld(true);
      const p = this.al.toLocal(s.obj.getWorldPosition(_w), _a);
      s.obj.getWorldQuaternion(_q);
      const dirW = _w2.set(0, -1, 0).applyQuaternion(_q);
      this.al.dirToLocal(dirW, _n).normalize();
      const k = 1 - ph / 0.35;
      for (let j = 0; j < 3; j++) {
        coneDir(_n, 12, _d).multiplyScalar(3 * (0.6 + 0.4 * k) * rnd(0.85, 1.1));
        this.fx.blood.emit(p.x, p.y, p.z, _d.x, _d.y, _d.z, rnd(0.5, 0.9), rnd(0.012, 0.022), 0.01, RED0, RED1, 1, 9.81, 0.2, Math.random() < 0.2 ? 1 : 0);
      }
    }
    // pools grow to 0.9 m over 8 s, then darken
    if (this.pools.length) {
      for (const p of this.pools) {
        p.t += dt;
        const k = Math.min(1, p.t / GO.POOL_TIME), r = GO.POOL_RADIUS * p.s * (1 - (1 - k) * (1 - k)) + 0.02;
        _q.setFromAxisAngle(_d.set(0, 1, 0), p.spin);
        _m.compose(_a.set(p.x, p.y, p.z), _q, _s.set(r, 1, r));
        this.poolMesh.setMatrixAt(p.i, _m);
        const dk = Math.min(1, Math.max(0, (p.t - GO.POOL_TIME) / 40));
        this.poolMesh.setColorAt(p.i, _c.copy(FRESH).lerp(DRY, dk));
      }
      this.poolMesh.instanceMatrix.needsUpdate = true;
      this.poolMesh.instanceColor.needsUpdate = true;
    }
    // bloody gear dries
    if (this.gear.amount > 0) this.gear.age += dt;
    // lens blood runs down and clears in 2 s
    if (this.lensOn && G.render && G.render.lens.blood) {
      this.lensT += dt;
      const L = G.render.lens;
      L.bloodRun.value = this.lensT;
      L.blood.value = Math.max(0, 1 - Math.pow(this.lensT / 2, 2));
      if (this.lensT >= 2) { this.lensOn = false; L.blood.value = 0; }
    }
    // ingestion plume: red mist out of the exhaust for 1.5 s
    if (this.plume) {
      const pl = this.plume, e = this.al.engines[pl.engine] || this.al.engines[0];
      pl.t -= dt;
      for (let i = 0; i < 6; i++) {
        _d.set(rnd(-2, 2), rnd(-1, 2), rnd(35, 60));
        this.fx.smoke.emit(e.exhaust.x + rnd(-0.4, 0.4), e.exhaust.y + rnd(-0.4, 0.4), e.exhaust.z + 0.5, _d.x, _d.y, _d.z, rnd(0.8, 1.4), 0.6, rnd(3, 5), '#9A1010', '#3A0606', 0.75, 0, 0.6);
      }
      if (pl.t <= 0) this.plume = null;
    }
  }

  /** Mission reset: every decal, pool, gib and spurt goes (bodies are their owners' to remove). */
  clear() {
    this.splats.clear();
    this.glassDecals = 0;
    this.splats.setCap(this.decalCap());
    for (const g of this.gibs) if (g.obj.parent) g.obj.parent.remove(g.obj);
    this.gibs.length = 0; this.spurts.length = 0;
    this.pools.length = 0; this.poolMesh.count = 0;
    this.gear.amount = 0; this.gear.age = 0;
    this.lensOn = false; this.plume = null;
    if (G.render && G.render.lens.blood) G.render.lens.blood.value = 0;
  }
}
