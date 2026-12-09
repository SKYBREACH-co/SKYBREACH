// RECOVERY: Voss's last act shoves the column forward and the airliner noses over into a spiralling dive. One operator
// takes the right-hand seat and flies the live attitude indicator back inside ±5° of pitch and ±10° of roll, held for
// 2 s, within 25 s, while the altimeter unwinds, the masks drop, loose items fly and the cabin shakes. Keys: S pulls
// up, W pushes over, A and D roll. Then Captain Hale takes back control.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { registerStates } from '../entities/player.js';
import { COCKPIT } from '../models/cockpit.js';
import { clamp, lerp, smoothstep, wrapAngle, DEG } from '../utils.js';

const MS = CONFIG.mission, D = MS.DIVE, A = CONFIG.airliner, CB = CONFIG.cabin, FY = CB.FLOOR_Y;
const KT_TO_FPM = 101.27;
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Dive {
  constructor(director) { this.director = director; this.reset(); }
  reset() {
    this.active = false; this.done = false; this.t = 0; this.held = 0; this.pilotId = null; this.remoteAtt = null;
    this.pitch = A.PITCH_DEG; this.roll = 0; this.q = 0; this.p = 0; this.rollDir = 1;
    this.input = { pitch: 0, roll: 0 };
    this.alt = A.ALTITUDE_FT; this.speed = A.SPEED_KT; this.vs = 0;
    this.ease = 0; this.easeFrom = null;
    this.gpwsT = 2.2; this.debrisT = 0; this.pulled = false;
    const al = G.world.airliner;
    if (al) { const s = al.state; s.diveExtra = 0; s.extraRoll = 0; s.altLoss = 0; s.speedKt = 0; }
    if (G.audio) G.audio.loop('horn', { gain: 0 });
  }
  /** Seconds left on the 25 s clock. */
  get left() { return Math.max(0, MS.RECOVERY_TIME - this.t); }
  /** The attitude the indicator shows (degrees: + nose up, + right wing down). */
  attitude(out = {}) { const s = G.world.airliner.state; out.pitch = s.pitch / DEG; out.roll = -s.roll / DEG; return out; }

  start() {
    const s = G.world.airliner.state, cab = G.world.cabin, a = G.audio;
    this.reset();
    this.active = true;
    this.pitch = s.pitch / DEG; this.roll = -s.roll / DEG;
    // online every screen rolls the same way (the room's seed), so the dive looks the same until someone takes the seat
    this.rollDir = (G.mode === 'solo' ? Math.random() < 0.5 : (G.seed & 1) === 0) ? -1 : 1;
    G.mission.diveStartedAt = G.time;
    cab.setLighting('dive');
    cab.dropMasks();
    G.events.turbOn = false;
    a.loop('horn', { gain: 0.5 });
    a.sfx('slam', { gain: 0.8 }); a.sfx('engineCough', { gain: 0.6 });
    a.stopVoices();
    a.say('mercer_dive', { now: true });
    if (G.rig) G.rig.addTrauma(0.6);
    G.bus.emit('dive:start', {});
  }
  silence() { if (G.audio) G.audio.loop('horn', { gain: 0 }); }
  /** Online: the attitude a teammate in the right-hand seat is flying ("pitch,roll,alt,speed,held,t"). */
  remoteAttitude(str) {
    const f = String(str).split(',').map(Number);
    if (f.length < 6 || !f.every(Number.isFinite)) return;
    this.remoteAtt = { pitch: f[0], roll: f[1], alt: f[2], speed: f[3], held: f[4], t: f[5], at: G.time };
  }

  step(dt) {
    const s = G.world.airliner.state;
    if (this.ease > 0) {
      // after the recovery the captain eases her back to cruise
      this.ease = Math.max(0, this.ease - dt / D.RECOVER_EASE);
      const k = smoothstep(0, 1, this.ease);
      s.diveExtra = (this.easeFrom.pitch - A.PITCH_DEG) * DEG * k;
      s.extraRoll = -this.easeFrom.roll * DEG * k;
      this.speed = lerp(this.speed, A.SPEED_KT, Math.min(1, dt * 0.4));
      s.speedKt = this.speed;
      return;
    }
    if (!this.active || this.done) return;
    this.t += dt;
    const t = this.t, seated = !!this.pilotId;
    // a teammate has the controls: this screen follows what they fly (their screen decides the recovery)
    const rem = seated && this.pilotId !== G.localId && this.remoteAtt && G.time - this.remoteAtt.at < 1.5 ? this.remoteAtt : null;
    if (rem) {
      const k = Math.min(1, dt * 8);
      this.pitch += (rem.pitch - this.pitch) * k; this.roll += (rem.roll - this.roll) * k;
      this.alt += (rem.alt - this.alt) * k; this.speed += (rem.speed - this.speed) * k;
      this.held = rem.held;
      s.diveExtra = (this.pitch - A.PITCH_DEG) * DEG;
      s.extraRoll = -this.roll * DEG;
      s.altLoss = A.ALTITUDE_FT - this.alt;
      s.speedKt = this.speed;
      this.shake(dt, this.attitude(_att));
      if (rem.t >= MS.RECOVERY_TIME || t >= MS.RECOVERY_TIME + 3) { this.active = false; this.silence(); this.director.fail('dive'); }
      return;
    }
    const ip = seated ? this.input.pitch : 0, ir = seated ? this.input.roll : 0;
    // the shove, then a runaway trim that keeps pushing (fading as the pilot fights it), and a spiral that tightens
    const shove = t < D.SHOVE_TIME ? D.SHOVE : D.TRIM * (1 - 0.5 * smoothstep(D.TRIM_FADE[0], D.TRIM_FADE[1], t));
    const bank = t < 2 ? this.rollDir * D.BANK_KICK : this.rollDir * D.BANK_DRIFT + this.roll * D.SPIRAL;
    this.q += (shove + ip * D.PULL - this.q) * Math.min(1, dt * D.PITCH_LAG);
    this.p += (bank + ir * D.ROLL_RATE - this.p) * Math.min(1, dt * D.ROLL_LAG);
    this.pitch = clamp(this.pitch + this.q * dt, D.PITCH_LIMIT[0], D.PITCH_LIMIT[1]);
    this.roll = clamp(this.roll + this.p * dt, -D.ROLL_LIMIT, D.ROLL_LIMIT);
    // speed builds going down and bleeds going up; banking costs lift; the altimeter unwinds
    const path = (this.pitch - A.PITCH_DEG) * DEG;
    this.speed = clamp(this.speed - Math.sin(path) * D.SPEED_GAIN * 3 * dt - (this.speed - A.SPEED_KT) * 0.03 * dt, 120, D.SPEED_MAX);
    this.vs = this.speed * KT_TO_FPM * Math.sin(path) - (1 - Math.cos(this.roll * DEG)) * 3000;
    this.alt += this.vs / 60 * dt;
    s.diveExtra = (this.pitch - A.PITCH_DEG) * DEG;
    s.extraRoll = -this.roll * DEG;
    s.altLoss = A.ALTITUDE_FT - this.alt;
    s.speedKt = this.speed;
    // held inside the box on the live indicator (the airliner's own wobble included)
    const att = this.attitude(_att);
    const inBox = Math.abs(att.pitch) <= MS.RECOVERY_PITCH && Math.abs(att.roll) <= MS.RECOVERY_ROLL;
    this.held = inBox && seated ? this.held + dt : 0;
    this.shake(dt, att);
    if (this.held >= MS.RECOVERY_HOLD) { this.success(); return; }
    if (t >= MS.RECOVERY_TIME) { this.active = false; this.silence(); this.director.fail('dive'); }
  }

  /** The cabin during the dive: shaking, loose items in the air, ground-proximity calls. */
  shake(dt, att) {
    const a = G.audio;
    const rough = clamp(Math.abs(this.q) / 15 + Math.max(0, -att.pitch) / 40, 0, 1);
    if (G.rig) G.rig.trauma = Math.max(G.rig.trauma, 0.16 + 0.3 * rough);
    this.debrisT -= dt;
    if (this.debrisT <= 0 && G.fx && G.rig) {
      this.debrisT = 0.12;
      G.world.airliner.toLocal(G.rig.camera.position, _v);
      G.fx.debris(_v, 1 + Math.round(rough * 2), _w.set(0, 0, att.pitch < 0 ? -1 : 1));
    }
    this.gpwsT -= dt;
    if (this.gpwsT <= 0) {
      this.gpwsT = 2.6;
      const line = att.pitch < -8 ? 'gpws_pullup' : Math.abs(att.roll) > 30 ? 'gpws_bank' : this.vs < -4000 ? 'gpws_sinkrate' : null;
      if (line) a.say(line);
    }
    if (this.pilotId && !this.pulled && this.t > 5) { this.pulled = true; a.say('mercer_pull', { priority: true }); }
  }

  success() {
    const a = G.audio;
    this.done = true; this.active = false;
    this.easeFrom = { pitch: this.pitch, roll: this.roll };
    this.ease = 1;
    a.loop('horn', { gain: 0 });
    a.stopVoices();
    a.say('mercer_recovered', { now: true });
    a.cue('swell');
    G.world.cabin.setLighting('alarm');
    G.events.turbOn = true;
    const pilot = G.crew.find((c) => c.role === 'pilot');
    G.phases.after(1.6, () => { if (pilot && !G.mission.result) pilot.retakeControls(); });
    G.bus.emit('dive:recovered', { seconds: this.t });
    this.director.recovered(this.t);
  }
}
const _att = {};

