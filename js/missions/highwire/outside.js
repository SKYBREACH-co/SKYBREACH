// Mission 2's exterior player states (third person, in the Tower Frame), registered with the shared player:
//  hwDoor     — FASTROPE: kneeling in Wraith 1's side door (slots 0 and 2 the left, 1 and 3 the right) through the run
//               in to the hover; when the crew chief's rope is out and the last rider is 3 m down it, F grabs it;
//  hwFastrope — on the rope: the slide (W eases the grip, Left Shift brakes, A / D turn round the rope), glove heat,
//               the 3 m spacing, the Recruit auto-brake; the body hangs from its hands at the rope point, so it swings
//               with the rope; touchdown is graded Clean, Hard (10), Heavy (30 and a 1.5 s stagger) or downed;
//  hwRoof     — on Halcyon Tower's roof: the tower walker with the rotor wash pushing and the wind at the parapet,
//               3.5 m over the shoulder; Mission 1's fight in third person (the walker is p.cc, rounds fly along the
//               crosshair's ray, aiming down the sights pulls the camera in over the right shoulder); F at a south
//               parapet anchor clips on to its rappel rope (facade.js);
//  hwNet      — off the helipad deck's rim into its safety net, and 2 s climbing back on;
//  hwFall     — over the BMU gap: 1.5 s of the fall in first person, then black and YOU FELL;
//  hwDowned   — down in the open: bleeding out (45 s, 20 s if downed again within a minute), heartbeat and blur.
// Hostiles see an operator in the open through p.hwBody (ai/hostiles.js); their rounds arrive through p.damage.
import * as THREE from 'three';
import { G } from '../../state.js';
import { CONFIG, ROLES } from '../../config.js';
import { registerStates } from '../../entities/player.js';
import { buildWeapon, buildShield } from '../../models/weapons.js';
import { clamp, damp, lerp, DEG } from '../../utils.js';
import { HW } from './config.js';
import { slideStep } from './physics/fastrope.js';
import { TowerWalker } from './physics/walker.js';
import { ropeSide } from './systems/insertion.js';
import { placeUpright, tower } from './states.js';
import { inPad } from './space.js';

const FR = HW.fastrope, RF = HW.roof, PL = CONFIG.player;
const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _ro = new THREE.Vector3(), _rd = new THREE.Vector3(), _hit = {};
const _wash = { k: 0, force: new THREE.Vector3(), dir: new THREE.Vector3() };
const _mv = new THREE.Vector3(), _wv = new THREE.Vector3(), _out = new THREE.Vector3();
const _still = { x: 0, y: 0 }, _edge = { push: 0, sound: 0 };
/** Mission 1's combat actions and the third-person clip each plays on the body. */
const ACTION_CLIP = { magCheck: 'magCheck', knife: 'knifeSlash', throw: 'throw', nvg: 'nvgFlip', takedown: 'takedownAttacker', choke: 'chokeTakedown', zip: 'zipTie' };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Distance (m) from a roof point to the parapet: the tower's chamfered square footprint. */
export function edgeDist(x, z) {
  const T = HW.tower, h = T.HALF;
  return Math.min(h - Math.abs(x), h - Math.abs(z), (2 * h - T.CHAMFER - Math.abs(x) - Math.abs(z)) / Math.SQRT2);
}

// ---------------------------------------------------------------- shared helpers
/** What hostiles see of p: in the open or not, alive, where the chest is (TF), on a rope, still, running. */
export function body(p) {
  if (!p.hwBody) p.hwBody = { id: p.id, player: p, exposed: false, alive: true, chest: new THREE.Vector3(), onRope: false, still: true, running: false };
  return p.hwBody;
}
export function hide(p) { if (p.hwBody) { p.hwBody.exposed = false; p.hwBody.onRope = false; } }

/** The rifle (or the Pointman's sidearm and shield) carried in third person, built once per player. */
export function carry(p) {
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
 * only), the raised shield (given the way you face), the red flash, a shake, blood on a hit. Returns what was taken;
 * the state decides what 0 health means.
 */
