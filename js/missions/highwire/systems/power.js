// The tower's interior light and the plant room power cut (Mission flow: PLANT; Power cut).
//  - The light rig: one HemisphereLight and a few PointLights (the quality's towerLamps, up to five) under the tower's
//    root carry the floors' light. They are never shown or hidden in play, so the number of lights the shaders are
//    built for never changes as floors come and go with the camera (no recompiles mid-mission); each frame they take
//    the profile of the floor the camera is on (each interior's rig: hemisphere colours and level, its lamps nearest
//    the camera first), the shaft's (the nearest work lamp), or the Sky Lounge's chandeliers (their lights are only
//    descriptions the lounge dims; the pool does the lighting). The lounge keeps its own hall light, faded out while
//    the camera is on another floor so it does not wash the floors round it.
//  - The cut: the main breaker on floor 63 (hold F for 3 s within 1.2 m of its handle; the switchPull clip, the handle
//    coming down with the hold). A heavy clunk and a spin-down whine, a flicker, then floors 59 to 63 drop to 10% red
//    emergency light over 1.2 s: panels, LED strips, screens and chandeliers dark, the red emergency lamps lit, the
//    storm's own light deep inside dimmed. The CCTV walls run on battery and the vault drill on its generator, so both
//    carry on. power:cut, +300, the optional objective, and Rook on the PA 2.5 s later. G.mission.highwire.power and
//    space.mode ('dark') tell the hostiles (H11: weapon lights, 25 m in the light's cone and 10 m outside it).
//  - Sound: the plant room's drone (brown noise, the 50 and 100 Hz hum, steam hiss) by floor, the servers' fans on
//    floor 59; after the cut the plant spins down to near silence.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW } from '../config.js';
import { inFootprint } from '../space.js';

const P = HW.power, PL = HW.plant, SH = HW.shaft, LEV = HW.levels;
const RED_SKY = new THREE.Color(P.RED_SKY), RED_GROUND = new THREE.Color(P.RED_GROUND);
const EMERGENCY = P.EMERGENCY * 2.6;               // the red hemisphere's level: about a tenth of a lit floor's light
const N_POINTS = 5;                                // the pool's size; the quality's towerLamps of them are lit
const _wp = new THREE.Vector3();
const _byDist = (a, b) => a.d2 - b.d2;
const FLOOR_IDS = ['f63', 'f62', 'f61', 'f60', 'f59'];
const _c = new THREE.Color(), _g = new THREE.Color(), _v = new THREE.Vector3();

const addScaled = (c, a, s) => { c.r += a.r * s; c.g += a.g * s; c.b += a.b * s; return c; };

/** The zone the camera is in: 'shaft', a floor id, or 'out' (the roof, the facade, the sky). */
export function camZone(p, space) {
  if (!inFootprint(p.x, p.z) || p.y > -0.3) return 'out';
  if (p.x > SH.x[0] && p.x < SH.x[1] && p.z > SH.z[0] && p.z < SH.z[1] && p.y < LEV.f63.floor) return 'shaft';
  for (const id of FLOOR_IDS) if (p.y >= space.level(id).y - 0.3) return id;
  return 'f59';
}

export class PowerSystem {
  constructor(w, root) {
    this.w = w;
    this.hemi = new THREE.HemisphereLight('#000000', '#000000', 1);
    this.hemi.position.set(0, 1, 0);
    this.points = [];
    for (let i = 0; i < N_POINTS; i++) { const l = new THREE.PointLight('#ffffff', 0, 10, 1.4); l.position.set(0, -60, 0); this.points.push(l); }
    root.add(this.hemi, ...this.points);
    this.root = root;
    this.lamps = -1;
    // the chandeliers light the hall through the pool: their own lights leave the scene and become descriptions
    this.chand = w.lounge.chandeliers.map((c) => { const l = c.light, at = l.position.clone(); l.removeFromParent(); return { c, l, at, s: { pos: [0, 0, 0], colour: l.color, i: 0, d: l.distance, raw: true }, d2: 0 }; });
    this.pick = [];
    this.rigs = { f63: w.plant.rig, f62: w.exec.rig, f59: w.vault.rig, shaft: w.shaft.rig };
    this.interiors = [w.plant, w.exec, w.shaft, w.vault, w.furniture].filter(Boolean);
    this.loungeK = 0;
    this.zone = 'out';
    this.reset();
  }
  reset() {
    this.on = true;              // the mains (G.mission.highwire.power mirrors it)
    this.k = 1;                  // the lights' level now: 1 lit .. 0 cut
    this.cutAt = -1;             // G.time of the cut (the flicker and fade run from it)
    this.hold = 0;               // the breaker hold's progress (the handle follows it)
    this.handle = 0;             // the handle's angle now (0 up .. 1 down)
    this.paT = -1;
    this.w.plant.setBreaker(0);
    this.apply(1);
    this.w.space.mode = 'lit';
    this.w.storm.innerK = 1;
  }
  /** Set the floors' own lamps and screens to a level (1 lit, 0 cut). */
  apply(k) {
    for (const it of this.interiors) it.setPower(k);
    this.lastApplied = k;
  }

