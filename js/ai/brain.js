// Hijacker brains: the finite-state machine Patrol / Guard → Suspicious → Alert (cover, peek, bursts, call-outs, flank
// down the other aisle) → Shield (hostage) → Surrender → Neutralised, ticked at 10 Hz (5 Hz beyond 20 m) with movement,
// aiming and shooting every fixed step. Also Voss in the cockpit, and the shared AI data (pathfinder, cover, hostage lock).
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, DIFFICULTY } from '../config.js';
import { ops, canSee, seeRate, los, noises, litCabin } from './perception.js';
import { Pathfinder, buildCoverPoints } from './pathfinding.js';
import { raycastCabin, cabinLOS, gridLOS } from '../physics/collision.js';
import { buildWeapon } from '../models/weapons.js';
import { clamp, dampAngle, wrapAngle, DEG } from '../utils.js';

const AI = CONFIG.ai, W = CONFIG.weapons, CB = CONFIG.cabin, MO = AI.MORALE;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };
const FIGHT = new Set(['combat', 'shield', 'rush', 'vossShield']);
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const PART_LIST = { torso: ['chest', 'chest', 'belly'], arms: ['upperArmL', 'upperArmR', 'foreArmL', 'foreArmR'], legs: ['thighL', 'thighR', 'shinL', 'shinR'], head: ['head'] };
const PART_MULT = (part) => part === 'head' ? null : part === 'chest' ? W.PART_MULT.chest : part === 'belly' ? W.PART_MULT.belly : /Arm/.test(part) ? W.PART_MULT.arm : W.PART_MULT.leg;

/** Data every brain shares: the pathfinder on the main deck, the cover points, the one-hostage-at-a-time lock. */
export const AIShared = {
  pf: null, cover: [], hostage: null, voiceAt: -99,
  init(cabin) {
    if (!this.pf) { this.pf = new Pathfinder(cabin.grid); this.cover = buildCoverPoints(cabin.grid, cabin); }
    this.reset();
  },
  reset() { this.hostage = null; for (const c of this.cover) c.taken = null; this.voiceAt = -99; },
  /** Hijacker voice lines are rationed so the cabin is not a chorus. */
  say(id, h, force = false) {
    if (!force && G.time - this.voiceAt < 1.6) return;
    // only within earshot of the local operator
    const p = G.local;
    if (h && p && p.cc && Math.hypot(p.cc.pos.x - h.pos.x, p.cc.pos.z - h.pos.z) > 16) return;
    this.voiceAt = G.time;
    G.audio.say(id);
  }
};

function opById(id) { for (const o of ops) if (o.id === id) return o; return null; }
function nearestOp(pos, maxD = Infinity) {
  let best = null, bd = maxD;
  for (const o of ops) { if (o.down) continue; const d = Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z); if (d < bd) { bd = d; best = o; } }
  return best;
}
/** Seeing one of his own down (dead, out cold, cuffed or kneeling) gives the game away. */
function isBody(h) { return !h.alive || h.state === 'unconscious' || h.state === 'cuffed' || h.state === 'surrender' || h.state === 'held'; }

export class HijackerBrain {
  /** o: { slot, def (SPAWN_SLOTS entry), index, home (Vector3), yaw, route ([[x, z]]), loop, phase, kind } */
  constructor(h, o = {}) {
    this.h = h;
    this.slot = o.slot || null;
    this.def = o.def || {};
    this.index = o.index || 0;
    this.kind = o.kind || this.def.kind || 'guard';
    this.diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
    this.home = (o.home || h.pos).clone();
    this.homeYaw = o.yaw ?? h.yaw;
    this.route = o.route || null;
    this.loop = !!o.loop;
    this.ri = 0; this.dir = 1;
    this.mode = this.kind === 'ambush' ? 'ambush' : 'idle';
    this.tickAcc = Math.random() * AI.TICK_NEAR;
    this.meter = 0;
    this.targetId = null; this.tVisible = false;
    this.lastSeen = new THREE.Vector3(); this.lastSeenT = -99; this.lastSeenId = null;
    this.seen = new Map();
    this.path = null; this.pi = 0; this.want = 0; this.onArrive = null; this.moveYaw = h.yaw;
    this.faceYaw = null; this.crouchWanted = false;
    this.mag = W[h.weaponId] ? W[h.weaponId].mag : 30;
    this.burst = 0; this.nextShot = 0; this.reactAt = 0; this.reloading = false; this.reloadUntil = 0;
    this.cover = null; this.coverT = 0; this.atCover = false; this.peeking = false; this.peekT = 0;
    this.point = new THREE.Vector3(); this.pointT = 0;   // investigation point and how long to look around there
    this.pauseT = 0; this.lookT = rand(4, 9);
    this.cool = { seesTwo: -99, dropIt: -99, event: -99, body: 0 };
    this.lowApplied = 0;
    this.lastNoiseT = G.time;
    this.eye = new THREE.Vector3();
    this.hostage = null;
    this.alarmPoint = null;
    this.flank = false;
    this.lookOff = 0;
    this.swayT = Math.random() * 3;
    h.aware = false;
    h.a.setLowReady(this.kind !== 'ambush');
    h.a.setBase(null);
    if (this.route) this.startRoute(o.phase || 0);
    else this.faceYaw = this.homeYaw;
    if (this.kind === 'ambush') this.hideInLav();
  }

  /** The pathfinder, collision grid and cover points of the deck this brain's body stands on. */
  get pf() { return AIShared.pf; }
  get grid() { return G.world.cabin.grid; }
  get coverPoints() { return AIShared.cover; }

  // ---------------------------------------------------------------- set-up
  /** Begin a patrol at `phase` (0..1) along the route, placing the body on it. */
  startRoute(phase) {
    const r = this.route, h = this.h;
    const segs = this.loop ? r.length : r.length - 1;
    // patrols run back and forth: phase 0..0.5 out, 0.5..1 back
    let f = this.loop ? phase : (phase < 0.5 ? phase * 2 : (1 - phase) * 2);
    this.dir = this.loop || phase < 0.5 ? 1 : -1;
    const s = Math.min(segs - 1, Math.floor(f * segs)), k = f * segs - s;
    const a = r[s], b = r[(s + 1) % r.length];
    h.pos.x = a[0] + (b[0] - a[0]) * k; h.pos.z = a[1] + (b[1] - a[1]) * k;
    this.ri = this.dir > 0 ? (s + 1) % r.length : s;
    h.yaw = Math.atan2(-(r[this.ri][0] - h.pos.x), -(r[this.ri][1] - h.pos.z));
    h.place();
  }
  hideInLav() {
    const cab = G.world.cabin;
    this.lav = cab.lavs.lavAftL;
    if (this.lav) { cab.setLavDoor(this.lav.id, 0); cab.setLavSign(this.lav.id, true); }
    this.h.hittable = true;
  }

