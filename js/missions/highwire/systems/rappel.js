// RAPPEL (Mission flow 8) and the window Sync Breach: the four anchors on the south parapet, the ropes drawn from them,
// the frame charges and the breach itself. The players' own movement on the rope is in facade.js (hwRappel, hwBreach);
// this system keeps what they share:
//  - who is clipped at which anchor (x = -4.5, -1.5, +1.5, +4.5 at y +1.0, z +20.7), the rope over the parapet's bend
//    (x, +1.1, +21.0) down to each harness, and a released rope swinging back under its bend;
//  - ROOF -> RAPPEL once everyone in the squad is clipped on;
//  - the charges (G.mission.highwire.charges: pane id -> { by, armed }): a 1.0 x 1.0 m frame stuck to the pane's
//    centre (y -10.7) with its LED blinking, then solid when armed (charge:armed); when every rappelling player's
//    charge is armed Mercer says so and F becomes BREACH for anyone;
//  - BREACH: the phase goes to SKYLOUNGE and everyone pushes off together (breach:window); at 0.5 s the charges fire,
//    a sharp crack brighter than a flashbang, each pane blown into the room, time at 0.3x; every Sky Lounge hostile
//    goes to ALERT 0.8 s late and those within 6 m of a blown pane are flashed for 1.5 s; +500 for the breach;
//  - the first landing roll eases time back to 1.0 over 0.3 s; once everyone is up, the mezzanine checkpoint and
//    Rook on the building's PA.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';
import { buildFrameCharge } from '../models/gear.js';
import { RopeMesh } from '../physics/fastrope.js';
import { clamp } from '../../../utils.js';

const T = HW.tower, RP = HW.rappel, LV = HW.lounge;
const N_ROPE = 9;            // anchor, bend, harness, then the tail (or the released rope)
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const LOUNGE_Y = [HW.levels.f60.floor - 0.5, HW.levels.f61.floor + 3];   // a hostile standing in the Sky Lounge
const SLOT_ANCHOR = [1, 2, 0, 3];        // slots 0-3 to the anchors west to east (solo: x -1.5)

export class RappelSystem {
  constructor(mission) {
    this.mission = mission;
    this.n = new THREE.Vector3(0, 0, 1);                 // the south face's outward normal
    this.anchors = T.ANCHORS_X.map((x, i) => ({
      i, x, by: null, mode: 'idle',                      // idle | clipped | released
      eye: new THREE.Vector3(x, T.ANCHOR_Y, T.ANCHOR_Z), bend: new THREE.Vector3(x, T.BEND_Y, T.BEND_Z),
      harness: new THREE.Vector3(), L: 0,
      tail: Array.from({ length: N_ROPE - 3 }, () => new THREE.Vector3()), tailPrev: Array.from({ length: N_ROPE - 3 }, () => new THREE.Vector3()),
      end: new THREE.Vector3(), endV: new THREE.Vector3(), mesh: null
    }));
    this.models = {};                                     // pane id -> the charge's model
    this.reset();
  }
  /** The meshes, built once the tower exists (index.js world). */
  get w() { return this.mission.w; }
  build() {
    if (this.built || !this.w) return;
    this.built = true;
    const m = BAG.add(new THREE.MeshStandardMaterial({ color: '#3a3628', roughness: 0.6, metalness: 0.05 }));
    for (const a of this.anchors) {
      a.mesh = new RopeMesh(N_ROPE, 0.0075, m);
      a.mesh.mesh.name = 'rappelRope' + a.i;
      this.w.root.add(a.mesh.mesh);
    }
  }
  reset() {
    for (const a of this.anchors) { a.by = null; a.mode = 'idle'; if (a.mesh) a.mesh.hide(); }
    for (const k of Object.keys(this.models)) this.dropModel(k);
    this.state = 'idle';             // idle | ready (all armed) | breach | landed
    this.t0 = 0; this.fired = false; this.eased = false; this.landed = new Set();
    this.saidCharges = false;
  }

