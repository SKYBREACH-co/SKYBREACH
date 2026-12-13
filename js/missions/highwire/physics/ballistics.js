// The MR-12's rounds: real projectiles in the Tower Frame, stepped at 240 Hz. Drag on the air-relative velocity
// (dv/dt = -k |v - wind| (v - wind), so the speed along the shot follows v(t) = v0 / (1 + k v0 t) in still air and the
// crosswind drift comes out as wind x (t - R / v0)), gravity, and the helicopter's own velocity carried from the
// muzzle. Each sub-step's segment is tested against the hostiles' hitboxes and the tower (roof boxes, floors, glass).
// Every other weapon stays hitscan.
import * as THREE from 'three';
import { raycastTargets } from '../../../physics/collision.js';
import { HW } from '../config.js';

const S = HW.sniper, GRAV = HW.frame.GRAVITY;
const _d = new THREE.Vector3(), _a = new THREE.Vector3(), _rel = new THREE.Vector3(), _p = new THREE.Vector3(), _o = new THREE.Vector3();
const _hit = { normal: new THREE.Vector3(), point: new THREE.Vector3(), curtains: [] };

/** One sub-step of a round's flight: velocity and position change in place. */
function integrate(pos, vel, wind, h) {
  _rel.subVectors(vel, wind);
  const sp = _rel.length();
  _a.copy(_rel).multiplyScalar(-S.K * sp);
  _a.y -= GRAV;
  vel.addScaledVector(_a, h);
  pos.addScaledVector(vel, h);
}

/**
 * The elevation (radians) between the line of sight and the bore that makes the round cross the sight line at the
 * zero range (150 m) in still air: the reticle's centre is true at 150 m, high nearer, low beyond.
 */
export function zeroAngle(range = S.ZERO) {
  let ang = 0;
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), still = new THREE.Vector3();
  for (let it = 0; it < 4; it++) {
    pos.set(0, 0, 0); vel.set(0, Math.sin(ang), -Math.cos(ang)).multiplyScalar(S.V0);
    let t = 0;
    while (-pos.z < range && t < S.MAX_T) { integrate(pos, vel, still, S.STEP); t += S.STEP; }
    ang += Math.atan2(-pos.y, range);
  }
  return ang;
}

export class Projectile {
  constructor(pos, vel, o = {}) {
    this.pos = pos.clone(); this.vel = vel.clone();
    this.start = pos.clone();
    this.t = 0; this.done = false;
    this.by = o.by || null; this.weapon = o.weapon || 'mr12'; this.damage = o.damage ?? S.DAMAGE; this.head = o.head ?? 3;
    this.onHit = o.onHit || null; this.onImpact = o.onImpact || null; this.onExpire = o.onExpire || null;
    this.ignore = o.ignore || null;
    this.trail = [pos.clone()];
  }
}

