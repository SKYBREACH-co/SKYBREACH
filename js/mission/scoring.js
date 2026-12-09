// Scoring and medals: points from mission events (zip-ties, neutralised, headshots, knife and takedown kills, Sync
// Breaches, quiet zones, civilian hits), the debrief tally (time bonus, hull, captain), ratings, medals, saved records
// and the unlocks they open.
import { G } from '../state.js';
import { CONFIG, MEDALS, UNLOCKS, DIFFICULTY } from '../config.js';
import * as Save from '../save.js';
import { clamp, dailySeed } from '../utils.js';

const S = CONFIG.scoring;
const RATING_ORDER = ['D', 'C', 'B', 'A', 'S'];

export class Scoring {
  constructor() {
    this.civVictims = new Set();
    const bus = G.bus;
    bus.on('mission:reset', () => this.civVictims.clear());
    bus.on('hijacker:arrested', () => { G.mission.stats.zipTies++; this.add(S.zipTie, 'Hijacker zip-tied'); });
    bus.on('hijacker:down', (d) => {
      const st = G.mission.stats;
      st.neutralised++;
      this.add(S.neutralised, d.kind === 'voss' ? 'Voss neutralised' : 'Hostile neutralised');
      if (d.headshot) { st.headshots++; this.add(S.headshot, 'Headshot'); }
      if (d.knife || d.takedown) { st.knifeKills++; this.add(S.knife, d.takedown ? 'Takedown' : 'Knife kill'); }
    });
    bus.on('hit', (h) => { if (h.victim && (h.victim.kind === 'hijacker' || h.victim.kind === 'voss') && G.local && h.by === G.local.id) G.mission.stats.hits++; });
    bus.on('civilian:hit', (d) => this.onCivilian(d));
    bus.on('breach:sync', () => this.add(S.syncBreach, 'Sync breach'));
    bus.on('zone:quiet', (d) => this.add(S.zoneQuiet, 'Zone cleared quietly'));
    bus.on('flashbang:thrown', () => { G.mission.stats.flashbangs++; });
  }
  add(points, label) { if (G.phases) G.phases.addScore(points, label); }

  /** Each passenger or crew member counts once, however many rounds they took. */
  onCivilian(d) {
    const m = G.mission;
    const key = d.victim ? (d.victim.id || d.victim) : Math.random();
    if (this.civVictims.has(key)) return;
    this.civVictims.add(key);
    m.civilianHits++;
    m.stats.civilianHits++;
    this.add(S.civilian, 'Civilian hit');
    if (G.audio) G.audio.say('mercer_civilian', { priority: true });
    G.bus.emit('mission:civilian', { count: m.civilianHits });
  }

  /** The debrief: final bonuses, medals and rating. Returns the summary the score screen shows. */
  tally() {
    const m = G.mission, st = m.stats;
    const mult = S.MULT[G.difficulty] || 1;
    const start = m.greenAt ?? m.startedAt ?? 0;
    const seconds = Math.max(0, (m.endedAt || G.time) - start);
    const timeBonus = Math.round(clamp(S.timeBonus * (1 - (seconds - S.TIME_FULL) / S.TIME_ZERO_SPAN), 0, S.timeBonus));
    if (timeBonus > 0) this.add(timeBonus, 'Time bonus');
    const hullLost = Math.max(0, CONFIG.mission.HULL - m.hull);
    if (hullLost > 0) this.add(S.hullPoint * hullLost, 'Hull integrity lost');
    const pilot = G.crew.find((c) => c.role === 'pilot');
    const captain = pilot && !pilot.harmed;
    if (captain) this.add(S.captain, 'Captain rescued unharmed');
    // medals
    const medals = [];
    const p = G.local;
    const catches = Object.values(st.catches || {});
    if (catches.length && catches.every((g) => g === 'clean')) medals.push('cleanCatch');
    if (p && p.catch && p.catch.firstShotHit && p.catch.firstHookDist >= 50) medals.push('bullseye');
    if (m.formation) medals.push('formation');
    if (!m.everAlarm) medals.push('ghost');
    if (!m.civilianHits) medals.push('cleanSweep');
    const regulars = G.hijackers.filter((h) => h.kind === 'hijacker' && !h.rusher);
    if (regulars.length && regulars.every((h) => h.state === 'cuffed')) medals.push('zipTieKing');
    if (m.hull >= CONFIG.mission.HULL) medals.push('steadyHands');
    if (m.recoveredIn !== undefined && m.recoveredIn < 10) medals.push('iceCold');
    m.medals = medals;
    const score = m.score;
    let rating = 'D';
    for (const [r, at] of S.RATINGS) if (score >= at) { rating = r; break; }
    m.rating = rating;
    const accuracy = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
    const summary = {
      score, rating, medals, seconds, timeBonus, hullLost, captain, mult, accuracy,
      difficulty: (DIFFICULTY[G.difficulty] || {}).name || G.difficulty,
      points: m.points.slice(), stats: Object.assign({}, st), civilians: m.civilianHits, hull: m.hull
    };
    summary.unlocks = this.record(summary);
    return summary;
  }

  /** Save medals, ratings and best scores; return the names of anything newly unlocked. */
  record(sum) {
    const save = G.save;
    const before = unlockedSet(save);
    save.medals = save.medals || {};
    for (const id of sum.medals) save.medals[id] = (save.medals[id] || 0) + 1;
    save.ratings = save.ratings || {};
    const prev = save.ratings[G.difficulty];
    if (!prev || RATING_ORDER.indexOf(sum.rating) > RATING_ORDER.indexOf(prev)) save.ratings[G.difficulty] = sum.rating;
    if (sum.rating === 'S' && G.difficulty === 'tierOne') save.goldenGrapple = true;
    save.best = save.best || {};
    const b = save.best[G.difficulty] || 0;
    sum.newBest = sum.score > b;
    if (sum.newBest) save.best[G.difficulty] = sum.score;
    if (G.daily) {
      const key = String(dailySeed());
      save.daily = save.daily || {};
      sum.dailyBest = Math.max(save.daily[key] || 0, sum.score);
      save.daily[key] = sum.dailyBest;
    }
    save.missions = (save.missions || 0) + 1;
    Save.flush();
    const after = unlockedSet(save);
    const fresh = [];
    for (const k of after) if (!before.has(k)) fresh.push(k.split(':').slice(1).join(':'));
    return fresh;
  }
}

/** Every cosmetic unlocked by the saved medals and ratings, as 'kind:Name'. */
export function unlockedSet(save) {
  const out = new Set();
  const best = RATING_ORDER.reduce((acc, r) => (Object.values(save.ratings || {}).includes(r) ? r : acc), null);
  for (const kind in UNLOCKS) for (const u of UNLOCKS[kind]) if (isUnlocked(u.req, save, best)) out.add(kind + ':' + u.name);
  return out;
}
export function isUnlocked(req, save, bestRating) {
  if (!req) return true;
  if (req === 'goldenGrapple') return !!save.goldenGrapple;
  const [k, v] = req.split(':');
  if (k === 'medal') return !!(save.medals && save.medals[v]);
  if (k === 'rating') {
    const best = bestRating ?? RATING_ORDER.reduce((acc, r) => (Object.values(save.ratings || {}).includes(r) ? r : acc), null);
    return !!best && RATING_ORDER.indexOf(best) >= RATING_ORDER.indexOf(v);
  }
  return false;
}
export { MEDALS };
