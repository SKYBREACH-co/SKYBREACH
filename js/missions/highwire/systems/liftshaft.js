// SHAFT (Mission flow 11): what the squad shares in the express lift shaft. The players' own descent is in shaft.js
// (hwShaft); this system keeps:
//  - the four ropes on the beam over the floor 62 doors (x -1.6, -1.2, -0.8, -0.4 at y -5.8, z -6.75), one per
//    operator by squad slot, each drawn from its eye on the beam to the harness and on below it as a short swinging
//    tail; a rope let go of hangs where it was left;
//  - the door charges on the floor 59 doors (G.mission.highwire.charges, 'L2:' + player id -> { by, armed, door }):
//    a 0.6 m strip each down the inside of the leaves, the LED blinking when stuck, solid when armed. With every
//    squad member on the sill and every charge armed, Mercer says so and F is BREACH for anyone on the sill;
//  - BREACH: VAULT begins; 0.5 s later the charges fire (a crack brighter than a flashbang), the leaves are blown out
//    of their tracks into the lift lobby, and with the whole squad stacked on the sill it is a Sync Breach: 0.3x for
//    3 s, as in Mission 1. Hostiles on floor 59 go to ALERT, those within 6 m of the doors flashed;
//  - stepping in: once everyone is through into the lobby, the floor 59 checkpoint.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';
import { buildDoorCharge } from '../models/gear.js';
import { RopeMesh } from '../physics/fastrope.js';

