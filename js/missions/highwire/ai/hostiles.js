// Mission 2's hostile brains, on Mission 1's Hijacker bodies (rig, health, hit reactions, deaths, ragdolls, gore).
// The rooftop sentries: patrols round the helipad, along the BMU gap and at their posts, sweeping their weapon
// lights like searchlights. While Wraith 1 is in their 100-degree cone with a clear line, a spot meter fills
// (1/3 per second at point-blank, nothing beyond 250 m, four times as fast in a lightning flash); full, the sentry
// radios and the tower goes to ALARM. An MR-12 round landing within 4 m makes him suspicious at once, within 2 m he
// raises the alarm. After the alarm the sentries fire at Wraith 1 (OVERWATCH and FASTROPE): each round hits with
// chance 0.25 x (1 - d / 200) and costs a hull point. Once the squad is on the ropes or the roof, a sentry on ALARM
// shoots at the nearest operator he can see instead (Mission 1's hit roll; half the chance at a rider on a rope).
// Before the alarm he can spot an operator on foot (Mission 1's detection formula, his weapon light the light) and
// hears the squad's noise (a loud shot or a flashbang: the alarm; anything quieter: suspicious).
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { BAG } from '../models/kit.js';
import { CONFIG, DIFFICULTY } from '../../../config.js';
import { clamp, dampAngle, wrapAngle } from '../../../utils.js';
import { impactSurface } from '../physics/ballistics.js';
import { Hijacker } from '../../../entities/hijacker.js';
import { HijackerBrain, AIShared } from '../../../ai/brain.js';
import { ops, noises, canSee, seeRate } from '../../../ai/perception.js';

