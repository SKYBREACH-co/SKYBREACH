// The local operator's fight in the cabin: loadout and magazines, hip and ADS fire with spread, bloom and a
// spring-recovered recoil pattern, aim assist (friction, magnetism, snap), the knife, flashbangs (cook, throw, bounce,
// blind and deafen), lethal and arrest takedowns, zip-ties, shouts, NVG, marking, the med-kit, and taking damage
// (armour, downed, bleed-out). Every round builds one HitInfo that the victim, gore, sound and scoring all read.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG, ROLES } from './config.js';
import { raycastCabin, raycastTargets, cabinLOS } from './physics/collision.js';
import { buildFlashbang } from './models/weapons.js';
import { ViewModel } from './viewmodel.js';
import { clamp, lerp, DEG, wrapAngle } from './utils.js';
import { Drones } from './entities/drone.js';
import { FP_STATES } from './entities/player.js';

const W = CONFIG.weapons, PL = CONFIG.player, CAM = CONFIG.camera, AI = CONFIG.ai, CB = CONFIG.cabin;
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _w2 = new THREE.Vector3();
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _t = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
const _fo = new THREE.Vector3(), _fd = new THREE.Vector3(), _fp = new THREE.Vector3(), _fv = new THREE.Vector3(), _fe = new THREE.Euler(), _fq = new THREE.Quaternion(), _aa = { yaw: 0, pitch: 0 };
export const PART_GROUP = { head: 'head', neck: 'neck', chest: 'chest', belly: 'belly', upperArmL: 'arm', upperArmR: 'arm', foreArmL: 'arm', foreArmR: 'arm',
  thighL: 'leg', thighR: 'leg', shinL: 'leg', shinR: 'leg' };
export const THROUGH = new Set(['head', 'neck', 'chest']);

/** Every character a round can hit: hijackers, passenger rigs, crew (players never take friendly fire). */
function targets() {
  const list = G.hijackers.slice();
  if (G.passengers && G.passengers.targets) for (const t of G.passengers.targets()) list.push(t);
  for (const c of G.crew) if (c.c && c.takeHit) list.push(c);
  return list;
}

export class Combat {
  constructor(render) {
    this.vm = new ViewModel(render);
    this.vm.onEvent = (name) => this.onVMEvent(name);
    this.guns = {};
    this.cur = null; this.primary = null; this.sidearm = null;
    this.flashbangs = 0; this.medkits = 0;
    this.kick = { p: 0, pv: 0, y: 0, yv: 0 };
    this.aimSway = { p: 0, y: 0 };   // extra aim drift (radians) a mission adds on top of the recoil (Mission 2's suppression)
    this.action = null;           // { type, t, dur, ... } while busy
    this.cook = null;             // flashbang being cooked
    this.nades = [];              // live flashbangs
    this.fHold = null;            // takedown press-and-hold
    this.blind = 0; this.blindMax = 1;
    this.adsLatch = false; this.adsWanted = false;
    this.assist = { friction: 1, losT: 0, los: new Map(), snap: null };
    this.lastHit = 0;
    this.enabled = false;
    this.downed = null;           // { t, limit }
    this.lastDownAt = -1e9;
    this.heartT = 0;
    this.magInfo = null;
    // pooled third-person flashbang meshes
    this.nadeMeshes = [buildFlashbang(), buildFlashbang()];
    for (const m of this.nadeMeshes) { m.visible = false; G.world.airliner.group.add(m); }
    G.bus.on('mission:reset', () => this.reset());
  }

  // ---------------------------------------------------------------- loadout
  /** Arm the local operator for the cabin: role kit, full magazines, two spares per weapon. */
  setup(p) {
    const R = ROLES[p.role] || ROLES.breacher;
    this.primary = R.primary; this.sidearm = R.sidearm;
    this.guns = {};
    for (const id of new Set([R.primary === 'shield' ? 'p9' : R.primary, R.sidearm])) {
      const d = W[id];
      this.guns[id] = { id, def: d, mag: d.mag, spares: Array(d.spare).fill(d.mag), next: 0, bloom: 0 };
    }
    this.flashbangs = R.flashbangs; this.medkits = R.medkits;
    this.shieldUp = R.primary === 'shield';
    this.vm.setLoadout(R.primary, R.sidearm);
    this.cur = R.primary === 'shield' ? 'p9' : R.primary;
    this.vm.equip(this.cur, this.shieldUp);
    this.action = null; this.cook = null; this.fHold = null;
    this.kick.p = this.kick.y = this.kick.pv = this.kick.yv = 0;
    this.armedFor = p.id;
  }
  get gun() { return this.guns[this.cur]; }
  get busy() { return !!this.action || !!this.cook; }

  /** Turn the first-person fight on (interior) or off (exterior, cutscenes). */
  setEnabled(on) {
    if (this.enabled === on) return;
    this.enabled = on;
    this.vm.show(on && !this.downed);
    if (!on) {
      this.vm.clear(); this.action = null; this.cook = null; this.fHold = null;
      if (G.rig) { G.rig.kickPitch = 0; G.rig.kickYaw = 0; G.rig.lookMult = 1; }
      this.setNVG(false);
    }
  }

  reset() {
    for (const n of this.nades) n.mesh.visible = false;
    this.nades.length = 0;
    this.downed = null; this.lastDownAt = -1e9; this.blind = 0;
    if (G.render) { G.render.lens.flash.value = 0; G.render.lens.blur.value = 0; }
    this.setEnabled(false);
    if (G.local) this.setup(G.local);
  }

