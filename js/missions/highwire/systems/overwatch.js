// OVERWATCH: Wraith 1 circles Halcyon Tower twice with its left door open, and the squad takes the rooftop sentries
// with MR-12s. Here: the rounds in flight (physics/ballistics.js), the local player's rifle at the door (scope, sway,
// breath hold, bolt and reload, tagging), tracers, the sentries' fire at the helicopter and its hull, Hawk's calls,
// and the end of the phase (every sentry down, or the second lap flown).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { PART_GROUP, THROUGH } from '../../../combat.js';
import { clamp, lerp, DEG } from '../../../utils.js';
import { HW } from '../config.js';
import { Ballistics, impactSurface } from '../physics/ballistics.js';
import { roofSide } from '../ai/hostiles.js';
import { hwOn } from '../hwbus.js';
import { BAG } from '../models/kit.js';

const S = HW.sniper, HE = HW.heli, SE = HW.sentry;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _iv = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
const TAU = Math.PI * 2;

// Kneeling places along Wraith 1's left door, in the body frame (one per squad slot): eye position, leaning out
export const DOOR_SPOTS = [[-0.98, 1.36, -0.62], [-0.98, 1.36, 0.5], [-0.72, 1.48, -0.08], [-0.72, 1.48, 0.95]];
const DOOR_YAW = Math.PI / 2, YAW_RANGE = 82 * DEG, PITCH_LIMITS = [-62, 28];
/** This difficulty's help at the door (HW.sniper.ASSIST). */
export function sniperAssist() { return S.ASSIST[G.difficulty] || S.ASSIST.operator; }
/** The velocity a round fired from `heli` carries at this difficulty (null: none). */
export function inheritVel(heli, out = _iv) { const k = sniperAssist().inherit; return k && heli ? out.copy(heli.vel).multiplyScalar(k) : null; }