const SN = HW.sniper, HE = HW.heli, D2R = HW.DEG;
const SE = HW.sentry;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- the weapon light's beam (shared look)
let BEAM = null;
function beamParts() {
  if (BEAM) return BEAM;
  // a soft cone opening along -Z from the lens: brighter at the core, fading with distance (vertex colours)
  const geo = new THREE.ConeGeometry(SE.BEAM_R, SE.BEAM_LEN, 18, 6, true).translate(0, -SE.BEAM_LEN / 2, 0).rotateX(Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const k = Math.pow(1 - clamp(-pos.getZ(i) / SE.BEAM_LEN, 0, 1), 1.6); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  BEAM = {
    geo: BAG.add(geo),
    // additive, fading along the beam and towards its silhouette (where the cone is seen edge-on), so it reads as lit rain
    mat: BAG.add(new THREE.ShaderMaterial({
      uniforms: { uColour: { value: new THREE.Color('#FFF2D6') }, uOpacity: { value: SE.BEAM_OPACITY } },
      vertexShader: 'attribute vec3 color; varying float vK; varying float vF;\n' +
        'void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vK = color.r;\n' +
        '  vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uColour; uniform float uOpacity; varying float vK; varying float vF;\n' +
        'void main() { gl_FragColor = vec4(uColour, uOpacity * vK * vF * vF); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })),
    lensGeo: BAG.add(new THREE.SphereGeometry(0.035, 8, 6)),
    lensMat: BAG.add(new THREE.MeshBasicMaterial({ color: '#FFF8E8', fog: false }))
  };
  return BEAM;
}
/** Free the shared beam (the mission's BAG frees the buffers themselves). */
export function resetHostileKit() { BEAM = null; }

/** Fit a weapon light's beam and lens to a hostile's rifle (at its light socket, along the barrel). */
export function fitWeaponLight(h) {
  const w = h.weapon, s = w && w.userData.sockets && (w.userData.sockets.light || w.userData.sockets.muzzle);
  if (!s) return null;
  const B = beamParts();
  const g = new THREE.Group(); g.name = 'weaponLight';
  g.position.copy(s.pos);
  const beam = new THREE.Mesh(B.geo, B.mat); beam.renderOrder = 3; beam.frustumCulled = false;
  const lens = new THREE.Mesh(B.lensGeo, B.lensMat);
  g.add(beam, lens);
  w.add(g);
  return { group: g, beam, lens, set(on) { g.visible = on; } };
}

/** Which side of the roof a point is on, for Hawk's call ("Sentry, north side."). */
export function roofSide(p) { return Math.abs(p.z) >= Math.abs(p.x) ? (p.z < 0 ? 'north' : 'south') : (p.x > 0 ? 'east' : 'west'); }

// ---------------------------------------------------------------- the sentry
export class SentryBrain {
  /** o: { slot, def (HW.slots entry), phase (0..1, from the layout seed) } */
  constructor(h, o = {}) {
    this.h = h; this.slot = o.slot; this.def = o.def || {};
    this.kind = 'sentry';
    this.mode = 'patrol';            // patrol | suspicious | alarm
    this.meter = 0;
    this.phase = o.phase ?? 0;
    this.t = this.phase * 50;
    this.sweep = this.phase * Math.PI * 2;
    this.lookYaw = 0; this.aimPitch = 0;
    this.home = h.pos.clone();
    this.faceYaw = this.def.face ?? h.yaw;
    // the helipad loop: an angle round the pad's centre; the BMU route: a point on the line and a direction
    if (this.def.loop) { const L = this.def.loop; this.loopA = this.phase * Math.PI * 2; this.loopC = L.c; this.loopR = L.r; }
    if (this.def.route) { this.routeK = this.phase; this.routeDir = this.phase < 0.5 ? 1 : -1; this.pause = 0; }
    this.fire = { next: rand(SE.FIRST_SHOT[0], SE.FIRST_SHOT[1]), burst: 0, gap: 0 };
    this.suspectAt = null;
    this.bodySeen = 0;
    this.radioed = false;
    this.light = fitWeaponLight(h);
    h.a.setLocoClips('idle', 'patrolWalk', 'run');
    this.placeOnRoute(0);
  }

  get heli() { const w = G.world.tower; return w && w.fleet ? w.fleet.w1 : null; }
  /** Wraith 1 is a target only while it carries the squad round the tower or holds the rope hover. */
  heliInPlay() { return G.phase === 'OVERWATCH' || G.phase === 'FASTROPE'; }

  // ---------------------------------------------------------------- events
  onHurt() { this.raise('hit'); }
  onDeath() { if (this.light) this.light.set(false); this.h.a.setAim(0, 0); }
  /** A round landed d metres away. */
  onNearMiss(d, point) {
    if (!this.h.hostile) return;
    if (d <= SN.NEAR_ALARM) { this.raise('nearMiss'); return; }
    if (d <= SN.NEAR_SUSPICIOUS && this.mode === 'patrol') this.suspect(point);
  }
  suspect(point) {
    this.mode = 'suspicious';
    this.suspectAt = point ? point.clone() : null;
    this.suspectT = 0;
    this.h.aware = true;
    this.h.a.play('sentryLookUp', { fade: 0.2 });
    if (G.phases && G.phases.towerSuspicious) G.phases.towerSuspicious(this.h);
  }
  /** This sentry radios: the whole tower goes to ALARM. */
  raise(why) {
    if (this.mode === 'alarm') return;
    this.mode = 'alarm';
    this.h.aware = true;
    if (!this.radioed && this.h.alive) {
      this.radioed = true;
      G.audio.sfx('hwSentryRadio', { pos: this.h.pos.clone().setY(this.h.pos.y + 1.6), gain: 0.8, ref: 6 });
    }
    if (G.phases && G.phases.raiseAlarm) G.phases.raiseAlarm(why, this.h);
  }
  /** The tower is on ALARM (someone else radioed). */
  onAlarm() { if (this.mode !== 'alarm') { this.mode = 'alarm'; this.h.aware = true; } }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const h = this.h;
    if (!h.hostile) { h.speed = 0; return; }
    this.t += dt;
    const heli = this.heli;
    const op = this.mode === 'alarm' ? this.pickOperator(dt) : null;
    if (op) this.engageOperator(dt, op);
    else if (this.mode === 'alarm' && heli && this.heliInPlay()) this.engageHeli(dt, heli);
    else if (this.mode === 'suspicious') this.searchStep(dt);
    else this.patrolStep(dt);
    // spotting Wraith 1 and bodies on the roof (sight lines at 10 Hz)
    this.senseAcc = (this.senseAcc || 0) + dt;
    if (this.mode !== 'alarm' && this.senseAcc >= SE.SENSE_DT) {
      const sdt = this.senseAcc;
      this.senseAcc = 0;
      if (heli && this.heliInPlay() && heli.visible) this.spot(sdt, heli);
      this.spotOperators(sdt);
      this.lookForBodies(sdt);
    }
    h.a.setLook(this.lookYaw, 0);
  }

  /** Move along the post's patrol: the pad loop, the BMU line (with a pause at each end), or a sweeping post. */
  patrolStep(dt) {
    const h = this.h, d = this.def;
    this.sweep += dt * SE.SWEEP_HZ * Math.PI * 2;
    this.aimPitch = dampAngle(this.aimPitch, SE.PATROL_PITCH * D2R, 3, dt);
    h.a.setAim(this.aimPitch, 0.8);
    if (d.loop) {
      this.loopA += SE.WALK / this.loopR * dt;
      this.placeOnRoute(dt);
      h.speed = SE.WALK;
      this.lookYaw = Math.sin(this.sweep) * SE.SWEEP_WALK * D2R;
      return;
    }
    if (d.route) {
      if (this.pause > 0) { this.pause -= dt; h.speed = 0; this.lookYaw = Math.sin(this.sweep) * SE.SWEEP * D2R; return; }
      const [a, b] = d.route, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.routeK += this.routeDir * SE.WALK / len * dt;
      if (this.routeK >= 1 || this.routeK <= 0) { this.routeK = clamp(this.routeK, 0, 1); this.routeDir *= -1; this.pause = SE.ROUTE_PAUSE; }
      this.placeOnRoute(dt);
      h.speed = this.pause > 0 ? 0 : SE.WALK;
      this.lookYaw = Math.sin(this.sweep) * SE.SWEEP_WALK * D2R;
      return;
    }
    // a post: stand and sweep the light across the night like a searchlight
    h.speed = 0;
    h.yaw = dampAngle(h.yaw, this.faceYaw + Math.sin(this.sweep * 0.5) * SE.SWEEP_BODY * D2R, 2, dt);
    this.lookYaw = Math.sin(this.sweep) * SE.SWEEP * D2R;
  }
  /** Put the sentry on his patrol line and face along it. */
  placeOnRoute(dt) {
    const h = this.h, d = this.def;
    if (d.loop) {
      const a = this.loopA, c = this.loopC;
      h.pos.x = c[0] + Math.cos(a) * this.loopR; h.pos.z = c[1] - Math.sin(a) * this.loopR;
      const want = Math.atan2(Math.sin(a), Math.cos(a));   // heading along the circle, anticlockwise from above
      h.yaw = dt ? dampAngle(h.yaw, want, 6, dt) : want;
    } else if (d.route) {
      const [a, b] = d.route, k = this.routeK;
      h.pos.x = a[0] + (b[0] - a[0]) * k; h.pos.z = a[1] + (b[1] - a[1]) * k;
      const dx = (b[0] - a[0]) * this.routeDir, dz = (b[1] - a[1]) * this.routeDir;
      const want = Math.atan2(-dx, -dz);
      h.yaw = dt ? dampAngle(h.yaw, want, 5, dt) : want;
    }
  }
  /** Suspicious: stop, look up and around, the light high; calms down after a while unless he spots something. */
  searchStep(dt) {
    const h = this.h;
    h.speed = 0;
    this.suspectT += dt;
    this.sweep += dt * SE.SWEEP_HZ * 2.2 * Math.PI * 2;
    if (this.suspectAt) {
      const want = Math.atan2(-(this.suspectAt.x - h.pos.x), -(this.suspectAt.z - h.pos.z));
      h.yaw = dampAngle(h.yaw, want + Math.sin(this.sweep * 0.4) * 0.8, 2.5, dt);
    }
    this.lookYaw = Math.sin(this.sweep) * SE.SWEEP * D2R;
    this.aimPitch = dampAngle(this.aimPitch, SE.SEARCH_PITCH * D2R, 3, dt);
    h.a.setAim(this.aimPitch, 1);
    if (this.suspectT > SE.SUSPICIOUS_FOR) { this.mode = 'patrol'; this.suspectAt = null; this.h.aware = false; }
  }

  /** The spot meter (Formulas: Sentries spotting Wraith 1). */
  spot(dt, heli) {
    const h = this.h;
    const eye = h.headAF(_m);
    _d.subVectors(heli.pos, eye);
    const dist = _d.length();
    let seeing = false;
    if (dist < SN.SPOT_RANGE) {
      _d.multiplyScalar(1 / dist);
      // the cone follows where his light points (body yaw plus the sweep), level with the horizon
      const yaw = h.yaw + this.lookYaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const cos = fx * _d.x + fz * _d.z;
      if (cos > Math.cos(SN.SPOT_FOV / 2 * D2R) && this.clearTo(eye, heli.pos, dist)) seeing = true;
    }
    if (seeing) {
      let rate = (1 / SN.SPOT_TIME) * clamp(1 - dist / SN.SPOT_RANGE, 0, 1);
      if (G.world.tower.storm.flash > 0.3) rate *= SN.LIGHTNING_SPOT;
      if (this.mode === 'suspicious') rate *= SE.SUSPICIOUS_SPOT;
      this.meter += rate * dt * (SN.ASSIST[G.difficulty] || SN.ASSIST.operator).spot;
    } else this.meter = Math.max(0, this.meter - SE.SPOT_DECAY * dt);
    this.seeing = seeing;
    if (this.meter >= 1) this.raise('spotted');
  }
  /**
   * Operators on foot in the open (the roof, the pad, a rope): Mission 1's detection formula, with his weapon light
   * standing in for a lit cabin (in its beam, in a lightning flash or firing: the lit range; otherwise the dim one).
   * Inside walking earshot he needs no cone. Half full: suspicious and turning that way; full: he radios.
   */
  spotOperators(dt) {
    const h = this.h, AI = CONFIG.ai;
    const eye = h.headAF(_m).clone();
    const yaw = h.yaw + this.lookYaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const cp = Math.cos(this.aimPitch), lx = fx * cp, ly = Math.sin(this.aimPitch), lz = fz * cp;
    const flash = G.world.tower.storm.flash > 0.3;
    let rate = 0, seen = null;
    for (const p of G.players.values()) {
      const b = p.hwBody;
      if (!b || !b.exposed || !b.alive) continue;
      _d.subVectors(b.chest, eye);
      const d = _d.length();
      if (d < 1e-3) continue;
      const fired = G.time - (b.firedAt ?? -99) < 0.2;
      const beam = d < SE.BEAM_LEN && (_d.x * lx + _d.y * ly + _d.z * lz) / d > Math.cos(Math.atan(SE.BEAM_R / SE.BEAM_LEN));
      const lit = beam || flash || fired;
      const range = lit ? AI.RANGE_LIT : AI.RANGE_DIM;
      if (d > (fired ? Math.max(range, AI.RANGE_LIT) : range)) continue;
      const heard = d < (b.still ? 0 : b.running ? AI.HEAR.run : b.crouch ? AI.HEAR.crouch : AI.HEAR.walk);
      const flat = Math.hypot(_d.x, _d.z) || 1;
      if (!heard && d > 1.2 && (fx * _d.x + fz * _d.z) / flat < Math.cos(AI.FOV_DEG / 2 * D2R)) continue;
      if (!G.world.tower.space.los(eye, b.chest)) continue;
      const distF = Math.pow(clamp(1 - d / range, 0, 1), 0.7);
      const lightF = fired || flash ? 1.6 : lit ? 1.0 : 0.5;
      const stanceF = b.crouch ? 0.6 : 1.0;
      const moveF = b.still ? 0.8 : b.running ? 1.4 : 1.0;
      const r = (1 / AI.DETECT_TIME) * Math.max(distF, fired ? 0.35 : 0) * lightF * stanceF * moveF;
      if (r > rate) { rate = r; seen = b; }
    }
    if (seen) this.opMeter = (this.opMeter || 0) + rate * dt;
    else this.opMeter = Math.max(0, (this.opMeter || 0) - AI.DETECT_DECAY * dt);
    if (seen && this.mode === 'patrol' && this.opMeter >= AI.SUSPICIOUS_AT) this.suspect(seen.chest);
    if (this.opMeter >= 1) this.raise('squad');
  }
  /**
   * A noise the squad made (Mission 1's noise event: { pos, radius, kind, by }): inside its radius a loud one (an
   * unsuppressed shot, a flashbang) has him radio at once; a quiet one (a suppressed shot, a knife, a shout) makes
   * him suspicious and turns him to it.
   */
  hear(e) {
    const h = this.h;
    if (!h.hostile || this.mode === 'alarm') return;
    const d = Math.hypot(e.pos.x - h.pos.x, e.pos.y - h.pos.y, e.pos.z - h.pos.z);
    if (d > e.radius) return;
    if (e.radius >= CONFIG.ai.HEAR.flash) this.raise('heard');
    else if (this.mode === 'patrol') this.suspect(e.pos);
  }
  /** A clear line from his eyes to the helicopter (the pad, the plant housing and the mast block it; rain doesn't). */
  clearTo(eye, target, dist) {
    const sp = G.world.tower.space;
    _w.subVectors(target, eye).multiplyScalar(1 / dist);
    return !sp.raycast(eye, _w, Math.min(dist, SE.LOS_MAX), _hit, { skipGlass: true });
  }
  /** One of his own down where he can see: suspicious at once, then the radio after a moment's reaction. */
  lookForBodies(dt) {
    const h = this.h;
    if (this.t < 1) return;
    for (const o of G.hijackers) {
      if (o === h || o.alive || !o.ragdoll || o.seenBy || o.gone) continue;
      const dx = o.pos.x - h.pos.x, dz = o.pos.z - h.pos.z, d = Math.hypot(dx, dz);
      if (d > SE.BODY_RANGE || Math.abs(o.floorY - h.floorY) > 4) continue;
      const yaw = h.yaw + this.lookYaw;
      if ((-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (d || 1) < Math.cos(SE.BODY_FOV / 2 * D2R)) continue;
      if (!this.clearTo(h.headAF(_m), _v.copy(o.pos).setY(o.floorY + 0.3), Math.hypot(d, h.pos.y + 1.6 - o.floorY - 0.3))) continue;
      this.bodySeen += dt;
      if (this.mode === 'patrol') this.suspect(o.pos);
      if (this.bodySeen > SE.BODY_REACT) { o.seenBy = h.id; this.raise('body'); }
      return;
    }
  }

  // ---------------------------------------------------------------- ALARM: firing at Wraith 1
  engageHeli(dt, heli) {
    const h = this.h;
    h.speed = 0;
    // face it and raise the rifle at it
    _d.subVectors(heli.pos, h.pos);
    const want = Math.atan2(-_d.x, -_d.z);
    h.yaw = dampAngle(h.yaw, want, 4, dt);
    this.lookYaw = dampAngle(this.lookYaw, 0, 6, dt);
    const elev = Math.atan2(_d.y - 1.4, Math.hypot(_d.x, _d.z));
    this.aimPitch = dampAngle(this.aimPitch, clamp(elev, -0.3, 1.1), 5, dt);
    h.a.setAim(this.aimPitch, 1);
    if (Math.abs(wrapAngle(want - h.yaw)) > 0.35) return;
    // bursts, with gaps between them
    const F = this.fire;
    F.next -= dt;
    if (F.next > 0) return;
    if (F.burst <= 0) F.burst = Math.round(rand(SE.BURST[0], SE.BURST[1]));
    this.shootHeli(heli);
    F.burst--;
    F.next = F.burst > 0 ? 60 / HW.weapons.ar9.rpm : rand(SE.BURST_GAP[0], SE.BURST_GAP[1]);
  }

  // ---------------------------------------------------------------- ALARM: firing at the squad on the ropes and the roof
  /**
   * The operator to shoot at: the nearest one in the open (on a rope or the roof, see Player.hwBody) with a clear line,
   * re-chosen twice a second. Returns the target's hwBody, or null.
   */
  pickOperator(dt) {
    this.pickT = (this.pickT || 0) - dt;
    if (this.pickT > 0) return this.target && this.target.exposed && this.target.alive ? this.target : null;
    this.pickT = 0.5;
    const h = this.h, sp = G.world.tower.space;
    const eye = _w.copy(h.pos); eye.y += 1.55;
    let best = null, bd = SE.SHOOT_RANGE;
    for (const p of G.players.values()) {
      const b = p.hwBody;
      if (!b || !b.exposed || !b.alive) continue;
      const d = eye.distanceTo(b.chest);
      if (d < bd && sp.los(eye, b.chest)) { bd = d; best = b; }
    }
    this.target = best;
    return best;
  }
  engageOperator(dt, b) {
    const h = this.h;
    h.speed = 0;
    _d.subVectors(b.chest, h.pos);
    const want = Math.atan2(-_d.x, -_d.z);
    h.yaw = dampAngle(h.yaw, want, 5, dt);
    this.lookYaw = dampAngle(this.lookYaw, 0, 6, dt);
    const elev = Math.atan2(_d.y - 1.4, Math.hypot(_d.x, _d.z));
    this.aimPitch = dampAngle(this.aimPitch, clamp(elev, -0.9, 1.2), 6, dt);
    h.a.setAim(this.aimPitch, 1);
    if (Math.abs(wrapAngle(want - h.yaw)) > 0.3) return;
    const F = this.fire;
    F.next -= dt;
    if (F.next > 0) return;
    if (F.burst <= 0) F.burst = Math.round(rand(SE.BURST[0], SE.BURST[1]));
    this.shootOperator(b);
    F.burst--;
    F.next = F.burst > 0 ? 60 / HW.weapons.ar9.rpm : rand(SE.BURST_GAP[0], SE.BURST_GAP[1]);
  }
  /**
   * One AR-9 round at an operator: Mission 1's hit roll (difficulty accuracy x sqrt(1 - d / 45), moving x0.75, running
   * x0.5), x0.5 at a rider on a rope, x0.7 from inside a rotor's wash. A hit lands on a rolled body part; a miss
   * strikes within 0.6 m of them.
   */
  shootOperator(b) {
    const h = this.h, def = CONFIG.weapons.ar9, AIc = CONFIG.ai;
    const muzzle = this.muzzle(_m).clone();
    const d = muzzle.distanceTo(b.chest);
    const acc = (DIFFICULTY[G.difficulty] || DIFFICULTY.operator).accuracy;
    const wash = G.world.tower.fleet.wash.accuracyMult(h.pos);
    const moveF = b.still ? 1 : b.running ? 0.5 : 0.75;
    // the Pointman's raised shield, facing him, takes 70% off the chance (Mission 1's roll); the hit says so
    const facing = b.shield && (-Math.sin(b.yaw || 0) * (h.pos.x - b.chest.x) - Math.cos(b.yaw || 0) * (h.pos.z - b.chest.z)) / (Math.hypot(h.pos.x - b.chest.x, h.pos.z - b.chest.z) || 1) > 0.5;
    const chance = acc * Math.sqrt(clamp(1 - d / SE.HIT_RANGE, 0, 1)) * moveF * (b.onRope ? HW.hostiles.ROPE_HIT : 1) * wash * (facing ? 0.3 : 1);
    const dir = _d.subVectors(b.chest, muzzle).normalize().clone();
    G.fx.muzzle(muzzle, dir, SE.FLASH_SCALE * 0.6, false);
    h.a.kick(0.5);
    G.audio.sfx('hwAR9', { pos: muzzle, gain: 0.95, rate: rand(0.95, 1.05), ref: 8 });
    G.bus.emit('npc:shot', { id: h.id, target: b.id, pos: muzzle, dir });
    const ow = G.phases && G.phases.overwatch;
    if (Math.random() < chance) {
      const R = AIc.PART_ROLL, headP = G.difficulty === 'tierOne' ? AIc.HEAD_ROLL_TIER_ONE : R.head, r = Math.random();
      const part = r < headP ? 'head' : r < headP + R.torso ? 'chest' : r < headP + R.torso + R.arms ? 'arm' : 'leg';
      const mult = part === 'head' ? def.head : part === 'chest' ? 1 : 0.75;
      if (ow) ow.tracers.add(muzzle, b.chest, SE.TRACER_SPEED, 6, [1, 0.75, 0.45]);
      if (b.player && b.player.local) b.player.damage(def.damage * mult, { part, dir, from: muzzle, weapon: 'ar9', by: h.id, onRope: b.onRope, shieldChecked: true });
      else G.bus.emit('npc:hit', { target: b.id, amount: def.damage * mult, info: { part, weapon: 'ar9', by: h.id } });
      return;
    }
    _v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.25, AIc.MISS_RADIUS));
    const aim = _w.copy(b.chest).add(_v);
    const md = aim.sub(muzzle).normalize();
    const space = G.world.tower.space, env = space.raycast(muzzle, md, 120, _hit);
    const end = env ? env.point.clone() : muzzle.clone().addScaledVector(md, 120);
    if (ow) ow.tracers.add(muzzle, end, SE.TRACER_SPEED, 6, [1, 0.75, 0.45]);
    // a miss into breakable glass cracks or shatters it (the round's effect is the glass's own); anything else gets its impact
    if (env && env.pane && env.surface === 'glass') space.throughGlass(env, md, { weapon: 'ar9', damage: def.damage }, { id: h.id });
    else if (env) G.fx.impact(env.point.clone(), env.normal.clone(), impactSurface(env.surface), md.clone(), { gain: 0.5 });
    if (b.player && b.player.local && d > 2 && Math.random() < 0.4) G.audio.sfx('hwSnap', { gain: 0.5, rate: rand(0.9, 1.15) });
  }
  muzzle(out) {
    const w = this.h.weapon, s = w && w.userData.sockets && w.userData.sockets.muzzle;
    if (!s) return this.h.chestAF(out);
    w.updateMatrixWorld(true);
    return out.copy(s.pos).applyMatrix4(w.matrixWorld);
  }
  /** One AR-9 round at Wraith 1: the hit-chance formula, a hull point if it hits; a tracer either way. */
  shootHeli(heli) {
    const h = this.h;
    const muzzle = this.muzzle(_m).clone();
    const aim = _v.copy(heli.pos).add(_w.set(rand(-1, 1), rand(0.4, 1.8), rand(-2.5, 2.5)));
    const dir = _d.subVectors(aim, muzzle).normalize().clone();
    const d = muzzle.distanceTo(heli.pos);
    G.fx.muzzle(muzzle, dir, SE.FLASH_SCALE, false);
    h.a.kick(0.5);
    G.audio.sfx('hwAR9', { pos: muzzle, gain: 0.9, rate: rand(0.95, 1.05), ref: 8 });
    const hit = Math.random() < HE.HIT_CHANCE * clamp(1 - d / HE.HIT_RANGE, 0, 1);
    G.bus.emit('npc:shot', { id: h.id, target: 'wraith1', pos: muzzle, dir, hit });
    if (G.phases && G.phases.onHeliFire) G.phases.onHeliFire(h, muzzle, dir, hit, heli);
  }
}

// ================================================================ inside the tower: mercenaries, the Heavy, the drill tech
const HO = HW.hostiles, PW = HO.POWER, GR = HO.GRENADE, HV = HO.heavy;
const COS_LIGHT = Math.cos(PW.cone / 2 * D2R);
const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Vector3();
/** Rounds that armour can stop (not blades, blasts or falls). */
const BULLETS = new Set(['mk7', 'p9', 'mr12', 'smg', 'pistol', 'ar9', 'k60', 'rookPistol']);
/** The fights the floors make: the Sky Lounge's hall and mezzanine are one, and so are the roof and its helipad. */
export function fightZone(id) { return id === 'f60' || id === 'f61' ? 'lounge' : id === 'pad' ? 'roof' : id; }
/** The fight zone of a point in the tower (TF), or null outside. */
export function zoneOf(p) { const L = G.world.tower && G.world.tower.space.levelAt(p.x, p.y + 0.3, p.z); return L ? fightZone(L.id) : null; }
function opOf(id) { for (const o of ops) if (o.id === id) return o; return null; }

/** Who took the gala's first hostages: G4, then G5 (each once), before anyone else may. */
const FIRST = { taken: new Set() };
export function resetHostages() {
  FIRST.taken.clear();
  AIShared.hostage = null; AIShared.voiceAt = -99;
  const sp = G.world.tower && G.world.tower.space;
  if (sp) for (const L of sp.order) for (const c of L.cover || []) c.taken = null;
}

/**
 * A mercenary's body (Mission 1's Hijacker) with Mission 2's armour: a merc's plate takes chest and belly rounds
 * x0.6 and his helmet stops a P9 headshot from beyond 10 m (a chest hit, sparks, no blood); the Heavy's armour takes
 * torso rounds x0.4 and his visor stops the first head hit from anything but the MR-12 (the second goes through and
 * kills); he flinches at 0.3x. The drill tech wears none.
 */
export class Merc extends Hijacker {
  constructor(opts) {
    super(opts);
    this.role = opts.role || 'merc';
    const H = HO[this.role] || HO.merc;
    this.flinch = H.flinch ?? 1;
    this.visor = this.role === 'heavy' ? H.visorHits - 1 : 0;
    this.level = opts.level || null;
  }
  takeHit(h) {
    if (this.alive && BULLETS.has(h.weapon)) this.armour(h);
    return super.takeHit(h);
  }
  armour(h) {
    const W = CONFIG.weapons, H = HO[this.role] || HO.merc;
    const torso = h.part === 'chest' || h.part === 'belly';
    if (this.role === 'merc') {
      if (torso) h.damage *= H.plate;
      else if (h.part === 'head' && h.weapon === 'p9' && h.distance > HO.HELMET_RANGE) {
        h.damage = h.damage / W.p9.head * W.PART_MULT.chest * H.plate;
        h.part = 'chest'; h.blunt = true;
        G.audio.sfx('metal', { pos: h.point.clone(), gain: 0.7, rate: 1.4 });
      }
    } else if (this.role === 'heavy') {
      if (torso) h.damage *= H.torso;
      else if (h.part === 'head') {
        if (h.weapon !== 'mr12' && this.visor > 0) {
          this.visor--;
          h.damage = 0; h.blunt = true;
          G.audio.sfx('hwGlassCrack', { pos: h.point.clone(), gain: 0.9, rate: 0.8 });
        } else h.damage = Math.max(h.damage, this.health + 1);
      }
    }
  }
}

/**
 * A Kestrel mercenary: Mission 1's hijacker brain (patrols and posts, the detection meter, cover, peeks and bursts,
 * morale and surrender, the hostage shield) on his own floor's grid, pathfinder and cover points, plus:
 *  - the AR-9 (30 rounds at 700 rpm, 18 damage) and his weapon light, switched on in the power cut;
 *  - the power cut's sight: 25 m inside the light's 30-degree cone and 10 m outside it, detection x0.6, and x0.6 on
 *    his hit chance against an operator wearing NVGs (half again at a rider on a rope);
 *  - hearing only his own fight (the Sky Lounge's two levels are one), every radius halved in the plant room;
 *  - one frag on Operator and Tier One, thrown at a player who has held the same spot behind cover for 4 s within 15 m;
 *  - the second man on a target going round by the mezzanine stairs (or across the glass bridge) to the other level;
 *  - G4 and G5 taking the first hostages from the kneeling guests (G4 first);
 *  - G10 waiting in the kitchen until 20 s after the window breach.
 */
export class MercBrain extends HijackerBrain {
  /** o: Mission 1's brain options plus { level, frags, wait (seconds after the lounge breach) } */
  constructor(h, o = {}) {
    super(h, o);
    this.level = o.level;
    this.zone = fightZone(o.level.id);
    this.frags = o.frags || 0;
    this.light = fitWeaponLight(h);
    if (this.light) this.light.set(false);
    this.camp = { id: null, x: 0, z: 0, t: 0 };
    this.link = null;                 // { link, end, s, dir, to } while going round by the stairs
    this.wait = o.wait || 0;
    if (this.wait) this.mode = 'kitchen';
    this.throwAt = 0; this.throwTo = null;
  }
  get pf() { return this.level.pf; }
  get grid() { return this.level.grid; }
  get coverPoints() { return this.level.cover; }
  get dark() { return G.world.cabin.mode === 'dark'; }

  // ---------------------------------------------------------------- his rifle
  gunId() { return this.h.weaponId; }
  gunSound(wid) { return wid === 'k60' ? 'hwK60' : 'hwAR9'; }
  chanceMult(o) {
    let k = 1;
    if (this.dark && o.nvg) k *= PW.nvgAccuracy;
    const b = o.p && o.p.hwBody;
    if (b && b.onRope) k *= HO.ROPE_HIT;
    return k;
  }
  missImpact(env, md) {
    const sp = G.world.cabin, wid = this.gunId();
    if (env.pane && env.surface === 'glass') sp.throughGlass(env, md, { weapon: wid, damage: CONFIG.weapons[wid].damage }, { id: this.h.id });
    else G.fx.impact(env.point.clone(), env.normal.clone(), impactSurface(env.surface), md.clone(), { gain: 0.5 });
  }

  // ---------------------------------------------------------------- sight and hearing
  /** Where his weapon light points (TF unit vector): along the rifle, or his facing without one. */
  lightDir(out) {
    const g = this.light && this.light.group;
    if (g) { const m = g.matrixWorld.elements; out.set(-m[8], -m[9], -m[10]); const l = out.length(); if (l > 1e-4) return out.multiplyScalar(1 / l); }
    const y = this.h.yaw + this.lookOff;
    return out.set(-Math.sin(y), 0, -Math.cos(y));
  }
  see(o, c, wide) {
    const yaw = this.h.yaw + this.lookOff;
    if (!this.dark) { c.lit = null; return canSee(this.eye, yaw, o, c, wide); }
    _e.subVectors(o.chest, this.eye);
    const d = _e.length() || 1;
    c.lit = this.lightDir(_f).dot(_e) / d > COS_LIGHT;
    return canSee(this.eye, yaw, o, c, wide, c.lit ? PW.lit : PW.dark);
  }
  rate(o, c) {
    if (c.lit === null || c.lit === undefined) return seeRate(c.d, o, c.low);
    return seeRate(c.d, o, c.low, c.lit ? PW.lit : PW.dark, c.lit) * PW.detect;
  }
  /** Is a point in his fight (the same floor, or either level of the Sky Lounge)? */
  inZone(p) { return zoneOf(p) === this.zone; }
  hear() {
    const h = this.h, pf = this.pf, AIc = CONFIG.ai;
    const k = this.level.id === 'f63' ? HO.PLANT_HEAR : 1;
    const far = (x, z, R, lv) => lv && pf.distance(h.pos.x, h.pos.z, x, z, R * AIc.HEAR_PATH_MULT) > R * AIc.HEAR_PATH_MULT;
    for (const n of noises) {
      if (n.t <= this.lastNoiseT || n.by === h.id) continue;
      if (!this.inZone(n.pos)) continue;
      const R = n.radius * k, d = Math.hypot(n.pos.x - h.pos.x, n.pos.z - h.pos.z);
      if (d > R) continue;
      if (d > 1.5 && far(n.pos.x, n.pos.z, R, this.sameLevel(n.pos))) continue;
      this.onNoise(n);
    }
    this.lastNoiseT = G.time;
    if (this.mode === 'combat' || this.mode === 'shield') return;
    for (const o of ops) {
      if (!o.noise || !this.inZone(o.pos)) continue;
      const R = o.noise * k, d = Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z);
      if (d > R) continue;
      if (d > 1.2 && far(o.pos.x, o.pos.z, R, this.sameLevel(o.pos))) continue;
      this.onNoise({ pos: o.pos, radius: R, kind: 'step', by: o.id });
    }
  }
  sameLevel(p) { return G.world.cabin.levelAt(p.x, p.y + 0.3, p.z) === this.level; }

  // ---------------------------------------------------------------- events
  /** The floor was breached (the window charges, the lift doors): ALERT, looking at where it came from. */
  onBreach(panes) {
    let c = null;
    if (panes && panes.length) {
      c = new THREE.Vector3();
      for (const p of panes) c.add(p.centre);
      c.multiplyScalar(1 / panes.length);
    } else if (this.level.id === 'f59') c = new THREE.Vector3(...HW.vault.BREACH);
    if (this.mode === 'kitchen') return;
    this.onAlarm(c);
  }
  onAlarm(pos) { if (this.mode !== 'kitchen') super.onAlarm(pos); }
  onFlash(pos) { if (this.mode !== 'kitchen') super.onFlash(pos); }
  onShout(d) { if (this.mode !== 'kitchen') super.onShout(d); }
  onAllyDown(d) { if (this.mode !== 'kitchen' && this.inZone(d.pos.clone().setY((d.pos.y ?? 0) + 0.5))) super.onAllyDown(d); }
  engage(o, why) {
    if (this.mode === 'kitchen') return;
    const was = this.mode, ra = this.reactAt;
    super.engage(o, why);
    if (was !== 'combat' && was !== 'shield' && was !== 'rush') { this.reactAt = Math.max(this.reactAt, ra); this.nextShot = Math.max(this.nextShot, this.reactAt); }
  }
  onDeath(h) {
    super.onDeath(h);
    if (this.light) this.light.set(false);
    if (this.link) this.link = null;
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const h = this.h;
    if (this.light) this.light.set(this.dark && h.hostile && this.mode !== 'kitchen');
    if (this.mode === 'kitchen') { this.stepKitchen(); return; }
    if (this.throwTo && G.time >= this.throwAt) this.release();
    super.step(dt);
  }
  /** G10 waits among the kitchen's steel until 20 s after the window breach, then comes out looking for the squad. */
  stepKitchen() {
    const h = this.h, at = G.mission.highwire && G.mission.highwire.loungeBreachAt;
    h.speed = 0; h.aware = false;
    if (at === undefined || at === null || G.time - at < this.wait) return;
    this.mode = 'idle';
    h.aware = true;
    const near = this.nearestOp(60);
    if (near) { this.engage(near, 'ambush'); this.reactAt = G.time + this.diff.reaction; }
    else this.goSearch(new THREE.Vector3(0, HW.levels.f60.floor, 10));
  }
  nearestOp(maxD) {
    let best = null, bd = maxD;
    for (const o of ops) { if (o.down || !this.inZone(o.pos)) continue; const d = Math.hypot(o.pos.x - this.h.pos.x, o.pos.z - this.h.pos.z); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  think(tdt) {
    if (this.link && this.link.on) { this.h.headAF(this.eye); return; }
    super.think(tdt);
  }
  thinkCombat(tdt, best) {
    if (this.link) { this.thinkLink(); return; }
    super.thinkCombat(tdt, best);
    if (this.mode !== 'combat' || this.h.state !== 'active') return;
    this.thinkFrag(tdt);
    this.thinkFlank();
  }

  // ---------------------------------------------------------------- frags
  /** A player holding one spot behind cover within 15 m for more than 4 s gets a frag (one per merc). */
  thinkFrag(tdt) {
    if (this.frags <= 0 || this.throwTo || this.hostage) return;
    const o = opOf(this.targetId);
    if (!o || o.down) { this.camp.t = 0; return; }
    const C = this.camp;
    if (C.id !== o.id || Math.hypot(o.pos.x - C.x, o.pos.z - C.z) > GR.camp) { C.id = o.id; C.x = o.pos.x; C.z = o.pos.z; C.t = 0; return; }
    const c = this.seen.get(o.id);
    const behind = !this.tVisible || (o.crouch && c && c.low);
    if (!behind) return;
    C.t += tdt;
    if (C.t < GR.cover) return;
    // on his own floor, or down from the mezzanine into the hall (never lobbed up onto a balcony)
    const h = this.h, d = Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z), dy = o.pos.y - h.floorY;
    if (d > GR.range || d < 3 || dy > 1.5 || dy < -5) return;
    // never into his own: nobody of his within the blast of where it will land
    for (const x of G.hijackers) if (x !== h && x.hostile && x.pos.distanceTo(o.pos) < GR.radius) return;
    // a clear lob: over whatever they are hiding behind (a line from his hand to a point 1.8 m above them)
    h.headAF(_g);
    if (!G.world.cabin.los(_g, _e.copy(o.pos).setY(o.pos.y + 1.8))) return;
    // where it is aimed: their spot, missed by up to 2.2 m x (1 - accuracy)
    const miss = GR.aim * (1 - this.diff.accuracy) * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    this.throwTo = new THREE.Vector3(o.pos.x + Math.cos(a) * miss, o.pos.y, o.pos.z + Math.sin(a) * miss);
    this.throwAt = G.time + GR.release;
    this.frags--;
    C.t = 0;
    h.a.play('throw', { fade: 0.08 });
    G.audio.sfx('flashPin', { pos: h.pos.clone().setY(h.pos.y + 1.3), gain: 0.7 });
    AIShared.say('hj_flash', h, true);
  }
  /** The frag leaves his hand (the throw's release). */
  release() {
    const h = this.h, to = this.throwTo;
    this.throwTo = null;
    if (!h.hostile || !G.phases || !G.phases.grenades) return;
    const hand = h.c.joints.handR;
    hand.updateMatrixWorld(true);
    const from = hand.getWorldPosition(new THREE.Vector3());
    G.phases.grenades.throwFrag(from, to, h.id);
  }

  // ---------------------------------------------------------------- the other level of the Sky Lounge
  /** The second man on a target that went out of his sight on the other level goes round by the nearer stairs. */
  thinkFlank() {
    if (!this.flank || this.zone !== 'lounge' || this.hostage) return;
    if (G.time - this.lastSeenT < HO.FLANK_AFTER) return;
    const sp = G.world.cabin, T = this.lastSeen;
    const LT = sp.levelAt(T.x, T.y + 0.3, T.z);
    if (!LT || LT === this.level || fightZone(LT.id) !== this.zone) return;
    let best = null, bs = Infinity;
    for (const l of this.level.links) {
      if (l.blocked || l.kind !== 'stairs' || (l.from !== LT.id && l.to !== LT.id)) continue;
      const mine = Math.abs(l.pts[0].y - this.level.y) < 0.6 ? 0 : l.pts.length - 1;
      const a = l.pts[mine], b = l.pts[l.pts.length - 1 - mine];
      const s = this.pf.distance(this.h.pos.x, this.h.pos.z, a.x, a.z, 60) + l.len + Math.hypot(b.x - T.x, b.z - T.z);
      if (s < bs) { bs = s; best = { link: l, end: mine }; }
    }
    if (!best) return;
    const a = best.link.pts[best.end];
    if (this.cover) { if (this.cover.ref) this.cover.ref.taken = null; this.cover = null; }
    this.atCover = false; this.crouchWanted = false;
    this.link = { link: best.link, end: best.end, on: false, s: 0, to: LT };
    this.faceYaw = null;
    if (!this.moveTo(a.x, a.z, CONFIG.ai.ALERT_SPEED, () => this.startLink())) this.link = null;
    else if (Math.random() < 0.5) AIShared.say('hj_cover', this.h);
  }
  /** On the way to the stairs: carry on unless the target shows himself again. */
  thinkLink() {
    const L = this.link;
    if (!L.on && this.tVisible) { this.link = null; this.coverT = 0; this.path = null; }
  }
  startLink() {
    const L = this.link;
    if (!L) return;
    L.on = true;
    L.s = L.end === 0 ? 0 : L.link.len;
    L.dir = L.end === 0 ? 1 : -1;
    this.path = null;
  }
  /** Walking the stairs: along the link's line with its height, then off on to the other level. */
  stepLink(dt) {
    const L = this.link, h = this.h, sp = CONFIG.ai.ALERT_SPEED * 0.8;
    L.s += L.dir * sp * dt;
    const done = L.dir > 0 ? L.s >= L.link.len : L.s <= 0;
    L.link.at(clamp(L.s, 0, L.link.len), _e);
    const dx = _e.x - h.pos.x, dz = _e.z - h.pos.z;
    if (Math.abs(dx) + Math.abs(dz) > 1e-4) this.moveYaw = Math.atan2(-dx, -dz);
    h.pos.copy(_e); h.floorY = _e.y;
    h.yaw = dampAngle(h.yaw, this.moveYaw, 8, dt);
    h.speed = sp; h.crouch = false;
    if (!done) return;
    this.level = L.to;
    h.level = L.to; h.grid = L.to.grid;
    h.pos.y = h.floorY = L.to.floorHeight(h.pos.x, h.pos.z);
    this.link = null;
    this.coverT = 0; this.path = null;
    this.lastSeenT = Math.max(this.lastSeenT, G.time - 4.5);   // hunt from here
  }

  // ---------------------------------------------------------------- movement on his floor
  move(dt) {
    if (this.link && this.link.on) { this.stepLink(dt); return; }
    super.move(dt);
    const h = this.h, y = this.level.floorHeight(h.pos.x, h.pos.z);
    h.pos.y = y; h.floorY = y;
  }

  // ---------------------------------------------------------------- the gala's hostages
  /**
   * G4 then G5 drag a kneeling guest up as a shield as soon as they fight a player they can see within 15 m (a guest
   * within 3.2 m of them); everyone else follows Mission 1's rule (below half health, a player within 6 m, a guest
   * within 1.5 m) once G4 and G5 have had their turn.
   */
  tryHostage() {
    const h = this.h, F = this.def.hostage || 0, AIc = CONFIG.ai;
    if (this.zone !== 'lounge' || !G.passengers || AIShared.hostage || h.state !== 'active') return false;
    if (F) {
      if (FIRST.taken.has(F)) return super.tryHostage();
      if (F === 2 && !this.firstDone(1)) return false;
      const o = opOf(this.targetId);
      if (!o || !this.tVisible || o.down || Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z) > HO.HOSTAGE_FIRST.sight) return false;
      const pax = G.passengers.nearestFree(h.pos, HO.HOSTAGE_FIRST.reach);
      if (!pax) return false;
      FIRST.taken.add(F);
      return this.grab(pax);
    }
    if (!this.firstDone(1) || !this.firstDone(2)) return false;
    if (h.health >= h.maxHealth * AIc.HOSTAGE_HEALTH) return false;
    return super.tryHostage();
  }
  /** G4 (1) or G5 (2) has had his turn: taken one, or out of the fight, or not on this difficulty. */
  firstDone(F) {
    if (FIRST.taken.has(F)) return true;
    const x = G.hijackers.find((q) => q.brain && q.brain.def && q.brain.def.hostage === F);
    return !x || !x.hostile;
  }
  grab(pax) {
    const h = this.h;
    const hs = G.passengers.grab(pax, h);
    if (!hs) return false;
    this.hostage = hs; AIShared.hostage = this;
    this.mode = 'shield'; this.path = null; h.speed = 0;
    if (this.cover) { if (this.cover.ref) this.cover.ref.taken = null; this.cover = null; }
    this.crouchWanted = false;
    this.grabT = 1.0;
    h.a.stop('upper', 0.1);
    h.a.play('hostageGrab', { fade: 0.1 });
    AIShared.say('hj_hostage', h, true);
    G.bus.emit('hijacker:hostage', { id: h.id, pax: pax.index });
    return true;
  }
}

/**
 * The Heavy: the K-60 (100 rounds at 900 rpm, 22 damage) fired in sustained 3 to 5 s bursts at his target, or at
 * where they were last seen to keep their head down; he walks in at 0.7 m/s and never takes cover, and morale means
 * nothing to him until he is below 30% health. Every round passing within 2 m of a player fills their suppression
 * meter (+25).
 */
export class HeavyBrain extends MercBrain {
  constructor(h, o = {}) {
    super(h, Object.assign({}, o, { frags: 0 }));
    this.burstEnd = 0;
    h.a.setLocoClips('idle', 'lmgWalk', 'lmgWalk');
  }
  moveTo(x, z, speed, onArrive = null, stopShort = 0) { return super.moveTo(x, z, Math.min(speed, HV.speed), onArrive, stopShort); }
  pickCover() { if (this.cover && this.cover.ref) this.cover.ref.taken = null; this.cover = null; this.atCover = false; }
  firm() { return this.h.health > this.h.maxHealth * HV.moraleBelow; }
  addMorale(dv) { if (this.firm()) return; super.addMorale(dv); }
  checkSurrender() { if (this.firm()) { this.h.morale = 100; return false; } return super.checkSurrender(); }
  tryHostage() { return false; }
  thinkFlank() {}
  /**
   * Alerted with nobody in sight: no cover to hold, so he walks in on the place the trouble came from (under the
   * mezzanine, the same spot on his own floor) at his own pace, stopping within close range, until he sees someone.
   */
  thinkSearch(tdt) {
    const h = this.h, ap = this.alarmPoint;
    if (!ap) return;
    const d = Math.hypot(ap.x - h.pos.x, ap.z - h.pos.z);
    this.faceYaw = Math.atan2(-(ap.x - h.pos.x), -(ap.z - h.pos.z));
    if (d <= HV.close) { this.path = null; return; }
    if (this.path && Math.hypot(this.path.goalX - ap.x, this.path.goalZ - ap.z) <= 1.5) return;
    if ((this.coverT -= tdt) > 0) return;
    // a point he cannot reach (the pathfinder has none): try again in a moment rather than every step
    if (!this.moveTo(ap.x, ap.z, HV.speed, null, HV.close)) this.coverT = 1;
  }
  thinkCombat(tdt, best) {
    const h = this.h;
    let o = opOf(this.targetId);
    if ((!o || o.down || !this.tVisible) && best && best.id !== this.targetId && G.time - this.lastSeenT > 1.5) { this.targetId = best.id; o = best; this.tVisible = true; }
    if (o && this.tVisible) { this.lastSeen.copy(o.pos); this.lastSeenT = G.time; }
    const T = this.lastSeen, lost = G.time - this.lastSeenT, d = Math.hypot(T.x - h.pos.x, T.z - h.pos.z);
    this.crouchWanted = false; this.atCover = false; this.peeking = true;
    if (lost > 25) { this.mode = 'search'; this.alarmPoint = T.clone(); this.searched = false; this.coverT = 0; return; }
    // walk in on them, firing; stop at close range while they are in sight
    if (this.tVisible && d < HV.close) this.path = null;
    else if (d > 1.5 && (!this.path || Math.hypot(this.path.goalX - T.x, this.path.goalZ - T.z) > 1.5)) this.moveTo(T.x, T.z, HV.speed, null, 1.2);
    this.faceYaw = Math.atan2(-(T.x - h.pos.x), -(T.z - h.pos.z));
  }
  /** Sustained bursts: 3 to 5 s of fire, then a pause; at the last place he saw them for 4 s after losing sight. */
  fire() {
    const h = this.h;
    const fighting = this.mode === 'combat' || h.state === 'wounded';
    if (!fighting || !h.weapon || !h.weapon.parent || this.reloading) return;
    if (G.time < this.reactAt || h.a.isPlaying('flashedStagger') || h.flashed > 1) return;
    const o = opOf(this.targetId);
    const vis = o && this.tVisible && !o.down, recent = G.time - this.lastSeenT < HV.blindFor;
    if (!vis && !recent) { this.burstEnd = 0; return; }
    const T = vis ? o.pos : this.lastSeen;
    const yawTo = Math.atan2(-(T.x - h.pos.x), -(T.z - h.pos.z));
    if (Math.abs(wrapAngle(yawTo - h.yaw)) > 0.45) return;
    if (G.time >= this.burstEnd) {
      if (G.time < this.nextShot) return;
      this.burstEnd = G.time + rand(HV.burst[0], HV.burst[1]);
    }
    if (G.time < this.nextShot) return;
    const def = CONFIG.weapons.k60;
    if (vis) this.shoot(o, 'k60');
    else this.blindFire(_g.set(T.x, (T.y || h.pos.y) + 1.2, T.z));
    this.mag--;
    this.nextShot = G.time + 60 / def.rpm;
    if (this.mag <= 0) {
      this.reloading = true; this.reloadUntil = G.time + def.reload; this.burstEnd = 0;
      h.a.play('reloadTactical', { fade: 0.1 });
      this.nextShot = this.reloadUntil + 0.3;
      return;
    }
    if (G.time >= this.burstEnd) this.nextShot = G.time + rand(HV.gap[0], HV.gap[1]);
  }
  chanceMult(o) { return super.chanceMult(o) * HV.accuracy; }
  shoot(o, wid) {
    const m = this.muzzleAF(_m).clone();
    super.shoot(o, wid);
    suppressAlong(m, o.chest);
  }
  /** A round at the place he last saw them: it strikes whatever is there; nobody is aimed at, but heads go down. */
  blindFire(at) {
    const h = this.h, muzzle = this.muzzleAF(_m).clone();
    _v.set(rand(-1, 1), rand(-0.5, 1), rand(-1, 1)).multiplyScalar(0.8);
    const md = _d.copy(at).add(_v).sub(muzzle).normalize().clone();
    G.audio.sfx('hwK60', { pos: muzzle, gain: 0.95, rate: rand(0.95, 1.05) });
    G.fx.muzzle(muzzle, md, 1.1, false);
    h.a.kick(0.5);
    G.bus.emit('noise', { pos: muzzle.clone(), radius: CONFIG.ai.HEAR.loud, kind: 'hjshot', by: h.id });
    G.bus.emit('npc:shot', { id: h.id, target: null, pos: muzzle.clone() });
    const env = G.world.cabin.raycast(muzzle, md, 60, _hit);
    if (env) this.missImpact(env, md);
    suppressAlong(muzzle, env ? env.point : _w.copy(muzzle).addScaledVector(md, 60));
  }
}

/** A Heavy round from a to b: the local player's suppression meter fills if it passed within 2 m of their head. */
function suppressAlong(a, b) {
  const p = G.local, f = G.phases && G.phases.fight;
  if (!p || !p.cc || !f || G.combat && G.combat.downed) return;
  _e.set(p.cc.pos.x, p.cc.pos.y + (p.cc.eye ? p.cc.eye() : 1.6), p.cc.pos.z);
  _f.subVectors(b, a);
  const L2 = _f.lengthSq() || 1;
  const t = clamp(_g.subVectors(_e, a).dot(_f) / L2, 0, 1);
  if (_g.copy(a).addScaledVector(_f, t).distanceTo(_e) <= HO.SUPPRESS.near) f.suppress(HO.SUPPRESS.add);
}

/**
 * The drill tech at the vault door: unarmed, he puts his hands up and kneels (drillTechSurrender) as soon as one of
 * the squad comes within 8 m with a clear line, or shouts at him, or hurts him; then he waits to be zip-tied.
 */
export class TechBrain {
  constructor(h, o = {}) {
    this.h = h; this.slot = o.slot; this.def = o.def || {}; this.level = o.level;
    this.kind = 'tech'; this.mode = 'work'; this.hostage = null;
    this.diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
    this.reactAt = 0;
    this.scanT = 0;
    this.eye = new THREE.Vector3();
    if (h.weapon) { h.a.setWeapon(null); h.weapon.removeFromParent(); h.weapon = null; }
    h.a.setLowReady(false);
    h.a.play('lookAround', { loop: true });
  }
  step(dt) {
    const h = this.h;
    h.speed = 0;
    if (!h.hostile) return;
    h.yaw = dampAngle(h.yaw, this.def.face ?? h.yaw, 3, dt);
    this.scanT -= dt;
    if (this.scanT > 0) return;
    this.scanT = 0.25;
    h.headAF(this.eye);
    for (const o of ops) {
      if (o.down || this.eye.distanceTo(o.eye) > HO.SURRENDER_TECH) continue;
      if (G.world.cabin.los(this.eye, o.eye)) { this.giveUp(); return; }
    }
  }
  giveUp() {
    const h = this.h;
    if (!h.hostile) return;
    h.surrender(false);
    h.a.setBase('drillTechSurrender', { fade: 0.3 });
    AIShared.say('hj_surrender', h, true);
  }
  onHurt() { this.giveUp(); }
  onShout(d) { if (Math.hypot(d.pos.x - this.h.pos.x, d.pos.z - this.h.pos.z) <= CONFIG.ai.MORALE.dropItDist * 1.5) this.giveUp(); }
  onDeath() {}
  onAlarm() {}
  onBreach() {}
  onFlash() {}
  onAllyDown() {}
}

// ---------------------------------------------------------------- the weapon lights in the power cut
/**
 * Up to six real SpotLights for the hostiles' weapon lights in the power cut, on the six nearest lit rifles to the
 * camera (each one's beam is the shared additive cone; the rest keep only their cone). Only the nearest casts a
 * shadow, on High and Ultra. The lights are added once at the cut (so the shaders compile once) and kept at zero
 * intensity when not needed.
 */
export class WeaponLights {
  constructor(root, quality) {
    this.root = root;
    this.on = false;
    this.pool = [];
    const shadow = quality === 'high' || quality === 'ultra';
    for (let i = 0; i < PW.lights; i++) {
      const l = new THREE.SpotLight('#FFF2D6', 0, PW.lit + 3, PW.cone / 2 * D2R, 0.45, 1.6);
      l.name = 'weaponLight' + i;
      l.visible = false;
      if (i === 0 && shadow) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.camera.near = 0.2; l.shadow.camera.far = PW.lit + 3; l.shadow.bias = -0.0006; }
      root.add(l, l.target);
      this.pool.push(l);
    }
    this.list = [];
  }
  /** The power cut on or off. */
  setOn(on) {
    if (this.on === on) return;
    this.on = on;
    for (const l of this.pool) { l.visible = on; l.intensity = 0; }
  }
  frame(cam) {
    if (!this.on) return;
    const L = this.list;
    L.length = 0;
    for (const h of G.hijackers) {
      const b = h.brain, lt = b && b.light;
      if (!lt || !lt.group.visible || !h.c.root.parent || !h.c.root.parent.visible) continue;
      L.push(h);
    }
    for (const h of L) h._lightD = h.pos.distanceToSquared(cam);
    L.sort((a, b) => a._lightD - b._lightD);
    for (let i = 0; i < this.pool.length; i++) {
      const l = this.pool[i], h = L[i];
      if (!h) { l.intensity = 0; continue; }
      const g = h.brain.light.group;
      g.updateMatrixWorld(true);
      g.getWorldPosition(l.position);
      const m = g.matrixWorld.elements;
      l.target.position.set(l.position.x - m[8] * 10, l.position.y - m[9] * 10, l.position.z - m[10] * 10);
      l.target.updateMatrixWorld();
      l.intensity = 38;
    }
  }
  dispose() {
    for (const l of this.pool) { if (l.shadow && l.shadow.map) l.shadow.map.dispose(); l.removeFromParent(); l.target.removeFromParent(); l.dispose(); }
    this.pool.length = 0;
  }
}

