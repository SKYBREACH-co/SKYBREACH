// The mission director: spawns the hijackers from the seeded layout, runs the alert levels (Silent, Suspicious, Alarm and
// its 6:00 diversion clock), radio check-ins and the spoof, Sync Breaches, quiet zones, flight attendant intel, the
// thermal lance and the last rush, the cockpit breach, Voss's fall and the dive, the fail conditions, checkpoint
// snapshots and restores, and the hand-over to the sunrise debrief.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, DIFFICULTY, SPAWN_SLOTS, BREACH_POINTS, ZONES, ROLES, CHECKPOINTS } from '../config.js';
import { Hijacker } from '../entities/hijacker.js';
import { HijackerBrain, VossBrain, AIShared, makeRusher } from '../ai/brain.js';
import { addInteractable } from '../entities/interior.js';
import { COCKPIT } from '../models/cockpit.js';
import { Dive } from './recovery.js';
import { Finale } from './finale.js';
import { clamp } from '../utils.js';

const MS = CONFIG.mission, AI = CONFIG.ai, CB = CONFIG.cabin, FY = CB.FLOOR_Y;
const VOSS_AT = [0, -29.0];
const DOOR_AT = { x: 0, z: -26.55 };
const CHECKIN_LINES = ['hj_checkin_01', 'hj_checkin_02', 'hj_checkin_03'];
const ALARM_REASON = { seen: 'SPOTTED', shot: 'GUNFIRE HEARD', flashbang: 'FLASHBANG HEARD', body: 'BODY FOUND', checkin: 'MISSED CHECK-IN', spoof: 'SPOOF FAILED', dev: 'ALARM' };
/** Fail reasons: the panel text and the line that goes with it. */
export const FAIL = {
  civilians: { text: 'Too many civilians hit.', line: 'mercer_civfail' },
  hull: { text: 'Hull integrity lost. Aurora 917 is making an emergency descent.', line: 'overlord_hull' },
  time: { text: 'The diversion clock ran out. Aurora 917 has turned south.', line: 'overlord_fail_time' },
  dive: { text: 'Aurora 917 could not be pulled out of the dive.', line: 'mercer_dive_fail' },
  squad: { text: 'The whole squad is down.', line: 'mercer_allout' }
};
const zoneName = (id) => { const z = ZONES.find((d) => d.id === id); return z ? z.name : String(id).toUpperCase(); };
const _v = new THREE.Vector3();

export class Director {
  constructor() {
    G.director = this;
    this.spawnDefs = new Map();   // hijacker id → how he was spawned (slot, post or route, look seed)
    this.checkin = new Map();     // hijacker id → time of his next check-in
    this.squawks = [];            // { h, at, until, nag }: radios calling for an answer
    this.silenced = new Set();    // radios answered with a good spoof stay quiet for the rest of the mission
    this.carried = new Map();     // hijacker id → id of the operator carrying his radio
    this.intelGiven = new Set();  // 'aft' | 'fwd'
    this.snap = null;             // the last interior checkpoint
    this.failed = null;           // { reason, t }
    this.frozen = false;          // the fail panel is up: hijackers stop, the player is held
    this.cabinOn = false;
    this.doorAnim = null;
    this.detect = { k: 0, state: 'silent', seen: 0 };
    this.dive = new Dive(this);
    this.finale = new Finale(this);
    this.wire();
    this.addInteractions();
    G.phases.breach = (bp, p) => this.breach(bp, p);
  }