  // ---------------------------------------------------------------- events from the body and the mission
  onHurt(hit) {
    const h = this.h;
    this.cool.event = G.time;
    const low = Math.max(0, 50 - h.health);
    if (low > this.lowApplied) { this.addMorale(-(low - this.lowApplied)); this.lowApplied = low; }
    if (h.state === 'active' && Math.random() < 0.5) AIShared.say('hj_wounded', h);
    // shot from somewhere: he knows now
    const src = hit.by ? G.players.get(hit.by) : null;
    const o = src ? opById(src.id) : null;
    if (o) { this.lastSeen.copy(o.pos); this.lastSeenT = G.time; this.engage(o, 'shot'); }
    else if (this.mode !== 'combat') this.goSearch(h.pos);
    if (this.mode === 'ambush') this.burstOut();
  }
  onDeath() {
    if (this.hostage) this.releaseHostage();
    if (this.cover) { this.cover.taken = null; this.cover = null; }
  }
  onFakeSurrender() {
    const h = this.h;
    // a hidden pistol: back up and shooting
    h.state = 'active'; h.fake = false;
    const pistol = buildWeapon('pistol');
    h.weapon = pistol; h.weaponId = 'pistol';
    h.a.setWeapon(pistol, 'pistol');
    h.a.setBase(null, { fade: 0.15 });
    h.a.play('aimShoot', { loop: true });
    h.a.setLowReady(false);
    this.mag = W.pistol.mag;
    h.morale = 40;
    const o = nearestOp(h.pos);
    if (o) { this.mode = 'idle'; this.engage(o, 'fake'); this.reactAt = G.time + 0.25; }
    G.bus.emit('hijacker:fakeSurrender', { id: h.id });
  }
  addMorale(dv) { const h = this.h; h.morale = clamp(h.morale + dv, 0, 100); if (dv < 0) this.cool.event = G.time; }
  /** A flashbang went off at pos: blind by distance and angle, morale −50, stagger. */
  onFlash(pos) {
    const h = this.h;
    if (!h.hostile) return;
    h.headAF(this.eye);
    const d = this.eye.distanceTo(pos);
    if (d > W.FLASH_RANGE) return;
    if (!cabinLOS(G.world.cabin, this.eye, pos, false)) return;
    const fwd = h.forward(_d), to = _v.subVectors(pos, this.eye).normalize();
    const ang = Math.acos(clamp(fwd.dot(to), -1, 1)) / DEG;
    const face = ang < 60 ? 1 : ang < 110 ? 0.5 : 0.2;
    const k = clamp(1 - d / W.FLASH_RANGE, 0, 1) * face;
    if (k < 0.05) return;
    h.flashed = Math.max(h.flashed, W.FLASH_BLIND * Math.max(0.5, k));
    this.addMorale(MO.flash);
    if (this.hostage) this.releaseHostage();
    if (h.state === 'active') {
      h.a.play('flashedStagger', { fade: 0.08 });
      AIShared.say('hj_flash', h, true);
    }
    if (this.mode === 'ambush') this.burstOut();
    if (this.mode !== 'combat') { this.mode = 'search'; this.alarmPoint = pos.clone(); }
    this.checkSurrender();
  }
  onShout(d) {
    const h = this.h;
    if (!h.hostile) return;
    const dist = Math.hypot(d.pos.x - h.pos.x, d.pos.z - h.pos.z);
    if (d.type === 'dropit' && d.aimedAt === h.id && dist <= MO.dropItDist && G.time - this.cool.dropIt > MO.dropItCooldown) {
      this.cool.dropIt = G.time;
      this.addMorale(MO.dropIt);
      if (!this.checkSurrender()) { const o = opById(d.by); if (o) this.engage(o, 'shout'); }
    }
  }
  onAllyDown(d) {
    const h = this.h;
    if (!h.hostile || d.id === h.id) return;
    const dist = Math.hypot(d.pos.x - h.pos.x, d.pos.z - h.pos.z);
    if (dist > MO.allyKilledDist) return;
    h.headAF(this.eye);
    _v.set(d.pos.x, (d.pos.y ?? CB.FLOOR_Y) + 1.0, d.pos.z);
    if (!cabinLOS(G.world.cabin, this.eye, _v)) return;
    this.addMorale(MO.allyKilled);
    if (!this.checkSurrender() && this.mode !== 'combat') this.goSearch(d.pos);
  }
  /** The Alarm went up somewhere: drop what you are doing and get ready. */
  onAlarm(pos) {
    const h = this.h;
    if (!h.hostile) return;
    h.a.setLowReady(false);
    if (this.mode === 'idle' || this.mode === 'suspicious') { this.mode = 'search'; this.alarmPoint = pos ? pos.clone() : null; this.coverT = 0; this.path = null; }
    if (this.mode === 'ambush' && pos && Math.hypot(pos.x - h.pos.x, pos.z - h.pos.z) < 12) this.burstOut();
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    const h = this.h;
    if (h.state === 'held' || h.state === 'unconscious' || h.state === 'cuffed' || h.state === 'surrender' || !h.alive) { h.speed = 0; h.aware = h.state === 'surrender'; return; }
    if (h.state === 'dying') return;
    this.tickAcc -= dt;
    if (this.tickAcc <= 0) {
      const o = nearestOp(h.pos);
      const far = !o || Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z) > AI.NEAR_DIST;
      const tdt = far ? AI.TICK_FAR : AI.TICK_NEAR;
      this.tickAcc += tdt;
      if (this.tickAcc < 0) this.tickAcc = tdt;
      this.think(tdt);
    }
    if (h.state === 'wounded') { this.aimAt(dt); this.fire(dt); return; }
    if (this.mode === 'ambush') return;
    if (this.mode === 'shield') this.stepShield(dt);
    else this.move(dt);
    this.aimAt(dt);
    this.fire(dt);
    if (this.reloading && G.time >= this.reloadUntil) { this.reloading = false; this.mag = W[h.weaponId].mag; }
    h.aware = this.mode === 'combat' || this.mode === 'search' || this.mode === 'shield' || this.mode === 'rush' || this.meter > 0.9;
  }

  // ---------------------------------------------------------------- the tick: perception and decisions
  /** Sight of operator o into the per-pair cache (a mission's brain can narrow it: weapon lights in a power cut). */
  see(o, c, wide) { return canSee(this.eye, this.h.yaw + this.lookOff, o, c, wide); }
  /** The detection meter's rate for an operator in view. */
  rate(o, c) { return seeRate(c.d, o, c.low); }
  think(tdt) {
    const h = this.h;
    h.headAF(this.eye);
    let best = null, bestRate = 0, nVis = 0, tgtVis = false;
    const blind = h.flashed > 1;
    for (const o of ops) {
      let c = this.seen.get(o.id);
      if (!c) { c = {}; this.seen.set(o.id, c); }
      if (blind || this.mode === 'ambush') { c.visible = false; continue; }
      const wide = (this.mode === 'combat' || this.mode === 'shield') && o.id === this.targetId && G.time - this.lastSeenT < 3;
      this.see(o, c, wide);
      if (!c.visible) continue;
      nVis++;
      const r = this.rate(o, c);
      if (o.id === this.targetId) tgtVis = true;
      if (r > bestRate) { bestRate = r; best = o; }
    }
    this.tVisible = tgtVis;
    if (h.state === 'wounded') {
      if (best && !tgtVis) { this.targetId = best.id; this.tVisible = true; }
      if (this.tVisible) { const o = opById(this.targetId); if (o) { this.lastSeen.copy(o.pos); this.lastSeenT = G.time; } }
      return;
    }
    // morale: two or more operators in view, regeneration when nothing is happening
    if (nVis >= 2 && G.time - this.cool.seesTwo > MO.seesTwoCooldown) { this.cool.seesTwo = G.time; this.addMorale(MO.seesTwo); }
    if (!nVis && G.time - this.cool.event > 5) h.morale = Math.min(100 - this.lowApplied, h.morale + MO.regen * tdt);
    if (this.checkSurrender()) return;
    // the detection meter
    const alarm = G.mission.alert === 'alarm';
    if (best) {
      const mult = alarm || this.mode === 'combat' || this.mode === 'search' ? 3 : 1;
      this.meter = Math.min(1.25, this.meter + bestRate * tdt * mult);
      this.lastSeen.copy(best.pos); this.lastSeenT = G.time; this.lastSeenId = best.id;
    } else this.meter = Math.max(0, this.meter - AI.DETECT_DECAY * tdt);
    // hearing (and the lavatory ambush)
    this.hear();
    if (this.mode === 'ambush') { this.thinkAmbush(); return; }
    // bodies on the floor give the game away
    if (!alarm && (this.cool.body -= tdt) <= 0) { this.cool.body = 0.5; this.lookForBodies(); }
    switch (this.mode) {
      case 'idle': case 'suspicious': case 'search': {
        const engageAt = alarm || this.mode === 'search' ? 0.3 : 1;
        if (best && this.meter >= engageAt) { this.engage(best, 'seen'); break; }
        if (best && this.meter >= AI.SUSPICIOUS_AT && this.mode === 'idle') this.suspect(best.pos, 'glimpse');
        else if (this.mode === 'suspicious' && best && this.meter >= AI.SUSPICIOUS_AT) this.point.copy(best.pos);
        if (this.mode === 'idle') this.thinkIdle(tdt);
        else if (this.mode === 'suspicious') this.thinkSuspicious(tdt);
        else this.thinkSearch(tdt);
        break;
      }
      case 'combat': case 'rush': this.thinkCombat(tdt, best); break;
      case 'shield': this.thinkShield(tdt, best); break;
      default: break;
    }
  }

  hear() {
    const h = this.h, pf = this.pf;
    for (const n of noises) {
      if (n.t <= this.lastNoiseT || n.by === h.id) continue;
      const d = Math.hypot(n.pos.x - h.pos.x, n.pos.z - h.pos.z);
      if (d > n.radius) continue;
      if (d > 1.5 && pf.distance(h.pos.x, h.pos.z, n.pos.x, n.pos.z, n.radius * AI.HEAR_PATH_MULT) > n.radius * AI.HEAR_PATH_MULT) continue;
      this.onNoise(n);
    }
    this.lastNoiseT = G.time;
    // footsteps
    if (this.mode === 'combat' || this.mode === 'shield') return;
    for (const o of ops) {
      if (!o.noise) continue;
      const d = Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z);
      if (d > o.noise) continue;
      if (d > 1.2 && pf.distance(h.pos.x, h.pos.z, o.pos.x, o.pos.z, o.noise * AI.HEAR_PATH_MULT) > o.noise * AI.HEAR_PATH_MULT) continue;
      this.onNoise({ pos: o.pos, radius: o.noise, kind: 'step', by: o.id });
    }
  }
  onNoise(n) {
    const h = this.h;
    const loud = (n.kind === 'shot' && n.radius >= AI.HEAR.loud) || n.kind === 'flash' || n.kind === 'hjshot';
    if (this.mode === 'ambush') { if (loud || n.kind === 'door') this.burstOut(); return; }
    if (loud) {
      if (G.mission.alert !== 'alarm' && n.kind !== 'hjshot') G.bus.emit('ai:alarm', { reason: n.kind === 'flash' ? 'flashbang' : 'shot', id: h.id, pos: n.pos.clone() });
      if (this.mode === 'combat') { if (!this.tVisible && n.kind !== 'hjshot') { this.lastSeen.copy(n.pos); this.lastSeenT = G.time - 2; } return; }
      this.goSearch(n.pos);
      return;
    }
    if (this.mode === 'combat') { if (!this.tVisible && G.time - this.lastSeenT > 2) { this.lastSeen.copy(n.pos); this.lastSeenT = G.time - 1; } return; }
    if (this.mode === 'search') { this.alarmPoint = n.pos.clone(); this.coverT = 0; return; }
    this.suspect(n.pos, 'noise');
  }
  lookForBodies() {
    const h = this.h;
    const range = litCabin() ? AI.RANGE_LIT : AI.RANGE_DIM;
    const fwd = h.forward(_d);
    for (const o of G.hijackers) {
      if (o === h || !isBody(o) || o.bodyFound) continue;
      _v.set(o.pos.x, (o.floorY ?? CB.FLOOR_Y) + 0.35, o.pos.z);
      const to = _w.subVectors(_v, this.eye), d = to.length();
      if (d > range) continue;
      if ((fwd.x * to.x + fwd.z * to.z) / (Math.hypot(to.x, to.z) || 1) < Math.cos(AI.FOV_DEG / 2 * DEG)) continue;
      const v = los(this.eye, _v);
      if (!v) continue;
      o.bodyFound = true;
      AIShared.say('hj_body', h, true);
      G.bus.emit('ai:alarm', { reason: 'body', id: h.id, pos: o.pos.clone() });
      this.goSearch(o.pos);
      return;
    }
  }
  checkSurrender() {
    const h = this.h;
    if (this.kind === 'voss' || !h.hostile || h.morale >= MO.surrender) return false;
    if (this.hostage) this.releaseHostage();
    const fake = Math.random() < (this.diff.fakeSurrender || 0);
    this.path = null; this.mode = 'surrender';
    if (this.cover) { this.cover.taken = null; this.cover = null; }
    h.surrender(fake);
    AIShared.say('hj_surrender', h, true);
    return true;
  }

  // ---------------------------------------------------------------- idle: guard, patrol, roam
  thinkIdle(tdt) {
    const h = this.h;
    this.crouchWanted = false;
    if (this.route) {
      if (this.path) return;
      if (this.pauseT > 0) { this.pauseT -= tdt; if (this.pauseT <= 0) h.a.stop('upper', 0.3); return; }
      const r = this.route, p = r[this.ri];
      if (Math.hypot(p[0] - h.pos.x, p[1] - h.pos.z) < 0.25) {
        // at a route point: pause at the ends (patrols), keep walking on loops
        const end = !this.loop && (this.ri === 0 || this.ri === r.length - 1);
        if (this.loop) this.ri = (this.ri + 1) % r.length;
        else { if (end) this.dir = -this.dir; this.ri += this.dir; this.ri = clamp(this.ri, 0, r.length - 1); }
        if (end || (this.loop && this.kind !== 'roamer' && Math.random() < 0.3)) {
          this.pauseT = end ? AI.PAUSE : 1.2;
          h.a.play('lookAround', { loop: true });
        }
        return;
      }
      this.faceYaw = null;
      this.moveTo(p[0], p[1], this.kind === 'roamer' ? AI.ROAMER_SPEED : AI.PATROL_SPEED);
      return;
    }
    // guards: back to the post, then face the post direction and look around now and then
    if (!this.path && Math.hypot(this.home.x - h.pos.x, this.home.z - h.pos.z) > 0.3) { this.faceYaw = null; this.moveTo(this.home.x, this.home.z, AI.PATROL_SPEED); return; }
    if (this.path) return;
    this.lookT -= tdt;
    if (this.lookT <= 0) {
      this.lookT = rand(7, 13);
      if (this.def.face === 'exits') this.homeYaw = this.homeYaw > 0 ? -Math.PI / 2 : Math.PI / 2;
      h.a.play('lookAround', { loop: false });
    }
    this.faceYaw = this.homeYaw;
  }
  suspect(pos, why) {
    const h = this.h;
    if (this.mode === 'combat' || this.mode === 'shield' || this.mode === 'search') return;
    const fresh = this.mode !== 'suspicious';
    this.mode = 'suspicious';
    this.point.copy(pos); this.pointT = 4;
    this.path = null; this.pauseT = 0;
    h.a.stop('upper', 0.2);
    h.a.setLowReady(false);
    if (fresh) {
      AIShared.say(why === 'noise' ? 'hj_hear' : 'hj_who', h);
      G.bus.emit('ai:suspicious', { id: h.id, pos: pos.clone() });
    }
  }
  thinkSuspicious(tdt) {
    const h = this.h;
    const d = Math.hypot(this.point.x - h.pos.x, this.point.z - h.pos.z);
    if (d > 1.0) {
      if (!this.path || Math.hypot(this.path.goalX - this.point.x, this.path.goalZ - this.point.z) > 0.8) { this.faceYaw = null; this.moveTo(this.point.x, this.point.z, AI.PATROL_SPEED * 1.1, null, 1.0); }
      return;
    }
    this.path = null;
    if (!h.a.isPlaying('lookAround')) h.a.play('lookAround', { loop: true });
    this.pointT -= tdt;
    if (this.pointT <= 0 && this.meter < 0.3) {
      // nothing there: back to work
      this.mode = 'idle';
      h.a.stop('upper', 0.3); h.a.setLowReady(true);
      if (Math.random() < 0.4) AIShared.say('hj_checkback', h);
    }
  }
  /** The Alarm is up (or something loud happened) but nobody is in sight: take cover near home facing the threat. */
  goSearch(pos) {
    const h = this.h;
    if (this.mode === 'combat' || this.mode === 'shield' || this.mode === 'surrender') return;
    this.mode = 'search';
    this.alarmPoint = pos ? pos.clone() : this.alarmPoint;
    this.coverT = 0; this.path = null;
    h.a.stop('upper', 0.2); h.a.setLowReady(false);
  }
  thinkSearch(tdt) {
    const h = this.h;
    this.coverT -= tdt;
    if (this.coverT > 0) return;
    this.coverT = rand(4, 7);
    const ap = this.alarmPoint;
    // go and look if it is close, otherwise hold cover in your own zone facing it
    if (ap && Math.hypot(ap.x - h.pos.x, ap.z - h.pos.z) < 9 && !this.searched) {
      this.searched = true;
      this.faceYaw = null;
      this.moveTo(ap.x, ap.z, AI.ALERT_SPEED * 0.55, () => { h.a.play('lookAround', { loop: false }); });
      return;
    }
    const threat = ap || _v.set(h.pos.x, 0, h.pos.z + 6);
    if (!this.cover) this.pickCover(threat, this.home);
    if (this.atCover) {
      this.crouchWanted = this.cover && this.cover.hidden;
      this.faceYaw = Math.atan2(-(threat.x - h.pos.x), -(threat.z - h.pos.z));
    }
  }

  // ---------------------------------------------------------------- combat: cover, peek and shoot, flank, hunt
  engage(o, why) {
    const h = this.h;
    if (!h.hostile) return;
    if (this.mode === 'ambush') { this.burstOut(); }
    const was = this.mode;
    this.targetId = o.id;
    this.lastSeen.copy(o.pos); this.lastSeenT = G.time;
    if (was === 'combat' || was === 'shield' || was === 'rush') return;
    this.mode = 'combat';
    this.meter = Math.max(this.meter, 1);
    this.reactAt = G.time + this.diff.reaction;
    this.nextShot = Math.max(this.nextShot, this.reactAt);
    this.coverT = 0; this.path = null; this.pauseT = 0;
    h.aware = true;
    h.a.setLowReady(false);
    if (!h.a.isPlaying('flashedStagger')) { h.a.stop('upper', 0.15); h.a.play('aimShoot', { loop: true }); }
    // the second man on a target goes down the other aisle
    let n = 0;
    for (const x of G.hijackers) if (x !== h && x.brain && x.brain.mode === 'combat' && x.brain.targetId === o.id) n++;
    this.flank = n % 2 === 1;
    AIShared.say(why === 'shot' ? 'hj_contact' : (n ? 'hj_cover' : 'hj_contact'), h, true);
    G.bus.emit('ai:contact', { id: h.id, op: o.id });
    if (G.mission.alert !== 'alarm') G.bus.emit('ai:alarm', { reason: 'seen', id: h.id, rusher: !!h.rusher, pos: o.pos.clone() });
  }
  thinkCombat(tdt, best) {
    const h = this.h;
    let o = opById(this.targetId);
    if ((!o || o.down || !this.tVisible) && best && best.id !== this.targetId && G.time - this.lastSeenT > 1.5) { this.targetId = best.id; o = best; this.tVisible = true; }
    if (o && this.tVisible) { this.lastSeen.copy(o.pos); this.lastSeenT = G.time; }
    // a hostage when it goes badly
    if (this.tryHostage()) return;
    const T = this.lastSeen;
    const lost = G.time - this.lastSeenT;
    if (lost > 5) {
      // hunt: walk to where they were last seen, then hold there
      this.crouchWanted = false; this.atCover = false;
      if (this.cover) { this.cover.taken = null; this.cover = null; }
      if (!this.path && Math.hypot(T.x - h.pos.x, T.z - h.pos.z) > 1.2 && lost < 20) { this.faceYaw = null; this.moveTo(T.x, T.z, AI.ALERT_SPEED * 0.6); }
      if (lost > 20) { this.mode = 'search'; this.alarmPoint = T.clone(); this.searched = false; this.coverT = 0; }
      return;
    }
    // cover: pick one (again) when there is none or it no longer hides us
    this.coverT -= tdt;
    if (this.coverT <= 0) {
      this.coverT = 1.2;
      if (!this.cover || !this.coverGood(this.cover, T)) this.pickCover(T, h.pos);
    }
    if (this.atCover && this.cover) {
      // peek cycle behind full or low cover: duck, pop up and fire, duck again
      if (this.cover.hidden) {
        this.peekT -= tdt;
        if (this.peekT <= 0) {
          this.peeking = !this.peeking;
          this.peekT = this.peeking ? rand(1.4, 2.6) : rand(0.9, 2.0);
          if (this.peeking) this.burst = 0;
        }
        this.crouchWanted = !this.peeking || this.reloading;
      } else { this.crouchWanted = this.reloading; this.peeking = true; }
    } else if (!this.path) { this.crouchWanted = false; this.peeking = true; }
    this.faceYaw = Math.atan2(-(T.x - h.pos.x), -(T.z - h.pos.z));
  }
  coverGood(c, T) {
    const g = this.grid;
    if (Math.hypot(c.x - T.x, c.z - T.z) < 2.5) return false;
    const hidden = !gridLOS(g, T.x, T.z, c.x, c.z, true);
    return hidden || gridLOS(g, T.x, T.z, c.x, c.z, false);
  }
  /** Score cover around `near` against a threat at T: hidden when crouched, a clear shot when standing, close, not taken. */
  pickCover(T, near) {
    const h = this.h, g = this.grid;
    const R = AI.COVER_SEARCH;
    let best = null, bs = -1e9;
    const consider = (x, z, kind, ref) => {
      const dSelf = Math.hypot(x - near.x, z - near.z);
      if (dSelf > R) return;
      const dT = Math.hypot(x - T.x, z - T.z);
      if (dT < 3) return;
      if (ref && ref.taken && ref.taken !== h) return;
      for (const o of G.hijackers) if (o !== h && o.alive && Math.hypot(o.pos.x - x, o.pos.z - z) < 0.7) return;
      const hidden = !gridLOS(g, T.x, T.z, x, z, true);
      const shoot = gridLOS(g, T.x, T.z, x, z, false);
      if (!hidden && !shoot) return;
      let s = (hidden ? 3 : 0) + (shoot ? 2.5 : 0) + (ref ? 0.8 : 0) - dSelf * 0.35;
      s -= Math.abs(dT - 8) * 0.12;
      if (this.flank && Math.sign(x || 1) !== Math.sign(T.x || 1)) s += 2;
      if (s > bs) { bs = s; best = { x, z, hidden, shoot, ref }; }
    };
    for (const c of this.coverPoints) consider(c.x, c.z, c.kind, c);
    // aisle cells around us (rows of seat backs are low cover from the other aisle)
    const c0 = g.col(near.x), r0 = g.row(near.z), span = Math.round(R / g.cell);
    for (let r = r0 - span; r <= r0 + span; r += 2) for (let c = c0 - span; c <= c0 + span; c += 2) {
      if (!g.walkable(c, r)) continue;
      consider(g.centreX(c), g.centreZ(r), 'cell', null);
    }
    if (this.cover && this.cover.ref) this.cover.ref.taken = null;
    this.cover = best;
    this.atCover = false;
    if (!best) return;
    if (best.ref) best.ref.taken = h;
    const run = Math.hypot(best.x - h.pos.x, best.z - h.pos.z) > 2;
    this.faceYaw = null;
    this.moveTo(best.x, best.z, run ? AI.ALERT_SPEED : AI.PATROL_SPEED * 1.2, () => { this.atCover = true; this.peekT = rand(0.3, 1.0); this.peeking = false; });
    if (run && Math.random() < 0.35) AIShared.say('hj_cover', h);
  }

  // ---------------------------------------------------------------- hostage shield
  tryHostage() {
    const h = this.h;
    if (this.kind === 'voss' || AIShared.hostage || !G.passengers || h.state !== 'active') return false;
    if (h.health >= h.maxHealth * AI.HOSTAGE_HEALTH) return false;
    const o = nearestOp(h.pos, AI.HOSTAGE_PLAYER_DIST);
    if (!o) return false;
    const pax = G.passengers.nearestFree(h.pos, AI.HOSTAGE_PAX_DIST);
    if (!pax) return false;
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
  thinkShield(tdt, best) {
    if (best && (!this.tVisible || best.id !== this.targetId)) { this.targetId = best.id; this.tVisible = true; }
    const o = opById(this.targetId);
    if (o && this.tVisible) { this.lastSeen.copy(o.pos); this.lastSeenT = G.time; }
  }
  stepShield(dt) {
    const h = this.h;
    h.speed = 0;
    if (this.grabT > 0) { this.grabT -= dt; if (this.grabT <= 0) h.a.setBase('hostageHeld', { fade: 0.25 }); }
    const T = this.lastSeen;
    this.faceYaw = Math.atan2(-(T.x - h.pos.x), -(T.z - h.pos.z));
    h.yaw = dampAngle(h.yaw, this.faceYaw, 5, dt);
    if (this.hostage) G.passengers.hold(this.hostage, h, dt);
  }
  releaseHostage() {
    if (!this.hostage) return;
    G.passengers.release(this.hostage);
    this.hostage = null;
    if (AIShared.hostage === this) AIShared.hostage = null;
    const h = this.h;
    if (h.alive) { h.a.setBase(null, { fade: 0.2 }); if (h.state === 'active') { this.mode = 'combat'; this.coverT = 0; h.a.play('aimShoot', { loop: true }); } }
  }

  // ---------------------------------------------------------------- the lavatory ambush (H9)
  thinkAmbush() {
    const h = this.h, lav = this.lav;
    if (!lav) { this.burstOut(); return; }
    if (lav.open > 0.5) { this.burstOut(); return; }
    for (const o of ops) if (Math.hypot(o.pos.x - lav.doorPos.x, o.pos.z - lav.doorPos.z) < AI.AMBUSH_DIST) { this.burstOut(o); return; }
    h.c.root.visible = false;
  }
  burstOut(o) {
    const h = this.h;
    if (this.mode !== 'ambush') return;
    const cab = G.world.cabin, lav = this.lav;
    h.c.root.visible = true;
    if (lav) { cab.setLavDoor(lav.id, 1); cab.setLavSign(lav.id, false); G.audio.sfx('slam', { pos: G.world.airliner.toWorld(lav.doorPos, new THREE.Vector3()), gain: 0.9 }); }
    // step out of the doorway into the galley
    const out = lav ? lav.doorPos : h.pos;
    h.pos.set(out.x + (lav ? lav.side * 0.35 : 0), CB.FLOOR_Y, out.z);
    h.yaw = lav ? (lav.side > 0 ? -Math.PI / 2 : Math.PI / 2) : h.yaw;
    h.place();
    this.mode = 'idle';
    const t = o || nearestOp(h.pos);
    if (t) { this.engage(t, 'ambush'); this.reactAt = G.time + this.diff.reaction * 0.5; }
    else this.goSearch(h.pos);
    G.bus.emit('hijacker:ambush', { id: h.id });
  }

  // ---------------------------------------------------------------- movement
  moveTo(x, z, speed, onArrive = null, stopShort = 0) {
    const h = this.h;
    const path = this.pf.find(h.pos.x, h.pos.z, x, z);
    if (!path) { this.path = null; return false; }
    if (stopShort > 0) {
      // trim the end of the path so he stops a little short of the point
      let left = stopShort;
      const pts = path.points;
      while (pts.length > 1 && left > 0) {
        const a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b.x - a.x, b.z - a.z);
        if (L > left) { const k = (L - left) / L; pts[pts.length - 1] = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; break; }
        pts.pop(); left -= L;
      }
    }
    path.goalX = x; path.goalZ = z;
    this.path = path; this.pi = 0; this.want = speed; this.onArrive = onArrive;
    this.atCover = false;
    return true;
  }
  move(dt) {
    const h = this.h;
    let sp = 0;
    const busy = h.a.isPlaying('flashedStagger') || h.a.isPlaying('hostageGrab');
    if (this.path && !busy) {
      const pts = this.path.points;
      while (this.pi < pts.length) {
        const p = pts[this.pi];
        const dx = p.x - h.pos.x, dz = p.z - h.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.06) { this.pi++; continue; }
        const want = this.crouchWanted ? Math.min(this.want, 1.0) : this.want;
        const step = Math.min(d, want * dt);
        h.pos.x += dx / d * step; h.pos.z += dz / d * step;
        sp = want;
        this.moveYaw = Math.atan2(-dx, -dz);
        break;
      }
      if (this.pi >= pts.length) { this.path = null; const cb = this.onArrive; this.onArrive = null; if (cb) cb(); }
    }
    // keep apart from the others
    const g = this.grid;
    for (const o of G.hijackers) {
      if (o === h || !o.alive || o.static || o.state === 'dead' || Math.abs(o.pos.y - h.pos.y) > 1) continue;
      const dx = h.pos.x - o.pos.x, dz = h.pos.z - o.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.001 && d < 0.5) {
        const push = (0.5 - d) * 0.5, nx = h.pos.x + dx / d * push, nz = h.pos.z + dz / d * push;
        if (g.walkable(g.col(nx), g.row(nz))) { h.pos.x = nx; h.pos.z = nz; }
      }
    }
    // face where you are going (running) or what you are watching
    const fighting = this.mode === 'combat' || this.mode === 'rush';
    const want = (sp > 1.6 || this.faceYaw === null) && sp > 0 ? this.moveYaw : (this.faceYaw ?? h.yaw);
    h.yaw = dampAngle(h.yaw, want, fighting ? 9 : 5, dt);
    h.speed = sp;
    h.crouch = this.crouchWanted && sp < 1.2;
    // curtains part as he walks through
    if (sp > 0) for (const c of G.world.cabin.curtains) {
      if (!c.breached && Math.abs(h.pos.z - c.z) < 0.55 && h.pos.x > c.x0 - 0.1 && h.pos.x < c.x1 + 0.1) {
        if (c.target < 1) G.audio.sfx('cloth', { pos: G.world.airliner.toWorld(h.pos, new THREE.Vector3()), gain: 0.5 });
        c.target = 1; c.hold = 1.6;
      }
    }
  }

  // ---------------------------------------------------------------- aiming and shooting
  aimAt(dt) {
    const h = this.h;
    const fighting = FIGHT.has(this.mode) || h.state === 'wounded';
    if (!fighting) { h.a.setAim(0, 0); this.lookOff = Math.sin(G.time * 0.4 + this.swayT) * 0.35 * (this.mode === 'idle' && !this.path ? 1 : 0.3); return; }
    this.lookOff = 0;
    const o = opById(this.targetId);
    const tgt = o && this.tVisible ? o.chest : _v.set(this.lastSeen.x, (this.lastSeen.y || h.pos.y) + 1.2, this.lastSeen.z);
    h.headAF(this.eye);
    const dx = tgt.x - this.eye.x, dy = tgt.y - (this.eye.y - 0.15), dz = tgt.z - this.eye.z;
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    h.a.setAim(pitch, 1);
    if (h.state === 'wounded') h.yaw = dampAngle(h.yaw, Math.atan2(-dx, -dz), 3, dt);
  }
  fire(dt) {
    const h = this.h;
    const fighting = FIGHT.has(this.mode) || h.state === 'wounded';
    if (!fighting || !h.weapon || !h.weapon.parent) return;
    if (G.time < this.reactAt || G.time < this.nextShot || this.reloading) return;
    if (h.a.isPlaying('flashedStagger') || h.a.isPlaying('hostageGrab') || (this.mode === 'shield' && this.grabT > 0)) return;
    if (this.atCover && this.cover && this.cover.hidden && !this.peeking) return;
    if (this.path && this.want > 1.6) return;
    const o = opById(this.targetId);
    if (!o || !this.tVisible || o.down) return;
    const yawTo = Math.atan2(-(o.pos.x - h.pos.x), -(o.pos.z - h.pos.z));
    if (Math.abs(wrapAngle(yawTo - h.yaw)) > 0.45) return;
    const wid = this.gunId();
    const def = W[wid], auto = wid !== 'pistol';
    if (this.burst <= 0) this.burst = auto ? randInt(AI.BURST_SMG[0], AI.BURST_SMG[1]) : randInt(AI.BURST_PISTOL[0], AI.BURST_PISTOL[1]);
    this.shoot(o, wid);
    this.burst--; this.mag--;
    if (this.mag <= 0) {
      this.reloading = true; this.reloadUntil = G.time + def.reload; this.burst = 0;
      h.a.play('reloadTactical', { fade: 0.1 });
      if (Math.random() < 0.6) AIShared.say('hj_reload', h);
      this.nextShot = this.reloadUntil + 0.2;
      return;
    }
    const pause = auto ? AI.PAUSE_SMG : AI.PAUSE_PISTOL;
    this.nextShot = G.time + (this.burst > 0 ? 60 / def.rpm : rand(pause[0], pause[1]) * (this.mode === 'shield' ? 1.5 : 1) * (h.state === 'wounded' ? 1.6 : 1));
  }
  /** The weapon table entry his rounds use (CONFIG.weapons); a mission's brain may carry its own rifle. */
  gunId() { return this.h.weaponId === 'pistol' ? 'pistol' : 'smg'; }
  /** The sound of his shot. */
  gunSound(wid) { return wid; }
  /** Extra factors on the hit chance against operator o at d metres (a mission's lighting, NVGs, ropes). */
  chanceMult() { return 1; }
  /** A miss struck the space at env (the round along md). */
  missImpact(env, md) {
    const surface = env.surface === 'hull' || env.surface === 'window' ? 'plastic' : env.surface;
    G.fx.impact(env.point.clone(), env.normal.clone(), surface, md.clone(), { gain: 0.5 });
  }
  muzzleAF(out) {
    const w = this.h.weapon, s = w && w.userData.sockets && w.userData.sockets.muzzle;
    if (!s) return this.h.chestAF(out);
    w.updateMatrixWorld(true);
    _w.copy(s.pos).applyMatrix4(w.matrixWorld);
    return G.world.airliner.toLocal(_w, out);
  }
  /** One round at operator o: the hit-chance formula, the body-part roll, or a miss that lands within 0.6 m of them. */
  shoot(o, wid) {
    const h = this.h, def = W[wid];
    const muzzle = this.muzzleAF(_m);
    const d = muzzle.distanceTo(o.chest);
    const c = this.seen.get(o.id) || {};
    const moveF = o.still ? 1.0 : o.running ? 0.5 : 0.75;
    const coverF = o.crouch && c.low ? 0.4 : 1.0;
    const flashF = h.flashed > 0 ? 0.1 : 1.0;
    // the Pointman's shield, facing the shooter
    const fy = o.yaw, facing = (-Math.sin(fy) * (h.pos.x - o.pos.x) - Math.cos(fy) * (h.pos.z - o.pos.z)) / (Math.hypot(h.pos.x - o.pos.x, h.pos.z - o.pos.z) || 1) > 0.5;
    const shieldF = o.shield && facing ? 0.3 : 1.0;
    const woundF = h.state === 'wounded' ? 0.6 : 1.0;
    const chance = this.diff.accuracy * Math.sqrt(clamp(1 - d / 45, 0, 1)) * moveF * coverF * flashF * shieldF * woundF * this.chanceMult(o, d);
    const dir = _d.subVectors(o.chest, muzzle).normalize();
    // sound, flash, recoil, and the noise every hijacker within 40 m hears
    const al = G.world.airliner;
    G.audio.sfx(this.gunSound(wid), { pos: al.toWorld(muzzle, new THREE.Vector3()), gain: 0.95, rate: 0.95 + Math.random() * 0.1 });
    G.fx.muzzle(muzzle, dir, 1, false);
    h.a.kick(0.5);
    G.bus.emit('noise', { pos: muzzle.clone(), radius: AI.HEAR.loud, kind: 'hjshot', by: h.id });
    G.bus.emit('npc:shot', { id: h.id, target: o.id, pos: muzzle.clone() });
    if (Math.random() < chance) {
      const r = Math.random(), headP = G.difficulty === 'tierOne' ? AI.HEAD_ROLL_TIER_ONE : AI.PART_ROLL.head;
      const R = AI.PART_ROLL;
      const group = r < headP ? 'head' : r < headP + R.torso ? 'torso' : r < headP + R.torso + R.arms ? 'arms' : 'legs';
      const list = PART_LIST[group], part = list[Math.floor(Math.random() * list.length)];
      const mult = part === 'head' ? def.head : PART_MULT(part);
      const info = { part, dir: dir.clone(), from: muzzle.clone(), weapon: wid, by: h.id, shieldChecked: true };
      if (o.p.local && G.combat) G.combat.damagePlayer(o.p, def.damage * mult, info);
      else G.bus.emit('npc:hit', { target: o.id, amount: def.damage * mult, info });
    } else {
      // a miss: the round lands somewhere within 0.6 m of the target (never costs hull integrity)
      _v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.25, AI.MISS_RADIUS));
      _w.copy(o.chest).add(_v);
      const md = _w.sub(muzzle).normalize();
      const env = raycastCabin(G.world.cabin, muzzle, md, 60, _hit);
      if (env) this.missImpact(env, md);
      if (o.p.local && d > 2 && Math.random() < 0.35) G.audio.sfx('ricochet', { gain: 0.35, rate: 1.2 });
    }
  }
}

