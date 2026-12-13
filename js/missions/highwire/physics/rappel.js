// Facade rappel physics (New physics: Facade rappel), built on Mission 1's grapple Line: the line's length L is the
// rope from the parapet's bend to the harness, its anchorWorld the bend (x, +1.1, +21.0), anchorNormal the glass's
// outward normal, payout the descender's rate, brakeLocked Left Shift, taut and tension as the grapple keeps them.
// The operator is a point mass at the harness (the hips), hanging face first and head down. Each fixed step:
//  - the descender pays out at up to 1.5 m/s (W), takes in at 0.3 m/s (S, the powered ascender), eases to a stop
//    with nothing held and stops hard on Left Shift; the rope never runs past its stop knot;
//  - gravity; with the boots on the glass, A / D walk the body sideways (the glass's friction damps any swing along
//    it) and Space pushes off at 4 m/s straight out;
//  - the rope: never longer than L from the bend, and when it is taut it lets the body down no faster than the
//    descender pays out. That is the whole pendulum: pushed off, the body swings out and back about the bend with
//    omega = sqrt(9.81 / L) (about 4.2 m out for an 11 m rope), and sideways off the anchor line the rope's slant
//    pulls it back towards the line;
//  - no further than 1.5 m sideways off the anchor line;
//  - the glass is a plane STANDOFF (the boots to the hips) out from the facade: boots meeting it stop dead (the
//    thud's speed is reported).
// The window breach is not this pendulum but a scripted arc (BreachArc): a Hermite curve from the wall contact point,
// out 1.8 m and down 0.4 m at 0.5 s (the frame charge fires), then back in through the opening to the landing spot at
// 1.6 s, the descender letting out 1.5 m more rope on the way.
import * as THREE from 'three';
import { Line } from '../../../physics/grapple.js';
import { HW } from '../config.js';
import { clamp, damp, smoothstep } from '../../../utils.js';

const RP = HW.rappel, GRAV = HW.frame.GRAVITY;
const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const approach = (v, t, step) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));

export class Rappel extends Line {
  constructor() {
    super();
    this.harness = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.lat = new THREE.Vector3(1, 0, 0);    // along the glass, sideways (UP x normal)
    this.wallD = 0;                           // the glass plane: harness . normal = wallD + STANDOFF at the boots
    this.wall = true;                         // the facade (the shaft rappel hangs free)
    this.rate = 0;                            // the descender: + paying out, - taking in (m/s)
    this.maxL = RP.L_MAX;
    this.contact = false;                     // boots on the glass
    this.swing = 0;                           // how far the body is off the glass (m)
  }
  /**
   * Clip on: the rope over the bend (TF) on a wall with outward normal n, L below it, the body hanging against the
   * glass. Returns this.
   */
  clipOn(bend, n, L = RP.L_START) {
    this.reset();
    this.active = true;
    this.anchorWorld.copy(bend);
    this.anchorNormal.copy(n).normalize();
    this.lat.crossVectors(UP, this.anchorNormal).normalize();
    this.wallD = bend.dot(this.anchorNormal);
    this.L = L; this.prevD = L; this.rate = 0; this.maxL = RP.L_MAX;
    this.hangPoint(this.harness);
    this.vel.set(0, 0, 0);
    this.contact = true; this.taut = true; this.swing = 0;
    return this;
  }
  /** Where the harness hangs at rest on the glass for the current length (and lateral offset 0). */
  hangPoint(out) {
    const s = RP.STANDOFF;
    return out.copy(this.anchorWorld).addScaledVector(this.anchorNormal, s).addScaledVector(UP, -Math.sqrt(Math.max(0.01, this.L * this.L - s * s)));
  }
  /** Sideways off the anchor line (m). */
  side() { return _d.subVectors(this.harness, this.anchorWorld).dot(this.lat); }
  /** Out from the glass (m; the boots touch at STANDOFF). */
  out() { return this.harness.dot(this.anchorNormal) - this.wallD; }