  // ---------------------------------------------------------------- wiring
  wire() {
    const bus = G.bus;
    bus.on('mission:reset', () => this.reset());
    bus.on('mission:setup', () => this.setup());
    bus.on('ai:alarm', (d) => {
      const h = G.hijackers.find((x) => x.id === d.id);
      if (d.rusher || (h && h.rusher)) return;   // the last rush is Voss's own business: it does not start the clock
      this.raiseAlarm(d.reason, d.pos);
    });
    // online, only the host's hijackers think: a client's puppets hear about it through the host's stream
    const thinks = (h) => h.brain && h.alive && !h.puppet;
    bus.on('flashbang', (d) => { for (const h of G.hijackers) if (thinks(h)) h.brain.onFlash(d.pos); });
    bus.on('shout', (d) => { for (const h of G.hijackers) if (thinks(h)) h.brain.onShout(d); });
    bus.on('hijacker:down', (d) => {
      for (const h of G.hijackers) if (thinks(h) && h.id !== d.id) h.brain.onAllyDown(d);
      if (d.kind === 'voss') this.onVossDown();
      this.checkZones();
    });
    bus.on('hijacker:dead', () => this.checkZones());
    bus.on('hijacker:subdued', () => this.checkZones());
    bus.on('hijacker:surrender', () => this.checkZones());
    bus.on('hijacker:arrested', () => this.checkZones());
    bus.on('mission:civilian', (d) => {
      const diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
      if (d.count >= diff.civiliansFail) this.fail('civilians');
      else if (d.count === diff.civiliansFail - 1 && G.hud) G.hud.toast('ONE MORE CIVILIAN HIT FAILS THE MISSION', CONFIG.hud.RED, 3);
    });
    bus.on('hull:hit', (d) => {
      if (d.hull <= 0) this.fail('hull');
      else if (d.hull <= 30 && !G.mission.hullWarned) { G.mission.hullWarned = true; if (G.hud) G.hud.toast('HULL INTEGRITY ' + Math.round(d.hull) + '% — CHECK YOUR FIRE', CONFIG.hud.RED, 3); }
    });
    bus.on('lav:door', (d) => {
      const lav = G.world.cabin.lavs[d.id];
      if (!lav) return;
      bus.emit('noise', { pos: new THREE.Vector3(lav.doorPos.x, FY + 1, lav.doorPos.z), radius: d.kicked ? AI.HEAR.run : AI.HEAR.crouch, kind: 'door', by: d.by });
    });
    bus.on('checkpoint', (d) => this.takeSnapshot(d.id));
    bus.on('checkpoint:restart', (d) => this.restore(d.id));
    bus.on('phase:enter', (d) => { if (d.phase === 'INTERIOR') this.enterCabin(); });
    bus.on('turbulence', (d) => {
      const p = G.local;
      if (d.intensity > 0.6 && p && p.state === 'interior') { p.stun = Math.max(p.stun, 0.4 + d.intensity * 0.5); G.audio.sfx('plastic', { gain: 0.5, rate: 0.7 }); }
    });
    bus.on('player:downed', (d) => { if (G.mode !== 'solo') G.audio.say('mercer_down'); });
  }

  // ---------------------------------------------------------------- set-up
  reset() {
    this.checkin.clear(); this.squawks.length = 0; this.silenced.clear(); this.carried.clear(); this.intelGiven.clear();
    this.snap = null; this.failed = null; this.frozen = false; this.cabinOn = false; this.doorAnim = null;
    this.detect.k = 0; this.detect.state = 'silent';
    this.dive.reset();
    this.finale.stop();
    AIShared.reset();
    if (G.audio) G.audio.loop('lance', { gain: 0 });
    if (G.hud) G.hud.hideFail();
  }
  setup() {
    AIShared.init(G.world.cabin);
    this.spawnAll();
    if (G.passengers) G.passengers.setup(G.rng.passengers || Math.random);
    for (const c of G.crew) c.reset();
  }
  /** Every hijacker on his seeded post or patrol route, plus Voss on the flight deck. */
  spawnAll() {
    const diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator, rng = G.rng.layout || Math.random;
    this.spawnDefs.clear();
    diff.slots.forEach((slot, i) => {
      const def = SPAWN_SLOTS[slot];
      const sd = { id: slot.toLowerCase(), slot, def, index: i, kind: def.kind, seed: Math.floor(rng() * 1e6) };
      if (def.route) { sd.route = def.route; sd.loop = !!def.loop; sd.phase = def.phase ?? rng(); sd.pos = def.route[0]; sd.yaw = 0; }
      else { sd.pos = def.alts[Math.floor(rng() * def.alts.length) % def.alts.length]; sd.yaw = def.face === 'exits' ? Math.PI / 2 : (def.face ?? 0); }
      this.spawnDefs.set(sd.id, sd);
      this.spawn(sd);
    });
    const vd = { id: 'voss', slot: 'VOSS', kind: 'voss', pos: VOSS_AT, yaw: 0, seed: 1917, index: diff.slots.length };
    this.spawnDefs.set('voss', vd);
    this.spawn(vd);
  }
  spawn(sd) {
    const voss = sd.kind === 'voss';
    const h = new Hijacker({ id: sd.id, slot: sd.slot, kind: voss ? 'voss' : 'hijacker', pos: new THREE.Vector3(sd.pos[0], FY, sd.pos[1]), yaw: sd.yaw, seed: sd.seed });
    h.zone = voss ? 'cockpit' : sd.def.zone;
    h.brain = voss ? new VossBrain(h, { index: sd.index })
      : new HijackerBrain(h, { slot: sd.slot, def: sd.def, index: sd.index, home: h.pos, yaw: sd.yaw, route: sd.route, loop: sd.loop, phase: sd.phase, kind: sd.kind });
    h.place();
    G.hijackers.push(h);
    return h;
  }
  get voss() { return G.hijackers.find((h) => h.kind === 'voss') || null; }

  /** The squad is inside: turbulence on, the check-in rota starts. */
  enterCabin() {
    if (this.cabinOn) return;
    this.cabinOn = true;
    G.events.turbOn = true;
    this.resetCheckins();
    if (G.mission.alert !== 'alarm' && G.audio) { G.audio.musicMode('stealth'); G.audio.setMusic(0.2); }
  }
  resetCheckins() {
    this.checkin.clear();
    let i = 0;
    for (const h of G.hijackers) if (h.kind === 'hijacker' && !h.rusher) this.checkin.set(h.id, G.time + AI.CHECKIN_EVERY + (i++) * AI.CHECKIN_STAGGER);
  }