  // ---------------------------------------------------------------- the breaker
  /** The breaker's interaction for the plant room (Mission 1's interaction framework: inside.js offers it). */
  get breaker() {
    if (this._breaker) return this._breaker;
    const pos = this.w.plant.breaker.pos;
    this._breaker = {
      id: 'hwBreaker', hold: PL.CUT_HOLD,
      at: (p) => {
        if (!this.on || !p.hwWalk || !p.hwWalk.level || p.hwWalk.level.id !== 'f63') return null;
        const d = Math.hypot(p.hwWalk.pos.x - pos.x, p.hwWalk.pos.z - pos.z - 0.35);
        return d < PL.BREAKER_R + 0.35 ? ['Pull the main breaker', d] : null;
      },
      onHold: (p, k) => {
        if (k > 0 && this.hold === 0) { G.audio.sfx('hwBreakerStrain', { pos: pos.clone().setY(pos.y + 1.4), gain: 0.8 }); if (p.a) p.a.play('switchPull', { fade: 0.1, speed: 3.0 / PL.CUT_HOLD }); }
        this.hold = k;
      },
      onRelease: (p) => { this.hold = 0; if (p.a) p.a.stop('upper', 0.15); },
      onDone: (p) => { this.hold = 1; this.cut(p.id); }
    };
    return this._breaker;
  }
  /** The mains off (the breaker pulled, or a net event from the host). */
  cut(by, remote = false) {
    if (!this.on) return;
    this.on = false;
    this.cutAt = G.time;
    this.paT = G.time + P.PA_DELAY;
    const hw = G.mission.highwire;
    hw.power = false;
    this.w.space.mode = 'dark';
    const at = this.w.plant.breaker.pos.clone().setY(LEV.f63.floor + 1.4);
    G.audio.sfx('hwPowerCut', { pos: at, gain: 1.1, ref: 14 });
    G.audio.sfx('hwPowerDown', { gain: 0.9 });
    if (G.rig) G.rig.addTrauma(0.12);
    G.bus.emit('power:cut', { by, remote });
    if (!remote && G.phases) {
      G.phases.addScore(HW.scoring.power, 'POWER CUT');
      G.phases.objectiveDone('power');
    }
    if (G.hud) G.hud.toast('POWER CUT — FLOORS 59 TO 63 DARK', '#FF4A3A', 2.5);
    G.mission.stats.powerCut = true;
    G.mission.stats.powerCutPhase = G.phase;     // Lights Out: cut before the window breach
  }
  /** For a checkpoint restart: the mains as they were (no flicker, no PA). */
  restore(on) {
    this.reset();
    if (!on) {
      this.on = false; this.cutAt = G.time - 99; this.handle = 1; this.hold = 1;
      G.mission.highwire.power = false;
      this.w.space.mode = 'dark';
      this.w.plant.setBreaker(1);
      this.k = 0; this.apply(0);
    }
  }

  // ---------------------------------------------------------------- per step: the cut's timeline, the handle, the PA
  step(dt) {
    // the handle comes down with the hold, then all the way once the breaker trips
    const want = this.on ? this.hold * 0.35 : 1;
    this.handle += (want - this.handle) * Math.min(1, dt * (this.on ? 14 : 9));
    if (!this.on && this.hold < 1) this.hold = 1;
    if (this.on && !this.isHeld()) this.hold = 0;
    this.w.plant.setBreaker(this.handle);
    // the lights: on; or a flicker, then a fade to the emergency level
    let k = 1;
    if (!this.on) {
      const t = G.time - this.cutAt;
      if (t < P.FLICKER) k = ((t * 37) % 1) < 0.45 ? 0.15 : 0.9;
      else k = Math.max(0, 1 - (t - P.FLICKER) / P.FADE) * 0.15;
    }
    this.k = k;
    if (Math.abs(k - this.lastApplied) > 0.004) this.apply(k);
    this.w.storm.innerK = 0.35 + 0.65 * k;
    if (this.paT > 0 && G.time >= this.paT) { this.paT = -1; G.audio.say('hw_rook_pa_02'); }
  }
  /** Someone's hold on the breaker is running this step. */
  isHeld() { for (const p of G.players.values()) if (p.holdFor === 'hwBreaker') return true; return false; }

