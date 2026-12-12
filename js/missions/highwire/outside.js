// Mission 2's exterior player states (third person, in the Tower Frame), registered with the shared player:
//  hwDoor     — FASTROPE: kneeling in Wraith 1's side door (slots 0 and 2 the left, 1 and 3 the right) through the run
//               in to the hover; when the crew chief's rope is out and the last rider is 3 m down it, F grabs it;
//  hwFastrope — on the rope: the slide (W eases the grip, Left Shift brakes, A / D turn round the rope), glove heat,
//               the 3 m spacing, the Recruit auto-brake; the body hangs from its hands at the rope point, so it swings
//               with the rope; touchdown is graded Clean, Hard (10), Heavy (30 and a 1.5 s stagger) or downed;
//  hwRoof     — on Halcyon Tower's roof: the tower walker with the rotor wash pushing, 3.5 m over the shoulder;
//  hwDowned   — down in the open: bleeding out (45 s, 20 s if downed again within a minute), heartbeat and blur.
// Hostiles see an operator in the open through p.hwBody (ai/hostiles.js); their rounds arrive through p.damage.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG, ROLES } from '../../config.js';
import { registerStates } from '../../entities/player.js';
import { buildWeapon, buildShield } from '../../models/weapons.js';
import { clamp, damp, DEG } from '../../utils.js';
import { HW } from './config.js';
import { slideStep } from './physics/fastrope.js';
import { TowerWalker } from './physics/walker.js';
import { ropeSide } from './systems/insertion.js';
import { placeUpright, tower } from './states.js';

const FR = HW.fastrope, RF = HW.roof, PL = CONFIG.player;
const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _ro = new THREE.Vector3(), _rd = new THREE.Vector3(), _hit = {};
const _wash = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() };
const _mv = new THREE.Vector3();

// ---------------------------------------------------------------- shared helpers
/** What hostiles see of p: in the open or not, alive, where the chest is (TF), on a rope, still, running. */
function body(p) {
  if (!p.hwBody) p.hwBody = { id: p.id, player: p, exposed: false, alive: true, chest: new THREE.Vector3(), onRope: false, still: true, running: false };
  return p.hwBody;
}
function hide(p) { if (p.hwBody) { p.hwBody.exposed = false; p.hwBody.onRope = false; } }

/** The rifle (or the Pointman's sidearm and shield) carried in third person, built once per player. */
function carry(p) {
  if (!p.hwGuns) {
    const R = ROLES[p.role] || ROLES.breacher, shield = R.primary === 'shield';
    p.hwGuns = { primary: shield ? null : buildWeapon(R.primary), sidearm: buildWeapon(R.sidearm || 'p9'), shield: shield ? buildShield() : null };
  }
  const g = p.hwGuns;
  if (g.shield) p.a.setWeapon(g.sidearm, 'shield', g.shield);
  else p.a.setWeapon(g.primary, 'rifle');
}

/**
 * A round or a hard landing in the open: the difficulty's damage multiplier, body armour on chest and belly (rounds
 * only), the red flash, a shake, blood on a hit. Returns what was taken; the state decides what 0 health means.
 */
function hurtOutside(p, amount, info = {}) {
  let dmg = amount * (p.diff ? p.diff.damageTaken : 1);
  if (info.weapon && (info.part === 'chest' || info.part === 'belly')) dmg *= CONFIG.weapons.ARMOUR;
  p.health = clamp(p.health - dmg, 0, PL.HEALTH);
  p.hurtFlash = 0.5;
  G.rig.addTrauma(clamp(dmg / 40, 0.15, 0.6));
  if (info.weapon) {
    G.audio.sfx('flesh', { gain: 0.8, rate: 0.8 });
    if (G.gore && G.gore.setting !== 'off' && info.dir) {
      const b = body(p);
      _d.copy(info.dir).normalize();
      G.gore.mist(_v.copy(b.chest).addScaledVector(_d, 0.15), _d, info.part === 'head' ? 18 : 10, 1.5, 4.5);
    }
  }
  G.bus.emit('player:hurt', { id: p.id, amount: dmg, info });
  return dmg;
}

/** Third-person camera on the roof and the rope: pull in when a wall, the bulkhead or an HVAC unit is behind you. */
function clearCamera(pivotFeet, want, dt) {
  const r = G.rig;
  _e.set(r.pitch, r.yaw, 0, 'YXZ'); _q.setFromEuler(_e);
  _rd.set(r.side, 0, want).applyQuaternion(_q);
  const L = _rd.length();
  _rd.multiplyScalar(1 / L);
  _ro.copy(pivotFeet); _ro.y += r.up;
  const hit = tower().space.raycast(_ro, _rd, L + 0.3, _hit);
  const d = hit ? Math.max(0.7, (hit.t - 0.3) * want / L) : want;
  r.dist = d < r.dist ? d : damp(r.dist, d, 3, dt);
}