// ---------------------------------------------------------------- Voss
/**
 * Voss holds the flight deck behind the captain's seat. When the door comes down he drags Captain Hale up as a shield
 * and fires through the gap; his exposed side and head are the only safe shots. He never surrenders.
 */
export class VossBrain extends HijackerBrain {
  constructor(h, o = {}) {
    super(h, Object.assign({ kind: 'voss' }, o));
    this.kind = 'voss';
    this.mode = 'cockpit';
    this.faceYaw = 0;
    h.a.setLowReady(true);
  }
  checkSurrender() { return false; }
  /** The door is nearly through: grab the captain and face the door. */
  takeShield() {
    if (this.mode === 'vossShield') return;
    const h = this.h, pilot = G.crew.find((c) => c.role === 'pilot');
    this.mode = 'vossShield';
    h.a.setLowReady(false);
    h.yaw = Math.PI;
    this.faceYaw = Math.PI;
    if (pilot) { pilot.takeHostage(h); this.pilot = pilot; }
    h.a.setBase('hostageHeld', { fade: 0.3 });
    G.audio.say('voss_hostage', { priority: true });
  }
  onHurt(hit) {
    this.cool.event = G.time;
    const src = hit.by ? G.players.get(hit.by) : null;
    const o = src ? opById(src.id) : null;
    if (o) { this.targetId = o.id; this.lastSeen.copy(o.pos); this.lastSeenT = G.time; }
    if (this.mode === 'cockpit') this.takeShield();
  }
  onDeath() { if (this.pilot) this.pilot.releaseHostage(); G.audio.say('voss_down', { now: true }); }
  onFlash(pos) {
    const h = this.h;
    h.headAF(this.eye);
    if (this.eye.distanceTo(pos) > W.FLASH_RANGE || !cabinLOS(G.world.cabin, this.eye, pos, false)) return;
    h.flashed = Math.max(h.flashed, W.FLASH_BLIND * 0.6);
  }
  onShout() {}
  onAllyDown() {}
  onAlarm() { this.h.a.setLowReady(false); }
  think(tdt) {
    const h = this.h;
    h.headAF(this.eye);
    let best = null, bd = 1e9;
    for (const o of ops) {
      let c = this.seen.get(o.id);
      if (!c) { c = {}; this.seen.set(o.id, c); }
      canSee(this.eye, h.yaw, o, c, true);
      if (c.visible && !o.down && c.d < bd) { bd = c.d; best = o; }
    }
    this.tVisible = !!best;
    if (best) {
      if (this.targetId !== best.id || G.time - this.lastSeenT > 2) this.reactAt = Math.max(this.reactAt, G.time + this.diff.reaction * 0.8);
      this.targetId = best.id; this.lastSeen.copy(best.pos); this.lastSeenT = G.time;
      if (this.mode === 'cockpit') this.takeShield();
    }
  }
  step(dt) {
    const h = this.h;
    if (!h.alive || h.state !== 'active') { h.speed = 0; return; }
    this.tickAcc -= dt;
    if (this.tickAcc <= 0) { this.tickAcc += AI.TICK_NEAR; this.think(AI.TICK_NEAR); }
    h.speed = 0;
    if (this.mode === 'vossShield') {
      // sways behind the captain: the head clears his shoulder about 70% of the time
      this.swayT += dt;
      const s = Math.sin(this.swayT * Math.PI * 2 / 2.4);
      const side = s > -0.4 ? 1 : -1;
      const x = COCKPIT_VOSS[0] + side * 0.12 * Math.min(1, Math.abs(s) + 0.3);
      h.pos.x += (x - h.pos.x) * Math.min(1, dt * 4);
      if (this.pilot) this.pilot.holdBy(h, dt);
      const T = this.lastSeen;
      if (this.lastSeenT > 0) h.yaw = dampAngle(h.yaw, Math.atan2(-(T.x - h.pos.x), -(T.z - h.pos.z)), 6, dt);
    } else h.yaw = dampAngle(h.yaw, this.faceYaw, 4, dt);
    this.aimAt(dt);
    if (this.mode === 'vossShield') this.fire(dt);
    if (this.reloading && G.time >= this.reloadUntil) { this.reloading = false; this.mag = W.pistol.mag; }
    h.aware = true;
  }
}
const COCKPIT_VOSS = [0, -29.0];

/** The cockpit rush during the lance cut: they come up the aisles from behind, already alerted. */
export function makeRusher(h, target) {
  const b = new HijackerBrain(h, { kind: 'rush', home: h.pos, yaw: h.yaw });
  b.mode = 'idle';
  const o = target ? opById(target) : nearestOp(h.pos);
  if (o) { b.engage(o, 'rush'); b.reactAt = G.time + b.diff.reaction; }
  else b.goSearch(new THREE.Vector3(0, CB.FLOOR_Y, -25.5));
  return b;
}