export function hurtOutside(p, amount, info = {}, facing = null) {
  let dmg = amount * (p.diff ? p.diff.damageTaken : 1);
  if (info.weapon && (info.part === 'chest' || info.part === 'belly')) dmg *= CONFIG.weapons.ARMOUR;
  // the Pointman's raised shield takes 70% off a frontal hit the shooter's roll has not already allowed for
  const cb = G.combat;
  if (facing !== null && info.weapon && info.dir && !info.shieldChecked && cb && cb.enabled && cb.shieldUp && !cb.busy &&
    -Math.sin(facing) * info.dir.x - Math.cos(facing) * info.dir.z < -0.3) dmg *= 0.3;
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
export function clearCamera(pivotFeet, want, dt) {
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
export function goDownOutside(p, pos, yaw) { p.setState('hwDowned', { pos, yaw }); }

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
      // the deck coming up too fast: say so while there is still rope to brake on
      const fast = !R.free && !R.limp && R.toDeck < 6 && v > FR.GRADE.clean && !G.input.held('run');
      p.ui.info.hint = R.limp ? 'YOU HAVE LOST YOUR GRIP' : fast ? 'TOO FAST FOR THE DECK — HOLD SHIFT TO BRAKE' : 'W SLIDE · SHIFT BRAKE · A / D TURN ROUND THE ROPE';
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
      if (!p.hwWalk || p.hwWalk.space !== sp) p.hwWalk = new TowerWalker(sp);
      const w = p.hwWalk;
      w.speeds = RF;
      w.onStep = (run) => {
        const L = w.level, metal = L && L.floorSurface === 'metal';
        G.audio.sfx(metal ? 'footMetal' : 'footWet', { gain: run ? 0.8 : 0.5, rate: 0.9 + Math.random() * 0.2 });
        if (Math.random() < 0.4) G.audio.sfx('gear', { gain: 0.35 });
      };
      const cp = HW.checkpoints.roof;
      // out of the bulkhead on to the roof, the walker carries on where it is; otherwise stood at a spot
      if (!data.keepWalker) {
        w.place(data.pos || _v.fromArray(cp.pos), data.yaw ?? cp.yaw);
        w.crouch = false; w.crouchK = 0;
        p.hwCrouch = false;
      } else w.facing = G.rig.yaw;
      w.lean = 0; w.speedMult = 1;
      // Mission 1's fight runs on the walker: it is this operator's controller while on the roof
      p.cc = w;
      p.setSpace(G.world.scene);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setBase(null); p.a.setLocomotion(0, false); p.a.setLook(0, 0);
      carry(p);
      p.hwAim = { cur: null, act: null, last: -99, shots: G.mission.stats.shots || 0, drift: new THREE.Vector3() };
      p.hwLand = { t: 0 };
      if (data.land) {
        p.a.play('ropeLand', { fade: 0.05 });
        p.hwLand.t = FR.LAND_T;
        if (data.stagger) { p.hwLand.t += data.stagger; p.hwLand.stagger = data.stagger; }
      }
      const C = RF.CAM;
      G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, pitch: data.pitch ?? C.pitch * DEG, fov: C.fov, side: C.side, bounds: null, autoCentre: true, blend: data.land || data.keepCamera ? 0.5 : 0,
        yaw: data.land || data.keepCamera ? G.rig.yaw : w.facing });
      G.rig.lookEnabled = true;
      G.rig.target.copy(w.pos);
      G.touch.setLayout('hwRoof');
      G.audio.setSpace('outside');
      tower().fleet.setRiding(null);
      const b = body(p);
      b.exposed = true; b.alive = true; b.onRope = false;
      if (G.combat) G.combat.setEnabled(true);
    },
    step(p, dt) {
      const w = p.hwWalk, L = p.hwLand, cb = G.combat, A = p.hwAim;
      const landing = L.t > 0;
      p.ui.info.hint = null;
      if (landing) {
        L.t -= dt;
        // the heavy landing's stagger, after the knees have taken it
        if (L.stagger && L.t <= L.stagger) { p.a.play('flashedStagger', { fade: 0.1, speed: 2.5 / L.stagger }); L.stagger = 0; }
      }
      // a takedown or a zip-tie holds you where it put you
      const held = landing || p.locked;
      if (!held && G.input.pressed('crouch')) p.hwCrouch = !p.hwCrouch;
      const mv = held ? _still : G.input.axis('move');
      // the rotor wash: pushed outwards, and slower walking into it
      const fleet = tower().fleet;
      fleet.wash.at(_v.copy(w.pos).setY(w.pos.y + 1), _wash);
      if (_wash.k > 0) w.ext.addScaledVector(_wash.force, 1 / FR.MASS);
      _mv.set(w.vel.x, 0, w.vel.z);
      w.speedMult = _mv.lengthSq() > 0.01 ? fleet.wash.walkMult(w.pos, _mv.normalize()) : 1;
      const edgeK = this.wind(p, w, dt);
      // fighting turns the body to the crosshair: aiming, firing, a reload or a throw, and for a moment after a shot
      const aiming = !!cb && !held && (cb.adsWanted || G.input.held('fire') || cb.busy || G.time - A.last < RF.AIM_HOLD);
      w.runBlock = Math.max(0, (w.runBlock || 0) - dt);
      w.step({ move: mv, run: !held && G.input.held('run') && w.runBlock <= 0, crouch: p.hwCrouch, strafe: aiming || p.locked }, G.rig.yaw, dt);
      // down the stair bulkhead: first person indoors, and the plant room (PLANT)
      if (w.link && w.link.from === 'roof' && w.link.kind === 'stairs') {
        p.setState('hwInside', { keepWalker: true, yaw: G.rig.yaw, pitch: -0.1, blend: 0.35 });
        G.phases.enterPlant(p);
        return;
      }
      // over an open edge: the BMU gap is a fatal fall, the helipad's rim drops you into its safety net
      const edge = this.overEdge(w);
      if (edge) {
        if (edge.kind === 'gap') p.setState('hwFall', { pos: w.pos.clone(), vel: _v.set(w.vel.x + w.push.x + w.drift.x, 0, w.vel.z + w.push.z + w.drift.z).addScaledVector(edge.out, HW.falls.OUT_V).clone(), yaw: G.rig.yaw });
        else p.setState('hwNet', { pos: w.pos.clone(), out: edge.out.clone(), yaw: w.facing });
        return;
      }
      // the fight (Mission 1's combat: takedowns and zip-ties take F before anything else)
      const took = cb && !landing ? cb.step(p, dt) : false;
      this.arms(p, aiming);
      // a rappel anchor on the south parapet within reach: F clips on (RAPPEL once the whole squad is on the ropes)
      if (!took && !held && G.phase === 'ROOF') {
        const a = G.phases.rappel.anchorNear(w.pos, p.id);
        if (a) {
          p.prompt('action', 'Clip on to the rappel anchor');
          if (G.input.pressed('action')) { p.setState('hwRappel', { anchor: a }); return; }
        }
      }
      // the camera: 3.5 m over the shoulder, pulled in close over the right shoulder while aiming down the sights
      const ads = cb ? cb.vm.ads : 0, C = RF.CAM, AC = RF.ADS_CAM, r = G.rig;
      r.up = lerp(C.up, RF.CROUCH_UP, w.crouchK) + (AC.up - C.up) * ads;
      r.side = lerp(C.side, AC.side, ads);
      r.fovTarget = lerp(C.fov, AC.fov, ads);
      r.target.copy(w.pos); r.heading = w.facing; r.moving = w.speed > 0.2 && !aiming;
      clearCamera(w.pos, lerp(C.dist, AC.dist, ads), dt);
      p.a.setLocomotion(w.speed, w.crouchK > 0.5);
      const b = body(p);
      b.chest.copy(w.pos).y += w.crouchK > 0.5 ? 0.9 : 1.3;
      b.still = w.speed < 0.2; b.running = !!w.running; b.crouch = w.crouchK > 0.5; b.yaw = w.facing;
      b.shield = !!(cb && cb.shieldUp && !cb.busy);
      // the edge's whistle, louder with each gust
      const storm = tower().storm;
      G.audio.loop('hwEdgeWind', { gain: edgeK.sound * (1 - storm.indoor), gust: storm.gust.k });
      if (G.phase === 'FASTROPE') p.ui.info.hint = 'ON THE DECK — CLEAR THE LANDING ZONE FOR THE NEXT RIDER';
      else if (edgeK.push > 0.05 && !p.hwCrouch && (storm.gust.phase === 'warn' || storm.gust.phase === 'peak')) p.ui.info.hint = 'GUST AT THE PARAPET — CROUCH (C) TO BRACE';
    },
    /**
     * Wind at height (New physics): within 3 m of the parapet the storm's drag (0.5 rho v^2 CdA, about 136 N at 18 m/s)
     * pushes an unbraced operator downwind at up to 0.6 m/s; crouching cuts it by 60%. Returns how strongly the
     * push applies here (0..1) and the edge whistle's level.
     */
    wind(p, w, dt) {
      const S = HW.storm, storm = tower().storm, A = p.hwAim, out = _edge;
      out.push = 0; out.sound = 0;
      const onRoof = w.level && w.level.id === 'roof' && !w.link;
      const d = onRoof ? edgeDist(w.pos.x, w.pos.z) : 99;
      if (onRoof) {
        out.push = clamp((S.PARAPET_ZONE - d) / RF.EDGE_FADE, 0, 1);
        out.sound = clamp(1 - d / RF.EDGE_SOUND, 0, 1);
      }
      storm.windAt(_v.copy(w.pos).setY(w.pos.y + 1), _wv);
      const v = _wv.length();
      // the push grows with the drag: full (PUSH_MAX) at the gusts' 18 m/s
      const k = out.push * storm.force(v) / storm.force(S.WIND_GUST) * (w.crouchK > 0.5 ? 1 - S.CROUCH_CUT : 1);
      const tx = v > 0.01 ? _wv.x / v * S.PUSH_MAX * k : 0, tz = v > 0.01 ? _wv.z / v * S.PUSH_MAX * k : 0;
      A.drift.x = damp(A.drift.x, tx, RF.PUSH_RATE, dt); A.drift.z = damp(A.drift.z, tz, RF.PUSH_RATE, dt);
      w.drift.copy(A.drift);
      return out;
    },
    /**
     * Going over an open edge: on the roof, the BMU gap (x = -21, z -3 to +3), where the parapet stops; on the pad, its
     * rim. Over means at the edge and moving outwards (walking, the wind, the rotor wash) faster than EDGE_V.
     * Returns { kind: 'gap' | 'net', out (unit, flat) } or null.
     */
    overEdge(w) {
      if (w.link || !w.level) return null;
      const vx = w.vel.x + w.push.x + w.drift.x, vz = w.vel.z + w.push.z + w.drift.z;
      const T = HW.tower, x = w.pos.x, z = w.pos.z;
      if (w.level.id === 'roof') {
        const g = T.BMU_GAP;
        if (x < g.x + RF.RADIUS + RF.GAP_EDGE && z > g.z[0] + RF.RADIUS && z < g.z[1] - RF.RADIUS && -vx > RF.EDGE_V) return { kind: 'gap', out: _out.set(-1, 0, 0) };
        return null;
      }
      if (w.level.id === 'pad' && !inPad(x, z, RF.RADIUS + RF.RIM)) {
        // outwards: away from the deck's centre
        const r = Math.hypot(x, z) || 1;
        _out.set(x / r, 0, z / r);
        if (vx * _out.x + vz * _out.z > RF.EDGE_V) return { kind: 'net', out: _out };
      }
      return null;
    },
    /**
     * The third-person body follows the fight: the weapon in hand (rifle, the sidearm, the Pointman's shield), the
     * aim pose and low ready, each action's clip, a kick and a muzzle flash at the barrel for every round.
     */
    arms(p, aiming) {
      const cb = G.combat, A = p.hwAim;
      if (!cb) return;
      const g = p.hwGuns, want = cb.shieldUp ? 'shield' : cb.cur === cb.sidearm || !g.primary ? 'pistol' : 'rifle';
      if (want !== A.cur) {
        A.cur = want;
        if (want === 'shield') p.a.setWeapon(g.sidearm, 'shield', g.shield);
        else if (want === 'pistol') p.a.setWeapon(g.sidearm, 'pistol');
        else p.a.setWeapon(g.primary, 'rifle');
      }
      const act = cb.action ? cb.action.type : cb.cook ? 'cook' : null;
      if (act !== A.act) {
        A.act = act;
        const clip = act === 'reload' ? (cb.action.empty ? 'reloadEmpty' : 'reloadTactical') : ACTION_CLIP[act];
        if (clip) p.a.play(clip, { fade: 0.1 });
      }
      const shots = G.mission.stats.shots || 0;
      if (shots > A.shots) {
        A.last = G.time;
        p.a.kick(0.5);
        body(p).firedAt = G.time;
        this.muzzle(p);
      }
      A.shots = shots;
      p.a.setAim(G.rig.pitch, aiming ? 1 : 0.3);
      p.a.setLowReady(!aiming);
    },
    /** The flash at the third-person weapon's muzzle (the round itself leaves along the crosshair's ray). */
    muzzle(p) {
      const wpn = p.a.weapon, s = wpn && wpn.userData.sockets && wpn.userData.sockets.muzzle;
      if (!s || !G.fx) return;
      wpn.updateMatrixWorld(true);
      const def = CONFIG.weapons[G.combat.cur];
      G.fx.muzzle(_v.copy(s.pos).applyMatrix4(wpn.matrixWorld), G.combat.aimDir(_d), 1, !!(def && def.suppressed));
    },
    frame(p) { placeUpright(p, p.hwWalk.pos, p.hwWalk.facing); },
    onDamage(p, amount, info) {
      hurtOutside(p, amount, info, p.hwWalk.facing);
      if (p.health <= 0) goDownOutside(p, p.hwWalk.pos.clone(), p.hwWalk.facing);
      else if (info.weapon) {
        // a round travelling against the way you face came from in front
        const back = info.dir && _v.set(-Math.sin(p.hwWalk.facing), 0, -Math.cos(p.hwWalk.facing)).dot(info.dir) > 0;
        p.a.play(back ? 'hitReactBack' : 'hitReactFront', { fade: 0.05 });
      }
    },
    exit(p) {
      p.a.setLocomotion(0, false); p.a.setAim(0, 0); p.a.setLowReady(false);
      if (G.combat) G.combat.setEnabled(false);
      G.audio.loop('hwEdgeWind', { gain: 0 });
      hide(p);
    }
  },

  // ------------------------------------------------ NET: off the helipad deck's rim into its safety net
  hwNet: {
    enter(p, data = {}) {
      const T = HW.tower, FL = HW.falls, out = data.out || _out.set(0, 0, 1);
      const from = (data.pos || new THREE.Vector3(0, T.PAD.y, 0)).clone();
      // the net 1.5 m wide round the rim at y +5.5; climbing back on a little inside the rim, facing the deck
      const net = from.clone().addScaledVector(out, FL.NET_IN); net.y = T.PAD.netY;
      const deck = from.clone();
      for (let i = 0; i < 20 && !inPad(deck.x, deck.z, FL.NET_DECK); i++) deck.addScaledVector(out, -0.1);
      deck.y = T.PAD.y;
      p.hwNet = { t: 0, from, net, deck, out: out.clone(), yaw: Math.atan2(out.x, out.z), pos: from.clone(), climbing: false };
      p.setSpace(G.world.scene);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0.05); p.a.setLocomotion(0, false); p.a.setAim(0, 0); p.a.setLowReady(true);
      p.a.setBase('netClimb', { fade: 0.08 });
      // from first person (the finale): the over-the-shoulder camera for the net, first person again on the deck
      if (G.rig.mode === 'first') {
        const C = RF.CAM;
        G.rig.setMode('follow', { space: null, dist: C.dist, up: C.up, pitch: C.pitch * DEG, fov: C.fov, side: C.side, bounds: null, autoCentre: false, blend: 0.4, yaw: G.rig.yaw });
        G.rig.lookEnabled = true;
        p.hwNet.first = true;
      }
      G.rig.autoCentre = false;
      G.touch.setLayout('lobby');
      G.audio.sfx('hwNetCatch', { pos: net.clone(), gain: 0.9 });
      G.rig.addTrauma(0.35);
      p.toast('CAUGHT BY THE SAFETY NET', '#FFC24A', 1.6);
      const b = body(p);
      b.exposed = true; b.alive = true; b.onRope = false; b.still = true; b.running = false; b.crouch = true;
      G.bus.emit('player:net', { id: p.id, pos: net.clone() });
    },
    step(p, dt) {
      const N = p.hwNet, FL = HW.falls;
      N.t += dt;
      if (N.t < FL.NET_DROP) {
        // over the rim and down: falling into the mesh
        const k = N.t / FL.NET_DROP;
        N.pos.lerpVectors(N.from, N.net, k);
        N.pos.y = N.from.y + (N.net.y - FL.NET_SAG - N.from.y) * k * k;
      } else {
        if (!N.climbing) { N.climbing = true; G.audio.sfx('gear', { gain: 0.6 }); G.audio.sfx('fabric', { gain: 0.5 }); }
        const k = clamp((N.t - FL.NET_DROP) / FL.NET_CLIMB, 0, 1);
        // the mesh springs back, then the pull up over the rim and a step on to the deck
        const sag = FL.NET_SAG * Math.exp(-k * 14) * Math.cos(k * 40);
        N.pos.lerpVectors(N.net, N.deck, smooth(0.3, 0.9, k));
        N.pos.y = lerp(N.net.y - sag, N.deck.y, smooth(0.2, 0.7, k));
        if (k >= 1) {
          const F = G.phases.finale;
          if (N.first && F && F.firstPerson) p.setState('hwInside', { pos: N.deck.clone(), yaw: G.rig.yaw, blend: 0.4 });
          else p.setState('hwRoof', { pos: N.deck.clone(), yaw: N.yaw, keepCamera: true, pitch: G.rig.pitch });
          return;
        }
      }
      const r = G.rig;
      r.target.copy(N.pos); r.heading = N.yaw; r.moving = false;
      clearCamera(N.pos, RF.CAM.dist, dt);
      body(p).chest.copy(N.pos).y += 0.8;
      p.ui.info.hint = 'IN THE SAFETY NET — CLIMBING BACK ON TO THE DECK';
    },
    frame(p) { placeUpright(p, p.hwNet.pos, p.hwNet.yaw); },
    onDamage(p, amount, info) {
      hurtOutside(p, amount, info);
      if (p.health <= 0) goDownOutside(p, p.hwNet.pos.clone(), p.hwNet.yaw);
    },
    exit(p) { p.a.setBase(null, { fade: 0.2 }); p.a.setLowReady(false); hide(p); }
  },

  // ------------------------------------------------ FALL: over the BMU gap (Gore additions: Falls)
  hwFall: {
    enter(p, data = {}) {
      const F = p.hwFall = { t: 0, pos: (data.pos || new THREE.Vector3()).clone(), vel: (data.vel || new THREE.Vector3()).clone(), yaw: data.yaw ?? G.rig.yaw,
        p0: clamp(G.rig.pitch, -0.6, 0.3), spin: Math.random() < 0.5 ? -1 : 1, black: false, done: false };
      p.hwFall.vel.y = Math.max(0, F.vel.y);
      p.c.root.visible = false;
      p.a.stopAll(0); p.a.setLocomotion(0, false);
      p.locked = false;
      const b = body(p);
      b.exposed = false; b.alive = false; b.onRope = false;
      // first person, falling away from the gap
      const r = G.rig;
      r.setMode('first', { space: null, yaw: F.yaw, pitch: F.p0, fov: 74, blend: 0 });
      r.lookEnabled = false;
      r.offsetLocal.set(0, 0, 0); r.bob.set(0, 0, 0);
      r.target.copy(F.pos).y += PL.EYE;
      r.addTrauma(0.5);
      G.touch.setLayout('lobby');
      G.audio.sfx('hwFallRush', { gain: 1 });
      G.audio.sfx('gear', { gain: 0.7 });
      G.mission.stats.falls = (G.mission.stats.falls || 0) + 1;
      G.bus.emit('player:fell', { id: p.id, pos: F.pos.clone() });
    },
    step(p, dt) {
      const F = p.hwFall, FL = HW.falls, r = G.rig;
      F.t += dt;
      if (F.t <= FL.VIEW) {
        F.vel.y -= HW.frame.GRAVITY * dt;
        F.pos.addScaledVector(F.vel, dt);
        r.target.copy(F.pos).y += PL.EYE;
        // a look straight down past your boots at the street, then tipping back as the tower's face goes up past you
        const a = smooth(0, FL.TUMBLE, F.t), b = smooth(FL.TUMBLE, FL.VIEW, F.t);
        r.pitch = lerp(lerp(F.p0, -72 * DEG, a), 38 * DEG, b);
        r.yaw = F.yaw + F.spin * 0.8 * Math.PI * b;
        r.rollTarget = F.spin * 0.45 * Math.sin(b * Math.PI);
        r.addTrauma(0.6 * dt);
      } else if (!F.black) {
        F.black = true;
        G.audio.setMuffle(1);
      }
      p.ui.info.fell = F.t > FL.VIEW;
      if (!F.done && F.t >= FL.VIEW + FL.BLACK) {
        F.done = true;
        G.mission.outPlayers.add(p.id);
        G.bus.emit('player:out', { id: p.id, reason: 'fell' });
        G.phases.onPlayerOut(p);
      }
    },
    frame() {},
    onDamage() { /* nothing more can happen to you */ },
    exit(p) {
      const r = G.rig;
      r.lookEnabled = true; r.rollTarget = 0;
      G.audio.setMuffle(0);
      p.ui.info.fell = false;
      if (p.hwBody) p.hwBody.alive = true;
    }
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
