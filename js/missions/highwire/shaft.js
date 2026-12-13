// Mission 2's shaft state (Mission flow 11; New physics: Shaft rappel), first person, looking down the shaft:
//  hwShaft — clipped to the beam over the floor 62 doors: the carabiner on (ropeClip, 0.8 s), the swing in under the
//            beam, then hanging free in the express shaft on the same rope model as the facade, with no wall: the
//            harness a point mass on a rope from its eye on the beam, W lowering at 2 m/s, Left Shift braking it to a
//            stop, the descender easing to a stop with nothing held, no climbing. The body turns slowly round the
//            rope (a turn from the swing in, damped at 2 rad/s^2) and the view turns with it; the shaft's draught
//            sways it. The hoist cables (vertical capsules) and the counterweight are obstacles, as are the shaft's
//            walls: a knock on a cable or the counterweight turns you. At the rope's stop the boots go on to the
//            floor 59 sill (0.15 m), facing the doors; F held places the door charge (2.0 s, the Breacher 1.2 s:
//            stuck at 40%, armed at 80%), and with every charge armed and the squad on the sill F is BREACH for
//            anyone. On BREACH you turn your face from the doors; at 0.5 s they blow (a Sync Breach with the squad
//            stacked) and you step through into the lift lobby, up in first person on floor 59 (inside.js).
//            Shot to nothing on the rope, you hang limp and bleed out.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG } from '../../config.js';
import { registerStates } from '../../entities/player.js';
import { clamp, damp, dampAngle, smoothstep, wrapAngle, DEG } from '../../utils.js';
import { HW } from './config.js';
import { tower } from './states.js';
import { body, hide, hurtOutside } from './outside.js';

const SH = HW.shaft, RP = HW.rappel, LEV = HW.levels, PL = CONFIG.player, GRAV = HW.frame.GRAVITY;
const UP = new THREE.Vector3(0, 1, 0);
const HIPS = 0.95;                            // the rig's hips above its feet
const EYE = 0.72;                             // the eye above the harness, sitting in it
const LEAN = 0.28;                            // on the sill the hips sit back out over the shaft on the rope
const CX = (SH.x[0] + SH.x[1]) / 2;
const ZI = SH.z[1] - 0.12;                    // the landing wall's inner face
const BACK = SH.z[0] + 0.12;                  // the lining on the back wall
const DRAUGHT = 0.35;                         // the draught's sway (m/s^2)
const ACCEL = RP.ACCEL;                       // the descender picking up to 2 m/s
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const approach = (v, t, step) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));
const sys = () => G.phases.liftshaft;
/** Facing the doors from inside the shaft (south, +z). */
const DOORS_YAW = Math.PI;

