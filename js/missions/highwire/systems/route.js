// The route down from the Sky Lounge (Mission flow 9 to 11): what the squad does on its way to the shaft.
//  - SKYLOUNGE -> EXEC once the whole squad is up on the mezzanine and no hostile is left standing on floors 60 and
//    61 (Mercer: "Sky Lounge secure."). EXEC's music is the stealth layer if the power is cut, the combat layer if not;
//  - the squad's first boots on floor 62: Rook on the PA (hw_rook_pa_03);
//  - Rook's access card (hold F for 1 s behind his desk): the top drawer runs out, the card is lifted (cardPickup,
//    its 'card' event at 0.6 s), +200 and the objective;
//  - the express lift's floor 62 doors (L2, x -2 to 0, z -5.5): with the card taken and the whole squad within 3 m of
//    them, hold F for 2 s (pryDoors: the leaves part from 0.3 s to 1.8 s, 0.9 m in all). Let go early and their closers
//    pull them shut again. Open: the cold air of the shaft, the landing wall's collision off for rounds, and SHAFT;
//  - in SHAFT, at the open doors, F clips you to the beam (the shaft rappel: shaft.js, systems/liftshaft.js).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { smoothstep } from '../../../utils.js';

const EX = HW.exec, SH = HW.shaft, LEV = HW.levels;
const LOUNGE_Y = [LEV.f60.floor - 0.5, LEV.f61.floor + 3];
const DOOR = new THREE.Vector3((SH.x[0] + SH.x[1]) / 2, LEV.f62.floor, SH.z[1]);
const AT_DOORS = 1.4;                      // close enough to the doors to put hands to them
const PRY_K = SH.PRY_OPEN / (2 * SH.DOOR_LEAF * 0.9);   // the leaves' travel (setDoor) for a 0.9 m gap
const SECURE_DELAY = 1.5;                  // the last hostile down, then Mercer

/** A player's feet (TF): the walker for a local player, the last synced position for a remote one. */
export function feetOf(q) { return q.local ? (q.hwWalk ? q.hwWalk.pos : null) : q.pos || null; }

export class RouteSystem {
  constructor(mission) {
    this.mission = mission;
    this.reset();
  }
  get w() { return this.mission.w; }
  reset() {
    this.drawerWant = 0;
    this.pryK = 0; this.pryHeld = false; this.open = false;
    this.reached62 = false;
    this.clearT = -1;
    const w = this.w;
    if (w) {
      w.exec.office.setDrawer(0); w.exec.office.setCard(true);
      w.shaft.resetDoors();
      this.l2(true, true);
    }
  }
  /** The L2 landing walls to rounds: floor 62's shut until pried, floor 59's until blown. */
  l2(f62, f59) { const sp = this.w.space; sp.level('f62').l2Box.enabled = f62; sp.level('f59').l2Box.enabled = f59; }

  /** Everyone who comes down the route: the squad, not the Overwatch role and not anyone out of the fight. */
  squad() {
    const out = [];
    for (const q of G.players.values()) if (q.role !== 'overwatch' && !G.mission.outPlayers.has(q.id)) out.push(q);
    return out;
  }
  /** Is every squad member within 3 m of the floor 62 lift doors? */
  squadAtDoors() {
    const sq = this.squad();
    if (!sq.length) return false;
    for (const q of sq) {
      const f = feetOf(q);
      if (!f || Math.abs(f.y - LEV.f62.floor) > 1 || Math.hypot(f.x - DOOR.x, f.z - DOOR.z) > EX.SHAFT_R) return false;
    }
    return true;
  }
  /** On floor 62 in first person (not on a stair). */
  onF62(p) { const w = p.hwWalk; return p.state === 'hwInside' && !!w && !w.link && !!w.level && w.level.id === 'f62'; }

  // ---------------------------------------------------------------- the interactions (inside.js offers them)
  get interactions() {
    if (this._list) return this._list;
    const office = () => this.w.exec.office;
    const card = {
      id: 'hwCard', hold: EX.CARD_HOLD,
      at: (p) => {
        if (G.mission.highwire.card || !this.onF62(p)) return null;
        const s = office().spot, d = Math.hypot(p.hwWalk.pos.x - s.x, p.hwWalk.pos.z - s.z);
        return d < EX.CARD_R ? ['Take Rook\'s access card', d] : null;
      },
      onHold: (p, k) => {
        if (!this.drawerOpen) {
          this.drawerOpen = true;
          G.audio.sfx('hwDrawer', { pos: office().at.clone(), gain: 0.8 });
          if (p.a) p.a.play('cardPickup', { fade: 0.1, speed: 1.0 / EX.CARD_HOLD });
        }
        this.drawerWant = 1;
        office().setDrawer(Math.min(1, k / 0.5));
      },
      onRelease: (p) => { if (p.a) p.a.stop('upper', 0.15); },
      onDone: (p) => this.takeCard(p.id)
    };
    const pry = {
      id: 'hwPry', hold: SH.PRY,
      at: (p) => {
        if (this.open || G.phase !== 'EXEC' || !G.mission.highwire.card || !this.onF62(p)) return null;
        const f = p.hwWalk.pos, d = Math.hypot(f.x - DOOR.x, f.z - (DOOR.z + 0.35));
        if (d > AT_DOORS || !this.squadAtDoors()) return null;
        return ['Pry the lift doors open', d];
      },
      onHold: (p, k) => {
        if (!this.pryHeld) {
          this.pryHeld = true;
          G.audio.sfx('hwPry', { pos: DOOR.clone().setY(DOOR.y + 1.2), gain: 0.9 });
          if (p.a) p.a.play('pryDoors', { fade: 0.1, speed: 2.0 / SH.PRY });
        }
        // the clip's pull: the leaves part from 0.3 s to 1.8 s of its 2 s
        this.pryK = smoothstep(0.15, 0.9, k);
        this.pryHeldAt = G.time;
      },
      onRelease: (p) => { this.pryHeld = false; if (p.a) p.a.stop('full', 0.2); },
      onDone: (p) => this.openDoors(p.id)
    };
    const clip = {
      id: 'hwClip', hold: 0,
      at: (p) => {
        if (!this.open || G.phase !== 'SHAFT' || !this.onF62(p) || !G.phases.liftshaft.ropeFor(p)) return null;
        const f = p.hwWalk.pos, d = Math.hypot(f.x - DOOR.x, f.z - (DOOR.z + 0.35));
        return d < AT_DOORS ? ['Clip on to the beam', d] : null;
      },
      onDone: (p) => { p.setState('hwShaft', { stage: 'clip' }); }
    };
    this._list = [card, pry, clip];
    return this._list;
  }
  /** What to tell a player near something they can't use yet (the doors without the card, or the squad not there). */
  hint(p) {
    if (!this.onF62(p)) return null;
    const f = p.hwWalk.pos, near = Math.hypot(f.x - DOOR.x, f.z - (DOOR.z + 0.35)) < AT_DOORS + 0.6;
    if (!near || this.open) return null;
    if (!G.mission.highwire.card) return 'THE EXPRESS LIFT · ROOK\'S ACCESS CARD FIRST: HIS OFFICE, SOUTH-EAST CORNER';
    if (G.phase === 'EXEC' && !this.squadAtDoors()) return 'WAITING FOR THE SQUAD AT THE LIFT DOORS (3 M)';
    return null;
  }