// ================================================================ the finale on the roof: F1 to F4, the door gunner, Rook
const FI = HW.finale, GN = HO.gunner, RK = HO.rook;
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3();

/**
 * F1 to F4, covering Rook on the roof and the helipad: Mission 2's mercs, alert from the start (each holding cover
 * facing the stair B door the squad comes out of), in the open under the storm's light: no weapon lights, and the
 * same sight with the tower's power cut as without it, out to FI.SIGHT.
 */
export class FinaleMercBrain extends MercBrain {
  constructor(h, o = {}) {
    super(h, o);
    this.goSearch(new THREE.Vector3(...FI.ARRIVAL));
    h.aware = true;
  }
  get dark() { return false; }
  /** Not before holdUntil (the squad out of the stair B door: a moment before the cover opens up on them). */
  fire(dt) { if (G.time >= (this.holdUntil || 0)) super.fire(dt); }
  see(o, c, wide) { c.lit = null; return canSee(this.eye, this.h.yaw + this.lookOff, o, c, wide, FI.SIGHT); }
  rate(o, c) { return seeRate(c.d, o, c.low, FI.SIGHT, true); }
}

/**
 * The Corsair's door gunner's body: no plate; killed, he goes straight to a ragdoll out of the door, on to the
 * helipad deck while the Corsair hovers, or past the roof's edge (the long fall and the scream) once it climbs.
 */
