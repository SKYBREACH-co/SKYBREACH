// Who is where in Halcyon Tower: hostiles by slot (HW.slots) for the chosen difficulty, on Mission 1's Hijacker
// bodies with Mission 2's brains. The rooftop sentries (S1 to S5) stand from the start of the mission, so the
// briefing's door shot shows them on the roof; the layout seed sets each one's patrol phase. Inside, the plant room
// (P1, P2), the Sky Lounge (G1 to G10 and the Heavy HV1), the executive floor (E1 to E6) and the vault floor (V1, the
// drill tech, V2 to V7 and the Heavy HV2) stand at their posts or walk their routes from the start, each on his own
// floor's grid and drawn with that floor. The finale's F1 to F4 come with the finale.
import * as THREE from 'three';
import { G } from '../../state.js';
import { Hijacker } from '../../entities/hijacker.js';
import { HW } from './config.js';
import { SentryBrain, Merc, MercBrain, HeavyBrain, TechBrain, resetHostages } from './ai/hostiles.js';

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

/** The slots inside the tower (below the roof) on a difficulty, in slot order: the plant room, lounge, exec and vault floors. */
export function interiorSlots(difficulty) {
  return Object.entries(HW.slots).filter(([, s]) => s.kind !== 'sentry' && s.pos[1] < -1 && s.diff.includes(difficulty)).map(([id]) => id);
}

/**
 * The hostiles inside: mercs (guards at their posts, patrols on their routes, G10 waiting in the kitchen), the
 * Heavies and the drill tech, each with a seeded look and patrol phase. Mercs carry one frag on Operator and Tier One.
 * only (a Set of ids): just those, drawing the same numbers from rng so each keeps his look and phase.
 */
export function spawnInterior(w, difficulty, rng, only = null) {
  const out = [];
  const frags = difficulty === 'recruit' ? 0 : 1;
  for (const id of interiorSlots(difficulty)) {
    const seed = Math.floor(rng() * 1e6), phase = rng();
    if (only && !only.has(id)) continue;
    const def = HW.slots[id], pos = V(def.pos);
    const level = w.space.levelAt(pos.x, pos.y + 0.5, pos.z);
    const role = def.kind === 'heavy' ? 'heavy' : def.kind === 'tech' ? 'tech' : 'merc';
    const H = HW.hostiles[role];
    const h = new Merc({
      id, slot: id, kind: 'hijacker', role, level, model: role === 'heavy' ? 'heavy' : 'merc', weapon: H.weapon || 'ar9',
      pos, floorY: pos.y, yaw: def.face ?? 0, seed, parent: (w.floors && w.floors[level.id]) || w.root, grid: level.grid
    });
    h.maxHealth = h.health = H.hp;
    const o = { slot: id, def, level, phase, home: pos, yaw: def.face ?? 0, route: def.route || null, loop: !!def.loop,
      kind: def.kind === 'patrol' ? 'patrol' : 'guard', frags, wait: def.kind === 'kitchen' ? def.delay : 0 };
    h.brain = role === 'heavy' ? new HeavyBrain(h, o) : role === 'tech' ? new TechBrain(h, o) : new MercBrain(h, o);
    h.place();
    h.a.update(0);
    out.push(h);
  }
  return out;
}

/** Every hostile from the start of the mission (the finale adds its own); o.only limits it to those ids. */
export function spawnAll(w, difficulty, rng, o = {}) {
  for (const h of G.hijackers) h.dispose();
  G.hijackers = [];
  resetHostages();
  const only = o.only || null;
  G.hijackers.push(...spawnSentries(w, difficulty, rng, only));
  G.hijackers.push(...spawnInterior(w, difficulty, rng, only));
  return G.hijackers;
}