  // ---------------------------------------------------------------- per step (from the interior state)
  /** Returns true when it consumed the context action (F) this step. */
  step(p, dt) {
    if (!this.enabled) return false;
    if (this.armedFor !== p.id) this.setup(p);
    const inp = G.input, rig = G.rig, cc = p.cc;
    this.stepRecoil(dt);
    this.stepNades(dt);
    this.stepBlind(dt);
    if (this.downed) { this.stepDowned(p, dt); return true; }
    const g = this.gun;
    if (g) g.bloom = Math.max(0, g.bloom - g.def.bloomDecay * dt);
    // busy actions run their own clocks
    if (this.action) this.stepAction(p, dt);
    // ADS (hold or toggle), cancelled by running
    const adsPressed = inp.pressed('ads');
    if (G.settings.adsToggle) { if (adsPressed) this.adsLatch = !this.adsLatch; this.adsWanted = this.adsLatch; } else this.adsWanted = inp.held('ads');
    if (cc.running) { this.adsWanted = false; this.adsLatch = false; }
    if (adsPressed) this.trySnap(p);
    // aim assist and look speed
    this.stepAssist(p, dt);
    const adsK = this.vm.ads;
    rig.lookMult = lerp(1, CAM.ADS_MULT, adsK) * this.assist.friction * (G.settings.adsSens && adsK > 0.5 ? G.settings.adsSens : 1);
    // weapon switching
    if (!this.busy) {
      if (inp.pressed('primary')) this.switchTo(this.primary === 'shield' ? 'p9' : this.primary, this.primary === 'shield');
      else if (inp.pressed('sidearm')) this.switchTo(this.sidearm, false);
      else if (inp.pressed('gadget')) this.gHold = 0;
    }
    // gadget: a tap launches the thermal drone while it is still in its case (otherwise the med-kit); a hold is the med-kit
    if (this.gHold !== null && this.gHold !== undefined) {
      if (inp.held('gadget')) { this.gHold += dt; if (this.gHold >= CONFIG.drone.GADGET_HOLD) { this.gHold = null; if (!this.busy) this.useMedkit(p); } }
      else { this.gHold = null; if (!this.busy && !Drones.launch(p)) this.useMedkit(p); }
    }
    // reload: tap = reload, hold 0.6 s = magazine check
    if (inp.pressed('reload') && !this.busy) this.rHold = 0;
    if (this.rHold !== undefined && this.rHold !== null) {
      if (inp.held('reload')) { this.rHold += dt; if (this.rHold >= W.MAG_CHECK_HOLD && !this.busy) { this.rHold = null; this.magCheck(); } }
      else { if (!this.busy) this.reload(false); this.rHold = null; }
    }
    // fire
    if (g && !this.busy && !cc.running) {
      const want = g.def.auto ? inp.held('fire') : inp.pressed('fire');
      if (want && G.time >= g.next) {
        if (g.mag > 0) this.shoot(p, g);
        else if (inp.pressed('fire')) { G.audio.sfx('dryFire'); g.next = G.time + 0.25; if (g.spares.length) this.reload(false); }
      }
    } else if (cc.running && inp.pressed('fire')) { cc.runBlock = 0.35; }
    // knife, flashbang
    if (inp.pressed('knife') && !this.busy) this.knife(p);
    if (inp.pressed('flash') && !this.busy && this.flashbangs > 0) this.startCook();
    if (this.cook) {
      this.cook.t += dt;
      if (!inp.held('flash') || this.cook.t >= W.FLASH_FUSE - 0.05) this.throwNade(p);
    }
    // shouts, NVG, mark
    if (inp.pressed('getdown')) this.shout(p, 'getdown');
    if (inp.pressed('dropit')) this.shout(p, 'dropit');
    if (inp.pressed('nvg') && !this.busy) this.toggleNVG(p);
    if (inp.pressed('mark')) this.mark(p);
    // context: takedowns and zip-ties take F before doors and curtains
    return this.stepContext(p, dt);
  }

  stepRecoil(dt) {
    const k = this.kick, K = W.RECOIL_K, C = W.RECOIL_DAMP;
    k.pv += (-K * k.p - C * k.pv) * dt; k.p += k.pv * dt;
    k.yv += (-K * k.y - C * k.yv) * dt; k.y += k.yv * dt;
    G.rig.kickPitch = k.p + this.aimSway.p; G.rig.kickYaw = k.y + this.aimSway.y;
  }

  // ---------------------------------------------------------------- shooting
  /**
   * The eye (AF) and the aim direction with recoil (AF). First person: the head and the view. Third person (a follow
   * camera, as on Mission 2's roof): the crosshair is the camera's centre ray, so rounds fly along that ray, leaving
   * it where it passes the operator (cover behind them never stops a round).
   */
  eye(out) {
    const r = G.rig;
    if (r.mode === 'follow') return this.followRay(out, _fd);
    return out.copy(r.target).add(r.offsetLocal).add(r.bob);
  }
  aimDir(out) {
    const r = G.rig;
    if (r.mode !== 'follow') return r.lookDir(out);
    const a = this.aimAngles(_aa);
    _e.set(a.pitch + r.kickPitch, a.yaw + r.kickYaw, 0, 'YXZ');
    return out.set(0, 0, -1).applyEuler(_e);
  }
  /** Yaw and pitch of the line rounds leave along, before recoil and spread. */
  aimAngles(out) {
    const r = G.rig;
    if (r.mode !== 'follow') { out.yaw = r.yaw; out.pitch = r.pitch; return out; }
    this.followRay(_fo, _fd);
    out.yaw = Math.atan2(-_fd.x, -_fd.z); out.pitch = Math.asin(clamp(_fd.y, -1, 1));
    return out;
  }
  /**
   * The follow camera's centre ray as camera.js builds it (from the camera, past the pivot, through the point 30 m out
   * along the aim): origin is put where the ray comes level with the pivot, dir is the unit direction.
   */
  followRay(origin, dir) {
    const r = G.rig;
    _fe.set(r.pitch, r.yaw, 0, 'YXZ'); _fq.setFromEuler(_fe);
    _fp.copy(r.target); _fp.y += r.up;
    origin.set(r.side, 0, r.dist).applyQuaternion(_fq).add(_fp);
    dir.set(0, 0, -30).applyQuaternion(_fq).add(_fp).sub(origin).normalize();
    return origin.addScaledVector(dir, Math.max(0, _fv.subVectors(_fp, origin).dot(dir)));
  }

