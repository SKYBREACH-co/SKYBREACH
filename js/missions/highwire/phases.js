// Mission 2's phase machine: the shared contract the player, menus and HUD call (go, startSolo, quitToTitle,
// checkpoint, restartCheckpoint, onPlayerState, onPlayerOut, slowMo, fade, after, addScore, fail, step) over
// Operation Highwire's own phases: COLD_OPEN, LOBBY, BRIEFING, OVERWATCH (the sentries, the tower's alert and Wraith
// 1's hull), FASTROPE (the run in, the hover and the ropes), ROOF, PLANT (the optional power cut, per player: solo
// changes the phase, online it is the player's own sub-state of the roof), RAPPEL (the anchors, the charges and the
// window Sync Breach), SKYLOUNGE, EXEC (Rook's card, the lift doors), SHAFT (the descent and the door Sync Breach),
// VAULT (the drill), ROOK_REVEAL (the CCTV cutscene), FINALE (Rook, Marsh and the Corsair on the roof: the stair B
// checkpoint), CRASH (the tail rotor gone: the spin, the crash, the arrest or the kill), EXTRACTION (the cutscene)
// and DEBRIEF (the score screen with Mission 2's medals). A checkpoint keeps what a restart needs (the score, the
// survivors, the alert, the glass, the mains, the card and the shaft's doors). Slow motion, fades and timers are Mission 1's, borrowed unchanged, plus
// an eased return from slow motion for the breach.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG, DIFFICULTY } from '../../config.js';
import { mulberry32, dailySeed } from '../../utils.js';
import { PhaseMachine } from '../../mission/phases.js';
import { LocalPlayer } from '../../entities/player.js';
import { HW } from './config.js';
import { hwOffAll } from './hwbus.js';
import { Overwatch } from './systems/overwatch.js';
import { Insertion } from './systems/insertion.js';
import { RoofSystem } from './systems/roof.js';
import { RappelSystem } from './systems/rappel.js';
import { RouteSystem } from './systems/route.js';
import { LiftShaftSystem } from './systems/liftshaft.js';
import { FightSystem } from './systems/fight.js';
import { GrenadeSystem } from './systems/grenades.js';
import { TrapSystem } from './systems/traps.js';
import { DrillSystem } from './systems/drill.js';
import { HawkCall } from './systems/overwatch.js';
import { FinaleSystem } from './systems/finale.js';
import { tally } from './scoring.js';
import { HighwireDebrief } from './debrief.js';
import { spawnAll } from './spawns.js';
import { Guide } from './systems/guide.js';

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
      loungeBreachAt: null, vaultBreachAt: null,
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
    this.overwatch = new Overwatch(mission);
    this.insertion = new Insertion(mission);
    this.roof = new RoofSystem(mission);
    this.rappel = new RappelSystem(mission);
    this.route = new RouteSystem(mission);
    this.liftshaft = new LiftShaftSystem(mission);
    this.fight = new FightSystem(mission);
    this.grenades = new GrenadeSystem(mission);
    this.traps = new TrapSystem(mission);
    this.drill = new DrillSystem(mission);
    this.hawk = new HawkCall(this.overwatch);
    this.finale = new FinaleSystem(mission);
    this.debrief = new HighwireDebrief();
    this.guide = new Guide(mission);
    this.revealDue = false;
    this.snaps = {};
    this.restarters.orbit = () => this.restartOrbit();
    this.restarters.roof = () => this.restartRoof();
    this.restarters.balcony = () => this.restartBalcony();
    this.restarters.vault = () => this.restartVault();
    this.restarters.stairB = () => this.restartStairB();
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
    if (this.cine) this.cine.stop();
    G.mission = freshHighwire();
    this.timers.length = 0;
    this.endSlowMo();
    this.failed = null;
    this.revealDue = false;
    if (this.debrief) this.debrief.stop();
    if (this.w && this.w.storm) this.w.storm.setClear(0);
    if (G.hud) G.hud.hideFail();
    if (this.overwatch) this.overwatch.stop();
    if (this.insertion) this.insertion.reset();
    if (this.roof) this.roof.reset();
    if (this.rappel) this.rappel.reset();
    this.resetFloors();
    if (this.glass) this.glass.reset();
    this.snaps = {};
    G.bus.emit('mission:reset');
  }
  /** Hostiles for the difficulty, placed from the layout seed (the sentries stand on the roof from the start). */
  spawnAll(difficulty = G.difficulty, rng = G.rng.layout, o = {}) { spawnAll(this.w, difficulty, rng, o); }
  /**
   * Solo: seed and reset, then the cold open (opts.coldOpen: Mission 2 chosen in Mission Select) or straight into the
   * air station lobby (a restart, or the lobby's own mission setup).
   */
  startSolo(opts = {}) {
    G.mode = 'solo';
    G.difficulty = opts.difficulty || G.settings.difficulty || 'operator';
    if (!DIFFICULTY[G.difficulty]) G.difficulty = 'operator';
    G.daily = !!opts.daily;
    G.weather = 'storm';
    this.seedMission(opts.seed);
    this.resetMission();
    this.spawnAll();
    const p = this.ensureLocal();
    p.resetForMission();
    p.ready = false;
    G.bus.emit('mission:setup', { seed: G.seed, difficulty: G.difficulty, weather: G.weather });
    if (opts.coldOpen) this.playColdOpen();
    else this.enterLobby();
  }
  get w() { return this.mission.w; }
  get cine() { return this.mission.cine; }

  /** COLD_OPEN: "The Gala". Ends or skipped → LOBBY. */
  playColdOpen() {
    this.go('COLD_OPEN');
    this.ensureLocal().setState('menu');
    this.cine.play('coldOpen').then(() => { if (G.phase === 'COLD_OPEN') this.enterLobby(); });
  }
  /** LOBBY: Port Calder Air Station, both Wraiths on the apron with their doors open and rotors turning. */
  enterLobby() {
    const w = this.w, f = w.fleet;
    this.cine.stop();
    this.go('LOBBY');
    w.station.group.visible = true;
    w.storm.shelters[0] = w.station.shelter;
    f.toAirStation();
    for (const h of [f.w1, f.w2]) { h.m.setDoor('left', 1); h.m.setDoor('right', 1); h.m.cabinLight.intensity = 0; }
    f.setRiding(null);
    const a = G.audio;
    a.setSpace('outside');
    a.musicMode('hwLobby');
    const p = this.ensureLocal();
    p.ready = false;
    p.setState('hwLobby');
  }
  /** BRIEFING: "Wraith Inbound" (solo START, or the host's START with everyone aboard). Doors open → OVERWATCH. */
  startBriefing() {
    if (G.phase !== 'LOBBY') return;
    this.ensureLocal();
    this.go('BRIEFING');
    G.mission.startedAt = G.time;
    this.cine.play('briefing').then(() => { if (G.phase === 'BRIEFING') this.beginOverwatch(); });
  }
  /**
   * OVERWATCH: Wraith 1 in its orbit with the left door open, the squad kneeling in the door with MR-12s (the
   * Overwatch role rides Wraith 2), two laps to clear the roof. All sentries down, or lap 2 ends → FASTROPE.
   */
  beginOverwatch() {
    const w = this.w;
    this.go('OVERWATCH');
    w.station.group.visible = false;
    w.storm.shelters[0] = null;
    G.mission.checkpoint = 'orbit';
    this.overwatch.start();
    const p = this.ensureLocal();
    if (p.hwSeat && p.hwSeat.heli === 'wraith2') p.setState('hwSeated', { heli: 'wraith2', side: 'left' });
    else p.setState('hwSniping', { spot: p.slot || 0 });
    G.audio.musicMode('hwOverwatch');
    if (G.hud) G.hud.banner('OVERWATCH', 'Take the rooftop sentries before they spot Wraith 1', '#56D8FF');
  }
  /** The orbit ends: every sentry down, or the second lap flown. Wraith 1 runs in to the fast-rope hover. */
  endOverwatch(why) {
    if (G.phase !== 'OVERWATCH') return;
    this.overwatch.stop();
    const m = G.mission, st = m.stats;
    if (why === 'clear') this.objectiveDone('sentries');
    G.bus.emit('overwatch:end', { why, sentries: st.sentries });
    this.beginFastrope();
  }
  /**
   * FASTROPE: Wraith 1 flares into its hover 9 m over the helipad (y 15), facing north, the squad kneeling in its side
   * doors; the ropes go out at the hover (systems/insertion.js). The Overwatch role stays aboard Wraith 2.
   */
  beginFastrope() {
    const w = this.w, f = w.fleet;
    this.go('FASTROPE');
    const p = this.ensureLocal();
    if (p.hwSeat && p.hwSeat.heli === 'wraith2') p.setState('hwSeated', { heli: 'wraith2', side: 'left' });
    else p.setState('hwDoor');
    this.insertion.start();
    G.audio.musicMode('hwDrums');
    if (G.hud) G.hud.banner('FAST-ROPE', 'W slide · Shift brake · land at 4 m/s or less', '#56D8FF');
    f.ropeHover().then(() => { if (G.phase === 'FASTROPE') G.bus.emit('heli:hover', { id: 'wraith1' }); });
  }
  /** ROOF: everyone still in the fight is on the deck; the ropes are let go and Wraith 1 pulls off to its holding orbit. */
  beginRoof() {
    if (G.phase !== 'FASTROPE') return;
    this.go('ROOF');
    this.objectiveDone('fastrope');
    this.w.fleet.holdOrbit();
    G.audio.musicMode('hwStorm');
    if (G.hud) G.hud.banner('ROOF', 'Secure the roof: the helipad, the bulkhead, the HVAC and the BMU gantry', '#56D8FF');
  }
  /** RAPPEL: the whole squad clipped on at the south anchors (systems/rappel.js). Charges on the glass, then BREACH. */
  beginRappel() {
    if (G.phase !== 'ROOF') return;
    this.go('RAPPEL');
    this.objectiveDone('roof');
    G.audio.musicMode('hwRiser');
    if (G.hud) G.hud.banner('RAPPEL', 'W lower · S climb · A / D sideways · Shift brake · Space push off · hold F at the window for the charge', '#56D8FF');
  }
  /**
   * SKYLOUNGE: BREACH with every charge armed. The squad swings in through the blown panes in slow motion; the
   * mezzanine checkpoint comes once everyone is up on the balcony.
   */
  beginSkylounge(by) {
    if (G.phase !== 'RAPPEL') return;
    this.go('SKYLOUNGE', { by });
    this.w.fleet.hawkHover();
    G.audio.musicMode('hwCombat');
    G.audio.cue('breach');
    if (G.hud) G.hud.banner('SKY LOUNGE', 'Clear the hostiles on both levels · ninety-six hostages in the hall', '#FF4A3A');
  }
  /**
   * PLANT (optional): a player down the stair bulkhead from the roof, in first person on floor 63. Solo, the phase
   * itself; online, the player's own sub-state while the squad's phase stays ROOF. Machinery drones.
   */
  enterPlant(p) {
    if (!p.local || p.hwPlant) return;
    p.hwPlant = true;
    if (G.mode === 'solo' && G.phase === 'ROOF') this.go('PLANT');
    G.audio.musicMode('hwMachinery');
    if (!this.plantSeen && G.hud) { this.plantSeen = true; G.hud.banner('PLANT ROOM', 'Floor 63 · the main breaker in the switchgear: hold F for 3 s to cut the power', '#56D8FF'); }
  }
  /** Back up the bulkhead on to the roof (with the power cut, or early): ROOF again. */
  leavePlant(p) {
    if (!p.local || !p.hwPlant) return;
    p.hwPlant = false;
    if (G.phase === 'PLANT') this.go('ROOF');
    const music = { ROOF: 'hwStorm', FASTROPE: 'hwDrums', RAPPEL: 'hwRiser' }[G.phase];
    if (music) G.audio.musicMode(music);
  }
  /** EXEC: the Sky Lounge secure. Up stair A to floor 62: the stealth layer if the power is cut, the combat layer if not. */
  beginExec() {
    if (G.phase !== 'SKYLOUNGE') return;
    this.go('EXEC');
    this.objectiveDone('hostages');
    G.bus.emit('skylounge:secure', {});
    G.audio.say('hw_mercer_secure');
    G.audio.musicMode(G.mission.highwire.power ? 'hwCombat' : 'hwStealth');
    if (G.hud) G.hud.banner('EXECUTIVE FLOOR', 'Up stair A to floor 62 · take Rook\'s access card from his office', '#56D8FF');
  }
  /** SHAFT: the floor 62 doors pried open. Clip on to the beam and down 12.6 m to floor 59. */
  beginShaft(by) {
    if (G.phase !== 'EXEC') return;
    this.go('SHAFT', { by });
    G.audio.musicMode('hwShaft');
    if (G.hud) G.hud.banner('LIFT SHAFT', 'F clip on · W lower · Shift brake · door charge on the floor 59 doors, then BREACH', '#56D8FF');
  }
  /** VAULT: the floor 59 breach triggered (BREACH with every door charge armed). */
  beginVault(by) {
    if (G.phase !== 'SHAFT') return;
    this.go('VAULT', { by });
    this.drill.start();
    G.audio.musicMode('hwVault');
    G.audio.cue('breach');
    if (G.hud) G.hud.banner('VAULT FLOOR', 'Floor 59 · clear the vault crew and stop the drill', '#FF4A3A');
  }
  /**
   * ROOK_REVEAL: the vault ends (the drill stopped and the core secured, or the drill finished with floor 59 clear).
   * The finale's cast takes its places and the Corsair starts its descent while the CCTV cutscene plays; anyone left
   * standing on floor 59 stays behind there. Cutscene ends → FINALE.
   */
  beginReveal() {
    if (G.phase !== 'VAULT' || G.mission.result) return;
    this.go('ROOK_REVEAL');
    const p = this.ensureLocal();
    this.leaveVault();
    this.finale.prepare(false);
    p.locked = true;
    if (G.combat) G.combat.setEnabled(false);
    this.cine.play('reveal').then(() => { if (G.phase === 'ROOK_REVEAL') this.beginFinale(); });
  }
  /** The squad gone up stair B: whoever still stands on floor 59 is left there (out of the rest of the mission). */
  leaveVault() {
    const y59 = HW.levels.f59.floor;
    const stay = (h) => !(Math.abs((h.floorY ?? h.pos.y) - y59) < 1.5);
    for (const h of G.hijackers) if (!stay(h)) h.dispose();
    G.hijackers = G.hijackers.filter(stay);
  }
  /**
   * FINALE: out of the stair B door on to the roof in first person, in the worst of the storm. The stair B checkpoint.
   * Tail rotor destroyed → CRASH; the Corsair past 60 m → fail.
   */
  beginFinale() {
    const p = this.ensureLocal(), cp = HW.checkpoints.stairB;
    this.go('FINALE');
    this.finale.begin();
    p.locked = false;
    p.setState('hwInside', { pos: new THREE.Vector3(...cp.pos), yaw: cp.yaw });
    this.checkpoint('stairB');
    G.audio.musicMode('hwFinale');
    G.audio.setMusic(1);
    if (G.hud) G.hud.banner('THE ROOF', 'Stop Rook before the Corsair gets away · its tail rotor, or call Hawk (' + G.input.keyLabel('comms') + ')', '#FF4A3A');
  }
  /** CRASH: the tail rotor destroyed (systems/finale.js runs the spin, the crash, the wide shot and the fire). */
  beginCrash(who) {
    if (G.phase !== 'FINALE') return;
    this.go('CRASH', { by: who });
    this.objectiveDone('rook');
    G.audio.musicMode('hwCrash');
    this.finale.startWide();
  }
  /** EXTRACTION: Rook dealt with ('arrest' or 'kill'). The cutscene, then the debrief. */
  beginExtraction(how) {
    if (G.phase !== 'CRASH' || G.mission.result) return;
    const m = G.mission, p = this.ensureLocal();
    m.endedAt = G.time;
    m.highwire.marsh = m.highwire.marsh === 'dead' ? 'dead' : 'safe';
    this.go('EXTRACTION', { how });
    this.endSlowMo();
    if (this.finale.wide) this.finale.endWide();
    // the cutscene has the camera from here (the squad on the deck are its own figures)
    p.setState('menu');
    p.locked = true;
    if (G.combat) G.combat.setEnabled(false);
    G.bus.emit('mission:extraction', { how });
    this.cine.play('extraction').then(() => { if (G.phase === 'EXTRACTION') this.beginDebrief(); });
  }
  /** DEBRIEF: the tally (the end-of-mission points, the rating, the medals, saved) and the score screen. */
  beginDebrief() {
    if (G.phase !== 'EXTRACTION') return;
    const m = G.mission;
    this.go('DEBRIEF');
    m.result = 'complete';
    const sum = tally();
    G.bus.emit('mission:complete', { score: sum.score, rating: sum.rating, medals: sum.medals });
    G.audio.musicMode('hwQuiet');
    const p = this.ensureLocal();
    p.locked = true;
    this.debrief.play(sum);
  }
  /** The things a player can hold F for: the breaker, Rook's card, the lift doors, the wires, the drill, Rook's arrest and the core. */
  get interactions() {
    if (!this._inter) this._inter = [this.w.power.breaker, ...this.route.interactions, ...this.traps.interactions, ...this.drill.interactions, ...this.finale.interactions];
    return this._inter;
  }
  /** The working floors back as they were before the mission: the mains on, the card in its drawer, the shaft shut. */
  resetFloors() {
    const w = this.w;
    if (!w || !w.power) return;
    w.power.reset();
    this.route.reset();
    this.liftshaft.reset();
    this.plantSeen = false;
    for (const q of G.players.values()) q.hwPlant = false;
  }
  objectiveDone(id) {
    const m = G.mission;
    m.done = m.done || new Set();
    if (m.done.has(id)) return;
    m.done.add(id);
    G.bus.emit('objective:done', { id });
  }

  // ---------------------------------------------------------------- the tower's alert
  /** A near miss: the tower goes SUSPICIOUS (until something gives the squad away for good). */
  towerSuspicious() {
    const m = G.mission;
    if (m.alert !== 'silent') return;
    m.alert = 'suspicious';
    G.bus.emit('alert', { level: 'suspicious' });
    if (G.hud) G.hud.toast('SENTRY SUSPICIOUS', '#FFC24A', 2);
  }
  /** A sentry radios in: ALARM, for the rest of the mission (the vault drill will run 3:00 instead of 6:00). */
  raiseAlarm(why, by) {
    const m = G.mission;
    if (m.alarm) return;
    m.alarm = true; m.alert = 'alarm'; m.highwire.alarm = true; m.everAlarm = true;
    m.alarmAt = G.time; m.alarmWhy = why;
    for (const h of G.hijackers) if (h.brain && h.brain.onAlarm && h !== by) h.brain.onAlarm();
    G.bus.emit('alert', { level: 'alarm', why });
    G.bus.emit('alarm', { why, by: by ? by.id : null });
    const say = { spotted: 'ALARM — A SENTRY SPOTTED WRAITH 1', squad: 'ALARM — A SENTRY SPOTTED THE SQUAD', heard: 'ALARM — A SENTRY HEARD THE SHOTS',
      wire: 'ALARM — A TRIPWIRE WENT OFF', seen: 'ALARM — A HOSTILE RADIOED IN', body: 'ALARM — A BODY WAS FOUND', shot: 'ALARM — SHOTS HEARD', flashbang: 'ALARM — A FLASHBANG WAS HEARD' };
    if (G.hud) G.hud.toast(say[why] || 'ALARM — THE TOWER IS ALERTED', '#FF4A3A', 3);
    G.audio.sfx('warn', { gain: 0.5 });
    G.audio.setMusic(0.85);
  }
  /** A sentry's round at Wraith 1 (ai/hostiles.js): the Overwatch system draws it and costs the hull. */
  onHeliFire(h, muzzle, dir, hit, heli) { this.overwatch.onHeliFire(h, muzzle, dir, hit, heli); }

  // ---------------------------------------------------------------- failing
  /** Mission 2's fail conditions (Mission flow: Fail conditions): the verdict panel, then a solo restart. */
  fail(reason) {
    const m = G.mission;
    if (m.result) return;
    if (G.mode === 'client') return;
    const F = HW.fail[reason] || HW.fail.squad;
    m.result = 'fail'; m.reason = reason; m.endedAt = G.time;
    this.failed = { reason };
    this.endSlowMo();
    const a = G.audio;
    a.stopVoices();
    a.musicMode('off');
    const p = G.local;
    if (p) p.locked = true;
    const where = m.checkpoint && HW.checkpoints[m.checkpoint] ? HW.checkpoints[m.checkpoint].name : 'OVERWATCH ORBIT';
    if (G.hud) G.hud.showFail('MISSION FAILED', F.text, G.mode === 'solo' ? 'Restarting from the ' + where + '…' : 'Returning to the lobby…');
    G.bus.emit('mission:fail', { reason });
    this.after(CONFIG.mission.FAIL_PANEL, () => {
      if (!this.failed) return;
      if (G.hud) G.hud.hideFail();
      if (G.mode === 'solo') this.restartCheckpoint();
      else G.bus.emit('mission:abort', { reason });
    });
  }
  /** Back to the start of the orbit: the roof as it was, the hull whole, the alert silent, two laps to fly. */
  restartOrbit() {
    const m = G.mission, keep = { score: m.score, points: m.points.length, startedAt: m.startedAt };
    const p = this.ensureLocal();
    p.locked = false;
    if (p.state !== 'hwSeated') p.setState('hwSeated', { heli: 'wraith1', side: 'left' });
    p.health = CONFIG.player.HEALTH; p.hurtFlash = 0;
    G.mission = freshHighwire();
    G.mission.startedAt = keep.startedAt;
    this.failed = null;
    this.insertion.reset();
    this.roof.reset();
    this.rappel.reset();
    this.resetFloors();
    if (G.passengers) G.passengers.reset();
    this.snaps = {};
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    if (G.fx) G.fx.clear();
    if (G.gore) G.gore.clear();
    if (this.glass) this.glass.reset();
    this.spawnAll();
    G.phase = 'BRIEFING';
    this.devJump('OVERWATCH');
  }
  /**
   * Back to the roof as it was at the first touchdown: the same sentries alive on their patrols, the same alert,
   * the score and stats as they were; the ropes lying coiled on the deck, Wraith 1 in its holding orbit.
   */
  restartRoof() {
    const snap = this.snaps.roof, p = this.ensureLocal();
    if (!snap) { this.restartOrbit(); return; }
    this.restoreSnap(snap);
    G.mission.highwire.loungeBreachAt = null; G.mission.highwire.vaultBreachAt = null;
    const w = this.w, f = w.fleet;
    this.spawnAll(G.difficulty, mulberry32(G.seed ^ 0x4857), { only: snap.alive });
    if (snap.alarm) for (const h of G.hijackers) if (h.brain && h.brain.onAlarm) h.brain.onAlarm();
    w.station.group.visible = false;
    w.storm.shelters[0] = null;
    f.atOrbitEntry();
    f.w1.m.setDoor('left', 1); f.w1.m.setDoor('right', 1); f.w1.m.cabinLight.intensity = HW.cine.CABIN_RED;
    f.holdOrbit(true);
    f.setRiding(null);
    this.insertion.reset();
    this.insertion.layCoiled();
    this.roof.reset();
    this.rappel.reset();
    // full magazines again, as Mission 1's checkpoints give
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    G.phase = 'FASTROPE';
    this.go('ROOF');
    p.locked = false; p.health = CONFIG.player.HEALTH; p.hurtFlash = 0;
    const cp = HW.checkpoints.roof;
    p.setState('hwRoof', { pos: new THREE.Vector3(...cp.pos), yaw: cp.yaw });
    G.audio.musicMode('hwStorm');
  }
  /**
   * Back to the Sky Lounge mezzanine just after the window breach: the panes blown as they were, the score, the alert
   * and the survivors as they were; each player on the balcony behind their own pane, in first person.
   */
  restartBalcony() {
    const snap = this.snaps.balcony, p = this.ensureLocal();
    if (!snap) { this.restartRoof(); return; }
    this.endSlowMo();
    this.restoreSnap(snap);
    const w = this.w, f = w.fleet;
    this.spawnAll(G.difficulty, mulberry32(G.seed ^ 0x4857), { only: snap.alive });
    if (snap.alarm) for (const h of G.hijackers) if (h.brain && h.brain.onAlarm) h.brain.onAlarm();
    w.station.group.visible = false;
    w.storm.shelters[0] = null;
    f.atOrbitEntry(); f.holdOrbit(true); f.setRiding(null);
    this.insertion.reset();
    this.insertion.layCoiled();
    this.roof.reset();
    this.roof.secured = true;
    this.rappel.reset();
    this.rappel.restoreReleased(snap.ropes || []);
    this.rappel.state = 'landed';
    f.hawkHover(true);
    // the breach has just gone: the kitchen's man counts his 20 s from now
    G.mission.highwire.loungeBreachAt = G.time; G.mission.highwire.vaultBreachAt = null;
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    G.phase = 'RAPPEL';
    this.go('SKYLOUNGE');
    p.locked = false; p.health = CONFIG.player.HEALTH; p.hurtFlash = 0;
    p.setState('hwInside', { pos: this.balconySpot(p), yaw: HW.checkpoints.balcony.yaw });
    G.audio.musicMode('hwCombat');
  }
  /**
   * Back to floor 59 just after the shaft: the floor 59 doors blown into the lift lobby, the ropes hanging in the
   * shaft, the score, the alert, the mains and the survivors as they were; each player in the lobby in first person.
   */
  restartVault() {
    const snap = this.snaps.vault, p = this.ensureLocal();
    if (!snap) { this.restartBalcony(); return; }
    this.endSlowMo();
    this.restoreSnap(snap);
    const w = this.w, f = w.fleet;
    this.spawnAll(G.difficulty, mulberry32(G.seed ^ 0x4857), { only: snap.alive });
    if (snap.alarm) for (const h of G.hijackers) if (h.brain && h.brain.onAlarm) h.brain.onAlarm();
    w.station.group.visible = false;
    w.storm.shelters[0] = null;
    f.atOrbitEntry(); f.holdOrbit(true); f.setRiding(null);
    this.insertion.reset(); this.insertion.layCoiled();
    this.roof.reset(); this.roof.secured = true;
    this.rappel.reset(); this.rappel.restoreReleased(snap.ropes || []); this.rappel.state = 'landed';
    this.liftshaft.state = 'done';
    f.hawkHover(true);
    G.mission.highwire.loungeBreachAt = G.time - 999; G.mission.highwire.vaultBreachAt = G.time;
    // the drill's timer as it stood at the checkpoint, running again
    this.drill.restore(snap.drill || G.mission.highwire.drill, snap.drillRunning !== false);
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    G.phase = 'SHAFT';
    this.go('VAULT');
    p.locked = false; p.health = CONFIG.player.HEALTH; p.hurtFlash = 0;
    const cp = HW.checkpoints.vault;
    p.setState('hwInside', { pos: new THREE.Vector3(...cp.pos), yaw: cp.yaw });
    G.audio.musicMode('hwVault');
  }
  /**
   * Back to the roof outside the stair B door at the start of the finale: the score, the alert, the survivors inside
   * and the drill and the core as they were at the vault's end; the finale's cast at their places again, Rook seven
   * metres along his way with Marsh, the Corsair just coming in over the pad. First person.
   */
  restartStairB() {
    const snap = this.snaps.stairB, p = this.ensureLocal();
    if (!snap) { this.restartVault(); return; }
    this.endSlowMo();
    this.restoreSnap(snap);
    const w = this.w, f = w.fleet, hw = G.mission.highwire;
    this.finale.reset();
    this.spawnAll(G.difficulty, mulberry32(G.seed ^ 0x4857), { only: snap.alive });
    this.leaveVault();
    w.station.group.visible = false;
    w.storm.shelters[0] = null;
    w.storm.setClear(0);
    f.atOrbitEntry(); f.holdOrbit(true); f.setRiding(null);
    this.insertion.reset(); this.insertion.layCoiled();
    this.roof.reset(); this.roof.secured = true;
    this.rappel.reset(); this.rappel.restoreReleased(snap.ropes || []); this.rappel.state = 'landed';
    this.liftshaft.state = 'done';
    f.hawkHover(true);
    hw.loungeBreachAt = G.time - 999; hw.vaultBreachAt = G.time - 999;
    // the drill and the core as the vault left them (stopped and secured, or done and taken)
    this.drill.restore(Object.assign({}, snap.drill), false);
    this.revealDue = true;
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    G.phase = 'ROOK_REVEAL';
    this.finale.prepare(true);
    this.go('FINALE');
    this.finale.begin();
    p.locked = false; p.health = CONFIG.player.HEALTH; p.hurtFlash = 0;
    const cp = HW.checkpoints.stairB;
    p.setState('hwInside', { pos: new THREE.Vector3(...cp.pos), yaw: cp.yaw });
    G.audio.musicMode('hwFinale');
  }
  /** Where a player stands up on the balcony behind the pane under their anchor (their slot's, in solo the middle two). */
  balconySpot(p) {
    const LV = HW.lounge, RP = HW.rappel, i = this.rappel.landingIndex(p);
    return new THREE.Vector3(LV.BREACH_X[i], LV.LAND_Y, LV.LAND_Z - RP.ROLL_FWD);
  }
  /** Eased back from slow motion to full speed over seconds of real time (the window breach's landing roll). */
  slowMoEase(seconds) {
    if (!this.slow && G.timeScale === 1) return;
    this.slow = { left: 1e6, ease: { from: G.timeScale, t: 0, T: Math.max(0.01, seconds) } };
  }
  /** What a checkpoint keeps for its restart. */
  takeSnap() {
    const m = G.mission;
    return {
      score: m.score, points: m.points.length, stats: JSON.parse(JSON.stringify(m.stats)), alarm: m.alarm, alert: m.alert, everAlarm: !!m.everAlarm,
      done: [...(m.done || [])], hull: m.highwire.wraith1Hull, civilianHits: m.civilianHits,
      alive: new Set(G.hijackers.filter((h) => h.hostile).map((h) => h.id)),
      glass: this.glass ? this.glass.snapshot() : null,
      charges: JSON.parse(JSON.stringify(m.highwire.charges)), ropes: this.rappel.releasedRopes(), tags: [...m.tags.entries()],
      power: m.highwire.power, card: m.highwire.card, l2Open: this.route.open, blown: this.liftshaft.fired, shaftRopes: this.liftshaft.releasedRopes(),
      wires: Object.assign({}, m.highwire.wires), core: m.highwire.core, zonesAlarmed: [...m.zonesAlarmed], zonesCleared: [...m.zonesCleared],
      drill: Object.assign({}, m.highwire.drill), drillRunning: this.drill.running,
      guests: G.passengers ? G.passengers.snapshot() : null, civ: [...this.fight.civ]
    };
  }
  restoreSnap(snap) {
    const m = G.mission;
    m.result = null; m.reason = ''; m.endedAt = 0;
    m.score = snap.score; m.points.length = Math.min(m.points.length, snap.points);
    m.stats = JSON.parse(JSON.stringify(snap.stats));
    m.alarm = snap.alarm; m.alert = snap.alert; m.everAlarm = snap.everAlarm; m.highwire.alarm = snap.alarm;
    m.done = new Set(snap.done); m.highwire.wraith1Hull = snap.hull; m.civilianHits = snap.civilianHits;
    m.highwire.charges = JSON.parse(JSON.stringify(snap.charges || {}));
    m.highwire.wires = Object.assign({ T1: 'armed', T2: 'armed' }, snap.wires || {});
    m.highwire.core = snap.core || 'vault';
    m.zonesAlarmed = new Set(snap.zonesAlarmed || []); m.zonesCleared = new Set(snap.zonesCleared || []);
    m.tags = new Map(snap.tags || []);
    m.outPlayers.clear();
    // the working floors: the mains, the card, the shaft's doors and ropes
    const w = this.w;
    m.highwire.power = snap.power !== false; m.highwire.card = !!snap.card;
    w.power.restore(m.highwire.power);
    this.liftshaft.reset();
    this.route.restore(m.highwire.card, !!snap.l2Open);
    if (snap.blown) { w.shaft.layBlown('f59'); this.route.l2(!snap.l2Open, false); this.liftshaft.fired = true; }
    this.liftshaft.restoreReleased(snap.shaftRopes || []);
    for (const q of G.players.values()) q.hwPlant = false;
    // the wires as they were, the drill and its timer back to before the floor 59 breach, no frags in the air
    this.traps.restore();
    this.drill.reset();
    m.highwire.drill = { remaining: HW.vault.DRILL, jammed: false, done: false };
    this.grenades.clear();
    this.hawk.reset();
    this.fight.reset();
    G.bus.emit('checkpoint:restart', {});
    // the gala as it was: the dead gone, the hurt hurt, the kitchen full once the lounge was secure
    if (G.passengers) G.passengers.restore(snap.guests);
    for (const k of snap.civ || []) this.fight.civ.add(k);
    this.failed = null;
    if (G.hud) G.hud.hideFail();
    if (G.fx) G.fx.clear();
    if (G.gore) G.gore.clear();
    // the glass as it was (after gore's clear: the blood on it counts towards the decal cap again)
    if (this.glass) this.glass.restore(snap.glass);
  }
  /** The tower's breakable glass (none in the Mission Select picture). */
  get glass() { return this.w && this.w.space ? this.w.space.glass : null; }
  /**
   * Test shortcuts (?mission=highwire&phase=): COLD_OPEN, LOBBY, BRIEFING (seated in Wraith 1), OVERWATCH (in orbit),
   * FASTROPE (the run in to the hover, the sentries as they stand), ROOF (on the deck after the fast-rope), PLANT (the
   * roof as at touchdown, down in the plant room by the stair A bulkhead), RAPPEL (the roof secured, on the rope at the
   * top of the glass), SKYLOUNGE (just landed on the mezzanine after the breach), EXEC (the Sky Lounge secure, on
   * floor 62 at the stair A door), SHAFT (the card taken and the doors pried, hanging under the beam), VAULT (through
   * the blown floor 59 doors, at the floor 59 checkpoint).
   */
  devJump(ph) {
    const p = this.ensureLocal();
    if (ph === 'COLD_OPEN') { this.playColdOpen(); return; }
    if (ph === 'ROOK_REVEAL' || ph === 'FINALE' || ph === 'CRASH' || ph === 'EXTRACTION' || ph === 'DEBRIEF') {
      // floor 59 cleared and the drill stopped (or ?core=taken: finished, Rook's team away with the core)
      this.devJump('VAULT');
      this.devClear(['f59']);
      if (/core=taken/.test(location.search)) this.drill.finish(); else this.drill.stop(p.id);
      this.revealDue = true;
      if (ph === 'ROOK_REVEAL') { this.beginReveal(); return; }
      this.beginReveal();
      this.cine.stop();
      this.finale.prepare(true);
      this.beginFinale();
      if (ph === 'FINALE') return;
      // Rook and Marsh aboard, the Corsair lifting off; then the tail rotor gone
      this.finale.devAboard();
      if (ph === 'CRASH') { this.finale.destroyRotor('squad', p.id); return; }
      // the crash already over: the wreck burning, Marsh safe, Rook arrested (?rook=kill: shot)
      this.finale.devDown(/rook=kill/.test(location.search) ? 'kill' : 'arrest');
      this.beginExtraction(G.mission.highwire.rook === 'arrested' ? 'arrest' : 'kill');
      if (ph === 'EXTRACTION') return;
      this.cine.skip();
      return;
    }
    if (ph === 'LOBBY') return;
    p.setState('hwSeated', { heli: 'wraith1', side: 'left' });
    if (ph === 'BRIEFING') { this.startBriefing(); return; }
    if (ph === 'PLANT') {
      this.devJump('ROOF');
      p.setState('hwInside', { pos: new THREE.Vector3(-7.4, HW.levels.f63.floor, -3.6), yaw: Math.PI / 2 });
      this.enterPlant(p);
      return;
    }
    if (ph === 'EXEC' || ph === 'SHAFT' || ph === 'VAULT') {
      this.devJump('SKYLOUNGE');
      // the Sky Lounge taken (and floor 62 too, for the shaft and the vault): its hostiles gone, its guests out
      this.devClear(ph === 'EXEC' ? ['f60', 'f61'] : ['f60', 'f61', 'f62']);
      this.beginExec();
      p.setState('hwInside', { pos: new THREE.Vector3(-9.2, HW.levels.f62.floor, -3), yaw: Math.PI / 2 });
      if (ph === 'EXEC') return;
      this.route.takeCard(p.id);
      p.setState('hwInside', { pos: new THREE.Vector3(-1, HW.levels.f62.floor, -4.6), yaw: 0 });
      this.route.openDoors(p.id);
      p.setState('hwShaft', { stage: 'hang' });
      if (ph === 'SHAFT') return;
      // the descent and the door charge as they would have gone, then the blast and the step through
      const S = this.liftshaft;
      p.hwShaft.stage = 'sill';
      S.stick(p); S.arm(p);
      S.state = 'ready';
      S.breach(p.id);
      S.detonate();
      this.endSlowMo();
      p.setState('hwInside', { pos: new THREE.Vector3(...HW.checkpoints.vault.pos), yaw: HW.checkpoints.vault.yaw });
      S.onStepIn(p);
      return;
    }
    if (ph === 'OVERWATCH' || ph === 'FASTROPE' || ph === 'ROOF' || ph === 'RAPPEL' || ph === 'SKYLOUNGE') {
      const f = this.w.fleet;
      this.go('BRIEFING');
      this.cine.seatCabin();
      f.atOrbitEntry();
      f.w1.m.setDoor('left', 1); f.w1.m.setDoor('right', 0); f.w1.m.cabinLight.intensity = HW.cine.CABIN_RED;
      f.w2.m.setDoor('left', 1); f.w2.m.setDoor('right', 0);
      f.setRiding(f.w1, true);
      this.beginOverwatch();
      if (ph === 'OVERWATCH') return;
      this.overwatch.stop();
      this.beginFastrope();
      if (ph === 'FASTROPE') return;
      G.mission.checkpoint = 'roof';
      this.snaps.roof = this.takeSnap();
      this.restartRoof();
      if (ph === 'ROOF') return;
      // the roof taken: every hostile up top down, then on to the rope at the anchor behind the player's slot
      for (const h of G.hijackers) if (h.floorY > -1) h.dispose();
      G.hijackers = G.hijackers.filter((h) => h.floorY <= -1);
      this.roof.secure();
      const a = this.rappel.anchors[this.rappel.landingIndex(p)];
      p.setState('hwRappel', { anchor: a, stage: 'hang', blend: 0 });
      this.beginRappel();
      if (ph === 'RAPPEL') return;
      // the breach as it would have gone: the charge on the pane below, blown; the player up on the balcony
      const pane = this.rappel.paneFor(a);
      if (pane) { G.mission.highwire.charges[pane.id] = { by: p.id, armed: true, fired: true }; this.glass.blow(pane, { push: pane.normal.clone().negate(), by: p.id }); }
      this.rappel.release(a);
      if (pane) { this.rappel.alertLounge([pane]); G.bus.emit('breach:blow', { panes: [pane.id] }); }
      this.go('SKYLOUNGE');
      this.w.fleet.hawkHover(true);
      this.objectiveDone('rappel');
      p.setState('hwInside', { pos: this.balconySpot(p), yaw: HW.checkpoints.balcony.yaw });
      this.rappel.state = 'breach';
      this.rappel.onLanded(p);
      G.audio.musicMode('hwCombat');
    }
  }
  /** Test shortcuts: the hostiles on these floors gone (as if the squad had cleared them), and the guests out. */
  devClear(floors) {
    const sp = this.w.space, ys = floors.map((id) => sp.level(id).y);
    const on = (h) => ys.some((y) => Math.abs((h.floorY ?? h.pos.y) - y) < 1);
    for (const h of G.hijackers) if (on(h)) h.dispose();
    G.hijackers = G.hijackers.filter((h) => !on(h));
    if (floors.includes('f60') && G.passengers && G.passengers.evacuateAll) G.passengers.evacuateAll();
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
    const w = this.w;
    if (w) { w.station.group.visible = false; w.storm.shelters[0] = null; w.fleet.toAirStation(); w.fleet.setRiding(null); }
    this.go('MENU');
    this.mission.titleCamera(G);
    if (a) a.musicMode('menu');
  }

  // ---------------------------------------------------------------- checkpoints
  checkpoint(id, silent = false) {
    G.mission.checkpoint = id;
    this.snaps[id] = this.takeSnap();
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
    if (this.slow && this.slow.ease) {
      const e = this.slow.ease;
      e.t += real;
      const k = Math.min(1, e.t / e.T);
      G.timeScale = e.from + (1 - e.from) * k * k * (3 - 2 * k);
      if (k >= 1) this.endSlowMo();
    } else if (this.slow) { this.slow.left -= real; if (this.slow.left <= 0) this.endSlowMo(); }
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.left -= real;
      if (t.left <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
    this.overwatch.step(dt);
    this.insertion.step(dt);
    this.roof.step(dt);
    this.rappel.step(dt);
    this.route.step(dt);
    this.liftshaft.step(dt);
    this.fight.step(dt);
    this.grenades.step(dt);
    this.traps.step(dt);
    this.drill.step(dt);
    this.hawk.step(dt);
    // the vault's end: the reveal a moment after (the banner has its moment)
    if (G.phase === 'VAULT' && !this.revealDue && !G.mission.result && G.mode !== 'client' && this.finale.vaultOver()) {
      this.revealDue = true;
      this.after(HW.finale.REVEAL_AFTER, () => { if (G.phase === 'VAULT') this.beginReveal(); });
    }
    this.finale.step(dt);
    this.debrief.step(dt);
  }
  frame(realDt) {
    this.overwatch.frame(realDt); this.insertion.frame(); this.rappel.frame(); this.liftshaft.frame();
    this.traps.frame(realDt, G.rig.camera.position);
    this.drill.frame();
    this.finale.frame();
    this.debrief.frame(realDt);
  }
  dispose() { hwOffAll(); this.timers.length = 0; this.overwatch.dispose(); this.insertion.dispose(); this.roof.dispose(); this.rappel.dispose(); this.liftshaft.dispose(); this.fight.dispose();
    this.grenades.dispose(); this.traps.dispose(); this.drill.dispose(); this.finale.dispose(); this.debrief.dispose(); this._inter = null; }
}
