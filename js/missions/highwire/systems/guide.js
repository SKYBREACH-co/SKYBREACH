// The way on: where the HUD's objective marker points for the local player (hud.js draws it; Settings: Objective
// marker turns it off).
//  - ROOF: once the roof is secure, the player's rappel anchor on the south parapet;
//  - PLANT: the main breaker until the power is cut, then back up the bulkhead to the anchors;
//  - EXEC: Rook's office for the access card, then the express lift's floor 62 doors;
//  - VAULT: the drill (stop it once floor 59 is clear);
//  - CRASH: Rook, crawling from the wreck;
//  - the last two hostiles standing on the player's floor (the roof, the Sky Lounge's two levels, 62 or 59) are
//    marked as well, so nobody hunts the last man for minutes.
// A goal on another level is reached by the stairs: the marker goes to the near end of the first flight on the way
// (breadth first over the open nav links, never a rigged or chained flight), and to the flight's far end while you
// are on it.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';

const LEV = HW.levels, SH = HW.shaft;
const LIFT_DOORS = new THREE.Vector3((SH.x[0] + SH.x[1]) / 2, LEV.f62.floor + 1.2, SH.z[1] + 0.3);
const LAST = 2;               // mark the hostiles of a floor once this few are left
const NEAR = 1.8;             // the goal marker goes once you are this close (m, plan)
// the levels whose hostiles count together (the Sky Lounge is one fight on two levels)
const FIGHT = { f60: 'lounge', f61: 'lounge', roof: 'roof', pad: 'roof' };
const SHORT = { roof: 'ROOF', pad: 'HELIPAD', f63: 'FLOOR 63', f62: 'FLOOR 62', f61: 'FLOOR 61', f60: 'FLOOR 60', f59: 'FLOOR 59' };

export class Guide {
  constructor(mission) {
    this.mission = mission;
    this.goal = { pos: new THREE.Vector3(), level: null, label: '' };
    this.out = { goal: null, hostiles: [] };
    this._mark = { pos: new THREE.Vector3(), label: '', dist: 0, kind: 'goal' };
  }
  get w() { return this.mission.w; }

  /** What to mark for player p now: { goal: { pos (TF), label, dist } | null, hostiles: [Hijacker] }. */
  marks(p) {
    const out = this.out;
    out.goal = null; out.hostiles.length = 0;
    const wk = p && p.hwWalk;
    if (!wk || !wk.level || !this.w || !this.w.space || G.cinematic) return out;
    const here = wk.level.id;
    // the last of a floor's hostiles
    const fight = FIGHT[here] || here, left = [];
    for (const h of G.hijackers) {
      if (!h.alive || !h.hostile || h.gone || h.state === 'surrendered' || (h.c && !h.c.root.visible)) continue;
      // the roof's sentries are plain bodies without a level of their own: found once from where they stand
      const L = h.level || h._guideLevel || (h._guideLevel = this.w.space.levelAt(h.pos.x, (h.floorY ?? h.pos.y) + 0.5, h.pos.z));
      if (L && (FIGHT[L.id] || L.id) === fight) left.push(h);
    }
    if (left.length && left.length <= LAST) out.hostiles.push(...left);
    // the objective, by the stairs if it is on another level
    const g = this.objective(p);
    if (!g) return out;
    const m = this._mark;
    m.kind = 'goal';
    if (g.level === here && !wk.link) {
      m.pos.copy(g.pos); m.label = g.label;
    } else {
      const hop = this.hop(wk, g.level);
      if (!hop) return out;
      m.pos.copy(hop.pos).y += 1.2;
      const up = (LEV[g.level] ? LEV[g.level].floor : 0) > (LEV[here] ? LEV[here].floor : 0);
      m.label = 'STAIRS ' + (up ? '▲' : '▼') + ' ' + (SHORT[g.level] || g.level.toUpperCase()) + ' · ' + g.label;
    }
    m.dist = Math.hypot(m.pos.x - wk.pos.x, m.pos.z - wk.pos.z);
    if (m.dist < NEAR && Math.abs(m.pos.y - wk.pos.y) < 2.5) return out;
    out.goal = m;
    return out;
  }