export class Gunner extends Merc {
  constructor(opts) {
    super(Object.assign({ role: 'gunner' }, opts));
    this.heli = opts.heli;
  }
  die(h, g = {}) {
    super.die(h, g);
    if (!this.ragdoll) this.startRagdoll(h);
  }
  startRagdoll(h) {
    if (this.ragdoll) return;
    const c = this.heli, climbing = c.mode === 'climb';
    // out over the sill: the round's push, the helicopter's own motion, and a lurch out of the door
    const out = _fa.set(1, 0, 0).applyQuaternion(c.quat).setY(0).normalize();
    const vel = new THREE.Vector3().copy(c.vel).addScaledVector(out, GN.fallOut).setY(c.vel.y + 0.6);
    if (h && h.dir) vel.addScaledVector(h.dir, 1.2);
    this.floorY = climbing ? HW.frame.STREET_Y : G.world.cabin.floorAt(this.pos.x, this.pos.y + 0.5, this.pos.z);
    super.startRagdoll(Object.assign({}, h || {}, { velocity: vel }));
    if (!climbing || !this.ragdoll) return;
    const r = this.ragdoll;
    r.collide = null;
    this.fell = true; this.gone = true;
    this.chestAF(_fb);
    G.audio.sfx('hwFallScream', { pos: _fb.clone(), gain: 1, ref: 10 });
    if (G.phases && G.phases.roof) G.phases.roof.falling.push({ h: this, t: 0 });
    G.bus.emit('hostile:fell', { id: this.id, pos: _fb.clone() });
  }
}

