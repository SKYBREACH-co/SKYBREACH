// The 214 passengers: instanced bodies per seat (77% of seats, from the passenger seed) with subtle idle motion, the
// 12 nearest swapped to full rigs, cowering at nearby shots, ducking below the seat backs on GET DOWN, cheap seated
// hit capsules so every stray round can find someone, hostages for the hijackers, and civilian hits.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { buildPassengerInstances, buildCharacter, NECK_PIVOT } from '../models/characters.js';
import { Animator } from '../anim/animator.js';
import { Ragdoll } from '../anim/ragdoll.js';
import { cabinCollide } from './hijacker.js';
import { AISLE_X } from '../models/cabin.js';
import { clamp, lerp, dampAngle, smoothstep } from '../utils.js';

const PX = CONFIG.passengers, CB = CONFIG.cabin, AI = CONFIG.ai;
const FILL = 0.77;
const HAIR = { hairShort: 'short', hairLong: 'long', hairBun: 'bun', hairCap: 'cap', hairCurls: 'curls' };
const SEATED = ['seatedIdle', 'seatedIdle2', 'seatedIdle3'];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _base = new THREE.Matrix4(), _up = new THREE.Matrix4(), _hd = new THREE.Matrix4(), _s = new THREE.Matrix4(), _r = new THREE.Matrix4(), _e = new THREE.Euler();
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

/** Hip-relative capsules for a seated body leaning forward by `lean` radians (AF, before the seat translation). */
function seatedCapsules(p, out) {
  const s = p.seat, sc = p.scale, c = Math.cos(p.lean), sn = Math.sin(p.lean);
  const hx = s.hip.x, hy = s.hip.y, hz = s.hip.z;
  // upper body rotates about the hip: y' = y cos − ..., z' = ... (forward lean moves the head towards −Z)
  const up = (y, z, o) => o.set(hx, hy + (y * c - z * sn) * sc, hz + (y * sn + z * c) * sc);
  up(0.05, 0.02, out[0].a); up(0.3, 0.02, out[0].b);                       // belly
  up(0.3, 0.02, out[1].a); up(0.5, 0.0, out[1].b);                         // chest
  up(0.64, -0.02, out[2].a); up(0.74, -0.02, out[2].b);                    // head
  out[3].a.set(hx - 0.1, hy, hz); out[3].b.set(hx - 0.1, hy - 0.02, hz - 0.42); // thighs
  out[4].a.set(hx + 0.1, hy, hz); out[4].b.set(hx + 0.1, hy - 0.02, hz - 0.42);
}

/** A per-passenger target object for combat: proxies the seated capsules until a round arrives, then becomes a rig. */
class PaxTarget {
  constructor(sys, p) {
    this.sys = sys; this.p = p; this.kind = 'civilian'; this.id = 'pax' + p.index;
    this.alive = true;
    const hb = (seg, part, r) => ({ seg, part, r, a: new THREE.Vector3(), b: new THREE.Vector3(), wa: new THREE.Vector3(), wb: new THREE.Vector3() });
    this.caps = [hb('spine', 'belly', 0.15), hb('chest', 'chest', 0.17), hb('head', 'head', 0.12), hb('thighL', 'thighL', 0.085), hb('thighR', 'thighR', 0.085)];
    const self = this;
    this.proxy = {
      spec: { scale: p.scale }, severed: null, headless: false, hitboxes: this.caps,
      root: { visible: true, getWorldPosition(out) { return G.world.airliner.toWorld(_v.set(p.seat.hip.x, CB.FLOOR_Y, p.seat.hip.z), out); } },
      updateHitboxes() {
        seatedCapsules(self.p, self.caps);
        const al = G.world.airliner;
        for (const h of self.caps) { al.toWorld(h.a, h.wa); al.toWorld(h.b, h.wb); }
      }
    };
  }
  get c() { return this.p.rig ? this.p.rig.c : this.proxy; }
  /** Out of the line of fire while ducked below the seat backs. */
  get hittable() { return this.p.state !== 'gone' && !(this.p.state === 'seated' && this.p.duck > 0.6); }
  get pos() { return this.p.rig ? this.p.rig.pos : this.p.seat.hip; }
  takeHit(h) {
    const p = this.p, sys = this.sys;
    if (!p.rig) sys.promote(p, true);
    h.victim = this;
    h.lethal = false;
    if (G.gore) G.gore.onHit(h);
    sys.onHit(p, h);
    return false;
  }
}

