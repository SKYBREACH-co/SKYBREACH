// The three helicopters of Operation Highwire and their scripted moves: Wraith 1 (the squad and Mercer), Wraith 2
// (Hawk) and Rook's Corsair. Phases and cutscenes call these; each move sets the controllers' modes (path, orbit,
// hover, climb). Also the rotor sounds and the rotor wash sources.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { CONFIG } from '../../../config.js';
import { HW } from '../config.js';
import { buildWraith, buildCorsair, Heli } from '../models/helicopter.js';
import { AIR_STATION, briefingFlight, briefingFlight2, approachToHover, corsairArrival, corsairCrash, orbitPoint, ORBIT_ENTRY_ANGLE, extractionLanding, EXTRACTION_LAND } from '../paths.js';
import { RotorWash } from '../physics/rotorwash.js';

const H = HW.heli;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const _v = new THREE.Vector3();

export class Fleet {
  constructor(root) {
    this.root = root;
    this.w1 = new Heli(buildWraith('WRAITH 1'), { id: 'wraith1' });
    this.w2 = new Heli(buildWraith('WRAITH 2'), { id: 'wraith2' });
    this.corsair = new Heli(buildCorsair(), { id: 'corsair' });
    for (const h of this.all) root.add(h.m.group);
    this.wash = new RotorWash(root);
    this.corsair.visible = false;
    this.toAirStation();
  }
  get all() { return [this.w1, this.w2, this.corsair]; }

  // ---------------------------------------------------------------- moves
  /** Both Wraiths on the air station apron, rotors turning slowly (the lobby). */
  toAirStation() {
    this.w1.place(AIR_STATION.pads.wraith1, AIR_STATION.yaw); this.w1.mode = 'free'; this.w1.rps = 1.2; this.w1.spinUp(2.4);
    this.w2.place(AIR_STATION.pads.wraith2, AIR_STATION.yaw); this.w2.mode = 'free'; this.w2.rps = 1.0; this.w2.spinUp(2.2);
    for (const h of [this.w1, this.w2]) { h.pitch = 0; h.sway = 0; h.visible = true; h.m.setDoor('left', 0); h.m.setDoor('right', 0); h.apply(); }
    this.corsair.visible = false; this.corsair.mode = 'free'; this.corsair.rps = 0;
    this.wash.sources.length = 0; this.wash.add(this.w1); this.wash.add(this.w2);
  }
  /** The briefing flight: both lift off and run to the tower (duration in seconds). */
  briefing(duration = 100) {
    for (const h of [this.w1, this.w2]) { h.spinUp(h.fullRps); h.rps = Math.max(h.rps, 3.6); h.sway = 0.6; }
    this.w1.fly(briefingFlight(), { duration, onEnd: () => this.overwatchOrbit() });
    this.w2.fly(briefingFlight2(), { duration: duration + 4, onEnd: () => this.hawkOrbit() });
  }
  /** Jump straight to the overwatch orbit entry (skip, checkpoints, tests). */
  atOrbitEntry() {
    const O = H.ORBIT;
    for (const h of [this.w1, this.w2]) { h.rps = h.fullRps; h.spinUp(h.fullRps); h.sway = 1; }
    // already heading along the circle (anticlockwise from above: the heading at angle a is a)
    this.w1.place(orbitPoint(ORBIT_ENTRY_ANGLE, O.r, O.y), ORBIT_ENTRY_ANGLE);
    this.w2.place(orbitPoint(ORBIT_ENTRY_ANGLE + Math.PI, H.HAWK_ORBIT.r, H.HAWK_ORBIT.y), ORBIT_ENTRY_ANGLE + Math.PI);
    this.overwatchOrbit(); this.hawkOrbit();
  }
  /** Wraith 1: two laps at 120 m radius, 40 m above the roof, 8.5 m/s, anticlockwise from above (left door to the tower). */
  overwatchOrbit() {
    const O = H.ORBIT;
    this.w1.sway = 1;
    this.w1.orbit({ r: O.r, y: O.y, v: O.v, dir: 1 });
    G.bus.emit('heli:orbit', { id: 'wraith1' });
  }
  /** Wraith 2 (Hawk): 150 m radius, 55 m up, always on the far side from Wraith 1. */
  hawkOrbit() {
    const R = H.HAWK_ORBIT;
    this.w2.sway = 1;
    this.w2.orbit({ r: R.r, y: R.y, v: H.ORBIT.v * R.r / H.ORBIT.r, dir: 1, follow: () => (this.w1.mode === 'orbit' && this.w1.orbitP ? this.w1.orbitP.a + Math.PI : null) });
  }
  /** Wraith 1 flares into the fast-rope hover 15 m up over the pad, facing north; resolves on arrival. */
  ropeHover() {
    return new Promise((resolve) => {
      const from = this.w1.pos.clone();
      this.w1.fly(approachToHover(from), { speed: 14, onEnd: () => { this.w1.hover(V(HW.tower.HOVER), 0); this.w1.hoverP.k = 1; resolve(); } });
    });
  }
  /**
   * After the fast-rope: pull off forwards out of the hover, climbing, and curl left on to the 150 m holding orbit at
   * its north point (anticlockwise from above, so heading west there). instant: already on the orbit (a restart).
   */
  holdOrbit(instant = false) {
    const R = H.HOLD_ORBIT, w1 = this.w1, aE = Math.PI / 2 + 0.25;
    const orbit = () => w1.orbit({ r: R.r, y: R.y, v: H.ORBIT.v * 1.4, dir: 1, a0: aE });
    w1.spinUp(w1.fullRps); w1.sway = 1;
    if (instant) { w1.rps = w1.fullRps; w1.place(orbitPoint(aE, R.r, R.y), aE); orbit(); return; }
    const p0 = w1.pos.clone();
    const curve = new THREE.CatmullRomCurve3([p0, V([p0.x + 1, p0.y + 5, p0.z - 35]), V([12, (p0.y + R.y) / 2 + 6, -100]), orbitPoint(Math.PI / 2, R.r, R.y), orbitPoint(aE, R.r, R.y)]);
    w1.fly(curve, { speed: 16, onEnd: orbit });
  }
  /** Hawk's hover 80 m south of the tower, level with the Sky Lounge, his left door towards the glass (instant: a restart). */
  hawkHover(instant = false) {
    const w2 = this.w2;
    w2.spinUp(w2.fullRps); w2.sway = 1;
    if (instant) { w2.rps = w2.fullRps; w2.place(V(H.HAWK_HOVER), -Math.PI / 2); w2.hover(V(H.HAWK_HOVER), -Math.PI / 2); w2.hoverP.k = 1; return; }
    if (w2.mode === 'hover' || w2.mode === 'path' && w2.hawkBound) return;
    w2.hawkBound = true;
    w2.fly(new THREE.CatmullRomCurve3([w2.pos.clone(), V([0, 10, 150]), V(H.HAWK_HOVER)]), { speed: 18, onEnd: () => { w2.hawkBound = false; w2.hover(V(H.HAWK_HOVER), -Math.PI / 2); } });
  }

