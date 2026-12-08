// Online co-op glue between the room (net.js) and the game. The host runs the hijackers and the mission's verdicts; every
// player owns their own movement and does their own hit detection. Local bus events go out as room events; room events
// come back in as the same bus events, marked net so they are not sent again. Clients keep a puppet of every hijacker,
// placed from the host's 10 Hz stream 120 ms in the past; hits are applied on every screen so deaths are instant, and the
// stream settles any difference. If the host leaves, the next player takes the room over and the AI carries on.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, DIFFICULTY, BREACH_POINTS, ROLES, SPAWN_SLOTS } from '../config.js';
import { Drones } from '../entities/drone.js';
import { Net } from '../net.js';
import { RemotePlayer, SUB, FLAG, LOCAL_CLIPS } from '../entities/remote.js';
import { Hijacker } from '../entities/hijacker.js';
import { makeRusher } from '../ai/brain.js';
import { buildWeapon } from '../models/weapons.js';
import { CLIP_NAMES, getClip } from '../anim/clips.js';
import { COCKPIT } from '../models/cockpit.js';
import { setAnchorLine } from '../entities/exterior.js';
import { addInteractable } from '../entities/interior.js';
import { DEG, clamp, lerp, wrapAngle } from '../utils.js';

const AI = CONFIG.ai, MS = CONFIG.mission, PL = CONFIG.player, GR = CONFIG.grapple, CB = CONFIG.cabin, W = CONFIG.weapons;
const STATE_DT = 1 / 15, NPC_DT = 1 / 10, META_DT = 1 / 4;
const NPC_DELAY = 120, NPC_EXTRAP = 250;
const CLIP_INDEX = new Map(CLIP_NAMES.map((n, i) => [n, i]));
const CABIN_PHASES = new Set(['INTERIOR', 'COCKPIT', 'RECOVERY']);
const MODE_OF = { P: 'idle', G: 'idle', S: 'suspicious', A: 'combat', H: 'shield' };
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _h = new THREE.Vector3();
const _sv = new THREE.Vector3();

const f2 = (v) => (Number.isFinite(v) ? (Math.round(v * 100) / 100).toString() : '0');
const f1 = (v) => (Number.isFinite(v) ? (Math.round(v * 10) / 10).toString() : '0');
const v3 = (a) => new THREE.Vector3(a ? +a[0] || 0 : 0, a ? +a[1] || 0 : 0, a ? +a[2] || 0 : 0);
const arr = (v) => (v ? [+f2(v.x), +f2(v.y), +f2(v.z)] : [0, 0, 0]);

/** The clip a rig is showing (full layer over base), or null on the locomotion blend. */
function domClip(a) {
  const f = a.full.cur;
  if (f && f.clip && !f.ended) return f;
  const b = a.base.cur;
  if (b && b.clip && !b.loco) return b;
  return null;
}
/** Every character a round can hit, by id. */
function targetById(id) {
  for (const h of G.hijackers) if (h.id === id) return h;
  if (G.passengers && G.passengers.targets) for (const t of G.passengers.targets()) if (t.id === id) return t;
  for (const c of G.crew) if (c.id === id) return c;
  return null;
}

