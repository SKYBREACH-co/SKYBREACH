// The vault drill on floor 59 (Gameplay: Vault drill timer; Roles: Tech). The drill runs on its own generator from the
// start (the power cut leaves it); its timer starts at the floor 59 breach: 6:00, or 3:00 if the Alarm had been
// raised before it. The Tech can jam it once from up to 20 m (hold F for 4 s: +1:00). Once no hostile is left
// standing on floor 59, hold F for 3 s at the drill to stop it and secure the data core (+1,500 and +500). If the
// timer reaches zero the vault opens and Rook's team takes the core (recovered later from the wreck, for less).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { formatTime } from '../../../utils.js';

const VA = HW.vault, F59 = HW.levels.f59.floor;
const _v = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);

export class DrillSystem {
  constructor(mission) {
    this.mission = mission;
    this.reset();
    hwOn('mission:reset', () => this.reset());
  }
  get vault() { return this.mission.w ? this.mission.w.vault : null; }
  /** Floor 59 is being drawn (the camera on it, or the floor above). */
  get floorShown() { const w = this.mission.w; return !!(w && w.floors.f59 && w.floors.f59.visible); }
  get rec() { return G.mission.highwire.drill; }
  reset() {
    this.running = false;              // the timer (the bit itself spins until the drill is stopped or done)
    this.tickAt = -1;
    this.sparkT = 0;
    this.syncAt = 0;
    this.working = null;
    const v = this.vault;
    if (v) { v.drill.on = true; v.core.visible = true; }
  }
  /** The floor 59 breach: the timer starts (3:00 if the tower was already alarmed). */
  start() {
    const d = this.rec;
    if (this.running || d.done) return;
    d.remaining = G.mission.alarm ? VA.DRILL_ALARM : VA.DRILL;
    d.jammed = false; d.done = false; d.stopped = false;
    this.running = true;
    this.syncAt = G.time;
    G.bus.emit('drill:start', { remaining: d.remaining });
    if (G.hud) G.hud.toast('DRILL TIMER ' + formatTime(d.remaining), '#FF4A3A', 2.5);
  }
  /** For a checkpoint restart: the timer as it was (a restart at floor 59 starts it again from the snapshot). */
  restore(rec, running) {
    Object.assign(this.rec, rec);
    this.running = !!running && !rec.done;
    const v = this.vault;
    if (v) { v.drill.on = !rec.done; v.core.visible = G.mission.highwire.core !== 'taken' && G.mission.highwire.core !== 'secured'; }
  }

  // ---------------------------------------------------------------- the interactions
  get interactions() {
    if (this._inter) return this._inter;
    const tip = () => this.vault.drill.tip;
    this._inter = [
      {
        id: 'hwDrillStop', hold: VA.STOP_HOLD,
        at: (p) => {
          const wk = p.hwWalk;
          if (!this.running || this.rec.done || !wk || !wk.level || wk.level.id !== 'f59') return null;
          const t = tip(), d = Math.hypot(wk.pos.x - t.x, wk.pos.z - (t.z + 0.9));
          if (d > 1.6) return null;
          return this.standing() ? ['Clear floor 59 first', 9] : ['Stop the drill and secure the core', d];
        },
        onHold: (p) => {
          if (this.standing()) { p.holdK = 0; return; }
          if (this.working !== p.id && p.a) { this.working = p.id; p.a.play('coreSecure', { fade: 0.1 }); }
        },
        onRelease: (p) => { this.working = null; if (p.a) p.a.stop('upper', 0.15); },
        onDone: (p) => { this.working = null; if (!this.standing()) this.stop(p.id); }
      },
      {
        id: 'hwDrillJam', hold: VA.JAM_HOLD,
        at: (p) => {
          const wk = p.hwWalk;
          if (p.role !== 'tech' || !this.running || this.rec.jammed || this.rec.done || !wk || !wk.level || wk.level.id !== 'f59') return null;
          const t = tip(), d = Math.hypot(wk.pos.x - t.x, wk.pos.z - t.z);
          return d <= VA.JAM_RANGE ? ['Jam the drill (+1:00)', 3 + d / VA.JAM_RANGE] : null;
        },
        onHold: () => {},
        onDone: (p) => this.jam(p.id)
      }
    ];
    return this._inter;
  }
  /** Anyone hostile still standing on floor 59? */
  standing() { return G.hijackers.some((h) => h.hostile && Math.abs((h.floorY ?? h.pos.y) - F59) < 2); }

