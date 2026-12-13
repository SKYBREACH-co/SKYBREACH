// Operation Highwire's debrief tally (Scoring): the points the mission's own systems give as it goes (sentries, clean
// fast-ropes, the window breach, the power cut, tripwires, the card, the drill and the core, Rook, hostiles
// neutralised or zip-tied, civilian hits) plus the end-of-mission ones: each hostage alive +20, Marsh unharmed
// +1,000, Wraith 1's hull above 75 +300, and the time bonus clamp(3000 * (1 - (seconds - 1200) / 1200), 0, 3000).
// The rating after Mission 1's difficulty multipliers (S 14,000, A 11,000, B 8,000, C 5,000, else D), the eight new
// medals, and the record (best score, best rating, medals) kept per mission under save.missionRecords.highwire.
import { G } from '../../state.js';
import { CONFIG, DIFFICULTY } from '../../config.js';
import * as Save from '../../save.js';
import { clamp, dailySeed, formatTime } from '../../utils.js';
import { HW, HW_MEDALS } from './config.js';

const SC = HW.scoring;
const RATING_ORDER = ['D', 'C', 'B', 'A', 'S'];

/** Mission 2's saved records: { ratings, best, medals, daily } under save.missionRecords.highwire. */
export function highwireRecords(save = G.save) {
  save.missionRecords = save.missionRecords || {};
  return save.missionRecords.highwire || (save.missionRecords.highwire = { ratings: {}, best: {}, medals: {} });
}

/** The medals earned, from the mission's record (ids of HW_MEDALS, in their order). */
export function medalsEarned(m = G.mission) {
  const st = m.stats, hw = m.highwire, out = [];
  const sentries = (HW.counts[G.difficulty] || HW.counts.operator).sentries;
  if (st.sentries >= sentries && st.sentryHeads >= sentries) out.push('eagleEye');
  const ropes = Object.values(st.ropes || {});
  if (ropes.length && ropes.every((g) => g === 'clean')) out.push('featherRope');
  if (m.done && m.done.has('rappel') && !(st.guestHits > 0)) out.push('glassAct');
  if (hw.darkBreach) out.push('lightsOut');
  const f62 = HW.levels.f62.floor;
  if (hw.loungeBreachAt !== null && !m.zonesAlarmed.has('f62') && m.done && m.done.has('card')
    && !G.hijackers.some((h) => h.hostile && Math.abs((h.floorY ?? h.pos.y) - f62) < 1.5)) out.push('ghostFloor');
  if (hw.drill.stopped && hw.drill.stoppedLeft > HW.vault.KEEPER_LEFT) out.push('vaultKeeper');
  if (hw.rook === 'arrested') out.push('cuffed');
  if (hw.corsair.by === 'squad') out.push('tailGunner');
  return Object.keys(HW_MEDALS).filter((id) => out.includes(id));
}

/** The rating for a score (the multipliers are already in it). */
export function ratingFor(score) {
  for (const [r, at] of SC.RATINGS) if (score >= at) return r;
  return 'D';
}

/**
 * The debrief: the end-of-mission points, medals and rating, saved. Returns the summary the score screen shows
 * (Mission 1's Finale.showScore with Mission 2's title, stats and medal table).
 */
export function tally() {
  const m = G.mission, st = m.stats, hw = m.highwire, P = G.phases;
  const mult = CONFIG.scoring.MULT[G.difficulty] || 1;
  const seconds = Math.max(0, (m.endedAt || G.time) - (m.startedAt || 0));
  // the hostages alive (the 96 in the Sky Lounge, less any killed)
  const hostages = Math.max(0, hw.hostagesAlive | 0);
  if (hostages > 0) P.addScore(SC.hostage * hostages, 'HOSTAGES ALIVE');
  const marsh = hw.marsh !== 'dead' && !(G.phases.finale && G.phases.finale.marshHarmed);
  if (marsh) P.addScore(SC.marsh, 'MARSH UNHARMED');
  if (hw.wraith1Hull > 75) P.addScore(SC.hull, 'WRAITH 1 HULL');
  const timeBonus = Math.round(clamp(SC.TIME_MAX * (1 - (seconds - SC.TIME_FULL) / SC.TIME_SPAN), 0, SC.TIME_MAX));
  if (timeBonus > 0) P.addScore(timeBonus, 'TIME BONUS');
  const medals = medalsEarned(m);
  m.medals = medals;
  const score = m.score, rating = ratingFor(score);
  m.rating = rating;
  const accuracy = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
  const sum = {
    score, rating, medals, seconds, timeBonus, mult, accuracy,
    difficulty: (DIFFICULTY[G.difficulty] || {}).name || G.difficulty,
    points: m.points.slice(), stats: Object.assign({}, st), civilians: m.civilianHits,
    title: 'OPERATION HIGHWIRE', medalTable: HW_MEDALS,
    rows: [['Time', formatTime(seconds)], ['Accuracy', accuracy + '%'], ['Shots fired', st.shots], ['Headshots', st.headshots], ['Sentries', st.sentries],
      ['Neutralised', st.neutralised], ['Zip-tied', st.zipTies], ['Knife and takedowns', st.knifeKills], ['Flashbangs', st.flashbangs],
      ['Civilians hit', m.civilianHits], ['Hostages alive', hostages], ['Wraith 1 hull', Math.round(hw.wraith1Hull) + '%'],
      ['Elena Marsh', marsh ? 'Unharmed' : 'Injured'], ['Data core', hw.core === 'secured' ? 'Secured' : hw.core === 'recovered' ? 'Recovered' : 'Lost'],
      ['Silas Rook', hw.rook === 'arrested' ? 'Arrested' : 'Killed']]
  };
  sum.unlocks = record(sum);
  return sum;
}

/** Save the medals, the best rating and the best score for this difficulty (and the daily best). */
export function record(sum) {
  const save = G.save, r = highwireRecords(save);
  for (const id of sum.medals) r.medals[id] = (r.medals[id] || 0) + 1;
  const prev = r.ratings[G.difficulty];
  if (!prev || RATING_ORDER.indexOf(sum.rating) > RATING_ORDER.indexOf(prev)) r.ratings[G.difficulty] = sum.rating;
  const b = r.best[G.difficulty] || 0;
  sum.newBest = sum.score > b;
  if (sum.newBest) r.best[G.difficulty] = sum.score;
  if (G.daily) {
    const key = String(dailySeed());
    r.daily = r.daily || {};
    sum.dailyBest = Math.max(r.daily[key] || 0, sum.score);
    r.daily[key] = sum.dailyBest;
  }
  save.missions = (save.missions || 0) + 1;
  Save.flush();
  return [];
}