  // ---------------------------------------------------------------- anchors and who is on them
  /** Everyone expected on the ropes: the squad, not the Overwatch role (Wraith 2) and not anyone out of the fight. */
  squad() {
    const out = [];
    for (const q of G.players.values()) if (q.role !== 'overwatch' && !G.mission.outPlayers.has(q.id)) out.push(q);
    return out;
  }
  anchorOf(id) { return this.anchors.find((a) => a.by === id) || null; }
  /** The free anchor within reach of a roof position (and in front of you at the parapet), or null. */
  anchorNear(pos, id) {
    let best = null, bd = RP.CLIP_R;
    for (const a of this.anchors) {
      if (a.by && a.by !== id) continue;
      const d = Math.hypot(pos.x - a.x, pos.z - (a.eye.z - RP.ROOF_GAP));
      if (d < bd && Math.abs(pos.y - 0) < 0.5) { bd = d; best = a; }
    }
    return best;
  }
  clip(a, id) { a.by = id; a.mode = 'clipped'; this.layTail(a); }
  /** The anchor a player rappels from (or would): their own, else by slot (solo: the second from the west). */
  landingIndex(p) {
    const a = this.anchorOf(p.id);
    return a ? a.i : SLOT_ANCHOR[(p.slot || 0) % SLOT_ANCHOR.length];
  }
  /** The ropes left hanging after the breach (a checkpoint keeps them), and putting them back. */
  releasedRopes() { return this.anchors.filter((a) => a.mode === 'released').map((a) => ({ i: a.i, L: a.L })); }
  restoreReleased(list) {
    for (const r of list) {
      const a = this.anchors[r.i];
      if (!a) continue;
      a.by = null; a.mode = 'released'; a.L = r.L;
      a.end.copy(a.bend).addScaledVector(this.n, 0.05); a.end.y -= r.L + RP.TAIL; a.endV.set(0, 0, 0);
    }
  }
  /** The rope let go at the glass line (or the player off it): it swings back to hang under its bend. */
  release(a) {
    if (a.mode !== 'clipped') return;
    a.mode = 'released';
    a.end.copy(a.harness); a.endV.set(0, 0, 0);
    G.audio.sfx('hwCarabiner', { pos: a.harness.clone(), gain: 0.5 });
  }
  /** Off the rope: a clipped rope goes with you; a released one stays hanging from its anchor. */
  unclip(id) {
    const a = this.anchorOf(id);
    if (!a) return;
    a.by = null;
    if (a.mode === 'released') return;
    a.mode = 'idle';
    if (a.mesh) a.mesh.hide();
  }
  /** The state reports its harness and rope length each step. */
  ropeAt(a, harness, L) { a.harness.copy(harness); a.L = L; }
  /** The pane each anchor's line runs down to, on floor 61's south face. */
  paneFor(a) { const g = G.phases.glass; return g ? g.paneAt(a.x, LV.BREACH_Y, T.HALF) : null; }
  /** The breach pane within reach of a harness (chest a little below it), or null. */
  paneInReach(harness) {
    const g = G.phases.glass;
    if (!g) return null;
    const chestY = harness.y - RP.CHEST;
    if (Math.abs(chestY - LV.BREACH_Y) > RP.REACH_Y) return null;
    let best = null, bd = RP.REACH_X;
    for (const x of LV.BREACH_X) {
      const d = Math.abs(harness.x - x);
      if (d < bd) { bd = d; best = x; }
    }
    if (best === null) return null;
    const pane = g.paneAt(best, LV.BREACH_Y, T.HALF);
    return pane && pane.kind === 'lam' && pane.state !== 'open' ? pane : null;
  }

  // ---------------------------------------------------------------- charges
  chargeOf(id) { const C = G.mission.highwire.charges; for (const k in C) if (C[k].by === id && !C[k].door) return { pane: k, c: C[k] }; return null; }
  /** At 0.8 s of the placeCharge hold: the frame pressed on to the glass, its LED blinking. */
  stick(pane, by) {
    const C = G.mission.highwire.charges;
    if (C[pane.id]) return false;
    C[pane.id] = { by, armed: false };
    const g = this.model(pane);
    g.userData.setLED('blink');
    G.audio.sfx('hwChargeStick', { pos: g.position.clone(), gain: 0.7 });
    G.bus.emit('charge', { target: pane.id, by, armed: false });
    return true;
  }
  /** At 1.6 s: the detonator armed, the LED solid (charge:armed). */
  arm(pane, by) {
    const c = G.mission.highwire.charges[pane.id];
    if (!c || c.armed) return;
    c.armed = true;
    const g = this.models[pane.id];
    if (g) g.userData.setLED('armed');
    G.audio.sfx('hwChargeArm', { pos: pane.centre.clone(), gain: 0.6 });
    G.bus.emit('charge:armed', { target: pane.id, by });
    G.bus.emit('charge', { target: pane.id, by, armed: true });
    if (this.allArmed() && !this.saidCharges) {
      this.saidCharges = true;
      this.state = 'ready';
      G.audio.say('hw_mercer_charges');
      if (G.hud) G.hud.toast('CHARGES SET — F TO BREACH', '#56D8FF', 2.5);
    }
  }
  /** Every rappelling player's charge is on and armed. */
  allArmed() {
    const sq = this.squad();
    if (!sq.length) return false;
    for (const q of sq) { const c = this.chargeOf(q.id); if (!c || !c.c.armed) return false; }
    return true;
  }
  /** The charge icons for the HUD: one per rappelling player in slot order, 'empty' | 'placed' | 'armed'. */
  icons() {
    return this.squad().sort((a, b) => (a.slot || 0) - (b.slot || 0)).map((q) => {
      const c = this.chargeOf(q.id);
      return { id: q.id, stripe: q.stripe, state: !c ? 'empty' : c.c.armed ? 'armed' : 'placed' };
    });
  }
  model(pane) {
    let g = this.models[pane.id];
    if (g) return g;
    g = this.models[pane.id] = buildFrameCharge();
    g.position.set(pane.centre.x, LV.BREACH_Y, pane.centre.z).addScaledVector(pane.normal, 0.012);
    g.quaternion.setFromUnitVectors(_v.set(0, 0, 1), pane.normal);
    this.w.root.add(g);
    return g;
  }
  dropModel(id) {
    const g = this.models[id];
    if (!g) return;
    g.removeFromParent();
    g.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    delete this.models[id];
  }

