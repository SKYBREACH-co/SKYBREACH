// The gala's ninety-six hostages (Mission flow 9; Gala hostages): guests in evening wear and waiting staff kneeling
// in 8 rows of 12 before the stage with their hands on their heads, on Mission 1's passenger rules.
//  - One instanced crowd (Mission 1's crowd builder with Mission 2's kneeling, standing and walking poses baked in,
//    the pooled gowns and bow ties as switchable parts); the 12 nearest the camera are swapped to full rigs
//    (guestMale, guestFemale with her gown pooled round her knees, staff).
//  - Rounds and blasts hit them (the squad's rounds are civilian hits; 100 damage kills); GET DOWN flattens everyone
//    within 10 m for 2.5 s; shots, bangs and hits nearby make them cower; Mission 1's shield grabs (G4 then G5 first:
//    grab, hold in front, release to walk back and kneel again); a grenade landing within 4 m sends those near it
//    scrambling 3 m away to kneel again.
//  - Once the Sky Lounge is secure the crew chief (roped in on the breach lines) comes down from the balcony to his
//    post by the east service door and waves them through, and the guests stand and walk to the kitchen in groups of
//    8 (a column of the block each, from the east, 6 s apart; the rows of a column 0.7 s apart). Every position is a
//    function of the time the lounge was secured, so each client sees the same procession.
//  - A guest killed is a hostage lost (hostagesAlive, 'civilian:dead'); one reaching the kitchen is safe
//    ('hostage:safe', hostagesSafe).
// It answers to G.passengers, so Mission 1's combat, aim assist and hostage brains, and Mission 2's grenades, glass
// and Hawk, find the guests where they found the passengers.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { buildCharacter, EXTRA_KINDS } from '../../../models/characters.js';
import { buildCrowd, bakeRigid, HIP_Y } from '../../../models/crowd.js';
import { PART } from '../../../models/body.js';
import { merge } from '../../../models/geom.js';
import { Animator } from '../../../anim/animator.js';
import { Ragdoll } from '../../../anim/ragdoll.js';
import { getClip } from '../../../anim/clips.js';
import { cabinCollide } from '../../../entities/hijacker.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { bowTie, skirtGeometry } from '../models/people.js';
import { clamp, lerp, dampAngle, smoothstep, mulberry32 } from '../../../utils.js';

const PX = CONFIG.passengers, LV = HW.lounge, GU = LV.GUESTS, HO = LV.HOSTAGES;
const FLOOR = HO.centre[1];
/** Accessory bits past Mission 1's seven (crowd.js drops a part whose bit the person has not got). */
const ACC_SKIRT = 8, ACC_BOW = 9;
/** The walk cycle baked as frames for the instanced crowd (Mission 1's walk clip: 1.4 m a cycle). */
const WALK_FRAMES = 8;
/** States in which the crowd does not draw the person (a rig or nobody stands there). */
const RIGGED = new Set(['hostage', 'returning', 'scramble']);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion();
const _upE = new THREE.Vector3(), _hdE = new THREE.Vector3(), _X = new THREE.Vector3(1, 0, 0);

// ---------------------------------------------------------------- the crowd's poses and parts
/** A rigid part for the crowd's clothing shader: every vertex a part region, an accessory bit and a front value. */
function paxify(g, part, acc, t = 0.1) {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 4), a2 = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { a[i * 4] = -1; a[i * 4 + 1] = -1; a[i * 4 + 2] = t; a[i * 4 + 3] = part; a2[i * 4] = 0.5; a2[i * 4 + 2] = acc; }
  g.setAttribute('aPax', new THREE.BufferAttribute(a, 4));
  g.setAttribute('aPax2', new THREE.BufferAttribute(a2, 4));
  if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
const KNEELS = new Set(['kneelHandsOnHead', 'staffKneel']);
/** The gown's skirt (pooled round the knees when kneeling, to the floor when standing) and the bow tie. */
function galaExtras(name, world) {
  const skirt = paxify(skirtGeometry(KNEELS.has(name) ? 'pool' : 'stand'), PART.TORSO, ACC_SKIRT);
  const bow = paxify(merge(bowTie()), PART.FIXED, ACC_BOW);
  return [bakeRigid(skirt, world.pelvis, 0), bakeRigid(bow, world.chest, 1)];
}
const GALA_POSES = [['kneelHandsOnHead', 0], ['staffKneel', 0], ['stand', 0, 'idle', 0]];
for (let k = 0; k < WALK_FRAMES; k++) GALA_POSES.push(['walk' + k, 0, 'walk', k / WALK_FRAMES * ((getClip('walk') || { duration: 1 }).duration)]);
const GALA = { key: 'gala', poses: GALA_POSES, extras: galaExtras };

