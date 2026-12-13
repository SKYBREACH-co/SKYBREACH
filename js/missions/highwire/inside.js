// Mission 2's first-person state inside Halcyon Tower (Mission flow: interiors use first person, as in Mission 1):
//  hwInside — Mission 1's interior walking on the tower walker (physics/walker.js) at Mission 1's own speeds (walk
//             1.4, run 3.5, crouch-walk 0.9 m/s), with its crouch toggle, Q / E lean (never into a wall), head bob
//             and footsteps; the walker is p.cc, so Mission 1's fight (combat.js: weapons, ADS, takedowns, zip-ties,
//             flashbangs, the med-kit, going down and bleeding out) runs unchanged, its rounds through the tower's
//             glass and its HUD drawn by the shared HUD. Floors and the stairs and nav links between them come from
//             the walker; walking on to a new floor shows its name.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG } from '../../config.js';
import { registerStates } from '../../entities/player.js';
import { damp, lerp, DEG } from '../../utils.js';
import { HW } from './config.js';
import { TowerWalker } from './physics/walker.js';
import { tower } from './states.js';
import { body } from './outside.js';

const PL = CONFIG.player;
/** Mission 1's interior speeds for the walker. */
const INDOORS = { WALK: PL.WALK, RUN: PL.RUN, CROUCH: PL.CROUCH_WALK, ACCEL: PL.ACCEL };
/** Boots on each floor: the plant room's steel grating, the Sky Lounge's marble, carpet elsewhere. */
const FOOT = { f63: 'footMetal', f61: 'footMarble', f60: 'footMarble' };
const ZERO = { x: 0, y: 0 };
const _right = new THREE.Vector3();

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
      const yaw = data.yaw ?? cp.yaw;
      w.place(data.pos || new THREE.Vector3(...cp.pos), yaw);
      w.crouch = false; w.crouchK = 0; w.lean = 0; w.runBlock = 0;
      p.hwCrouch = false;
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
      if (!downed && !still && inp.pressed('crouch')) p.hwCrouch = !p.hwCrouch;
      const mv = still ? ZERO : inp.axis('move');
      w.speedMult = downed ? 0.28 : stunned ? 0.4 : 1;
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
      // a new floor: its name
      const L = w.link ? null : w.level;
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
      if (cb && cb.step(p, dt)) return;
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
      if (G.combat && next !== 'hwInside' && next !== 'kia') G.combat.setEnabled(false);
    }
  }
});