  // ---------------------------------------------------------------- the breach
  /** F with every charge armed: everyone pushes off together; the phase goes to SKYLOUNGE. */
  breach(by) {
    if (this.state !== 'ready' || G.phase !== 'RAPPEL') return false;
    this.state = 'breach';
    this.t0 = G.time; this.fired = false; this.eased = false; this.landed.clear();
    G.bus.emit('breach:window', { by, t0: this.t0 });
    G.phases.beginSkylounge(by);
    for (const q of G.players.values()) if (q.local && q.state === 'hwRappel') q.setState('hwBreach', { t0: this.t0 });
    return true;
  }
  /** 0.5 s into the swing: every charge fires, the panes blow in, time slows to 0.3x. */
  detonate() {
    if (this.fired) return;
    this.fired = true;
    const g = G.phases.glass, C = G.mission.highwire.charges, blown = [];
    for (const id of Object.keys(C)) {
      const pane = g && g.byId.get(id);
      this.dropModel(id);
      if (!pane) continue;
      C[id].fired = true;
      g.blow(pane, { push: _v.copy(pane.normal).negate(), by: C[id].by });
      this.blast(pane);
      blown.push(pane);
    }
    G.phases.slowMo(RP.SLOWMO, 1e6);
    this.alertLounge(blown);
    G.phases.addScore(HW.scoring.windowBreach, 'WINDOW BREACH');
    G.phases.objectiveDone('rappel');
    G.bus.emit('breach:blow', { panes: blown.map((p) => p.id) });
  }
  /** The charge going off: a white flash brighter than a flashbang, glass dust and smoke both sides of the frame. */
  blast(pane) {
    const c = _w.set(pane.centre.x, LV.BREACH_Y, pane.centre.z);
    if (G.fx) {
      G.fx.flashbang(c.clone().addScaledVector(pane.normal, -0.4));
      G.fx.flashAt(c, 3);
      G.fx.dust(c.clone(), pane.normal.clone().negate(), '#d8d8d0', 14);
      G.fx.dust(c.clone(), pane.normal.clone(), '#b8b8b0', 8);
    }
    G.audio.sfx('hwChargeCrack', { pos: c.clone(), gain: 1.3, ref: 12 });
    if (G.rig) G.rig.addTrauma(0.55);
  }
  /**
   * The Sky Lounge hears the windows go: every hostile there to ALERT, reacting 0.8 s later than they otherwise would;
   * any within 6 m of a blown pane flashed for 1.5 s.
   */
  alertLounge(panes) {
    for (const h of G.hijackers) {
      if (!h.hostile || !h.alive) continue;
      const y = h.floorY ?? h.pos.y;
      if (y < LOUNGE_Y[0] || y > LOUNGE_Y[1]) continue;
      const b = h.brain;
      if (b) {
        if (b.onBreach) b.onBreach(panes);
        else if (b.onAlarm) b.onAlarm();
        const react = (b.diff && b.diff.reaction) || 0;
        b.reactAt = Math.max(b.reactAt || 0, G.time + react + RP.ALERT_DELAY);
      }
      h.aware = true;
      for (const p of panes) {
        if (_v.set(p.centre.x, LV.BREACH_Y, p.centre.z).distanceTo(h.pos) > RP.FLASH_RADIUS) continue;
        h.flashed = Math.max(h.flashed || 0, RP.FLASH_TIME);
        if (h.a && h.state === 'active') h.a.play('flashedStagger', { fade: 0.08 });
        break;
      }
    }
  }
  /** A player's boots on the balcony: the first eases time back to full speed. */
  onRollStart() {
    if (this.eased) return;
    this.eased = true;
    G.phases.slowMoEase(RP.SLOWMO_EASE);
  }
  /** A player up in first person on the mezzanine; once all are, the checkpoint and Rook on the PA. */
  onLanded(p) {
    this.landed.add(p.id);
    if (this.state !== 'breach') return;
    const sq = this.squad();
    if (sq.some((q) => !this.landed.has(q.id) && q.local)) return;
    this.state = 'landed';
    G.phases.checkpoint('balcony');
    G.phases.after(0.6, () => { if (G.phase === 'SKYLOUNGE') G.audio.say('hw_rook_pa_01'); });
  }