  /**
   * One fixed step. inp: { lower, climb, brake, side (-1..1), push }. ev (reused): { thud (speed into the glass, 0 if
   * none), pushed, stop (the descender reached its stop knot) }.
   */
  step(dt, inp, ev) {
    ev.thud = 0; ev.pushed = false; ev.stop = false;
    // the descender
    const want = inp.brake ? 0 : inp.lower ? RP.LOWER : inp.climb ? -RP.CLIMB : 0;
    const acc = inp.brake ? RP.BRAKE : want !== 0 ? RP.ACCEL : RP.COAST;
    this.rate = approach(this.rate, want, acc * dt);
    this.brakeLocked = !!inp.brake;
    const L0 = this.L;
    this.L = clamp(this.L + this.rate * dt, RP.L_MIN, this.maxL);
    if (this.L >= this.maxL && this.rate > 0) { this.rate = 0; ev.stop = true; }
    if (this.L <= RP.L_MIN && this.rate < 0) this.rate = 0;
    const payout = (this.L - L0) / dt;
    this.payout = payout;
    this.paying = payout > 0.01; this.reeling = payout < -0.01;
    const H = this.harness, V = this.vel, B = this.anchorWorld, n = this.anchorNormal, t = this.lat;
    V.y -= GRAV * dt;
    // boots on the glass: walking sideways, the swing along the glass damped, the push-off
    if (this.contact && this.wall) {
      const vl = V.dot(t);
      const nl = inp.side ? damp(vl, inp.side * RP.SIDE_SPEED, RP.WALK_ACCEL, dt) : damp(vl, 0, RP.WALL_FRICTION, dt);
      V.addScaledVector(t, nl - vl);
      if (inp.push) { V.addScaledVector(n, RP.PUSH); ev.pushed = true; this.contact = false; }
    }
    H.addScaledVector(V, dt);
    // the rope and the glass, twice over so neither leaves the other violated
    let into = 0;
    for (let k = 0; k < 2; k++) {
      _d.subVectors(H, B);
      const dist = _d.length();
      if (dist > this.L) {
        _d.multiplyScalar(1 / dist);
        H.copy(B).addScaledVector(_d, this.L);
        const vr = V.dot(_d);
        if (vr > payout) V.addScaledVector(_d, payout - vr);
      }
      if (this.wall) {
        const s = H.dot(n) - this.wallD;
        if (s < RP.STANDOFF) {
          H.addScaledVector(n, RP.STANDOFF - s);
          const vn = V.dot(n);
          if (vn < 0) { into = Math.max(into, -vn); V.addScaledVector(n, -vn); }
        }
      }
    }
    // never more than SIDE_MAX off the anchor line
    const sd = _d.subVectors(H, B).dot(t);
    if (Math.abs(sd) > RP.SIDE_MAX) {
      const sg = Math.sign(sd);
      H.addScaledVector(t, sg * RP.SIDE_MAX - sd);
      const v = V.dot(t);
      if (v * sg > 0) V.addScaledVector(t, -v);
    }
    const wasOff = !this.contact;
    this.swing = this.wall ? H.dot(n) - this.wallD - RP.STANDOFF : 0;
    this.contact = this.wall && this.swing < 0.02;
    if (this.contact && (wasOff || into > RP.THUD_V)) ev.thud = into;
    // the rope's state, as the grapple keeps it: taut, and the tension (the weight's share along it plus the swing)
    const dist = _d.subVectors(H, B).length();
    this.taut = dist >= this.L - 0.01;
    const cosA = dist > 1e-3 ? -_d.y / dist : 1;
    const vt2 = V.lengthSq();
    this.tension = this.taut ? HW.fastrope.MASS * (GRAV * Math.max(0, cosA) * (this.contact ? 0.95 : 1) + vt2 / Math.max(1, this.L)) : 0;
    this.stretchRate = (dist - this.prevD) / dt; this.prevD = dist;
    return ev;
  }
}

/**
 * The scripted breach swing: a Hermite curve through three keys (TF positions with velocities): the wall contact
 * point at 0 (pushed off: 4 m/s out and sinking), 1.8 m out and 0.4 m down at the far point at FIRE_T, and the
 * landing spot (the hips HIP above the boots) at LAND_T, coming in through the opening. Sideways, the body eases from
 * where it was to the middle of its pane.
 */
export class BreachArc {
  constructor(from, n, land) {
    const out = from.clone().addScaledVector(n, RP.BREACH_OUT); out.y -= RP.BREACH_DOWN;
    this.n = n.clone();
    this.keys = [
      { t: 0, p: from.clone(), v: n.clone().multiplyScalar(RP.PUSH).setY(-RP.PUSH_DOWN) },
      { t: RP.BREACH_FIRE_T, p: out, v: new THREE.Vector3(0, -RP.APEX_V, 0) },
      { t: RP.BREACH_LAND_T, p: land.clone(), v: n.clone().multiplyScalar(-RP.IN_V).setY(-RP.IN_DOWN) }
    ];
    // sideways: along the glass, from the start to the pane's middle
    this.lat = new THREE.Vector3().crossVectors(UP, n).normalize();
    this.side0 = from.dot(this.lat); this.side1 = land.dot(this.lat);
    for (const k of this.keys) { const s = k.p.dot(this.lat); k.p.addScaledVector(this.lat, -s); k.v.addScaledVector(this.lat, -k.v.dot(this.lat)); }
  }
  /** The hips at time t (clamped to the arc), and optionally their velocity. */
  at(t, out, vel = null) {
    const K = this.keys, T = clamp(t, 0, K[2].t);
    const a = T <= K[1].t ? K[0] : K[1], b = T <= K[1].t ? K[1] : K[2];
    const h = b.t - a.t, s = (T - a.t) / h, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    out.set(0, 0, 0).addScaledVector(a.p, h00).addScaledVector(a.v, h10 * h).addScaledVector(b.p, h01).addScaledVector(b.v, h11 * h);
    const k = smoothstep(0, K[2].t, T), side = this.side0 + (this.side1 - this.side0) * k;
    out.addScaledVector(this.lat, side);
    if (vel) {
      const d00 = (6 * s2 - 6 * s) / h, d10 = 3 * s2 - 4 * s + 1, d01 = (-6 * s2 + 6 * s) / h, d11 = 3 * s2 - 2 * s;
      vel.set(0, 0, 0).addScaledVector(a.p, d00).addScaledVector(a.v, d10).addScaledVector(b.p, d01).addScaledVector(b.v, d11);
      const ds = T > 0 && T < K[2].t ? (this.side1 - this.side0) * 6 * (T / K[2].t) * (1 - T / K[2].t) / K[2].t : 0;
      vel.addScaledVector(this.lat, ds);
    }
    return out;
  }
  /** Out from the glass line at time t (negative: inside the tower). */
  outAt(t, wallD) { return this.at(t, _d).dot(this.n) - wallD; }
}