export class Ballistics {
  /** space: the TowerSpace (raycast, throughGlass); storm: the wind; targets(): what a round can hit. */
  constructor(space, storm, targets) {
    this.space = space; this.storm = storm; this.targets = targets;
    this.live = [];
    this.zero = zeroAngle();
    this.acc = 0;
  }
  /**
   * Fire along the sight line `dir` (unit, TF) from `origin`: the bore is raised by the zero angle, and the
   * helicopter's velocity `inherit` (m/s) is added at the muzzle.
   */
  fire(origin, dir, inherit, o = {}) {
    const v = this.boreDir(dir, _d).multiplyScalar(S.V0);
    if (inherit) v.add(inherit);
    const pr = new Projectile(origin, v, o);
    this.live.push(pr);
    return pr;
  }
  /** The bore direction for a sight line (the zero angle up, about the sight line's own horizontal axis). */
  boreDir(dir, out) {
    const h = Math.hypot(dir.x, dir.z) || 1;
    const pitch = Math.atan2(dir.y, h) + this.zero;
    return out.set(dir.x / h * Math.cos(pitch), Math.sin(pitch), dir.z / h * Math.cos(pitch));
  }
  /** Advance every live round by dt in 1/240 s sub-steps. */
  step(dt) {
    if (!this.live.length) { this.acc = 0; return; }
    this.acc += dt;
    while (this.acc >= S.STEP) {
      this.acc -= S.STEP;
      for (let i = this.live.length - 1; i >= 0; i--) {
        const pr = this.live[i];
        this.advance(pr, S.STEP);
        if (pr.done) this.live.splice(i, 1);
      }
    }
  }
  advance(pr, h) {
    const wind = this.storm.windAt(pr.pos, _p);
    const fx = pr.pos.x, fy = pr.pos.y, fz = pr.pos.z;
    integrate(pr.pos, pr.vel, wind, h);
    pr.t += h;
    // the segment this sub-step covered
    _d.set(pr.pos.x - fx, pr.pos.y - fy, pr.pos.z - fz);
    let len = _d.length();
    if (len < 1e-6) return;
    _d.multiplyScalar(1 / len);
    let ox = fx, oy = fy, oz = fz;
    for (let pass = 0; pass < 3; pass++) {
      const o = _o.set(ox, oy, oz);
      const env = this.space.raycast(o, _d, len, _hit);
      const tg = raycastTargets(this.targets(), o, _d, env ? env.t : len, pr.ignore);
      if (tg) {
        const point = o.clone().addScaledVector(_d, tg.t);
        pr.done = true; pr.pos.copy(point);
        if (pr.onHit) pr.onHit(pr, tg, point, _d.clone());
        return;
      }
      if (!env) break;
      // a pane: crack it or open it and carry on with less energy
      if (env.surface === 'glass' && this.space.throughGlass) {
        const go = this.space.throughGlass(env, _d, { weapon: pr.weapon, damage: pr.damage, head: pr.head }, { id: pr.by });
        if (go) {
          pr.damage *= go.damage;
          if (go.spread) deflect(pr.vel, go.spread);
          ox = env.point.x + _d.x * 0.04; oy = env.point.y + _d.y * 0.04; oz = env.point.z + _d.z * 0.04;
          len -= env.t + 0.04;
          if (len <= 0) break;
          continue;
        }
      }
      pr.done = true; pr.pos.copy(env.point);
      if (pr.onImpact) pr.onImpact(pr, env.point.clone(), env.normal.clone(), env.surface, _d.clone());
      return;
    }
    if (pr.trail.length < 64 && (pr.trail.length < 2 || pr.trail[pr.trail.length - 1].distanceToSquared(pr.pos) > 400)) pr.trail.push(pr.pos.clone());
    // spent: too long in the air, or far below the roof
    if (pr.t > S.MAX_T || pr.pos.y < HW.frame.STREET_Y + 2) {
      pr.done = true;
      if (pr.onExpire) pr.onExpire(pr);
    }
  }
  /**
   * Where a round fired now would land: simulated with the same wind, gravity and inherited velocity (targets
   * included), up to maxT seconds. Returns { point, t, target } or null. Used for the ballistic dot.
   */
  predict(origin, dir, inherit, maxT = 1.0, out = {}) {
    const pos = (out.pos = out.pos || new THREE.Vector3()).copy(origin);
    const vel = (out.vel = out.vel || new THREE.Vector3());
    this.boreDir(dir, vel).multiplyScalar(S.V0);
    if (inherit) vel.add(inherit);
    const wind = this.storm.windAt(origin, out.wind || (out.wind = new THREE.Vector3()));
    const h = S.STEP * 2, d = out.d || (out.d = new THREE.Vector3()), o = out.o || (out.o = new THREE.Vector3());
    out.point = out.point || new THREE.Vector3();
    for (let t = 0; t < maxT; t += h) {
      o.copy(pos);
      integrate(pos, vel, wind, h);
      d.subVectors(pos, o);
      const len = d.length();
      d.multiplyScalar(1 / len);
      const env = this.space.raycast(o, d, len, _hit, { skipGlass: true });
      const tg = raycastTargets(this.targets(), o, d, env ? env.t : len, null);
      if (tg) { out.point.copy(o).addScaledVector(d, tg.t); out.t = t; out.target = tg.target; return out; }
      if (env) { out.point.copy(env.point); out.t = t; out.target = null; return out; }
    }
    return null;
  }
  /**
   * The point a round fired now would pass at range R along the sight line (same wind, gravity and inherited
   * velocity, no collisions): the scope's ballistic dot for whatever is under the reticle.
   */
  pointAtRange(origin, dir, inherit, R, out = {}) {
    const pos = (out.pos = out.pos || new THREE.Vector3()).copy(origin);
    const vel = (out.vel = out.vel || new THREE.Vector3());
    this.boreDir(dir, vel).multiplyScalar(S.V0);
    if (inherit) vel.add(inherit);
    const wind = this.storm.windAt(origin, out.wind || (out.wind = new THREE.Vector3()));
    const rel = out.rel || (out.rel = new THREE.Vector3());
    for (let t = 0; t < S.MAX_T; t += S.STEP) {
      integrate(pos, vel, wind, S.STEP);
      if (rel.subVectors(pos, origin).dot(dir) >= R) return pos;
    }
    return null;
  }
  clear() { this.live.length = 0; this.acc = 0; }
}

const _ga = new THREE.Vector3(), _gb = new THREE.Vector3();
/** Turn a velocity by up to `deg` degrees in a random direction (a round that went on through glass). */
function deflect(v, deg) {
  const s = v.length();
  if (!s) return;
  _ga.copy(v).multiplyScalar(1 / s);
  _gb.set(Math.abs(_ga.x) > 0.9 ? 0 : 1, Math.abs(_ga.x) > 0.9 ? 1 : 0, 0).cross(_ga).normalize().applyAxisAngle(_ga, Math.random() * Math.PI * 2);
  v.applyAxisAngle(_gb, deg * Math.PI / 180 * Math.sqrt(Math.random()));
}

/** The tower's surface name for an impact effect (rounds on the roof read as concrete, steel or glass). */
export function impactSurface(surface) {
  if (!surface) return 'plastic';
  if (surface === 'glass' || surface === 'fixedGlass') return 'window';
  if (surface === 'metal' || surface === 'steel' || surface === 'door') return 'steel';
  return surface;
}

export { integrate };