  // ---------------------------------------------------------------- the Alarm
  /** fromNet: the host's word on a client (a client never raises the Alarm by itself). */
  raiseAlarm(reason, pos, fromNet = false) {
    const m = G.mission;
    if (m.alert === 'alarm' || m.result || m.vossDown) return;
    if (G.mode === 'client' && !fromNet) return;
    m.alert = 'alarm'; m.everAlarm = true; m.alarmReason = reason;
    m.alarmEndsAt = G.time + MS.ALARM_TIMER;
    const cab = G.world.cabin;
    cab.setLighting('alarm');
    if (pos) m.zonesAlarmed.add(cab.zoneAt(_v.set(pos.x, FY + 0.5, pos.z)));
    const a = G.audio;
    a.musicMode('stealth'); a.setMusic(1); a.cue('braam'); a.cue('clock');
    a.sfx('alarmChime', { gain: 0.8 });
    AIShared.say('hj_alarm', null, true);
    a.say('voss_alarm', { priority: true });
    a.say('overlord_alarm', { priority: true });
    a.say('mercer_alarm', { priority: true });
    for (const h of G.hijackers) if (h.brain && h.alive && !h.puppet) h.brain.onAlarm(pos || null);
    this.squawks.length = 0;
    if (G.hud) G.hud.banner('ALARM', ALARM_REASON[reason] || '', CONFIG.hud.RED);
    G.bus.emit('mission:alarm', { reason, pos });
  }
  stepAlarm() {
    const m = G.mission;
    if (m.alert !== 'alarm' || m.alarmEndsAt == null || m.vossDown || m.result) return;
    const left = m.alarmEndsAt - G.time;
    if (left <= 180 && !m.warned3) { m.warned3 = true; G.audio.say('overlord_time_3', { priority: true }); }
    if (left <= 60 && !m.warned1) { m.warned1 = true; G.audio.say('overlord_time_1', { priority: true }); G.audio.setMusic(1); }
    if (left <= 0) this.fail('time');
  }
  /** The HUD's eye: how close anyone is to spotting the local operator, and the alert level. */
  stepDetect(dt) {
    const m = G.mission, d = this.detect;
    let k = 0, sus = false;
    for (const h of G.hijackers) {
      const b = h.brain;
      if (!b || !h.hostile || h.kind === 'voss') continue;
      if (b.lastSeenId === G.localId && G.time - b.lastSeenT < 0.4) k = Math.max(k, Math.min(1, b.meter));
      if (b.mode === 'suspicious' || (b.mode === 'search' && m.alert !== 'alarm')) sus = true;
    }
    d.k += (k - d.k) * Math.min(1, dt * 10);
    if (m.alert === 'alarm') d.state = 'alarm';
    else d.state = sus || d.k >= AI.SUSPICIOUS_AT ? 'suspicious' : 'silent';
    if (m.alert !== 'alarm') m.alert = d.state;
  }