// ---------------------------------------------------------------- hit capsules for the instanced crowd
/** Kneeling, about the hip (the upper body leaning forward by p.lean), then turned and placed (TF). */
function kneelCaps(p, out) {
  const sc = p.scale, c = Math.cos(p.lean), sn = Math.sin(p.lean);
  const up = (y, z, o) => o.set(0, (y * c - z * sn) * sc, (y * sn + z * c) * sc);
  up(0.04, 0.02, out[0].a); up(0.3, 0.02, out[0].b);
  up(0.3, 0.02, out[1].a); up(0.5, 0.0, out[1].b);
  up(0.65, -0.02, out[2].a); up(0.76, -0.02, out[2].b);
  out[3].a.set(-0.1 * sc, 0.02 * sc, 0); out[3].b.set(-0.1 * sc, -0.41 * sc, -0.03 * sc);
  out[4].a.set(0.1 * sc, 0.02 * sc, 0); out[4].b.set(0.1 * sc, -0.41 * sc, -0.03 * sc);
}
/** Standing or walking, about the hip origin (HIP_Y up from the floor). */
function standCaps(p, out) {
  const sc = p.scale;
  out[0].a.set(0, 0.49 * sc, 0); out[0].b.set(0, 0.74 * sc, 0);
  out[1].a.set(0, 0.74 * sc, 0); out[1].b.set(0, 0.95 * sc, 0);
  out[2].a.set(0, 1.08 * sc, -0.01); out[2].b.set(0, 1.2 * sc, -0.01);
  out[3].a.set(-0.1 * sc, 0.44 * sc, 0); out[3].b.set(-0.1 * sc, 0.02 * sc, 0);
  out[4].a.set(0.1 * sc, 0.44 * sc, 0); out[4].b.set(0.1 * sc, 0.02 * sc, 0);
}

/** One guest for combat: the crowd's capsules until a round arrives, then the rig. */
class GuestTarget {
  constructor(sys, p) {
    this.sys = sys; this.p = p; this.kind = 'civilian'; this.id = 'guest' + p.index;
    const hb = (seg, part, r) => ({ seg, part, r, a: new THREE.Vector3(), b: new THREE.Vector3(), wa: new THREE.Vector3(), wb: new THREE.Vector3() });
    this.caps = [hb('spine', 'belly', 0.15), hb('chest', 'chest', 0.17), hb('head', 'head', 0.12), hb('thighL', 'thighL', 0.085), hb('thighR', 'thighR', 0.085)];
    const self = this;
    // anything that needs the body itself (its joints) gets the rig: the guest is promoted on the spot
    this.proxy = {
      spec: { scale: p.scale }, severed: null, headless: false, hitboxes: this.caps,
      root: { visible: true, getWorldPosition(out) { return out.copy(self.p.pos); }, updateMatrixWorld() {} },
      get joints() { return self.prepare().c.joints; },
      updateHitboxes() { self.sys.caps(self.p, self.caps); }
    };
  }
  get c() { return this.p.rig ? this.p.rig.c : this.proxy; }
  /** The full rig, built now if the guest is still part of the crowd (before gore or a blast touches the body). */
  prepare() { return this.sys.promote(this.p); }
  /** The chest (TF) without building a rig: the knife's search runs over every target. */
  chestAF(out) {
    const r = this.p.rig;
    if (r && !r.ragdoll) { const j = r.c.joints.chest; j.updateMatrixWorld(true); return out.set(0, 0.14, 0).applyMatrix4(j.matrixWorld); }
    this.sys.caps(this.p, this.caps);
    return out.copy(this.caps[1].wb);
  }
  get alive() { return this.p.state !== 'dead'; }
  get hittable() { return this.p.state !== 'dead'; }
  /** Flattened on the floor (GET DOWN): low for blasts and Hawk's line of fire. */
  get low() { return this.p.duck > 0.6; }
  get pos() { return this.p.pos; }
  get ragdoll() { return this.p.rig ? this.p.rig.ragdoll : null; }
  get yaw() { return this.p.yaw; }
  forward(out) { return out.set(-Math.sin(this.p.yaw), 0, -Math.cos(this.p.yaw)); }
  takeHit(h) {
    const p = this.p, sys = this.sys;
    if (p.state === 'dead') return false;
    if (!p.rig) sys.promote(p);
    h.victim = this;
    p.hp -= h.damage;
    h.lethal = p.hp <= 0;
    if (G.gore) G.gore.onHit(h);
    sys.onHit(p, h);
    return h.lethal;
  }
}

export class GuestSystem {
  constructor(w) {
    this.w = w;
    this.group = new THREE.Group();
    this.group.name = 'guests';
    w.floors.f60.add(this.group);
    this.people = []; this.list = []; this.rigged = []; this.inst = null;
    this.swapT = 0; this.idleT = 0; this.voiceAt = -99;
    this.secureAt = null; this.order = null; this.chief = null; this.doorT = 0;
    this.spots = kitchenSpots();
    this.setup();
    hwOn('noise', (d) => { if (d.kind === 'shot' || d.kind === 'hjshot') this.cowerAround(d.pos, PX.COWER_DIST, 1); });
    hwOn('shout', (d) => { if (d.type === 'getdown') this.getDown(d.pos); if (d.type === 'calm') this.calm(d.pos); });
    hwOn('flashbang', (d) => this.cowerAround(d.pos, 10, 1));
    hwOn('blast', (d) => this.cowerAround(d.point, 12, 1));
    hwOn('hit', (h) => { if (h.point) this.cowerAround(h.point, 4, 0.8); });
    hwOn('skylounge:secure', () => this.secure(G.time));
    hwOn('mission:reset', () => this.reset());
    // the crowd draws only those in view, the nearest in full detail, while the Sky Lounge is drawn
    this.cull = (r, camera) => { if (this.inst && this.group.visible && w.floors.f60.visible) this.inst.cull(camera, this.group); };
    G.render.preRender.push(this.cull);
  }