/**
 * The door gunner: seated on the sill of the Corsair's open right door with the K-60, turning it up to 75 degrees
 * either side of the door's line; bursts of 0.6 to 1.4 s at anyone he can see within 70 m (a factor of 0.2 on
 * Mission 1's hit roll for every round), a pause of 1 to 2 s between them; every round passing close fills the
 * suppression meter. He holds his fire until the Corsair is in its hover. He sits where the Corsair carries him (his place and facing are its, every step), so the hull
 * covers him except from the door's side: he is exposed when it yaws towards the squad. He never surrenders.
 */
export class GunnerBrain extends MercBrain {
  constructor(h, o = {}) {
    super(h, Object.assign({}, o, { frags: 0 }));
    this.heli = o.heli;
    this.traverse = 0; this.base = 0;
    this.burstEnd = 0;
    this.nextShot = G.time + rand(1.5, 2.5);
    this.target = null;
    this.mode = 'combat';
    h.aware = true;
    h.a.setLowReady(false);
    h.a.setBase('sitHeli', { fade: 0 });
    h.a.play('aimShoot', { loop: true });
    this.seat();
  }
  get dark() { return false; }
  /** On the sill: his place and his facing (out of the door, plus the gun's traverse) from the Corsair. */
  seat() {
    const c = this.heli, h = this.h;
    c.toWorld(c.m.gunnerSeat.position, h.pos);
    h.pos.y -= GN.sit;
    h.floorY = h.pos.y;
    this.base = c.yaw + c.spinYaw - Math.PI / 2;
    h.yaw = this.base + this.traverse;
  }
  step(dt) {
    const h = this.h;
    if (!h.hostile) return;
    h.speed = 0; h.crouch = false; h.aware = true;
    this.seat();
    if (this.reloading && G.time >= this.reloadUntil) { this.reloading = false; this.mag = CONFIG.weapons.k60.mag; }
    this.tickAcc -= dt;
    if (this.tickAcc <= 0) { this.tickAcc += CONFIG.ai.TICK_NEAR; this.pick(); }
    const o = this.target, arc = GN.arc * D2R;
    let want = 0;
    if (o) want = clamp(wrapAngle(Math.atan2(-(o.pos.x - h.pos.x), -(o.pos.z - h.pos.z)) - this.base), -arc, arc);
    this.traverse = dampAngle(this.traverse, want, 3.5, dt);
    h.yaw = this.base + this.traverse;
    if (o) {
      h.headAF(this.eye);
      const dx = o.chest.x - this.eye.x, dy = o.chest.y - this.eye.y, dz = o.chest.z - this.eye.z;
      h.a.setAim(clamp(Math.atan2(dy, Math.hypot(dx, dz)), GN.pitch[0] * D2R, GN.pitch[1] * D2R), 1);
    } else h.a.setAim(-0.25, 0.6);
    this.fireStep(o);
  }
  /** Whoever he can see within 70 m and inside his arc: the one he had, while he can still see them, or the nearest. */
  pick() {
    const h = this.h, arc = GN.arc * D2R + 0.15;
    h.headAF(this.eye);
    let best = null, bd = GN.range;
    for (const o of ops) {
      if (o.down) continue;
      const yawTo = Math.atan2(-(o.pos.x - h.pos.x), -(o.pos.z - h.pos.z));
      if (Math.abs(wrapAngle(yawTo - this.base)) > arc) continue;
      let c = this.seen.get(o.id);
      if (!c) { c = {}; this.seen.set(o.id, c); }
      canSee(this.eye, yawTo, o, c, true, GN.range);
      if (!c.visible) continue;
      const d = c.d * (this.target && this.target.id === o.id ? 0.7 : 1);
      if (d < bd) { bd = d; best = o; }
    }
    if (best && (!this.target || this.target.id !== best.id)) this.reactAt = G.time + this.diff.reaction;
    this.target = best;
    this.targetId = best ? best.id : null;
    this.tVisible = !!best;
  }
  fireStep(o) {
    const h = this.h;
    if (!o || !h.weapon || !h.weapon.parent || this.reloading || G.time < this.reactAt || h.flashed > 1) { if (!o) this.burstEnd = 0; return; }
    // not until the Corsair is steady in its hover (on the way in he holds on)
    const fin = G.phases && G.phases.finale;
    if (fin && fin.state === 'arrive') return;
    const yawTo = Math.atan2(-(o.pos.x - h.pos.x), -(o.pos.z - h.pos.z));
    if (Math.abs(wrapAngle(yawTo - h.yaw)) > 0.25) return;
    if (G.time >= this.burstEnd) {
      if (G.time < this.nextShot) return;
      this.burstEnd = G.time + rand(GN.burst[0], GN.burst[1]);
    }
    if (G.time < this.nextShot) return;
    const def = CONFIG.weapons.k60;
    this.shoot(o, 'k60');
    this.mag--;
    this.nextShot = G.time + 60 / def.rpm;
    if (this.mag <= 0) {
      this.reloading = true; this.reloadUntil = G.time + def.reload; this.burstEnd = 0;
      this.nextShot = this.reloadUntil + 0.3;
      return;
    }
    if (G.time >= this.burstEnd) this.nextShot = G.time + rand(GN.gap[0], GN.gap[1]);
  }
  chanceMult(o) { return super.chanceMult(o) * GN.accuracy; }
  shoot(o, wid) {
    const m = this.muzzleAF(_m).clone();
    super.shoot(o, wid);
    suppressAlong(m, o.chest);
  }
  checkSurrender() { return false; }
  tryHostage() { return false; }
}