  // ---------------------------------------------------------------- radio check-ins and the spoof
  stepCheckins() {
    const m = G.mission;
    if (m.alert === 'alarm' || !this.cabinOn || m.vossDown || m.result) { this.squawks.length = 0; return; }
    if (G.mode === 'client') {
      // the host runs the rota and sends each squawk; here they only run out (the host raises the Alarm)
      for (let i = this.squawks.length - 1; i >= 0; i--) if (G.time >= this.squawks[i].until + 1) this.squawks.splice(i, 1);
      return;
    }
    for (const h of G.hijackers) {
      const next = this.checkin.get(h.id);
      if (next === undefined || G.time < next) continue;
      this.checkin.set(h.id, next + AI.CHECKIN_EVERY);
      if (h.hostile) {
        // a routine answer: heard on his radio when you are close
        if (this.nearLocal(h.pos, 9) && Math.random() < 0.6) G.audio.say(CHECKIN_LINES[Math.floor(Math.random() * CHECKIN_LINES.length)]);
        continue;
      }
      if (this.silenced.has(h.id) || this.squawks.some((s) => s.h === h)) continue;
      this.squawks.push({ h, at: G.time, until: G.time + AI.CHECKIN_ANSWER, nag: false });
      this.squelch(h);
      G.audio.say('voss_checkin', { priority: true });
      G.bus.emit('radio:squawk', { id: h.id });
    }
    for (let i = this.squawks.length - 1; i >= 0; i--) {
      const s = this.squawks[i];
      if (!s.nag && G.time > s.at + AI.CHECKIN_ANSWER * 0.5) { s.nag = true; this.squelch(s.h); G.audio.say('voss_report', { priority: true }); }
      if (G.time >= s.until) { this.squawks.splice(i, 1); this.raiseAlarm('checkin', s.h.pos); }
    }
  }
  squelch(h) { G.audio.sfx('squelch', { pos: G.world.airliner.toWorld(_v.set(h.pos.x, FY + 0.3, h.pos.z), new THREE.Vector3()), gain: 0.9 }); }
  nearLocal(pos, r) { const p = G.local; return !!(p && p.cc && p.state === 'interior' && Math.hypot(p.cc.pos.x - pos.x, p.cc.pos.z - pos.z) < r); }
  /** The squawk this operator can answer: his body is close, or he carries the radio. */
  answerable(p) {
    for (const s of this.squawks) {
      if (this.carried.get(s.h.id) === p.id) return s;
      if (Math.hypot(p.cc.pos.x - s.h.pos.x, p.cc.pos.z - s.h.pos.z) < MS.RADIO_DIST && !(s.h.canZipTie && s.h.canZipTie())) return s;
    }
    return null;
  }
  spoof(p, s) {
    const i = this.squawks.indexOf(s);
    if (i < 0) return;
    this.squawks.splice(i, 1);
    const ok = p.role === 'tech' || Math.random() < AI.SPOOF_CHANCE;
    G.audio.say('sq_spoof', { now: true });
    G.bus.emit('radio:spoof', { id: s.h.id, by: p.id, ok });
    if (ok) { this.silenced.add(s.h.id); G.hud.toast('RADIO SPOOFED — ' + s.h.slot + ' WILL NOT BE MISSED', CONFIG.hud.GREEN, 2.4); return; }
    G.hud.toast('SPOOF FAILED', CONFIG.hud.RED, 2);
    G.phases.after(1.4, () => { G.audio.say('voss_report', { priority: true }); this.raiseAlarm('spoof', s.h.pos); });
  }

  // ---------------------------------------------------------------- breaches, zones, intel
  /** Breaching a curtain pair: a Sync Breach (0.3x for 3 s) when every operator still in it is stacked within 2.5 m. */
  breach(bpId, p) {
    const def = BREACH_POINTS.find((b) => b.id === bpId), m = G.mission, a = G.audio;
    G.bus.emit('breach:start', { id: bpId, by: p.id });
    G.world.cabin.openCurtains(bpId, true);
    a.sfx('cloth', { gain: 1.0 }); a.sfx('fabric', { gain: 0.8 });
    if (def && this.squadStacked(def)) {
      G.phases.slowMo(MS.SYNC_SLOWMO, MS.SYNC_TIME);
      m.breach = { point: bpId, slowmo: true };
      G.phases.after(MS.SYNC_TIME, () => { if (m.breach && m.breach.point === bpId) m.breach = null; });
      a.cue('breach'); a.sfx('slowIn', { gain: 0.6 });
      a.say('sq_breaching', { now: true });
      G.bus.emit('breach:sync', { id: bpId, by: p.id });
    }
    G.bus.emit('noise', { pos: new THREE.Vector3(p.cc.pos.x, FY + 1, def && def.curtainZ !== undefined ? def.curtainZ : p.cc.pos.z), radius: AI.HEAR.walk, kind: 'door', by: p.id });
    G.bus.emit('breach:end', { id: bpId, by: p.id });
  }
  /** Is every operator who is still in the fight stacked at one of this breach point's spots? */
  squadStacked(def) {
    let n = 0;
    for (const pl of G.players.values()) {
      if (G.mission.outPlayers.has(pl.id)) continue;
      const pos = pl.local ? (pl.state === 'interior' && pl.cc ? pl.cc.pos : null) : (pl.inCabin ? pl.pos : null);
      if (pl.local ? (G.combat && G.combat.downed) : pl.downed) continue;
      if (!pos) return false;
      if (!def.spots.some(([x, z]) => Math.hypot(pos.x - x, pos.z - z) <= MS.BREACH_STACK)) return false;
      n++;
    }
    return n > 0;
  }
  /** A zone is clear when nobody who started in it can still fight; before the Alarm that is worth +400. */
  checkZones() {
    const m = G.mission, byZone = new Map();
    for (const h of G.hijackers) {
      if (h.kind !== 'hijacker' || h.rusher || !h.zone) continue;
      const z = byZone.get(h.zone) || { n: 0, hostile: 0 };
      z.n++; if (h.hostile) z.hostile++;
      byZone.set(h.zone, z);
    }
    for (const [zone, z] of byZone) {
      if (z.hostile || m.zonesCleared.has(zone)) continue;
      m.zonesCleared.add(zone);
      const quiet = m.alert !== 'alarm' && !m.zonesAlarmed.has(zone);
      if (quiet) G.bus.emit('zone:quiet', { id: zone });
      G.bus.emit('zone:clear', { id: zone, quiet });
      if (G.hud) G.hud.toast(zoneName(zone) + (quiet ? ' CLEARED QUIETLY' : ' CLEAR'), CONFIG.hud.GREEN, 2.2);
      G.audio.say('mercer_zone_clear');
    }
  }
  /** A freed attendant whispers what she saw: hijackers in the next zone forward get tagged for the team. */
  intel(att, p) {
    const side = att.aft ? 'aft' : 'fwd';
    if (this.intelGiven.has(side)) return;
    this.intelGiven.add(side);
    G.phases.after(2.4, () => {
      if (G.mission.result) return;
      G.audio.say(att.aft ? 'att_intel_01' : 'att_intel_02', { priority: true });
      const zones = att.aft ? new Set(['aftEconomy', 'midGalley']) : new Set(['cockpit']);
      let n = 0;
      for (const h of G.hijackers) {
        if (!h.hostile || !zones.has(h.kind === 'voss' ? 'cockpit' : h.zone)) continue;
        G.mission.tags.set(h.id, { until: G.time + MS.TAG_TIME, by: p.id, source: 'intel' });
        n++;
      }
      G.bus.emit('tag', { source: 'intel', count: n, id: p.id });
      G.hud.toast(n ? 'INTEL — ' + n + (n === 1 ? ' HOSTILE TAGGED' : ' HOSTILES TAGGED') : 'INTEL — NO HOSTILES AHEAD', n ? CONFIG.hud.RED : CONFIG.hud.CYAN, 2.4);
    });
  }

