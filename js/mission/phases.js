// The mission state machine: MENU → LOBBY → BRIEFING → RAMP → FREEFALL → GRAPPLE → TOW → TRAVERSE → BREACH → INTERIOR →
// COCKPIT → RECOVERY → DEBRIEF. Exterior phases follow the local player's state; the rest are driven by mission events.
// Also owns seeding, checkpoints, slow motion, the solo ramp-opening sequence and real-time timers.
import { G } from '../state.js';
import { CONFIG, DIFFICULTY, WEATHER, CHECKPOINTS } from '../config.js';
import { mulberry32, dailySeed, clamp } from '../utils.js';
import { MissionEvents } from './events.js';
import { LocalPlayer, STATES } from '../entities/player.js';

const T = CONFIG.transport, GR = CONFIG.grapple, PL = CONFIG.player, S = CONFIG.seeds;

// The player's state → the phase it implies (exterior phases are per player; the local player drives the solo phase).
const STATE_PHASE = { lobby: 'LOBBY', freefall: 'FREEFALL', tow: 'TOW', roof: 'TRAVERSE', peek: 'TRAVERSE', override: 'TRAVERSE', rope: 'BREACH' };
// Music for each phase (modes the score knows).
const PHASE_MUSIC = { MENU: 'menu', LOBBY: 'lobby', BRIEFING: 'briefing', RAMP: null, FREEFALL: 'freefall', GRAPPLE: 'freefall', TOW: 'tow',
  TRAVERSE: 'traverse', BREACH: 'stealth', INTERIOR: null, COCKPIT: null, RECOVERY: 'recovery', DEBRIEF: 'sunrise' };

/** A fresh mission record (keeps the shape state.js documents). */
export function freshMission() {
  return {
    alert: 'silent', alarmEndsAt: null, hull: CONFIG.mission.HULL, civilianHits: 0, score: 0,
    checkpoint: null, zone: 'crewRest', breach: null, startedAt: G.time, endedAt: 0,
    stats: { shots: 0, hits: 0, headshots: 0, knifeKills: 0, zipTies: 0, neutralized: 0, civilianHits: 0, flashbangs: 0, hooksFired: 0, catches: {}, downs: 0, revives: 0 },
    medals: [], result: null, reason: '', diveStartedAt: 0, slowmo: null,
    tags: new Map(), outPlayers: new Set(), lanceProgress: 0, doorCut: false, vossDown: false,
    zonesAlarmed: new Set(), zonesCleared: new Set(), overrideProgress: 0, hatchOpen: false,
    anchorLine: null, cockpitBreachAt: 0,
    greenAt: null, jumpAt: null, roofAt: null, breachAt: null,
    points: [], wind: { speed: CONFIG.physics.AIR_SPEED, gust: 0, warn: 0 }
  };
}

export class PhaseMachine {
  constructor() {
    this.timers = [];
    this.slow = null;
    this.seq = null;          // solo ramp-opening sequence
    this.restarters = {};     // checkpoint id → fn(player) for checkpoints owned by later systems (crew rest, business)
    this.fadeEl = document.getElementById('fade');
    G.mission = freshMission();
    G.events = new MissionEvents();
    G.bus.on('catch', (d) => { this.addScore(d.points, d.grade === 'clean' ? 'Clean catch' : 'Rough catch'); G.mission.stats.catches[d.id] = d.grade; });
    G.bus.on('player:jump', () => { if (G.mission.jumpAt == null) G.mission.jumpAt = G.time; });
    G.bus.on('grapple:fire', () => { G.mission.stats.hooksFired++; });
  }

  // ---------------------------------------------------------------- phases
  go(name, data) {
    const prev = G.phase;
    if (prev === name) return;
    G.bus.emit('phase:exit', { phase: prev, next: name });
    G.phase = name; G.phaseTime = 0;
    const m = PHASE_MUSIC[name];
    if (m && G.audio) G.audio.musicMode(m);
    G.bus.emit('phase:enter', { phase: name, prev, data });
  }
  /** Map the local player's state onto the mission phase. */
  onPlayerState(p, name) {
    if (!p.local) return;
    let ph = STATE_PHASE[name];
    if (name === 'ramp') ph = G.mission.greenAt != null ? 'RAMP' : 'BRIEFING';
    if (name === 'freefall' && p.hook && p.hook.state === 'flying') ph = 'GRAPPLE';
    if (ph && (G.phase !== 'INTERIOR' && G.phase !== 'COCKPIT')) this.go(ph);
  }