export const Online = {
  active: false, meta: null, remotes: new Map(),
  acc: { state: 0, npc: 0, meta: 0 },
  votes: new Set(), cps: new Set(), applying: 0, shotAt: -9, lastMeta: '', npcShots: new Map(), endSent: false,

  get host() { return this.active && G.mode === 'host'; },
  get client() { return this.active && G.mode === 'client'; },
  /** Is the cabin in play for the room, even if this player is still outside? */
  cabinLive() { return this.active && !!this.meta && CABIN_PHASES.has(this.meta.phase); },
  /** Run fn as a room event being applied: bus events it raises are not sent back out. */
  apply(fn) { this.applying++; try { fn(); } finally { this.applying--; } },
  get echo() { return this.applying > 0; },
  remote(uid) { return this.remotes.get(uid) || null; },
  nameOf(uid) { if (G.local && uid === G.local.id) return G.local.name; const r = this.remotes.get(uid); return r ? r.name : 'Operator'; },

  // ---------------------------------------------------------------- set-up
  init() {
    G.online = this;
    const bus = G.bus;
    bus.on('net:meta', (m) => this.onMeta(m));
    bus.on('net:player', (d) => this.onPlayer(d));
    bus.on('net:playerLeft', (d) => this.onPlayerLeft(d));
    bus.on('net:npcs', (v) => this.onNpcs(v));
    bus.on('net:event', (e) => this.onEvent(e));
    bus.on('net:host', () => this.becomeHost());
    bus.on('net:closed', () => this.roomClosed());
    bus.on('net:connection', (d) => { if (this.active && G.hud) G.hud.toast(d.connected ? 'RECONNECTED' : 'CONNECTION LOST — RETRYING', d.connected ? CONFIG.hud.GREEN : CONFIG.hud.RED, 2.4); });
    // out online: watch a living teammate until the squad reaches the next checkpoint
    bus.on('player:spectate', () => {
      if (!this.active) return;
      this.spec = { i: 0, id: null, name: '' };
      if (G.hud) G.hud.toast('OUT — YOU REJOIN AT THE NEXT CHECKPOINT · FIRE TO SWITCH VIEW', CONFIG.hud.CYAN, 3);
    });
    bus.on('mission:reset', () => { this.spec = null; });
    this.wireOut();
    // reviving a downed teammate: 4 s (2 s for the Medic), then they are back up at 30 health on their screen
    const self = this;
    addInteractable({
      id: 'revive',
      crew: true,
      get hold() { return G.local && G.local.role === 'medic' ? PL.REVIVE_TIME_MEDIC : PL.REVIVE_TIME; },
      at: (p) => {
        if (!self.active || !p.cc) return null;
        let best = null, bd = 1.5;
        for (const r of self.remotes.values()) {
          if (!r.downed || !r.inCabin || Math.abs(r.pos.y - p.cc.pos.y) > 1) continue;
          const d = Math.hypot(r.pos.x - p.cc.pos.x, r.pos.z - p.cc.pos.z);
          if (d < bd) { bd = d; best = r; }
        }
        if (!best) return null;
        p.reviveTarget = best;
        return ['Revive ' + best.name, bd * 0.5];
      },
      onDone: (p) => {
        const r = p.reviveTarget;
        if (!r || !r.downed) return;
        self.send('revive', { target: r.id });
        G.mission.stats.revives = (G.mission.stats.revives || 0) + 1;
        G.audio.sfx('velcro', { gain: 0.6 });
        if (G.hud) G.hud.toast(r.name.toUpperCase() + ' IS BACK UP', CONFIG.hud.GREEN, 2);
      }
    });
  },

  /** Into the room's lobby after HOST or JOIN. */
  start() {
    this.active = true;
    this.meta = Object.assign({}, Net.meta);
    this.votes.clear(); this.cps.clear(); this.endSent = false;
    G.mode = Net.isHost ? 'host' : 'client';
    G.room = { code: Net.code };
    const p = G.phases.ensureLocal();
    this.rekey(Net.uid);
    for (const [uid, d] of Net.players) if (uid !== Net.uid) this.onPlayer({ uid, d, added: true });
    this.reslot();
    G.phases.startOnline(this.meta);
    this.sendSelf();
    if (G.hud) G.hud.toast('ROOM ' + Net.code + (Net.isHost ? ' — SHARE THE CODE WITH YOUR SQUAD' : ' — JOINED'), CONFIG.hud.CYAN, 3.2);
    return p;
  },
  /** Leave the room and go back to solo ids (the caller returns to the title). */
  async stop() {
    if (!this.active) return;
    this.active = false;
    for (const r of this.remotes.values()) { G.players.delete(r.id); r.dispose(); }
    this.remotes.clear();
    G.room = null;
    G.mode = 'solo';
    this.rekey('local');
    await Net.leave();
  },
  rekey(id) {
    const p = G.local;
    if (!p || p.id === id) { G.localId = id; return; }
    G.players.delete(p.id);
    p.id = id; G.localId = id;
    G.players.set(id, p);
  },
  /** Slots (seats, lobby spots, callsigns Viper 1-4) in the order players joined. */
  reslot() {
    const all = new Map(Net.players);
    if (!all.has(Net.uid)) all.set(Net.uid, { joinedAt: Net.joinedAt });
    const order = [...all.entries()].sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0)).map(([uid]) => uid);
    order.forEach((uid, i) => {
      const p = G.local;
      if (p && uid === p.id && p.slot !== i) { p.slot = i; if (!p.state || p.state === 'lobby' || p.state === 'menu') p.applyLook(); }
      const r = this.remotes.get(uid);
      if (r && r.slot !== i) { r.slot = i; if (r.lastD) r.apply(Object.assign({}, r.lastD, { s: '', dv: null })); }
    });
  },
  uidForSlot(slot) { for (const q of G.players.values()) if (q.slot === slot) return q.id; return null; },
  /** Name, role and cosmetics for the others (and the ready flag). */
  sendSelf() {
    const p = G.local;
    if (!p || !this.active) return;
    Net.setSelf({ name: p.name, role: p.role, cosmetic: Object.assign({}, G.save.cosmetic || {}), ready: !!p.ready });
  },

  // ---------------------------------------------------------------- the room's players
  onPlayer({ uid, d, added }) {
    if (!this.active) return;
    if (uid === Net.uid) { if (added) this.reslot(); return; }   // our own node: seats are counted with it
    let r = this.remotes.get(uid);
    if (!r) {
      r = new RemotePlayer(uid, d, this.remotes.size + 1);
      this.remotes.set(uid, r);
      G.players.set(uid, r);
      this.reslot();
      if (added && G.hud && G.phase === 'LOBBY') G.hud.toast(r.name.toUpperCase() + ' JOINED THE ROOM', CONFIG.hud.CYAN, 2.2);
      if (G.audio) G.audio.sfx('beep', { gain: 0.4 });
      return;
    }
    r.apply(d);
  },
  onPlayerLeft({ uid }) {
    const r = this.remotes.get(uid);
    if (!r) return;
    this.remotes.delete(uid);
    G.players.delete(uid);
    r.dispose();
    this.votes.delete(uid);
    this.reslot();
    if (G.hud) G.hud.toast(r.name.toUpperCase() + ' LEFT THE ROOM', CONFIG.hud.AMBER, 2.4);
  },
  roomClosed() {
    if (!this.active) return;
    this.active = false;
    for (const r of this.remotes.values()) { G.players.delete(r.id); r.dispose(); }
    this.remotes.clear();
    G.room = null; G.mode = 'solo';
    this.rekey('local');
    if (G.menus && G.menus.roomClosed) G.menus.roomClosed('The host closed the room.');
  },

  // ---------------------------------------------------------------- the host
  /** START from the table or the READY marker: every player must be ready. */
  allReady(self = true) {
    if (self && (!G.local || !G.local.ready)) return false;
    for (const r of this.remotes.values()) if (!r.ready) return false;
    return true;
  },
  hostStart(fromTable = false) {
    if (!this.host || this.meta.phase !== 'LOBBY') return false;
    if (!this.allReady(!fromTable)) { if (G.hud) G.hud.toast('WAITING FOR EVERYONE TO STAND ON THE READY MARKER', CONFIG.hud.AMBER, 2.4); return false; }
    Net.setMeta({ phase: 'BRIEFING', phaseAt: Net.serverNow() });
    this.onMeta(Net.meta);
    return true;
  },
  /** Room settings from the table (host): the lobby is rebuilt on every screen. */
  hostSettings(patch) {
    if (!this.host || this.meta.phase !== 'LOBBY') return;
    Net.setMeta(patch);
    this.onMeta(Net.meta);
  },
  /** After a mission (or a failure): everyone back in the cargo bay with a new layout. */
  backToLobbyAll() {
    if (!this.host) return;
    Net.setMeta({ phase: 'LOBBY', phaseAt: Net.serverNow(), seed: (Math.random() * 0x7FFFFFFF) >>> 0, alert: 'silent', timerEnd: 0, hull: 100, civ: 0, breach: null });
    this.onMeta(Net.meta);
  },
  setPhase(phase) {
    if (!this.host || this.meta.phase === phase) return;
    Net.setMeta({ phase, phaseAt: Net.serverNow() });
    this.meta = Object.assign({}, Net.meta);
  },

  /** The previous host left and this player took the room: the AI resumes from the last stream and the mission state. */
  becomeHost() {
    if (!this.active) return;
    G.mode = 'host';
    this.meta = Object.assign({}, Net.meta);
    for (const h of G.hijackers) this.resumeBrain(h);
    this.votes.clear();
    if (G.director) G.director.resetCheckins();
    if (G.hud) G.hud.toast('THE HOST LEFT — YOU ARE NOW RUNNING THE ROOM', CONFIG.hud.CYAN, 3);
  },
  resumeBrain(h) {
    h.puppet = false;
    const b = h.brain;
    if (!b || !h.alive) return;
    b.path = null; b.cover = null; b.hostage = null; b.reloading = false;
    const L = h.netLetter || 'P';
    b.reactAt = G.time + 0.4;
    if (h.kind === 'voss') { b.mode = G.mission.doorCut ? 'vossShield' : 'cockpit'; return; }
    if (h.state === 'surrender') { b.mode = 'surrender'; return; }
    if (h.state !== 'active') return;
    if (L === 'A' || L === 'H' || G.mission.alert === 'alarm') { b.mode = 'idle'; b.onAlarm(null); }
    else if (L === 'S') { b.mode = 'idle'; b.goSearch(h.pos); }
    else {
      b.mode = 'idle';
      // back on the beat from the nearest point of his route
      if (b.route) {
        let best = 0, bd = 1e9;
        b.route.forEach((pt, i) => { const d = Math.hypot(pt[0] - h.pos.x, pt[1] - h.pos.z); if (d < bd) { bd = d; best = i; } });
        b.ri = best;
      }
    }
  },

  // ---------------------------------------------------------------- meta: the room's phase and the host's verdicts
  onMeta(m) {
    if (!this.active || !m) return;
    const prev = this.meta || {};
    this.meta = Object.assign({}, m);
    const ph = m.phase;
    // back to the lobby after a mission, or new settings while in it
    if (ph === 'LOBBY') {
      if (prev.phase && prev.phase !== 'LOBBY') this.toLobby(m);
      else if (prev.seed !== m.seed || prev.difficulty !== m.difficulty || prev.weather !== m.weather) G.phases.applyRoomSettings(m);
      return;
    }
    if (ph === 'BRIEFING' && G.phase === 'LOBBY') { this.votes.clear(); G.phases.startBriefing(); }
    if (ph !== 'BRIEFING' && ph !== 'LOBBY' && (G.phase === 'BRIEFING' || G.phase === 'LOBBY')) this.greenNow();
    if (CABIN_PHASES.has(ph) && !CABIN_PHASES.has(prev.phase)) this.cabinOpened();
    // the Alarm and its clock come from the host
    if (G.mode === 'client' && G.director) {
      const mm = G.mission;
      if (m.alert === 'alarm' && mm.alert !== 'alarm' && !mm.vossDown) G.director.raiseAlarm(m.alarmReason || 'seen', null, true);
      if (m.alert === 'alarm' && m.timerEnd && !mm.vossDown) mm.alarmEndsAt = G.time + (m.timerEnd - Net.serverNow()) / 1000;
      if (Number.isFinite(m.hull)) mm.hull = Math.min(mm.hull, m.hull);
      if (Number.isFinite(m.civ)) mm.civilianHits = Math.max(mm.civilianHits, m.civ);
    }
    // a Sync Breach: 0.3x from startAt for everyone, the host's AI included
    const b = m.breach;
    if (b && b.startAt && (!prev.breach || prev.breach.startAt !== b.startAt)) {
      const wait = Math.max(0, (b.startAt - Net.serverNow()) / 1000);
      G.phases.after(wait, () => {
        if (!this.active || G.mission.result) return;
        G.phases.slowMo(MS.SYNC_SLOWMO, MS.SYNC_TIME);
        G.mission.breach = { point: b.point, slowmo: true };
        G.phases.after(MS.SYNC_TIME, () => { if (G.mission.breach && G.mission.breach.point === b.point) G.mission.breach = null; });
        G.audio.cue('breach'); G.audio.sfx('slowIn', { gain: 0.6 });
        G.bus.emit('breach:sync', { id: b.point, net: true });
      });
    }
  },
  /** The squad's green light: a briefing still playing here jumps to it. */
  greenNow() {
    const cine = G.world.cine;
    if (cine && cine.active) { cine.tl.abort(); cine.green(); }
    else if (G.phase === 'LOBBY' || G.phase === 'BRIEFING') G.phases.greenLight();
  },
  /** Someone dropped through the hatch: the cabin is in play for everyone, the hatch stays open for the rest. */
  cabinOpened() {
    const m = G.mission;
    m.hatchOpen = true;
    G.world.airliner.setHatch(1);
    if (G.director) G.director.enterCabin();
    const p = G.local;
    if (p && p.state !== 'interior' && p.state !== 'rope' && G.hud) G.hud.toast('THE SQUAD IS INSIDE — DROP IN THROUGH THE HATCH', CONFIG.hud.CYAN, 3);
  },
  toLobby(m) {
    if (G.director) { G.director.finale.stop(); if (G.hud) G.hud.hideFail(); }
    this.votes.clear(); this.cps.clear(); this.endSent = false;
    if (G.local) G.local.ready = false;
    G.phases.startOnline(m);
    this.sendSelf();
  },

  // ---------------------------------------------------------------- per step and per frame
  step(dt) {
    if (!this.active) return;
    for (const r of this.remotes.values()) r.step(dt);
    if (G.mode === 'client') this.stepPuppets(dt);
    if (G.mode === 'host') this.hostChecks();
  },
  frame(realDt) {
    if (!this.active) return;
    if (!G.replay) {
      for (const r of this.remotes.values()) r.frame(realDt);
      this.spectate();
    }
    const a = this.acc;
    a.state += realDt; a.npc += realDt; a.meta += realDt;
    if (a.state >= STATE_DT) { a.state %= STATE_DT; this.sendLocal(); }
    if (G.mode === 'host') {
      if (a.npc >= NPC_DT) { a.npc %= NPC_DT; if (!G.replay && (this.cabinLive() || this.meta.phase === 'DEBRIEF')) Net.sendNpcs(this.packNpcs()); }
      if (a.meta >= META_DT) { a.meta %= META_DT; this.sendMeta(); }
    }
    Net.rates();
  },

  /** Spectating: an over-the-shoulder view of a living teammate, Fire cycles between them. */
  spectate() {
    const p = G.local, sp = this.spec;
    if (!sp) return;
    if (!p || !(p.state === 'out' || p.state === 'kia')) { this.spec = null; return; }
    const live = [];
    for (const r of this.remotes.values()) if (r.c.root.visible && r.sub >= 0 && r.sub !== 8 && !G.mission.outPlayers.has(r.id)) live.push(r);
    if (!live.length) return;
    live.sort((a, b) => a.slot - b.slot);
    if (G.input.pressed('fire')) sp.i++;
    const r = live[sp.i % live.length], rig = G.rig, root = r.c.root;
    if (sp.id !== r.id || rig.mode !== 'cine' || rig.space !== root.parent) {
      sp.id = r.id; sp.name = r.name;
      rig.setMode('cine', { space: root.parent, blend: 0.5 });
      rig.rollTarget = 0; rig.cine.roll = 0;
      if (G.render) { G.render.lens.red.value = 0; G.render.lens.blur.value = 0; }
      if (G.audio) G.audio.setMuffle(0);
      if (G.hud) G.hud.toast('WATCHING ' + r.name.toUpperCase(), CONFIG.hud.CYAN, 1.6);
    }
    _h.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));               // where they face (the rig looks down −z)
    // under the cabin ceilings in the cabin (the crew rest is a metre high), wider outside
    const crew = r.inCabin && root.position.y > CB.CREW_REST_FLOOR - 0.5;
    const yaw = Math.atan2(_h.x, _h.z), back = crew ? 1.1 : r.inCabin ? 1.5 : 4.5, side = r.inCabin ? 0.3 : 0.6;
    const up = crew ? 0.8 : r.inCabin ? Math.min(1.75, CB.CEIL_Y - 0.15 - root.position.y) : 2.2;
    _sv.set(Math.sin(yaw) * -back + Math.cos(yaw) * side, up, Math.cos(yaw) * -back - Math.sin(yaw) * side);
    rig.cine.pos.copy(root.position).add(_sv);
    rig.cine.look.copy(root.position).addScaledVector(_h, 1.5); rig.cine.look.y += crew ? 0.45 : r.inCabin ? 1.2 : 1.0;
    rig.cine.fov = r.inCabin ? 72 : 60;
  },

  // ---------------------------------------------------------------- the local player's packed state
  localSub(p) {
    if (!p || !p.state) return -1;
    let sub = SUB[p.state] ?? -1;
    if (p.state === 'freefall' && p.hook && (p.hook.state === 'flying' || p.line.active)) sub = 3;
    if (p.state === 'interior' && G.combat && G.combat.downed) sub = 7;
    return sub;
  },
  packLocal() {
    const p = G.local;
    const sub = this.localSub(p);
    if (sub < 0) return '';
    let x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, anim = -1, animT = 0, flags = 0, w = 0;
    let ax = '', ay = '', az = '', len = '';
    if (sub <= 5) {
      const space = sub <= 1 ? G.world.transport.group : G.world.airliner.group, root = p.c.root;
      space.updateMatrixWorld(true); root.updateMatrixWorld(true);
      _m.copy(space.matrixWorld).invert().multiply(root.matrixWorld);
      _m.decompose(_p, _q, _s);
      _e.setFromQuaternion(_q, 'YXZ');
      x = _p.x; y = _p.y; z = _p.z; yaw = _e.y; pitch = _e.x; roll = _e.z;
      const e = domClip(p.a);
      if (e) { anim = CLIP_INDEX.get(e.clip.name.replace(/_m$/, '')) ?? -1; animT = e.time || 0; }
      if (p.state === 'freefall' && p.body && p.body.dive > 0.5) flags |= FLAG.streamline;
      if (p.hook && p.hook.state !== 'stowed') {
        G.world.airliner.toLocal(p.hook.pos, _h);
        ax = f2(_h.x); ay = f2(_h.y); az = f2(_h.z); len = p.line.active ? f2(p.line.L) : '0';
      }
    } else if (sub === 6 || sub === 7) {
      const cc = p.cc, cb = G.combat;
      x = cc.pos.x; y = cc.pos.y; z = cc.pos.z; yaw = G.rig.yaw; pitch = G.rig.pitch;
      if (cc.crouchK > 0.5 || sub === 7) flags |= FLAG.crouch;
      if (cb) {
        if (cb.vm && cb.vm.ads > 0.5) flags |= FLAG.aiming;
        if (cb.nvg) flags |= FLAG.nvg;
        if (cb.action && cb.action.type === 'reload') flags |= FLAG.reloading;
        if (cb.shieldUp && cb.cur === 'p9') flags |= FLAG.shield;
        if (cb.cur && cb.cur === cb.sidearm && cb.primary !== cb.sidearm) w = 1;
      }
      if (G.realTime - this.shotAt < 0.16) flags |= FLAG.firing;
      if (cc.lean < -0.3) flags |= FLAG.leanL; else if (cc.lean > 0.3) flags |= FLAG.leanR;
      if (p.holdFor === 'lance') flags |= FLAG.lance;
    } else if (sub === 9) {
      const seat = COCKPIT.SEATS[1];
      x = seat.x; y = CB.FLOOR_Y; z = seat.z; yaw = 0;
    }
    return [f2(x), f2(y), f2(z), f1(yaw / DEG), f1(pitch / DEG), sub, anim < 0 ? '' : anim, anim < 0 ? '' : f2(animT),
      Math.round(clamp(p.health, 0, 100)), flags, ax, ay, az, len, f1(roll / DEG), w].join(',');
  },
  sendLocal() {
    const p = G.local;
    if (!p) return;
    const s = this.packLocal();
    let extra = null;
    const dv = G.director && G.director.dive;
    if (dv && dv.active && dv.pilotId === p.id) extra = { dv: [f1(dv.pitch), f1(dv.roll), Math.round(dv.alt), Math.round(dv.speed), f2(dv.held), f2(dv.t)].join(',') };
    Net.sendState(s, extra);
  },

  // ---------------------------------------------------------------- the host's hijacker stream
  letter(h) {
    if (!h.alive && h.state !== 'held') return 'D';
    switch (h.state) {
      case 'surrender': return 'U';
      case 'cuffed': return 'R';
      case 'unconscious': return 'K';
      case 'held': return 'T';
      case 'wounded': return 'W';
      case 'dying': case 'dead': return 'D';
      default: break;
    }
    const b = h.brain, mode = b ? b.mode : 'idle';
    if (mode === 'shield' || mode === 'vossShield' || (b && b.hostage)) return 'H';
    if (mode === 'combat' || mode === 'search') return 'A';
    if (mode === 'suspicious') return 'S';
    return b && b.route ? 'P' : 'G';
  },
  /** "id|x|z|yaw|state|anim|animT|hp|morale|flags|watching|meter|shots;…" (a dead hijacker is sent once with D). */
  packNpcs() {
    const out = [];
    for (const h of G.hijackers) {
      if (h.netGone) continue;
      const L = this.letter(h);
      const e = domClip(h.a);
      let anim = '', animT = '';
      if (e && !LOCAL_CLIPS.test(e.clip.name)) { const i = CLIP_INDEX.get(e.clip.name.replace(/_m$/, '')); if (i !== undefined) { anim = i; animT = f2(e.time || 0); } }
      const b = h.brain;
      let flags = 0, wch = '', meter = 0;
      if (h.crouch) flags |= 1;
      if (b && (b.mode === 'combat' || b.mode === 'search' || b.mode === 'shield' || b.mode === 'vossShield' || b.mode === 'suspicious')) flags |= 2;
      if (b && b.lastSeenId && G.time - b.lastSeenT < 0.4) {
        const q = G.players.get(b.lastSeenId);
        if (q) { wch = q.slot; meter = Math.round(clamp(b.meter, 0, 1) * 99); }
      }
      const shots = Math.min(9, this.npcShots.get(h.id) || 0);
      this.npcShots.delete(h.id);
      out.push([h.id, f2(h.pos.x), f2(h.pos.z), f1(h.yaw / DEG), L, anim, animT, Math.round(clamp(h.health, 0, 999)), Math.round(h.morale || 0), flags, wch, meter, shots].join('|'));
      if (L === 'D') h.netGone = true;
    }
    return out.join(';');
  },
  sendMeta() {
    const m = G.mission;
    const patch = { alert: m.alert, hull: Math.round(m.hull), civ: m.civilianHits };
    patch.timerEnd = m.alert === 'alarm' && m.alarmEndsAt != null && !m.vossDown ? Math.round(Net.serverNow() + (m.alarmEndsAt - G.time) * 1000) : 0;
    if (m.alarmReason) patch.alarmReason = m.alarmReason;
    const key = JSON.stringify([patch.alert, patch.hull, patch.civ, Math.round(patch.timerEnd / 2000), patch.alarmReason]);
    if (key === this.lastMeta) return;
    this.lastMeta = key;
    Net.setMeta(patch);
  },
  /** Fail when nobody is left standing (down or out everywhere at once). */
  hostChecks() {
    const ph = this.meta && this.meta.phase;
    if (!ph || ph === 'LOBBY' || ph === 'BRIEFING' || ph === 'DEBRIEF' || G.mission.result || !G.director) return;
    let up = 0, n = 0;
    const ls = this.localSub(G.local);
    if (ls >= 0) { n++; if (ls !== 7 && ls !== 8) up++; }
    for (const r of this.remotes.values()) { if (!r.buf.length) continue; n++; if (r.sub !== 7 && r.sub !== 8) up++; }
    if (n && !up) G.director.fail('squad');
  },

  // ---------------------------------------------------------------- clients: hijacker puppets
  onNpcs(v) {
    if (!this.active || G.mode !== 'client' || !v || typeof v.s !== 'string') return;
    const t = v.t || Net.serverNow();
    const seen = new Set();
    for (const rec of v.s.split(';')) {
      if (!rec) continue;
      const f = rec.split('|');
      const id = f[0];
      seen.add(id);
      let h = G.hijackers.find((x) => x.id === id);
      if (!h) h = this.spawnPuppet(id, f);
      if (!h) continue;
      const s = { t, x: +f[1], z: +f[2], yaw: +f[3] * DEG, L: f[4], anim: f[5] === '' ? -1 : +f[5], animT: +f[6] || 0, hp: +f[7], morale: +f[8],
        flags: +f[9] || 0, w: f[10], m: +f[11] || 0, shots: +f[12] || 0 };
      const buf = h.netBuf || (h.netBuf = []);
      if (!buf.length || t > buf[buf.length - 1].t) { buf.push(s); if (buf.length > 16) buf.shift(); }
      h.netSeen = true;
      this.reconcile(h, s);
    }
    // left out: dead (sent once) or gone
    for (const h of G.hijackers) if (h.netSeen && !seen.has(h.id) && (h.alive || h.state === 'active')) this.killPuppet(h);
  },
  spawnPuppet(id, f) {
    // the last rush (r1..rN) is spawned on the host; everyone else came from the shared seed
    if (!/^r\d+$/.test(id)) return null;
    const i = +id.slice(1) - 1;
    const h = new Hijacker({ id, slot: 'RUSH', pos: new THREE.Vector3(+f[1], CB.FLOOR_Y, +f[2]), yaw: +f[3] * DEG, seed: 7100 + i * 37 });
    h.rusher = true; h.zone = 'fwdGalley';
    h.brain = makeRusher(h, G.localId);
    h.puppet = true;
    h.place();
    G.hijackers.push(h);
    return h;
  },
  killPuppet(h) {
    if (!h.alive && (h.ragdoll || h.state === 'dying' || h.state === 'dead')) return;
    const was = h.alive && h.state !== 'wounded';
    h.health = 0;
    h.finish(h.lastHit || { dir: new THREE.Vector3(0, 0, 0), damage: 30, part: 'chest', by: null });
    // the host's word that he is down (a round this screen never saw): the director and the HUD hear it
    if (was) G.bus.emit('hijacker:down', { id: h.id, kind: h.kind, by: null, part: 'chest', pos: h.pos.clone(), net: true });
  },
  /** The host's word on what state he is in. */
  reconcile(h, s) {
    const L = s.L, b = h.brain;
    h.netLetter = L;
    if (h.alive) { h.health = s.hp; h.morale = s.morale; }
    if (b) {
      if (MODE_OF[L] && h.state === 'active') b.mode = MODE_OF[L];
      if (s.w !== '' && s.w !== undefined) { b.lastSeenId = this.uidForSlot(+s.w); b.lastSeenT = G.time; b.meter = s.m / 99; }
      else b.meter = Math.max(0, b.meter - 0.1);
    }
    h.aware = L !== 'P' && L !== 'G';
    if (s.shots) h.netShotsDue = (h.netShotsDue || 0) + s.shots;
    switch (L) {
      case 'D': this.killPuppet(h); break;
      case 'U': if (h.state === 'active' || h.state === 'wounded') h.surrender(false); break;
      case 'R': if (h.state !== 'cuffed' && h.state !== 'held' && h.alive) { h.state = 'cuffed'; h.hittable = true; h.dropWeapon(null); h.a.stopAll(0.2); h.a.setBase('cuffedKneel', { fade: 0.3 }); } break;
      case 'K': if (h.state === 'active' || h.state === 'wounded') { h.state = 'unconscious'; h.dropWeapon(null); h.a.stopAll(0.2); h.a.setBase('downed', { fade: 0.3 }); } break;
      case 'W': if (h.state === 'active') { h.state = 'wounded'; h.woundedT = AI.WOUNDED_TIME; h.a.stopAll(0.15); h.a.setBase('woundedFloorShoot', { fade: 0.2 }); } break;
      case 'P': case 'G': case 'S': case 'A': case 'H':
        // a fake surrender: the hidden pistol comes out
        if (h.state === 'surrender' && h.alive) {
          h.state = 'active'; h.fake = false;
          h.weapon = buildWeapon('pistol'); h.weaponId = 'pistol';
          h.a.stopAll(0.15); h.a.setBase(null);
          h.a.setWeapon(h.weapon, 'pistol');
        }
        break;
      default: break;
    }
  },
  stepPuppets(dt) {
    const rt = Net.serverNow() - NPC_DELAY;
    for (const h of G.hijackers) {
      const b = h.netBuf;
      if (!b || !b.length || !h.puppet) continue;
      this.puppetShots(h, dt);
      if (!h.alive || h.ragdoll || !(h.state === 'active' || h.state === 'wounded')) continue;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > rt) i--;
      const s1 = b[i], s0 = i > 0 ? b[i - 1] : null;
      let x = s1.x, z = s1.z, yaw = s1.yaw, cur = s1;
      if (s0 && s1.t > s0.t) {
        let k = (rt - s0.t) / (s1.t - s0.t);
        k = rt > s1.t ? 1 + Math.min(NPC_EXTRAP, rt - s1.t) / (s1.t - s0.t) : clamp(k, 0, 1);
        x = lerp(s0.x, s1.x, k); z = lerp(s0.z, s1.z, k); yaw = s0.yaw + wrapAngle(s1.yaw - s0.yaw) * Math.min(1, k);
        if (k < 0.5) cur = s0;
      }
      const d = Math.hypot(x - h.pos.x, z - h.pos.z);
      if (h.state === 'active') {
        h.speed += (Math.min(6, dt > 0 ? d / dt : 0) - h.speed) * Math.min(1, dt * 8);
        h.pos.x = x; h.pos.z = z; h.yaw = yaw;
        h.crouch = !!(cur.flags & 1);
        h.a.setLowReady(!(cur.flags & 2));
        this.puppetClip(h, cur);
      }
    }
  },
  puppetClip(h, s) {
    const a = h.a;
    if (s.anim < 0 || s.anim >= CLIP_NAMES.length) {
      if (a.base.cur && !a.base.cur.loco && !LOCAL_CLIPS.test(a.base.cur.clip ? a.base.cur.clip.name : '')) a.setBase(null);
      return;
    }
    const name = CLIP_NAMES[s.anim];
    if (LOCAL_CLIPS.test(name) || a.isPlaying(name)) return;
    const clip = getClip(name);
    if (!clip) return;
    if (clip.layer === 'base') a.setBase(name, { time: s.animT });
    else if (!(clip.layer === 'full' && a.full.cur && a.full.cur.clip && LOCAL_CLIPS.test(a.full.cur.clip.name))) a.play(name, { time: s.animT, fade: 0.1 });
  },
  /** The host's rounds: flash and sound at his muzzle, spaced at the weapon's rate. */
  puppetShots(h, dt) {
    if (!h.netShotsDue) return;
    h.netShotT = (h.netShotT || 0) - dt;
    if (h.netShotT > 0) return;
    h.netShotsDue--;
    const wid = h.weaponId === 'pistol' ? 'pistol' : 'smg';
    h.netShotT = 60 / (W[wid].rpm || 600);
    if (!h.alive || !h.weapon || !h.weapon.parent) return;
    const muzzle = h.brain ? h.brain.muzzleAF(new THREE.Vector3()) : h.chestAF(new THREE.Vector3());
    const dir = h.forward(new THREE.Vector3());
    G.fx.muzzle(muzzle, dir, 1, false);
    G.audio.sfx(wid, { pos: G.world.airliner.toWorld(muzzle, new THREE.Vector3()), gain: 0.95, rate: 0.95 + Math.random() * 0.1 });
    h.a.kick(0.5);
    G.bus.emit('noise', { pos: muzzle.clone(), radius: AI.HEAR.loud, kind: 'hjshot', by: h.id, net: true });
  },

  // ---------------------------------------------------------------- local events out
  send(k, d) { if (this.active && !this.echo) Net.sendEvent(k, d); },
  mine(d) { return this.active && !this.echo && d && !d.net && (d.by === undefined || d.by === G.localId); },
  wireOut() {
    const bus = G.bus;
    bus.on('shot', (d) => { if (d && d.by === G.localId) this.shotAt = G.realTime; });
    bus.on('hit', (h) => {
      if (!this.mine(h) || h.net || !h.victim) return;
      const v = h.victim, civ = !(v.kind === 'hijacker' || v.kind === 'voss');
      this.send(civ ? 'civ' : 'hit', { target: v.id, dmg: +f2(h.raw ?? h.damage), part: h.part, seg: h.seg, dir: arr(h.dir), pt: arr(h.point), n: arr(h.normal),
        w: h.weapon, dist: +f2(h.distance || 0), tt: h.throughAndThrough ? 1 : 0, hg: h.headGib ? 1 : 0 });
    });
    bus.on('hull:hit', (d) => { if (this.mine(d)) this.send('hull', { surface: d.surface, amount: d.amount }); });
    bus.on('takedown:start', (d) => { if (this.mine(d)) this.send('takedown', { target: d.id, lethal: d.lethal ? 1 : 0 }); });
    bus.on('zip:start', (d) => { if (this.mine(d)) this.send('arrest', { target: d.id }); });
    bus.on('flashbang:thrown', (d) => { if (this.mine(d) && d.pos) this.send('flash', { p: arr(d.pos), v: arr(d.vel), f: +f2(d.fuse) }); });
    bus.on('shout', (d) => { if (this.mine(d)) this.send('shout', { type: d.type, p: arr(d.pos), aim: d.aimedAt || null }); });
    bus.on('comms', (d) => { if (d && d.local && this.active && !this.echo) this.send('comms', { id: d.id }); });
    bus.on('breach:start', (d) => {
      if (!this.mine(d) || !d.by || d.id === 'B0') return;
      this.send('breach', { point: d.id });
      if (G.mode === 'host') this.checkSync(d.id);
    });
    bus.on('cine:skipVote', (d) => {
      if (!this.active) return;
      if (G.mode === 'host') { this.vote(G.localId); return; }
      this.send('skip', {});
      const cine = G.world.cine;
      if (cine) cine.updateSkipLabel('VOTED TO SKIP — A MAJORITY SKIPS');
    });
    bus.on('anchorLine', (d) => { if (this.mine(d)) this.send('anchor', { a: arr(d.a), b: arr(d.b) }); });
    bus.on('breach:done', (d) => {
      if (!this.active || this.echo || d.id !== G.localId) return;
      if (G.mode === 'host') this.inside(); else this.send('inside', {});
    });
    bus.on('lance:start', (d) => { if (this.mine(d)) this.send('lance', { s: 'start' }); });
    bus.on('lance:done', (d) => { if (this.mine(d)) this.send('lance', { s: 'done' }); });
    bus.on('cockpit:breach', (d) => { if (this.mine(d)) { this.send('door', { id: 'cockpit' }); this.setPhase('COCKPIT'); } });
    bus.on('lav:door', (d) => { if (this.mine(d)) this.send('door', { id: d.id, open: d.open ? 1 : 0 }); });
    bus.on('radio:spoof', (d) => { if (this.mine(d)) this.send('spoof', { id: d.id, ok: d.ok ? 1 : 0 }); });
    bus.on('radio:taken', (d) => { if (this.mine(d)) this.send('radio', { target: d.id }); });
    bus.on('attendant:freed', (d) => { if (this.mine(d)) this.send('free', { id: d.id }); });
    bus.on('tag', (d) => {
      if (!d || !this.active || this.echo || !(d.source === 'mark' || d.source === 'drone')) return;
      if (d.source === 'mark' ? this.mine(d) : d.by === G.localId) this.send('tag', { ids: d.ids || [d.id], left: +f1(MS.TAG_TIME) });
    });
    bus.on('drone:launch', (d) => { if (this.active && !this.echo && d.by === G.localId) this.send('drone', { id: d.id, x: +f2(d.x), z: +f2(d.z), dir: d.dir, side: d.side }); });
    // the host's radio rota: each squawk goes to everyone, so whoever is near the body (or carries the radio) can answer
    bus.on('radio:squawk', (d) => {
      if (G.mode !== 'host' || !this.active) return;
      const s = G.director && G.director.squawks.find((q) => q.h.id === d.id);
      Net.sendEvent('squawk', { id: d.id, left: s ? +f1(s.until - G.time) : AI.CHECKIN_ANSWER });
    });
    bus.on('pilot:seated', (d) => { if (this.mine({ by: d.id })) this.send('seat', {}); });
    bus.on('dive:recovered', (d) => { if (this.active && !this.echo && !d.net) { this.send('recovered', { s: +f2(d.seconds) }); if (G.mode === 'host') this.sendEnd('complete', ''); } });
    bus.on('checkpoint', (d) => {
      if (!this.active || this.echo || this.cps.has(d.id)) return;
      this.cps.add(d.id);
      this.send('checkpoint', { id: d.id });
    });
    bus.on('player:downed', (d) => { if (this.active && d.id === G.localId) Net.setSelf({ down: d.limit, downAt: Net.serverNow() }); });
    bus.on('player:revived', (d) => { if (this.active && d.id === G.localId) Net.setSelf({ down: 0, downAt: 0 }); });
    bus.on('lobby:ready', (d) => { if (this.active && d.id === G.localId) Net.setSelf({ ready: !!d.ready }); });
    bus.on('greenLight', () => { if (G.mode === 'host' && this.active && this.meta.phase === 'BRIEFING') this.setPhase('EXTERIOR'); });
    bus.on('dive:start', () => { if (G.mode === 'host' && this.active) this.setPhase('RECOVERY'); });
    bus.on('mission:fail', (d) => { if (G.mode === 'host' && this.active) this.sendEnd('fail', d.reason); });
    bus.on('mission:abort', () => { if (G.mode === 'host' && this.active) this.backToLobbyAll(); });
    bus.on('mission:success', () => { if (G.mode === 'host' && this.active) { this.sendEnd('complete', ''); this.setPhase('DEBRIEF'); } });
    bus.on('mission:alarm', () => { if (G.mode === 'host' && this.active) { this.lastMeta = ''; this.sendMeta(); } });
    // the host's AI: rounds at remote players become their damage; the shots themselves ride the stream
    bus.on('npc:hit', (d) => {
      if (G.mode !== 'host' || !this.active) return;
      const i = d.info || {};
      Net.sendEvent('dmg', { to: d.target, amount: +f2(d.amount), part: i.part, dir: arr(i.dir), from: arr(i.from), w: i.weapon, by: i.by });
    });
    bus.on('npc:shot', (d) => { if (G.mode === 'host' && this.active) this.npcShots.set(d.id, (this.npcShots.get(d.id) || 0) + 1); });
  },
  sendEnd(result, reason) {
    if (this.endSent) return;
    this.endSent = true;
    Net.sendEvent('end', { result, reason: reason || '' });
  },
  /** The first player is through the hatch: INTERIOR for the room, the crew rest checkpoint for the OUT players. */
  inside() {
    if (G.mode !== 'host') return;
    this.setPhase('INTERIOR');
    this.cabinOpened();
  },
  /** Host: is everyone still in the fight stacked at this breach point? Then a Sync Breach for the room. */
  checkSync(point) {
    const def = BREACH_POINTS.find((b) => b.id === point);
    if (!def || !G.director || !G.director.squadStacked(def)) return;
    Net.setMeta({ breach: { point, startAt: Net.serverNow() + 400 } });
    this.onMeta(Net.meta);
  },
  vote(uid) {
    if (G.mode !== 'host') return;
    this.votes.add(uid);
    const n = 1 + this.remotes.size;
    const cine = G.world.cine;
    if (cine && cine.active) cine.updateSkipLabel('SKIP ' + this.votes.size + ' / ' + n);
    if (this.votes.size * 2 > n) {
      this.votes.clear();
      Net.sendEvent('skipgo', {});
      if (cine && cine.active) cine.skip();
    }
  },

  // ---------------------------------------------------------------- room events in
  onEvent(e) {
    if (!this.active || !e || !e.k) return;
    this.apply(() => {
      try { this.handle(e); } catch (err) { console.error('[net event ' + e.k + ']', err); }
    });
  },
  handle(e) {
    const d = e.d || {}, by = e.by, m = G.mission, dir = G.director, r = this.remotes.get(by);
    const proxy = { id: by, local: false, role: r ? r.role : 'breacher', cc: { pos: r ? r.pos : new THREE.Vector3() } };
    switch (e.k) {
      case 'hit': case 'civ': {
        const v = targetById(d.target);
        if (!v) return;
        const h = { victim: v, part: d.part, seg: d.seg || d.part, point: v3(d.pt), normal: v3(d.n), dir: v3(d.dir).normalize(), damage: +d.dmg || 0, weapon: d.w,
          distance: +d.dist || 0, lethal: false, throughAndThrough: !!d.tt, by, headGib: !!d.hg, net: true };
        if (v.takeHit) v.takeHit(h);
        G.bus.emit('hit', h);
        if (e.k === 'civ') G.bus.emit('civilian:hit', { by, victim: v, part: d.part, point: h.point, net: true });
        else if (G.mode === 'host') G.bus.emit('noise', { pos: h.point.clone(), radius: AI.HEAR.walk, kind: 'impact', by });
        break;
      }
      case 'hull': {
        const amount = +d.amount || 0;
        m.hull = Math.max(0, m.hull - amount);
        G.bus.emit('hull:hit', { by, surface: d.surface, amount, hull: m.hull, net: true });
        break;
      }
      case 'takedown': {
        const h = targetById(d.target);
        if (!h || !h.alive || h.state === 'held') return;
        const att = Object.assign({}, proxy, { forwardAF: (out) => out.copy(h.forward(_v)) });
        if (d.lethal) { h.takedownLethal(att); if (r) r.playAction('takedownAttacker'); }
        else { h.choke(att); if (r) r.playAction('chokeTakedown'); }
        break;
      }
      case 'arrest': {
        const h = targetById(d.target);
        if (!h || !h.canZipTie || !h.canZipTie()) return;
        h.zipTie(by);
        if (r) r.playAction('zipTie');
        break;
      }
      case 'revive':
        if (r) r.playAction('reviveGive');
        if (d.target === G.localId && G.combat && G.combat.downed) { G.combat.revive(G.local); if (G.hud) G.hud.toast(this.nameOf(by).toUpperCase() + ' GOT YOU BACK UP', CONFIG.hud.GREEN, 2.4); }
        m.stats.revives = (m.stats.revives || 0) + 1;
        break;
      case 'dmg':
        if (d.to === G.localId && G.local && G.combat) {
          G.combat.damagePlayer(G.local, +d.amount || 0, { part: d.part, dir: v3(d.dir), from: v3(d.from), weapon: d.w, by: d.by, shieldChecked: true });
        }
        break;
      case 'flash':
        if (G.combat) G.combat.spawnNade(v3(d.p), v3(d.v), +d.f || W.FLASH_FUSE, by);
        break;
      case 'shout': {
        const pos = v3(d.p);
        G.bus.emit('shout', { type: d.type, pos, by, aimedAt: d.aim || null, net: true });
        G.bus.emit('noise', { pos, radius: AI.HEAR.shout, kind: 'shout', by, net: true });
        const p = G.local;
        if (p && p.cc && p.state === 'interior' && pos.distanceTo(p.cc.pos) < 14) G.audio.say(d.type === 'getdown' ? 'sq_getdown' : 'sq_dropit', { radio: true });
        break;
      }
      case 'comms':
        G.bus.emit('comms', { id: d.id, by, name: this.nameOf(by), local: false });
        break;
      case 'breach':
        G.world.cabin.openCurtains(d.point, true);
        G.audio.sfx('cloth', { gain: 0.8 });
        if (G.mode === 'host') { G.bus.emit('noise', { pos: proxy.cc.pos.clone().setY(CB.FLOOR_Y + 1), radius: AI.HEAR.walk, kind: 'door', by }); this.checkSync(d.point); }
        break;
      case 'skip': this.vote(by); break;
      case 'skipgo': { const cine = G.world.cine; if (cine && cine.active) cine.skip(); break; }
      case 'anchor': setAnchorLine(v3(d.a), v3(d.b), by); break;
      case 'inside': this.inside(); break;
      case 'door':
        if (d.id === 'cockpit') { if (dir && !G.world.cabin.cockpitDoor.open && !dir.doorAnim) dir.cockpitBreach(proxy, true); this.setPhase('COCKPIT'); }
        else { G.world.cabin.setLavDoor(d.id, d.open ? 1 : 0); G.bus.emit('lav:door', { id: d.id, open: !!d.open, by, net: true }); }
        break;
      case 'lance':
        if (!dir) return;
        if (d.s === 'start' && !m.lanceStarted) {
          m.lanceStarted = true;
          G.audio.sfx('lanceIgnite', { gain: 0.6 });
          if (G.mode === 'host') dir.spawnRush(proxy);
        } else if (d.s === 'done' && !m.doorCut) dir.lanceDone(proxy, true);
        break;
      case 'spoof':
        if (!dir) return;
        dir.squawks = dir.squawks.filter((s) => s.h.id !== d.id);
        if (d.ok) dir.silenced.add(d.id);
        else if (G.mode === 'host') G.phases.after(1.4, () => { G.audio.say('voss_report', { priority: true }); dir.raiseAlarm('spoof', null); });
        break;
      case 'radio': if (dir) dir.carried.set(d.target, by); break;
      case 'squawk': {
        const h = G.hijackers.find((x) => x.id === d.id);
        if (!dir || !h || dir.squawks.some((q) => q.h === h)) return;
        dir.squawks.push({ h, at: G.time, until: G.time + (+d.left || AI.CHECKIN_ANSWER), nag: false });
        dir.squelch(h);
        G.audio.say('voss_checkin', { priority: true });
        G.bus.emit('radio:squawk', { id: h.id, net: true });
        break;
      }
      case 'free': {
        const c = G.crew.find((x) => x.id === d.id);
        if (c && !c.freed) { c.free(by); if (dir) dir.intel(c, proxy); }
        break;
      }
      case 'drone':
        Drones.spawn({ id: d.id, by, x: +d.x || 0, z: +d.z || 0, dir: d.dir, side: d.side }, false);
        break;
      case 'tag':
        for (const id of d.ids || []) m.tags.set(id, { until: G.time + (+d.left || MS.TAG_TIME), by, source: 'squad' });
        break;
      case 'seat':
        if (dir) { dir.dive.pilotId = by; dir.dive.remoteAtt = null; }
        break;
      case 'recovered':
        if (dir && dir.dive.active && !dir.dive.done) dir.dive.success();
        if (G.mode === 'host') this.sendEnd('complete', '');
        break;
      case 'checkpoint': this.onCheckpoint(d.id); break;
      case 'end':
        if (!dir) return;
        if (d.result === 'fail') dir.fail(d.reason || 'squad', true);
        else if (!m.result) { if (dir.dive.active && !dir.dive.done) dir.dive.success(); else if (!m.endedAt) dir.debrief(); }
        break;
      default: break;
    }
  },

  /** A checkpoint reached by anyone: an OUT player comes back in there ("came in late through the hatch"). */
  onCheckpoint(id) {
    if (this.cps.has(id)) return;
    this.cps.add(id);
    G.mission.checkpoint = id;
    if (G.director) G.director.takeSnapshot(id);
    const p = G.local;
    if (!p || !(p.state === 'out' || p.state === 'kia')) return;
    this.respawn(p, id);
  },
  respawn(p, id) {
    G.mission.outPlayers.delete(p.id);
    p.health = PL.HEALTH;
    if (id === 'roof') { p.heads = GR.HEADS; p.hook.stow(); p.line.reset(); p.lineMesh.hide(); p.hookMesh.hide(); p.setState('roof', { checkpoint: true }); }
    else if (G.phases.restarters[id]) G.phases.restarters[id](p);
    else return;
    if (G.hud) G.hud.toast('BACK IN — CAME IN LATE THROUGH THE HATCH', CONFIG.hud.CYAN, 2.6);
  },

  /** For the HUD: the room code and whether the host can start. */
  lobbyInfo() {
    if (!this.active) return null;
    return { code: Net.code, host: G.mode === 'host', ready: this.allReady(), n: 1 + this.remotes.size };
  },
  /** For testing and the debug overlay. */
  debug() {
    const s = Net.rates();
    return { mode: G.mode, code: Net.code, phase: this.meta && this.meta.phase, players: 1 + this.remotes.size, up: Math.round(s.upRate), down: Math.round(s.downRate) };
  }
};
