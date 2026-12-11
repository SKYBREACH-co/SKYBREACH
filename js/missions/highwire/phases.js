// Mission 2's phase machine: the shared contract the player, menus and HUD call (go, startSolo, quitToTitle,
// checkpoint, restartCheckpoint, onPlayerState, onPlayerOut, slowMo, fade, after, addScore, step) over Operation
// Highwire's own phases. Slow motion, fades and timers are Mission 1's, borrowed unchanged.
import { G } from '../../state.js';
import { CONFIG, DIFFICULTY } from '../../config.js';
import { mulberry32, dailySeed } from '../../utils.js';
import { PhaseMachine } from '../../mission/phases.js';
import { LocalPlayer } from '../../entities/player.js';
import { HW } from './config.js';
import { hwOffAll } from './hwbus.js';

const PM = PhaseMachine.prototype;

/** Mission 2's game state (Code architecture: G.mission.highwire) plus the fields every mission record has. */
export function freshHighwire() {
  return {
    alert: 'silent', alarm: false, civilianHits: 0, score: 0, checkpoint: null, startedAt: G.time, endedAt: 0,
    stats: { shots: 0, hits: 0, headshots: 0, knifeKills: 0, zipTies: 0, neutralised: 0, civilianHits: 0, flashbangs: 0, downs: 0, revives: 0,
      sentries: 0, sentryHeads: 0, ropes: {}, hostagesSafe: 0 },
    medals: [], result: null, reason: '', slowmo: null, points: [], outPlayers: new Set(), tags: new Map(),
    zonesAlarmed: new Set(), zonesCleared: new Set(),
    highwire: {
      power: true, alarm: false,
      drill: { remaining: HW.vault.DRILL, jammed: false, done: false },
      wraith1Hull: HW.heli.HULL,
      corsair: { state: 'away', t0: 0, tailRotorHp: HW.finale.ROTOR_HP },
      charges: {},
      wires: { T1: 'armed', T2: 'armed' },
      card: false, core: 'vault',
      hostagesAlive: HW.lounge.HOSTAGES.rows * HW.lounge.HOSTAGES.cols, marsh: 'hostage', rook: 'free'
    }
  };
}

export class HighwirePhases {
  constructor(mission) {
    this.mission = mission;
    this.timers = [];
    this.slow = null;
    this.restarters = {};
    this.fadeEl = document.getElementById('fade');
    G.mission = freshHighwire();
    G.events = { step() {}, reset() {} };
    G.phase = 'MENU';
  }

  // ---------------------------------------------------------------- phases
  go(name, data) {
    const prev = G.phase;
    if (prev === name) return;
    G.bus.emit('phase:exit', { phase: prev, next: name });
    G.phase = name; G.phaseTime = 0;
    G.bus.emit('phase:enter', { phase: name, prev, data });
  }
  onPlayerState() {}

  // ---------------------------------------------------------------- setup
  seedMission(seed) {
    if (seed === undefined || seed === null) seed = G.daily ? dailySeed() : (Math.random() * 0x7FFFFFFF) | 0;
    G.seed = seed >>> 0;
    G.rng.layout = mulberry32(G.seed ^ 0x4857);
    G.rng.passengers = mulberry32(G.seed ^ 0x6A11);
    G.rng.events = mulberry32(G.seed ^ 0x51A0);
    G.rng.fx = mulberry32(G.seed ^ 0x7A7A);
  }
  ensureLocal() {
    if (!G.local) { G.local = new LocalPlayer({ id: G.localId, slot: 0 }); G.players.set(G.local.id, G.local); }
    return G.local;
  }
  resetMission() {
    G.mission = freshHighwire();
    this.timers.length = 0;
    this.endSlowMo();
    G.bus.emit('mission:reset');
  }
  /** Solo: seed, reset and fly the camera over the roof of Halcyon Tower in the storm. */
  startSolo(opts = {}) {
    G.mode = 'solo';
    G.difficulty = opts.difficulty || G.settings.difficulty || 'operator';
    if (!DIFFICULTY[G.difficulty]) G.difficulty = 'operator';
    G.daily = !!opts.daily;
    G.weather = 'storm';
    this.seedMission(opts.seed);
    this.resetMission();
    this.ensureLocal().setState('menu');
    this.go('OVERWATCH');
    G.rig.setMode('debug', { space: null });
    G.rig.localPos.set(-40, 22, 70);
    G.rig.yaw = -0.5; G.rig.pitch = -0.25;
    // the helicopters fly their whole programme: the run in, the orbits, the hover, the Corsair's arrival and lift-off
    const f = G.world.tower.fleet;
    f.toAirStation();
    f.briefing(70);
    this.after(150, () => f.ropeHover().then(() => this.after(20, () => f.holdOrbit())));
    this.after(160, () => f.corsairArrive().then(() => this.after(15, () => f.corsairLift())));
    if (G.hud) G.hud.toast('HALCYON TOWER — FLIGHT CAMERA', '#19D3C5', 4);
  }
  quitToTitle() {
    G.paused = false;
    this.resetMission();
    G.cinematic = false;
    const a = G.audio;
    if (a) { a.stopVoices(); a.stopAllLoops(); a.setSpace('outside'); }
    if (G.render) { G.render.setLetterbox(false); G.render.setNVG(false); G.render.lens.damage.value = 0; G.render.lens.pulse.value = 0; G.render.lens.rain.value = 0; }
    if (G.local) G.local.setState('menu');
    if (G.combat) G.combat.setEnabled(false);
    G.mode = 'solo';
    this.go('MENU');
    this.mission.titleCamera(G);
    if (a) a.musicMode('menu');
  }

  // ---------------------------------------------------------------- checkpoints
  checkpoint(id, silent = false) {
    G.mission.checkpoint = id;
    G.bus.emit('checkpoint', { id });
    const cp = HW.checkpoints[id];
    if (!silent && G.hud) G.hud.toast('CHECKPOINT — ' + (cp ? cp.name : id.toUpperCase()), '#56D8FF', 2);
  }
  onPlayerOut(p) {
    if (!p.local) return;
    if (G.mode === 'solo') this.restartCheckpoint();
    else G.bus.emit('player:spectate', { id: p.id });
  }
  restartCheckpoint() {
    const id = G.mission.checkpoint;
    if (id && this.restarters[id]) { this.fade(1, 0.45); this.after(0.55, () => { this.endSlowMo(); this.restarters[id](this.ensureLocal()); this.fade(0, 0.6); }); }
  }

  // ---------------------------------------------------------------- borrowed from Mission 1
  slowMo(scale, seconds) { PM.slowMo.call(this, scale, seconds); }
  endSlowMo() { PM.endSlowMo.call(this); }
  fade(to, seconds) { PM.fade.call(this, to, seconds); }
  after(seconds, fn) { PM.after.call(this, seconds, fn); }
  addScore(points, label) {
    const m = G.mission;
    const pts = Math.round(points * (CONFIG.scoring.MULT[G.difficulty] || 1));
    m.score += pts;
    m.points.push({ t: G.time, points: pts, label });
    G.bus.emit('score', { points: pts, label, total: m.score });
  }

  step(dt) {
    const real = CONFIG.DT;
    if (this.slow) { this.slow.left -= real; if (this.slow.left <= 0) this.endSlowMo(); }
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.left -= real;
      if (t.left <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    G.phaseTime = (G.phaseTime || 0) + dt;
  }
  frame() {}
  dispose() { hwOffAll(); this.timers.length = 0; }
}
