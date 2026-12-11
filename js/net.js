// Online co-op over Firebase Realtime Database with Anonymous Auth (free Spark plan). Firebase loads lazily, only when
// js/firebase-config.js holds a real config, and every call is wrapped so a network failure never touches solo play.
// This module owns the room: creating and joining it, presence, the packed state strings, the event queue, server
// time and host migration. It speaks to the game only through G.bus ('net:*' events); mission/online.js is the glue.
//
// rooms/{CODE}/meta             host, createdAt, version, mission, phase, phaseAt, seed, weather, difficulty, alert, timerEnd, hull, breach
//              /players/{uid}   name, role, cosmetic, ready, joinedAt, hp, down, s (packed state), t, dv (dive attitude)
//              /npcs            { s: packed hijackers, t }   (host only, 10 Hz)
//              /events/{push}   { k, by, d, t }               (processed in push-key order; older than 10 s ignored on join)
import { G } from './state.js';
import { FIREBASE_CONFIG } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.7.1/';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
export const MAX_PLAYERS = 4;
const EVENT_MAX_AGE = 10000;

/** True once a real config has been pasted in (the placeholder keeps the game solo-only). */
export function onlineConfigured(cfg = FIREBASE_CONFIG) {
  return !!cfg && typeof cfg.apiKey === 'string' && cfg.apiKey.length > 8 && cfg.apiKey !== 'PASTE_HERE' &&
    typeof cfg.databaseURL === 'string' && /^https:\/\//.test(cfg.databaseURL);
}

/** The first 8 characters of a push key for a moment in time: push keys sort by the time they were made. */
function pushPrefix(ms) {
  let s = '';
  for (let i = 0; i < 8; i++) { s = PUSH_CHARS.charAt(ms % 64) + s; ms = Math.floor(ms / 64); }
  return s;
}

function newCode() {
  let c = '';
  const r = new Uint32Array(5);
  crypto.getRandomValues(r);
  for (let i = 0; i < 5; i++) c += CODE_CHARS[r[i] % CODE_CHARS.length];
  return c;
}

class NetError extends Error {}