/** Down in the open: stop being a target, start bleeding out. */
function goDownOutside(p, pos, yaw) { p.setState('hwDowned', { pos, yaw }); }

// ---------------------------------------------------------------- the states
registerStates({
  // ------------------------------------------------ DOOR: Wraith 1's side door on the run in (FASTROPE)
  hwDoor: {
    enter(p) {
      const f = tower().fleet, h = f.w1, side = ropeSide(p.slot), sx = side === 'left' ? -1 : 1;
      const boom = h.m.booms[side].position;
      // the first two at the sill, the next two kneeling just behind them
      const second = (p.slot || 0) >= 2;
      p.hwSeat = { heli: 'wraith1', side, h, pos: new THREE.Vector3(sx * (second ? 0.55 : 0.92), 0.4, boom.z + (second ? 0.5 : 0)), yaw: -sx * Math.PI / 2 };
      p.hwRole = 'squad';
      p.setSpace(h.m.body);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setLocomotion(0, false); p.a.setLook(0, 0);
      p.a.setBase('chiefKneel', { fade: 0.2, time: (p.slot || 0) * 0.9 });
      // outside and above the door, forward of it: the kneeling squad, the rope's boom and the roof below
      G.rig.setMode('follow', { space: h.m.body, dist: 3.6, up: 0.8, yaw: sx * (Math.PI / 2 + 0.5), pitch: -22 * DEG, fov: 66, bounds: null, side: 0, autoCentre: false, blend: 0.6 });
      G.rig.target.copy(p.hwSeat.pos);
      G.touch.setLayout('rope');
      f.setRiding(h, true);
      hide(p);
      body(p).alive = true;
    },
    step(p) {
      const ins = G.phases.insertion, s = p.hwSeat;
      G.rig.target.copy(s.pos);
      if (ins.canGrab(p)) {
        p.prompt('action', 'GRAB THE ROPE');
        if (G.input.pressed('action')) { p.setState('hwFastrope', { side: s.side }); return; }
      } else if (ins.state === 'ready') p.ui.info.hint = 'WAIT — 3 M BETWEEN RIDERS ON THE ROPE';
      else if (ins.state === 'inbound') p.ui.info.hint = 'HOLD ON — WRAITH 1 IS RUNNING IN TO THE HOVER';
    },
    frame(p) { const s = p.hwSeat; placeUpright(p, s.pos, s.yaw); },
    exit(p) { p.a.setBase(null, { fade: 0.15 }); }
  },

  // ------------------------------------------------ FAST-ROPE: on the rope
  hwFastrope: {
    enter(p, data = {}) {
      const ins = G.phases.insertion, side = data.side || ropeSide(p.slot), rope = ins.rope(side), h = tower().fleet.w1;
      const sx = side === 'left' ? -1 : 1;
      const sl = { s: FR.GRAB_S, v: 0, brake: 1, heat: 0 };
      p.hwRope = { side, rope, rider: rope.addRider(p.id, sl.s, true), slide: sl, yaw: h.yaw + sx * Math.PI / 2, limp: false, free: null,
        feet: new THREE.Vector3(), toDeck: 99, smokeT: 0, hot: false, braking: true, out: { brakeForce: 0, smoking: false } };
      p.setSpace(G.world.scene);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setLocomotion(0, false);
      p.a.setBase('fastRopeBrake', { fade: 0.15 });
      tower().fleet.setRiding(null);
      const C = FR.CAM;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, yaw: p.hwRope.yaw, pitch: C.pitch * DEG, fov: C.fov, bounds: null, side: 0, autoCentre: true, blend: 0.7 });
      G.audio.sfx('hwGloveRope', { gain: 0.8 });
      G.audio.setSpace('outside');
      const b = body(p);
      b.exposed = true; b.onRope = true; b.alive = true; b.still = false; b.running = false;
      G.bus.emit('rope:grab', { id: p.id, side });
      this.place(p);
    },
    /** Hands at the rope point, the body hanging from them along the line to the rope's next hold above. */
    place(p) {
      const R = p.hwRope, r = R.rider;
      if (R.free) { R.feet.copy(R.free.pos); return; }
      const above = R.rope.riderAbove(R.slide.s, p.id);
      _d.subVectors(r.pos, above ? above.pos : R.rope.top);
      if (_d.lengthSq() < 1e-6) _d.set(0, -1, 0); else _d.normalize();
      // no more than 25 degrees off vertical
      if (-_d.y < Math.cos(25 * DEG)) { const hz = Math.hypot(_d.x, _d.z); _d.x *= Math.sin(25 * DEG) / hz; _d.z *= Math.sin(25 * DEG) / hz; _d.y = -Math.cos(25 * DEG); }
      R.lean = R.lean || new THREE.Quaternion();
      R.lean.setFromUnitVectors(_up, _v.copy(_d).negate());
      // feet below the hands along the hang, then back off the rope so it runs past the chest
      R.feet.copy(r.pos).addScaledVector(_d, FR.HANG);
      _v.set(Math.sin(R.yaw), 0, Math.cos(R.yaw)).applyQuaternion(R.lean);
      R.feet.addScaledVector(_v, FR.STAND_OFF);
    },
    step(p, dt) {
      const R = p.hwRope, sl = R.slide, sp = tower().space;
      const mv = G.input.axis('move');
      // A / D: round the rope
      R.yaw -= mv.x * FR.TURN * dt;
      if (R.free) {
        // off the bottom of the rope: falling
        const F = R.free;
        F.v += HW.frame.GRAVITY * dt;
        F.pos.y -= F.v * dt;
        R.feet.copy(F.pos);
        R.toDeck = F.pos.y - sp.floorAt(F.pos.x, F.pos.y + 0.5, F.pos.z);
        if (R.toDeck <= 0) { this.touchdown(p, F.v); return; }
      } else {
        const r = R.rider;
        R.toDeck = R.feet.y - sp.floorAt(R.feet.x, R.feet.y + 0.6, R.feet.z);
        const below = R.rope.riderBelow(sl.s, p.id);
        const grip = !R.limp;
        const out = slideStep(sl, {
          slide: !grip || mv.y > 0.5, brake: grip && G.input.held('run'), recruit: grip && G.difficulty === 'recruit',
          toDeck: R.toDeck, gap: below ? below.s - sl.s : Infinity, gapV: below ? below.v || 0 : 0
        }, dt);
        R.out = out;
        r.s = sl.s; r.v = sl.v;
        if (sl.s >= R.rope.len - 0.15) {
          // the end of the rope with deck still below: let go
          R.rope.removeRider(p.id);
          R.free = { pos: R.feet.clone(), v: sl.v };
          return;
        }
        if (R.toDeck <= 0) { this.touchdown(p, sl.v); return; }
        // the gloves: smoke and a hiss when they pass 100
        if (out.smoking && !R.hot) { G.audio.sfx('hiss', { gain: 0.5, rate: 1.3 }); p.toast('GLOVES OVERHEATING — BRAKING HALVED', '#FF4A3A', 1.8); }
        R.hot = out.smoking;
        if (out.smoking) {
          p.warn('GLOVES OVERHEATING — BRAKING HALVED', 2);
          R.smokeT -= dt;
          if (R.smokeT <= 0 && G.fx) { R.smokeT = 0.08; G.fx.dust(r.pos, _up, '#9a9a9a', 2); }
        }
        const braking = out.brakeForce > FR.BRAKE_MAX * 0.5;
        if (braking !== R.braking) { R.braking = braking; p.a.setBase(braking ? 'fastRopeBrake' : 'fastRopeSlide', { fade: 0.2 }); }
        G.audio.loop('hwRopeSlide', { gain: 1, speed: sl.v, brake: out.brakeForce / FR.BRAKE_MAX });
      }
      this.place(p);
      // the camera: 4 m behind and above, swinging round with you
      G.rig.target.copy(R.feet); G.rig.heading = R.yaw; G.rig.moving = true;
      clearCamera(R.feet, FR.CAM.dist, dt);
      const b = body(p);
      b.chest.copy(R.feet).y += 1.3;
      const v = R.free ? R.free.v : sl.v;
      p.ui.info.rope = { speed: v, height: Math.max(0, R.toDeck), heat: sl.heat, hot: sl.heat > FR.HEAT_RED, smoking: R.out.smoking, brake: R.out.brakeForce / FR.BRAKE_MAX };
      p.ui.info.hint = R.limp ? 'YOU HAVE LOST YOUR GRIP' : 'W SLIDE · SHIFT BRAKE · A / D TURN ROUND THE ROPE';
    },
    /** Boots on the deck at v m/s: the grade, the landing, then on the roof (or down). */
    touchdown(p, v) {
      const R = p.hwRope;
      R.rope.removeRider(p.id);
      const pos = R.feet.clone();
      pos.y = tower().space.floorAt(pos.x, pos.y + 0.6, pos.z);
      const grade = G.phases.insertion.touchdown(p, v);
      const k = clamp(v / FR.GRADE.heavy, 0.3, 1.2);
      G.audio.sfx('hwRopeLand', { gain: 0.5 + 0.5 * k, rate: 1.1 - k * 0.25 });
      G.rig.addTrauma(grade === 'clean' ? 0.1 : grade === 'hard' ? 0.3 : 0.55);
      if (grade === 'downed' || R.limp) { goDownOutside(p, pos, R.yaw); return; }
      p.setState('hwRoof', { pos, yaw: R.yaw, land: grade, stagger: grade === 'heavy' ? FR.HEAVY_STAGGER : 0 });
      if (grade === 'hard') p.damage(FR.HARD_DMG, { reason: 'landing' });
      else if (grade === 'heavy') p.damage(FR.HEAVY_DMG, { reason: 'landing' });
    },
    frame(p) {
      const R = p.hwRope;
      p.c.root.position.copy(R.feet);
      _q2.setFromAxisAngle(_up, R.yaw);
      if (R.lean && !R.free) p.c.root.quaternion.copy(R.lean).multiply(_q2); else p.c.root.quaternion.copy(_q2);
    },
    onDamage(p, amount, info) {
      hurtOutside(p, amount, info);
      // shot to nothing on the rope: the hands open and you fall
      if (p.health <= 0 && !p.hwRope.limp) { p.hwRope.limp = true; G.audio.say('sq_medic'); }
    },
    exit(p) {
      const R = p.hwRope;
      if (R) R.rope.removeRider(p.id);
      G.audio.loop('hwRopeSlide', { gain: 0 });
      hide(p);
    }
  },

  // ------------------------------------------------ ROOF: on the roof of Halcyon Tower
  hwRoof: {
    enter(p, data = {}) {
      const sp = tower().space;
      if (!p.hwWalk || p.hwWalk.space !== sp) {
        p.hwWalk = new TowerWalker(sp);
        p.hwWalk.onStep = (run) => {
          const L = p.hwWalk.level, metal = L && L.floorSurface === 'metal';
          G.audio.sfx(metal ? 'footMetal' : 'footWet', { gain: run ? 0.8 : 0.5, rate: 0.9 + Math.random() * 0.2 });
          if (Math.random() < 0.4) G.audio.sfx('gear', { gain: 0.35 });
        };
      }
      const w = p.hwWalk;
      const cp = HW.checkpoints.roof;
      w.place(data.pos || _v.fromArray(cp.pos), data.yaw ?? cp.yaw);
      w.crouch = false; w.crouchK = 0;
      p.hwCrouch = false;
      p.setSpace(G.world.scene);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setBase(null); p.a.setLocomotion(0, false); p.a.setLook(0, 0);
      carry(p);
      p.hwLand = { t: 0 };
      if (data.land) {
        p.a.play('ropeLand', { fade: 0.05 });
        p.hwLand.t = FR.LAND_T;
        if (data.stagger) { p.hwLand.t += data.stagger; p.hwLand.stagger = data.stagger; }
      }
      const C = RF.CAM;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, pitch: C.pitch * DEG, fov: C.fov, side: C.side, bounds: null, autoCentre: true, blend: data.land ? 0.5 : 0,
        yaw: data.land ? G.rig.yaw : w.facing });
      G.rig.target.copy(w.pos);
      G.touch.setLayout('hwRoof');
      G.audio.setSpace('outside');
      tower().fleet.setRiding(null);
      const b = body(p);
      b.exposed = true; b.alive = true; b.onRope = false;
    },
    step(p, dt) {
      const w = p.hwWalk, L = p.hwLand;
      const landing = L.t > 0;
      if (landing) {
        L.t -= dt;
        // the heavy landing's stagger, after the knees have taken it
        if (L.stagger && L.t <= L.stagger) { p.a.play('flashedStagger', { fade: 0.1, speed: 2.5 / L.stagger }); L.stagger = 0; }
      }
      if (!landing && G.input.pressed('crouch')) p.hwCrouch = !p.hwCrouch;
      const mv = landing ? { x: 0, y: 0 } : G.input.axis('move');
      // the rotor wash: pushed outwards, and slower walking into it
      const fleet = tower().fleet;
      fleet.wash.at(_v.copy(w.pos).setY(w.pos.y + 1), _wash);
      if (_wash.k > 0) w.ext.addScaledVector(_wash.force, 1 / FR.MASS);
      _mv.set(w.vel.x, 0, w.vel.z);
      w.speedMult = _mv.lengthSq() > 0.01 ? fleet.wash.walkMult(w.pos, _mv.normalize()) : 1;
      w.step({ move: mv, run: !landing && G.input.held('run'), crouch: p.hwCrouch, strafe: false }, G.rig.yaw, dt);
      G.rig.target.copy(w.pos); G.rig.heading = w.facing; G.rig.moving = w.speed > 0.2;
      clearCamera(w.pos, RF.CAM.dist, dt);
      p.a.setLocomotion(w.speed, w.crouchK > 0.5);
      const b = body(p);
      b.chest.copy(w.pos).y += w.crouchK > 0.5 ? 0.9 : 1.3;
      b.still = w.speed < 0.2; b.running = !!w.running;
      if (G.phase === 'FASTROPE') p.ui.info.hint = 'ON THE DECK — CLEAR THE LANDING ZONE FOR THE NEXT RIDER';
    },
    frame(p) { placeUpright(p, p.hwWalk.pos, p.hwWalk.facing); },
    onDamage(p, amount, info) {
      hurtOutside(p, amount, info);
      if (p.health <= 0) goDownOutside(p, p.hwWalk.pos.clone(), p.hwWalk.facing);
      else if (info.weapon) {
        // a round travelling against the way you face came from in front
        const back = info.dir && _v.set(-Math.sin(p.hwWalk.facing), 0, -Math.cos(p.hwWalk.facing)).dot(info.dir) > 0;
        p.a.play(back ? 'hitReactBack' : 'hitReactFront', { fade: 0.05 });
      }
    },
    exit(p) { p.a.setLocomotion(0, false); hide(p); }
  },

  // ------------------------------------------------ DOWNED: in the open, bleeding out
  hwDowned: {
    enter(p, data = {}) {
      const again = G.time - (p.hwDownAt ?? -1e9) < PL.REPEAT_WINDOW;
      p.hwDownAt = G.time;
      p.hwDown = { t: 0, limit: again ? PL.DOWN_TIME_REPEAT : PL.DOWN_TIME, pos: (data.pos || new THREE.Vector3()).clone(), yaw: data.yaw || 0, heartT: 0, done: false };
      p.health = 0;
      p.setSpace(G.world.scene);
      p.a.enabled = true; p.a.stopAll(0.1); p.a.setWeapon(null); p.a.setLocomotion(0, false);
      p.a.setBase('downed', { fade: 0.25 });
      G.rig.setMode('follow', { space: null, dist: 3.2, up: 0.4, pitch: -38 * DEG, yaw: G.rig.yaw, fov: 60, side: 0, bounds: null, autoCentre: false, blend: 0.8 });
      G.rig.target.copy(p.hwDown.pos);
      G.touch.setLayout('lobby');
      G.audio.setMuffle(0.6);
      G.audio.say('sq_medic');
      G.mission.stats.downs++;
      if (G.gore && G.gore.setting !== 'off') G.gore.pool(p.hwDown.pos.x, p.hwDown.pos.z, p.hwDown.pos.y);
      const b = body(p);
      b.alive = false; b.exposed = false; b.onRope = false;
      G.bus.emit('player:down', { id: p.id, limit: p.hwDown.limit });
    },
    step(p, dt) {
      const dn = p.hwDown;
      if (dn.done) return;
      dn.t += dt;
      const lens = G.render.lens;
      lens.blur.value = 0.6 + 0.3 * Math.sin(G.time * 1.7);
      lens.red.value = 0.25;
      dn.heartT -= dt;
      if (dn.heartT <= 0) { dn.heartT = 1.1; G.audio.sfx('heartbeat', { gain: 0.6 }); }
      p.ui.info.downed = { left: Math.max(0, dn.limit - dn.t), limit: dn.limit };
      if (G.mode === 'solo') {
        p.prompt('action', 'Restart from the checkpoint');
        if (G.input.pressed('action')) { this.bleedOut(p); return; }
      }
      if (dn.t >= dn.limit) this.bleedOut(p);
    },
    bleedOut(p) {
      p.hwDown.done = true;
      G.mission.outPlayers.add(p.id);
      G.bus.emit('player:out', { id: p.id, reason: 'bledOut' });
      G.phases.onPlayerOut(p);
    },
    frame(p) { placeUpright(p, p.hwDown.pos, p.hwDown.yaw); },
    onDamage() { /* already down: nothing more to take */ },
    exit(p) {
      if (G.render) { G.render.lens.blur.value = 0; G.render.lens.red.value = 0; }
      G.audio.setMuffle(0);
      p.ui.info.downed = null;
      p.a.setBase(null, { fade: 0.2 });
      if (p.hwBody) p.hwBody.alive = true;
    }
  }
});