/**
 * Silas Rook's body: 300 health, his body armour taking every round but one to the head x0.5, hardly a flinch; a
 * leg hit does not drop him wounded (his death is his death). The finale scores him itself (an arrest +2,000, a kill
 * +500), never as a hostile neutralised. His long raincoat (cloth) is stepped with him, the storm's wind in it.
 */
export class Rook extends Merc {
  constructor(opts) {
    super(Object.assign({ role: 'rook' }, opts));
    this.counted = true;
    this.flinch = RK.flinch;
    const coat = this.c.coat;
    if (coat) { coat.floorY = this.floorY; coat.wet = 1; }
  }
  armour(h) { if (h.part !== 'head') h.damage *= RK.armour; }
  die(h, g = {}) {
    super.die(h, g);
    if (!this.ragdoll) this.startRagdoll(h);
  }
  step(dt) {
    super.step(dt);
    const coat = this.c.coat;
    if (!coat || !this.c.root.visible) return;
    coat.floorY = this.floorY;
    const w = G.world.tower;
    if (w && w.storm) w.storm.windAt(_fa.copy(this.pos).setY(this.pos.y + 1), coat.wind);
    this.c.root.updateMatrixWorld(true);
    coat.step(dt);
  }
  frame() { if (this.c.coat && this.c.root.visible) this.c.coat.frame(); }
}