// ---------------------------------------------------------------- tracers
/** Short glowing streaks for rounds in flight (the sentries' fire at the helicopter, and your own round's trace). */
class Tracers {
  constructor(parent, n = 32) {
    this.n = n;
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(BAG.add(g), BAG.add(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    parent.add(this.mesh);
    this.items = [];
    this.i = 0;
  }
  /** A streak from a to b at speed m/s, `len` long, colour [r, g, b]. */
  add(a, b, speed, len, colour) {
    const dist = a.distanceTo(b);
    const it = this.items.length < this.n ? (this.items.push({}), this.items[this.items.length - 1]) : this.items[this.i++ % this.n];
    it.a = a.clone(); it.b = b.clone(); it.t = 0; it.dur = Math.max(0.03, dist / speed); it.len = len; it.c = colour; it.dist = dist;
  }
  step(dt) { for (const it of this.items) it.t += dt; }
  frame() {
    const P = this.pos, C = this.col;
    P.fill(0); C.fill(0);
    let k = 0;
    for (const it of this.items) {
      if (it.t > it.dur + 0.05 || k >= this.n) continue;
      const head = clamp(it.t / it.dur, 0, 1), tail = clamp((it.t / it.dur) - it.len / it.dist, 0, 1);
      _v.lerpVectors(it.a, it.b, head); _w.lerpVectors(it.a, it.b, tail);
      const f = it.t > it.dur ? 1 - (it.t - it.dur) / 0.05 : 1;
      P.set([_w.x, _w.y, _w.z, _v.x, _v.y, _v.z], k * 6);
      C.set([it.c[0] * f * 0.2, it.c[1] * f * 0.2, it.c[2] * f * 0.2, it.c[0] * f, it.c[1] * f, it.c[2] * f], k * 6);
      k++;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
  clear() { this.items.length = 0; this.i = 0; }
  dispose() { this.mesh.removeFromParent(); }
}

// ---------------------------------------------------------------- the local rifle
/** The local player's MR-12 at the door: scope, sway, breath, bolt, reload, the ballistic dot and tagging. */
export class Sniper {
  constructor(ow) {
    this.ow = ow; this.reset(); this.pred = {};
    // The shooter braces against the helicopter's roll and pitch: the view hangs from a mount that rides the door
    // and turns with the helicopter's heading only. The airframe's motion comes back through the sway formula at 0.6
    // (less on the easier difficulties), and the stabilised sight holds the world point under the reticle while the
    // mount moves (stabilise()).
    this.mount = new THREE.Object3D();
    this.mount.rotation.order = 'YXZ';
    this.mount.matrixAutoUpdate = true;
  }
  reset() {
    this.mag = S.MAG; this.spares = S.SPARE;
    this.next = 0; this.boltT = -1; this.reload = null;
    this.ads = 0; this.adsLatch = false; this.scoped = false;
    this.breath = { held: false, t: 0, recover: 0 };
    this.heart = { phase: 0, fastT: 0 };
    this.recoil = { p: 0, pv: 0, y: 0, yv: 0 };
    this.sway = { x: 0, y: 0 };
    this.t = Math.random() * 10;
    this.dot = null; this.range = 0;
    this.hit = null; this.stick = null;
    this.active = false;
  }
  get vm() { return G.combat ? G.combat.vm : null; }

  /** Kneel at the door of `heli` (spot index from the squad slot) and bring the rifle up. */
  enter(p, heli, spot) {
    this.heli = heli;
    this.eye = new THREE.Vector3(...DOOR_SPOTS[spot % DOOR_SPOTS.length]);
    this.active = true;
    p.c.root.visible = false;
    this.exposure = G.render ? G.render.r.toneMappingExposure : 1;
    this.updateMount();
    G.rig.setMode('first', { space: this.mount, yaw: DOOR_YAW, pitch: -14 * DEG, fov: G.settings.fov || CONFIG.camera.FP_FOV, blend: 0.6, pitchLimits: PITCH_LIMITS });
    G.rig.target.set(0, 0, 0); G.rig.offsetLocal.set(0, 0, 0); G.rig.bob.set(0, 0, 0);
    const vm = this.vm;
    if (vm) { vm.setLoadout('mr12', 'p9'); vm.equip('mr12'); vm.show(true); }
    G.touch.setLayout('sniper');
  }
  exit(p) {
    this.active = false;
    if (p) p.c.root.visible = true;
    const vm = this.vm;
    if (vm) { vm.show(false); vm.clear(); }
    G.rig.kickPitch = 0; G.rig.kickYaw = 0; G.rig.lookMult = 1;
    if (this.breath.held) G.audio.sfx('hwBreathOut', { gain: 0.6 });
    this.breath.held = false;
    if (G.render) { G.render.lens.pulse.value = 0; G.render.setExposure(this.exposure); }
  }

  /** The mount: at the door's eye point on the airframe, turned to the helicopter's heading (no roll, no pitch). */
  updateMount() {
    const body = this.heli.m.body, M = this.mount;
    body.updateWorldMatrix(true, false);
    M.position.copy(this.eye).applyMatrix4(body.matrixWorld);
    _n.set(0, 0, -1).transformDirection(body.matrixWorld);
    M.rotation.set(0, Math.atan2(-_n.x, -_n.z), 0);
    M.updateMatrixWorld(true);
  }

  /** Fixed step: input, breath, the bolt and the magazine, sway, and the trigger. */
  step(p, dt) {
    const inp = G.input, rig = G.rig;
    this.t += dt;
    this.stabilise(dt);
    // keep the view inside the door
    const dy = Math.atan2(Math.sin(rig.yaw - DOOR_YAW), Math.cos(rig.yaw - DOOR_YAW));
    rig.yaw = DOOR_YAW + clamp(dy, -YAW_RANGE, YAW_RANGE);
    // the scope: U held (or toggled in Settings); not while working the bolt's reload
    const want = G.settings.adsToggle ? (inp.pressed('ads') ? (this.adsLatch = !this.adsLatch) : this.adsLatch) : inp.held('ads');
    const canScope = !this.reload;
    const wasScoped = this.scoped;
    this.ads = clamp(this.ads + (want && canScope ? 1 : -1) * dt / CONFIG.weapons.mr12.adsTime, 0, 1);
    this.scoped = this.ads > 0.9;
    if (this.scoped && !wasScoped) G.audio.sfx('hwScopeIn', { gain: 0.6 });
    const A = sniperAssist();
    rig.lookMult = (this.scoped ? A.turn : 1) * (this.stick ? A.friction : 1);
    this.stepBreath(dt, inp);
    this.stepHeart(dt);
    // the bolt and the magazine
    if (this.boltT >= 0) {
      this.boltT += dt;
      const vm = this.vm, w = vm && vm.models.mr12;
      const k = this.boltT < 0.3 ? 0 : this.boltT < 0.62 ? (this.boltT - 0.3) / 0.32 : this.boltT < 0.95 ? 1 - (this.boltT - 0.62) / 0.33 : 0;
      if (w && w.userData.setBolt) w.userData.setBolt(clamp(k, 0, 1));
      if (this.boltT >= 0.3 && !this.boltSound) { this.boltSound = true; G.audio.sfx('hwBolt', { gain: 0.8 }); }
      if (this.boltT >= S.BOLT) { this.boltT = -1; this.boltSound = false; }
    }
    if (this.reload) {
      this.reload.t += dt;
      if (this.reload.t >= S.RELOAD) { this.mag = S.MAG; this.spares--; this.reload = null; }
    } else if (inp.pressed('reload') && this.mag < S.MAG && this.spares > 0) this.startReload();
    // sway (Formulas: Sniper scope sway), in degrees, then into the view as an offset
    this.stepSway(dt);
    // the trigger: one round per press, the bolt cycles itself
    if (inp.pressed('fire')) {
      if (this.reload || G.time < this.next) { /* still cycling */ } else if (this.mag > 0) this.shoot(p);
      else { G.audio.sfx('dryFire', { gain: 0.7 }); if (this.spares > 0) this.startReload(); }
    }
    if (inp.pressed('mark')) this.tag(p);
  }
  /**
   * The stabilised sight. The point the player was aiming at (along the sight line as last drawn, at the range under
   * the reticle) stays under the reticle when the mount moves on with the helicopter: the orbit's turn, its 8.5 m/s
   * and the heave no longer drag the aim off a target. Scoped, a sentry inside the difficulty's assist cone holds the
   * reticle a little (friction), and on Recruit and Operator it walks with him and drifts towards his chest.
   */
  stabilise(dt) {
    const M = this.mount, rig = G.rig, A = sniperAssist();
    _e.set(rig.pitch, rig.yaw, 0, 'YXZ');
    _d.set(0, 0, -1).applyEuler(_e).applyQuaternion(M.quaternion);
    const R = this.range > 3 ? this.range : S.LOCK_R;
    const pt = _p.copy(M.position).addScaledVector(_d, R);
    const tg = this.ads > 0.5 && !this.reload ? this.assistTarget(M.position, _d, A.cone * DEG) : null;
    if (tg) {
      const c = tg.chestAF(_t);
      if (this.stick && this.stick.h === tg) {
        if (A.follow) pt.addScaledVector(_n.subVectors(c, this.stick.last), A.follow);
        this.stick.last.copy(c);
      } else this.stick = { h: tg, last: c.clone() };
      if (A.pull) {
        _n.subVectors(c, M.position);
        const rc = _n.length();
        _n.multiplyScalar(R / (rc || 1)).add(M.position);
        pt.lerp(_n, 1 - Math.exp(-A.pull * dt));
      }
    } else this.stick = null;
    this.updateMount();
    _n.subVectors(pt, M.position).applyQuaternion(_q.copy(M.quaternion).invert());
    rig.yaw = Math.atan2(-_n.x, -_n.z);
    rig.pitch = clamp(Math.atan2(_n.y, Math.hypot(_n.x, _n.z)), PITCH_LIMITS[0] * DEG, PITCH_LIMITS[1] * DEG);
  }
  /** The live sentry nearest the sight line inside `cone` (radians), by his chest or his head, or null. */
  assistTarget(origin, dir, cone) {
    let best = null, bestA = cone;
    for (const h of G.hijackers) {
      if (h.role !== 'sentry' || !h.hostile || h.alive === false) continue;
      for (let i = 0; i < 2; i++) {
        _w.subVectors(i ? h.headAF(_t) : h.chestAF(_t), origin);
        const L = _w.length();
        if (L < 5 || L > S.DOT_RANGE) continue;
        const a = Math.acos(clamp(_w.dot(dir) / L, -1, 1));
        if (a < bestA) { bestA = a; best = h; }
      }
    }
    return best;
  }
  stepBreath(dt, inp) {
    const B = this.breath;
    if (B.recover > 0) { B.recover = Math.max(0, B.recover - dt); B.t = Math.max(0, B.t - dt * S.BREATH_MAX / S.RECOVER_T); return; }
    const hold = this.scoped && inp.held('run');
    if (hold && !B.held) { B.held = true; G.audio.sfx('hwBreathIn', { gain: 0.6 }); }
    if (B.held) {
      B.t += dt;
      if (!hold || B.t >= S.BREATH_MAX) {
        B.held = false;
        G.audio.sfx('hwBreathOut', { gain: 0.7 });
        if (B.t >= S.BREATH_MAX) B.recover = S.RECOVER_T;   // held to the limit: the shakes
        else B.t = Math.max(0, B.t);
      }
    } else B.t = Math.max(0, B.t - dt * 1.5);
  }
  /** Breath-hold factor on sway: 0.2 while held, 1.5 while recovering, 1 otherwise. */
  get breathMult() { return this.breath.held ? S.BREATH_MULT : this.breath.recover > 0 ? S.RECOVER_MULT : 1; }
  stepHeart(dt) {
    const H = this.heart;
    if (H.fastT > 0) H.fastT -= dt;
    const every = H.fastT > 0 ? S.HEART_FAST : S.HEART_EVERY;
    H.phase += dt / every;
    if (H.phase >= 1) { H.phase -= 1; if (H.fastT > 0 && this.scoped) G.audio.sfx('heartbeat', { gain: 0.35 }); }
  }
  /** 0.08 s bump at the start of each beat. */
  heartbeatPulse() { const s = this.heart.phase * (this.heart.fastT > 0 ? S.HEART_FAST : S.HEART_EVERY); return s < S.HEART_BUMP ? Math.sin(s / S.HEART_BUMP * Math.PI) : 0; }
  /** After a hit on the helicopter or a near miss: the heart races for 4 s. */
  startle() { this.heart.fastT = S.HEART_FAST_T; }
  stepSway(dt) {
    const h = this.heli, t = this.t;
    const heliRoll = ((h.roll || 0) - (h.bank || 0)) / DEG, heliPitch = (h.pitchSway || 0) / DEG;
    const A = sniperAssist(), hk = S.HELI_K * A.heli;
    const sx = heliRoll * hk + (S.BREATH_DEG * Math.sin(TAU * S.BREATH_HZ * t) + this.heartbeatPulse() * S.HEART_DEG) * A.sway;
    const sy = heliPitch * hk + S.BREATH_Y * Math.sin(TAU * S.BREATH_YHZ * t) * A.sway;
    const m = this.breathMult * lerp(0.5, 1, this.ads);
    this.sway.x = sx * m; this.sway.y = sy * m;
    // recoil: a spring that kicks the muzzle up and settles
    const R = this.recoil;
    R.pv += (-R.p * 120 - R.pv * 16) * dt; R.p += R.pv * dt;
    R.yv += (-R.y * 120 - R.yv * 16) * dt; R.y += R.yv * dt;
    G.rig.kickPitch = (this.sway.y * DEG) + R.p;
    G.rig.kickYaw = (this.sway.x * DEG) + R.y;
  }
  startReload() {
    if (this.reload || this.spares <= 0) return;
    this.reload = { t: 0 };
    this.adsLatch = false;
    const vm = this.vm;
    if (vm) vm.play(this.mag === 0 ? 'reloadEmpty' : 'reloadTac', S.RELOAD);
  }

  /** Where the eye is (world) and where the reticle points (world). */
  sight(origin, dir) {
    this.updateMount();
    origin.copy(this.mount.position);
    G.rig.lookDir(dir).applyQuaternion(this.mount.quaternion);
    return origin;
  }
  shoot(p) {
    const origin = this.sight(_v, _d);
    this.bend(origin, _d);
    const muzzle = _w.copy(origin).addScaledVector(_d, 0.6);
    this.mag--;
    this.next = G.time + S.BOLT;
    this.boltT = 0; this.boltSound = false;
    this.ow.fireRound(muzzle, _d, this.heli, p);
    G.audio.sfx('hwMR12', { gain: 1.0, rate: 0.97 + Math.random() * 0.06 });
    const vm = this.vm;
    if (vm && !this.scoped) vm.fire();
    G.fx.flashAt(muzzle, 1.2);
    const W = CONFIG.weapons.mr12;
    this.recoil.pv += W.recoilPitch * DEG * 9 * (this.scoped ? 0.8 : 1);
    this.recoil.yv += (Math.random() * 2 - 1) * W.recoilYaw * DEG * 9;
    G.rig.addTrauma(this.scoped ? 0.1 : 0.18);
    if (G.mission.stats) G.mission.stats.shots++;
    G.bus.emit('shot', { by: p.id, weapon: 'mr12' });
    if (this.mag === 0 && this.spares > 0) this.ow.after(S.BOLT * 0.8, () => { if (this.active && this.mag === 0) this.startReload(); });
  }
  /**
   * Recruit and Operator: a round fired with a sentry's head or chest within the difficulty's `bend` (degrees) of the
   * sight line goes to that point, the last of the sway forgiven. `dir` is turned in place.
   */
  bend(origin, dir) {
    const lim = sniperAssist().bend * DEG;
    if (!lim) return;
    let best = null, bestA = lim;
    for (const h of G.hijackers) {
      if (h.role !== 'sentry' || !h.hostile || h.alive === false) continue;
      for (let i = 0; i < 2; i++) {
        const pt = i ? h.headAF(_t) : h.chestAF(_t);
        _n.subVectors(pt, origin);
        const L = _n.length();
        const a = Math.acos(clamp(_n.dot(dir) / (L || 1), -1, 1));
        if (a < bestA) { bestA = a; best = (best || new THREE.Vector3()).copy(_n).multiplyScalar(1 / L); }
      }
    }
    if (best) dir.copy(best);
  }
  /** M: tag the sentry nearest the reticle (within 3 degrees); Hawk calls his side of the roof. */
  tag(p) {
    const origin = this.sight(_v, _d);
    let best = null, bestA = SE.TAG_CONE * DEG;
    for (const h of G.hijackers) {
      if (!h.hostile) continue;
      const head = h.headAF(_t);
      _n.subVectors(head, origin).normalize();
      const a = Math.acos(clamp(_n.dot(_d), -1, 1));
      if (a < bestA) { bestA = a; best = h; }
    }
    if (!best) return;
    const tags = G.mission.tags;
    if (tags.has(best.id)) return;
    tags.set(best.id, { by: p.id, t: G.time });
    G.audio.sfx('uiMove', { gain: 0.5 });
    G.bus.emit('tag', { id: best.id, by: p.id });
    this.ow.hawkSay('hw_hawk_spot_' + roofSide(best.pos));
  }

  /** Per frame: the view model and the FOV; the scope's numbers for the HUD. */
  frame(p, realDt) {
    const vm = this.vm, rig = G.rig;
    this.updateMount();
    const base = G.settings.fov || CONFIG.camera.FP_FOV;
    if (vm) {
      const showVM = !this.scoped && !G.cinematic;
      if (vm.visible !== showVM) vm.show(showVM);
      if (showVM) vm.frame(realDt, { ads: this.ads > 0.05 && !this.reload, adsTime: CONFIG.weapons.mr12.adsTime, speed: 0, running: false, crouch: true, stepPhase: 0, yaw: rig.yaw, pitch: rig.pitch, vx: 0, vz: 0 });
    }
    if (this.scoped) { rig.fov = rig.fovTarget = S.FOV; } else rig.fovTarget = lerp(base, base * 0.8, this.ads);
    if (G.render) G.render.setExposure(this.exposure * (this.scoped ? S.SCOPE_EXPOSURE : 1));
    // the range under the reticle, and (Recruit and Operator) where a round fired now would land
    this.frameCount = (this.frameCount || 0) + 1;
    if (this.scoped && this.frameCount % 2 === 0) this.updateDot();
    if (!this.scoped) { this.dot = null; if (this.frameCount % 4 === 0) this.range = this.rangeUnder(this.sight(_v, _d), _d); }
    const info = p.ui.info;
    const storm = G.world.tower.storm, cam = rig.camera;
    const wind = storm.windAt(cam.position, _w);
    _n.copy(wind).applyQuaternion(_q.copy(cam.quaternion).invert());
    info.scope = {
      on: this.scoped, ads: this.ads, sway: this.sway, range: this.range, dot: this.dot,
      wind: { ang: Math.atan2(_n.x, -_n.z), speed: wind.length() },
      breath: this.breath.held ? 1 - this.breath.t / S.BREATH_MAX : this.breath.recover > 0 ? 0 : 1 - this.breath.t / S.BREATH_MAX, recovering: this.breath.recover > 0,
      mag: this.mag, magSize: S.MAG, spares: this.spares, reload: this.reload ? this.reload.t / S.RELOAD : 0, bolt: this.boltT >= 0 ? this.boltT / S.BOLT : 0,
      hit: this.hit, lock: !!this.stick
    };
    if (G.render) G.render.lens.pulse.value = this.heart.fastT > 0 ? 0.25 * this.heartbeatPulse() : 0;
  }
  /** The range to what is under the reticle (the tower, or a body within 0.6 m of the line); 0 for open sky. */
  rangeUnder(origin, dir) {
    const env = G.world.tower.space.raycast(origin, dir, S.DOT_RANGE, _hit, { skipGlass: true });
    let R = env ? env.t : 0;
    for (const h of G.hijackers) {
      if (!h.alive) continue;
      const c = h.chestAF(_t), rel = _n.subVectors(c, origin), along = rel.dot(dir);
      if (along > 0 && (!R || along < R) && rel.addScaledVector(dir, -along).length() < 0.6) R = along;
    }
    return R;
  }
  updateDot() {
    const origin = this.sight(_v, _d);
    const B = this.ow.ballistics;
    const R = this.range = this.rangeUnder(origin, _d);
    if (!R || G.difficulty === 'tierOne') { this.dot = null; return; }
    const pt = B.pointAtRange(origin, _d, inheritVel(this.heli), R, this.pred);
    if (!pt) { this.dot = null; return; }
    // the predicted point on screen, as an offset from the reticle's centre in screen fractions
    const cam = G.rig.camera;
    _t.copy(pt).project(cam);
    this.dot = { x: _t.x * 0.5, y: -_t.y * 0.5 };
  }
}

// ---------------------------------------------------------------- the phase's system
export class Overwatch {
  constructor(mission) {
    this.mission = mission;
    this.w = mission.w;
    this.ballistics = new Ballistics(this.w.space, this.w.storm, () => G.hijackers);
    this.tracers = new Tracers(this.w.root);
    this.sniper = new Sniper(this);
    this.timers = [];
    this.active = false;
    this.hawkAt = -99; this.goodAt = -99;
    hwOn('heli:lap', (d) => { if (this.active && d.id === 'wraith1') { this.laps = d.laps; if (d.laps >= HE.ORBIT.laps) this.finish('laps'); } });
    hwOn('hijacker:down', (d) => this.onDown(d));
  }
  /** The phase begins: two laps from here; the rifle's magazine and spares full. */
  start() {
    this.active = true; this.laps = 0; this.ending = false;
    this.sniper.reset();
    this.ballistics.clear(); this.tracers.clear();
    this.timers.length = 0;
  }
  stop() { this.active = false; this.ballistics.clear(); this.timers.length = 0; }
  after(s, fn) { this.timers.push({ left: s, fn }); }

  // ---------------------------------------------------------------- rounds
  /** An MR-12 round from the door: real projectile, the helicopter's velocity carried with it (Tier One; see ASSIST). */
  fireRound(origin, dir, heli, p) {
    const self = this;
    const pr = this.ballistics.fire(origin, dir, inheritVel(heli), {
      by: p.id, weapon: 'mr12', damage: S.DAMAGE, head: CONFIG.weapons.mr12.head,
      onHit(r, tg, point, d) { self.onRoundHit(r, tg, point, d, p); },
      onImpact(r, point, normal, surface, d) { self.onRoundImpact(r, point, normal, surface, d); },
      onExpire(r) { self.trace(r, r.pos); }
    });
    return pr;
  }
  /** The faint trace of your own round, drawn when it lands. */
  trace(r, end) { this.tracers.add(r.start, end, S.V0 * 0.9, 18, [0.5, 0.55, 0.6]); }
  /** A round into a body: one HitInfo for the victim, gore, sound and scoring (as Mission 1's combat builds it). */
  onRoundHit(r, tg, point, dir, p) {
    const v = tg.target, hb = tg.hb;
    const ab = _v.subVectors(hb.wb, hb.wa), L2 = ab.lengthSq() || 1;
    const k = clamp(_n.subVectors(point, hb.wa).dot(ab) / L2, 0, 1);
    const normal = _n.copy(point).sub(_t.copy(hb.wa).addScaledVector(ab, k)).normalize().clone();
    const grp = PART_GROUP[hb.part] || 'chest';
    const mult = grp === 'head' ? r.head : CONFIG.weapons.PART_MULT[grp];
    const h = { victim: v, part: hb.part, seg: hb.seg, point, normal, dir, damage: r.damage * mult, weapon: 'mr12',
      distance: r.start.distanceTo(point), lethal: false, throughAndThrough: THROUGH.has(hb.part), by: r.by, headGib: false };
    h.raw = h.damage;
    const wasAlive = v.alive !== false;
    if (v.takeHit) v.takeHit(h);
    G.bus.emit('hit', h);
    if (G.mission.stats) { G.mission.stats.hits++; if (hb.part === 'head') G.mission.stats.headshots++; }
    if (wasAlive) this.sniper.hit = { t: G.realTime, kill: h.lethal, head: hb.part === 'head' };
    if (h.lethal) G.audio.sfx('score', { gain: 0.5 });
    this.trace(r, point);
    // the others on the roof notice a man going down near them only if they see it (their own sight checks)
    this.nearMiss(point, v);
  }
  onRoundImpact(r, point, normal, surface, dir) {
    G.fx.impact(point, normal, impactSurface(surface), dir, { gain: 0.9 });
    this.trace(r, point);
    this.nearMiss(point, null);
  }
  /** Formulas: a round landing within 4 m of a sentry makes him suspicious, within 2 m raises the alarm. */
  nearMiss(point, except) {
    for (const h of G.hijackers) {
      if (h === except || !h.hostile || !h.brain || !h.brain.onNearMiss) continue;
      const d = Math.hypot(point.x - h.pos.x, point.y - (h.pos.y + 1.0), point.z - h.pos.z);
      if (d <= S.NEAR_SUSPICIOUS) h.brain.onNearMiss(d, point);
    }
  }
  onDown(d) {
    const h = G.hijackers.find((x) => x.id === d.id);
    // once each: a man dropped by a leg wound and finished later is one sentry
    if (!h || h.role !== 'sentry' || h.counted) return;
    h.counted = true;
    const st = G.mission.stats;
    st.sentries++;
    if (d.headshot) st.sentryHeads++;
    G.phases.addScore(HW.scoring.sentry, 'SENTRY DOWN');
    if (d.headshot) G.phases.addScore(HW.scoring.sentryHead, 'HEADSHOT');
    G.mission.tags.delete(d.id);
    if (G.time - this.goodAt > SE.HAWK_GOOD_GAP) { this.goodAt = G.time; this.hawkSay('hw_hawk_good', 0.6); }
  }
  hawkSay(id, delay = 0) {
    if (G.time - this.hawkAt < 1.2) return;
    this.hawkAt = G.time;
    if (delay) this.after(delay, () => G.audio.say(id)); else G.audio.say(id);
  }

  // ---------------------------------------------------------------- the sentries' fire at Wraith 1
  /** A round from a sentry at the helicopter (ai/hostiles.js decides hit or miss): tracer, hull, near misses. */
  onHeliFire(h, muzzle, dir, hit, heli) {
    const d = muzzle.distanceTo(heli.pos);
    const end = _v.copy(muzzle).addScaledVector(dir, hit ? d : d + 40);
    this.tracers.add(muzzle, end, HW.sentry.TRACER_SPEED, 9, [1.0, 0.55, 0.25]);
    const cam = G.rig.camera.position;
    if (hit) {
      const hull = G.mission.highwire;
      hull.wraith1Hull = Math.max(0, hull.wraith1Hull - HE.HIT_COST * sniperAssist().hull);
      this.after(d / HW.sentry.TRACER_SPEED, () => {
        G.audio.sfx('hwHullHit', { pos: heli.pos.clone().add(_t.set(Math.random() - 0.5, 1.2, Math.random() - 0.5)), gain: 0.9, rate: 0.9 + Math.random() * 0.2, ref: 3 });
        if (G.fx) G.fx.impact(end.clone(), dir.clone().negate(), 'steel', dir.clone(), { quiet: true, noHole: true });
        if (this.ridingWraith1()) { G.rig.addTrauma(0.06); this.sniper.startle(); }
      });
      G.bus.emit('heli:hit', { id: 'wraith1', hull: hull.wraith1Hull, by: h.id });
      if (hull.wraith1Hull <= 0 && G.phases.fail) G.phases.fail('wraith');
    } else if (this.ridingWraith1()) {
      // a crack if it passes close to the door
      _w.subVectors(cam, muzzle);
      const along = _w.dot(dir), miss = _w.addScaledVector(dir, -along).length();
      if (along > 0 && miss < 6) this.after(along / HW.sentry.TRACER_SPEED, () => { G.audio.sfx('hwSnap', { gain: 0.8, rate: 0.9 + Math.random() * 0.2 }); this.sniper.startle(); });
    }
  }
  ridingWraith1() { const f = this.w.fleet; return f.riding === f.w1; }

  // ---------------------------------------------------------------- per step and frame
  step(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.left -= dt; if (t.left <= 0) { this.timers.splice(i, 1); t.fn(); } }
    this.ballistics.step(dt);
    this.tracers.step(dt);
    if (!this.active || this.ending) return;
    // every sentry down (dead, or out of the fight): the phase ends a moment later
    const left = G.hijackers.filter((h) => h.role === 'sentry' && h.hostile).length;
    if (left === 0 && G.hijackers.some((h) => h.role === 'sentry')) this.finish('clear');
  }
  frame() { this.tracers.frame(); }
  finish(why) {
    if (this.ending || !this.active) return;
    this.ending = true;
    this.after(why === 'clear' ? 1.6 : 0.2, () => { this.active = false; if (G.phases.endOverwatch) G.phases.endOverwatch(why); });
  }
  dispose() { this.tracers.dispose(); this.ballistics.clear(); }
}

// ---------------------------------------------------------------- Hawk on call (Gameplay: Hawk)
/**
 * "Overwatch, take the shot" (the comms wheel's "Follow me" in this mission): 2.0 s after the call Hawk kills the
 * hostile a player last tagged, if Wraith 2 has a line to him that passes only through the tower's exterior glass and
 * no civilian is within 1 m of it. Then 25 s before he can take another. His round leaves its hole in the curtain wall.
 */
export class HawkCall {
  constructor(ow) {
    this.ow = ow;
    this.reset();
    hwOn('comms', (d) => { if (d.id === 'overwatch') this.call(d.by, d.local); });
    hwOn('mission:reset', () => this.reset());
  }
  reset() { this.readyAt = 0; this.pending = null; this.shotAt = -99; }
  get w() { return this.ow.w; }
  /** 0..1: how far through the cooldown (1: ready). */
  get ready() { return clamp(1 - (this.readyAt - G.time) / HW.hawk.COOLDOWN, 0, 1); }
  /** A player's call (the host resolves it; a client's call reaches the host as a comms event). */
  call(by, local) {
    if (G.mode === 'client') return;
    const say = (t) => { if (G.hud && (local || G.mode === 'solo')) G.hud.toast('HAWK: ' + t, '#56D8FF', 2.2); };
    if (this.pending) { say('STAND BY'); return; }
    if (G.time < this.readyAt) { say('RELOADING — ' + Math.ceil(this.readyAt - G.time) + ' S'); return; }
    // the finale: once the Corsair is climbing away, Hawk takes its tail rotor (no tag needed, one round)
    const F = G.phases && G.phases.finale;
    if (F && F.rotorShot()) {
      this.pending = { rotor: true, at: G.time + HW.hawk.DELAY, by };
      G.audio.say('hw_hawk_rotor', { priority: true });
      say('TAKING THE TAIL ROTOR');
      return;
    }
    const h = this.target();
    if (!h) { say('NO TAGGED TARGET'); return; }
    this.pending = { id: h.id, at: G.time + HW.hawk.DELAY, by };
    say('ON IT');
  }
  /** The hostile tagged most recently, still in the fight. */
  target() {
    let best = null, bt = -Infinity;
    for (const [id, tg] of G.mission.tags) {
      if (tg.until !== undefined && tg.until < G.time) continue;
      const h = G.hijackers.find((x) => x.id === id);
      if (!h || !h.hostile) continue;
      const t = tg.t ?? (tg.until ?? 0);
      if (t > bt) { bt = t; best = h; }
    }
    return best;
  }
  /** Hawk's muzzle: Wraith 2's left door. */
  muzzle(out) {
    const g = this.w.fleet.w2.m.group;
    g.updateMatrixWorld(true);
    return out.set(-1.0, 1.3, 0).applyMatrix4(g.matrixWorld);
  }
  /**
   * The line from Wraith 2 to a point: clear if everything it meets on the way is the tower's exterior glass (the
   * laminated curtain wall). Returns the panes it crosses, or null when anything else is in the way.
   */
  lineTo(from, to) {
    const sp = this.w.space, panes = [];
    const dir = _d.subVectors(to, from), L = dir.length();
    dir.multiplyScalar(1 / L);
    let s = 0;
    const ro = _w.copy(from);
    for (let n = 0; n < 6; n++) {
      const env = sp.raycast(ro, dir, L - s - 0.05, _hit);
      if (!env) return panes;
      if (!env.pane || env.pane.kind !== 'lam') return null;
      panes.push({ pane: env.pane, point: env.point.clone() });
      s += env.t + 0.02;
      ro.copy(from).addScaledVector(dir, s);
    }
    return null;
  }
  /** Any guest (or Marsh) within 1 m of the line? */
  civilianOnLine(a, b) {
    const list = G.passengers && G.passengers.targets ? G.passengers.targets().slice() : [];
    for (const c of G.crew) if (c.civilian && c.hittable !== false) list.push(c);
    const ab = _n.subVectors(b, a), L2 = ab.lengthSq() || 1;
    for (const t of list) {
      if (!t.pos || t.alive === false) continue;
      const c = _t.set(t.pos.x, t.pos.y + (t.low ? 0.4 : 0.8), t.pos.z);
      const k = clamp(_v.subVectors(c, a).dot(ab) / L2, 0, 1);
      if (_v.copy(a).addScaledVector(ab, k).distanceTo(c) < HW.hawk.CIVILIAN_CLEAR) return true;
    }
    return false;
  }
  step() {
    const P = this.pending;
    if (!P || G.time < P.at) return;
    this.pending = null;
    const say = (t) => { if (G.hud) G.hud.toast('HAWK: ' + t, '#56D8FF', 2.2); };
    if (P.rotor) {
      const F = G.phases.finale;
      if (!F.rotorShot()) { say('NO SHOT — SHE\'S ALREADY DOWN'); return; }
      const from = this.muzzle(new THREE.Vector3()), to = F.rotor.centre(new THREE.Vector3());
      G.audio.sfx('hwMR12', { pos: from.clone(), gain: 0.7, ref: 30 });
      this.ow.tracers.add(from, to, S.V0 * 0.9, 18, [0.5, 0.55, 0.6]);
      this.readyAt = G.time + HW.hawk.COOLDOWN;
      this.shotAt = G.time;
      G.bus.emit('overwatch:shot', { target: 'rotor', by: P.by, hawk: true });
      F.destroyRotor('hawk', 'hawk');
      G.audio.say('hw_hawk_hit', { priority: true });
      return;
    }
    const h = G.hijackers.find((x) => x.id === P.id);
    if (!h || !h.hostile) { say('TARGET\'S ALREADY DOWN'); return; }
    const from = this.muzzle(new THREE.Vector3());
    const head = h.headAF(new THREE.Vector3());
    const panes = this.lineTo(from, head);
    if (!panes) { say('NO LINE OF SIGHT'); return; }
    if (this.civilianOnLine(from, head)) { say('NO SHOT — CIVILIANS IN THE LINE'); return; }
    this.fire(h, from, head, panes, P.by);
  }
  fire(h, from, head, panes, by) {
    const dir = _d.subVectors(head, from).normalize().clone();
    const gl = this.w.space.glass;
    for (const x of panes) if (gl) gl.crack(x.pane, x.point, dir, 'hawk');
    G.audio.sfx('hwMR12', { pos: from.clone(), gain: 0.7, ref: 30 });
    G.audio.sfx('hwSnap', { pos: head.clone(), gain: 0.8 });
    this.ow.tracers.add(from, head, S.V0 * 0.9, 18, [0.5, 0.55, 0.6]);
    const hit = { victim: h, part: 'head', seg: 'head', point: head.clone(), normal: dir.clone().negate(), dir, damage: Math.max(S.DAMAGE * CONFIG.weapons.mr12.head, h.health + 1),
      weapon: 'mr12', distance: from.distanceTo(head), lethal: false, throughAndThrough: true, by: 'hawk', headGib: true };
    hit.raw = hit.damage;
    h.takeHit(hit);
    G.bus.emit('hit', hit);
    G.mission.tags.delete(h.id);
    this.readyAt = G.time + HW.hawk.COOLDOWN;
    this.shotAt = G.time;
    G.bus.emit('overwatch:shot', { target: h.id, by, hawk: true });
    if (G.hud) G.hud.toast('HAWK: TARGET DOWN', '#56D8FF', 2);
  }
}