export class PassengerSystem {
  constructor(cabin) {
    this.cabin = cabin;
    this.group = new THREE.Group();
    this.group.name = 'passengers';
    cabin.group.add(this.group);
    this.people = [];
    this.inst = null;
    this.rigged = [];
    this.list = [];
    this.swapT = 0; this.idleT = 0;
    this.voiceAt = -99;
    G.bus.on('noise', (d) => this.onNoise(d));
    G.bus.on('shout', (d) => { if (d.type === 'getdown') this.getDown(d.pos); if (d.type === 'calm') this.calm(d.pos); });
    G.bus.on('flashbang', (d) => this.cowerAround(d.pos, 10, 1));
    G.bus.on('hit', (h) => { if (h.point) this.cowerAround(h.point, 4, 0.8); });
  }

  // ---------------------------------------------------------------- set-up
  clear() {
    for (const p of this.people) { if (p.rig) this.unrig(p, true); p.seat.occupied = false; p.seat.passenger = null; }
    if (this.inst) {
      for (const k in this.inst.meshes) { this.group.remove(this.inst.meshes[k]); this.inst.meshes[k].geometry.dispose(); this.inst.meshes[k].dispose(); }
      this.inst.material.dispose();
    }
    this.inst = null; this.people = []; this.list = []; this.rigged = [];
  }
  /** Seat 77% of the cabin from the passenger seed. */
  setup(rng) {
    this.clear();
    const seats = this.cabin.seats.slice();
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = seats[i]; seats[i] = seats[j]; seats[j] = t; }
    const n = Math.round(this.cabin.seats.length * FILL);
    const occ = seats.slice(0, n).sort((a, b) => a.index - b.index);
    const built = buildPassengerInstances(occ, rng);
    this.inst = built;
    for (const k in built.meshes) this.group.add(built.meshes[k]);
    this.people = built.people;
    for (const p of this.people) {
      p.seat.occupied = true; p.seat.passenger = p;
      p.variant = SEATED[Math.floor(rng() * 3)];
      p.rngSeed = Math.floor(rng() * 1e6);
      this.resetPerson(p);
      p.tg = new PaxTarget(this, p);
      this.list.push(p.tg);
    }
    this.writeAll();
  }
  resetPerson(p) {
    p.state = 'seated'; p.lean = 0.05; p.duck = 0; p.cower = 0; p.duckT = 0; p.cowerT = 0; p.hits = 0; p.hit = false; p.holder = null; p.dirty = true;
  }
  /** Back to the start (checkpoint restarts keep anyone already hit when `keepHit`). */
  reset(snapshot) {
    for (const p of this.people) {
      const wasHit = snapshot ? snapshot.has(p.index) : false;
      if (p.rig && !wasHit) this.unrig(p, true);
      if (!wasHit) this.resetPerson(p);
    }
    this.writeAll();
  }
  /** The set of passengers hit so far (for checkpoints). */
  snapshot() { const s = new Set(); for (const p of this.people) if (p.hit) s.add(p.index); return s; }

  // ---------------------------------------------------------------- reactions
  onNoise(d) {
    if (d.kind === 'shot' || d.kind === 'hjshot') this.cowerAround(d.pos, PX.COWER_DIST, 1);
  }
  cowerAround(pos, r, k) {
    const r2 = r * r;
    let n = 0;
    for (const p of this.people) {
      if (p.state !== 'seated' || p.hit) continue;
      const dx = p.seat.hip.x - pos.x, dz = p.seat.hip.z - pos.z;
      if (dx * dx + dz * dz > r2) continue;
      p.cowerT = Math.max(p.cowerT, PX.COWER_TIME * k);
      n++;
    }
    if (n > 3 && G.time - this.voiceAt > 9 && Math.random() < 0.5) { this.voiceAt = G.time; G.audio.say(Math.random() < 0.5 ? 'pax_help' : 'pax_please'); }
  }
  /** GET DOWN: everyone within 10 m ducks below the seat backs for 2.5 s. */
  getDown(pos) {
    const r2 = PX.GETDOWN_DIST * PX.GETDOWN_DIST;
    for (const p of this.people) {
      if (p.state !== 'seated' || p.hit) continue;
      const dx = p.seat.hip.x - pos.x, dz = p.seat.hip.z - pos.z;
      if (dx * dx + dz * dz <= r2) p.duckT = PX.DUCK_TIME;
    }
  }
  /** The Medic's CALM: panic stops in the zone around them. */
  calm(pos) {
    for (const p of this.people) {
      if (p.state !== 'seated') continue;
      if (Math.abs(p.seat.hip.z - pos.z) < 10) { p.cowerT = 0; p.duckT = 0; }
    }
  }

  // ---------------------------------------------------------------- combat queries
  /** Combat targets: every passenger (seated capsules or their rig). */
  targets() { return this.list; }
  /** Is a (visible, upright) passenger within r of the segment a-b (AF)? Used by aim assist. */
  nearLine(a, b, r) {
    const zmin = Math.min(a.z, b.z) - 0.6, zmax = Math.max(a.z, b.z) + 0.6;
    const caps = this._caps || (this._caps = Array.from({ length: 5 }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3() })));
    for (const p of this.people) {
      if (p.state === 'gone') continue;
      const hz = p.rig ? p.rig.pos.z : p.seat.hip.z;
      if (hz < zmin || hz > zmax) continue;
      if (p.rig) {
        p.rig.c.updateHitboxes();
        for (const hb of p.rig.c.hitboxes) if (hb.part === 'head' || hb.part === 'chest') {
          const wa = G.world.airliner.toLocal(hb.wa, _a);
          if (segDist(wa, a, b) < r + hb.r) return true;
        }
        continue;
      }
      if (p.duck > 0.6) continue;
      seatedCapsules(p, caps);
      if (segDist(caps[1].b, a, b) < r + 0.17 || segDist(caps[2].a, a, b) < r + 0.12) return true;
    }
    return false;
  }
  /** Nearest seated passenger within r of pos (a hostage candidate). */
  nearestFree(pos, r) {
    let best = null, bd = r;
    for (const p of this.people) {
      if (p.state !== 'seated' || p.hit) continue;
      const d = Math.hypot(p.seat.hip.x - pos.x, p.seat.hip.z - pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---------------------------------------------------------------- rigs
  /** Swap a passenger from the instanced crowd to a full rig. */
  promote(p, now = false) {
    if (p.rig) return p.rig;
    const c = buildCharacter('civilian', { seed: p.rngSeed, skin: p.skin, top: p.top, bottom: p.bottom, hair: p.style ? HAIR[p.style] : 'bald', hairColour: p.hair, scale: p.scale });
    const a = new Animator(c, { seed: p.rngSeed % 1000 });
    c.animator = a;
    c.root.name = 'pax' + p.index;
    this.group.add(c.root);
    const rig = { c, a, pos: new THREE.Vector3(), yaw: 0, base: null };
    p.rig = rig;
    this.rigged.push(p);
    this.seatRig(p);
    a.update(0.01);
    c.root.updateMatrixWorld(true);
    p.dirty = true;
    this.writePerson(p);
    this.markDirty();
    return rig;
  }
  /** Root of a seated rig: the seated clips drop the pelvis 0.44 m, so lift the root to put the hips on the cushion. */
  seatRig(p) {
    const r = p.rig, s = p.seat;
    r.pos.set(s.hip.x, CB.FLOOR_Y + (0.47 - 0.48 * p.scale), s.hip.z);
    r.yaw = 0;
    this.setRigBase(p, p.hit ? 'seatedIdle3' : p.duck > 0.5 ? 'duck' : p.cower > 0.3 ? 'cower' : p.variant);
  }
  setRigBase(p, name) {
    const r = p.rig;
    if (!r || r.base === name) return;
    r.base = name;
    r.a.setBase(name, { fade: 0.25 });
  }
  unrig(p, dispose = true) {
    const r = p.rig;
    if (!r) return;
    if (r.ragdoll) { const i = Ragdoll.active.indexOf(r.ragdoll); if (i >= 0) Ragdoll.active.splice(i, 1); }
    this.group.remove(r.c.root);
    if (dispose) r.c.dispose();
    p.rig = null;
    const i = this.rigged.indexOf(p); if (i >= 0) this.rigged.splice(i, 1);
    p.dirty = true;
    this.markDirty();
  }
  /** Keep full rigs on the 12 nearest seated passengers (plus anyone hit, held or walking back). */
  updateRigs(cam) {
    const want = [];
    for (const p of this.people) {
      if (p.state !== 'seated' || p.hit) continue;
      const d = Math.hypot(p.seat.hip.x - cam.x, p.seat.hip.z - cam.z);
      if (d < PX.RIG_SWAP) want.push([d, p]);
    }
    want.sort((x, y) => x[0] - y[0]);
    const keep = new Set(want.slice(0, PX.RIGS || 12).map((x) => x[1]));
    for (const p of this.rigged.slice()) if (p.state === 'seated' && !p.hit && !keep.has(p)) this.unrig(p, true);
    // build at most one rig per update so walking down the aisle never stalls a frame
    for (const p of keep) if (!p.rig) { this.promote(p); break; }
  }

  // ---------------------------------------------------------------- hostages
  /** A hijacker drags this passenger out of the seat. Returns the hostage handle (the person) or null. */
  grab(p, h) {
    if (!p || p.state !== 'seated' || p.hit) return null;
    this.promote(p);
    p.state = 'hostage'; p.holder = h; p.grabK = 0;
    p.from = p.rig.pos.clone();
    this.setRigBase(p, 'hostageVictim');
    p.duckT = 0; p.cowerT = 0; p.duck = 0; p.cower = 0;
    G.audio.sfx('fabric', { pos: G.world.airliner.toWorld(p.rig.pos, new THREE.Vector3()), gain: 0.8 });
    return p;
  }
  /** Each step while held: in front of the hijacker, facing where he faces. */
  hold(p, h, dt) {
    if (p.state !== 'hostage' || !p.rig) return;
    p.grabK = Math.min(1, p.grabK + dt / 0.6);
    const k = smoothstep(0, 1, p.grabK);
    const f = h.forward(_v);
    _w.set(h.pos.x + f.x * 0.42, CB.FLOOR_Y, h.pos.z + f.z * 0.42);
    p.rig.pos.lerpVectors(p.from, _w, k);
    p.rig.yaw = dampAngle(p.rig.yaw, h.yaw, 10, dt);
  }
  /** The hijacker let go (dead, flashed or gave up): back to the seat, shaken but alive. */
  release(p) {
    if (!p || p.state !== 'hostage') return;
    p.holder = null;
    if (p.hit) return;
    p.state = 'returning';
    const side = Math.sign(p.seat.x) || 1;
    const ax = (p.seat.cls === 'business' ? AISLE_X.business : AISLE_X.economy) * (Math.abs(p.seat.x) < 0.8 ? Math.sign(p.rig.pos.x || side) : side);
    p.walk = [new THREE.Vector3(ax, CB.FLOOR_Y, p.seat.hip.z - 0.15)];
    p.walkT = 0;
    this.setRigBase(p, null);
    p.rig.base = null;
    if (G.time - this.voiceAt > 3) { this.voiceAt = G.time; G.audio.say('pax_thanks'); }
  }
  stepReturning(p, dt) {
    const r = p.rig;
    if (p.walk && p.walk.length) {
      const t = p.walk[0], dx = t.x - r.pos.x, dz = t.z - r.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.08) { p.walk.shift(); return; }
      const sp = Math.min(1.1, d * 3);
      r.pos.x += dx / d * sp * dt; r.pos.z += dz / d * sp * dt;
      r.yaw = dampAngle(r.yaw, Math.atan2(-dx, -dz), 8, dt);
      r.a.setLocomotion(sp, false);
      return;
    }
    // slide into the seat and sit
    r.a.setLocomotion(0, false);
    p.walkT += dt;
    const k = smoothstep(0, 0.8, p.walkT);
    const sx = p.seat.hip.x, sz = p.seat.hip.z;
    r.pos.x = lerp(r.pos.x, sx, k); r.pos.z = lerp(r.pos.z, sz, k);
    r.yaw = dampAngle(r.yaw, 0, 6, dt);
    if (p.walkT > 0.35 && r.base !== p.variant) this.setRigBase(p, p.variant);
    if (p.walkT >= 0.8) { p.state = 'seated'; p.duckT = 0; p.cowerT = PX.COWER_TIME; this.seatRig(p); }
  }

  // ---------------------------------------------------------------- civilian hits
  onHit(p, h) {
    const first = !p.hit;
    p.hits++;
    p.hit = true;
    const r = p.rig;
    if (!r) return;
    r.a.hit(1, Math.random() - 0.5, 1);
    if (p.state === 'hostage' || p.state === 'returning') {
      // standing: the body drops
      const holder = p.holder;
      p.state = 'gone';
      if (holder && holder.brain && holder.brain.hostage === p) { holder.brain.hostage = null; holder.brain.releaseHostage(); }
      r.c.root.updateMatrixWorld(true);
      r.ragdoll = Ragdoll.fromPose(r.c, { dir: h.dir.clone(), damage: h.damage, part: h.part, floorY: CB.FLOOR_Y, collide: cabinCollide });
      return;
    }
    // seated: clutch and slump
    r.a.play('hitReactFront', { fade: 0.05 });
    if (first) { this.setRigBase(p, 'cower'); setTimeout(() => { if (p.rig && p.hit && p.state === 'seated') this.setRigBase(p, 'seatedIdle3'); }, 900); }
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    if (!this.inst || !this.cabin.active) return;
    const cam = G.local && G.local.cc ? G.local.cc.pos : null;
    // timers and blend targets
    for (const p of this.people) {
      if (p.state !== 'seated') continue;
      if (p.duckT > 0) p.duckT -= dt;
      if (p.cowerT > 0) p.cowerT -= dt;
      const dT = p.duckT > 0 ? 1 : 0, cT = p.cowerT > 0 && !p.hit ? 1 : 0;
      const nd = p.duck + clamp(dT - p.duck, -dt * 2.5, dt * 6), nc = p.cower + clamp(cT - p.cower, -dt * 1.5, dt * 5);
      if (nd !== p.duck || nc !== p.cower) { p.duck = nd; p.cower = nc; p.dirty = true; }
      p.lean = p.hit ? -0.4 : lerp(lerp(0.05, -0.55, p.cower), -1.05, p.duck);
      // heads near the camera: idle glances, and a wary look at anyone armed passing within a few metres
      if (cam && !p.rig && Math.abs(p.seat.hip.z - cam.z) < 14) {
        p.glanceT -= dt;
        if (p.glanceT <= 0) { p.glanceT = 2.5 + Math.random() * 6; p.glance = Math.random() < 0.35 ? (Math.random() - 0.5) * 1.2 : 0; p.glanceP = (Math.random() - 0.6) * 0.3; }
        const dx = cam.x - p.seat.hip.x, dz = cam.z - p.seat.hip.z, d2 = dx * dx + dz * dz;
        let ty = p.glance, tp = p.glanceP || 0;
        if (d2 < 12 && p.cower < 0.3 && p.duck < 0.3) { ty = clamp(Math.atan2(-dx, -dz), -1.25, 1.25); tp = -0.12; }
        const k = Math.min(1, dt * 3.2), ny = p.headYaw + (ty - p.headYaw) * k, np = p.headPitch + (tp - p.headPitch) * k;
        if (Math.abs(ny - p.headYaw) + Math.abs(np - p.headPitch) > 1e-4) { p.headYaw = ny; p.headPitch = np; p.dirty = true; }
      }
      if (p.rig) this.setRigBase(p, p.hit ? 'seatedIdle3' : p.duck > 0.5 ? 'duck' : p.cower > 0.3 ? 'cower' : p.variant);
    }
    // rig swap around the camera
    this.swapT -= dt;
    if (cam && this.swapT <= 0) { this.swapT = 0.25; this.updateRigs(cam); }
    // rigs: place and animate
    for (const p of this.rigged) {
      const r = p.rig;
      if (p.state === 'returning') this.stepReturning(p, dt);
      if (r.ragdoll) continue;
      r.c.root.position.copy(r.pos);
      r.c.root.rotation.set(0, r.yaw, 0);
      r.a.update(dt);
    }
    // instanced crowd: idle sway near the camera at 20 Hz, plus anyone whose pose changed
    this.idleT -= dt;
    const idle = this.idleT <= 0;
    if (idle) this.idleT = 0.05;
    let any = false;
    for (const p of this.people) {
      if (p.rig) continue;
      if (p.dirty || (idle && cam && Math.abs(p.seat.hip.z - cam.z) < 14)) { this.writePerson(p); p.dirty = false; any = true; }
    }
    if (any) this.markDirty();
  }
  writeAll() { for (const p of this.people) { this.writePerson(p); p.dirty = false; } this.markDirty(); }
  markDirty() { if (!this.inst) return; for (const k in this.inst.meshes) this.inst.meshes[k].instanceMatrix.needsUpdate = true; }
  writePerson(p) {
    const m = this.inst.meshes, i = p.index;
    if (p.rig || p.state !== 'seated') {
      m.torso.setMatrixAt(i, ZERO); m.head.setMatrixAt(i, ZERO); m.hands.setMatrixAt(i, ZERO); m.arms.setMatrixAt(i, ZERO); m.legs.setMatrixAt(i, ZERO);
      if (p.style) m[p.style].setMatrixAt(p.hairIndex, ZERO);
      return;
    }
    const s = p.seat, t = G.time + p.phase;
    _base.makeTranslation(s.hip.x, s.hip.y, s.hip.z).multiply(_s.makeScale(p.scale, p.scale, p.scale));
    // upper body about the hip: forward lean (cower, duck) plus a slow idle sway and a tremble when cowering
    const sway = Math.sin(t * 0.6) * 0.03 + (p.cower > 0.2 ? Math.sin(t * 23) * 0.02 * p.cower : 0);
    _e.set(p.lean + Math.sin(t * 0.37) * 0.015, Math.sin(t * 0.21) * 0.12 * (1 - p.duck), sway, 'YXZ');
    _up.copy(_base).multiply(_r.makeRotationFromEuler(_e));
    // breathing lifts the chest a little; the head glances about, looks down when cowering and turns away from the floor
    const br = 1 + Math.sin(t * 1.6) * 0.008;
    _up.multiply(_s.makeScale(1, br, 1 + (br - 1) * 0.6));
    m.torso.setMatrixAt(i, _up); m.arms.setMatrixAt(i, _up); m.hands.setMatrixAt(i, _up);
    _e.set(p.headPitch + p.cower * 0.35 + Math.sin(t * 0.29) * 0.04, p.headYaw, Math.sin(t * 0.17) * 0.04, 'YXZ');
    _hd.copy(_up).multiply(_s.makeTranslation(NECK_PIVOT[0], NECK_PIVOT[1], NECK_PIVOT[2])).multiply(_r.makeRotationFromEuler(_e));
    m.head.setMatrixAt(i, _hd);
    if (p.style) m[p.style].setMatrixAt(p.hairIndex, _hd);
    m.legs.setMatrixAt(i, _base);
  }
}

function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const L2 = abx * abx + aby * aby + abz * abz || 1;
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / L2, 0, 1);
  const x = a.x + abx * t - p.x, y = a.y + aby * t - p.y, z = a.z + abz * t - p.z;
  return Math.sqrt(x * x + y * y + z * z);
}