/**
 * Rook in the finale. drag: out of the stair B door with Marsh's arm in his left hand and the pistol in his right,
 * along his way to the Corsair (FI.ROOK_PATH: round the penthouse, up the south pad stairs, out to the hover) at
 * 1.1 m/s, faster once his cover is down (hurry); Marsh stumbles half a step ahead and to his left, between him and
 * whoever he faces. wait: at the end of the way, facing the nearest of the squad with her in front of him. door: to the
 * step under the Corsair's open door. board: she is pushed up first, then he climbs (rookBoard); at its 'aboard' he
 * is in (hidden, out of reach). Every so often he fires the pistol (8 rounds, 45 damage) at whoever he can see within
 * 30 m. After the crash: crawl, on 1 health, away from the burning wreck at 0.35 m/s until arrested or shot.
 */
export class RookBrain extends HijackerBrain {
  /** o: { way (the finale's route along FI.ROOK_PATH), s (metres along it), onEnd, onAboard } */
  constructor(h, o = {}) {
    super(h, { slot: 'rook', kind: 'guard', home: h.pos, yaw: h.yaw });
    this.way = o.way; this.s = o.s || 0;
    this.onEnd = o.onEnd || null; this.onAboard = o.onAboard || null;
    this.stage = 'drag'; this.hurry = false;
    this.door = new THREE.Vector3(); this.boardAt = 0;
    this.mag = CONFIG.weapons.rookPistol.mag;
    this.nextShot = G.time + rand(FI.ROOK_FIRE[0], FI.ROOK_FIRE[1]);
    this.target = null;
    this.crawlTo = new THREE.Vector3(...FI.CRAWL_TO);
    h.aware = true;
    h.a.setLowReady(false);
    h.a.setLocoClips('idle', 'rookDrag', 'rookDrag');
    h.a.setBase(null, { fade: 0 });
    if (this.way) this.way.at(this.s, h.pos);
    h.floorY = h.pos.y;
  }
  gunId() { return 'rookPistol'; }
  gunSound() { return 'pistol'; }
  missImpact(env, md) {
    const sp = G.world.cabin;
    if (env.pane && env.surface === 'glass') sp.throughGlass(env, md, { weapon: 'rookPistol', damage: CONFIG.weapons.rookPistol.damage }, { id: this.h.id });
    else G.fx.impact(env.point.clone(), env.normal.clone(), impactSurface(env.surface), md.clone(), { gain: 0.5 });
  }
  checkSurrender() { return false; }
  tryHostage() { return false; }
  addMorale() {}
  onHurt() { if (Math.random() < 0.4) AIShared.say('hj_wounded', this.h); }
  onShout() {}
  onAllyDown() {}
  onAlarm() {}