  spread(p, g) {
    const d = g.def, cc = p.cc;
    let s = lerp(d.hip, d.ads, this.vm.ads);
    if (cc.crouchK > 0.5) s *= d.crouch;
    if (cc.speed > 0.3) s += cc.running ? d.run : d.walk * Math.min(1, cc.speed / PL.WALK);
    return s + g.bloom;
  }

  shoot(p, g) {
    const d = g.def;
    g.mag--;
    g.next = G.time + 60 / d.rpm;
    const eye = this.eye(_o), fwd = this.aimDir(_v), aim = this.aimAngles(_aa);
    // a random direction inside the spread cone
    const sp = this.spread(p, g) * DEG * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    _e.set(aim.pitch + G.rig.kickPitch + Math.sin(a) * sp, aim.yaw + G.rig.kickYaw + Math.cos(a) * sp, 0, 'YXZ');
    const dir = _d.set(0, 0, -1).applyEuler(_e);
    this.trace(p, eye, dir, { weapon: g.id, damage: d.damage, head: d.head });
    // recoil pattern: pitch up, random yaw; bloom
    this.kick.p += d.recoilPitch * DEG * (1 - this.vm.ads * 0.25);
    this.kick.y += (Math.random() * 2 - 1) * d.recoilYaw * DEG;
    g.bloom = Math.min(d.bloomMax, g.bloom + d.bloom);
    // sound, light, casing, noise for the AI
    G.audio.sfx(g.id, { gain: 0.9, rate: 0.95 + Math.random() * 0.1 });
    this.vm.fire();
    const fx = G.fx;
    fx.flashAt(_p.copy(eye).addScaledVector(fwd, 0.6), 0.35);
    const right = _w.set(Math.cos(G.rig.yaw), 0, -Math.sin(G.rig.yaw));
    fx.casing(_p.copy(eye).addScaledVector(fwd, 0.35).addScaledVector(right, 0.12).add(_t.set(0, -0.12, 0)),
      _w2.copy(right).multiplyScalar(2 + Math.random()).add(_t.set(0, 1.5 + Math.random(), 0)).addScaledVector(fwd, -0.3));
    G.bus.emit('noise', { pos: eye.clone(), radius: d.suppressed ? AI.HEAR.suppressed : AI.HEAR.loud, kind: 'shot', by: p.id });
    G.bus.emit('shot', { by: p.id, weapon: g.id });
    if (G.mission.stats) G.mission.stats.shots = (G.mission.stats.shots || 0) + 1;
    if (g.mag === 0 && g.spares.length) this.reload(false);
  }

  /** A round from origin along dir (AF): the nearest of a body or the cabin takes it. */
  trace(p, origin, dir, o) {
    const cab = G.world.cabin, al = G.world.airliner;
    let maxT = 60;
    // a space with breakable glass (Mission 2's tower) lets a round carry on through a pane it cracks or opens
    for (let pass = 0; pass < 4; pass++) {
      const env = raycastCabin(cab, origin, dir, maxT, _hit);
      if (!env || env.surface !== 'glass' || !cab.throughGlass) break;
      const tg = raycastTargets(targets(), al.toWorld(origin, _w), al.dirToWorld(_w2.copy(dir), new THREE.Vector3()).normalize(), env.t, null);
      if (tg) break;
      const go = cab.throughGlass(env, dir, o, p);
      if (!go) return null;
      origin = env.point.clone().addScaledVector(dir, 0.04);
      maxT -= env.t;
      o = Object.assign({}, o, { damage: o.damage * go.damage });
      dir = dir.clone();
      if (go.spread) { const a = Math.random() * Math.PI * 2, s = go.spread * DEG * Math.sqrt(Math.random()); _e.set(Math.sin(a) * s, Math.cos(a) * s, 0, 'YXZ'); dir.applyEuler(_e).normalize(); }
    }
    const env = raycastCabin(cab, origin, dir, maxT, _hit);
    const roW = al.toWorld(origin, _w), rdW = al.dirToWorld(_w2.copy(dir), new THREE.Vector3()).normalize();
    const hit = raycastTargets(targets(), roW, rdW, env ? env.t : maxT, null);
    if (hit) {
      const t = hit.t, hb = hit.hb, v = hit.target;
      const point = origin.clone().addScaledVector(dir, t);
      // surface normal from the capsule axis (world), back into AF
      const pw = _p.copy(roW).addScaledVector(rdW, t);
      const ab = _v.subVectors(hb.wb, hb.wa), L2 = ab.lengthSq() || 1;
      const k = clamp(_n.subVectors(pw, hb.wa).dot(ab) / L2, 0, 1);
      const nW = _n.copy(pw).sub(_t.copy(hb.wa).addScaledVector(ab, k)).normalize();
      const normal = al.dirToLocal(nW, new THREE.Vector3()).normalize();
      const grp = PART_GROUP[hb.part] || 'chest';
      const mult = grp === 'head' ? o.head : W.PART_MULT[grp];
      const falloff = t > W.RANGE ? clamp(1 - (t - W.RANGE) / 40, 0.5, 1) : 1;
      const h = { victim: v, part: hb.part, seg: hb.seg, point, normal, dir: dir.clone(), damage: o.damage * mult * falloff, weapon: o.weapon,
        distance: t, lethal: false, throughAndThrough: THROUGH.has(hb.part) && t <= CONFIG.gore.EXIT_RANGE, by: p.id,
        headGib: !!(G.mission.breach && G.mission.breach.slowmo) };
      h.raw = h.damage;   // before the victim's armour: what the other players apply on their copies
      const wasAlive = v.alive !== false;
      if (v.takeHit) v.takeHit(h);
      G.bus.emit('hit', h);
      if (v.kind === 'hijacker' || v.kind === 'voss') {
        if (wasAlive) this.hitMarker(h.lethal, hb.part === 'head');
      } else G.bus.emit('civilianHit', { by: p.id, victim: v, part: hb.part, point });
      return h;
    }
    if (env) {
      if (cab.onSurfaceHit && cab.onSurfaceHit(env, dir, o, p)) return null;
      G.fx.impact(env.point.clone(), env.normal.clone(), env.surface, dir);
      if (env.surface === 'hull' || env.surface === 'window') {
        const dmg = env.surface === 'window' ? W.WINDOW_HIT : W.HULL_HIT;
        G.mission.hull = Math.max(0, G.mission.hull - dmg);
        G.bus.emit('hullHit', { by: p.id, surface: env.surface, amount: dmg, hull: G.mission.hull });
      }
    }
    return null;
  }