  // ---------------------------------------------------------------- mission setup
  seedMission(seed) {
    if (seed === undefined || seed === null) seed = G.daily ? dailySeed() : (Math.random() * 0x7FFFFFFF) | 0;
    G.seed = seed >>> 0;
    G.rng.layout = mulberry32(G.seed ^ S.LAYOUT);
    G.rng.passengers = mulberry32(G.seed ^ S.PASSENGERS);
    G.rng.events = mulberry32(G.seed ^ S.EVENTS);
    G.rng.fx = mulberry32(G.seed ^ 0x7A7A);
  }
  /** Solo: build the local player, reset the mission and stand in the cargo bay. */
  startSolo(opts = {}) {
    G.mode = 'solo';
    G.difficulty = opts.difficulty || G.settings.difficulty || 'operator';
    if (!DIFFICULTY[G.difficulty]) G.difficulty = 'operator';
    G.daily = !!(opts.daily ?? G.settings.daily);
    if (opts.weather && WEATHER[opts.weather]) G.weather = opts.weather;
    this.seedMission(opts.seed);
    this.resetMission();
    const p = this.ensureLocal();
    p.resetForMission();
    this.go('LOBBY');
    p.setState('lobby');
    G.bus.emit('mission:setup', { seed: G.seed, difficulty: G.difficulty, weather: G.weather });
  }
  ensureLocal() {
    if (!G.local) {
      G.local = new LocalPlayer({ id: G.localId, slot: 0 });
      G.players.set(G.local.id, G.local);
    }
    return G.local;
  }
  resetMission() {
    const keepWind = G.mission && G.mission.wind;
    G.mission = freshMission();
    if (keepWind) G.mission.wind = keepWind;
    G.events.reset();
    this.timers.length = 0;
    this.endSlowMo();
    this.seq = null;
    const tr = G.world.transport;
    tr.setRamp(0); tr.setDoor(0); tr.setJumpLight('off'); tr.setDrift(false); tr.setInteriorLights(1);
    G.world.airliner.setHatch(0);
    if (G.world.mercer) G.world.mercer.setMode('lobby');
    G.bus.emit('mission:reset');
  }

  // ---------------------------------------------------------------- briefing and the ramp opening
  /** From the READY marker: the briefing cinematic (when present and not skipped by settings), then the ramp opening. */
  startBriefing() {
    const p = this.ensureLocal();
    this.go('BRIEFING');
    G.mission.startedAt = G.time;
    const cine = G.world.cine;
    if (cine && cine.playBriefing && G.settings.briefing !== 'short') {
      cine.playBriefing().then(() => this.greenLight());
      return;
    }
    // the short version: stand on the ramp while it opens, red light, then green
    p.setState('ramp');
    this.rampOpening();
  }
  /** About 12 s: the tail door lifts, the ramp lowers over 6 s, red light, Overlord's clearance, then GREEN. */
  rampOpening() {
    const tr = G.world.transport, a = G.audio;
    this.seq = { t: 0, steps: [
      [0.0, () => { a.say('ramp_mercer_01'); a.sfx('hiss', { gain: 0.8 }); a.loop('ramp', { gain: 0.8 }); a.cue('riser'); }],
      [1.0, () => { tr.setJumpLight('red'); a.sfx('rampClunk'); }],
      [3.5, () => a.say('ramp_mercer_02')],
      [7.0, () => { a.loop('ramp', { gain: 0 }); a.sfx('rampClunk', { gain: 1 }); a.say('ramp_overlord_01', { radio: true }); }],
      [12.0, () => this.greenLight()]
    ], i: 0 };
    tr.setInteriorLights(0.8);
  }
  /** GREEN LIGHT: the biggest hit, control passes to the players. */
  greenLight() {
    const tr = G.world.transport, a = G.audio;
    this.seq = null;
    tr.setRamp(1); tr.setDoor(1); tr.setJumpLight('green'); tr.setDrift(true); tr.setInteriorLights(0.5);
    a.loop('ramp', { gain: 0 });
    a.sfx('greenLight'); a.say('ramp_mercer_03', { now: true }); a.cue('greenLight');
    G.mission.greenAt = G.time;
    if (!G.mission.checkpoint) this.checkpoint('ramp', true);
    const p = G.local;
    if (p && p.state !== 'ramp') p.setState('ramp');
    this.go('RAMP');
    G.bus.emit('greenLight');
  }
  stepSequence(dt) {
    const s = this.seq;
    if (!s) return;
    s.t += dt;
    const tr = G.world.transport;
    tr.setDoor(clamp(s.t / 4, 0, 1));
    tr.setRamp(clamp((s.t - 1) / 6, 0, 1));
    while (s.i < s.steps.length && s.t >= s.steps[s.i][0]) { const fn = s.steps[s.i][1]; s.i++; fn(); if (!this.seq) return; }
    if (G.input.pressed('skip') && s.t > 0.5 && s.t < 11) this.greenLight();
  }