  // ---------------------------------------------------------------- the flight deck
  lanceTick(p, k, dt) {
    const m = G.mission, a = G.audio;
    if (!m.lanceStarted) {
      m.lanceStarted = true;
      a.sfx('lanceIgnite', { gain: 0.9 });
      a.say('mercer_door', { priority: true });
      G.phases.after(2.5, () => { if (!m.result) a.say('voss_cockpit', { priority: true }); });
      if (G.mode !== 'client') this.spawnRush(p);   // online the host spawns the rush and streams it
      a.setMusic(Math.max(0.6, m.alert === 'alarm' ? 1 : 0.6));
      G.bus.emit('lance:start', { by: p.id });
    }
    a.loop('lance', { gain: 0.9 });
    // sparks run up the hinge side of the door
    const hx = COCKPIT.DOOR_X[1] - 0.05;
    const y = FY + 0.25 + 1.65 * ((k * 2) % 1);
    G.fx.lance(_v.set(hx, y, COCKPIT.Z_DOOR + 0.03), new THREE.Vector3(0, 0, -1), 1);
    if (G.rig) G.rig.trauma = Math.max(G.rig.trauma, 0.08);
    this.lanceNoiseT = (this.lanceNoiseT || 0) - dt;
    if (this.lanceNoiseT <= 0) { this.lanceNoiseT = 0.5; G.bus.emit('noise', { pos: _v.clone(), radius: AI.HEAR.walk, kind: 'lance', by: p.id }); }
  }
  lanceStop() { G.audio.loop('lance', { gain: 0 }); }
  lanceDone(p) {
    const m = G.mission;
    m.doorCut = true; m.lanceProgress = 1;
    G.audio.loop('lance', { gain: 0 });
    G.audio.sfx('metal', { gain: 1 }); G.audio.sfx('hiss', { gain: 0.6 });
    G.hud.toast('HINGES CUT — BREACH WHEN READY', CONFIG.hud.AMBER, 2.6);
    const v = this.voss;
    if (v && v.alive && v.brain && !v.puppet) v.brain.takeShield();
    G.bus.emit('lance:done', { by: p.id });
  }
  /** The last rush: they come up the aisles from forward economy, already looking for you. */
  spawnRush(p) {
    const n = MS.RUSH_COUNT[G.difficulty] || 3;
    for (let i = 0; i < n; i++) {
      const x = i % 2 ? 0.99 : -0.99;
      const z = MS.RUSH_Z[0] + (MS.RUSH_Z[1] - MS.RUSH_Z[0]) * (n > 1 ? i / (n - 1) : 0.5);
      const h = new Hijacker({ id: 'r' + (i + 1), slot: 'RUSH', pos: new THREE.Vector3(x, FY, z), yaw: 0, seed: 7100 + i * 37 });
      h.rusher = true; h.zone = 'fwdGalley';
      h.brain = makeRusher(h, p.id);
      h.place();
      G.hijackers.push(h);
    }
  }
  /** The door comes down: 4 s at 0.25x, Voss behind the captain. fromNet: a teammate breached it on their screen. */
  cockpitBreach(p, fromNet = false) {
    const m = G.mission, a = G.audio;
    m.cockpitBreachAt = G.time;
    this.doorAnim = { t: 0 };
    a.sfx('doorFall', { gain: 1 }); a.sfx('slam', { gain: 0.8 });
    G.phases.slowMo(MS.COCKPIT_SLOWMO, MS.COCKPIT_SYNC_TIME);
    m.breach = { point: 'B8', slowmo: true };
    G.phases.after(MS.COCKPIT_SYNC_TIME, () => { if (m.breach && m.breach.point === 'B8') m.breach = null; });
    a.cue('breach');
    G.phases.after(0.6, () => { if (G.phase === 'COCKPIT') a.musicMode('off'); });
    a.say('sq_breaching', { now: true });
    const v = this.voss;
    if (v && v.alive && v.brain && !v.puppet) v.brain.takeShield();
    G.phases.go('COCKPIT');
    if (!fromNet) G.bus.emit('cockpit:breach', { by: p.id });
    if (this.squadStacked(BREACH_POINTS.find((b) => b.id === 'B8'))) G.bus.emit('breach:sync', { id: 'B8', by: p.id });
    G.bus.emit('noise', { pos: new THREE.Vector3(0, FY + 1, COCKPIT.Z_DOOR), radius: AI.HEAR.run, kind: 'door', by: p.id });
  }
  /** Voss is down: the clock stops, the rest give up, and his last act shoves the column forward. */
  onVossDown() {
    const m = G.mission;
    if (m.vossDown) return;
    m.vossDown = true;
    m.alarmEndsAt = null;
    this.squawks.length = 0;
    G.audio.cue('clockOff');
    for (const h of G.hijackers) if (h.kind !== 'voss' && h.hostile && !h.puppet) this.forceSurrender(h);
    G.phases.after(MS.VOSS_SHOVE_DELAY, () => {
      if (m.result) return;
      this.dive.start();
      G.phases.go('RECOVERY');
    });
  }
  forceSurrender(h) {
    const b = h.brain;
    if (b) { if (b.hostage) b.releaseHostage(); if (b.cover) { if (b.cover.ref) b.cover.ref.taken = null; b.cover = null; } b.path = null; b.mode = 'surrender'; }
    h.surrender(false);
  }
  /** The dive is held level: the captain has the aircraft, then the debrief. */
  recovered(seconds) {
    const m = G.mission;
    m.recoveredIn = seconds;
    m.endedAt = G.time;
    G.phases.after(3.6, () => this.debrief());
  }
  debrief() {
    const m = G.mission;
    if (m.result) return;
    m.result = 'success';
    G.phases.go('DEBRIEF');
    const sum = G.scoring.tally();
    G.bus.emit('mission:success', { score: sum.score, rating: sum.rating });
    this.finale.play(sum);
  }