  /**
   * Rook's Corsair: out of the storm to its hover 3 m over the pad, over `duration` seconds from `from` (0..1) of the
   * way along its arrival spline (a restart picks it up near the end). Resolves on arrival.
   */
  corsairArrive(duration = 18, from = 0) {
    const c = this.corsair;
    c.visible = true; c.rps = c.fullRps; c.spinUp(c.fullRps); c.sway = 0.7; c.tailGone = false; c.spinRate = 0; c.spinYaw = 0; c.tilt = 0;
    c.m.tail.group.visible = true;
    c.m.landing.intensity = 40; c.m.search.intensity = 60; c.m.beam.visible = true;
    this.wash.add(c);
    return new Promise((resolve) => {
      const curve = corsairArrival();
      c.fly(curve, { duration: duration / Math.max(0.05, 1 - from), onEnd: () => { c.hover(V(H.CORSAIR_HOVER), 0); c.hoverP.k = 0.6; resolve(); } });
      if (from > 0) {
        c.path.s = c.path.len * from; c.path.ease = false;
        curve.getPointAt(from, c.pos); c.prev.copy(c.pos);
        curve.getTangentAt(from, _v); c.yaw = Math.atan2(-_v.x, -_v.z);
        c.apply();
      }
    });
  }
  /** Lift-off: climbs at 3 m/s while accelerating north at 1.5 m/s^2. */
  corsairLift() { this.corsair.climb({ rate: H.CORSAIR_CLIMB, accel: H.CORSAIR_ACCEL_N, dir: new THREE.Vector3(0, 0, -1) }); }
  /** The tail rotor fails: yaw ramps to 360 deg/s over 0.8 s and the body follows the crash spline; impact at 2.5 s. */
  corsairCrash(onImpact) {
    const c = this.corsair, K = H.CRASH;
    c.tailGone = true;
    c.crash = { t: 0, onImpact };
    c.fly(corsairCrash(c.pos), { duration: K.impact, ease: false, onEnd: () => {
      c.mode = 'free'; c.spinRate = 0; c.rpsTarget = 0; c.rps = 0.4;
      c.sway = 0; c.tilt = 0.45; c.roll = 0.45; c.pitch = 0.18; c.apply();
      if (c.crash && c.crash.onImpact) c.crash.onImpact();
      c.crash = null;
      c.m.search.intensity = 0; c.m.beam.visible = false;
    } });
  }
  /** Wraith 1 lands beside the wreck (the extraction). */
  extractionLand(duration = 9) {
    this.w1.visible = true; this.w1.rps = this.w1.fullRps; this.w1.sway = 0.4;
    this.w1.fly(extractionLanding(), { duration, onEnd: () => { this.w1.place(EXTRACTION_LAND.at, EXTRACTION_LAND.yaw); this.w1.mode = 'free'; this.w1.pitch = 0; this.w1.sway = 0.1; this.w1.spinUp(3.2); } });
  }

