// Mission 2's facade states (third person, in the Tower Frame), registered with the shared player:
//  hwRappel — clipped on at a south parapet anchor: the carabiner, over the parapet face first, then hanging head
//             down on the glass (physics/rappel.js): W lowers, S climbs, A / D walk sideways, Left Shift brakes,
//             Space pushes off; F held at the window places the frame charge (2.0 s, the Breacher 1.2 s: stuck at 40%,
//             armed at 80%), an F tap peeks through the glass (M tags a hostile), and with every charge armed F is
//             BREACH for anyone. The camera sits 3 m out from the glass. Shot to nothing, you hang limp and bleed out;
//  hwBreach — the Sync Breach: the scripted swing out and back in (BreachArc) with the charges firing at 0.5 s, the
//             rope let go at the glass line, the 1.0 s landing roll on the mezzanine balcony, then up in first person
//             (inside.js).
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG } from '../../config.js';
import { registerStates } from '../../entities/player.js';
import { clamp, damp, dampAngle, lerp, smoothstep, wrapAngle, DEG } from '../../utils.js';
import { HW } from './config.js';
import { Rappel, BreachArc } from './physics/rappel.js';
import { tower, placeUpright } from './states.js';
import { body, hide, hurtOutside, clearCamera } from './outside.js';

const RP = HW.rappel, LV = HW.lounge, T = HW.tower, PL = CONFIG.player;
const UP = new THREE.Vector3(0, 1, 0);
const TILT = Math.tan(12 * DEG);            // hanging head down, the head tipped out from the glass so the boots reach it
const HIPS = 0.95;                           // the rig's hips above its root (the feet)
const PIVOT = 0.4;                           // the landing roll turns round the tucked body this far above the root
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _ev = { thud: 0, pushed: false, stop: false };
const _inp = { lower: false, climb: false, brake: false, side: 0, push: false };

const sys = () => G.phases.rappel;
/** Facing the glass from outside (the camera's yaw, and the body's yaw stood on the roof facing out is this + PI). */
const wallYaw = (n) => Math.atan2(n.x, n.z);

/**
 * The body hanging head down on the rope at harness H: its feet-to-head axis runs on from the bend through the
 * harness (tipped out from the glass), and it faces the glass. Writes the orientation to q and returns the feet.
 */
