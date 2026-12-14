// The rendered orchestral score (made by tools/music/score.py into audio/music/): sets of looping stems that play in
// sync and are mixed live by mode and intensity, and one-shot hits. All of it is optional. Without audio/music/score.json
// the procedural scores (Music in audio.js, missions/highwire/music.js) play, and they also cover while a set loads.
import { CONFIG } from './config.js';

const A = CONFIG.audio;
let META = null, metaP = null;
const bytes = new Map();       // compressed files, kept once fetched (the whole score is a few megabytes)

/** Fetch audio/music/score.json once; resolves to it, or null when the game ships without the rendered score. */
export function loadScoreMeta() {
  if (!metaP) {
    metaP = fetch('audio/music/score.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((j) => { META = j && j.sets ? j : null; return META; });
  }
  return metaP;
}
export const scoreMeta = () => META;
export const hasSet = (id) => !!(META && META.sets[id]);
export const hasHit = (name) => !!(META && META.hits && META.hits[name] != null);

function fileBytes(name) {
  let p = bytes.get(name);
  if (!p) {
    p = fetch(`audio/music/${name}.mp3`).then((r) => { if (!r.ok) throw new Error('missing music ' + name); return r.arrayBuffer(); });
    p.catch(() => bytes.delete(name));
    bytes.set(name, p);
  }
  return p;
}

/** Fetch every file of the score in the background, two at a time, so a mission's music is ready when it starts. */
export function warmScore() {
  if (!META) return;
  const names = [...Object.values(META.sets).flatMap((s) => s.files), ...Object.keys(META.hits || {})].filter((n) => !bytes.has(n));
  let i = 0;
  const next = () => (i < names.length ? fileBytes(names[i++]).catch(() => null).then(next) : null);
  next(); next();
}

/**
 * Decode at a lower sample rate where the browser allows it (the stems are long, and decoded audio is four bytes a
 * sample): an offline context at SCORE_RATE decodes, and the buffer plays in the main context, which resamples it.
 */
function decode(ctx, ab) {
  const viaMain = () => new Promise((res, rej) => ctx.decodeAudioData(ab.slice(0), res, rej));
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC || ctx.sampleRate <= A.SCORE_RATE) return viaMain();
  let off;
  try { off = new OAC(2, 1, A.SCORE_RATE); } catch (e) { return viaMain(); }
  return new Promise((res, rej) => { try { off.decodeAudioData(ab.slice(0), res, rej); } catch (e) { rej(e); } }).catch(viaMain);
}

// decoded files, shared by the sets and hits that play them, so a mission can decode its music while it loads
const decoded = new Map();
function decodeFile(audio, name) {
  let p = decoded.get(name);
  if (!p) {
    p = fileBytes(name).then((ab) => decode(audio.ctx, ab));
    p.catch(() => decoded.delete(name));
    decoded.set(name, p);
  }
  return p;
}
const forget = (names) => { for (const n of names) decoded.delete(n); };
/** Decode a mission's sets and hits ahead of time (during its loading screen). */
export function preloadScore(audio, sets = [], hits = []) {
  if (!audio.ctx || !META) return;
  for (const id of sets) if (hasSet(id)) for (const f of META.sets[id].files) decodeFile(audio, f).catch(() => null);
  for (const h of hits) if (hasHit(h)) decodeFile(audio, h).catch(() => null);
}

function setP(p, v, t, tc) { try { p.cancelScheduledValues(t); if (tc <= 0.005) p.setValueAtTime(v, t); else p.setTargetAtTime(v, t, tc); } catch (e) { p.value = v; } }
const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / Math.max(1e-6, b - a))); return k * k * (3 - 2 * k); };

/**
 * Where a mode's layers sit: { lo: {stem: gain}, hi: {stem: gain} } across intensity 0..1, each stem coming in over
 * its own part of the range (the pulse first, then the drums, then the brass), or a fixed { mix }.
 */
const RAMPS = { bed: [0, 1], pulse: [0.12, 0.55], perc: [0.4, 0.85], power: [0.62, 1], v1: [0, 1], lower: [0, 1], main: [0, 1] };
export function mixAt(def, x) {
  if (!def) return null;
  if (def.mix) return def.mix;
  const out = {};
  for (const k of new Set([...Object.keys(def.lo), ...Object.keys(def.hi)])) {
    const lo = def.lo[k] || 0, hi = def.hi[k] || 0, r = RAMPS[k] || [0, 1];
    out[k] = lo + (hi - lo) * smooth(r[0], r[1], x);
  }
  return out;
}

