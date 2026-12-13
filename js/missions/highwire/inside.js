// Mission 2's first-person state inside Halcyon Tower (Mission flow: interiors use first person, as in Mission 1):
//  hwInside — Mission 1's interior walking on the tower walker (physics/walker.js) at Mission 1's own speeds (walk
//             1.4, run 3.5, crouch-walk 0.9 m/s), with its crouch toggle, Q / E lean (never into a wall), head bob
//             and footsteps; the walker is p.cc, so Mission 1's fight (combat.js: weapons, ADS, takedowns, zip-ties,
//             flashbangs, the med-kit, going down and bleeding out) runs unchanged, its rounds through the tower's
//             glass and its HUD drawn by the shared HUD. Floors and the stairs and nav links between them come from
//             the walker; walking on to a new floor shows its name. F (held) works the floors' interactions: the plant
//             room's breaker, Rook's card, the lift doors, clipping on to the beam (Mission 1's interaction framework).
//             A flight that is chained or rigged says so when you walk up to it. Up the stair bulkhead on to the roof,
//             the walker carries on in third person (hwRoof), and the roof's stairs bring you back down here. In the
//             finale (FINALE, CRASH) the squad stays in first person out on the roof and the helipad, with the roof's
//             hazards: the rotor wash's push, the wind at the parapet, the BMU gap and the pad's rim into its net.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG } from '../../config.js';
import { registerStates, STATES } from '../../entities/player.js';
import { damp, lerp, DEG } from '../../utils.js';
import { HW } from './config.js';
import { TowerWalker } from './physics/walker.js';
import { tower } from './states.js';
import { body } from './outside.js';
import { pickInteraction, releaseHold, stepInteraction } from '../../entities/interior.js';

const PL = CONFIG.player;
/** Mission 1's interior speeds for the walker. */
const INDOORS = { WALK: PL.WALK, RUN: PL.RUN, CROUCH: PL.CROUCH_WALK, ACCEL: PL.ACCEL };
/** Boots on each floor: the plant room's steel grating and the vault floor's raised steel tiles, the Sky Lounge's marble, the executive floor's carpet. */
const FOOT = { f63: 'footMetal', f61: 'footMarble', f60: 'footMarble', f59: 'footMetal' };
const ZERO = { x: 0, y: 0 };
const _right = new THREE.Vector3();
/** What a shut flight tells you (the link's blocked reason). */
const BLOCKED = { chained: 'CHAINED AND PADLOCKED — NO WAY THROUGH HERE', rigged: 'Rigged with explosives. Find another way.' };
const BLOCKED_R = 1.6;
const _wp = new THREE.Vector3(), _mv = new THREE.Vector3();
const _wash = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() };
/** Out in the open air: on the roof (outside the penthouse) or on the helipad. */
function openAir(w) {
  const L = w.link ? null : w.level;
  if (w.link) return w.link.kind === 'padStairs';
  if (!L || (L.id !== 'roof' && L.id !== 'pad')) return false;
  const P = HW.tower.PENTHOUSE;
  return L.id === 'pad' || !(Math.abs(w.pos.x) < P.x[1] && Math.abs(w.pos.z) < P.z[1]);
}

/** The floor's name for the HUD (the level's own name, or its id). */
function levelName(L) { return L ? (HW.levels[L.id] && HW.levels[L.id].name) || L.name || L.id.toUpperCase() : ''; }

