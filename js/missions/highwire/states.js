// Mission 2's player states for the air station and the ride out, registered with the shared player:
//  hwLobby   — walk the rain-soaked apron and the hangar in third person (3.5 m behind): the gear lockers, the mission
//              table, and the open doors of Wraith 1 (the squad) and Wraith 2 (the Overwatch role, online);
//  hwSeated  — on a bench in a Wraith's cabin: ready; solo, START MISSION; online, the host starts once everyone is in;
//  hwBriefing — the cutscene has the character;
//  hwSniping — OVERWATCH: kneeling in Wraith 1's open left door with the MR-12, first person through the scope
//              (systems/overwatch.js runs the rifle).
import * as THREE from 'three';
import { G } from '../../state.js';
import { registerStates } from '../../entities/player.js';
import { clamp, damp, dampAngle, DEG } from '../../utils.js';
import { HW } from './config.js';
import { DOOR_SPOTS } from './systems/overwatch.js';

const L = HW.lobby;
const _up = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

// The helicopters on their pads (station frame): fuselage boxes, and where each door's boarding point is
const HELI_BOX = { x: 1.45, z0: -7.3, z1: 8.0 };
function heliObstacles() {
  const out = [];
  for (const p of Object.values(L.PADS)) out.push({ min: [p[0] - HELI_BOX.x, p[2] + HELI_BOX.z0], max: [p[0] + HELI_BOX.x, p[2] + HELI_BOX.z1] });
  return out;
}
const DOOR_Z = -0.075;
/** The boarding points: beside each open side door of each Wraith (station frame). */
export function boardPoints() {
  const pts = [];
  for (const [id, p] of Object.entries(L.PADS)) for (const [side, sx] of [['left', -1], ['right', 1]]) pts.push({ heli: id, side, x: p[0] + sx * (1.2 + L.DOOR_OFF), z: p[2] + DOOR_Z, door: { x: p[0] + sx * 1.2, z: p[2] + DOOR_Z } });
  return pts;
}

function pushOut(p, o, r) {
  const cx = clamp(p.x, o.min[0], o.max[0]), cz = clamp(p.z, o.min[1], o.max[1]);
  const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; return; }
  // inside: out through the nearest face
  const l = p.x - o.min[0], rr = o.max[0] - p.x, b = p.z - o.min[1], f = o.max[1] - p.z, m = Math.min(l, rr, b, f);
  if (m === l) p.x = o.min[0] - r; else if (m === rr) p.x = o.max[0] + r; else if (m === b) p.z = o.min[1] - r; else p.z = o.max[1] + r;
}

/** Walking at the air station (station frame, y up): the apron, the hangar, round the parked helicopters. */
export class StationWalker {
  constructor(station) {
    this.station = station;
    this.pos = new THREE.Vector3(...L.SPAWN);
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.speed = 0;
    this.obstacles = station.obstacles.concat(heliObstacles());
  }
  /** Inside the walkable area: the apron, the hangar, and the strip of apron in front of the hangar doors. */
  allowed(x, z) {
    const A = L.APRON, Hg = L.HANGAR, r = L.RADIUS;
    if (x > A.x[0] + r && x < A.x[1] - r && z > A.z[0] + r && z < A.z[1] - r) return true;
    if (x > Hg.x[0] + 0.4 && x < Hg.x[1] - 0.4 && z > Hg.z[0] - 0.4 && z < Hg.z[1] - 0.4) return true;
    return x > Hg.door[0] + r && x < Hg.door[1] - r && z >= A.z[1] - r - 0.01 && z <= Hg.z[0] + 0.5;
  }
  step(move, run, camYaw, dt) {
    const mag = Math.min(1, Math.hypot(move.x, move.y));
    const target = mag > 0.05 ? (run ? L.RUN : L.WALK) * mag : 0;
    let dx = 0, dz = 0;
    if (mag > 0.05) {
      const s = Math.sin(camYaw), c = Math.cos(camYaw);
      dx = (-s * move.y + c * move.x) / mag; dz = (-c * move.y - s * move.x) / mag;
      this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 10, dt);
    }
    this.vel.x = damp(this.vel.x, dx * target, L.ACCEL, dt);
    this.vel.z = damp(this.vel.z, dz * target, L.ACCEL, dt);
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    if (!this.allowed(this.pos.x, this.pos.z)) { this.pos.x = ox; this.vel.x = 0; }
    this.pos.z += this.vel.z * dt;
    if (!this.allowed(this.pos.x, this.pos.z)) { this.pos.z = oz; this.vel.z = 0; }
    for (const o of this.obstacles) pushOut(this.pos, o, L.RADIUS);
    this.pos.y = damp(this.pos.y, this.station.floorAt(this.pos.x, this.pos.z), 14, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
  }
}