export const Net = {
  fb: null, db: null, auth: null, uid: null,
  ready: false, connected: false, offset: 0,
  code: null, meta: null, players: new Map(), isHost: false, joinedAt: 0,
  unsub: [], seen: new Set(), lastState: '', lastNpcs: '', closing: false,
  stats: { up: 0, down: 0, t0: 0, upRate: 0, downRate: 0 },

  /** Load the SDK, sign in anonymously and read the server clock offset. Resolves true when online play is possible. */
  async init(config = FIREBASE_CONFIG) {
    if (this.ready) return true;
    if (!onlineConfigured(config)) return false;
    try {
      const [app, auth, db] = await Promise.all([
        import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-database.js')
      ]);
      this.fb = { ...app, ...auth, ...db };
      const fb = this.fb;
      const inst = fb.initializeApp(config, 'skybreach');
      this.auth = fb.getAuth(inst);
      const cred = await fb.signInAnonymously(this.auth);
      this.uid = cred.user.uid;
      this.db = fb.getDatabase(inst);
      fb.onValue(fb.ref(this.db, '.info/serverTimeOffset'), (s) => { this.offset = Number(s.val()) || 0; });
      fb.onValue(fb.ref(this.db, '.info/connected'), (s) => {
        const was = this.connected;
        this.connected = !!s.val();
        if (was !== this.connected) G.bus.emit('net:connection', { connected: this.connected });
      });
      this.ready = true;
      G.net = this;
      return true;
    } catch (e) {
      console.warn('Online play unavailable:', e && e.message ? e.message : e);
      this.ready = false;
      return false;
    }
  },

  serverNow() { return Date.now() + this.offset; },
  ref(path) { return this.fb.ref(this.db, 'rooms/' + this.code + (path ? '/' + path : '')); },
  get inRoom() { return !!this.code; },

  // ---------------------------------------------------------------- rooms
  /** HOST: a fresh room with a code nobody is using; this player is meta.host. */
  async createRoom(opts = {}) {
    this.assertReady();
    const fb = this.fb;
    for (let tries = 0; tries < 8; tries++) {
      const code = newCode();
      const metaRef = fb.ref(this.db, 'rooms/' + code + '/meta');
      const meta = {
        host: this.uid, createdAt: this.serverNow(), version: 1, phase: 'LOBBY', phaseAt: this.serverNow(),
        seed: opts.seed >>> 0, weather: opts.weather || 'clear', difficulty: opts.difficulty || 'operator', mission: opts.mission || 'nightjar',
        alert: 'silent', timerEnd: 0, hull: 100, civ: 0, breach: null
      };
      const res = await fb.runTransaction(metaRef, (cur) => (cur ? undefined : meta));
      if (!res.committed) continue;
      this.code = code;
      this.isHost = true;
      await this.writeSelf(opts.self || {});
      this.listen();
      this.meta = meta;
      return { code, meta };
    }
    throw new NetError('Could not find a free room code. Try again.');
  },

  /** JOIN: only while the room sits in the lobby, and only with a seat free. */
  async joinRoom(code, opts = {}) {
    this.assertReady();
    const fb = this.fb;
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) throw new NetError('Room codes are 5 characters.');
    const snap = await fb.get(fb.ref(this.db, 'rooms/' + code));
    const room = snap.val();
    if (!room || !room.meta) throw new NetError('No room with that code.');
    if (room.meta.phase !== 'LOBBY') throw new NetError('Mission in progress.');
    const n = room.players ? Object.keys(room.players).filter((k) => k !== this.uid).length : 0;
    if (n >= MAX_PLAYERS) throw new NetError('That room is full (4 players).');
    this.code = code;
    this.isHost = room.meta.host === this.uid;
    this.meta = room.meta;
    await this.writeSelf(opts.self || {});
    this.listen();
    return { code, meta: room.meta };
  },

  /** This player's node, removed by the server if the connection drops. */
  async writeSelf(self) {
    const fb = this.fb, me = this.ref('players/' + this.uid);
    this.joinedAt = this.serverNow();
    await fb.onDisconnect(me).remove();
    await fb.set(me, {
      name: String(self.name || 'Operator').slice(0, 16), role: self.role || 'breacher', cosmetic: self.cosmetic || {},
      ready: false, joinedAt: this.joinedAt, hp: 100, down: false, s: '', t: this.serverNow()
    });
  },

  listen() {
    const fb = this.fb;
    this.stopListening();
    this.seen.clear();
    // meta: phase changes, settings, alert, migration
    let seenMeta = false;
    this.unsub.push(fb.onValue(this.ref('meta'), (s) => {
      const m = s.val();
      // gone after we have seen it: the room was closed (a first empty answer is the cache catching up)
      if (!m) { if (seenMeta) this.roomClosed(); return; }
      seenMeta = true;
      const prevHost = this.meta && this.meta.host;
      this.meta = m;
      this.count(JSON.stringify(m).length);
      const host = m.host === this.uid;
      if (host !== this.isHost) { this.isHost = host; if (host) G.bus.emit('net:host', { from: prevHost }); }
      G.bus.emit('net:meta', m);
    }));
    // players: arrive, update, leave
    const players = this.ref('players');
    this.unsub.push(fb.onChildAdded(players, (s) => this.playerData(s.key, s.val(), true)));
    this.unsub.push(fb.onChildChanged(players, (s) => this.playerData(s.key, s.val(), false)));
    this.unsub.push(fb.onChildRemoved(players, (s) => this.playerLeft(s.key)));
    // npcs: the host's hijacker stream
    this.unsub.push(fb.onValue(this.ref('npcs'), (s) => {
      const v = s.val();
      if (!v || this.isHost) return;
      this.count((v.s || '').length + 16);
      G.bus.emit('net:npcs', v);
    }));
    // events: from 10 s ago onwards, once each, in key order
    const q = fb.query(this.ref('events'), fb.orderByKey(), fb.startAt(pushPrefix(this.serverNow() - EVENT_MAX_AGE)));
    this.unsub.push(fb.onChildAdded(q, (s) => {
      if (this.seen.has(s.key)) return;
      this.seen.add(s.key);
      const e = s.val();
      if (!e) return;
      this.count(JSON.stringify(e).length);
      if (e.by === this.uid) return;                       // our own: already applied when we sent it
      if (e.t && this.serverNow() - e.t > EVENT_MAX_AGE) return;
      G.bus.emit('net:event', e);
    }));
  },
  stopListening() { for (const u of this.unsub) { try { u(); } catch (e) { /* already gone */ } } this.unsub.length = 0; },

  playerData(uid, d, added) {
    if (!d) return;
    this.count(JSON.stringify(d).length);
    const had = this.players.has(uid);
    this.players.set(uid, d);
    G.bus.emit('net:player', { uid, d, added: added || !had });
  },
  playerLeft(uid) {
    if (!this.players.has(uid)) return;
    this.players.delete(uid);
    if (uid === this.uid) {
      // our own node went (a dropped connection the server noticed): put it back if we are still here
      if (!this.closing && this.code) this.rejoin();
      return;
    }
    G.bus.emit('net:playerLeft', { uid });
    if (this.meta && uid === this.meta.host) this.migrate(uid);
  },
  async rejoin() {
    try {
      const fb = this.fb, me = this.ref('players/' + this.uid);
      await fb.onDisconnect(me).remove();
      await fb.update(me, { joinedAt: this.joinedAt, t: this.serverNow() });
    } catch (e) { /* the connection is still down: .info/connected will tell us */ }
  },

  /** The host left: the remaining player with the lowest joinedAt claims meta.host in a transaction. */
  async migrate(oldHost) {
    const mine = this.players.get(this.uid);
    if (!mine) return;
    let lowest = this.uid, lowT = mine.joinedAt || Infinity;
    for (const [uid, d] of this.players) if (uid !== oldHost && (d.joinedAt || Infinity) < lowT) { lowest = uid; lowT = d.joinedAt; }
    if (lowest !== this.uid) return;
    try {
      const res = await this.fb.runTransaction(this.ref('meta'), (m) => {
        if (!m) return undefined;
        if (m.host !== oldHost) return undefined;            // someone else already took it
        m.host = this.uid;
        return m;
      });
      if (res.committed && !this.isHost) { this.isHost = true; this.meta = res.snapshot.val(); G.bus.emit('net:host', { from: oldHost }); }
    } catch (e) { console.warn('Host migration failed:', e && e.message); }
  },

  roomClosed() {
    if (!this.code) return;
    const was = this.code;
    this.stopListening();
    this.code = null; this.meta = null; this.players.clear(); this.isHost = false;
    if (!this.closing) G.bus.emit('net:closed', { code: was });
  },

  /** Leave the room: the host takes the room down with it. */
  async leave() {
    if (!this.code) return;
    this.closing = true;
    const fb = this.fb, code = this.code, host = this.isHost;
    this.stopListening();
    try {
      await fb.onDisconnect(this.ref('players/' + this.uid)).cancel();
      if (host) await fb.remove(fb.ref(this.db, 'rooms/' + code));
      else await fb.remove(this.ref('players/' + this.uid));
    } catch (e) { /* offline: the server's onDisconnect cleans up */ }
    this.code = null; this.meta = null; this.players.clear(); this.isHost = false;
    this.lastState = ''; this.lastNpcs = '';
    this.closing = false;
  },

  // ---------------------------------------------------------------- writes
  /** Own player fields (ready, role, cosmetic, hp, down, dv). */
  setSelf(patch) {
    if (!this.code) return;
    this.countUp(JSON.stringify(patch).length);
    this.fb.update(this.ref('players/' + this.uid), patch).catch(() => {});
  },
  /** The packed state string (15 Hz, only when it changed). */
  sendState(s, extra) {
    if (!this.code || (s === this.lastState && !extra)) return;
    this.lastState = s;
    const patch = { s, t: this.serverNow() };
    if (extra) Object.assign(patch, extra);
    this.countUp(s.length + 24);
    this.fb.update(this.ref('players/' + this.uid), patch).catch(() => {});
  },
  /** One event for everyone; applied locally by the sender, so it is skipped when it comes back. */
  sendEvent(k, d = {}) {
    if (!this.code) return;
    const e = { k, by: this.uid, d, t: this.serverNow() };
    const r = this.fb.push(this.ref('events'));
    this.seen.add(r.key);
    this.countUp(JSON.stringify(e).length + 24);
    this.fb.set(r, e).catch(() => {});
  },
  /** Host only: the hijacker stream. */
  sendNpcs(s) {
    if (!this.code || !this.isHost || s === this.lastNpcs) return;
    this.lastNpcs = s;
    this.countUp(s.length + 24);
    this.fb.set(this.ref('npcs'), { s, t: this.serverNow() }).catch(() => {});
  },
  /** Host only: room settings, phase, alert, counters. */
  setMeta(patch) {
    if (!this.code || !this.isHost) return;
    Object.assign(this.meta, patch);
    this.countUp(JSON.stringify(patch).length);
    this.fb.update(this.ref('meta'), patch).catch(() => {});
  },

  assertReady() { if (!this.ready) throw new NetError('Online play is not available.'); },
  count(n) { this.stats.down += n; },
  countUp(n) { this.stats.up += n; },
  /** Bytes per second up and down over the last few seconds (the budget is about 2 KB/s up and 8 KB/s down). */
  rates(now = performance.now()) {
    const s = this.stats;
    if (!s.t0) { s.t0 = now; return s; }
    const dt = (now - s.t0) / 1000;
    if (dt >= 2) { s.upRate = s.up / dt; s.downRate = s.down / dt; s.up = 0; s.down = 0; s.t0 = now; }
    return s;
  }
};