  // ---------------------------------------------------------------- set-up
  /** The block: 8 rows of 12 before the stage, a little off the grid, one in ten waiting staff (a fixed seed). */
  setup() {
    const rng = mulberry32(0x6A1A60), seats = [], specs = [];
    for (let r = 0; r < HO.rows; r++) for (let c = 0; c < HO.cols; c++) {
      const x = HO.centre[0] + (c - (HO.cols - 1) / 2) * HO.dx + (rng() - 0.5) * 2 * GU.jitter;
      const z = HO.centre[2] + (r - (HO.rows - 1) / 2) * HO.dz + (rng() - 0.5) * 2 * GU.jitter;
      const yaw = (rng() - 0.5) * 2 * GU.yaw;
      const kind = rng() < GU.staff ? 'staff' : rng() < 0.5 ? 'guestFemale' : 'guestMale';
      const seed = Math.floor(rng() * 1e6);
      const fem = kind === 'guestFemale';
      const scale = fem ? 0.9 + rng() * 0.08 : 0.94 + rng() * 0.1;
      seats.push({ hip: new THREE.Vector3(x, FLOOR + HIP_Y * scale, z), yaw });
      specs.push({ kind, seed, scale, row: r, col: c, home: new THREE.Vector3(x, FLOOR, z), yaw });
    }
    // each look exactly as buildCharacter makes it for the kind and seed, so a promoted rig matches its crowd copy
    const built = buildCrowd(seats, rng, {
      set: GALA, any: true,
      person: (i) => {
        const s = specs[i], o = EXTRA_KINDS[s.kind].opts({}, mulberry32((s.seed ?? 1) ^ 0x51ED));
        const look = Object.assign({}, o.look, { acc: o.look.acc.slice() });
        if (s.kind === 'guestFemale') look.acc.push(ACC_SKIRT); else look.acc.push(ACC_BOW);
        return { look, variant: s.kind === 'staff' ? 'staffKneel' : 'kneelHandsOnHead', scale: s.scale };
      }
    });
    this.inst = built;
    for (const m of built.meshes) this.group.add(m);
    this.people = built.people;
    for (const p of this.people) {
      const s = specs[p.index];
      Object.assign(p, { kind: s.kind, seed: s.seed, row: s.row, col: s.col, slot: s.home.clone(), home: s.home.clone(), homeYaw: s.yaw,
        kneel: p.variant, pos: s.home.clone(), yaw: s.yaw, floorY: FLOOR });
      this.resetPerson(p);
      p.tg = new GuestTarget(this, p);
      this.list.push(p.tg);
    }
    this.writeAll();
  }
  resetPerson(p) {
    if (p.rig) this.unrig(p);
    p.state = 'kneel'; p.hp = GU.hp; p.hits = 0; p.hit = false; p.hitAt = -99; p.wounds = []; p.holder = null;
    p.home.copy(p.slot); p.pos.copy(p.slot); p.yaw = p.homeYaw; p.variant = p.kneel;
    p.lean = 0; p.duck = 0; p.cower = 0; p.duckT = 0; p.cowerT = 0;
    p.route = null; p.walkAt = null; p.spot = null; p.run = null; p.dirty = true;
  }
  /** Everyone back on their knees in the block, the crew chief gone (a new mission or a checkpoint before the lounge). */
  reset() {
    for (const p of this.people) this.resetPerson(p);
    this.secureAt = null; this.order = null;
    this.dropChief();
    const hw = G.mission && G.mission.highwire;
    if (hw) { hw.hostagesAlive = this.people.length; hw.hostagesSafe = 0; }
    this.writeAll();
  }
  /** For a checkpoint: who is dead, who is hurt, where each knelt, and whether the lounge was secure. */
  snapshot() {
    return {
      dead: this.people.filter((p) => p.state === 'dead').map((p) => p.index),
      hurt: this.people.filter((p) => p.hit && p.state !== 'dead').map((p) => [p.index, p.hp]),
      homes: this.people.filter((p) => p.home.distanceToSquared(p.slot) > 1e-4).map((p) => [p.index, +p.home.x.toFixed(2), +p.home.z.toFixed(2)]),
      secured: this.secureAt !== null
    };
  }
  /** As at the checkpoint: the dead gone, the hurt hurt, and (once the lounge was secure) everyone else in the kitchen. */
  restore(s) {
    this.reset();
    if (!s) return;
    for (const [i, x, z] of s.homes || []) { const p = this.people[i]; if (p) { p.home.set(x, FLOOR, z); p.pos.copy(p.home); } }
    for (const [i, hp] of s.hurt || []) { const p = this.people[i]; if (p) { p.hit = true; p.hp = hp; } }
    for (const i of s.dead || []) { const p = this.people[i]; if (p) p.state = 'dead'; }
    const hw = G.mission.highwire;
    hw.hostagesAlive = this.people.filter((p) => p.state !== 'dead').length;
    if (s.secured) {
      this.secure(G.time - 1e4);
      for (const p of this.order) if (p.state !== 'dead') this.arrive(p, true);
      hw.hostagesSafe = this.people.filter((p) => p.state === 'safe').length;
    }
    this.writeAll();
  }