registerStates({
  hwInside: {
    enter(p, data = {}) {
      const sp = tower().space;
      if (!p.hwWalk || p.hwWalk.space !== sp) p.hwWalk = new TowerWalker(sp);
      const w = p.hwWalk;
      w.speeds = INDOORS;
      w.speedMult = 1; w.ext.set(0, 0, 0); w.drift.set(0, 0, 0);
      w.onStep = (run, crouched) => {
        const L = w.level, s = (L && FOOT[L.id]) || 'footCarpet';
        G.audio.sfx(s, { gain: crouched ? 0.35 : run ? 1.0 : 0.6, rate: 0.9 + Math.random() * 0.2 });
        if (run && Math.random() < 0.4) G.audio.sfx('gear', { gain: 0.3 });
      };
      const cp = HW.checkpoints.balcony;
      const yaw = data.yaw ?? (data.keepWalker ? G.rig.yaw : cp.yaw);
      // straight on from the roof's stairs (the walker carries on where it is), or stood at a spot
      if (!data.keepWalker) {
        w.place(data.pos || new THREE.Vector3(...cp.pos), yaw);
        w.crouch = false; w.crouchK = 0; w.runBlock = 0;
        p.hwCrouch = false;
      }
      w.lean = 0;
      p.hwCrouch = !!p.hwCrouch && w.crouch;
      // Mission 1's fight runs on the walker, as in the cabin
      p.cc = w;
      p.deck = 'main';
      p.setSpace(G.world.scene);
      p.c.root.visible = false;                 // first person: the view model draws the arms
      p.c.root.position.copy(w.pos);
      p.a.stopAll(0.1); p.a.setBase(null); p.a.setLocomotion(0, false); p.a.setAim(0, 0); p.a.setLowReady(false);
      p.holdFor = null; p.holdK = 0;
      const r = G.rig;
      r.lookEnabled = true;
      if (!data.keepCamera) r.setMode('first', { space: null, yaw, pitch: data.pitch ?? 0, fov: G.settings.fov || CONFIG.camera.FP_FOV, blend: data.blend || 0 });
      r.bob.set(0, 0, 0); r.offsetLocal.set(0, 0, 0); r.rollTarget = 0;
      r.target.set(w.pos.x, w.pos.y + w.eye(), w.pos.z);
      G.touch.setLayout('foot');
      G.audio.setSpace('bay');
      tower().fleet.setRiding(null);
      p.hwLevel = w.level;
      p.hwOpen = false;
      p.bobAmp = 0;
      p.locked = false;
      // inside the tower: no longer a target for anyone outside (the roof's sentries)
      const b = body(p);
      b.exposed = false; b.onRope = false; b.alive = true;
      if (G.combat) G.combat.setEnabled(true);
    },
    step(p, dt) {
      const w = p.hwWalk, inp = G.input, r = G.rig, cb = G.combat;
      const downed = !!(cb && cb.downed), stunned = p.stun > 0, still = !!p.locked;
      p.ui.info.hold = null;
      if (!downed && !still && inp.pressed('crouch')) p.hwCrouch = !p.hwCrouch;
      const mv = still ? ZERO : inp.axis('move');
      w.speedMult = downed ? 0.28 : stunned ? 0.4 : 1;
      // the finale in the open: the Corsair's rotor wash pushes you outwards and slows you walking into it; the
      // storm's wind pushes at the parapet (crouch to brace)
      const F = G.phases.finale, open = !!(F && F.firstPerson) && openAir(w);
      let edgeK = null;
      if (open) {
        const fleet = tower().fleet;
        fleet.wash.at(_wp.copy(w.pos).setY(w.pos.y + 1), _wash);
        if (_wash.k > 0) w.ext.addScaledVector(_wash.force, 1 / HW.fastrope.MASS);
        _mv.set(w.vel.x, 0, w.vel.z);
        if (_mv.lengthSq() > 0.01) w.speedMult *= fleet.wash.walkMult(w.pos, _mv.normalize());
        if (!p.hwAim) p.hwAim = { cur: null, act: null, last: -99, shots: 0, drift: new THREE.Vector3() };
        edgeK = STATES.hwRoof.wind(p, w, dt);
      } else w.drift.set(0, 0, 0);
      if (open !== !!p.hwOpen) {
        p.hwOpen = open;
        G.audio.setSpace(open ? 'outside' : 'bay');
        body(p).exposed = open;
        if (!open) G.audio.loop('hwEdgeWind', { gain: 0 });
      }
      w.runBlock = Math.max(0, (w.runBlock || 0) - dt);
      w.step({ move: stunned ? { x: mv.x * 0.3, y: mv.y * 0.3 } : mv, run: !downed && inp.held('run') && mv.y > 0.3 && w.runBlock <= 0,
        crouch: p.hwCrouch || downed, strafe: true }, r.yaw, dt);
      // lean: the eye sideways (never into a wall or a pane) and the view rolled
      const leanT = downed ? 0 : (inp.held('leanL') ? 1 : 0) - (inp.held('leanR') ? 1 : 0);
      w.lean = damp(w.lean, leanT, 10, dt);
      _right.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw));
      let lean = w.lean;
      const g = w.grid;
      if (g && Math.abs(lean) > 0.01) {
        for (let k = 0; k < 4; k++) {
          const ex = w.pos.x - _right.x * lean * PL.LEAN_OFFSET * 1.35, ez = w.pos.z - _right.z * lean * PL.LEAN_OFFSET * 1.35;
          const c = g.col(ex), rr = g.row(ez);
          if (g.walkable(c, rr) || g.low(c, rr)) break;
          lean *= 0.6;
        }
      }
      r.offsetLocal.set(-_right.x * lean * PL.LEAN_OFFSET, -Math.abs(lean) * 0.04, -_right.z * lean * PL.LEAN_OFFSET);
      r.rollTarget = lean * PL.LEAN_DEG * DEG;
      // head bob from the step phase
      const amp = w.speed < 0.2 ? 0 : w.running ? 0.035 : w.crouchK > 0.5 ? 0.012 : 0.022;
      p.bobAmp = lerp(p.bobAmp || 0, amp, 1 - Math.exp(-8 * dt));
      const ph = w.stepPhase * Math.PI;
      r.bob.set(Math.cos(ph) * p.bobAmp * 0.5, -Math.abs(Math.sin(ph)) * p.bobAmp, 0);
      r.target.set(w.pos.x, w.pos.y + (downed ? 0.38 : w.eye()), w.pos.z);
      // over an open edge in the finale: the BMU gap is a fatal fall, the helipad's rim drops you into its net
      let gust = null;
      if (open) {
        const edge = STATES.hwRoof.overEdge(w);
        if (edge) {
          if (edge.kind === 'gap') p.setState('hwFall', { pos: w.pos.clone(), vel: _wp.set(w.vel.x + w.push.x + w.drift.x, 0, w.vel.z + w.push.z + w.drift.z).addScaledVector(edge.out, HW.falls.OUT_V).clone(), yaw: r.yaw });
          else p.setState('hwNet', { pos: w.pos.clone(), out: edge.out.clone(), yaw: r.yaw });
          return;
        }
        const storm = tower().storm;
        G.audio.loop('hwEdgeWind', { gain: edgeK.sound * (1 - storm.indoor), gust: storm.gust.k });
        if (edgeK.push > 0.05 && !p.hwCrouch && (storm.gust.phase === 'warn' || storm.gust.phase === 'peak')) gust = 'GUST AT THE PARAPET — CROUCH (C) TO BRACE';
      }
      // up the bulkhead's stairs and out on to the roof: third person again (and back to ROOF from the plant room);
      // in the finale the squad stays in first person out there
      const L = w.link ? null : w.level;
      if (L && L.id === 'roof' && !(F && F.firstPerson)) {
        p.setState('hwRoof', { keepWalker: true, keepCamera: true });
        G.phases.leavePlant(p);
        return;
      }
      // a new floor: its name
      if (L && L !== p.hwLevel) {
        const first = !!p.hwLevel;
        p.hwLevel = L;
        G.mission.zone = L.id;
        G.bus.emit('zone:enter', { id: L.id, player: p.id });
        if (first && G.hud) G.hud.toast(levelName(L), '#56D8FF', 1.6);
      }
      p.ui.info.zone = levelName(p.hwLevel);
      const b = body(p);
      b.chest.copy(w.pos).y += w.crouchK > 0.5 ? 0.9 : 1.3;
      b.still = w.speed < 0.2; b.running = !!w.running; b.crouch = w.crouchK > 0.5; b.yaw = r.yaw;
      // the fight: weapons, takedowns and zip-ties take the context key first
      if (cb && cb.step(p, dt)) { releaseHold(p, null, G.phases.interactions); return; }
      // then the floors' interactions on F
      const list = G.phases.interactions;
      const pick = downed || still ? null : pickInteraction(p, list);
      releaseHold(p, pick, list);
      if (pick && stepInteraction(p, pick, dt)) return;
      if (!pick) p.ui.info.hint = gust || G.phases.route.hint(p) || this.blockedHint(w);
    },
    /** Walking up to a flight that is shut: why. */
    blockedHint(w) {
      if (w.link || !w.level) return null;
      for (const l of w.level.links) {
        if (!l.blocked) continue;
        const end = l.from === w.level.id ? l.pts[0] : l.pts[l.pts.length - 1];
        if (Math.hypot(w.pos.x - end.x, w.pos.z - end.z) < BLOCKED_R) return BLOCKED[l.blocked] || null;
      }
      return null;
    },
    frame(p) {
      const w = p.hwWalk;
      if (!w) return;
      p.c.root.position.copy(w.pos);
      p.c.root.rotation.set(0, G.rig.yaw, 0);
    },
    onDamage(p, amount, info) { if (G.combat) G.combat.damagePlayer(p, amount, info); },
    exit(p, next) {
      const r = G.rig;
      r.offsetLocal.set(0, 0, 0); r.bob.set(0, 0, 0); r.rollTarget = 0;
      p.locked = false;
      if (p.hwOpen) { p.hwOpen = false; G.audio.loop('hwEdgeWind', { gain: 0 }); }
      if (p.hwWalk) p.hwWalk.drift.set(0, 0, 0);
      if (G.combat && next !== 'hwInside' && next !== 'kia') G.combat.setEnabled(false);
    }
  }
});
