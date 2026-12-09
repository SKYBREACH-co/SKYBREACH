// The mission state machine: MENU → LOBBY → BRIEFING → RAMP → FREEFALL → GRAPPLE → TOW → TRAVERSE → BREACH → INTERIOR →
// COCKPIT → RECOVERY → DEBRIEF. Exterior phases follow the local player's state; the rest are driven by mission events.
// Also owns seeding, checkpoints, slow motion, fades and real-time timers.
import { G } from '../state.js';
import { CONFIG, DIFFICULTY, WEATHER, CHECKPOINTS } from '../config.js';
import { mulberry32, dailySeed } from '../utils.js';
import { MissionEvents } from './events.js';
import { LocalPlayer, STATES } from '../entities/player.js';

const T = CONFIG.transport, GR = CONFIG.grapple, PL = CONFIG.player, S = CONFIG.seeds;

// The player's state → the phase it implies (exterior phases are per player; the local player drives the solo phase).
const STATE_PHASE = { lobby: 'LOBBY', briefing: 'BRIEFING', freefall: 'FREEFALL', tow: 'TOW', roof: 'TRAVERSE', peek: 'TRAVERSE', override: 'TRAVERSE', rope: 'BREACH' };
// Music for each phase (modes the score knows).
const PHASE_MUSIC = { MENU: 'menu', LOBBY: 'lobby', BRIEFING: 'briefing', RAMP: null, FREEFALL: 'freefall', GRAPPLE: 'freefall', TOW: 'tow',
  TRAVERSE: 'traverse', BREACH: 'stealth', INTERIOR: null, COCKPIT: null, RECOVERY: 'recovery', DEBRIEF: 'sunrise' };

/** A fresh mission record (keeps the shape state.js documents). */
export function freshMission() {
  return {
    alert: 'silent', alarmEndsAt: null, hull: CONFIG.mission.HULL, civilianHits: 0, score: 0,
    checkpoint: null, zone: 'crewRest', breach: null, startedAt: G.time, endedAt: 0,
    stats: { shots: 0, hits: 0, headshots: 0, knifeKills: 0, zipTies: 0, neutralised: 0, civilianHits: 0, flashbangs: 0, hooksFired: 0, catches: {}, downs: 0, revives: 0 },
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
    const env = G.world.env;
    if (env && env.state.weather !== G.weather) env.setWeather(G.weather);
    this.seedMission(opts.seed);
    this.resetMission();
    const p = this.ensureLocal();
    p.resetForMission();
    this.go('LOBBY');
    p.setState('lobby');
    G.bus.emit('mission:setup', { seed: G.seed, difficulty: G.difficulty, weather: G.weather });
  }
  /** Online: the room's settings (from its meta) and its seed, so every screen builds the same layout. */
  applyRoomSettings(meta) {
    G.difficulty = DIFFICULTY[meta.difficulty] ? meta.difficulty : 'operator';
    G.daily = false;
    if (meta.weather && WEATHER[meta.weather]) G.weather = meta.weather;
    const env = G.world.env;
    if (env && env.state.weather !== G.weather) env.setWeather(G.weather);
    this.seedMission(meta.seed >>> 0);
    this.resetMission();
    const p = this.ensureLocal();
    if (G.phase !== 'LOBBY' || p.state !== 'lobby') { p.resetForMission(); this.go('LOBBY'); p.setState('lobby'); }
    G.bus.emit('mission:setup', { seed: G.seed, difficulty: G.difficulty, weather: G.weather });
  }
  /** Online: into the room's lobby (after HOST or JOIN, and after every mission). */
  startOnline(meta) {
    const p = this.ensureLocal();
    p.ready = false;
    p.applyLook();             // callsign, role and this seat's stripe
    this.go('MENU');
    this.applyRoomSettings(meta);
    p.resetForMission();
    this.go('LOBBY');
    p.setState('lobby');
  }
  /** Wind the mission down for the title screen: cutscenes, sounds and the cabin stop, the operator leaves the bay. */
  quitToTitle() {
    G.paused = false;
    this.resetMission();
    G.cinematic = false;
    const a = G.audio;
    if (a) { a.stopVoices(); a.stopAllLoops(); a.setSpace('outside'); }
    if (G.render) { G.render.setLetterbox(false); G.render.setNVG(false); G.render.lens.damage.value = 0; G.render.lens.pulse.value = 0; }
    if (G.local) G.local.setState('menu');
    if (G.combat) G.combat.setEnabled(false);
    G.mode = 'solo';
    this.go('MENU');
    G.rig.setMode('orbit', { space: null });
    G.rig.target.set(0, 0, 0);
    if (a) a.musicMode('menu');
  }
  ensureLocal() {
    if (!G.local) {
      G.local = new LocalPlayer({ id: G.localId, slot: 0 });
      G.players.set(G.local.id, G.local);
    }
    return G.local;
  }
  resetMission() {
    if (G.world.cine) G.world.cine.stop();
    const keepWind = G.mission && G.mission.wind;
    G.mission = freshMission();
    if (keepWind) G.mission.wind = keepWind;
    G.events.reset();
    this.timers.length = 0;
    this.endSlowMo();
    const tr = G.world.transport;
    tr.setRamp(0); tr.setDoor(0); tr.setJumpLight('off'); tr.setDrift(false); tr.setInteriorLights(1);
    G.world.airliner.setHatch(0);
    if (G.world.cabin) { G.world.cabin.reset(); G.world.cabin.setActive(false); }
    if (G.world.mercer) G.world.mercer.setMode('lobby');
    G.bus.emit('mission:reset');
  }

  // ---------------------------------------------------------------- briefing and the ramp opening
  /** From the READY marker: the briefing cinematic (full or the 25 s short version from the ramp opening). */
  startBriefing() {
    this.ensureLocal();
    this.go('BRIEFING');
    G.mission.startedAt = G.time;
    // the cinematic seats the squad, plays the briefing (or the short version), and calls greenLight() on the hit
    G.world.cine.playBriefing({ short: G.settings.briefing === 'short' });
  }
  /** GREEN LIGHT: the biggest hit, control passes to the players. */
  greenLight() {
    const tr = G.world.transport, a = G.audio;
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
      if ((id === 'ramp' || id === 'roof') && G.world.cabin) G.world.cabin.setActive(false);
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
    if (G.phase !== 'MENU') G.events.step(dt);
    this.stepDawn();
  }
  /** Pre-Dawn: from the green light the sky lightens towards sunrise (the debrief's sunrise carries on from here). */
  stepDawn() {
    const w = WEATHER[G.weather], m = G.mission, env = G.world.env;
    if (!w || !w.dawn || !env || !m || m.greenAt == null || G.phase === 'DEBRIEF' || G.phase === 'LOBBY' || G.phase === 'MENU' || G.phase === 'BRIEFING') return;
    const k = Math.min(1, Math.max(0, (G.time - m.greenAt) / (w.minutes * 60)));
    const t = w.from + (w.to - w.from) * k * k * (3 - 2 * k);
    if (Math.abs(t - (env.state.dawn || 0)) > 0.002) env.setTimeOfDay(t);
  }
}