  // ---------------------------------------------------------------- failing
  /** fromNet: the host's verdict on a client (online, only the host decides that the mission has failed). */
  fail(reason, fromNet = false) {
    const m = G.mission;
    if (m.result) return;
    if (G.mode === 'client' && !fromNet) return;
    const f = FAIL[reason] || FAIL.squad;
    m.result = 'fail'; m.reason = reason; m.endedAt = G.time;
    this.failed = { reason, t: 0 };
    this.frozen = true;
    G.phases.endSlowMo();
    const a = G.audio;
    a.stopVoices();
    a.say(f.line, { now: true });
    a.musicMode('off'); a.cue('clockOff'); a.loop('lance', { gain: 0 });
    this.dive.silence();
    const p = G.local;
    if (p) { p.locked = true; if (G.combat) G.combat.setEnabled(false); }
    if (G.hud) G.hud.showFail('MISSION FAILED', f.text, G.mode === 'solo' ? 'Restarting from the ' + String(m.checkpoint || 'ramp').toUpperCase() + ' checkpoint…' : 'Returning to the lobby…');
    G.bus.emit('mission:fail', { reason });
    G.phases.after(MS.FAIL_PANEL, () => {
      if (!this.failed) return;
      if (G.hud) G.hud.hideFail();
      if (G.mode === 'solo') G.phases.restartCheckpoint();
      else G.bus.emit('mission:abort', { reason });
    });
  }

