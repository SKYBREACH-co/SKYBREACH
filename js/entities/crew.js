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
    this.setMode('lobby');
  }
  setMode(mode) {
    this.mode = mode;
    const a = this.a;
    a.stopAll(0.2);
    if (mode === 'lobby') { this.pos.set(1.15, 0, -1.3); this.yaw = 2.2; a.setBase('lobbyIdle'); }
    if (mode === 'ramp') { this.pos.set(1.85, 0, 9.4); this.yaw = -Math.PI / 2 - 0.5; a.setBase(null); a.setLocomotion(0, false); }
    if (mode === 'hidden') this.c.root.visible = false; else this.c.root.visible = true;
  }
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
    this.c.root.position.copy(this.pos);
    this.c.root.rotation.set(0, this.yaw, 0);
    this.a.update(dt);
  }
}
