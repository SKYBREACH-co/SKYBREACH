// The thermal drone: the Tech's palm-sized quadcopter (every solo operator carries one too). Launched in the cabin, it
// climbs to just under the ceiling and flies itself along the aisle over the seat rows, hovering at a closed curtain
// until someone opens it. Its thermal camera tags every hijacker within range for the whole team, through curtains
// and seat backs, until the 40 s battery runs flat and it settles to the floor with its LED out.
// Online, the launch is an event: every screen flies the same drone along the same aisle, and only the owner's
// drone does the tagging (the tags then go out as squad tags).
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ROLES } from '../config.js';
import { buildDrone } from '../models/weapons.js';
import { AISLE_X } from '../models/cabin.js';
import { damp } from '../utils.js';

const D = CONFIG.drone, CB = CONFIG.cabin, MS = CONFIG.mission;
const _w = new THREE.Vector3();

/** The aisle the drone follows at z: the business aisles are wider apart. */
function aisleX(z, side) { return side * (z < -14.9 ? AISLE_X.business : AISLE_X.economy); }

export class Drone {
  /** def: { id, by, x, z, dir (−1 forward, +1 aft), side (−1 left aisle, +1 right), local } */
  constructor(def) {
    this.id = def.id; this.by = def.by; this.local = !!def.local;
    this.dir = def.dir < 0 ? -1 : 1; this.side = def.side < 0 ? -1 : 1;
    this.pos = new THREE.Vector3(def.x, CB.FLOOR_Y + 1.2, def.z);
    this.vel = new THREE.Vector3();
    this.battery = D.BATTERY; this.t = 0; this.scanT = 0.2;
    this.state = 'fly';                       // fly → land → dead
    this.found = new Set();
    this.mesh = buildDrone();
    this.mesh.position.copy(this.pos);
    G.world.cabin.group.add(this.mesh);
  }

  /** How far forward (or aft) it may fly: the limit of the cabin, or short of the first closed curtain in its aisle. */
  stopZ() {
    let stop = this.dir < 0 ? D.LIMITS[0] : D.LIMITS[1];
    const x = this.pos.x, z = this.pos.z;
    for (const c of G.world.cabin.curtains) {
      if (c.breached || c.open > 0.6) continue;
      if (x < c.x0 - 0.2 || x > c.x1 + 0.2) continue;
      const ahead = (c.z - z) * this.dir;
      if (ahead < -0.05) continue;
      const s = c.z - this.dir * D.HOLD_GAP;
      if ((s - stop) * this.dir < 0) stop = s;
    }
    // the cockpit door is shut until the lance has been through it
    return stop;
  }

  step(dt) {
    this.t += dt;
    const ud = this.mesh.userData;
    if (this.state === 'dead') return;
    if (this.state === 'land') {
      this.vel.y = damp(this.vel.y, -0.9, 3, dt);
      this.pos.y += this.vel.y * dt;
      const floor = CB.FLOOR_Y + (Math.abs(this.pos.x) > 0.6 && Math.abs(this.pos.x) < 2.2 ? 0.45 : 0.02);
      ud.spin(dt, Math.max(0, 120 * (this.pos.y - floor)));
      if (this.pos.y <= floor) { this.pos.y = floor; this.state = 'dead'; ud.led.visible = false; G.bus.emit('drone:dead', { id: this.id, by: this.by }); }
      return;
    }
    this.battery -= dt;
    if (this.battery <= 0) {
      this.state = 'land'; this.vel.set(0, 0, 0);
      if (this.local && G.hud) G.hud.toast('DRONE BATTERY FLAT', CONFIG.hud.AMBER, 1.6);
      return;
    }
    // climb to cruise height, follow the aisle, hold short of closed curtains
    const stop = this.stopZ();
    const gap = (stop - this.pos.z) * this.dir;
    const want = gap > 0.05 ? Math.min(D.SPEED, gap * 2) * this.dir : 0;
    const climbing = this.pos.y < CB.FLOOR_Y + D.HEIGHT - 0.3;
    this.vel.z = damp(this.vel.z, climbing ? want * 0.3 : want, 2.5, dt);
    this.vel.y = damp(this.vel.y, Math.max(-0.5, Math.min(D.CLIMB, (CB.FLOOR_Y + D.HEIGHT + Math.sin(this.t * 2.3) * 0.04 - this.pos.y) * 3)), 4, dt);
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.x = damp(this.pos.x, aisleX(this.pos.z + this.dir * 0.8, this.side), 2.2, dt);
    ud.spin(dt, 140);
    ud.led.visible = (this.t * 2.5) % 1 < 0.55;
    // the owner's drone sweeps with the thermal camera
    if (this.local) {
      this.scanT -= dt;
      if (this.scanT <= 0) { this.scanT = D.SCAN; this.scan(); }
    }
  }