/** One set of stems (Mission 1's four, the gala's two, an ending's one): decoded on demand, played in sync, looped. */
export class StemSet {
  constructor(audio, id, dest) {
    this.a = audio; this.id = id; this.def = META.sets[id];
    const ctx = audio.ctx;
    this.out = ctx.createGain(); this.out.gain.value = A.SCORE_GAIN; this.out.connect(dest);
    this.gain = {};
    for (const s of this.def.stems) { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.out); this.gain[s] = g; }
    this.buffers = null; this.loading = null; this.src = []; this.running = false; this.quietSince = 0; this.level = {};
  }
  get ready() { return !!this.buffers; }
  load() {
    if (!this.loading) {
      this.loading = Promise.all(this.def.files.map((f) => decodeFile(this.a, f)))
        .then((b) => { this.buffers = b; return this; })
        .catch(() => { this.loading = null; return null; });
    }
    return this.loading;
  }
  /** Start every stem together at bar one. */
  start(t) {
    this.stopSources();
    const d = this.def;
    this.buffers.forEach((buf, i) => {
      const s = this.a.ctx.createBufferSource();
      s.buffer = buf; s.loop = true; s.loopStart = d.loopStart; s.loopEnd = Math.min(d.loopEnd, buf.duration);
      s.connect(this.gain[d.stems[i]]);
      s.start(t, d.loopStart);
      this.src.push(s);
    });
    this.running = true;
  }
  /**
   * Set the layers' levels (missing stems go silent). restart: begin again from bar one, cutting straight in (under a
   * hit). Returns false while the set is still loading.
   */
  mix(levels, tc = 1.2, restart = false) {
    if (!this.ready) return false;
    const t = this.a.now, any = levels && Object.values(levels).some((g) => g > 0.001);
    if (any && (!this.running || restart)) {
      for (const s of this.def.stems) setP(this.gain[s].gain, 0, t, 0);
      this.start(t + 0.02);
      if (restart) tc = 0;
    }
    for (const s of this.def.stems) {
      const g = (levels && levels[s]) || 0;
      this.level[s] = g;
      if (this.running) setP(this.gain[s].gain, g, restart ? t + 0.02 : t, tc);
    }
    this.quietSince = any ? 0 : t + tc * 4;
    return true;
  }
  /** Cut dead (the gala's power cut). */
  cut() { const t = this.a.now; for (const s of this.def.stems) { this.level[s] = 0; setP(this.gain[s].gain, 0, t, 0.004); } this.quietSince = t; }
  /** A silent set stops its sources (and starts again from bar one when it is next heard). */
  tick(now) { if (this.running && this.quietSince && now > this.quietSince + A.SCORE_IDLE_STOP) this.stopSources(); }
  stopSources() {
    for (const s of this.src) { try { s.stop(); } catch (e) { /* stopped */ } try { s.disconnect(); } catch (e) { /* gone */ } }
    this.src.length = 0; this.running = false;
  }
  /** Free the decoded audio (the compressed files stay cached). */
  release() { this.stopSources(); this.buffers = null; this.loading = null; forget(this.def.files); }
  dispose() { this.release(); try { this.out.disconnect(); } catch (e) { /* gone */ } }
}

/** One-shot hits (braams, slams, the riser), decoded on demand and played into a destination. */
export class Hits {
  constructor(audio, dest) { this.a = audio; this.dest = dest; this.buf = new Map(); this.loading = new Map(); }
  load(names) {
    return Promise.all(names.filter(hasHit).map((n) => {
      if (!this.loading.has(n)) {
        this.loading.set(n, decodeFile(this.a, n).then((b) => { this.buf.set(n, b); return b; })
          .catch(() => { this.loading.delete(n); return null; }));
      }
      return this.loading.get(n);
    }));
  }
  /** Play a hit now; offset skips into it (the last seconds of the riser). Returns false if it is not loaded. */
  play(name, gain = 1, offset = 0) {
    const b = this.buf.get(name);
    if (!b || !this.a.ctx) return false;
    const s = this.a.ctx.createBufferSource(), g = this.a.ctx.createGain();
    s.buffer = b; g.gain.value = gain * A.SCORE_GAIN;
    s.connect(g); g.connect(this.dest);
    s.start(this.a.now, Math.max(0, Math.min(b.duration - 0.05, offset)));
    s.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
    return true;
  }
  release() { forget(this.loading.keys()); this.buf.clear(); this.loading.clear(); }
}