/** Raw flight inputs: S pulls (+1), W pushes (−1); D rolls right (+1), A left (−1). Touch uses the left stick. */
function flightInput(out) {
  const inp = G.input, tm = inp.touch ? inp.touch.move : { x: 0, y: 0 }, pm = inp.pad ? inp.pad.move : { x: 0, y: 0 };
  out.pitch = clamp((inp.held('moveB') ? 1 : 0) - (inp.held('moveF') ? 1 : 0) - tm.y - pm.y, -1, 1);
  out.roll = clamp((inp.held('moveR') ? 1 : 0) - (inp.held('moveL') ? 1 : 0) + tm.x + pm.x, -1, 1);
  return out;
}

registerStates({
  // ------------------------------------------------ PILOT: in the right-hand seat, flying the recovery
  pilot: {
    enter(p) {
      const dv = G.director.dive, rig = G.rig;
      dv.pilotId = p.id;
      p.locked = true;
      if (G.combat) G.combat.setEnabled(false);
      p.c.root.visible = false;
      p.ui.info = {};
      p.pilotFrom = rig.target.clone();
      p.pilotT = 0;
      rig.lookEnabled = true;
      rig.offsetLocal.set(0, 0, 0); rig.bob.set(0, 0, 0); rig.rollTarget = 0;
      G.audio.sfx('fabric', { gain: 0.8 });
      G.bus.emit('pilot:seated', { id: p.id });
    },
    step(p, dt) {
      const dv = G.director.dive, rig = G.rig, seat = COCKPIT.SEATS[1];
      p.pilotT += dt;
      const k = smoothstep(0, 0.6, p.pilotT);
      rig.target.lerpVectors(p.pilotFrom, _v.set(seat.x, FY + COCKPIT.EYE, seat.z + 0.08), k);
      if (p.pilotT < 0.7) {
        rig.yaw += wrapAngle(0 - rig.yaw) * Math.min(1, dt * 7);
        rig.pitch += (-0.1 - rig.pitch) * Math.min(1, dt * 7);
      }
      flightInput(dv.input);
      p.ui.info.pilot = true;
      if (!dv.active && !dv.done) p.ui.info.hint = null;
    },
    frame() {},
    exit(p) {
      const dv = G.director.dive;
      if (dv.pilotId === p.id) dv.pilotId = null;
      p.locked = false;
    }
  }
});
