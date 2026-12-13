// Walking in Halcyon Tower: Mission 1's grid capsule (CharacterController: radius, sub-stepped slides along walls,
// crouch) on whichever level the feet are on, plus the nav links between levels (the pad stairs, the stair cores,
// the mezzanine stairs). On a level the capsule collides with that level's 0.25 m grid and stands on its floor (or a
// raised platform); within reach of a link's end, walking on to it puts you on the link, where you move along its
// line inside its width with your height taken from it, and step off at either end on to that end's level.
// The third-person states steer it with a facing that turns towards the way you walk (or to the crosshair while you
// fight); external pushes (rotor wash) arrive as an acceleration in ext and are carried in their own velocity, and the
// wind at the parapet as a steady drift. It is the operator's controller (p.cc) for Mission 1's combat on the roof,
// and indoors (inside.js) at Mission 1's own walking, running and crouching speeds.
import * as THREE from 'three';
import { CharacterController } from '../../../physics/controller.js';
import { HW } from '../config.js';
import { clamp, damp, dampAngle } from '../../../utils.js';

const RF = HW.roof;
const _p = {};

export class TowerWalker extends CharacterController {
  constructor(space) {
    super();
    this.space = space;
    this.level = null; this.link = null; this.linkS = 0; this.linkLat = 0; this.linkDir = 1;
    this.ext = new THREE.Vector3();            // external acceleration this step (m/s^2), cleared after use
    this.push = new THREE.Vector3();           // velocity carried from the pushes
    this.drift = new THREE.Vector3();          // a steady drift (m/s) the state sets each step: the wind at the parapet
    this.facing = 0;                           // where the body faces (third person)
    this.speedMult = 1;
    this.speeds = RF;                          // WALK, RUN, CROUCH, ACCEL: the roof's outdoor pace, or Mission 1's indoors
  }
  /** Stand at pos (TF feet) facing yaw, on whatever level is under it. */
  place(pos, yaw = 0) {
    this.pos.copy(pos); this.vel.set(0, 0, 0); this.push.set(0, 0, 0); this.drift.set(0, 0, 0); this.runBlock = 0;
    this.facing = this.yaw = yaw;
    this.link = null;
    this.setLevel(this.space.levelAt(pos.x, pos.y + 0.3, pos.z));
    if (this.level) { this.pos.y = this.level.floorHeight(pos.x, pos.z); this.resolve(); }
  }
  setLevel(L) {
    this.level = L;
    this.grid = L ? L.grid : null;
    this.space.localLevel = L || this.space.localLevel;
  }
  get onLink() { return !!this.link; }

  /**
   * One step. input: { move {x, y}, run, crouch (held state), strafe (turn to the camera's yaw instead of the walk) };
   * camYaw: the camera's yaw (moves are relative to it). Speeds: Mission 2's outdoor walk, run and crouch-walk.
   */
  step(input, camYaw, dt) {
    this.crouch = !!input.crouch;
    this.crouchK = damp(this.crouchK, this.crouch ? 1 : 0, 10, dt);
    const mv = input.move, mag = Math.min(1, Math.hypot(mv.x, mv.y));
    this.running = !!input.run && !this.crouch && mag > 0.3;
    const V = this.speeds;
    const target = (this.crouch ? V.CROUCH : this.running ? V.RUN : V.WALK) * mag * this.speedMult;
    let dx = 0, dz = 0;
    if (mag > 0.05) {
      const s = Math.sin(camYaw), c = Math.cos(camYaw);
      dx = (-s * mv.y + c * mv.x) / mag; dz = (-c * mv.y - s * mv.x) / mag;
    }
    this.vel.x = damp(this.vel.x, dx * target, V.ACCEL, dt);
    this.vel.z = damp(this.vel.z, dz * target, V.ACCEL, dt);
    // pushes: accelerate their own velocity, which bleeds away when the push stops (feet on the ground)
    this.push.x += this.ext.x * dt; this.push.z += this.ext.z * dt;
    this.push.x = damp(this.push.x, 0, 4, dt); this.push.z = damp(this.push.z, 0, 4, dt);
    this.ext.set(0, 0, 0);
    const mx = (this.vel.x + this.push.x + this.drift.x) * dt, mz = (this.vel.z + this.push.z + this.drift.z) * dt;
    if (input.strafe) this.facing = dampAngle(this.facing, camYaw, RF.AIM_TURN, dt);
    else if (mag > 0.05) this.facing = dampAngle(this.facing, Math.atan2(-dx, -dz), RF.TURN, dt);
    this.yaw = this.facing;
    if (this.link) this.alongLink(mx, mz);
    else this.onLevel(mx, mz, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.speed > 0.2) {
      const prev = this.stepPhase;
      this.stepPhase += this.speed * dt / (this.running ? 1.2 : 0.75);
      if (Math.floor(prev) !== Math.floor(this.stepPhase) && this.onStep) this.onStep(this.running, this.crouch);
    }
  }
  onLevel(mx, mz, dt) {
    if (!this.level) { this.setLevel(this.space.levelAt(this.pos.x, this.pos.y + 0.3, this.pos.z)); if (!this.level) return; }
    this.slide(mx, mz);
    this.pos.y = damp(this.pos.y, this.level.floorHeight(this.pos.x, this.pos.z), 20, dt);
    // a link's end here, and walking into it
    for (const l of this.level.links) {
      if (l.blocked) continue;
      const startHere = l.from === this.level.id;
      const end = startHere ? l.pts[0] : l.pts[l.pts.length - 1];
      if (Math.hypot(this.pos.x - end.x, this.pos.z - end.z) > RF.STAIR_ENTER + l.w / 2) continue;
      const pr = l.project(this.pos.x, this.pos.z, _p);
      if (Math.abs(pr.lat) > l.w / 2) continue;
      const inward = startHere ? 1 : -1;
      if ((mx * pr.dx + mz * pr.dz) * inward <= 1e-4) continue;
      if (startHere ? pr.s > RF.STAIR_ENTER : pr.s < l.len - RF.STAIR_ENTER) continue;
      this.link = l; this.linkS = clamp(pr.s, 0.01, l.len - 0.01); this.linkLat = pr.lat;
      this.grid = null;
      return;
    }
  }
  alongLink(mx, mz) {
    const l = this.link;
    const pr = l.project(this.pos.x, this.pos.z, _p);
    this.linkS = pr.s + mx * pr.dx + mz * pr.dz;
    this.linkLat = clamp(pr.lat + mx * -pr.dz + mz * pr.dx, -(l.w / 2 - RF.RADIUS * 0.5), l.w / 2 - RF.RADIUS * 0.5);
    if (this.linkS <= 0 || this.linkS >= l.len) {
      const toFrom = this.linkS <= 0;
      const p = l.at(clamp(this.linkS, 0, l.len), this.pos);
      p.x += -pr.dz * this.linkLat; p.z += pr.dx * this.linkLat;
      this.link = null;
      this.setLevel(this.space.levels[toFrom ? l.from : l.to]);
      if (this.level) this.pos.y = this.level.floorHeight(this.pos.x, this.pos.z);
      this.resolve();
      return;
    }
    l.at(this.linkS, this.pos);
    const q = l.project(this.pos.x, this.pos.z, _p);
    this.pos.x += -q.dz * this.linkLat; this.pos.z += q.dx * this.linkLat;
  }
}