  /** The card lifted from the drawer: +200, the objective. */
  takeCard(by, remote = false) {
    const hw = G.mission.highwire;
    if (hw.card) return;
    hw.card = true;
    const o = this.w.exec.office;
    o.setCard(false); o.setDrawer(1);
    G.audio.sfx('hwCard', { pos: o.at.clone(), gain: 0.8 });
    G.bus.emit('card', { by, remote });
    if (!remote) {
      G.phases.addScore(HW.scoring.card, 'ACCESS CARD');
      G.phases.objectiveDone('card');
    }
    if (G.hud) G.hud.toast('ROOK\'S ACCESS CARD — TO THE EXPRESS LIFT', '#56D8FF', 2.5);
  }
  /** The floor 62 doors forced: open for good, the shaft's air, SHAFT. */
  openDoors(by, remote = false) {
    if (this.open) return;
    this.open = true; this.pryK = 1; this.pryHeld = false;
    this.w.shaft.setDoor('f62', PRY_K);
    this.l2(false, this.w.space.level('f59').l2Box.enabled);
    G.audio.sfx('hwLiftDoor', { pos: DOOR.clone().setY(DOOR.y + 1.2), gain: 1 });
    G.bus.emit('shaft:open', { by, remote });
    G.phases.beginShaft(by);
  }
  /** For a checkpoint restart: the card and the doors as they were. */
  restore(card, open) {
    this.reset();
    const o = this.w.exec.office;
    if (card) { o.setCard(false); o.setDrawer(1); this.drawerOpen = true; }
    if (open) { this.open = true; this.pryK = 1; this.w.shaft.setDoor('f62', PRY_K); this.l2(false, true); }
    this.reached62 = !!card || open;
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const w = this.w;
    if (!w) return;
    // the leaves: following the pull while it is held, their closers shutting them again when it is not
    if (!this.open) {
      if (this.pryHeld && G.time - (this.pryHeldAt || 0) > 0.1) this.pryHeld = false;
      if (!this.pryHeld) this.pryK = Math.max(0, this.pryK - dt * 1.2);
      w.shaft.setDoor('f62', this.pryK * PRY_K);
    }
    // the drawer stays out once the card is gone; a hold let go slides it back
    if (!G.mission.highwire.card && !this.isHeld('hwCard')) {
      const o = w.exec.office;
      if (o.drawerK > 0) o.setDrawer(o.drawerK - dt * 1.5);
      else this.drawerOpen = false;
    }
    // the squad's first boots on floor 62 (from below): Rook greets them
    if (!this.reached62 && (G.phase === 'SKYLOUNGE' || G.phase === 'EXEC')) {
      for (const q of this.squad()) {
        const f = feetOf(q);
        if (f && Math.abs(f.y - LEV.f62.floor) < 0.3 && (q.state !== 'hwInside' || !q.hwWalk || !q.hwWalk.link)) {
          this.reached62 = true;
          G.phases.after(0.8, () => G.audio.say('hw_rook_pa_03'));
          break;
        }
      }
    }
    // SKYLOUNGE -> EXEC: the squad up on the mezzanine and the Sky Lounge clear
    if (G.phase === 'SKYLOUNGE' && G.phases.rappel.state === 'landed') {
      if (this.loungeHostiles() === 0) {
        if (this.clearT < 0) this.clearT = G.time;
        if (G.time - this.clearT >= SECURE_DELAY) G.phases.beginExec();
      } else this.clearT = -1;
    }
  }
  /** Hostiles still standing on floors 60 and 61. */
  loungeHostiles() {
    let n = 0;
    for (const h of G.hijackers) {
      if (!h.hostile || !h.alive) continue;
      const y = h.floorY ?? h.pos.y;
      if (y >= LOUNGE_Y[0] && y <= LOUNGE_Y[1]) n++;
    }
    return n;
  }
  isHeld(id) { for (const q of G.players.values()) if (q.holdFor === id) return true; return false; }
}