  /** Straight to the end of the walk: everyone alive standing safe in the kitchen, the crew chief at his post. */
  evacuateAll() {
    if (this.secureAt === null) this.secure(G.time - 1e4);
    for (const p of this.order) if (p.state !== 'dead' && p.state !== 'safe') { if (p.rig && p.hit) this.poseRig(p); p.holder = null; this.arrive(p, true); }
    const hw = G.mission.highwire;
    hw.hostagesSafe = this.people.filter((p) => p.state === 'safe').length;
    this.writeAll();
  }

  // ---------------------------------------------------------------- reactions (Mission 1's passenger rules)
  near(p, pos, r) {
    const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z, dy = p.floorY + 0.8 - pos.y;
    return dx * dx + dz * dz + dy * dy <= r * r;
  }
  cowerAround(pos, r, k) {
    let n = 0;
    for (const p of this.people) {
      if (p.state !== 'kneel' || !this.near(p, pos, r)) continue;
      p.cowerT = Math.max(p.cowerT, PX.COWER_TIME * k);
      n++;
    }
    if (n > 3 && G.time - this.voiceAt > 9 && Math.random() < 0.5) { this.voiceAt = G.time; G.audio.say(Math.random() < 0.5 ? 'pax_help' : 'pax_please'); }
  }
  /** GET DOWN: everyone kneeling within 10 m flattens for 2.5 s. */
  getDown(pos) { for (const p of this.people) if (p.state === 'kneel' && this.near(p, pos, PX.GETDOWN_DIST)) p.duckT = PX.DUCK_TIME; }
  /** The Medic's CALM: the panic stops around them. */
  calm(pos) { for (const p of this.people) if (p.state === 'kneel' && this.near(p, pos, 10)) { p.cowerT = 0; p.duckT = 0; } }
  /**
   * A grenade landed at pos: everyone kneeling within r scrambles run metres straight away from it (as far as the
   * floor allows) and kneels again there.
   */
  scramble(pos, r = 4, run = 3) {
    const lv = this.w.space.level('f60'), g = lv.grid;
    for (const p of this.people) {
      if (p.state !== 'kneel' || Math.abs(pos.y - p.floorY) > 1.5) continue;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d > r) continue;
      const ux = d > 0.05 ? dx / d : Math.cos(p.index * 2.4), uz = d > 0.05 ? dz / d : Math.sin(p.index * 2.4);
      let L = run;
      while (L > 0.4 && !g.walkable(g.col(p.pos.x + ux * L), g.row(p.pos.z + uz * L))) L -= 0.4;
      const to = new THREE.Vector3(clamp(p.pos.x + ux * L, -16, 16), p.floorY, clamp(p.pos.z + uz * L, 11.2, 20));
      this.promote(p);
      p.state = 'scramble'; p.duckT = 0; p.cowerT = 0;
      p.run = { from: p.pos.clone(), to, t: 0, T: Math.max(0.3, to.distanceTo(p.pos) / GU.scramble) };
      p.yaw = Math.atan2(-(to.x - p.pos.x), -(to.z - p.pos.z));
      this.setRigBase(p, null);
      if (p.rig.c.setSkirt) p.rig.c.setSkirt('stand');
    }
  }

  // ---------------------------------------------------------------- combat queries
  targets() { return this.list; }
  /** The crowd's capsules for one guest (TF). */
  caps(p, out) {
    if (p.state === 'kneel') kneelCaps(p, out); else standCaps(p, out);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), hx = p.pos.x, hy = p.floorY + HIP_Y * p.scale, hz = p.pos.z;
    for (const h of out) {
      for (const [v, wv] of [[h.a, h.wa], [h.b, h.wb]]) wv.set(hx + v.x * c + v.z * s, hy + v.y, hz - v.x * s + v.z * c);
    }
  }
  /** Is a guest's head or chest within r of the segment a-b (TF)? Aim assist holds off. */
  nearLine(a, b, r) {
    for (const p of this.people) {
      if (p.state === 'dead') continue;
      _a.set(p.pos.x, p.floorY + 0.8, p.pos.z);
      if (segDist(_a, a, b) > r + 1.2) continue;
      const hb = p.rig ? (p.rig.c.updateHitboxes(), p.rig.c.hitboxes) : (this.caps(p, p.tg.caps), p.tg.caps);
      for (const h of hb) if ((h.part === 'head' || h.part === 'chest') && (segDist(h.wa, a, b) < r + h.r || segDist(h.wb, a, b) < r + h.r)) return true;
    }
    return false;
  }
  /** The nearest guest still kneeling unhurt within r of pos on the same floor (a hostage candidate). */
  nearestFree(pos, r) {
    let best = null, bd = r;
    for (const p of this.people) {
      if (p.state !== 'kneel' || p.hit || Math.abs(pos.y - p.floorY) > 1.5) continue;
      const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---------------------------------------------------------------- rigs
  promote(p) {
    if (p.rig) return p.rig;
    const c = buildCharacter(p.kind, { seed: p.seed, scale: p.scale });
    const a = new Animator(c, { seed: p.seed % 1000 });
    c.animator = a;
    c.root.name = 'guest' + p.index;
    this.group.add(c.root);
    p.rig = { c, a, base: undefined, ragdoll: null, signalT: 0 };
    this.rigged.push(p);
    this.poseRig(p, true);
    a.update(0.01);
    c.root.position.copy(p.pos); c.root.rotation.set(0, p.yaw, 0);
    c.root.updateMatrixWorld(true);
    // a wounded guest back from the crowd: the wounds where the rounds went in
    if (p.wounds.length && G.gore) for (const wd of p.wounds) G.gore.wound(c, wd, false);
    p.dirty = true;
    this.writePerson(p);
    return p.rig;
  }
  unrig(p) {
    const r = p.rig;
    if (!r) return;
    if (r.ragdoll) { const i = Ragdoll.active.indexOf(r.ragdoll); if (i >= 0) Ragdoll.active.splice(i, 1); }
    r.c.root.removeFromParent();
    r.c.dispose();
    p.rig = null;
    const i = this.rigged.indexOf(p); if (i >= 0) this.rigged.splice(i, 1);
    p.dirty = true;
  }
  setRigBase(p, name, fade = 0.25) {
    const r = p.rig;
    if (!r || r.base === name) return;
    r.base = name;
    r.a.setBase(name, { fade });
  }
  /** The rig's clip for the guest's state: kneeling (curled up when flattened or hurt), standing and walking. */
  poseRig(p, now = false) {
    const r = p.rig, fade = now ? 0 : 0.3;
    if (!r || r.ragdoll) return;
    const kneeling = p.state === 'kneel';
    if (r.c.setSkirt) r.c.setSkirt(kneeling ? 'pool' : 'stand');
    if (kneeling) this.setRigBase(p, p.hit || p.duck > 0.5 ? 'guestCower' : p.kneel, fade);
    else if (p.state === 'hostage') this.setRigBase(p, 'hostageVictim', 0.1);
    else this.setRigBase(p, null, fade);
  }
  /** Full rigs on the 12 nearest the camera, on the 24 nearest of the wounded, and on anyone held or running. */
  updateRigs(cam) {
    const want = [], hurt = [];
    for (const p of this.people) {
      if (p.state === 'dead' || RIGGED.has(p.state)) continue;
      const d = Math.hypot(p.pos.x - cam.x, p.floorY + 1 - cam.y, p.pos.z - cam.z);
      if (p.hit) hurt.push([d, p]);
      else if (d < GU.rigRange) want.push([d, p]);
    }
    want.sort((x, y) => x[0] - y[0]);
    hurt.sort((x, y) => x[0] - y[0]);
    const keep = new Set(want.slice(0, GU.rigs).map((x) => x[1]));
    const keepHurt = new Set(hurt.slice(0, GU.hurtRigs).map((x) => x[1]));
    for (const p of this.rigged.slice()) {
      if (p.state === 'dead' || RIGGED.has(p.state) || (p.hit ? keepHurt.has(p) : keep.has(p))) continue;
      // a guest still reeling from the hit keeps the rig until the flinch is over
      if (p.hit && G.time - p.hitAt < 1.5) continue;
      this.unrig(p);
    }
    // at most one new rig per update, so walking past the block never stalls a frame (the wounded first)
    for (const [d, p] of hurt) { if (d >= GU.rigRange || !keepHurt.has(p)) break; if (!p.rig) { this.promote(p); return; } }
    for (const p of keep) if (!p.rig) { this.promote(p); break; }
  }

  // ---------------------------------------------------------------- hostages (Mission 1's shield rules)
  grab(p, h) {
    if (!p || p.state !== 'kneel' || p.hit) return null;
    this.promote(p);
    p.state = 'hostage'; p.holder = h; p.grabK = 0;
    p.from = p.pos.clone();
    p.duckT = 0; p.cowerT = 0; p.duck = 0; p.cower = 0; p.lean = 0;
    this.poseRig(p);
    G.audio.sfx('fabric', { pos: p.pos.clone().setY(p.floorY + 1), gain: 0.8 });
    return p;
  }
  /** Each step while held: dragged up in front of the hostile, facing where he faces. */
  hold(p, h, dt) {
    if (p.state !== 'hostage' || !p.rig) return;
    p.grabK = Math.min(1, p.grabK + dt / 0.6);
    const k = smoothstep(0, 1, p.grabK), f = h.forward(_v);
    _w.set(h.pos.x + f.x * 0.42, p.floorY, h.pos.z + f.z * 0.42);
    p.pos.lerpVectors(p.from, _w, k);
    p.yaw = dampAngle(p.yaw, h.yaw, 10, dt);
  }
  /** Let go (the hostile dead, flashed or giving up): back to their place to kneel again, shaken but alive. */
  release(p) {
    if (!p || p.state !== 'hostage') return;
    p.holder = null;
    if (p.hit) { this.kneelHere(p); return; }
    p.state = 'returning';
    this.poseRig(p);
    if (G.time - this.voiceAt > 3) { this.voiceAt = G.time; G.audio.say('pax_thanks'); }
  }
  /** Down on their knees where they stand (hurt, or arrived). */
  kneelHere(p) {
    p.state = 'kneel'; p.home.copy(p.pos); p.run = null;
    p.cowerT = PX.COWER_TIME;
    this.poseRig(p);
  }
  stepMoving(p, dt) {
    if (p.state === 'returning') {
      const dx = p.home.x - p.pos.x, dz = p.home.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.08) { p.pos.copy(p.home); p.yaw = dampAngle(p.yaw, p.homeYaw, 8, dt); this.kneelHere(p); return 0; }
      const sp = Math.min(1.1, d * 3);
      p.pos.x += dx / d * sp * dt; p.pos.z += dz / d * sp * dt;
      p.yaw = dampAngle(p.yaw, Math.atan2(-dx, -dz), 8, dt);
      return sp;
    }
    if (p.state === 'scramble') {
      const R = p.run;
      R.t += dt;
      const k = Math.min(1, R.t / R.T);
      p.pos.lerpVectors(R.from, R.to, k);
      if (k >= 1) { this.kneelHere(p); return 0; }
      return GU.scramble;
    }
    return 0;
  }

  // ---------------------------------------------------------------- hits
  onHit(p, h) {
    p.hits++;
    p.hit = true; p.hitAt = G.time;
    // where the rounds went in (the last three), to put the wounds back on a rig built for them later
    if (!h.blast && h.seg && h.point && h.normal) {
      if (p.wounds.length >= 3) p.wounds.shift();
      p.wounds.push({ seg: h.seg, point: h.point.clone(), normal: h.normal.clone() });
    }
    const r = p.rig;
    if (!r) return;
    if (h.lethal) { this.kill(p, h); return; }
    r.a.hit(1, Math.random() - 0.5, 1);
    r.a.play('hitReactFront', { fade: 0.05 });
    // standing (held, walking back, running): they go down and kneel hurt where they are
    if (p.state === 'hostage') {
      const holder = p.holder;
      p.holder = null;
      if (holder && holder.brain && holder.brain.hostage === p) holder.brain.releaseHostage();
    }
    if (p.state !== 'kneel') this.kneelHere(p);
    this.poseRig(p);
  }
  kill(p, h) {
    const r = p.rig, holder = p.holder;
    p.state = 'dead'; p.hp = 0; p.holder = null; p.route = null;
    if (holder && holder.brain && holder.brain.hostage === p) holder.brain.releaseHostage();
    r.c.root.updateMatrixWorld(true);
    r.ragdoll = Ragdoll.fromPose(r.c, { dir: h.velocity ? null : h.dir.clone(), velocity: h.velocity || null, damage: h.damage, part: h.part,
      floorY: p.floorY, collide: cabinCollide });
    const hw = G.mission.highwire;
    hw.hostagesAlive = Math.max(0, hw.hostagesAlive - 1);
    G.bus.emit('civilian:dead', { victim: p.tg, by: h.by, part: h.part });
  }

  // ---------------------------------------------------------------- to the kitchen
  /**
   * The Sky Lounge is secure (at time t0): the order of the walk (a column each, from the east, front row first),
   * each guest's start time and kitchen place, and the crew chief's way down to the door.
   */
  secure(t0) {
    if (this.secureAt !== null) return;
    this.secureAt = t0;
    const cols = [...new Set(this.people.map((p) => p.col))].sort((a, b) => b - a);
    this.order = [];
    cols.forEach((c, g) => {
      const col = this.people.filter((p) => p.col === c).sort((a, b) => a.row - b.row);
      col.forEach((p, r) => { p.walkAt = t0 + GU.start + g * HW.events.GUEST_GROUP_GAP + r * GU.rowGap; this.order.push(p); });
    });
    this.order.forEach((p, i) => { p.spot = this.spots[Math.min(i, this.spots.length - 1)]; });
    this.chiefRoute(t0);
  }
  /** Where the guests go: standing places in the kitchen, the farthest from the door first. */
  doorPoint(out) { const d = LV.KITCHEN.doors[GU.door]; return out.set(d[0] + Math.sign(d[0]) * 0.7, FLOOR, d[1]); }
  /** The route for one guest from where they knelt, through the door to their place (the floor's pathfinder). */
  routeFor(p) {
    const pf = this.w.space.level('f60').pf, door = this.doorPoint(_a);
    const pts = [p.home.clone()];
    const add = (path) => { if (path) for (const q of path.points) pts.push(new THREE.Vector3(q.x, FLOOR, q.z)); };
    add(pf.find(p.home.x, p.home.z, door.x, door.z));
    if (pts.length < 2) pts.push(door.clone());
    add(pf.find(door.x, door.z, p.spot.x, p.spot.z));
    if (pts[pts.length - 1].distanceToSquared(p.spot) > 0.01) pts.push(p.spot.clone());
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    return { pts, lens, L: lens[lens.length - 1] };
  }
  /** Where a walker is s metres along their route, and which way they face. */
  along(R, s, out) {
    let i = 1;
    while (i < R.pts.length - 1 && R.lens[i] < s) i++;
    const a = R.pts[i - 1], b = R.pts[i], L = R.lens[i] - R.lens[i - 1], k = L > 1e-4 ? clamp((s - R.lens[i - 1]) / L, 0, 1) : 1;
    out.lerpVectors(a, b, k);
    return Math.atan2(-(b.x - a.x), -(b.z - a.z));
  }
  /** In the kitchen: standing at their place, safe. */
  arrive(p, quiet = false) {
    p.state = 'safe'; p.route = null;
    p.pos.copy(p.spot); p.home.copy(p.spot);
    p.yaw = p.spot.yaw;
    p.variant = 'stand';
    p.dirty = true;
    if (p.rig) this.poseRig(p);
    if (quiet) return;
    const hw = G.mission.highwire;
    hw.hostagesSafe++;
    G.bus.emit('hostage:safe', { id: p.tg.id, count: hw.hostagesSafe });
  }
  /** The scripted walk: stand up, then along the route at the guests' pace, every client from the same clock. */
  stepWalk(p) {
    if (p.walkAt === null || G.time < p.walkAt) return 0;
    if (p.state === 'kneel' || p.state === 'stand') {
      const t = G.time - p.walkAt;
      if (t < GU.rise) {
        if (p.state !== 'stand') { p.state = 'stand'; p.duckT = 0; p.cowerT = 0; p.duck = 0; p.cower = 0; p.lean = 0; p.variant = 'stand'; p.dirty = true; this.poseRig(p); }
        return 0;
      }
      if (!p.route) p.route = this.routeFor(p);
      p.state = 'walk';
      this.poseRig(p);
    }
    if (p.state !== 'walk') return 0;
    const s = (G.time - p.walkAt - GU.rise) * LV.GUEST_SPEED;
    if (s >= p.route.L) { this.arrive(p); return 0; }
    const want = this.along(p.route, s, p.pos);
    p.yaw = p.rig ? dampAngle(p.yaw, want, 8, CONFIG.DT) : want;
    p.walkS = s;
    // the service door swings as they go through
    const d = LV.KITCHEN.doors[GU.door];
    if (Math.abs(p.pos.x - d[0]) < 1 && Math.abs(p.pos.z - d[1]) < 1 && G.time - this.doorT > 0.8) { this.doorT = G.time; this.w.lounge.kickDoors(GU.door, 0.35); }
    return LV.GUEST_SPEED;
  }

  // ---------------------------------------------------------------- the crew chief
  chiefRoute(t0) {
    const C = GU.chief, MS = LV.MEZZ_STAIRS, yM = LV.SOUTH_BALCONY.y, x = MS.x;
    const pts = [[...C.from], [18.3, yM, C.from[2]], [18.3, yM, MS.top + 1.2], [x, yM, MS.top + 1.2], [x, yM, MS.top], [x, FLOOR, MS.bottom - 0.4]].map((q) => new THREE.Vector3(...q));
    const path = this.w.space.level('f60').pf.find(x, MS.bottom - 0.4, C.post[0], C.post[2]);
    if (path) for (const q of path.points) pts.push(new THREE.Vector3(q.x, FLOOR, q.z));
    if (pts[pts.length - 1].distanceToSquared(new THREE.Vector3(...C.post)) > 0.01) pts.push(new THREE.Vector3(...C.post));
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
    if (!this.chief) {
      const c = buildCharacter('crewChief', { seed: 4417 });
      const a = new Animator(c, { seed: 17 });
      c.animator = a;
      this.group.add(c.root);
      this.chief = { c, a, pos: new THREE.Vector3(), yaw: 0, signalT: 0 };
    }
    this.chief.route = { pts, lens, L: lens[lens.length - 1], t0 };
  }
  dropChief() {
    if (!this.chief) return;
    this.chief.c.root.removeFromParent();
    this.chief.c.dispose();
    this.chief = null;
  }
  stepChief(dt) {
    const ch = this.chief;
    if (!ch) return;
    const R = ch.route, s = (G.time - R.t0) * GU.chief.speed;
    if (s < R.L) {
      let i = 1;
      while (i < R.pts.length - 1 && R.lens[i] < s) i++;
      const a = R.pts[i - 1], b = R.pts[i], L = R.lens[i] - R.lens[i - 1];
      ch.pos.lerpVectors(a, b, L > 1e-4 ? clamp((s - R.lens[i - 1]) / L, 0, 1) : 1);
      if (Math.hypot(b.x - a.x, b.z - a.z) > 0.01) ch.yaw = dampAngle(ch.yaw, Math.atan2(-(b.x - a.x), -(b.z - a.z)), 8, dt);
      ch.a.setLocomotion(GU.chief.speed, false);
    } else {
      // at his post by the door, facing the guests coming up the east side, waving them through
      ch.pos.copy(R.pts[R.pts.length - 1]);
      const f = GU.chief.face;
      ch.yaw = dampAngle(ch.yaw, Math.atan2(-(f[0] - ch.pos.x), -(f[1] - ch.pos.z)), 5, dt);
      ch.a.setLocomotion(0, false);
      ch.signalT -= dt;
      if (ch.signalT <= 0 && this.order && this.order.some((p) => p.state === 'walk' || p.state === 'stand' || p.state === 'kneel')) {
        ch.signalT = GU.chief.signal;
        ch.a.play('crewChiefSignal', { fade: 0.15 });
      }
    }
    ch.c.root.position.copy(ch.pos);
    ch.c.root.rotation.set(0, ch.yaw, 0);
    ch.a.update(dt);
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    if (!this.inst) return;
    const cam = G.rig && G.rig.camera ? G.rig.camera.position : null;
    const f60 = this.group.visible && this.w.floors.f60.visible;
    const L = GU.lean;
    for (const p of this.people) {
      if (p.state === 'dead') continue;
      let speed = 0;
      if (p.state === 'kneel') {
        if (p.duckT > 0) p.duckT -= dt;
        if (p.cowerT > 0) p.cowerT -= dt;
        const dT = p.duckT > 0 ? 1 : 0, cT = p.cowerT > 0 && !p.hit ? 1 : 0;
        const nd = p.duck + clamp(dT - p.duck, -dt * 2.5, dt * 6), nc = p.cower + clamp(cT - p.cower, -dt * 1.5, dt * 5);
        if (nd !== p.duck || nc !== p.cower) { p.duck = nd; p.cower = nc; p.dirty = true; }
        p.lean = p.hit ? L.hurt : lerp(lerp(0, L.cower, p.cower), L.flat, p.duck);
      }
      if (this.secureAt !== null) speed = this.stepWalk(p);
      if (RIGGED.has(p.state)) speed = this.stepMoving(p, dt);
      const r = p.rig;
      // a wounded guest out of the camera's range (or off the shown floors) holds the last pose: no animation to pay for
      if (r && !r.ragdoll && p.state === 'kneel' && p.hit && G.time - p.hitAt > 1.5 && r.base === 'guestCower' &&
        (!f60 || !cam || Math.hypot(p.pos.x - cam.x, p.floorY + 1 - cam.y, p.pos.z - cam.z) > GU.rigRange)) continue;
      if (r && !r.ragdoll) {
        if (p.state === 'kneel') this.poseRig(p);
        r.a.setLocomotion(speed, false);
        r.c.root.position.copy(p.pos);
        r.c.root.rotation.set(0, p.yaw, 0);
        r.a.update(dt);
        // cowering on their knees: the upper body bends over (the crowd's lean, at the spine)
        if (p.state === 'kneel' && r.base === p.kneel && p.lean < -0.01) r.c.joints.spine.quaternion.multiply(_q.setFromAxisAngle(_X, p.lean));
      } else if (!r && (p.state === 'walk' || p.state === 'safe' || p.state === 'stand')) {
        const v = p.state === 'walk' ? 'walk' + (Math.floor(((p.walkS || 0) / 1.4 % 1) * WALK_FRAMES) % WALK_FRAMES) : 'stand';
        if (v !== p.variant || p.state === 'walk') { p.variant = v; p.dirty = true; }
      }
    }
    this.swapT -= dt;
    if (cam && this.swapT <= 0 && f60) { this.swapT = 0.25; this.updateRigs(cam); }
    this.stepChief(dt);
    // the crowd: idle sway near the camera at 20 Hz, plus anyone whose pose changed
    this.idleT -= dt;
    const idle = this.idleT <= 0;
    if (idle) this.idleT = 0.05;
    for (const p of this.people) {
      if (p.rig) continue;
      if (p.dirty || (idle && cam && p.state === 'kneel' && Math.abs(p.pos.z - cam.z) < 14)) { this.writePerson(p); p.dirty = false; }
    }
  }
  writeAll() { for (const p of this.people) { this.writePerson(p); p.dirty = false; } }
  writePerson(p) {
    if (p.rig || p.state === 'dead' || RIGGED.has(p.state)) { this.inst.hide(p); return; }
    const s = p.seat;
    s.hip.set(p.pos.x, p.floorY + HIP_Y * p.scale, p.pos.z); s.yaw = p.yaw;
    if (p.state === 'kneel') {
      p.variant = p.kneel;
      const t = G.time + p.phase;
      const sway = Math.sin(t * 0.6) * 0.02 + (p.cower > 0.2 ? Math.sin(t * 23) * 0.02 * p.cower : 0);
      _upE.set(p.lean + Math.sin(t * 0.37) * 0.012, Math.sin(t * 0.21) * 0.06 * (1 - p.duck), sway);
      _hdE.set(p.cower * 0.3 + Math.sin(t * 0.29) * 0.03, Math.sin(t * 0.17) * 0.15 * (1 - p.cower), 0);
      this.inst.place(p, _upE, Math.sin(t * 1.9) * 0.009, _hdE);
    } else this.inst.place(p, _upE.set(0, 0, 0), 0, _hdE.set(0, 0, 0));
  }

  dispose() {
    const i = G.render.preRender.indexOf(this.cull);
    if (i >= 0) G.render.preRender.splice(i, 1);
    for (const p of this.people) if (p.rig) this.unrig(p);
    this.dropChief();
    if (this.inst) { for (const m of this.inst.meshes) this.group.remove(m); this.inst.dispose(); this.inst = null; }
    this.group.removeFromParent();
    this.people = []; this.list = [];
  }
}

/** Standing places in the kitchen's two clear areas, the farthest from the service door first. */
function kitchenSpots() {
  const d = LV.KITCHEN.doors[GU.door], out = [];
  for (const [x0, x1, z0, z1] of GU.kitchen) {
    for (let x = x0; x <= x1 + 1e-6; x += GU.spot) for (let z = z0; z <= z1 + 1e-6; z += GU.spot) {
      const v = new THREE.Vector3(x, FLOOR, z);
      v.yaw = Math.atan2(-(d[0] - x), -(d[1] - z)) + Math.sin(x * 7.1 + z * 3.3) * 0.5;
      v.far = Math.hypot(x - d[0], z - d[1]) + (z < -14 ? 100 : 0);
      out.push(v);
    }
  }
  return out.sort((a, b) => b.far - a.far);
}
function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz || 1;
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2, 0, 1);
  const x = a.x + abx * t - p.x, y = a.y + aby * t - p.y, z = a.z + abz * t - p.z;
  return Math.sqrt(x * x + y * y + z * z);
}
