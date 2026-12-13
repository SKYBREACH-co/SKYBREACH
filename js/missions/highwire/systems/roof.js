// ROOF (Mission flow 6): securing Halcyon Tower's roof. The squad fights the sentries left standing in third person
// (outside.js); this system keeps the rest of the roof's rules:
//  - the sentries hear the squad's noise (Mission 1's noise events: loud shots and flashbangs raise the Alarm,
//    anything quieter makes them suspicious);
//  - a hostile's body that goes through the 6 m BMU gap falls (Gore additions: Falls): the ragdoll drops out of sight
//    with a scream that fades and pitches down, and is taken away once it is far below;
//  - a body that comes off the helipad deck's rim lands in its safety net (1.5 m ring at y +5.5);
//  - once no hostile is left on the roof, the helipad or the pad stairs, the roof is secure.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { inPad } from '../space.js';
import { P_NAMES } from '../../../anim/ragdoll.js';

const T = HW.tower, FL = HW.falls;
const CHEST = P_NAMES.indexOf('chest');
const _c = new THREE.Vector3();

export class RoofSystem {
  constructor(mission) {
    this.mission = mission;
    this.reset();
    // the squad's noise reaches the sentries (shots, flashbangs, shouts, the knife); the hostiles inside hear it
    // through Mission 1's perception (systems/fight.js)
    hwOn('noise', (e) => {
      if (!e || !e.pos || !e.radius || !G.players.has(e.by)) return;
      for (const h of G.hijackers) if (h.brain && h.brain.kind === 'sentry' && h.alive) h.brain.hear(e);
    });
  }
  reset() {
    this.secured = false;
    this.falling = [];
  }

  /** The middle of a ragdoll's chest (TF). */
  chest(r, out) { const o = CHEST * 3; return out.set(r.pos[o], r.pos[o + 1], r.pos[o + 2]); }

  step(dt) {
    this.stepBodies(dt);
    // secure: nobody hostile left up top (the roof, the helipad, the pad stairs), once the phase has settled
    if (G.phase === 'ROOF' && !this.secured && G.phaseTime > 2) {
      const m = G.mission;
      if (m.done && m.done.has('roof')) this.secured = true;
      else if (!G.hijackers.some((h) => h.hostile && h.floorY > -1)) this.secure();
    }
  }

  /** The roof is clear: the objective, a banner, and the way on (the anchors on the south edge, the bulkhead). */
  secure() {
    this.secured = true;
    G.phases.objectiveDone('roof');
    G.bus.emit('roof:secure', {});
    if (G.hud) G.hud.banner('ROOF SECURE', 'Rappel anchors on the south edge · the stair bulkhead leads down to the plant room', '#56D8FF');
    G.audio.sfx('score', { gain: 0.5 });
  }

  /** Bodies on the roof: over the BMU gap (a fall), off the deck's rim (into the net). */
  stepBodies(dt) {
    for (const h of G.hijackers) {
      const r = h.ragdoll;
      if (!r || r.frozen || h.fell) continue;
      const c = this.chest(r, _c);
      // the roof: through the gap in the parapet and past the edge
      if (Math.abs(h.floorY) < 0.5 && c.x < T.BMU_GAP.x + 0.1 && c.z > T.BMU_GAP.z[0] && c.z < T.BMU_GAP.z[1]) { this.goOver(h, r, c); continue; }
      // the deck: the net catches whatever comes off its rim
      if (Math.abs(h.floorY - T.PAD.y) < 0.1 && !h.netted) {
        r.floorY = T.PAD.netY;
        if (!inPad(c.x, c.z, -0.1)) { h.netted = true; G.audio.sfx('hwNetCatch', { pos: c.clone(), gain: 0.8 }); }
      }
    }
    // the falls under way: keep them falling, then take them away
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i], r = f.h.ragdoll;
      f.t += dt;
      if (!r) { this.falling.splice(i, 1); continue; }
      r.t = Math.min(r.t, 1);                              // no resting in mid-air
      const c = this.chest(r, _c);
      if (c.y < FL.HIDE_Y || f.t > FL.HIDE_T) {
        f.h.c.root.visible = false;
        r.onFreeze = null;
        r.freeze();
        this.falling.splice(i, 1);
      }
    }
  }

  /** Over the edge: the floor goes from under him (down to the street), out past the facade, and the scream. */
  goOver(h, r, c) {
    h.fell = true; h.gone = true;
    r.floorY = HW.frame.STREET_Y;
    r.collide = null;
    // carried out past the face of the tower
    const k = FL.PUSH * CONFIG.DT;
    for (let i = 0; i < r.n; i++) r.prev[i * 3] += k;
    G.audio.sfx('hwFallScream', { pos: c.clone().setY(c.y + 0.3), gain: 1, ref: 10 });
    this.falling.push({ h, t: 0 });
    G.bus.emit('hostile:fell', { id: h.id, pos: c.clone() });
  }

  dispose() { this.falling.length = 0; }
}