  // ---------------------------------------------------------------- checkpoints
  takeSnapshot(id) {
    if (id !== 'crewRest' && id !== 'business') return;
    const m = G.mission;
    this.snap = {
      id, score: m.score, points: m.points.length, stats: JSON.parse(JSON.stringify(m.stats)),
      alarm: m.alert === 'alarm', alarmLeft: m.alarmEndsAt != null ? m.alarmEndsAt - G.time : null, everAlarm: !!m.everAlarm,
      warned3: !!m.warned3, warned1: !!m.warned1,
      civilianHits: m.civilianHits, civVictims: new Set(G.scoring ? G.scoring.civVictims : []), hull: m.hull, hullWarned: !!m.hullWarned,
      pax: G.passengers ? G.passengers.snapshot() : null,
      alive: new Set(G.hijackers.filter((h) => h.alive && h.state !== 'cuffed' && !h.rusher).map((h) => h.id)),
      zonesCleared: new Set(m.zonesCleared), zonesAlarmed: new Set(m.zonesAlarmed),
      silenced: new Set(this.silenced), intel: new Set(this.intelGiven),
      freed: new Set(G.crew.filter((c) => c.freed).map((c) => c.id))
    };
  }
  /** Back to the last interior checkpoint: the score, the clock and anyone who was still fighting come back with it. */
  restore(id) {
    const m = G.mission, cab = G.world.cabin, s = this.snap;
    this.failed = null; this.frozen = false; this.doorAnim = null;
    m.result = null; m.reason = ''; m.endedAt = 0;
    this.dive.reset();
    this.finale.stop();
    if (G.hud) G.hud.hideFail();
    G.audio.loop('lance', { gain: 0 });
    if (!s || s.id !== id) return;
    m.score = s.score; m.points.length = s.points; m.stats = JSON.parse(JSON.stringify(s.stats));
    m.civilianHits = s.civilianHits; if (G.scoring) G.scoring.civVictims = new Set(s.civVictims);
    m.hull = s.hull; m.hullWarned = s.hullWarned;
    m.everAlarm = s.everAlarm; m.warned3 = s.warned3; m.warned1 = s.warned1;
    m.zonesCleared = new Set(s.zonesCleared); m.zonesAlarmed = new Set(s.zonesAlarmed);
    m.lanceProgress = 0; m.lanceStarted = false; m.doorCut = false; m.vossDown = false; m.cockpitBreachAt = 0;
    m.breach = null; m.recoveredIn = undefined; m.diveStartedAt = 0;
    m.tags.clear();
    cab.setCockpitDoor(0);
    // the dead and the cuffed stay where they are; everyone who was still up comes back fresh at his post
    for (let i = G.hijackers.length - 1; i >= 0; i--) {
      const h = G.hijackers[i];
      if (h.rusher || s.alive.has(h.id)) { h.dispose(); G.hijackers.splice(i, 1); }
    }
    AIShared.reset();
    const cp = CHECKPOINTS[id];
    for (const hid of s.alive) { const sd = this.spawnDefs.get(hid); if (sd) this.spawn(cp ? clearOf(sd, cp.pos[0], cp.pos[2]) : sd); }
    if (G.passengers) G.passengers.reset(s.pax);
    for (const c of G.crew) if (!(c.freed && s.freed.has(c.id))) c.reset();
    this.silenced = new Set(s.silenced); this.intelGiven = new Set(s.intel); this.carried.clear(); this.squawks.length = 0;
    const a = G.audio;
    if (s.alarm) {
      m.alert = 'alarm';
      m.alarmEndsAt = G.time + Math.max(MS.CHECKPOINT_ALARM_MIN, s.alarmLeft ?? MS.ALARM_TIMER);
      cab.setLighting('alarm');
      for (const h of G.hijackers) if (h.brain && h.alive) h.brain.onAlarm(null);
      a.musicMode('stealth'); a.setMusic(1); a.cue('clock');
    } else {
      m.alert = 'silent'; m.alarmEndsAt = null;
      cab.setLighting('silent');
      a.musicMode('stealth'); a.setMusic(0.2);
    }
    this.cabinOn = true;
    G.events.turbOn = true;
    this.resetCheckins();
  }

