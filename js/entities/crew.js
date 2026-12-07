// Non-combatant characters: Captain Mercer (briefing officer and jumpmaster in the transport), and the airliner's
// flight attendants and pilot (freed for intel, used as Voss's shield).
import * as THREE from 'three';
import { G } from '../state.js';
import { buildCharacter } from '../models/characters.js';
import { Animator } from '../anim/animator.js';
import { dampAngle } from '../utils.js';

const _v = new THREE.Vector3();

/** Captain Mercer in the cargo bay. Modes: lobby (by the holo table), ramp (jumpmaster at the hinge), walk-to, push. */
export class Mercer {
  constructor(transport) {
    this.transport = transport;
    this.c = buildCharacter('mercer', { seed: 41 });
    this.a = new Animator(this.c, { seed: 41 });
    this.c.animator = this.a;
    transport.group.add(this.c.root);
    this.pos = new THREE.Vector3(1.1, 0, -1.2);
    this.yaw = Math.PI * 0.75;
    this.mode = 'lobby';
    this.target = null; this.onArrive = null;
    this.idleT = 3;
    this.lookTarget = null;           // bay-local point his head turns towards
    this.lookYaw = 0; this.lookPitch = 0;
    this.jaw = 0;
    this.setMode('lobby');
  }
  setMode(mode) {
    this.mode = mode;
    const a = this.a;
    a.stopAll(0.2);
    a.setLocoClips('idle', mode === 'cine' ? 'mercerWalkLine' : 'walk', 'run');
    this.target = null; this.onArrive = null; this.lookTarget = null;
    if (mode === 'lobby') { this.pos.set(1.15, 0, -1.3); this.yaw = 2.2; a.setBase(null); a.setLocomotion(0, false); }
    if (mode === 'ramp') { this.pos.set(1.85, 0, 9.4); this.yaw = -Math.PI / 2 - 0.5; a.setBase(null); a.setLocomotion(0, false); }
    if (mode === 'cine') { a.setBase(null); a.setLocomotion(0, false); }
    if (mode === 'hidden') this.c.root.visible = false; else this.c.root.visible = true;
  }
  /** Place him instantly (cuts in the cutscene). */
  place(x, z, yaw) { this.pos.set(x, 0, z); this.yaw = yaw; this.target = null; this.onArrive = null; }
  /** Turn the head towards a bay-local point (null to look ahead). */
  lookAtPoint(p) { this.lookTarget = p ? (this.lookTarget || new THREE.Vector3()).copy(p) : null; }
  /** Walk to a bay-local point at speed, then call back. */
  walkTo(p, speed, cb) { this.target = p.clone(); this.walkSpeed = speed; this.onArrive = cb; this.a.setBase(null); }
  lookAt(p) { this.yaw = Math.atan2(-(p.x - this.pos.x), -(p.z - this.pos.z)); }
  push() { this.a.play('jumpmasterPush', { fade: 0.1 }); G.audio.say('ramp_mercer_push', { now: true }); }
  step(dt) {
    if (!this.c.root.visible) return;
    if (this.target) {
      _v.subVectors(this.target, this.pos); _v.y = 0;
      const d = _v.length();
      if (d < 0.12) { this.target = null; this.a.setLocomotion(0, false); const cb = this.onArrive; this.onArrive = null; if (cb) cb(); }
      else {
        const sp = Math.min(this.walkSpeed, d * 3);
        this.pos.addScaledVector(_v, sp * dt / d);
        this.yaw = dampAngle(this.yaw, Math.atan2(-_v.x, -_v.z), 8, dt);
        this.a.setLocomotion(sp, false);
      }
    } else if (this.mode === 'lobby') {
      this.idleT -= dt;
      if (this.idleT <= 0) { this.idleT = 6 + Math.random() * 6; this.a.play(Math.random() < 0.5 ? 'mercerHelmetTap' : 'mercerPoint'); }
    }
    // head turn towards a point, relative to the body
    let ly = 0, lp = 0;
    if (this.lookTarget) {
      _v.subVectors(this.lookTarget, this.pos);
      const want = Math.atan2(-_v.x, -_v.z);
      ly = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      lp = Math.atan2(_v.y - 1.72, Math.hypot(_v.x, _v.z));
    }
    this.lookYaw += (ly - this.lookYaw) * Math.min(1, dt * 6);
    this.lookPitch += (lp - this.lookPitch) * Math.min(1, dt * 6);
    this.a.setLook(this.lookYaw, this.lookPitch);
    // lip-sync: the jaw follows his voice's loudness when he is speaking in person (not on the radio)
    const sp = G.audio && G.audio.speaking;
    const talking = sp && sp.speaker === 'mercer' && !sp.radio;
    this.jaw += ((talking ? G.audio.voiceLevel : 0) - this.jaw) * Math.min(1, dt * 18);
    this.c.setJaw(this.jaw);
    this.c.root.position.copy(this.pos);
    this.c.root.rotation.set(0, this.yaw, 0);
    this.a.update(dt);
  }
}