  // ---------------------------------------------------------------- per step and frame
  step(dt) {
    if (!this.built) this.build();
    // ROOF -> RAPPEL once the whole squad is clipped on
    if (G.phase === 'ROOF') {
      const sq = this.squad();
      if (sq.length && sq.every((q) => { const a = this.anchorOf(q.id); return a && a.mode === 'clipped' && (!q.local || (q.hwRap && q.hwRap.stage === 'hang')); })) G.phases.beginRappel();
    }
    if (this.state === 'breach' && !this.fired && G.time - this.t0 >= RP.BREACH_FIRE_T) this.detonate();
    for (const a of this.anchors) {
      if (a.mode === 'clipped') this.stepTail(a, dt);
      else if (a.mode === 'released') this.stepReleased(a, dt);
    }
    for (const g of Object.values(this.models)) g.userData.update(dt);
  }
  /** The spare rope below the descender: a short Verlet tail hanging from the harness, kept off the glass. */
  layTail(a) {
    const seg = RP.TAIL / a.tail.length;
    for (let i = 0; i < a.tail.length; i++) { a.tail[i].copy(a.harness).y -= seg * (i + 1); a.tailPrev[i].copy(a.tail[i]); }
  }
  stepTail(a, dt) {
    const seg = RP.TAIL / a.tail.length, n = this.n, wallD = T.HALF + 0.02;
    for (let i = 0; i < a.tail.length; i++) {
      const p = a.tail[i], q = a.tailPrev[i];
      _v.subVectors(p, q).multiplyScalar(0.96);
      q.copy(p);
      p.add(_v); p.y -= HW.frame.GRAVITY * dt * dt;
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < a.tail.length; i++) {
        const prev = i === 0 ? a.harness : a.tail[i - 1], p = a.tail[i];
        _v.subVectors(p, prev);
        const d = _v.length() || 1e-4;
        if (i === 0) p.copy(prev).addScaledVector(_v, seg / d);
        else { const k = (d - seg) / d * 0.5; prev.addScaledVector(_v, k); p.addScaledVector(_v, -k); }
        const s = p.dot(n) - wallD;
        if (s < 0) p.addScaledVector(n, -s);
      }
    }
  }
  /** A released rope: its free end swings back to hang under the bend, damped. */
  stepReleased(a, dt) {
    const len = a.L + RP.TAIL;
    _v.copy(a.bend).addScaledVector(this.n, 0.05); _v.y -= len;
    const k = RP.ROPE_SWING;
    _w.subVectors(_v, a.end).multiplyScalar(k * k);
    a.endV.addScaledVector(_w, dt).multiplyScalar(Math.exp(-1.2 * dt));
    a.end.addScaledVector(a.endV, dt);
    const s = a.end.dot(this.n) - (T.HALF + 0.03);
    if (s < 0) { a.end.addScaledVector(this.n, -s); const vn = a.endV.dot(this.n); if (vn < 0) a.endV.addScaledVector(this.n, -vn); }
  }
  frame() {
    for (const a of this.anchors) {
      if (!a.mesh) continue;
      if (a.mode === 'idle') { a.mesh.hide(); continue; }
      const P = a.mesh.points;
      P[0].copy(a.eye); P[1].copy(a.bend);
      if (a.mode === 'clipped') {
        P[2].copy(a.harness);
        for (let i = 0; i < a.tail.length; i++) P[3 + i].copy(a.tail[i]);
      } else {
        // over the bend and down to the free end, hanging in a gentle curve
        const n = N_ROPE - 2;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          P[1 + i].lerpVectors(a.bend, a.end, t);
          const sag = Math.sin(t * Math.PI) * clamp(a.bend.distanceTo(a.end) * 0.03, 0, 0.3);
          P[1 + i].addScaledVector(this.n, -sag * 0.3);
          const s = P[1 + i].dot(this.n) - (T.HALF + 0.02);
          if (s < 0) P[1 + i].addScaledVector(this.n, -s);
        }
      }
      a.mesh.write();
      a.mesh.mesh.visible = true;
    }
  }
  dispose() {
    this.reset();
    for (const a of this.anchors) if (a.mesh) { a.mesh.mesh.removeFromParent(); a.mesh.mesh.geometry.dispose(); a.mesh = null; }
    this.built = false;
  }
}
