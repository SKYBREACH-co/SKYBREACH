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
      this.meter += rate * dt;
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