  /** Every hostile within reach is tagged for the team (through curtains: it is a heat signature, not a picture). */
  scan() {
    const fresh = [];
    for (const h of G.hijackers) {
      if (!h.alive || !h.hostile || h.state === 'cuffed') continue;
      if (Math.abs(h.pos.y - CB.FLOOR_Y) > 1.2) continue;
      if (Math.hypot(h.pos.x - this.pos.x, h.pos.z - this.pos.z) > D.RANGE) continue;
      const tag = G.mission.tags.get(h.id);
      if (tag && tag.until - G.time > MS.TAG_TIME - 2) continue;
      G.mission.tags.set(h.id, { until: G.time + MS.TAG_TIME, by: this.by, source: 'drone' });
      fresh.push(h.id);
    }
    if (!fresh.length) return;
    let newOnes = 0;
    for (const id of fresh) if (!this.found.has(id)) { this.found.add(id); newOnes++; }
    G.bus.emit('tag', { source: 'drone', ids: fresh, by: this.by });
    if (newOnes && G.hud) G.hud.toast('DRONE — ' + newOnes + ' HEAT SIGNATURE' + (newOnes > 1 ? 'S' : '') + ' TAGGED', CONFIG.hud.CYAN, 1.8);
  }

  frame() {
    const m = this.mesh;
    m.position.copy(this.pos);
    // nose down into the direction of travel (x is applied after the yaw), a slow wobble in the roll
    m.rotation.set(this.state === 'fly' ? this.vel.z * 0.12 : 0, this.dir < 0 ? 0 : Math.PI, this.state === 'fly' ? Math.sin(this.t * 1.7) * 0.04 : 0);
  }

  dispose() {
    this.mesh.parent && this.mesh.parent.remove(this.mesh);
    this.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}

/** Every drone in the air (or on the floor) this mission, the gadget-key launch and the buzz. */
export const Drones = {
  list: [],
  seq: 0,
  init() {
    G.drones = this.list;
    G.bus.on('mission:reset', () => this.clear());
    G.bus.on('checkpoint:restart', () => this.clear());
  },
  clear() {
    for (const d of this.list) d.dispose();
    this.list.length = 0;
    if (G.audio) G.audio.loop('drone', { gain: 0 });
  },
  /** Whether this operator carries a drone that is still in its case. */
  available(p) {
    if (!p || G.mission.droneUsed) return false;
    const R = ROLES[p.role];
    return G.mode === 'solo' || !!(R && R.drone);
  },
  /** The gadget key: away it goes, along the aisle the operator is standing in, the way they are facing. */
  launch(p) {
    if (!this.available(p) || p.state !== 'interior' || p.deck !== 'main' || !G.world.cabin.active) return false;
    G.mission.droneUsed = true;
    const fz = -Math.cos(G.rig.yaw);
    // the stair to the crew rest fills the right-hand aisle of the aft galley: from there it takes the left one
    const side = p.cc.pos.z > CB.STAIR_DOOR_Z - 0.3 ? -1 : p.cc.pos.x < 0 ? -1 : 1;
    const def = { id: 'd' + (++this.seq) + '_' + p.id, by: p.id, x: p.cc.pos.x, z: p.cc.pos.z - (fz < 0 ? 0.4 : -0.4), dir: fz < 0 ? -1 : 1, side };
    this.spawn(def, true);
    G.bus.emit('drone:launch', def);
    if (G.hud) G.hud.toast('THERMAL DRONE UP — ' + D.BATTERY + ' S BATTERY', CONFIG.hud.CYAN, 1.8);
    if (G.audio) G.audio.sfx('velcro', { gain: 0.5 });
    return true;
  },
  /** A drone from a launch (here or on a teammate's screen). */
  spawn(def, local = false) {
    if (this.list.some((d) => d.id === def.id)) return null;
    const d = new Drone(Object.assign({}, def, { local }));
    this.list.push(d);
    return d;
  },
  step(dt) { for (const d of this.list) d.step(dt); },
  frame() {
    let near = null, nd = 1e9;
    const cam = G.render && G.render.camera;
    for (const d of this.list) {
      d.frame();
      if (d.state === 'dead' || !cam) continue;
      G.world.airliner.toWorld(d.pos, _w);
      const k = _w.distanceTo(cam.position);
      if (k < nd) { nd = k; near = d; }
    }
    if (G.audio) {
      if (near && G.world.cabin.active) G.audio.loop('drone', { gain: near.state === 'land' ? 0.4 : 1, pos: G.world.airliner.toWorld(near.pos, _w) });
      else if (G.audio.loops && G.audio.loops.drone) G.audio.loop('drone', { gain: 0 });
    }
  },
  /** For the HUD: the local operator's drone (battery left), or whether one is still in the case. */
  status(p) {
    const mine = this.list.find((d) => d.by === (p && p.id) && d.state !== 'dead');
    if (mine) return { flying: true, left: Math.max(0, mine.battery) };
    return { flying: false, ready: this.available(p) };
  }
};