  // ---------------------------------------------------------------- per frame: the rig for the camera's floor, ambience
  frame(realDt, cam) {
    const w = this.w, zone = camZone(cam, w.space), k = this.k;
    this.zone = zone;
    const lounge = zone === 'f60' || zone === 'f61';
    // the Sky Lounge's own lights: full on its floors, faded out elsewhere (they would wash the floors round it)
    this.loungeK += ((lounge ? 1 : 0) - this.loungeK) * Math.min(1, realDt * 6);
    w.lounge.setPower(k, this.loungeK);
    this.rigFor(zone, cam);
    this.sound(zone, cam);
  }
  /**
   * The shared rig for a zone seen from a point: the floor's own profile while lit, the red emergency hemisphere as
   * the light goes, its lamps (a generator's keep burning in the cut); in the shaft, the nearest work lamp. The CCTV
   * borrows it for a moment to light floor 59 for its cameras.
   */
  rigFor(zone, cam) {
    const w = this.w, k = this.k;
    const rig = this.rigs[zone] || null, inside = zone !== 'out';
    const lit = rig ? k : 0;
    _c.set(0, 0, 0); _g.set(0, 0, 0);
    if (rig) { _c.set(rig.sky).multiplyScalar(rig.i * lit); _g.set(rig.ground).multiplyScalar(rig.i * lit); }
    if (inside) { addScaled(_c, RED_SKY, EMERGENCY * (1 - k)); addScaled(_g, RED_GROUND, EMERGENCY * (1 - k)); }
    this.hemi.color.copy(_c); this.hemi.groundColor.copy(_g);
    // the lamps: the floor's (a generator's keep burning in the cut); in the shaft, the nearest work lamp
    let list = rig ? rig.points : [];
    if (zone === 'shaft') {
      let best = null, bd = 1e9;
      for (const l of w.shaft.lamps) { const d = Math.abs(l.y - cam.y); if (d < bd) { bd = d; best = l; } }
      list = best ? [{ pos: [best.x + 0.25, best.y, best.z + 0.1], colour: '#ffb466', i: 5, d: 8 }] : [];
    } else if (zone === 'f60' || zone === 'f61') {
      // the chandeliers, where they swing now, at the level the lounge set them to
      list = this.chand.map((e) => {
        e.c.root.updateWorldMatrix(true, false);
        e.c.root.localToWorld(_wp.copy(e.at));
        this.root.worldToLocal(_wp);
        e.s.pos[0] = _wp.x; e.s.pos[1] = _wp.y; e.s.pos[2] = _wp.z; e.s.i = e.l.intensity;
        return e.s;
      });
    }
    // the quality's share of the pool, the lamps nearest the camera first (a floor's list is in world space)
    const n = this.lampCount();
    let use = list;
    if (list.length > n) {
      const pick = this.pick; pick.length = 0;
      for (const s of list) pick.push({ s, d2: (s.pos[0] - cam.x) ** 2 + (s.pos[1] - cam.y) ** 2 + (s.pos[2] - cam.z) ** 2 });
      pick.sort(_byDist);
      use = pick.slice(0, n).map((e) => e.s);
    }
    for (let i = 0; i < n; i++) {
      const l = this.points[i], s = use[i];
      if (!s) { l.intensity = 0; continue; }
      l.position.set(s.pos[0], s.pos[1], s.pos[2]);
      if (s.raw) l.color.copy(s.colour); else l.color.set(s.colour);
      l.distance = s.d;
      l.intensity = s.raw ? s.i : s.i * (s.gen ? 1 : k);
    }
  }
  /** How many of the pool's lamps the quality lights (the rest stay hidden, so the count only changes with quality). */
  lampCount() {
    const q = G.qualityCfg || {}, n = Math.max(1, Math.min(N_POINTS, q.towerLamps || N_POINTS));
    if (n !== this.lamps) { this.lamps = n; this.points.forEach((l, i) => { l.visible = i < n; if (i >= n) l.intensity = 0; }); }
    return n;
  }
  /** The plant room's drone, the servers' fans and the shaft's draught, by where the camera is. */
  sound(zone, cam) {
    const a = G.audio;
    if (!a || G.phase === 'MENU' || G.cinematic) { if (a) { a.loop('hwPlantRoom', { gain: 0 }); a.loop('hwServers', { gain: 0 }); a.loop('hwShaftAir', { gain: 0 }); } return; }
    const plant = zone === 'f63' ? 1 : zone === 'f62' ? 0.2 : 0;
    a.loop('hwPlantRoom', { gain: plant, power: this.k > 0.5 ? 1 : 0 });
    a.loop('hwServers', { gain: zone === 'f59' ? 0.8 : 0 });
    // the shaft's draught: in it, or near an open landing door
    const sh = this.w.shaft, near = Math.hypot(cam.x - -1, cam.z - -5.5);
    let air = zone === 'shaft' ? 1 : 0;
    for (const f of ['f62', 'f59']) if (sh.doors[f].k > 0.2 && Math.abs(cam.y - LEV[f].floor - 1.6) < 2.5) air = Math.max(air, Math.max(0, 1 - near / 8) * sh.doors[f].k);
    a.loop('hwShaftAir', { gain: air, depth: zone === 'shaft' ? 1 : 0.5 });
  }
  /** For the CCTV and the hostiles: is the floor dark now. */
  get dark() { return !this.on; }
  dispose() { this.hemi.removeFromParent(); for (const l of this.points) l.removeFromParent(); }
}