// ---------------------------------------------------------------- the airliner's crew
const FY = -0.70;
const _w = new THREE.Vector3();

/** A seated crew member on a jump seat or in the cockpit: rig, animator, hit handling (civilian). */
class CrewMember {
  constructor(kind, id, pos, yaw, seed) {
    this.kind = kind; this.role = kind; this.id = id;
    this.c = buildCharacter(kind, { seed });
    this.a = new Animator(this.c, { seed });
    this.c.animator = this.a;
    this.c.root.name = id;
    G.world.cabin.group.add(this.c.root);
    this.home = pos.clone();
    this.pos = pos.clone();
    this.yaw = yaw; this.homeYaw = yaw;
    this.alive = true; this.hittable = true;
    this.harmed = false;
    this.hits = 0;
    this.base = null;
  }
  /** Seated clips drop the pelvis 0.44 m; lift the root so the hips sit on the seat cushion. */
  seat(clip) {
    const sc = this.c.spec.scale;
    this.pos.set(this.home.x, FY + (0.47 - 0.48 * sc), this.home.z);
    this.yaw = this.homeYaw;
    this.setBase(clip);
  }
  setBase(name) { if (this.base === name) return; this.base = name; this.a.setBase(name, { fade: 0.3 }); }
  takeHit(h) {
    h.lethal = false;
    if (G.gore) G.gore.onHit(h);
    this.hits++;
    this.harmed = true;
    this.a.hit(1, Math.random() - 0.5, 1);
    this.a.play('hitReactFront', { fade: 0.05 });
    G.bus.emit('crew:hit', { id: this.id, role: this.role });
    return false;
  }
  step(dt) {
    this.c.root.position.copy(this.pos);
    this.c.root.rotation.set(0, this.yaw, 0);
    this.a.update(dt);
  }
  dispose() { if (this.c.root.parent) this.c.root.parent.remove(this.c.root); this.c.dispose(); }
}

/** A flight attendant on a galley jump seat, hands tied, until an operator frees them for intel. */
export class Attendant extends CrewMember {
  constructor(i, def) {
    super('attendant', 'att' + i, new THREE.Vector3(def.x, FY, def.z), def.yaw, 300 + i * 17);
    this.index = i;
    this.aft = def.z > 0;
    this.reset();
  }
  reset() { this.freed = false; this.harmed = false; this.hits = 0; this.base = null; this.seat('cower'); }
  /** Freed: thanks, then whispered intel about the next zone. */
  free(by) {
    if (this.freed) return;
    this.freed = true;
    this.setBase('seatedIdle');
    G.audio.say('att_freed', { priority: true });
    G.bus.emit('attendant:freed', { id: this.id, by, aft: this.aft });
  }
}

/** Captain Hale in the left seat. Voss drags him up as a shield when the door comes down. */
export class Pilot extends CrewMember {
  constructor(seatDef) {
    super('pilot', 'captain', new THREE.Vector3(seatDef.x, FY, seatDef.z + 0.1), 0, 911);
    this.reset();
  }
  reset() { this.state = 'seated'; this.harmed = false; this.hits = 0; this.holder = null; this.base = null; this.seat('pilotSeated'); }
  takeHostage(voss) {
    this.state = 'hostage'; this.holder = voss; this.grabK = 0;
    this.from = this.pos.clone();
    this.setBase('hostageVictim');
    G.audio.say('pilot_shield', { priority: true });
  }
  /** In front of Voss, between him and the door. */
  holdBy(h, dt) {
    if (this.state !== 'hostage') return;
    this.grabK = Math.min(1, this.grabK + dt / 0.8);
    const k = this.grabK * this.grabK * (3 - 2 * this.grabK);
    const f = h.forward(_w);
    const tx = h.pos.x + f.x * 0.42, tz = h.pos.z + f.z * 0.42;
    this.pos.set(this.from.x + (tx - this.from.x) * k, FY, this.from.z + (tz - this.from.z) * k);
    this.yaw = dampAngle(this.yaw, h.yaw, 10, dt);
  }
  /** Voss is down: the captain drops to the floor beside his seat. */
  releaseHostage() {
    if (this.state !== 'hostage') return;
    this.state = 'down';
    this.holder = null;
    this.pos.set(-0.35, FY + (0.47 - 0.48 * this.c.spec.scale) - 0.38, -28.9);
    this.setBase('cower');
  }
  /** The dive is over: he takes his seat and the controls back. */
  retakeControls() { this.state = 'seated'; this.seat('cockpitYokePull'); G.audio.say('pilot_freed', { priority: true }); }
}