  // ---------------------------------------------------------------- interactions on the context key
  addInteractions() {
    const dist = (p, x, z) => Math.hypot(p.cc.pos.x - x, p.cc.pos.z - z);
    const near = (p, x, z, r) => dist(p, x, z) < r;
    // at() answers [label, distance]: where two are on offer the nearest wins, and a squawking radio beats everything
    addInteractable({
      id: 'radio', hold: MS.SPOOF_HOLD,
      at: (p) => { const s = this.answerable(p); p.radioSquawk = s; return s ? ['Answer ' + s.h.slot + '’s radio (bluff)', 0] : null; },
      onDone: (p) => { if (p.radioSquawk) this.spoof(p, p.radioSquawk); }
    });
    addInteractable({
      id: 'radioTake', hold: MS.RADIO_PICKUP_HOLD,
      at: (p) => {
        for (const h of G.hijackers) {
          if (h.kind !== 'hijacker' || h.hostile || this.silenced.has(h.id) || this.carried.has(h.id) || (h.canZipTie && h.canZipTie()) || h.state === 'held') continue;
          if (near(p, h.pos.x, h.pos.z, MS.RADIO_DIST)) { p.radioBody = h; return ['Take ' + h.slot + '’s radio', dist(p, h.pos.x, h.pos.z)]; }
        }
        return null;
      },
      onDone: (p) => {
        const h = p.radioBody;
        if (!h) return;
        this.carried.set(h.id, p.id);
        G.bus.emit('radio:taken', { id: h.id, by: p.id });
        G.audio.sfx('velcro', { gain: 0.6 });
        G.hud.toast('RADIO TAKEN — ANSWER IT FROM ANYWHERE', CONFIG.hud.CYAN, 2);
      }
    });
    addInteractable({
      id: 'attendant', hold: 1.0,
      at: (p) => {
        if (G.phase === 'COCKPIT' || G.phase === 'RECOVERY') return null;   // no time for that now
        for (const c of G.crew) if (c.role === 'attendant' && !c.freed && near(p, c.home.x, c.home.z, MS.ATTENDANT_DIST)) { p.attTarget = c; return ['Free the flight attendant', dist(p, c.home.x, c.home.z)]; }
        return null;
      },
      onDone: (p) => { const c = p.attTarget; if (!c) return; G.audio.sfx('zip', { gain: 0.6 }); c.free(p.id); this.intel(c, p); }
    });
    addInteractable({
      id: 'lance', hold: MS.LANCE_TIME,
      at: (p) => {
        const m = G.mission;
        if (m.doorCut || !near(p, DOOR_AT.x, DOOR_AT.z, MS.LANCE_DIST)) return null;
        if (G.mode !== 'solo' && !(ROLES[p.role] && ROLES[p.role].lance)) { p.ui.info.hint = 'Flight deck door: the Breacher’s thermal lance cuts the hinges. Hold the galley.'; return null; }
        return ['Cut the hinges with the thermal lance', dist(p, DOOR_AT.x, DOOR_AT.z)];
      },
      getProgress: () => G.mission.lanceProgress, setProgress: (p, k) => { G.mission.lanceProgress = k; },
      onHold: (p, k, dt) => this.lanceTick(p, k, dt), onRelease: () => this.lanceStop(), onDone: (p) => this.lanceDone(p)
    });
    addInteractable({
      id: 'cockpitBreach', hold: 0,
      at: (p) => G.mission.doorCut && !G.world.cabin.cockpitDoor.open && !this.doorAnim && near(p, DOOR_AT.x, DOOR_AT.z, MS.BREACH_STACK) ? ['Breach the flight deck', dist(p, DOOR_AT.x, DOOR_AT.z)] : null,
      onDone: (p) => this.cockpitBreach(p)
    });
    addInteractable({
      id: 'rightSeat', hold: 0,
      at: (p) => {
        const seat = COCKPIT.SEATS[1];
        return this.dive.active && !this.dive.pilotId && near(p, seat.x, seat.z, MS.SEAT_DIST) ? ['Take the right-hand seat', dist(p, seat.x, seat.z)] : null;
      },
      onDone: (p) => p.setState('pilot')
    });
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const m = G.mission;
    if (this.failed) this.failed.t += dt;
    if (this.doorAnim) {
      const d = this.doorAnim;
      d.t += dt;
      const k = Math.min(1, d.t / 0.55);
      G.world.cabin.setCockpitDoor(k * k);
      if (k >= 1) this.doorAnim = null;
    }
    this.finale.step(dt);
    // online the cabin runs for the room while anyone is inside, even with this player still outside
    if (!(G.world.cabin.active || (G.online && G.online.cabinLive())) || G.phase === 'DEBRIEF') return;
    this.stepDetect(dt);
    this.stepAlarm();
    this.stepCheckins();
    this.dive.step(dt);
    // tags: dropped when they run out or the hijacker is out of the fight
    for (const [id, t] of m.tags) {
      const h = G.hijackers.find((x) => x.id === id);
      if (!t || G.time > t.until || !h || !h.hostile) m.tags.delete(id);
    }
  }
  frame(realDt) { this.finale.frame(realDt); }
}

/** A point `f` (0..1) of the way along a polyline route. */
function routeAt(route, f, out) {
  let len = 0;
  for (let i = 1; i < route.length; i++) len += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  let d = f * len;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= l || i === route.length - 1) { const k = l > 0 ? clamp(d / l, 0, 1) : 0; out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k; return out; }
    d -= l;
  }
  return out;
}
/** After a checkpoint restart a patrol must not walk straight into the player's face: one that would start within
 *  RESTART_CLEAR of the restart point starts its beat from the far end instead, walking away. */
function clearOf(sd, x, z) {
  if (!sd.route) return sd;
  const pt = [0, 0], f0 = sd.loop ? sd.phase : (sd.phase < 0.5 ? sd.phase * 2 : (1 - sd.phase) * 2);
  routeAt(sd.route, f0, pt);
  if (Math.hypot(pt[0] - x, pt[1] - z) >= MS.RESTART_CLEAR) return sd;
  let best = sd.phase, bestD = -1;
  for (let i = 0; i < 40; i++) {
    const ph = sd.loop ? i / 40 : i / 80;      // ping-pong patrols: the outbound half, so they walk on away
    routeAt(sd.route, sd.loop ? ph : ph * 2, pt);
    const d = Math.hypot(pt[0] - x, pt[1] - z);
    if (d > bestD) { bestD = d; best = ph; }
  }
  return { ...sd, phase: Math.min(best, sd.loop ? 0.999 : 0.45) };
}