  /** The phase's goal for p: { pos, level, label } or null. */
  objective(p) {
    const w = this.w, hw = G.mission.highwire, ph = G.phases, g = this.goal;
    const set = (v, level, label, up = 1.2) => { g.pos.copy(v); g.pos.y += up; g.level = level; g.label = label; return g; };
    switch (G.phase) {
      case 'ROOF':
      case 'PLANT': {
        if (G.phase === 'PLANT' && !hw.power && w.plant) return set(w.plant.breaker.pos, 'f63', 'MAIN BREAKER', 1.3);
        if (!G.mission.done || !G.mission.done.has('roof')) return null;
        const a = ph.rappel.anchors[ph.rappel.landingIndex(p)];
        return a ? set(a.eye, 'roof', 'RAPPEL ANCHOR', 0.3) : null;
      }
      case 'EXEC':
        if (!hw.card && w.exec) return set(w.exec.office.at, 'f62', 'ROOK\'S ACCESS CARD', 0.4);
        return set(LIFT_DOORS, 'f62', 'EXPRESS LIFT', 0);
      case 'VAULT':
        if (!w.vault || (G.mission.highwire.drill && G.mission.highwire.drill.done)) return null;
        return set(w.vault.drill.tip, 'f59', ph.drill.standing() ? 'THE DRILL' : 'STOP THE DRILL', 0.5);
      case 'CRASH': {
        const r = ph.finale.rook;
        if (!r || !r.alive || !r.pos) return null;
        return set(r.pos, r.level ? r.level.id : 'roof', 'ROOK', 0.6);
      }
      default: return null;
    }
  }

  /**
   * The next flight on the way from the walker's level to level `to`: { pos (the end to walk to, TF), to (the level
   * that end is on) }, or null with no open way.
   */
  hop(wk, to) {
    const sp = this.w.space, dist = this.distances(sp, to);
    // on a flight: its end nearer the goal
    if (wk.link) {
      const l = wk.link, a = this.endOf(sp, l, l.from), b = this.endOf(sp, l, l.to);
      const df = dist.get(l.from) ?? 1e9, dt = dist.get(l.to) ?? 1e9;
      return df <= dt ? { pos: a, to: l.from } : { pos: b, to: l.to };
    }
    const here = wk.level.id, d0 = dist.get(here);
    if (d0 === undefined) return null;
    let best = null, bd = 1e9;
    for (const l of sp.levels[here].links) {
      if (l.blocked) continue;
      const other = l.from === here ? l.to : l.from;
      if ((dist.get(other) ?? 1e9) !== d0 - 1) continue;
      // stair A is the squad's way between the floors (the briefing's route): the others only when much nearer
      const e = this.endOf(sp, l, here), d = Math.hypot(e.x - wk.pos.x, e.z - wk.pos.z) + (l.id.startsWith('stairA') ? 0 : 15);
      if (d < bd) { bd = d; best = { pos: e, to: here }; }
    }
    return best;
  }
  /** Each level's number of flights from level `to` over the open links (breadth first). */
  distances(sp, to) {
    if (this._dTo === to && this._dLinks === sp.links.length && this._dBlocked === this.blockedKey(sp)) return this._dist;
    const dist = new Map([[to, 0]]), queue = [to];
    while (queue.length) {
      const id = queue.shift(), L = sp.levels[id];
      if (!L) continue;
      for (const l of L.links) {
        if (l.blocked) continue;
        const other = l.from === id ? l.to : l.from;
        if (!dist.has(other)) { dist.set(other, dist.get(id) + 1); queue.push(other); }
      }
    }
    this._dTo = to; this._dLinks = sp.links.length; this._dBlocked = this.blockedKey(sp); this._dist = dist;
    return dist;
  }
  blockedKey(sp) { let k = ''; for (const l of sp.links) if (l.blocked) k += l.id; return k; }
  /** The end of a link that lies on a level (the one nearer that level's floor height). */
  endOf(sp, l, level) {
    const y = sp.levels[level].y, a = l.pts[0], b = l.pts[l.pts.length - 1];
    return Math.abs(a.y - y) <= Math.abs(b.y - y) ? a : b;
  }
}