  jam(by, remote = false) {
    const d = this.rec;
    if (d.jammed || d.done) return;
    d.jammed = true;
    d.remaining += VA.JAM_ADD;
    this.jamT = 1.2;
    G.audio.sfx('hwDrillStop', { pos: this.vault.drill.tip.clone(), gain: 0.4, rate: 1.6 });
    G.bus.emit('drill:jam', { by, remaining: d.remaining, remote });
    if (G.hud) G.hud.toast('DRILL JAMMED — +1:00', '#56D8FF', 2);
    this.sync();
  }
  /** Stopped in time: the core is the squad's. */
  stop(by, remote = false) {
    const d = this.rec;
    if (d.done) return;
    d.done = true; d.stopped = true; d.stoppedLeft = d.remaining;
    this.running = false;
    const v = this.vault;
    v.drill.on = false;
    G.audio.loop('hwDrill', { gain: 0 });
    G.audio.sfx('hwDrillStop', { pos: v.drill.tip.clone(), gain: 1 });
    G.mission.highwire.core = 'secured';
    if (!remote) {
      G.phases.addScore(HW.scoring.drillStopped, 'DRILL STOPPED');
      G.phases.addScore(HW.scoring.coreSecured, 'DATA CORE SECURED');
      G.phases.objectiveDone('vault');
    }
    G.bus.emit('drill:done', { stopped: true, by, remaining: d.remaining, remote });
    if (G.hud) G.hud.banner('DATA CORE SECURED', 'The drill is stopped with ' + formatTime(d.remaining) + ' left', '#56D8FF');
  }
  /** Too late: the vault opens and Rook's team takes the core. */
  finish(remote = false) {
    const d = this.rec;
    if (d.done) return;
    d.done = true; d.stopped = false; d.remaining = 0;
    this.running = false;
    const v = this.vault;
    v.drill.on = false;
    v.core.visible = false;
    G.audio.loop('hwDrill', { gain: 0 });
    G.audio.sfx('hwLiftDoor', { pos: v.drill.tip.clone(), gain: 1.1, rate: 0.6 });
    G.mission.highwire.core = 'taken';
    G.bus.emit('drill:done', { stopped: false, remaining: 0, remote });
    if (G.hud) G.hud.banner('THE VAULT IS OPEN', 'Rook\'s team has the data core', '#FF4A3A');
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const v = this.vault;
    if (!v) return;
    const d = this.rec;
    if (this.running && G.mode !== 'client') {
      d.remaining = Math.max(0, d.remaining - dt);
      // the last minute ticks
      const s = Math.ceil(d.remaining);
      if (d.remaining < 60 && s !== this.tickAt) { this.tickAt = s; G.audio.sfx('hwDrillTick', { gain: 0.6 }); }
      if (G.time - this.syncAt >= VA.SYNC_EVERY) this.sync();
      if (d.remaining <= 0) this.finish();
    }
    if (this.jamT > 0) this.jamT -= dt;
    // sparks off the bit while it bites (only drawn while floor 59 is)
    if (v.drill.on && this.floorShown && G.fx) {
      this.sparkT -= dt;
      if (this.sparkT <= 0) {
        this.sparkT = 0.03;
        const t = v.drill.tip, n = this.jamT > 0 ? 1 : 3;
        for (let i = 0; i < n; i++) {
          _v.set(rnd(-1, 1), rnd(-0.2, 1), rnd(0.4, 1.4)).normalize().multiplyScalar(rnd(2, 5));
          G.fx.glow.emit(t.x, t.y, t.z + 0.02, _v.x, _v.y, _v.z, rnd(0.2, 0.55), 0.018, 0.008, '#FFF2C0', '#FF6A10', 1, 9.81, 0.4);
        }
      }
    }
  }
  /** The host's timer to everyone (every 5 s and on every change). */
  sync() {
    this.syncAt = G.time;
    const d = this.rec;
    G.bus.emit('drill:tick', { remaining: d.remaining, jammed: d.jammed });
  }
  /** The drill's whine where it is, while floor 59 is drawn and the bit turns. */
  frame() {
    const v = this.vault, a = G.audio;
    if (!v || !a) return;
    const on = v.drill.on && this.floorShown && G.phase !== 'MENU' && !G.cinematic;
    a.loop('hwDrill', on ? { gain: 1, pos: v.drill.tip.clone(), jam: this.jamT > 0, load: 0.5 + 0.5 * Math.sin((G.time || 0) * 1.3) } : { gain: 0 });
  }
  /** The timer for the HUD: seconds left, or null when not running. */
  get left() { return this.running || this.rec.done && this.rec.stopped ? this.rec.remaining : null; }
  dispose() { if (G.audio) G.audio.loop('hwDrill', { gain: 0 }); this._inter = null; }
}