  hitMarker(kill, head) { this.lastHit = { t: G.realTime, kill, head }; if (kill) G.audio.sfx('score', { gain: 0.5 }); }

  // ---------------------------------------------------------------- reload, mag check, switching
  reload(force) {
    const g = this.gun;
    if (!g || !g.spares.length || (g.mag >= g.def.mag && !force)) return;
    const empty = g.mag === 0;
    const dur = empty ? g.def.reloadEmpty : g.def.reload;
    this.action = { type: 'reload', t: 0, dur, empty };
    this.vm.play(empty ? 'reloadEmpty' : 'reloadTac', dur);
    if (Math.random() < 0.5 && G.mode !== 'solo') G.audio.say('sq_reloading');
  }
  finishReload() {
    const g = this.gun;
    // the fullest spare goes in; a partly used magazine goes back in the pouch
    g.spares.sort((a, b) => b - a);
    const fresh = g.spares.shift();
    if (g.mag > 0) g.spares.push(g.mag);
    g.mag = fresh;
  }
  magCheck() {
    const g = this.gun;
    if (!g) return;
    this.action = { type: 'magCheck', t: 0, dur: 1.6 };
    this.vm.play('magCheck', 1.6);
  }
  switchTo(id, shield) {
    if (!this.guns[id] || (id === this.cur && shield === this.shieldUp)) return;
    this.action = { type: 'switch', t: 0, dur: 0.55 };
    this.vm.play('switch', 0.55, { swap: () => { this.cur = id; this.shieldUp = shield; this.vm.equip(id, shield); } });
  }
  onVMEvent(name) {
    const a = this.vm.act;
    if (name === 'swap' && a && a.data.swap) a.data.swap();
    if (name === 'magShow') { const g = this.gun; const f = g.mag / g.def.mag; this.magInfo = { t: 2.2, text: f >= 0.95 ? 'FULL' : f > 0.6 ? 'MORE THAN HALF' : f > 0.35 ? 'ABOUT HALF' : f > 0 ? 'LOW' : 'EMPTY', spares: g.spares.length }; }
  }

  stepAction(p, dt) {
    const a = this.action;
    a.t += dt;
    if (a.type === 'reload' && a.t >= a.dur) this.finishReload();
    if (a.type === 'knife' && !a.struck && a.t >= 0.2) { a.struck = true; this.knifeStrike(p); }
    if (a.type === 'medkit') {
      const heal = PL.MEDKIT_HEAL * dt / PL.MEDKIT_TIME;
      p.health = Math.min(PL.HEALTH, p.health + heal);
    }
    if (a.type === 'takedown' || a.type === 'choke' || a.type === 'zip') this.holdBehind(p, a);
    if (a.t >= a.dur) {
      if (a.type === 'takedown' || a.type === 'choke' || a.type === 'zip') { p.locked = false; G.rig.lookEnabled = true; }
      this.action = null;
    }
  }

  // ---------------------------------------------------------------- knife
  knife(p) {
    this.action = { type: 'knife', t: 0, dur: W.KNIFE_TIME + 0.1, struck: false };
    this.vm.play('knife', W.KNIFE_TIME + 0.1);
  }
  knifeStrike(p) {
    const eye = this.eye(_o), fwd = this.aimDir(new THREE.Vector3());
    let best = null, bd = W.KNIFE_RANGE + 0.3;
    for (const t of targets()) {
      if (!t.c || t.hittable === false || t.alive === false) continue;
      if (t.pos && Math.abs(t.pos.y - p.cc.pos.y) > 1) continue;          // not through the crew-rest floor
      const c = t.chestAF ? t.chestAF(_v) : G.world.airliner.toLocal(t.c.joints.chest.getWorldPosition(_w), _v);
      const to = _p.subVectors(c, eye), d = Math.hypot(to.x, to.z);
      if (d > bd || d < 0.05) continue;
      to.normalize();
      if (to.dot(fwd) < Math.cos(50 * DEG)) continue;
      best = t; bd = d;
    }
    // the arc of the blade across the view
    const right = _w.set(Math.cos(G.rig.yaw), 0, -Math.sin(G.rig.yaw));
    const from = eye.clone().addScaledVector(fwd, 0.7).addScaledVector(right, -0.3).add(_t.set(0, -0.15, 0));
    const to = eye.clone().addScaledVector(fwd, 0.8).addScaledVector(right, 0.3).add(_t.set(0, -0.25, 0));
    if (!best) return;
    const victimFwd = best.forward ? best.forward(_n) : _n.set(-Math.sin(best.yaw || 0), 0, -Math.cos(best.yaw || 0));
    const toV = _p.copy(best.pos || _v).sub(p.cc.pos).setY(0).normalize();
    const behind = victimFwd.dot(toV) > 0.3;
    const seg = behind ? 'neck' : 'chest';
    best.c.joints[seg].updateMatrixWorld(true);
    const point = G.world.airliner.toLocal(best.c.joints[seg].getWorldPosition(_w2), new THREE.Vector3());
    if (seg === 'chest') point.y += 0.12;
    const dir = point.clone().sub(eye).normalize();
    const h = { victim: best, part: seg, seg, point, normal: dir.clone().negate(), dir, damage: behind ? W.KNIFE_BACK : W.KNIFE_FRONT, weapon: 'knife',
      distance: bd, lethal: false, throughAndThrough: false, by: p.id };
    h.raw = h.damage;
    if (best.takeHit) best.takeHit(h);
    G.bus.emit('hit', h);
    if (G.gore) G.gore.knifeArc(from, to, fwd);
    if (h.lethal && G.gore) G.gore.bloodyGear();
    if (best.kind === 'hijacker' || best.kind === 'voss') this.hitMarker(h.lethal, false);
    else G.bus.emit('civilianHit', { by: p.id, victim: best, part: seg, point });
    G.bus.emit('noise', { pos: eye.clone(), radius: AI.HEAR.walk, kind: 'knife', by: p.id });
  }