export function placeUpright(p, pos, yaw) { p.c.root.position.copy(pos); p.c.root.quaternion.setFromAxisAngle(_up, yaw); }
export function footsteps(p, speed, dt, sound) {
  if (speed < 0.2) return;
  const prev = p.footPhase || 0;
  p.footPhase = prev + speed * dt / (speed > 2.5 ? 1.2 : 0.75);
  if (Math.floor(prev) !== Math.floor(p.footPhase)) { G.audio.sfx(sound, { gain: speed > 2.5 ? 0.8 : 0.5, rate: 0.9 + Math.random() * 0.2 }); if (Math.random() < 0.4) G.audio.sfx('gear', { gain: 0.4 }); }
}
export function tower() { return G.world.tower; }

/** The seat in a Wraith's cabin for a player (model frame): the squad on the forward bench, Overwatch in the door. */
function seatFor(heliId, slot) {
  const f = tower().fleet, h = heliId === 'wraith2' ? f.w2 : f.w1, s = h.m.seats;
  if (heliId === 'wraith2') return { h, pos: s.benchAft[slot % 2].clone(), yaw: 0 };
  return { h, pos: s.bench[slot % 4].clone(), yaw: Math.PI };
}

registerStates({
  // ------------------------------------------------ LOBBY: Port Calder Air Station
  hwLobby: {
    enter(p, data = {}) {
      const st = tower().station;
      if (!p.hwWalker || p.hwWalker.station !== st) p.hwWalker = new StationWalker(st);
      const w = p.hwWalker;
      if (data.from) w.pos.set(data.from.x, 0, data.from.z), w.yaw = data.from.yaw ?? 0;
      else { w.pos.set(L.SPAWN[0] + (p.slot - 1.5) * 0.9, 0, L.SPAWN[2]); w.yaw = Math.PI; }
      w.pos.y = st.floorAt(w.pos.x, w.pos.z); w.vel.set(0, 0, 0);
      p.setSpace(st.group);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setBase(null); p.a.setLocomotion(0, false); p.a.setLook(0, 0);
      G.rig.setMode('follow', { space: st.group, dist: L.CAM_DIST, up: L.CAM_UP, yaw: w.yaw, pitch: -8 * DEG, fov: 68, bounds: null, side: 0, autoCentre: true });
      G.touch.setLayout('lobby');
      G.audio.setSpace('outside');
      p.footPhase = 0;
      p.hwSeat = null;
      if (p.ready) { p.ready = false; G.bus.emit('lobby:ready', { id: p.id, ready: false }); }
      tower().fleet.setRiding(null);
    },
    step(p, dt) {
      const w = p.hwWalker, st = tower().station;
      w.step(G.input.axis('move'), G.input.held('run'), G.rig.yaw, dt);
      G.rig.target.copy(w.pos); G.rig.heading = w.yaw; G.rig.moving = w.speed > 0.2;
      p.a.setLocomotion(w.speed, false);
      const inside = st.inHangar(w.pos.x, w.pos.z);
      footsteps(p, w.speed, dt, inside ? 'footConcrete' : 'footWet');
      G.audio.setSpace(inside ? 'bay' : 'outside');
      // the gear lockers and the mission table
      for (const l of st.lockers) if (Math.hypot(w.pos.x - l.x, w.pos.z - l.z) < 1.1) {
        p.prompt('action', 'GEAR LOCKER');
        if (G.input.pressed('action')) { G.audio.sfx('uiSelect'); G.bus.emit('ui:open', { panel: 'locker' }); }
        break;
      }
      if (Math.abs(w.pos.x - st.table.x) < 1.9 && Math.abs(w.pos.z - st.table.z) < 1.5) {
        p.prompt('action', 'MISSION SETUP');
        if (G.input.pressed('action')) { G.audio.sfx('uiSelect'); G.bus.emit('ui:open', { panel: 'table' }); }
      }
      // the helicopters' open doors
      for (const b of boardPoints()) {
        if (Math.hypot(w.pos.x - b.x, w.pos.z - b.z) > L.BOARD_R) continue;
        if (b.heli === 'wraith2' && G.mode === 'solo') { p.ui.info.hint = 'WRAITH 2 CARRIES THE OVERWATCH ROLE — HAWK FLIES IT SOLO'; break; }
        p.prompt('action', b.heli === 'wraith1' ? 'BOARD WRAITH 1' : 'BOARD WRAITH 2 — OVERWATCH');
        if (G.input.pressed('action')) { G.audio.sfx('uiSelect'); p.setState('hwSeated', { heli: b.heli, side: b.side }); return; }
        break;
      }
      if (!p.ui.prompt && !p.ui.info.hint) p.ui.info.hint = G.mode === 'solo' ? 'Board Wraith 1 through its open door when you are kitted out' : 'Kit out, then climb into Wraith 1 (or Wraith 2 for the Overwatch role)';
    },
    frame(p) { placeUpright(p, p.hwWalker.pos, p.hwWalker.yaw); },
    exit(p) { p.a.setLocomotion(0, false); }
  },

  // ------------------------------------------------ SEATED: in a Wraith's cabin, ready
  hwSeated: {
    enter(p, data = {}) {
      const heli = data.heli || 'wraith1';
      const s = seatFor(heli, p.slot);
      p.hwSeat = { heli, side: data.side || 'left', h: s.h, pos: s.pos, yaw: s.yaw };
      p.hwRole = heli === 'wraith2' ? 'overwatch' : 'squad';
      p.setSpace(s.h.m.body);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setLocomotion(0, false);
      p.a.setBase('sitHeli', { fade: 0 });
      // looking in through the open door, the camera outside it
      const sx = p.hwSeat.side === 'right' ? 1 : -1;
      G.rig.setMode('follow', { space: s.h.m.body, dist: 2.4, up: 0.75, yaw: sx * Math.PI / 2, pitch: -6 * DEG, fov: 62, autoCentre: false, blend: 0.5,
        bounds: { min: new THREE.Vector3(sx < 0 ? -4.5 : -1.05, 0.75, -1.85), max: new THREE.Vector3(sx > 0 ? 4.5 : 1.05, 2.35, 1.75) } });
      G.rig.target.set(s.pos.x, s.pos.y - 0.4, s.pos.z);
      G.touch.setLayout('lobby');
      tower().fleet.setRiding(s.h, true);
      if (G.phase !== 'LOBBY') return;
      // boarding in the lobby is readying up
      G.audio.sfx('gear', { gain: 0.6 });
      p.ready = true;
      G.bus.emit('lobby:ready', { id: p.id, ready: true });
    },
    step(p) {
      if (G.phase !== 'LOBBY') { p.ui.info.hint = 'RIDING WRAITH ' + (p.hwSeat.heli === 'wraith2' ? '2' : '1') + ' — THE DOOR IS OPEN'; return; }
      const on = G.online;
      if (G.mode === 'solo') {
        p.prompt('action', 'START MISSION');
        if (G.input.pressed('action')) { G.audio.sfx('uiSelect'); G.phases.startBriefing(); return; }
      } else if (on && on.host && on.allReady()) {
        p.prompt('action', 'START MISSION');
        if (G.input.pressed('action')) { G.audio.sfx('uiSelect'); on.hostStart(); return; }
      } else p.ui.info.hint = on && on.host ? 'READY — WAITING FOR THE SQUAD TO BOARD' : 'READY — WAITING FOR THE HOST TO START';
      p.prompt('crouch', 'CLIMB OUT');
      if (G.input.pressed('crouch')) {
        const s = p.hwSeat, pad = L.PADS[s.heli], sx = s.side === 'right' ? 1 : -1;
        G.audio.sfx('gear', { gain: 0.5 });
        p.setState('hwLobby', { from: { x: pad[0] + sx * (1.2 + L.DOOR_OFF), z: pad[2] + DOOR_Z, yaw: -sx * Math.PI / 2 } });
      }
    },
    frame(p) {
      const s = p.hwSeat;
      _v.set(s.pos.x, s.pos.y - 0.4, s.pos.z);
      placeUpright(p, _v, s.yaw);
    },
    exit(p) { p.a.setBase(null, { fade: 0.2 }); }
  },

  // ------------------------------------------------ SNIPING: in Wraith 1's door with the MR-12 (OVERWATCH)
  hwSniping: {
    enter(p, data = {}) {
      const f = tower().fleet, h = f.w1, spot = data.spot ?? p.slot ?? 0;
      const DS = DOOR_SPOTS[spot % DOOR_SPOTS.length];
      p.hwSeat = { heli: 'wraith1', side: 'left', h, pos: new THREE.Vector3(DS[0] + 0.12, 0.4, DS[2]), yaw: Math.PI / 2 };
      p.hwRole = 'squad';
      p.setSpace(h.m.body);
      p.a.enabled = true; p.a.stopAll(0); p.a.setLocomotion(0, false);
      p.a.setBase('sniperDoorKneel', { fade: 0 });
      f.setRiding(h, true);
      G.phases.overwatch.sniper.enter(p, h, spot);
    },
    step(p, dt) {
      const sn = G.phases.overwatch.sniper;
      sn.step(p, dt);
      if (!sn.scoped && !sn.reload) p.ui.info.hint = 'U SCOPE · SPACE FIRE · SHIFT HOLD BREATH · R RELOAD · M TAG';
    },
    frame(p, realDt) {
      const s = p.hwSeat;
      placeUpright(p, s.pos, s.yaw);
      G.phases.overwatch.sniper.frame(p, realDt);
    },
    exit(p) { G.phases.overwatch.sniper.exit(p); p.a.setBase(null, { fade: 0.2 }); }
  },

  // ------------------------------------------------ BRIEFING: the cutscene places and animates the character
  hwBriefing: {
    enter(p) { p.c.root.visible = true; p.a.enabled = true; p.a.setWeapon(null); G.touch.setLayout('cine'); },
    step() { /* the cutscene drives the character */ },
    frame() { /* placed by the cutscene */ },
    exit(p) { p.a.setLook(0, 0); }
  }
});
