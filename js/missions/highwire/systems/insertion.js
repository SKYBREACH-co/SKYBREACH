// FASTROPE (Mission flow 5): Wraith 1 flares into its hover 9 m over the helipad; the crew chief kicks a rope out of
// each side door ("Ropes out! Go, go!") and the squad slides down two at a time, braking with their gloves. Each
// touchdown is graded on speed (Clean, Hard, Heavy, or downed); the first one sets the roof checkpoint. Once every
// operator still in the fight is down, the crew chief lets both ropes go (they fall and coil on the deck), Wraith 1
// pulls off to its 150 m holding orbit, and the mission moves to ROOF. Any sentry left standing hears the hover and
// raises the Alarm: they fire on the riders and the landing zone.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { RopeChain, landingGrade } from '../physics/fastrope.js';

const FR = HW.fastrope;
const _v = new THREE.Vector3();

/** The rope a squad slot uses: slots 0 and 2 the left door, 1 and 3 the right (two at a time, one per rope). */
export function ropeSide(slot) { return (slot || 0) % 2 === 0 ? 'left' : 'right'; }

export class Insertion {
  constructor(mission) {
    this.mission = mission;
    this.ropes = null;
    this.timers = [];
    this.reset();
    hwOn('heli:hover', (d) => {
      if (d.id !== 'wraith1' || G.phase !== 'FASTROPE' || this.state !== 'inbound') return;
      this.after(FR.DEPLOY_DELAY, () => this.deploy());
      // no sentry still standing can miss a Wraith hovering 9 m over the pad: the tower goes to Alarm, and they fire
      // on the landing zone
      this.after(HW.sentry.HOVER_ALARM, () => {
        const h = G.hijackers.find((x) => x.role === 'sentry' && x.hostile && x.brain && x.brain.raise);
        if (h && G.phase === 'FASTROPE') h.brain.raise('hover');
      });
    });
    // another player's touchdown (online): counts towards everyone being down
    hwOn('rope:land', (d) => { if (d && d.id && !this.landed.has(d.id)) { this.landed.add(d.id); this.checkAllDown(); } });
  }
  reset() {
    this.state = 'idle';              // idle | inbound | ready | dropping | done
    this.landed = new Set();
    this.firstDown = false;
    this.timers.length = 0;
    this.door = null;                 // the right door sliding open on the run in
    if (this.ropes) for (const r of Object.values(this.ropes)) r.stow();
  }
  get w() { return G.world.tower; }
  /** The two ropes on Wraith 1's booms (built on first use, in the scene: the Tower Frame is the scene's frame). */
  buildRopes() {
    if (this.ropes) return this.ropes;
    const w = this.w;
    this.ropes = { left: new RopeChain('left', w.fleet.w1, G.world.scene), right: new RopeChain('right', w.fleet.w1, G.world.scene) };
    for (const r of Object.values(this.ropes)) r.stow();
    return this.ropes;
  }
  rope(side) { return this.buildRopes()[side]; }

  /** The run in to the hover has begun (FASTROPE): the right door slides open for its rope. */
  start() {
    this.reset(); this.buildRopes(); this.state = 'inbound';
    const m = this.w.fleet.w1.m;
    if (m.doors.right.k < 1) { this.door = { k: m.doors.right.k }; G.audio.sfx('hwDoorSlide', { pos: this.w.fleet.w1.pos, gain: 0.7 }); }
  }
  /** At the hover: the crew chief's signal, Mercer's call, both ropes out of the doors. */
  deploy() {
    if (this.state !== 'inbound') return;
    const ropes = this.buildRopes();
    for (const r of Object.values(ropes)) r.deploy();
    const cb = G.phases.cine && G.phases.cine.cabin;
    if (cb && cb.chief) cb.chief.a.play('crewChiefSignal', { fade: 0.1 });
    G.audio.sfx('hwRopeThrow', { pos: this.w.fleet.w1.pos, gain: 0.9 });
    G.audio.say('hw_mercer_rope');
    this.after(FR.READY_T, () => { if (this.state === 'inbound') { this.state = 'ready'; G.bus.emit('rope:ready', {}); } });
  }
  /** Can p take their rope now? Not until it is out, and not while the last rider is still within 3 m of the door. */
  canGrab(p) {
    if (this.state !== 'ready') return false;
    const r = this.rope(ropeSide(p.slot));
    if (r.state !== 'hanging') return false;
    const top = r.riders.length ? r.riders[0] : null;
    return !top || top.s > FR.SPACING + FR.GRAB_S;
  }