  // ---------------------------------------------------------------- flashbangs
  startCook() {
    this.cook = { t: 0 };
    this.vm.play('cook', 99);
    G.audio.sfx('flashPin', { gain: 0.7 });
  }
  throwNade(p) {
    const cook = this.cook; this.cook = null;
    this.flashbangs--;
    this.vm.play('throw', 0.45);
    this.action = { type: 'throw', t: 0, dur: 0.45 };
    const eye = this.eye(_o), fwd = this.aimDir(new THREE.Vector3());
    const right = _w.set(Math.cos(G.rig.yaw), 0, -Math.sin(G.rig.yaw));
    const pos = eye.clone().addScaledVector(fwd, 0.35).addScaledVector(right, -0.15);
    const vel = fwd.clone().multiplyScalar(9).add(_t.set(0, 2.2, 0));
    if (p.cc) vel.add(_t.copy(p.cc.vel).setY(0));
    const mesh = this.nadeMesh();
    const fuse = Math.max(0.05, W.FLASH_FUSE - cook.t);
    this.nades.push({ pos, vel, fuse, mesh, spin: new THREE.Vector3(8, 3, 5), by: p.id });
    G.audio.say('sq_flash');
    G.bus.emit('flashbang:thrown', { by: p.id, pos: pos.clone(), vel: vel.clone(), fuse });
  }
  /** A teammate's flashbang, thrown on their screen: the same arc and fuse here. */
  spawnNade(pos, vel, fuse, by) {
    const mesh = this.nadeMesh();
    mesh.position.copy(pos);
    this.nades.push({ pos: pos.clone(), vel: vel.clone(), fuse, mesh, spin: new THREE.Vector3(8, 3, 5), by });
  }
  /** A free pooled flashbang mesh, in the active mission's space. */
  nadeMesh() {
    const mesh = this.nadeMeshes.find((m) => !m.visible) || this.nadeMeshes[0];
    const space = G.world.airliner.group;
    if (mesh.parent !== space) space.add(mesh);
    mesh.visible = true;
    return mesh;
  }
  stepNades(dt) {
    const cab = G.world.cabin;
    for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i];
      n.fuse -= dt;
      if (n.fuse <= 0) { this.detonate(n); this.nades.splice(i, 1); continue; }
      n.vel.y -= 9.81 * dt;
      const step = n.vel.length() * dt;
      if (step > 1e-5) {
        _d.copy(n.vel).normalize();
        const hit = raycastCabin(cab, n.pos, _d, step + 0.04, _hit);
        if (hit) {
          n.pos.copy(hit.point).addScaledVector(hit.normal, 0.04);
          const vn = n.vel.dot(hit.normal);
          n.vel.addScaledVector(hit.normal, -1.45 * vn).multiplyScalar(0.55);
          if (Math.abs(vn) > 1) G.fx.sfx(hit.surface === 'steel' ? 'metal' : hit.surface === 'carpet' || hit.surface === 'fabric' ? 'fabric' : 'plastic', n.pos, { gain: 0.45, rate: 1.4 });
          n.spin.multiplyScalar(0.5);
        } else n.pos.addScaledVector(n.vel, dt);
      }
      const fy = cab.floorAt ? cab.floorAt(n.pos.x, n.pos.y, n.pos.z) : CB.FLOOR_Y;
      if (n.pos.y < fy + 0.04) { n.pos.y = fy + 0.04; n.vel.y = Math.abs(n.vel.y) * 0.3; n.vel.x *= 0.7; n.vel.z *= 0.7; }
      n.mesh.position.copy(n.pos);
      n.mesh.rotation.x += n.spin.x * dt; n.mesh.rotation.y += n.spin.y * dt; n.mesh.rotation.z += n.spin.z * dt;
    }
  }
  /** Bang: blinds and deafens by view angle and distance (up to 4 s), hijacker morale and passengers react. */
  detonate(n) {
    n.mesh.visible = false;
    G.fx.flashbang(n.pos);
    const p = G.local;
    const al = G.world.airliner;
    let ring = 0.2;
    if (p && p.cc && this.enabled) {
      const eye = this.eye(_o), d = eye.distanceTo(n.pos);
      const fwd = this.aimDir(_v), to = _p.subVectors(n.pos, eye).normalize();
      const ang = Math.acos(clamp(fwd.dot(to), -1, 1)) / DEG;
      const los = cabinLOS(G.world.cabin, eye, n.pos, false);
      const face = ang < 60 ? 1 : ang < 110 ? 0.5 : 0.2;
      const k = clamp(1 - d / W.FLASH_RANGE, 0, 1) * face * (los ? 1 : 0.25);
      if (k > 0.02) { this.blind = Math.max(this.blind, W.FLASH_BLIND * k); this.blindMax = this.blind; }
      ring = clamp(1 - d / 12, 0, 1);
    }
    G.audio.sfx('flashbang', { pos: al.toWorld(n.pos, new THREE.Vector3()), ref: 4, ring: ring > 0.05 ? ring : 0 });
    G.bus.emit('flashbang', { pos: n.pos.clone(), by: n.by });
    G.bus.emit('noise', { pos: n.pos.clone(), radius: AI.HEAR.flash, kind: 'flash', by: n.by });
  }
  stepBlind(dt) {
    if (!G.render) return;
    if (this.blind > 0) {
      this.blind = Math.max(0, this.blind - dt);
      const k = this.blind / Math.max(0.01, this.blindMax);
      G.render.lens.flash.value = Math.min(1, this.blind > W.FLASH_BLIND * 0.75 ? 1 : this.blind / 1.2) * (0.3 + 0.7 * k);
    } else if (G.render.lens.flash.value > 0 && !G.world.cine.active) G.render.lens.flash.value = Math.max(0, G.render.lens.flash.value - dt * 3);
  }

  // ---------------------------------------------------------------- takedowns, zip-ties
  /** An unaware hijacker within 1.2 m that you are behind, or a surrendered / knocked-out one to zip-tie. */
  contextTarget(p) {
    const fwd = this.aimDir(_v).setY(0).normalize();
    let best = null, bd = 1e9, kind = null;
    for (const h of G.hijackers) {
      if (Math.abs(h.pos.y - p.cc.pos.y) > 1) continue;                   // the other deck
      const to = _p.copy(h.pos).sub(p.cc.pos).setY(0), d = to.length();
      if (d < 0.05) continue;
      to.multiplyScalar(1 / d);
      if (to.dot(fwd) < 0.5) continue;
      if (h.canZipTie && h.canZipTie() && d < 1.5 && d < bd) { best = h; bd = d; kind = 'zip'; continue; }
      if (h.alive && h.state === 'active' && !h.aware && d < W.TAKEDOWN_DIST && h.forward(_n).dot(to) > 0.5 && d < bd) { best = h; bd = d; kind = 'takedown'; }
    }
    return best ? { h: best, kind } : null;
  }
  stepContext(p, dt) {
    if (this.busy) return !!this.action && /takedown|choke|zip/.test(this.action.type);
    const inp = G.input;
    if (this.fHold) {
      const fh = this.fHold;
      fh.t += dt;
      if (!fh.h.alive || fh.h.state !== 'active') { this.fHold = null; return true; }
      if (fh.t >= W.CHOKE_HOLD) { this.fHold = null; this.startChoke(p, fh.h); return true; }
      if (!inp.held('action')) { this.fHold = null; this.startTakedown(p, fh.h); return true; }
      return true;
    }
    const ct = this.contextTarget(p);
    if (!ct) return false;
    if (ct.kind === 'zip') {
      p.prompt('action', 'Zip-tie');
      if (inp.pressed('action')) { this.startZip(p, ct.h); return true; }
    } else {
      p.prompt('action', 'Takedown  ·  hold: arrest');
      if (inp.pressed('action')) { this.fHold = { h: ct.h, t: 0 }; return true; }
    }
    return false;
  }
  lockBehind(p, h, dist) {
    p.locked = true;
    G.rig.lookEnabled = false;
    const f = h.forward(new THREE.Vector3());
    this.lockPos = h.pos.clone().addScaledVector(f, -dist);
    this.lockYaw = h.yaw;
  }
  holdBehind(p, a) {
    // ease into position behind him, looking where he looks
    const cc = p.cc, rig = G.rig, k = Math.min(1, a.t / 0.3);
    if (this.lockPos) { cc.pos.x = lerp(cc.pos.x, this.lockPos.x, k * 0.5); cc.pos.z = lerp(cc.pos.z, this.lockPos.z, k * 0.5); }
    rig.yaw += wrapAngle(this.lockYaw - rig.yaw) * Math.min(1, k * 0.4);
    rig.pitch += (-0.35 - rig.pitch) * Math.min(1, k * 0.2);
  }
  startTakedown(p, h) {
    this.lockBehind(p, h, 0.55);
    this.action = { type: 'takedown', t: 0, dur: W.TAKEDOWN_TIME };
    this.vm.play('takedown', W.TAKEDOWN_TIME);
    h.takedownLethal({ id: p.id, local: true, forwardAF: (out) => out.copy(h.forward(_n)) });
    G.bus.emit('takedown:start', { id: h.id, by: p.id, lethal: true });
    G.audio.sfx('knifeSwish', { gain: 0.4, delay: 0.45 }); G.audio.sfx('wetHit', { gain: 0.8, delay: 0.6 });
  }
  startChoke(p, h) {
    this.lockBehind(p, h, 0.45);
    this.action = { type: 'choke', t: 0, dur: W.CHOKE_TIME };
    this.vm.play('choke', W.CHOKE_TIME);
    h.choke({ id: p.id, local: true });
    G.bus.emit('takedown:start', { id: h.id, by: p.id, lethal: false });
    G.audio.sfx('fabric', { gain: 0.7 }); G.audio.sfx('punch', { gain: 0.4, delay: 0.3 });
  }
  startZip(p, h) {
    p.locked = true;
    this.lockPos = null; this.lockYaw = G.rig.yaw;
    this.action = { type: 'zip', t: 0, dur: W.ZIPTIE_TIME };
    this.vm.play('zip', W.ZIPTIE_TIME);
    h.zipTie(p.id);
    G.bus.emit('zip:start', { id: h.id, by: p.id });
  }

  // ---------------------------------------------------------------- shouts, NVG, mark, med-kit
  shout(p, type) {
    const now = G.realTime;
    if (this.shoutAt && now - this.shoutAt < 1.2) return;
    this.shoutAt = now;
    const eye = this.eye(new THREE.Vector3());
    let aimed = null;
    if (type === 'dropit') aimed = this.aimedHijacker(p, CONFIG.ai.MORALE.dropItDist);
    G.audio.say(type === 'getdown' ? 'sq_getdown' : 'sq_dropit', { now: true });
    G.bus.emit('shout', { type, pos: eye, by: p.id, aimedAt: aimed ? aimed.id : null });
    G.bus.emit('noise', { pos: eye, radius: AI.HEAR.shout, kind: 'shout', by: p.id });
  }
  /** The hostile hijacker under the crosshair within range (or null). */
  aimedHijacker(p, range) {
    const eye = this.eye(_o), fwd = this.aimDir(_v);
    let best = null, ba = 6 * DEG;
    for (const h of G.hijackers) {
      if (!h.hostile) continue;
      const c = h.chestAF(_p), d = c.distanceTo(eye);
      if (d > range) continue;
      const a = Math.acos(clamp(fwd.dot(_t.subVectors(c, eye).normalize()), -1, 1));
      if (a < ba && cabinLOS(G.world.cabin, eye, c)) { ba = a; best = h; }
    }
    return best;
  }
  toggleNVG(p) { this.setNVG(!this.nvg); this.action = { type: 'nvg', t: 0, dur: 0.6 }; this.vm.play('nvg', 0.6); }
  setNVG(on) {
    if (this.nvg === on) return;
    this.nvg = on;
    if (G.render) G.render.setNVG(on, G.settings.phosphor);
    this.vm.setNVG(on);
    if (G.local) G.local.c.setNVG(on);
    G.audio.sfx(on ? 'nvgOn' : 'nvgOff', { gain: 0.6 });
    // IR strobes and lasers show only through the tubes
    G.world.scene.traverse((o) => { if (o.userData && o.userData.ir) o.visible = on; });
    G.bus.emit('nvg', { on });
  }
  mark(p) {
    const h = this.aimedHijacker(p, 40);
    if (!h) return;
    G.mission.tags.set(h.id, { until: G.time + CONFIG.mission.TAG_TIME, by: p.id, source: 'mark' });
    G.bus.emit('tag', { id: h.id, by: p.id, source: 'mark' });
    G.hud.toast('TARGET MARKED', '#FFB547', 1.2);
    G.audio.sfx('beep', { gain: 0.3, rate: 1.4 });
  }
  useMedkit(p) {
    if (this.medkits <= 0 || p.health >= PL.HEALTH) { if (this.medkits <= 0) G.hud.toast('NO MED-KITS', '#FF4D4D', 1.2); return; }
    this.medkits--;
    this.action = { type: 'medkit', t: 0, dur: PL.MEDKIT_TIME };
    this.vm.play('medkit', PL.MEDKIT_TIME);
    G.audio.sfx('velcro', { gain: 0.6 });
  }

  // ---------------------------------------------------------------- aim assist
  stepAssist(p, dt) {
    const A = this.assist;
    A.friction = 1;
    const cfg = CAM.AIM_ASSIST[G.settings.aimAssist || 'high'] || CAM.AIM_ASSIST.off;
    if (cfg.friction >= 1 && !cfg.magnet && !cfg.snap) { A.snap = null; return; }
    const eye = this.eye(_o), fwd = this.aimDir(new THREE.Vector3());
    // line-of-sight checks are refreshed every 0.15 s
    A.losT -= dt;
    const refresh = A.losT <= 0;
    if (refresh) A.losT = 0.15;
    let best = null, ba = 1e9;
    for (const h of G.hijackers) {
      if (!h.hostile) continue;
      for (const pt of [h.headAF(new THREE.Vector3()), h.chestAF(new THREE.Vector3())]) {
        const to = _p.subVectors(pt, eye), d = to.length();
        if (d > 30) continue;
        const a = Math.acos(clamp(fwd.dot(to.multiplyScalar(1 / d)), -1, 1)) / DEG;
        if (a > CAM.SNAP_DEG + 2 || a >= ba) continue;
        if (refresh) A.los.set(h.id, cabinLOS(G.world.cabin, eye, pt) && !this.civilianInLine(eye, pt));
        if (!A.los.get(h.id)) continue;
        ba = a; best = { h, pt };
      }
    }
    A.best = best; A.bestAngle = ba;
    if (!best) return;
    if (ba < CAM.FRICTION_DEG) A.friction = cfg.friction;
    // magnetism while moving or turning
    const moving = p.cc.speed > 0.3 || G.input.lookActive;
    if (cfg.magnet > 0 && moving && ba < CAM.MAGNET_DEG && !A.snap) this.steerTo(best.pt, eye, cfg.magnet * DEG * dt);
    if (A.snap) {
      A.snap.t += dt;
      const pt = A.snap.h.chestAF(_w);
      const k = Math.min(1, A.snap.t / CAM.SNAP_TIME);
      this.steerTo(pt, eye, 1e9, k);
      if (k >= 1 || !A.snap.h.hostile) A.snap = null;
    }
  }
  /** A passenger within 0.5 m of the line of fire switches assist off for that target. */
  civilianInLine(a, b) { return !!(G.passengers && G.passengers.nearLine && G.passengers.nearLine(a, b, 0.5)); }
  trySnap(p) {
    const cfg = CAM.AIM_ASSIST[G.settings.aimAssist || 'high'];
    const A = this.assist;
    if (!cfg || !cfg.snap || !A.best || A.bestAngle > CAM.SNAP_DEG) return;
    A.snap = { h: A.best.h, t: 0 };
  }
  /** Turn the view towards pt (AF) by at most maxStep radians, or a fraction k of the way. */
  steerTo(pt, eye, maxStep, k) {
    const rig = G.rig, to = _t.subVectors(pt, eye), aim = this.aimAngles(_aa);
    const yaw = Math.atan2(-to.x, -to.z), pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    let dy = wrapAngle(yaw - (aim.yaw + rig.kickYaw)), dp = pitch - (aim.pitch + rig.kickPitch);
    if (k !== undefined) { dy *= k; dp *= k; }
    const m = Math.hypot(dy, dp);
    if (m > maxStep) { dy *= maxStep / m; dp *= maxStep / m; }
    const lim = rig.mode === 'follow' ? rig.pitchLimits : CAM.FP_PITCH;
    rig.yaw += dy; rig.pitch = clamp(rig.pitch + dp, lim[0] * DEG, lim[1] * DEG);
  }

  // ---------------------------------------------------------------- taking damage
  /**
   * The local operator is hit. info: { part, dir (AF, travel direction), from (AF shooter position), weapon, by, shieldChecked }.
   * amount already carries the weapon's part multiplier (head ×2 for hijacker weapons).
   * Body armour halves chest and belly; the Pointman's raised shield takes 70% off frontal hits.
   */
  damagePlayer(p, amount, info = {}) {
    if (this.downed || !FP_STATES.has(p.state)) return;
    let dmg = amount * (p.diff ? p.diff.damageTaken : 1);
    if (info.part === 'chest' || info.part === 'belly') dmg *= W.ARMOUR;
    const fwd = this.aimDir(_v).setY(0).normalize();
    const frontal = info.dir ? fwd.dot(_p.copy(info.dir).setY(0).normalize()) < -0.3 : false;
    // the AI's hit roll already allows for the shield (shieldChecked); other sources take the 70% cut here
    if (this.shieldUp && frontal && !info.shieldChecked) dmg *= 0.3;
    p.health = clamp(p.health - dmg, 0, PL.HEALTH);
    p.hurtFlash = 0.5;
    G.rig.addTrauma(clamp(dmg / 40, 0.15, 0.6));
    if (frontal && G.gore && dmg > 8) G.gore.splashLens(0.35);
    G.audio.sfx('flesh', { gain: 0.8, rate: 0.8 });
    G.bus.emit('player:hurt', { id: p.id, amount: dmg, info });
    if (p.health <= 0) this.goDown(p);
  }

  /** Downed: 45 s to bleed out (20 s if downed again within 60 s), blurred, muffled, crawling. */
  goDown(p) {
    const again = G.time - this.lastDownAt < PL.REPEAT_WINDOW;
    this.lastDownAt = G.time;
    this.downed = { t: 0, limit: again ? PL.DOWN_TIME_REPEAT : PL.DOWN_TIME, trailD: 0 };
    this.action = null; this.cook = null; this.fHold = null;
    this.vm.show(false);
    p.cc.crouch = true;
    G.audio.setMuffle(0.6);
    G.audio.say('sq_medic');
    G.bus.emit('player:down', { id: p.id, limit: this.downed.limit });
  }
  stepDowned(p, dt) {
    const dn = this.downed;
    dn.t += dt;
    const lens = G.render.lens;
    lens.blur.value = 0.6 + 0.3 * Math.sin(G.time * 1.7);
    lens.red.value = 0.25;
    // a blood trail as you crawl
    if (p.cc.speed > 0.1 && G.gore) {
      dn.trailD += p.cc.speed * dt;
      if (dn.trailD > 0.35) { dn.trailD = 0; const f = this.aimDir(_v); G.gore.trail(p.cc.pos.x, p.cc.pos.z, f.x, f.z, p.cc.pos.y); }
    }
    this.heartT -= dt;
    if (this.heartT <= 0) { this.heartT = 1.1; G.audio.sfx('heartbeat', { gain: 0.6 }); }
    p.ui.info.downed = { left: Math.max(0, dn.limit - dn.t), limit: dn.limit };
    if (G.mode === 'solo') {
      p.prompt('action', 'Restart from the checkpoint');
      if (G.input.pressed('action')) { this.bleedOut(p); return; }
    }
    if (dn.t >= dn.limit) this.bleedOut(p);
  }
  /** A teammate's revive: back up at 30 health. */
  revive(p) {
    if (!this.downed) return;
    this.downed = null;
    p.health = PL.REVIVE_HP;
    p.ui.info.downed = null;
    this.clearDownFX();
    this.vm.show(this.enabled);
    G.bus.emit('player:revive', { id: p.id });
  }
  bleedOut(p) {
    this.downed = null;
    this.clearDownFX();
    p.setState('kia', { reason: 'bledOut' });
  }
  clearDownFX() {
    if (G.render) { G.render.lens.blur.value = 0; G.render.lens.red.value = 0; }
    G.audio.setMuffle(0);
  }

  // ---------------------------------------------------------------- per frame
  frame(realDt) {
    if (!this.enabled) return;
    const p = G.local;
    if (!p || !p.cc) return;
    const first = G.rig.mode === 'first';
    const vis = !this.downed && !G.cinematic && first;
    if (this.vm.visible !== vis) this.vm.show(vis);
    const g = this.gun;
    const zoom = this.vm.frame(realDt, {
      ads: this.adsWanted && !this.busy, adsTime: g ? g.def.adsTime : 0.2, speed: p.cc.speed, running: p.cc.running, unseen: G.rig.mode === 'follow' && !this.downed,
      crouch: p.cc.crouchK > 0.5, stepPhase: p.cc.stepPhase, yaw: G.rig.yaw, pitch: G.rig.pitch,
      vx: p.cc.vel ? p.cc.vel.x : 0, vz: p.cc.vel ? p.cc.vel.z : 0
    });
    if (first) G.rig.fovTarget = (G.settings.fov || CAM.FP_FOV) * zoom;
    if (this.magInfo) { this.magInfo.t -= realDt; if (this.magInfo.t <= 0) this.magInfo = null; }
    // HUD feed
    const info = p.ui.info;
    info.combat = {
      weapon: g ? g.def.name : '', mag: g ? g.mag : 0, magSize: g ? g.def.mag : 0, spares: g ? g.spares.length : 0,
      reserve: g ? g.spares.reduce((a, b) => a + b, 0) : 0,
      flash: this.flashbangs, medkits: this.medkits, spread: g ? this.spread(p, g) : 0, ads: this.vm.ads,
      reloading: this.action && this.action.type === 'reload', magInfo: this.magInfo, hit: this.lastHit, nvg: !!this.nvg,
      cooking: this.cook ? this.cook.t / W.FLASH_FUSE : 0, drone: Drones.status(p)
    };
  }
}
