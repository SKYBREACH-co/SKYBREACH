// Who is where in Halcyon Tower: hostiles by slot (HW.slots) for the chosen difficulty, on Mission 1's Hijacker
// bodies with Mission 2's brains. The rooftop sentries (S1 to S5) stand from the start of the mission, so the
// briefing's door shot shows them on the roof; the layout seed sets each one's patrol phase.
import * as THREE from 'three';
import { G } from '../../state.js';
import { Hijacker } from '../../entities/hijacker.js';
import { HW } from './config.js';
import { SentryBrain } from './ai/hostiles.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** The slot ids of one kind in use on a difficulty, in slot order. */
export function slotsFor(kind, difficulty) {
  return Object.entries(HW.slots).filter(([, s]) => s.kind === kind && s.diff.includes(difficulty)).map(([id]) => id);
}

/** A hostile body at a slot: the rig, the weapon, its deck's height and collision grid, under the tower root. */
export function spawnHostile(w, id, o = {}) {
  const def = HW.slots[id], H = HW.hostiles[o.type || def.kind] || HW.hostiles.merc;
  const pos = V(def.pos);
  const level = w.space.levelAt(pos.x, pos.y + 0.5, pos.z);
  const h = new Hijacker({
    id, slot: id, kind: 'hijacker', model: o.model || def.kind, weapon: H.weapon || 'ar9', pos, floorY: pos.y,
    yaw: def.face ?? 0, seed: o.seed, parent: w.root, grid: level ? level.grid : null
  });
  h.role = o.type || def.kind;
  h.maxHealth = h.health = H.hp;
  return h;
}

/**
 * S1-S5 by difficulty (Recruit 3, Operator 4, Tier One 5), each with a seeded patrol phase. only (a Set of ids):
 * just those (a checkpoint's survivors), drawing the same numbers from rng so each keeps its phase.
 */
export function spawnSentries(w, difficulty, rng, only = null) {
  const out = [];
  for (const id of slotsFor('sentry', difficulty)) {
    const seed = Math.floor(rng() * 1e6), phase = rng();
    if (only && !only.has(id)) continue;
    const h = spawnHostile(w, id, { type: 'sentry', model: 'sentry', seed });
    h.brain = new SentryBrain(h, { slot: id, def: HW.slots[id], phase });
    h.place();
    h.a.update(0);
    out.push(h);
  }
  return out;
}

/** Every hostile this milestone places (the later areas add theirs as they are built); o.only limits it to those ids. */
export function spawnAll(w, difficulty, rng, o = {}) {
  for (const h of G.hijackers) h.dispose();
  G.hijackers = [];
  G.hijackers.push(...spawnSentries(w, difficulty, rng, o.only || null));
  return G.hijackers;
}