  step(dt) {
    const h = this.h;
    if (!h.alive) return;
    h.crouch = false; h.aware = true;
    switch (this.stage) {
      case 'drag': this.stepDrag(dt); break;
      case 'wait': h.speed = 0; this.faceNearest(dt); break;
      case 'door': this.stepDoor(dt); break;
      case 'crawl': this.stepCrawl(dt); break;
      default: h.speed = 0; break;
    }
    if (this.stage === 'drag' || this.stage === 'wait' || this.stage === 'door') this.stepPistol(dt);
    else h.a.setAim(0, 0);
    if (this.stage === 'board' && this.boardAt && G.time >= this.boardAt) this.climb();
  }
  /** Along the way at his pace (a little faster once his cover is down). */
  stepDrag(dt) {
    const h = this.h, W = this.way, sp = this.hurry ? FI.ROOK_HURRY : FI.ROOK_SPEED;
    this.s = Math.min(W.total, this.s + sp * dt);
    W.at(this.s, h.pos);
    W.dir(this.s, _fa);
    h.yaw = dampAngle(h.yaw, Math.atan2(-_fa.x, -_fa.z), 6, dt);
    h.floorY = h.pos.y;
    h.speed = sp;
    if (this.s >= W.total) { this.stage = 'wait'; h.speed = 0; if (this.onEnd) this.onEnd(); }
  }
  /** At the end of the way: Marsh between him and the nearest of the squad. */
  faceNearest(dt) {
    const h = this.h;
    let best = null, bd = 60;
    for (const o of ops) { if (o.down) continue; const d = Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z); if (d < bd) { bd = d; best = o; } }
    if (best) h.yaw = dampAngle(h.yaw, Math.atan2(-(best.pos.x - h.pos.x), -(best.pos.z - h.pos.z)), 3, dt);
  }
  /** To the step under the door (the finale keeps this.door on the Corsair), then the climb. */
  toDoor() { if (this.stage === 'drag' || this.stage === 'wait') this.stage = 'door'; }
  stepDoor(dt) {
    const h = this.h, sp = this.hurry ? FI.ROOK_HURRY : FI.ROOK_SPEED;
    const dx = this.door.x - h.pos.x, dz = this.door.z - h.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.12) {
      const k = Math.min(d, sp * dt) / d;
      h.pos.x += dx * k; h.pos.z += dz * k;
      h.yaw = dampAngle(h.yaw, Math.atan2(-dx, -dz), 6, dt);
      h.speed = sp;
      return;
    }
    // at the step, facing in at the door: she goes first, he follows
    const c = G.world.tower.fleet.corsair;
    h.yaw = c.yaw + c.spinYaw + Math.PI / 2;
    h.speed = 0;
    this.stage = 'board';
    this.boardAt = G.time + FI.BOARD_GAP;
  }
  climb() {
    const h = this.h;
    this.boardAt = 0;
    h.a.play('rookBoard', { fade: 0.1 });
    const off = h.a.on((name) => {
      if (name !== 'aboard') return;
      off();
      if (!h.alive || this.stage !== 'board') return;
      this.stage = 'aboard';
      h.hittable = false; h.c.root.visible = false;
      if (h.c.coat) h.c.coat.setVisible(false);
      if (this.onAboard) this.onAboard();
    });
  }
  /** His pistol: a shot every so often at whoever he can see within 30 m (he looks round for them). */
  stepPistol(dt) {
    const h = this.h, W = CONFIG.weapons.rookPistol;
    this.tickAcc -= dt;
    if (this.tickAcc <= 0) {
      this.tickAcc += CONFIG.ai.TICK_NEAR * 2;
      h.headAF(this.eye);
      let best = null, bd = FI.ROOK_RANGE;
      for (const o of ops) {
        if (o.down) continue;
        let c = this.seen.get(o.id);
        if (!c) { c = {}; this.seen.set(o.id, c); }
        canSee(this.eye, h.yaw, o, c, true, FI.ROOK_RANGE);
        if (c.visible && c.d < bd) { bd = c.d; best = o; }
      }
      if (best && !this.target) this.nextShot = Math.max(this.nextShot, G.time + this.diff.reaction);
      this.target = best; this.targetId = best ? best.id : null; this.tVisible = !!best;
    }
    const o = this.target;
    if (o) {
      const dx = o.chest.x - this.eye.x, dy = o.chest.y - this.eye.y, dz = o.chest.z - this.eye.z;
      h.a.setAim(clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.8, 0.8), 0.8);
    } else h.a.setAim(0, 0);
    if (this.reloading) { if (G.time >= this.reloadUntil) { this.reloading = false; this.mag = W.mag; } return; }
    if (!o || G.time < this.nextShot || h.flashed > 1) return;
    this.shoot(o, 'rookPistol');
    this.mag--;
    this.nextShot = G.time + rand(FI.ROOK_FIRE[0], FI.ROOK_FIRE[1]);
    if (this.mag <= 0) { this.reloading = true; this.reloadUntil = G.time + W.reload; }
  }
  /** Out of the wreck on 1 health, belly down, dragging himself away from the fire towards the pad's middle. */
  startCrawl(pos, yaw) {
    const h = this.h;
    this.stage = 'crawl';
    h.pos.copy(pos); h.floorY = pos.y; h.yaw = yaw;
    h.health = 1; h.maxHealth = RK.hp;
    h.hittable = true; h.c.root.visible = true;
    if (h.c.coat) { h.c.coat.setVisible(true); h.c.coat.reset(); }
    h.a.setWeapon(null);
    h.a.stopAll(0);
    h.a.setBase('rookCrawl', { fade: 0 });
    h.place();
  }
  stepCrawl(dt) {
    const h = this.h, T = this.crawlTo;
    const dx = T.x - h.pos.x, dz = T.z - h.pos.z, d = Math.hypot(dx, dz);
    h.speed = 0;
    if (d < 0.2) return;
    const k = Math.min(d, RK.crawl * dt) / d;
    h.pos.x += dx * k; h.pos.z += dz * k;
    h.yaw = dampAngle(h.yaw, Math.atan2(-dx, -dz), 2, dt);
    // a smear of blood behind him
    this.trailD = (this.trailD || 0) + RK.crawl * dt;
    if (this.trailD > 0.35 && G.gore) { this.trailD = 0; G.gore.trail(h.pos.x, h.pos.z, -dx / d, -dz / d, h.floorY); }
  }
  /** Face down for the cuffs: the arrest. */
  arrested() {
    const h = this.h;
    this.stage = 'arrested';
    h.state = 'cuffed'; h.speed = 0;
    h.a.setBase('rookArrested', { fade: 0.3 });
  }
}