  // ---------------------------------------------------------------- checkpoints
  checkpoint(id, silent = false) {
    G.mission.checkpoint = id;
    if (id === 'roof') G.mission.roofAt = G.time;
    G.bus.emit('checkpoint', { id });
    if (!silent && G.hud) G.hud.toast('CHECKPOINT — ' + (CHECKPOINTS[id] ? CHECKPOINTS[id].name : id.toUpperCase()), '#56D8FF', 2);
  }
  /** A player is out (reserve chute or killed): solo restarts from the last checkpoint; online they spectate. */
  onPlayerOut(p) {
    if (!p.local) return;
    if (G.mode === 'solo') this.restartCheckpoint();
    else G.bus.emit('player:spectate', { id: p.id });
  }
  restartCheckpoint() {
    const p = this.ensureLocal();
    const id = G.mission.checkpoint || 'ramp';
    this.fade(1, 0.45);
    this.after(0.55, () => {
      this.endSlowMo();
      G.audio.stopVoices();
      G.events.reset();
      p.health = PL.HEALTH; p.stun = 0; p.hurtFlash = 0; p.body.tumble = 0;
      p.hook.stow(); p.line.reset(); p.lineMesh.hide(); p.hookMesh.hide();
      G.mission.outPlayers.delete(p.id);
      if (id === 'ramp') {
        p.resetForMission();
        const tr = G.world.transport;
        tr.setDrift(false); tr.setDrift(true);
        G.mission.greenAt = G.time;
        p.setState('ramp');
        this.go('RAMP');
        G.audio.musicMode('freefall');
      } else if (id === 'roof') {
        p.heads = GR.HEADS;
        p.setState('roof', { checkpoint: true });
      } else if (this.restarters[id]) this.restarters[id](p);
      G.bus.emit('checkpoint:restart', { id });
      this.fade(0, 0.6);
    });
  }
  /** The rope slide is over: the player is standing in the crew rest. The cabin systems take over. */
  breachDone(p) {
    G.mission.breachAt = G.time;
    G.mission.hatchOpen = true;
    if (G.render && G.render.lens.streak) G.render.lens.streak.value = 0;
    this.checkpoint('crewRest');
    G.bus.emit('breach:done', { id: p.id });
    if (STATES.interior) p.setState('interior', { from: 'rope' });
    this.go('INTERIOR');
  }

  // ---------------------------------------------------------------- slow motion, fades, score, timers
  slowMo(scale, seconds) {
    G.timeScale = scale;
    this.slow = { left: seconds };
    G.mission.slowmo = { scale, until: G.realTime + seconds };
    if (G.audio) G.audio.setSlowMo(true);
  }
  endSlowMo() {
    if (!this.slow && G.timeScale === 1) return;
    this.slow = null; G.timeScale = 1; G.mission.slowmo = null;
    if (G.audio) G.audio.setSlowMo(false);
  }
  fade(to, seconds = 0.4) {
    const el = this.fadeEl;
    el.style.transition = 'opacity ' + seconds + 's';
    el.style.opacity = String(to);
  }
  addScore(points, label) {
    const m = G.mission;
    const mult = CONFIG.scoring.MULT[G.difficulty] || 1;
    const pts = Math.round(points * mult);
    m.score += pts;
    m.points.push({ t: G.time, points: pts, label });
    G.bus.emit('score', { points: pts, label, total: m.score });
  }
  /** Run fn after `seconds` of unscaled simulation time (pauses with the game). */
  after(seconds, fn) { this.timers.push({ left: seconds, fn }); }

  step(dt) {
    const real = CONFIG.DT;
    if (this.slow) { this.slow.left -= real; if (this.slow.left <= 0) this.endSlowMo(); }
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.left -= real;
      if (t.left <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    this.stepSequence(real);
    if (G.phase !== 'MENU') G.events.step(dt);
  }
}