const SH = HW.shaft, RP = HW.rappel, LEV = HW.levels;
const N_ROPE = 8;                          // the eye, the harness, then the tail
const TAIL = 2.2;                          // spare rope below the descender
const SLOT_ROPE = [1, 2, 0, 3];            // squad slots 0-3 to the ropes west to east (solo: x -1.2)
const CX = (SH.x[0] + SH.x[1]) / 2;
const ZI = SH.z[1] - 0.12;                 // the inner face of the landing wall
const LEAF_IN = SH.z[1] - 0.06 - 0.0175;   // the leaves' inner face
const F59 = LEV.f59.floor;
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class LiftShaftSystem {
  constructor(mission) {
    this.mission = mission;
    const [, by, bz] = SH.BEAM;
    this.ropes = SH.ROPES_X.map((x, i) => ({
      i, x, by: null, mode: 'idle',                 // idle | clipped | released
      eye: new THREE.Vector3(x, by - 0.19, bz), harness: new THREE.Vector3(), L: 0,
      tail: Array.from({ length: N_ROPE - 2 }, () => new THREE.Vector3()), tailPrev: Array.from({ length: N_ROPE - 2 }, () => new THREE.Vector3()),
      mesh: null
    }));
    this.models = {};
    this.reset();
  }
  get w() { return this.mission.w; }
  build() {
    if (this.built || !this.w) return;
    this.built = true;
    const m = BAG.add(new THREE.MeshStandardMaterial({ color: '#2e3a46', roughness: 0.65, metalness: 0.05 }));
    for (const r of this.ropes) {
      r.mesh = new RopeMesh(N_ROPE, 0.0075, m);
      r.mesh.mesh.name = 'shaftRope' + r.i;
      this.w.shaft.group.add(r.mesh.mesh);
    }
  }
  reset() {
    for (const r of this.ropes) { r.by = null; r.mode = 'idle'; if (r.mesh) r.mesh.hide(); }
    for (const k of Object.keys(this.models)) this.dropModel(k);
    if (G.mission && G.mission.highwire) for (const k of Object.keys(G.mission.highwire.charges)) if (G.mission.highwire.charges[k].door) delete G.mission.highwire.charges[k];
    this.state = 'idle';               // idle | ready | breach | done
    this.t0 = 0; this.fired = false; this.said = false;
    this.inside = new Set();
  }

  // ---------------------------------------------------------------- the ropes
  squad() {
    const out = [];
    for (const q of G.players.values()) if (q.role !== 'overwatch' && !G.mission.outPlayers.has(q.id)) out.push(q);
    return out.sort((a, b) => (a.slot || 0) - (b.slot || 0));
  }
  ropeOf(id) { return this.ropes.find((r) => r.by === id) || null; }
  /** The rope a player clips to: their own, else their slot's if free, else any free one. */
  ropeFor(p) {
    const own = this.ropeOf(p.id);
    if (own) return own;
    const pref = this.ropes[SLOT_ROPE[(p.slot || 0) % SLOT_ROPE.length]];
    if (!pref.by && pref.mode !== 'released') return pref;
    return this.ropes.find((r) => !r.by && r.mode !== 'released') || null;
  }
  clip(r, id) {
    r.by = id; r.mode = 'clipped';
    G.audio.sfx('hwCarabiner', { pos: r.eye.clone(), gain: 0.8 });
    G.bus.emit('rope:clip', { id, shaft: r.i });
  }
  /** Off the rope: it stays hanging from the beam where it was left. */
  release(r) {
    if (!r || r.mode !== 'clipped') return;
    r.mode = 'released'; r.by = null;
    G.audio.sfx('hwCarabiner', { pos: r.harness.clone(), gain: 0.5 });
  }
  unclip(id) { const r = this.ropeOf(id); if (r) { r.by = null; r.mode = 'idle'; if (r.mesh) r.mesh.hide(); } }
  ropeAt(r, harness, L) { r.harness.copy(harness); r.L = L; }
  /** Where a rope's harness hangs at rest for a length. */
  hangPoint(r, L, out) { return out.copy(r.eye).setY(r.eye.y - L); }
  /** The rope's length that puts boots on the floor 59 sill. */
  get bottomL() { return this.ropes[0].eye.y - (F59 + RP.HIP + 0.05); }
  /** The rope back hanging for a restart (released, its free end down by the sill). */
  restoreReleased(list) {
    for (const i of list) { const r = this.ropes[i]; if (!r) continue; r.by = null; r.mode = 'released'; r.L = this.bottomL; this.hangPoint(r, r.L, r.harness); this.layTail(r); }
  }
  releasedRopes() { return this.ropes.filter((r) => r.mode === 'released').map((r) => r.i); }

  // ---------------------------------------------------------------- the door charges
  key(id) { return 'L2:' + id; }
  chargeOf(id) { return G.mission.highwire.charges[this.key(id)] || null; }
  /** Each operator's strip: down the inside of the leaves, spread along the opening by squad order. */
  chargeSpot(p, out) {
    const sq = this.squad(), n = Math.max(1, sq.length), i = Math.max(0, sq.indexOf(p));
    const x = CX + (i - (n - 1) / 2) * 0.24;
    return out.set(x, F59 + 1.2, LEAF_IN - 0.012);
  }
  stick(p) {
    const C = G.mission.highwire.charges, k = this.key(p.id);
    if (C[k]) return;
    C[k] = { by: p.id, armed: false, door: true };
    const g = this.model(k, this.chargeSpot(p, _v));
    g.userData.setLED('blink');
    G.audio.sfx('hwChargeStick', { pos: g.position.clone(), gain: 0.7 });
    G.bus.emit('charge', { target: k, by: p.id, armed: false });
  }
  arm(p) {
    const k = this.key(p.id), c = G.mission.highwire.charges[k];
    if (!c || c.armed) return;
    c.armed = true;
    const g = this.models[k];
    if (g) g.userData.setLED('armed');
    G.audio.sfx('hwChargeArm', { pos: g ? g.position.clone() : this.chargeSpot(p, _v).clone(), gain: 0.6 });
    G.bus.emit('charge:armed', { target: k, by: p.id });
    G.bus.emit('charge', { target: k, by: p.id, armed: true });
  }
  /** Is a player standing on the floor 59 sill (their state says so; a remote player's last synced sub-state)? */
  onSill(q) { return q.local ? q.state === 'hwShaft' && !!q.hwShaft && q.hwShaft.stage === 'sill' : q.sub === 13 && q.pos && Math.abs(q.pos.y - F59) < 0.4; }
  /** Every squad member on the sill with their charge armed. */
  allSet() {
    const sq = this.squad();
    if (!sq.length) return false;
    for (const q of sq) { const c = this.chargeOf(q.id); if (!c || !c.armed || !this.onSill(q)) return false; }
    return true;
  }
  icons() {
    return this.squad().map((q) => {
      const c = this.chargeOf(q.id);
      return { id: q.id, stripe: q.stripe, state: !c ? 'empty' : c.armed ? 'armed' : 'placed' };
    });
  }
  model(k, pos) {
    let g = this.models[k];
    if (g) return g;
    g = this.models[k] = buildDoorCharge();
    g.position.copy(pos);
    g.rotation.y = Math.PI;                   // on the leaves' inside face, facing into the shaft
    this.w.shaft.group.add(g);
    return g;
  }
  dropModel(k) {
    const g = this.models[k];
    if (!g) return;
    g.removeFromParent();
    g.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    delete this.models[k];
  }

  // ---------------------------------------------------------------- the breach
  breach(by) {
    if (this.state !== 'ready' || G.phase !== 'SHAFT') return false;
    this.state = 'breach';
    this.t0 = G.time; this.fired = false;
    G.bus.emit('breach:door', { by, t0: this.t0 });
    G.phases.beginVault(by);
    for (const q of G.players.values()) if (q.local && q.state === 'hwShaft' && q.hwShaft.stage === 'sill') q.hwShaft.breachAt = this.t0;
    return true;
  }
  /** 0.5 s after BREACH: the strips fire, the leaves go into the lobby, the Sync Breach. */
  detonate() {
    if (this.fired) return;
    this.fired = true;
    const C = G.mission.highwire.charges;
    for (const k of Object.keys(C)) if (C[k].door) { C[k].fired = true; this.dropModel(k); }
    const w = this.w, c = _w.set(CX, F59 + 1.1, SH.z[1]);
    w.shaft.blowDoors('f59', _v.set(0, 0, 1));
    G.phases.route.l2(w.space.level('f62').l2Box.enabled, false);
    if (G.fx) {
      G.fx.flashbang(c.clone().setZ(c.z + 0.6));
      G.fx.flashAt(c, 3);
      G.fx.dust(c.clone(), new THREE.Vector3(0, 0, 1), '#c8c4bc', 16);
      G.fx.dust(c.clone(), new THREE.Vector3(0, 0, -1), '#a8a49c', 8);
    }
    G.audio.sfx('hwDoorBlast', { pos: c.clone(), gain: 1.3, ref: 12 });
    G.audio.sfx('hwChargeCrack', { pos: c.clone(), gain: 1.0, ref: 12 });
    if (G.rig) G.rig.addTrauma(0.5);
    // the whole squad stacked on the sill: a Sync Breach (0.3x for 3 s)
    const sync = this.squad().every((q) => this.onSill(q) || this.stepping(q));
    if (sync) {
      G.phases.slowMo(SH.SLOWMO, SH.SLOWMO_T);
      G.audio.cue('breach');
      G.audio.say('sq_breaching', { now: true });
      G.mission.breach = { point: 'L2', slowmo: true };
      G.phases.after(SH.SLOWMO_T, () => { if (G.mission.breach && G.mission.breach.point === 'L2') G.mission.breach = null; });
      G.bus.emit('breach:sync', { id: 'L2' });
    }
    this.alertVault(c);
    G.phases.objectiveDone('shaft');
    G.bus.emit('breach:blow', { doors: 'f59' });
  }
  stepping(q) { return q.local && q.state === 'hwShaft' && !!q.hwShaft && q.hwShaft.stage === 'breach'; }
  /** Floor 59 hears the doors go: every hostile there to ALERT (0.8 s late), those within 6 m flashed for 1.5 s. */
  alertVault(c) {
    for (const h of G.hijackers) {
      if (!h.hostile || !h.alive) continue;
      const y = h.floorY ?? h.pos.y;
      if (Math.abs(y - F59) > 2) continue;
      const b = h.brain;
      if (b) {
        if (b.onBreach) b.onBreach([]);
        else if (b.onAlarm) b.onAlarm();
        b.reactAt = Math.max(b.reactAt || 0, G.time + ((b.diff && b.diff.reaction) || 0) + RP.ALERT_DELAY);
      }
      h.aware = true;
      if (h.pos.distanceTo(c) <= RP.FLASH_RADIUS) {
        h.flashed = Math.max(h.flashed || 0, RP.FLASH_TIME);
        if (h.a && h.state === 'active') h.a.play('flashedStagger', { fade: 0.08 });
      }
    }
  }
  /** A player through into the lift lobby; once all are, the floor 59 checkpoint. */
  onStepIn(p) {
    this.inside.add(p.id);
    if (this.state !== 'breach') return;
    if (this.squad().some((q) => q.local && !this.inside.has(q.id))) return;
    this.state = 'done';
    G.phases.checkpoint('vault');
  }

  // ---------------------------------------------------------------- per step and frame
  step(dt) {
    if (!this.built) this.build();
    if (this.state === 'idle' && G.phase === 'SHAFT' && this.allSet()) {
      this.state = 'ready';
      if (!this.said) { this.said = true; G.audio.say('hw_mercer_charges'); }
      if (G.hud) G.hud.toast('DOOR CHARGES SET — F TO BREACH', '#56D8FF', 2.5);
    } else if (this.state === 'ready' && !this.allSet()) this.state = 'idle';
    if (this.state === 'breach' && !this.fired && G.time - this.t0 >= SH.BLOW_T) this.detonate();
    for (const r of this.ropes) if (r.mode !== 'idle') this.stepTail(r, dt);
    for (const g of Object.values(this.models)) g.userData.update(dt);
  }
  layTail(r) {
    const seg = TAIL / r.tail.length;
    for (let i = 0; i < r.tail.length; i++) { r.tail[i].copy(r.harness).y -= seg * (i + 1); r.tailPrev[i].copy(r.tail[i]); }
  }
  /** The spare rope below the descender: a short Verlet tail, kept inside the shaft's walls. */
  stepTail(r, dt) {
    const seg = TAIL / r.tail.length;
    if (r.mode === 'released') {
      // let go of: the rope hangs straight down from the beam to its free end
      this.hangPoint(r, r.L, _v);
      r.harness.lerp(_v, Math.min(1, dt * 1.5));
    }
    for (let i = 0; i < r.tail.length; i++) {
      const p = r.tail[i], q = r.tailPrev[i];
      _v.subVectors(p, q).multiplyScalar(0.95);
      q.copy(p);
      p.add(_v); p.y -= HW.frame.GRAVITY * dt * dt;
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < r.tail.length; i++) {
        const prev = i === 0 ? r.harness : r.tail[i - 1], p = r.tail[i];
        _v.subVectors(p, prev);
        const d = _v.length() || 1e-4;
        if (i === 0) p.copy(prev).addScaledVector(_v, seg / d);
        else { const k = (d - seg) / d * 0.5; prev.addScaledVector(_v, k); p.addScaledVector(_v, -k); }
        p.x = Math.max(SH.x[0] + 0.05, Math.min(SH.x[1] - 0.05, p.x));
        p.z = Math.max(SH.z[0] + 0.15, Math.min(ZI - 0.05, p.z));
      }
    }
  }
  frame() {
    for (const r of this.ropes) {
      if (!r.mesh) continue;
      if (r.mode === 'idle') { r.mesh.hide(); continue; }
      const P = r.mesh.points;
      P[0].copy(r.eye); P[1].copy(r.harness);
      for (let i = 0; i < r.tail.length; i++) P[2 + i].copy(r.tail[i]);
      r.mesh.write();
      r.mesh.mesh.visible = true;
    }
  }
  dispose() {
    this.reset();
    for (const r of this.ropes) if (r.mesh) { r.mesh.mesh.removeFromParent(); r.mesh.mesh.geometry.dispose(); r.mesh = null; }
    this.built = false;
  }
}