  /** A touchdown at speed v: grade, damage, score and stats, the popup; the first sets the roof checkpoint. */
  touchdown(p, v) {
    const grade = landingGrade(v);
    const m = G.mission;
    m.stats.ropes[p.id] = grade;
    this.landed.add(p.id);
    if (grade === 'clean') G.phases.addScore(HW.scoring.cleanRope, 'CLEAN FAST-ROPE');
    if (!this.firstDown) { this.firstDown = true; G.phases.checkpoint('roof'); }
    G.bus.emit('rope:land', { id: p.id, grade, v });
    G.bus.emit('hw:popup', { id: p.id, text: (grade === 'downed' ? 'TOO FAST' : grade.toUpperCase()) + ' · ' + v.toFixed(1) + ' M/S', kind: grade, t: G.realTime });
    this.checkAllDown();
    return grade;
  }
  /** Everyone still in the fight on the deck: the crew chief lets the ropes go and Wraith 1 pulls off; ROOF. */
  checkAllDown() {
    if (this.state !== 'ready') return;
    for (const p of G.players.values()) {
      if (p.hwRole === 'overwatch' || G.mission.outPlayers.has(p.id)) continue;
      if (!this.landed.has(p.id)) return;
    }
    this.state = 'dropping';
    this.after(FR.DROP_DELAY, () => {
      for (const r of Object.values(this.ropes)) r.drop();
      const cb = G.phases.cine && G.phases.cine.cabin;
      if (cb && cb.chief) cb.chief.a.play('crewChiefSignal', { fade: 0.1 });
      G.audio.sfx('hwRopeDrop', { pos: this.w.fleet.w1.pos, gain: 0.8 });
      this.state = 'done';
      if (G.phases.beginRoof) G.phases.beginRoof();
    });
  }
  /** At a restart on the roof: both ropes lie coiled on the deck where they fell. */
  layCoiled() {
    const ropes = this.buildRopes();
    for (const [side, r] of Object.entries(ropes)) {
      const at = HW.tower.ROPE_POINTS[side === 'left' ? 0 : 1];
      r.deploy();
      for (let i = 0; i <= r.N; i++) {
        const a = i * 0.9, rad = 0.12 + i * 0.012;
        r.p[i].set(at[0] + Math.cos(a) * rad, at[1] + FR.THICK / 2 + (i % 3) * 0.01, at[2] + Math.sin(a) * rad);
        r.q[i].copy(r.p[i]);
      }
      r.riders.length = 0;
      r.state = 'settled';
      r.draw();
    }
    this.state = 'done';
  }

  after(seconds, fn) { this.timers.push({ left: seconds, fn }); }
  step(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.left -= dt; if (t.left <= 0) { this.timers.splice(i, 1); t.fn(); } }
    if (this.door) {
      this.door.k = Math.min(1, this.door.k + dt / FR.DOOR_T);
      const k = this.door.k;
      this.w.fleet.w1.m.setDoor('right', k * k * (3 - 2 * k));
      if (k >= 1) this.door = null;
    }
    if (!this.ropes) return;
    const w = this.w, sp = w.space;
    const env = { storm: w.storm, wash: w.fleet.wash, floorAt: (x, y, z) => sp.floorAt(x, y, z) };
    for (const r of Object.values(this.ropes)) r.step(dt, env);
  }
  frame() { if (this.ropes) for (const r of Object.values(this.ropes)) r.draw(); }
  dispose() { if (this.ropes) for (const r of Object.values(this.ropes)) r.dispose(); this.ropes = null; this.timers.length = 0; }
}

/** Where a rider's feet are for hands at h on a rope running down along dir (TF). */
export function feetBelow(hands, out) { return out.copy(hands).add(_v.set(0, -FR.HANG, 0)); }