registerStates({
  hwShaft: {
    enter(p, data = {}) {
      const S = sys(), r = S.ropeFor(p);
      if (!r) { p.setState('hwInside', { keepWalker: true, keepCamera: true }); return; }
      S.clip(r, p.id);
      const w = p.hwWalk;
      const D = p.hwShaft = {
        rope: r, stage: data.stage || 'clip', t: 0, L: SH.L_START, rate: 0, payout: 0,
        harness: new THREE.Vector3(), vel: new THREE.Vector3(), feet: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
        yaw0: G.rig.yaw, pitch0: G.rig.pitch, spinV: 0, charge: null, breachAt: -1, limp: null, clinkT: 0, knockT: 0, sway: Math.random() * 10, stopped: false
      };
      // where the boots are: on floor 62 at the doors (clipping on), or straight on to the rope for a restart or a test
      if (w) D.feet.copy(w.pos); else D.feet.set(r.x, LEV.f62.floor, SH.z[1] + 0.3);
      D.harness.copy(D.feet).y += HIPS;
      if (D.stage === 'hang') {
        D.L = data.L ?? SH.L_START;
        S.hangPoint(r, D.L, D.harness);
        D.feet.copy(D.harness).y -= HIPS;
      }
      S.ropeAt(r, D.harness, D.L);
      S.layTail(r);
      p.setSpace(G.world.scene);
      p.c.root.visible = false;                 // first person
      p.a.enabled = true; p.a.stopAll(0.1); p.a.setLocomotion(0, false); p.a.setAim(0, 0); p.a.setLowReady(false);
      p.a.setWeapon(null);
      if (D.stage === 'clip') p.a.play('ropeClip', { fade: 0.1 });
      else p.a.setBase('shaftDescend', { fade: 0.2 });
      p.holdFor = null; p.holdK = 0;
      const rg = G.rig, C = SH.CAM;
      rg.lookEnabled = true;
      rg.setMode('first', { space: null, yaw: D.stage === 'hang' ? DOORS_YAW : rg.yaw, pitch: D.stage === 'hang' ? C.pitch * DEG : rg.pitch, fov: C.fov, blend: data.blend ?? 0.25 });
      rg.bob.set(0, 0, 0); rg.offsetLocal.set(0, 0, 0); rg.rollTarget = 0;
      this.eye(p, rg.target);
      G.touch.setLayout('shaft');
      G.audio.setSpace('bay');
      if (G.combat) G.combat.setEnabled(false);
      const b = body(p);
      b.exposed = false; b.alive = true; b.onRope = true; b.still = false; b.running = false; b.crouch = false;
    },
    /** The eye: over the harness (sitting in it on the rope; on the sill, leant back on it with the boots at the doors). */
    eye(p, out) {
      return out.copy(p.hwShaft.harness).y += EYE;
    },
    step(p, dt) {
      const D = p.hwShaft;
      if (!D) return;
      D.t += dt;
      p.ui.info.hint = null;
      p.ui.info.hold = null;
      if (D.stage === 'clip') this.stepClip(p, dt);
      else if (D.stage === 'in') this.stepIn(p, dt);
      else if (D.stage === 'hang') this.stepHang(p, dt);
      else if (D.stage === 'step') this.stepOn(p, dt);
      else if (D.stage === 'sill') this.stepSill(p, dt);
      else if (D.stage === 'breach') this.stepBreach(p, dt);
      if (p.state !== 'hwShaft') return;
      const S = sys();
      if (D.stage !== 'breach' || D.t < SH.BLOW_T) S.ropeAt(D.rope, D.harness, D.L);
      this.eye(p, G.rig.target);
      const b = body(p);
      b.chest.copy(D.harness).y += 0.35;
      b.still = Math.abs(D.rate) < 0.1;
      // the HUD: how far the boots are above the floor 59 sill, the charges, the hold
      const height = D.feet.y - SH.SILL_Y;
      if (!D.limp) {
        p.ui.info.rappel = { label: 'SILL', height, atWindow: D.stage === 'sill' || D.stage === 'breach', where: D.stage === 'sill' || D.stage === 'breach' ? 'ON THE FLOOR 59 SILL' : 'ABOVE THE FLOOR 59 SILL',
          icons: S.icons(), hold: D.charge && D.charge.holding ? D.charge.k : null, holdLabel: D.charge && D.charge.k >= 0.4 ? 'ARMING' : 'PLACING CHARGE', ready: S.state === 'ready' };
      }
    },

    /** The carabiner on to the beam's eye (ropeClip, 0.8 s), stood at the open doors. */
    stepClip(p, dt) {
      const D = p.hwShaft;
      p.ui.info.hint = 'CLIPPING ON';
      G.rig.yaw = dampAngle(G.rig.yaw, 0, 4, dt);
      if (D.t >= RP.CLIP_T) {
        D.stage = 'in'; D.t = 0;
        D.from.copy(D.harness);
        sys().hangPoint(D.rope, SH.L_START, D.to);
        G.audio.sfx('gear', { gain: 0.7 }); G.audio.sfx('fabric', { gain: 0.6 });
        p.a.setBase('shaftDescend', { fade: 0.4 });
      }
    },
    /** Over the sill and out under the beam (1.2 s), the view tipping down the shaft and turning as you go. */
    stepIn(p, dt) {
      const D = p.hwShaft, k = clamp(D.t / SH.SWING_IN, 0, 1), u = smoothstep(0, 1, k);
      // a quadratic curve: up off the floor, out over the sill, down to the hang
      _v.set((D.from.x + D.to.x) / 2, Math.max(D.from.y, D.to.y) + 0.25, SH.z[1] - 0.25);
      const iu = 1 - u;
      D.harness.set(0, 0, 0).addScaledVector(D.from, iu * iu).addScaledVector(_v, 2 * iu * u).addScaledVector(D.to, u * u);
      D.feet.copy(D.harness).y -= HIPS;
      const r = G.rig;
      r.pitch = damp(r.pitch, SH.CAM.pitch * DEG, 3, dt);
      p.ui.info.hint = 'OUT OVER THE SHAFT';
      if (k >= 1) {
        D.stage = 'hang'; D.t = 0;
        D.L = SH.L_START; D.vel.set(0, 0, 0);
        // the swing in leaves you turning slowly on the rope
        D.spinV = SH.SPIN_START * (Math.random() < 0.5 ? -1 : 1);
        G.audio.sfx('hwCarabiner', { pos: D.harness.clone(), gain: 0.6, rate: 0.85 });
      }
    },
    /** Hanging free: the descender, the swing, the spin, the cables, the counterweight and the walls. */
    stepHang(p, dt) {
      const D = p.hwShaft, S = sys(), inp = G.input, r = D.rope;
      if (D.limp) { this.stepLimp(p, dt); this.physics(p, dt, false, true); return; }
      const mv = inp.axis('move');
      const lower = mv.y > 0.5, brake = inp.held('run');
      const want = brake ? 0 : lower ? SH.LOWER : 0;
      const acc = brake ? SH.BRAKE : want > 0 ? ACCEL : SH.COAST;
      D.rate = approach(D.rate, want, acc * dt);
      this.physics(p, dt, brake, false);
      // sounds: the rope through the descender, its creak, a clink of the kit
      G.audio.loop('hwRopeSlide', { gain: D.payout > 0.05 ? 0.5 : 0, speed: D.payout * 2.2, brake: brake ? 1 : 0.3 });
      G.audio.loop('hwRopeCreak', { gain: 0.6, load: clamp(0.3 + Math.abs(D.vel.y) * 0.3, 0, 1) });
      D.clinkT -= dt;
      if (D.clinkT <= 0 && (D.payout > 0.3 || Math.abs(D.spinV) > 0.3)) {
        D.clinkT = 0.7 + Math.random() * 1.3;
        G.audio.sfx('hwCarabiner', { pos: D.harness.clone(), gain: 0.25 + Math.random() * 0.15, rate: 0.9 + Math.random() * 0.3 });
      }
      p.a.setBase('shaftDescend', { fade: 0.25 });
      const cur = p.a.base.cur;
      if (cur && cur.clip && cur.clip.name === 'shaftDescend') cur.speed = clamp(D.payout / SH.LOWER, 0.05, 1.1) * 0.9;
      // at the rope's stop: boots on to the floor 59 sill
      if (D.L >= S.bottomL - 0.01 && D.payout < 0.05) {
        D.stage = 'step'; D.t = 0;
        D.from.copy(D.harness);
        D.yaw0 = G.rig.yaw; D.pitch0 = G.rig.pitch;
        const sx = clamp(r.x, CX - SH.DOOR_LEAF + 0.12, CX + SH.DOOR_LEAF - 0.12);
        D.to.set(sx, SH.SILL_Y + HIPS, SH.SILL_Z - LEAN);
        G.audio.loop('hwRopeSlide', { gain: 0 });
        return;
      }
      p.ui.info.hint = D.L < S.bottomL - 1.5 ? 'W LOWER · SHIFT BRAKE' : 'NEARLY AT THE FLOOR 59 DOORS';
    },
    /**
     * The rope model with no wall: the descender pays out at its rate up to the stop knot; gravity and the shaft's
     * draught on the harness; never further than the rope's length from its eye; the walls, the cables and the
     * counterweight pushing the body (BODY_R) out of them, a knock turning it; the spin damped at 2 rad/s^2, the view
     * turning with the body.
     */
    physics(p, dt, brake, limp) {
      const D = p.hwShaft, S = sys(), r = D.rope, sh = tower().shaft, H = D.harness, V = D.vel;
      const L0 = D.L;
      D.L = clamp(D.L + D.rate * dt, SH.L_START, S.bottomL);
      if (D.L >= S.bottomL && D.rate > 0) { D.rate = 0; if (!D.stopped) { D.stopped = true; G.audio.sfx('hwCarabiner', { pos: H.clone(), gain: 0.6, rate: 0.8 }); } }
      D.payout = (D.L - L0) / dt;
      // gravity and the draught (a slow wander, stronger lower down)
      D.sway += dt;
      V.y -= GRAV * dt;
      V.x += Math.sin(D.sway * 0.7) * DRAUGHT * 0.4 * dt;
      V.z += Math.sin(D.sway * 0.43 + 1.3) * DRAUGHT * dt;
      V.multiplyScalar(Math.exp(-0.25 * dt));
      H.addScaledVector(V, dt);
      // the rope: no further than L from the eye; taut, it lets the body down no faster than the descender pays out
      _d.subVectors(H, r.eye);
      const dist = _d.length();
      if (dist > D.L) {
        _d.multiplyScalar(1 / dist);
        H.copy(r.eye).addScaledVector(_d, D.L);
        const vr = V.dot(_d);
        if (vr > D.payout) V.addScaledVector(_d, D.payout - vr);
      }
      // the body against the shaft: walls, then the cables and the counterweight
      const R = SH.BODY_R;
      let knock = 0;
      const wall = (axis, v, sgn) => { const d = (H[axis] - v) * sgn; if (d < 0) { H[axis] -= d * sgn; const vn = V[axis] * sgn; if (vn < 0) { knock = Math.max(knock, -vn * 0.5); V[axis] -= vn * sgn * 1.4; } } };
      wall('x', SH.x[0] + R, 1); wall('x', SH.x[1] - R, -1); wall('z', BACK + R, 1); wall('z', ZI - R, -1);
      for (const c of sh.cables) {
        const dx = H.x - c.x, dz = H.z - c.z, d = Math.hypot(dx, dz), min = c.r + R;
        if (d < min && d > 1e-4) {
          const nx = dx / d, nz = dz / d;
          H.x += nx * (min - d); H.z += nz * (min - d);
          const vn = V.x * nx + V.z * nz;
          if (vn < 0) { V.x -= nx * vn * 1.4; V.z -= nz * vn * 1.4; knock = Math.max(knock, -vn); D.spinV += SH.SPIN_HIT * Math.sign(nx || 1) * Math.min(1, -vn * 2); }
        }
      }
      const cw = sh.counterweight, top = H.y + 0.8, bottom = H.y - HIPS;
      if (top > cw.min.y && bottom < cw.max.y) {
        const qx = clamp(H.x, cw.min.x, cw.max.x), qz = clamp(H.z, cw.min.z, cw.max.z);
        const dx = H.x - qx, dz = H.z - qz, d = Math.hypot(dx, dz);
        if (d < R) {
          const nx = d > 1e-4 ? dx / d : 0, nz = d > 1e-4 ? dz / d : 1;
          H.x += nx * (R - d); H.z += nz * (R - d);
          const vn = V.x * nx + V.z * nz;
          if (vn < 0) { V.x -= nx * vn * 1.4; V.z -= nz * vn * 1.4; knock = Math.max(knock, -vn); }
          D.spinV += SH.SPIN_HIT * (H.x > (cw.min.x + cw.max.x) / 2 ? 1 : -1) * Math.min(1, Math.max(0.3, -vn * 2)) * dt * 8;
        }
      }
      D.knockT -= dt;
      if (knock > 0.15 && D.knockT <= 0) {
        D.knockT = 0.35;
        G.audio.sfx('hwCarabiner', { pos: H.clone(), gain: clamp(0.3 + knock, 0.3, 1), rate: 0.55 });
        G.audio.sfx('gear', { gain: 0.5 });
      }
      // the turn round the rope, damped at 2 rad/s^2; the view turns with the body
      D.spinV = approach(D.spinV, 0, SH.SPIN_DAMP * dt);
      if (!limp) G.rig.yaw += D.spinV * dt;
      D.feet.copy(H).y -= HIPS;
    },
    /** Boots on to the floor 59 sill (0.9 s), turning to face the doors; the hips stay out over the shaft on the rope. */
    stepOn(p, dt) {
      const D = p.hwShaft, k = clamp(D.t / SH.STEP_ON, 0, 1), u = smoothstep(0, 1, k);
      D.harness.lerpVectors(D.from, D.to, u);
      D.harness.y += Math.sin(u * Math.PI) * 0.12;
      D.feet.copy(D.harness).y -= HIPS;
      D.feet.z = D.from.z + (SH.SILL_Z - D.from.z) * u;
      const r = G.rig;
      r.yaw = D.yaw0 + wrapAngle(DOORS_YAW - D.yaw0) * u;
      r.pitch = D.pitch0 + (-6 * DEG - D.pitch0) * u;
      if (k >= 1) {
        D.stage = 'sill'; D.t = 0;
        D.feet.y = SH.SILL_Y;
        G.audio.sfx('footMetal', { gain: 0.7 });
        p.a.setBase(null, { fade: 0.3 });
        const waiting = sys().squad().some((q) => q !== p && !sys().onSill(q));
        if (waiting && G.hud) G.hud.toast('ON THE SILL — WAITING FOR THE SQUAD', '#56D8FF', 2);
      }
    },
    /** On the sill: the door charge, then BREACH. */
    stepSill(p, dt) {
      const D = p.hwShaft, S = sys(), inp = G.input;
      // the look stays on the doors' side of the shaft (a slow turn back if it wanders behind you)
      const off = wrapAngle(G.rig.yaw - DOORS_YAW);
      if (Math.abs(off) > 100 * DEG) G.rig.yaw = DOORS_YAW + Math.sign(off) * 100 * DEG;
      if (D.breachAt >= 0) { this.breach(p, D.breachAt); return; }
      if (S.state === 'ready' && G.phase === 'SHAFT') {
        p.prompt('action', 'BREACH');
        p.ui.info.hint = 'EVERY DOOR CHARGE ARMED — F TO BREACH';
        if (inp.pressed('action')) S.breach(p.id);
        return;
      }
      const mine = S.chargeOf(p.id);
      if (mine && mine.armed) { D.charge = null; p.ui.info.hint = 'CHARGE ARMED — WAITING FOR THE SQUAD'; return; }
      const hold = p.role === 'breacher' ? RP.BREACHER_HOLD : RP.CHARGE_HOLD;
      if (!D.charge) D.charge = { k: mine ? 0.4 : 0, holding: false };
      const ch = D.charge;
      p.prompt('action', ch.k > 0 ? 'Hold: continue the door charge' : 'Hold: place the door charge');
      if (inp.held('action') && (ch.holding || inp.pressed('action'))) {
        if (!ch.holding) { ch.holding = true; p.a.play('placeCharge', { fade: 0.12, speed: RP.CHARGE_HOLD / hold, time: ch.k * RP.CHARGE_HOLD }); }
        const k0 = ch.k;
        ch.k = Math.min(1, ch.k + dt / hold);
        if (k0 < 0.4 && ch.k >= 0.4) S.stick(p);
        if (k0 < 0.8 && ch.k >= 0.8) { S.arm(p); ch.holding = false; D.charge = null; }
        return;
      }
      if (ch.holding) { ch.holding = false; p.a.stop('upper', 0.15); if (ch.k < 0.4) ch.k = 0; }
      p.ui.info.hint = mine ? 'BACK ON THE CHARGE TO ARM IT' : 'THE DOOR CHARGE: HOLD F AT THE DOORS';
    },
    /** BREACH pressed (by anyone): your face turned from the doors and down; the blast; through into the lobby. */
    breach(p, t0) {
      const D = p.hwShaft;
      D.stage = 'breach'; D.t = G.time - t0; D.breachAt = -1;
      D.yaw0 = G.rig.yaw; D.pitch0 = G.rig.pitch;
      D.from.copy(D.feet);
      // the spot in the lobby you step through to (1 m in, a little apart from the next operator)
      const i = Math.max(0, sys().squad().indexOf(p));
      D.to.set(CX + (i - 1.5) * 0.7, LEV.f59.floor, SH.z[1] + 0.9 + (i % 2) * 0.4);
      if (D.charge && D.charge.holding) p.a.stop('upper', 0.1);
      D.charge = null;
      G.audio.sfx('fabric', { gain: 0.6 });
    },
    stepBreach(p, dt) {
      const D = p.hwShaft, r = G.rig, S = sys();
      const t = D.t, blow = SH.BLOW_T, go = blow + 0.35;
      if (t < go) {
        // braced: the head turned from the doors and tucked
        r.yaw = dampAngle(r.yaw, DOORS_YAW + 1.1, 9, dt);
        r.pitch = damp(r.pitch, -25 * DEG, 9, dt);
        r.offsetLocal.set(0, -0.15 * smoothstep(0, blow, t), 0);
        p.ui.info.hint = null;
        return;
      }
      // through the opening and into the lobby, off the rope (it stays hanging from the beam)
      if (D.rope.mode === 'clipped') { S.ropeAt(D.rope, D.harness, D.L); S.release(D.rope); }
      const k = clamp((t - go) / SH.STEP_IN, 0, 1), u = smoothstep(0, 1, k);
      D.feet.lerpVectors(D.from, D.to, u);
      D.feet.y = SH.SILL_Y + Math.sin(u * Math.PI) * 0.05;
      D.harness.copy(D.feet).y += HIPS;
      D.harness.z -= LEAN * (1 - u);
      r.yaw = dampAngle(r.yaw, DOORS_YAW, 6, dt);
      r.pitch = damp(r.pitch, 0, 5, dt);
      r.offsetLocal.set(0, -0.15 * (1 - u), 0);
      if (k >= 1) {
        r.offsetLocal.set(0, 0, 0);
        p.setState('hwInside', { pos: D.to.clone(), yaw: r.yaw, pitch: r.pitch, blend: 0.15, from: 'shaft' });
        S.onStepIn(p);
      }
    },

    /** Shot to nothing on the rope: the descender holds you, limp, bleeding out (45 s, 20 s again within a minute). */
    stepLimp(p, dt) {
      const L = p.hwShaft.limp;
      if (L.done) return;
      L.t += dt;
      const lens = G.render.lens;
      lens.blur.value = 0.6 + 0.3 * Math.sin(G.time * 1.7);
      lens.red.value = 0.25;
      L.heartT -= dt;
      if (L.heartT <= 0) { L.heartT = 1.1; G.audio.sfx('heartbeat', { gain: 0.6 }); }
      p.ui.info.downed = { left: Math.max(0, L.limit - L.t), limit: L.limit };
      p.ui.info.rappel = null;
      if (G.mode === 'solo') {
        p.prompt('action', 'Restart from the checkpoint');
        if (G.input.pressed('action')) { this.bleedOut(p); return; }
      }
      if (L.t >= L.limit) this.bleedOut(p);
    },
    bleedOut(p) {
      p.hwShaft.limp.done = true;
      G.mission.outPlayers.add(p.id);
      G.bus.emit('player:out', { id: p.id, reason: 'bledOut' });
      G.phases.onPlayerOut(p);
    },
    frame(p) {
      const D = p.hwShaft;
      if (!D) return;
      p.c.root.position.copy(D.feet);
      p.c.root.quaternion.setFromAxisAngle(UP, G.rig.yaw);
    },
    onDamage(p, amount, info) {
      const D = p.hwShaft;
      if (!D || D.limp) return;
      hurtOutside(p, amount, info);
      if (p.health > 0) return;
      if (D.stage !== 'hang') { D.stage = 'hang'; D.t = 0; D.L = Math.min(sys().bottomL, Math.max(SH.L_START, D.harness.distanceTo(D.rope.eye))); }
      D.rate = 0;
      if (D.charge && D.charge.holding) p.a.stop('upper', 0.1);
      D.charge = null;
      const again = G.time - (p.hwDownAt ?? -1e9) < PL.REPEAT_WINDOW;
      p.hwDownAt = G.time;
      D.limp = { t: 0, limit: again ? PL.DOWN_TIME_REPEAT : PL.DOWN_TIME, heartT: 0, done: false };
      p.a.setBase('downed', { fade: 0.3 });
      G.audio.setMuffle(0.6);
      G.audio.say('sq_medic');
      G.mission.stats.downs++;
      body(p).alive = false;
      G.bus.emit('player:down', { id: p.id, limit: D.limp.limit });
    },
    exit(p, next) {
      const D = p.hwShaft;
      G.audio.loop('hwRopeSlide', { gain: 0 });
      G.audio.loop('hwRopeCreak', { gain: 0 });
      G.rig.offsetLocal.set(0, 0, 0);
      if (D) {
        if (D.charge && D.charge.holding) p.a.stop('upper', 0.1);
        if (D.limp) { G.render.lens.blur.value = 0; G.render.lens.red.value = 0; G.audio.setMuffle(0); p.ui.info.downed = null; }
        if (D.rope.mode === 'clipped' && D.rope.by === p.id) { if (next === 'hwInside' && D.stage === 'breach') sys().release(D.rope); else sys().unclip(p.id); }
      }
      p.ui.info.rappel = null;
      p.a.setBase(null, { fade: 0.2 });
      if (p.hwBody) p.hwBody.alive = true;
      p.hwShaft = null;
      hide(p);
    }
  }
});