function headDown(q, rope, H, feet) {
  _y.subVectors(H, rope.anchorWorld).normalize().addScaledVector(rope.anchorNormal, TILT).normalize();
  _z.copy(rope.anchorNormal).addScaledVector(_y, -rope.anchorNormal.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  return feet.copy(H).addScaledVector(_y, -HIPS);
}
/** Upright, facing yaw (the character's forward is -Z turned by yaw). */
function upright(q, yaw) { return q.setFromAxisAngle(UP, yaw); }

registerStates({
  // ------------------------------------------------ RAPPEL: on the rope down the south face
  hwRappel: {
    enter(p, data = {}) {
      const S = sys(), a = data.anchor || S.anchorNear(p.hwWalk ? p.hwWalk.pos : _v.set(0, 0, 20), p.id);
      if (!a) { p.setState('hwRoof', { keepCamera: true }); return; }
      S.clip(a, p.id);
      const n = S.n;
      const R = p.hwRap = {
        anchor: a, rope: new Rappel(), stage: data.stage || 'clip', t: 0,
        feet: new THREE.Vector3(a.x, 0, a.eye.z - RP.ROOF_GAP), harness: new THREE.Vector3(), quat: new THREE.Quaternion(),
        from: new THREE.Vector3(), fromQ: new THREE.Quaternion(), base: null, peek: false, charge: null, fDown: -1, fWas: false,
        limp: null, thudT: 0, creak: 0, clinkT: 0
      };
      R.harness.copy(R.feet).y += HIPS;
      upright(R.quat, wallYaw(n) + Math.PI);
      if (R.stage === 'hang') {
        // straight on to the rope (a restart, a test jump): at the given length, on the glass
        R.rope.clipOn(a.bend, n, data.L ?? RP.L_START);
        R.harness.copy(R.rope.harness);
        headDown(R.quat, R.rope, R.harness, R.feet);
      }
      S.ropeAt(a, R.harness, R.rope.L || 0.5);
      S.layTail(a);
      p.setSpace(G.world.scene);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0.1); p.a.setLocomotion(0, false); p.a.setAim(0, 0); p.a.setLowReady(false);
      p.a.setWeapon(null);
      if (R.stage === 'clip') { p.a.play('ropeClip', { fade: 0.1 }); G.audio.sfx('hwCarabiner', { pos: a.eye.clone(), gain: 0.8 }); }
      else this.setBase(p, 'rappelBrake');
      const C = RP.CAM;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, side: 0, fov: C.fov, bounds: null, autoCentre: false,
        yaw: R.stage === 'hang' ? wallYaw(n) : G.rig.yaw, pitch: R.stage === 'hang' ? C.pitch * DEG : G.rig.pitch, blend: data.blend ?? 0.4 });
      G.rig.lookEnabled = true;
      G.rig.target.copy(R.harness);
      G.touch.setLayout('rappel');
      G.audio.setSpace('outside');
      tower().fleet.setRiding(null);
      if (G.combat) G.combat.setEnabled(false);
      const b = body(p);
      b.exposed = true; b.alive = true; b.onRope = true; b.still = false; b.running = false; b.crouch = false;
      G.bus.emit('rope:clip', { id: p.id, anchor: a.i });
    },
    setBase(p, name, speed) {
      const R = p.hwRap;
      if (R.base !== name) { R.base = name; p.a.setBase(name, { fade: 0.25 }); }
      const cur = p.a.base.cur;
      if (speed !== undefined && cur && cur.clip && cur.clip.name === name) cur.speed = speed;
    },
    step(p, dt) {
      const R = p.hwRap;
      if (!R) return;
      const S = sys(), n = S.n, a = R.anchor;
      R.t += dt;
      p.ui.info.hint = null;
      if (R.stage === 'clip') this.stepClip(p, dt);
      else if (R.stage === 'over') this.stepOver(p, dt);
      else this.stepHang(p, dt);
      if (p.state !== 'hwRappel') return;
      S.ropeAt(a, R.harness, R.stage === 'hang' ? R.rope.L : R.harness.distanceTo(a.bend));
      // the camera: 3 m out from the glass (or behind you at the parapet), pulled in if anything is behind
      const r = G.rig;
      if (!R.peek) {
        r.target.copy(R.harness);
        if (R.stage !== 'clip') r.yaw = R.stage === 'over' ? dampAngle(r.yaw, wallYaw(n), 3, dt) : r.yaw;
        if (R.stage === 'over') r.pitch = damp(r.pitch, RP.CAM.pitch * DEG, 3, dt);
        r.heading = wallYaw(n); r.moving = false;
        clearCamera(_v.copy(R.harness).setY(R.harness.y - r.up), RP.CAM.dist, dt);
      }
      const b = body(p);
      b.chest.copy(R.harness);
      if (R.stage === 'hang') b.chest.y -= RP.CHEST;
      b.still = R.stage === 'hang' && Math.abs(R.rope.rate) < 0.1 && R.rope.contact;
    },
    /** At the anchor: the carabiner on (ropeClip, 0.8 s), facing out over the parapet. */
    stepClip(p, dt) {
      const R = p.hwRap, S = sys();
      upright(R.quat, wallYaw(S.n) + Math.PI);
      G.rig.target.copy(R.harness);
      p.ui.info.hint = 'CLIPPING ON';
      if (R.t >= RP.CLIP_T) {
        R.stage = 'over'; R.t = 0;
        R.from.copy(R.harness); R.fromQ.copy(R.quat);
        R.rope.clipOn(R.anchor.bend, S.n, RP.L_START);
        G.audio.sfx('gear', { gain: 0.7 }); G.audio.sfx('fabric', { gain: 0.6 });
        this.setBase(p, 'rappelBrake');
      }
    },
    /** Up on to the parapet and over it face first, turning head down to the first hang on the glass. */
    stepOver(p, dt) {
      const R = p.hwRap, S = sys(), k = clamp(R.t / RP.OVER_T, 0, 1);
      const end = R.rope.hangPoint(_d);
      // a quadratic curve: from the roof up over the parapet's top and down the far side
      _v.set(R.anchor.x, T.PARAPET_H + 0.9, T.BEND_Z + 0.1);
      const u = smoothstep(0, 1, k), iu = 1 - u;
      R.harness.set(0, 0, 0).addScaledVector(R.from, iu * iu).addScaledVector(_v, 2 * iu * u).addScaledVector(end, u * u);
      headDown(_q, R.rope, end, _x);
      R.quat.copy(R.fromQ).slerp(_q, smoothstep(0.2, 0.95, k));
      R.feet.copy(R.harness).addScaledVector(_y.set(0, 1, 0).applyQuaternion(R.quat), -HIPS);
      p.ui.info.hint = 'OVER THE PARAPET';
      if (k >= 1) {
        R.stage = 'hang'; R.t = 0;
        R.rope.harness.copy(end); R.rope.vel.set(0, 0, 0);
        R.harness.copy(end);
        G.audio.sfx('hwBootGlass', { pos: end.clone(), gain: 0.6 });
        // online, until the last of the squad is on a rope (solo, RAPPEL begins at once)
        const waiting = G.phase === 'ROOF' && S.squad().some((q) => q !== p && !S.anchorOf(q.id));
        if (waiting && G.hud) G.hud.toast('ON THE ROPE — WAITING FOR THE SQUAD', '#56D8FF', 2);
      }
    },
    /** On the glass: the rope's physics under the keys, the charge, peeking, BREACH. */
    stepHang(p, dt) {
      const R = p.hwRap, S = sys(), rope = R.rope, inp = G.input;
      const mv = R.limp ? { x: 0, y: 0 } : inp.axis('move');
      const busy = !!(R.charge && R.charge.holding);
      _inp.lower = !busy && mv.y > 0.5; _inp.climb = !busy && mv.y < -0.5;
      _inp.brake = !R.limp && inp.held('run');
      _inp.side = busy || R.limp ? 0 : clamp(mv.x, -1, 1);
      _inp.push = !busy && !R.limp && !R.peek && inp.pressed('fire') && rope.contact;
      rope.step(dt, _inp, _ev);
      R.harness.copy(rope.harness);
      headDown(R.quat, rope, R.harness, R.feet);
      // sounds: boots on the glass, the descender running, the rope creaking under load, a clink of the kit
      if (_ev.thud > 0) G.audio.sfx('hwBootGlass', { pos: R.harness.clone(), gain: clamp(0.35 + _ev.thud * 0.2, 0.35, 1.1), rate: 0.9 + Math.random() * 0.2 });
      if (_ev.pushed) { G.audio.sfx('hwBootGlass', { pos: R.harness.clone(), gain: 0.9, rate: 0.8 }); G.audio.sfx('gear', { gain: 0.6 }); }
      if (_ev.stop) G.audio.sfx('hwCarabiner', { pos: R.harness.clone(), gain: 0.6, rate: 0.85 });
      G.audio.loop('hwRopeSlide', { gain: Math.abs(rope.payout) > 0.05 ? 0.55 : 0, speed: Math.abs(rope.payout) * 2.2, brake: rope.brakeLocked ? 1 : 0.3 });
      R.creak = damp(R.creak, clamp((rope.tension - 700) / 900, 0, 1), 4, dt);
      G.audio.loop('hwRopeCreak', { gain: R.creak > 0.05 ? 1 : 0, load: R.creak });
      R.clinkT -= dt;
      if (R.clinkT <= 0 && (Math.abs(rope.payout) > 0.3 || Math.abs(rope.vel.dot(rope.lat)) > 0.3 || !rope.contact)) {
        R.clinkT = 0.6 + Math.random() * 1.2;
        G.audio.sfx('hwCarabiner', { pos: R.harness.clone(), gain: 0.25 + Math.random() * 0.15, rate: 0.9 + Math.random() * 0.3 });
      }
      // the body: walking down the glass, sideways along it, or braced on the brake hand
      const lat = Math.abs(rope.vel.dot(rope.lat));
      if (!rope.contact) this.setBase(p, 'rappelBrake');
      else if (rope.payout > 0.1) this.setBase(p, 'rappelAussie', clamp(rope.payout / RP.LOWER, 0.3, 1.2));
      else if (lat > 0.15) this.setBase(p, 'rappelAussie', clamp(lat / RP.SIDE_SPEED, 0.3, 1));
      else this.setBase(p, 'rappelBrake');
      if (R.limp) { this.stepLimp(p, dt); return; }
      this.actions(p, dt);
      // the HUD: height above the target window (where the chest is at the pane's middle), the charges, the hold
      const height = R.harness.y - RP.CHEST - LV.BREACH_Y;
      p.ui.info.rappel = { height, atWindow: Math.abs(height) <= RP.WINDOW_BAND, icons: S.icons(), hold: R.charge && R.charge.holding ? R.charge.k : null,
        holdLabel: R.charge && R.charge.k >= 0.4 ? 'ARMING' : 'PLACING CHARGE', peek: R.peek, ready: S.state === 'ready' };
      if (R.peek) this.peekCamera(p, dt);
    },
    /** F: the charge (held), a peek through the glass (tapped), or BREACH once every charge is armed. M tags while peeking. */
    actions(p, dt) {
      const R = p.hwRap, S = sys(), inp = G.input, rope = R.rope;
      if (S.state === 'ready' && G.phase === 'RAPPEL') {
        p.prompt('action', 'BREACH');
        if (inp.pressed('action')) { this.endPeek(p); S.breach(p.id); return; }
        p.ui.info.hint = 'EVERY CHARGE ARMED — F TO BREACH';
        if (R.peek && inp.pressed('mark')) this.tag(p);
        return;
      }
      const mine = S.chargeOf(p.id);
      const pane = rope.contact ? S.paneInReach(R.harness) : null;
      // the pane in reach takes your charge if it has none, or it is yours and not yet armed
      const C = G.mission.highwire.charges;
      const canPlace = !!pane && (!mine ? !C[pane.id] : mine.pane === pane.id && !mine.c.armed);
      const pressed = inp.pressed('action'), held = inp.held('action');
      if (pressed) { R.fDown = G.time; }
      if (canPlace) {
        const hold = p.role === 'breacher' ? RP.BREACHER_HOLD : RP.CHARGE_HOLD;
        if (!R.charge || R.charge.pane !== pane) R.charge = { pane, k: mine ? 0.4 : 0, holding: false };
        const ch = R.charge;
        p.prompt('action', ch.k > 0 ? 'Hold: continue the charge' : 'Hold: place the frame charge · tap: peek');
        if (held && R.fDown >= 0) {
          if (!ch.holding) {
            ch.holding = true;
            ch.wasPeek = R.peek;
            this.endPeek(p);
            p.a.play('placeCharge', { fade: 0.12, speed: RP.CHARGE_HOLD / hold, time: ch.k * RP.CHARGE_HOLD });
          }
          const k0 = ch.k;
          ch.k = Math.min(1, ch.k + dt / hold);
          if (k0 < 0.4 && ch.k >= 0.4) S.stick(pane, p.id);
          // armed: the hands come away while the clip plays out (the BREACH prompt takes F from here)
          if (k0 < 0.8 && ch.k >= 0.8) { S.arm(pane, p.id); ch.holding = false; R.charge = null; R.fDown = -1; }
          return;
        }
        if (ch.holding) {
          // let go early: a quick tap is a peek, anything under the press loses its progress
          ch.holding = false;
          p.a.stop('upper', 0.15);
          if (ch.k < 0.4) { const tap = G.time - R.fDown < RP.TAP; ch.k = 0; if (tap && !ch.wasPeek) this.togglePeek(p); }
          R.fDown = -1;
          return;
        }
      } else {
        if (R.charge && R.charge.holding) { p.a.stop('upper', 0.15); }
        R.charge = null;
        p.prompt('action', R.peek ? 'Stop peeking' : 'Peek through the glass');
        if (pressed) this.togglePeek(p);
      }
      if (R.peek && inp.pressed('mark')) this.tag(p);
      // what to do next
      if (!mine) p.ui.info.hint = Math.abs(R.harness.y - RP.CHEST - LV.BREACH_Y) > RP.REACH_Y ? 'W LOWER · S CLIMB · SHIFT BRAKE · A / D SIDEWAYS · SPACE PUSH OFF' : rope.contact ? null : 'BOOTS ON THE GLASS TO PLACE THE CHARGE';
      else if (!mine.c.armed) p.ui.info.hint = 'BACK TO YOUR PANE TO ARM THE CHARGE';
      else p.ui.info.hint = 'CHARGE ARMED — WAITING FOR THE SQUAD';
    },
    togglePeek(p) {
      const R = p.hwRap;
      if (R.peek) { this.endPeek(p); return; }
      R.peek = true;
      p.c.root.visible = false;                 // the eye is in the helmet: hide your own body from it
      const n = sys().n, P = RP.PEEK;
      G.rig.setMode('first', { space: null, yaw: wallYaw(n), pitch: P.pitch * DEG, fov: P.fov, blend: 0.3, pitchLimits: [P.pitchMin, P.pitchMax] });
      G.rig.offsetLocal.set(0, 0, 0); G.rig.bob.set(0, 0, 0); G.rig.rollTarget = 0;
      this.peekCamera(p, 0);
      G.audio.sfx('fabric', { gain: 0.4 });
    },
    endPeek(p) {
      const R = p.hwRap;
      if (!R || !R.peek) return;
      R.peek = false;
      p.c.root.visible = true;
      const C = RP.CAM, n = sys().n;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, side: 0, fov: C.fov, bounds: null, autoCentre: false, yaw: wallYaw(n), pitch: C.pitch * DEG, blend: 0.3 });
      G.rig.target.copy(R.harness);
    },
    /** Peeking: the eye at the head, close to the glass, looking in; the look held within 70 degrees of straight in. */
    peekCamera(p) {
      const R = p.hwRap, n = sys().n, r = G.rig;
      r.target.copy(R.harness).addScaledVector(UP, -0.55);
      const s = r.target.dot(n) - T.HALF;
      r.target.addScaledVector(n, RP.PEEK.out - s);
      const c = wallYaw(n), d = wrapAngle(r.yaw - c), lim = RP.PEEK.yaw * DEG;
      if (Math.abs(d) > lim) r.yaw = c + Math.sign(d) * lim;
    },
    /** M while peeking: tag the hostile nearest the centre of view (within 4 degrees), seen through the glass. */
    tag(p) {
      const r = G.rig, origin = r.camera.position, dir = r.camera.getWorldDirection(_d);
      let best = null, bestA = RP.TAG_CONE * DEG;
      for (const h of G.hijackers) {
        if (!h.hostile || !h.alive) continue;
        const head = h.headAF(_v);
        _x.subVectors(head, origin);
        const dist = _x.length();
        const ang = Math.acos(clamp(_x.dot(dir) / (dist || 1), -1, 1));
        if (ang >= bestA) continue;
        if (!tower().space.los(origin, head)) continue;
        bestA = ang; best = h;
      }
      if (!best) { G.audio.sfx('uiMove', { gain: 0.25, rate: 0.7 }); return; }
      const tags = G.mission.tags;
      if (tags.has(best.id)) return;
      tags.set(best.id, { by: p.id, t: G.time });
      G.audio.sfx('uiMove', { gain: 0.5 });
      G.bus.emit('tag', { id: best.id, by: p.id });
    },
    /** Shot to nothing on the rope: the descender holds you, limp, bleeding out (45 s, 20 s again within a minute). */
    stepLimp(p, dt) {
      const L = p.hwRap.limp;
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
      p.hwRap.limp.done = true;
      G.mission.outPlayers.add(p.id);
      G.bus.emit('player:out', { id: p.id, reason: 'bledOut' });
      G.phases.onPlayerOut(p);
    },
    frame(p) {
      const R = p.hwRap;
      if (!R) return;
      p.c.root.position.copy(R.feet);
      p.c.root.quaternion.copy(R.quat);
    },
    onDamage(p, amount, info) {
      const R = p.hwRap;
      if (!R || R.limp) return;
      hurtOutside(p, amount, info);
      if (p.health > 0) { if (info.weapon) p.a.play('hitReactFront', { fade: 0.05 }); return; }
      // the hands open; the descender's brake holds the body where it is
      if (R.stage !== 'hang') { R.stage = 'hang'; R.rope.harness.copy(R.harness); R.rope.L = Math.max(RP.L_MIN, R.harness.distanceTo(R.anchor.bend)); }
      this.endPeek(p);
      if (R.charge && R.charge.holding) p.a.stop('upper', 0.1);
      R.charge = null;
      const again = G.time - (p.hwDownAt ?? -1e9) < PL.REPEAT_WINDOW;
      p.hwDownAt = G.time;
      R.limp = { t: 0, limit: again ? PL.DOWN_TIME_REPEAT : PL.DOWN_TIME, heartT: 0, done: false };
      p.a.setBase('downed', { fade: 0.3 }); R.base = 'downed';
      G.audio.setMuffle(0.6);
      G.audio.say('sq_medic');
      G.mission.stats.downs++;
      const b = body(p);
      b.alive = false; b.exposed = false;
      G.bus.emit('player:down', { id: p.id, limit: R.limp.limit });
    },
    exit(p, next) {
      const R = p.hwRap;
      G.audio.loop('hwRopeSlide', { gain: 0 });
      G.audio.loop('hwRopeCreak', { gain: 0 });
      if (R) {
        if (R.peek) { R.peek = false; G.rig.rollTarget = 0; p.c.root.visible = true; }
        if (R.charge && R.charge.holding) p.a.stop('upper', 0.1);
        if (R.limp) { G.render.lens.blur.value = 0; G.render.lens.red.value = 0; G.audio.setMuffle(0); p.ui.info.downed = null; }
        // the rope stays on its anchor through the breach; anything else unclips it
        if (next !== 'hwBreach') sys().unclip(p.id);
      }
      p.ui.info.rappel = null;
      p.a.setBase(null, { fade: 0.2 });
      if (p.hwBody) p.hwBody.alive = true;
      if (next !== 'hwBreach') hide(p);
    }
  },

  // ------------------------------------------------ BREACH: the swing in through the blown pane, the landing roll
  hwBreach: {
    enter(p, data = {}) {
      const S = sys(), R = p.hwRap, n = S.n;
      const g = G.phases.glass, mine = S.chargeOf(p.id);
      const pane = (mine && g && g.byId.get(mine.pane)) || S.paneFor(R.anchor);
      const x = pane ? pane.centre.x : R.anchor.x;
      const land = new THREE.Vector3(x, LV.LAND_Y + RP.HIP, LV.LAND_Z);
      p.hwBreach = { t0: data.t0 ?? G.time, arc: new BreachArc(R.harness, n, land), pos: R.harness.clone(), quat: R.quat.clone(), q0: R.quat.clone(),
        feet: R.feet.clone(), stage: 'swing', released: false, roll: 0, rollFrom: new THREE.Vector3(), ground: new THREE.Vector3(), yaw: wallYaw(n) + Math.PI, n: n.clone() };
      p.a.stopAll(0.05); p.a.setBase('rappelBrake', { fade: 0.05 });
      p.a.play('pushOffSwing', { fade: 0.06 });
      G.audio.sfx('hwBootGlass', { pos: R.harness.clone(), gain: 1.0, rate: 0.8 });
      G.audio.sfx('gear', { gain: 0.8 });
      const C = RP.CAM;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: 0.3, side: 0.4, fov: C.fov + 4, bounds: null, autoCentre: false, yaw: wallYaw(n) + 0.35, pitch: -8 * DEG, blend: 0.25 });
      G.rig.lookEnabled = false;
      G.touch.setLayout('lobby');
      const b = body(p);
      b.exposed = true; b.alive = true; b.onRope = true; b.still = false;
    },
    step(p, dt) {
      const B = p.hwBreach, S = sys(), R = p.hwRap, t = G.time - B.t0, r = G.rig;
      p.ui.info.hint = null;
      if (B.stage === 'swing') {
        B.arc.at(t, B.pos);
        // the body: from head down on the glass, round to feet first (leaning back) at the far point, upright at the landing
        headDown(_q, R.rope, B.pos, _v);
        const lean = _q2.setFromAxisAngle(_x.set(1, 0, 0), RP.LEAN * DEG);
        const up = upright(new THREE.Quaternion(), B.yaw - Math.PI);
        const lean2 = up.clone().multiply(lean);
        const k1 = smoothstep(0, RP.BREACH_FIRE_T + 0.15, t), k2 = smoothstep(RP.BREACH_FIRE_T, RP.BREACH_LAND_T, t);
        B.quat.copy(B.q0).slerp(lean2, k1).slerp(up, k2);
        B.feet.copy(B.pos).addScaledVector(_y.set(0, 1, 0).applyQuaternion(B.quat), -HIPS);
        // across the glass line inwards: the descender lets go of the rope
        const a = R.anchor;
        if (!B.released && B.pos.dot(B.n) - T.HALF < 0) { B.released = true; S.ropeAt(a, B.pos, B.pos.distanceTo(a.bend)); S.release(a); }
        if (!B.released) S.ropeAt(a, B.pos, B.pos.distanceTo(a.bend));
        r.target.copy(B.pos);
        r.yaw = dampAngle(r.yaw, wallYaw(B.n) + (t < RP.BREACH_FIRE_T ? 0.35 : 0), 2.5, dt);
        r.dist = damp(r.dist, t < RP.BREACH_FIRE_T ? RP.CAM.dist : 2.4, 2, dt);
        clearCamera(_v.copy(B.pos).setY(B.pos.y - r.up), r.dist, dt);
        body(p).chest.copy(B.pos).y += 0.35;
        if (t >= RP.BREACH_LAND_T) this.land(p);
        return;
      }
      // the landing roll: 1.0 s, carrying you in; the root turns a full circle between 0.2 s and 0.8 s
      B.roll += dt;
      const k = smoothstep(0, RP.ROLL, B.roll);
      B.ground.copy(B.rollFrom).addScaledVector(B.n, -RP.ROLL_FWD * k);
      const ang = -2 * Math.PI * smoothstep(RP.ROLL_PITCH[0], RP.ROLL_PITCH[1], B.roll);
      upright(B.quat, B.yaw - Math.PI);
      // forward and over about the body's own side axis, turning round the tucked body (PIVOT up from the root)
      _q.setFromAxisAngle(_x.set(1, 0, 0), ang);
      B.quat.multiply(_q);
      _v.set(0, PIVOT, 0).applyQuaternion(B.quat);
      B.feet.copy(B.ground).y += PIVOT;
      B.feet.sub(_v);
      B.pos.copy(B.feet).addScaledVector(_y.set(0, 1, 0).applyQuaternion(B.quat), HIPS);
      r.target.copy(B.ground).y += 0.6;
      r.dist = damp(r.dist, 2.2, 3, dt);
      clearCamera(_v.copy(r.target).setY(r.target.y - r.up), r.dist, dt);
      body(p).chest.copy(B.ground).y += 0.6;
      if (B.roll >= RP.ROLL) {
        const pos = B.ground.clone(); pos.y = LV.LAND_Y;
        p.setState('hwInside', { pos, yaw: B.yaw - Math.PI, blend: RP.FP_BLEND, from: 'breach', pitch: -0.05 });
        S.onLanded(p);
      }
    },
    /** Boots on the balcony: the roll starts and time eases back to full speed. */
    land(p) {
      const B = p.hwBreach, S = sys();
      B.stage = 'roll'; B.roll = 0;
      B.rollFrom.copy(B.pos).addScaledVector(UP, -RP.HIP); B.rollFrom.y = LV.LAND_Y;
      B.feet.copy(B.rollFrom); B.ground.copy(B.rollFrom);
      if (!B.released) { B.released = true; S.release(p.hwRap.anchor); }
      p.a.stopAll(0.05);
      p.a.play('landRoll', { fade: 0.04 });
      G.audio.sfx('hwRopeLand', { gain: 0.9, rate: 0.95 });
      G.audio.sfx('footMarble', { gain: 0.7 });
      G.audio.setSpace('bay');
      G.rig.addTrauma(0.3);
      S.onRollStart();
      body(p).onRope = false;
    },
    frame(p) {
      const B = p.hwBreach;
      if (!B) return;
      p.c.root.position.copy(B.feet);
      p.c.root.quaternion.copy(B.quat);
    },
    onDamage(p, amount, info) { hurtOutside(p, amount, info); if (p.health <= 0) p.health = 1; },
    exit(p) {
      G.rig.lookEnabled = true;
      sys().unclip(p.id);
      p.hwBreach = null;
      hide(p);
    }
  }
});

export { headDown, wallYaw };