  // ---------------------------------------------------------------- per step and frame
  step(dt, storm, space) {
    const c = this.corsair;
    // the crash runs in real seconds (its timeline: the impact at 2.5 s, while the rest of the world is at 0.3x)
    const crashing = !!c.crash;
    if (crashing) {
      c.crash.t += CONFIG.DT;
      c.spinRate = Math.min(1, c.crash.t / H.CRASH.yawRamp) * H.CRASH.yawRate * HW.DEG;
    }
    for (const h of this.all) h.step(crashing && h === c ? CONFIG.DT : dt);
    this.wash.step(dt, storm, (x, y, z) => space.floorAt(x, y, z));
  }
  frame(dt, camera) {
    const nvg = !!(G.render && G.render.nvgPass.enabled);
    for (const h of this.all) h.frame(dt, nvg);
    // one red cabin light between the two Wraiths (a 4.5 m light is only ever seen in the cabin you are near): the lit
    // one nearer the camera keeps it, so the scene carries one light, not two, and the count never changes
    const a1 = this.w1.m.cabinLight, a2 = this.w2.m.cabinLight;
    const s1 = (this.w1.visible ? 0 : 1e12) + (a1.intensity > 0 ? 0 : 1e6) + camera.position.distanceToSquared(this.w1.pos);
    const s2 = (this.w2.visible ? 0 : 1e12) + (a2.intensity > 0 ? 0 : 1e6) + camera.position.distanceToSquared(this.w2.pos);
    a1.visible = s1 <= s2; a2.visible = !a1.visible;
    // rotor sounds: each helicopter is a positioned loop; the one you ride in is heard through the headset
    const a = G.audio;
    if (!a) return;
    const ride = this.riding;
    for (const [h, name] of [[this.w1, 'hwRotorW1'], [this.w2, 'hwRotorW2'], [this.corsair, 'hwRotorC']]) {
      if (!h.visible || h.rps < 0.2) { a.loop(name, { gain: 0 }); continue; }
      const k = Math.min(1, h.rps / h.fullRps);
      const d = camera.position.distanceTo(h.pos);
      const inside = ride === h;
      a.loop(name, { gain: inside ? 0 : Math.min(1, 0.25 + k) * Math.min(1, 160 / Math.max(20, d)), pos: h.hub(_v), rps: h.rps, blades: h.m.kind === 'corsair' ? 5 : 4 });
    }
    const rideK = ride ? Math.min(1, ride.rps / ride.fullRps) : 0;
    a.loop('hwRotorCabin', { gain: ride ? 0.75 * rideK : 0, rps: ride ? ride.rps : 0, open: this.doorOpen ? 1 : 0 });
  }
  /** The helicopter the camera is riding in (its rotor is heard through the headset), or null. */
  setRiding(h, doorOpen = false) { this.riding = h; this.doorOpen = doorOpen; }
  dispose() { for (const h of this.all) h.dispose(); this.wash.clear(); }
}
