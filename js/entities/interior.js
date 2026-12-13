// Interior player states: first-person walking in the cabin and the crew rest (crouch, lean, footsteps, head bob,
// curtains, doors, zone tracking, the Business checkpoint) and the stair between the crew rest and the aft galley.
// Positions are in the Airliner Frame; the camera rig runs in first person in the airliner's space.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ZONES, BREACH_POINTS, CHECKPOINTS } from '../config.js';
import { registerStates } from './player.js';
import { CharacterController } from '../physics/controller.js';
import { clamp, lerp, smoothstep, wrapAngle, DEG } from '../utils.js';

const CB = CONFIG.cabin, PL = CONFIG.player, CAM = CONFIG.camera;
const _v = new THREE.Vector3(), _right = new THREE.Vector3(), _path = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3()], false, 'centripetal');
const zoneName = (id) => { const z = ZONES.find((d) => d.id === id); return z ? z.name : id.toUpperCase(); };
const audio = () => G.audio;

/** Put the player on a deck of the cabin at pos (feet) facing yaw. */
function placeInCabin(p, pos, yaw, deck) {
  const cab = G.world.cabin, al = G.world.airliner;
  if (!p.cc) {
    p.cc = new CharacterController();
    p.cc.onStep = (running, crouched) => {
      if (p.state !== 'interior') return;
      audio().sfx(p.cc.crewRest ? 'fabric' : 'footCarpet', { gain: crouched ? 0.35 : running ? 1.0 : 0.6, rate: 0.9 + Math.random() * 0.2 });
    };
  }
  const crew = deck === 'crew';
  p.cc.setGrid(crew ? cab.crewGrid : cab.grid, { crewRest: crew, floorY: crew ? CB.CREW_REST_FLOOR : CB.FLOOR_Y });
  p.cc.pos.set(pos.x, crew ? CB.CREW_REST_FLOOR : CB.FLOOR_Y, pos.z);
  p.cc.vel.set(0, 0, 0);
  p.cc.crouch = false; p.cc.crouchK = crew ? 1 : 0; p.cc.lean = 0;
  p.cc.resolve();
  p.deck = crew ? 'crew' : 'main';
  p.setSpace(al.group);
}

function eyeHeight(p) { return G.combat && G.combat.downed ? 0.38 : p.cc.crewRest ? CB.CREW_REST_EYE : p.cc.eye(); }

/** Nearest closed curtain pair in front of the player (within reach), or null. */
function curtainAhead(p, fx, fz) {
  const cab = G.world.cabin, pos = p.cc.pos;
  let best = null, bd = PL.INTERACT_DIST + 0.2;
  for (const c of cab.curtains) {
    if (c.breached) continue;
    const cx = (c.x0 + c.x1) / 2, dx = cx - pos.x, dz = c.z - pos.z, d = Math.hypot(dx, dz);
    if (d > bd || pos.x < c.x0 - 0.35 || pos.x > c.x1 + 0.35) continue;
    if (dx * fx + dz * fz < 0.15 * d) continue;           // must be in front
    best = c; bd = d;
  }
  return best;
}

function nearestLav(p) {
  const cab = G.world.cabin, pos = p.cc.pos;
  let best = null, bd = 1.1;
  for (const id in cab.lavs) { const l = cab.lavs[id], d = Math.hypot(l.doorPos.x - pos.x, l.doorPos.z - pos.z); if (d < bd) { bd = d; best = l; } }
  return best;
}

/**
 * Mission interactions on the context key, registered by the mission director (lance, radio, attendants, the right
 * seat). def: { id, crew (also offered in the crew rest), at(p) → label, [label, distance] or null (null: not here; the nearest wins), hold: seconds (0 = tap), getProgress(p), setProgress(p, k)
 * (holds that keep their progress when released), onHold(p, k, dt), onRelease(p), onDone(p) }. A hold starts with a
 * fresh press and runs while the key stays down.
 */
export const interactables = [];
export function addInteractable(def) { interactables.push(def); return def; }

/** The nearest interaction offered where the player stands, or null. at() gives a label, or [label, distance]. */
export function pickInteraction(p, list = interactables) {
  let best = null, bestD = Infinity;
  for (const it of list) {
    if (p.deck === 'crew' && !it.crew) continue;
    const r = it.at(p);
    if (!r) continue;
    const arr = Array.isArray(r), d = arr ? r[1] : 1;
    if (d < bestD) { bestD = d; best = { it, label: arr ? r[0] : r }; }
  }
  return best;
}
/** A hold in progress lapses when its interaction is no longer the one offered. */
export function releaseHold(p, pick, list = interactables) {
  if (!p.holdFor || (pick && pick.it.id === p.holdFor)) return;
  const it = list.find((x) => x.id === p.holdFor);
  p.holdFor = null; p.holdK = 0;
  if (it && it.onRelease) it.onRelease(p);
}
/** Run one interaction; true when it consumed the context key this step. */
export function stepInteraction(p, pick, dt) {
  const inp = G.input, it = pick.it;
  if (!it.hold) {
    p.prompt('action', pick.label);
    if (inp.pressed('action')) { it.onDone(p); return true; }
    return false;
  }
  const keep = !!it.getProgress;
  let k = keep ? it.getProgress(p) : (p.holdFor === it.id ? p.holdK : 0);
  p.prompt('action', (keep && k > 0 ? 'Hold: continue — ' : 'Hold: ') + pick.label);
  const held = inp.held('action') && (p.holdFor === it.id || inp.pressed('action'));
  if (held) {
    p.holdFor = it.id;
    k = Math.min(1, k + dt / it.hold);
    if (keep) it.setProgress(p, k); else p.holdK = k;
    if (it.onHold) it.onHold(p, k, dt);
    p.ui.info.hold = { label: pick.label, k, active: true };
    if (k >= 1) { p.holdFor = null; p.holdK = 0; it.onDone(p); }
    return true;
  }
  if (p.holdFor === it.id) { p.holdFor = null; p.holdK = 0; if (it.onRelease) it.onRelease(p); }
  if (keep && k > 0) p.ui.info.hold = { label: pick.label, k, active: false };
  return false;
}

/** Open a breach point's curtains or door. Mission code (Sync Breach) can take this over by defining G.phases.breach. */
function breachPoint(bp, p) {
  if (G.phases.breach) { G.phases.breach(bp, p); return; }
  G.bus.emit('breach:start', { id: bp, by: p.id });
  G.world.cabin.openCurtains(bp, true);
  audio().sfx('cloth', { gain: 1.0 }); audio().sfx('fabric', { gain: 0.8 });
  G.bus.emit('breach:end', { id: bp, by: p.id });
}

registerStates({
  // ------------------------------------------------ INTERIOR: first-person walking (crouch, lean, interactions)
  interior: {
    enter(p, d = {}, prev) {
      const cab = G.world.cabin, al = G.world.airliner;
      cab.setActive(true);
      let pos = d.pos, yaw = d.yaw ?? 0, deck = d.deck;
      if (d.from === 'rope') { pos = new THREE.Vector3(0, CB.CREW_REST_FLOOR, CONFIG.airliner.HATCH_Z); deck = 'crew'; }
      if (!pos) pos = new THREE.Vector3(...CHECKPOINTS.crewRest.pos);
      if (!deck) deck = pos.y > 1 ? 'crew' : 'main';
      placeInCabin(p, pos, yaw, deck);
      p.c.root.visible = false;               // first person: the view model (combat) draws the arms
      p.c.root.position.copy(p.cc.pos);
      p.a.stopAll(0.1); p.a.setBase(null); p.a.setLocomotion(0, false);
      p.ui.info = {};
      p.holdFor = null; p.holdK = 0;
      const rig = G.rig;
      rig.lookEnabled = true;
      if (!(prev === 'rope' && rig.mode === 'first') && !d.keepCamera) {
        rig.setMode('first', { space: al.group, yaw, pitch: d.pitch ?? 0, fov: G.settings.fov || CAM.FP_FOV, blend: d.blend || 0 });
      } else if (d.keepCamera) { rig.yaw = yaw; }
      rig.bob.set(0, 0, 0); rig.offsetLocal.set(0, 0, 0); rig.rollTarget = 0;
      rig.target.set(p.cc.pos.x, p.cc.pos.y + eyeHeight(p), p.cc.pos.z);
      if (prev !== 'rope' && prev !== 'stairs') {
        audio().setSpace('cabin'); audio().loop('cabin', { gain: 0.8, murmur: 0.5 }); audio().setWind(40, true);
      }
      p.zone = null;
      p.bobT = 0;
      p.locked = false;
      if (G.combat) G.combat.setEnabled(true);
    },
    step(p, dt) {
      const cab = G.world.cabin, cc = p.cc, inp = G.input, rig = G.rig;
      const mv = inp.axis('move');
      const stunned = p.stun > 0, downed = G.combat && G.combat.downed, still = p.locked;
      cc.move({ move: still ? { x: 0, y: 0 } : stunned ? { x: mv.x * 0.3, y: mv.y * 0.3 } : mv, run: inp.held('run') && !downed, crouchToggle: inp.pressed('crouch') && !downed && !still,
        leanL: inp.held('leanL') && !downed, leanR: inp.held('leanR') && !downed }, rig.yaw, dt, downed ? 0.28 : stunned ? 0.4 : 1);
      // look direction on the floor plane
      const fx = -Math.sin(rig.yaw), fz = -Math.cos(rig.yaw);
      _right.set(Math.cos(rig.yaw), 0, -Math.sin(rig.yaw));
      // lean: offset the eye sideways (never into a wall) and roll the view
      let lean = cc.lean;
      if (Math.abs(lean) > 0.01) {
        for (let k = 0; k < 4; k++) {
          const ox = -_right.x * lean * CONFIG.player.LEAN_OFFSET, oz = -_right.z * lean * CONFIG.player.LEAN_OFFSET;
          const g = cc.grid, ex = cc.pos.x + ox * 1.35, ez = cc.pos.z + oz * 1.35;
          if (g.walkable(g.col(ex), g.row(ez)) || g.low(g.col(ex), g.row(ez))) break;
          lean *= 0.6;
        }
      }
      rig.offsetLocal.set(-_right.x * lean * PL.LEAN_OFFSET, -Math.abs(lean) * 0.04, -_right.z * lean * PL.LEAN_OFFSET);
      rig.rollTarget = lean * PL.LEAN_DEG * DEG;
      // head bob from the step phase
      const amp = cc.speed < 0.2 ? 0 : cc.crewRest ? 0.01 : cc.running ? 0.035 : cc.crouchK > 0.5 ? 0.012 : 0.022;
      p.bobAmp = lerp(p.bobAmp || 0, amp, 1 - Math.exp(-8 * dt));
      const ph = cc.stepPhase * Math.PI;
      rig.bob.set(Math.cos(ph) * p.bobAmp * 0.5, -Math.abs(Math.sin(ph)) * p.bobAmp, 0);
      rig.target.set(cc.pos.x, cc.pos.y + eyeHeight(p), cc.pos.z);
      // zones (the HUD shows the name; Business is a checkpoint)
      const zone = cab.zoneAt(_v.set(cc.pos.x, cc.pos.y + 0.5, cc.pos.z));
      if (zone !== p.zone) {
        const first = p.zone !== null;
        p.zone = zone;
        G.mission.zone = zone;
        G.bus.emit('zone:enter', { id: zone, player: p.id });
        if (first) G.hud.toast(zoneName(zone), '#56D8FF', 1.6);
        if (zone === 'business' && G.mission.checkpoint !== 'business' && G.mission.checkpoint !== 'cockpit') G.phases.checkpoint('business');
      }
      p.ui.info.zone = zoneName(zone);
      // the fight: weapons, takedowns and zip-ties take the context key first
      if (G.combat && G.combat.step(p, dt)) return;
      // walking through a curtain parts it for a moment
      if (p.deck === 'main') {
        for (const c of cab.curtains) {
          if (c.breached) continue;
          if (Math.abs(cc.pos.z - c.z) < 0.55 && cc.pos.x > c.x0 - 0.1 && cc.pos.x < c.x1 + 0.1) {
            if (c.target < 1) audio().sfx('cloth', { gain: 0.7 });
            c.target = 1; c.hold = 1.6;
          }
        }
      }
      // interactions (none while downed or held by a verdict on screen)
      if ((G.combat && G.combat.downed) || p.locked) return;
      const act = inp.pressed('action');
      if (p.deck === 'crew') {
        // only the interactions made for the crew rest (a downed teammate) reach up here, ahead of the stair
        p.ui.info.hold = null;
        const pick = pickInteraction(p);
        releaseHold(p, pick);
        if (pick && stepInteraction(p, pick, dt)) return;
        const top = cab.stair.top;
        if (!pick && Math.hypot(cc.pos.x - top.x, cc.pos.z - top.z) < 0.9) {
          p.prompt('action', 'Down the stairs');
          if (act) { p.setState('stairs', { dir: 'down' }); return; }
        }
        p.ui.info.hint = p.stateT < 6 ? 'Crew rest: crouch only. The stair down to the aft galley is aft on the right.' : null;
        return;
      }
      // mission interactions (the lance, a squawking radio, a tied-up attendant, the right-hand seat, a downed teammate) come first
      p.ui.info.hold = null;
      const pick = pickInteraction(p);
      releaseHold(p, pick);
      if (pick && stepInteraction(p, pick, dt)) return;
      const bot = cab.stair.bottom;
      if (!pick && Math.hypot(cc.pos.x - bot.x, cc.pos.z - bot.z) < 0.75 && fz > 0.2) {
        p.prompt('action', 'Up to the crew rest');
        if (act) { p.setState('stairs', { dir: 'up' }); return; }
      }
      const cur = pick ? null : curtainAhead(p, fx, fz);
      if (cur) {
        p.prompt('action', 'Breach ' + zoneName(cur.zone));
        if (act) { breachPoint(cur.bp, p); return; }
      }
      // the cockpit door (locked until the Breacher's lance cuts the hinges)
      if (!pick && !cab.cockpitDoor.open && cc.pos.z < -26.0 && Math.abs(cc.pos.x) < 0.8 && fz < -0.3) {
        p.ui.info.hint = 'Flight deck door: reinforced and locked. The Breacher\'s thermal lance cuts the hinges.';
        if (act) audio().sfx('beep', { gain: 0.5, rate: 0.6 });
      }
      // lavatory doors: open or kick
      const lav = pick ? null : nearestLav(p);
      if (lav && !cur) {
        p.prompt('action', lav.open > 0.5 ? 'Close the lavatory' : (p.role === 'breacher' ? 'Kick the lavatory door' : 'Open the lavatory'));
        if (act) {
          const to = lav.open > 0.5 ? 0 : 1;
          cab.setLavDoor(lav.id, to);
          audio().sfx(to && p.role === 'breacher' ? 'slam' : 'plastic', { gain: 0.8 });
          G.bus.emit('lav:door', { id: lav.id, open: !!to, kicked: p.role === 'breacher', by: p.id });
        }
      }
    },
    frame(p) {
      if (!p.cc) return;
      p.c.root.position.copy(p.cc.pos);
      p.c.root.rotation.set(0, G.rig.yaw, 0);
    },
    exit(p, next) {
      G.rig.offsetLocal.set(0, 0, 0); G.rig.bob.set(0, 0, 0); G.rig.rollTarget = 0;
      p.locked = false;
      if (G.combat && next !== 'interior') G.combat.setEnabled(false);
    },
    onDamage(p, amount, info) { if (G.combat) G.combat.damagePlayer(p, amount, info); }
  },

  // ------------------------------------------------ KIA: bled out in the cabin (solo restarts, online spectates)
  kia: {
    enter(p, d = {}) {
      p.out = { t: 0, reason: d.reason || 'bledOut', done: false };
      p.outReason = p.out.reason;
      if (G.combat) G.combat.setEnabled(false);
      G.rig.lookEnabled = false;
      p.ui.panel = 'out';
      G.audio.setMuffle(0.85);
      G.bus.emit('player:out', { id: p.id, reason: p.out.reason });
    },
    step(p, dt) {
      const o = p.out, rig = G.rig;
      o.t += dt;
      if (G.online && G.online.spec) return;   // spectating a teammate: the view is theirs
      const k = smoothstep(0, 1.4, o.t);
      rig.target.y = lerp(rig.target.y, p.cc.pos.y + 0.18, Math.min(1, dt * 3));
      rig.rollTarget = 1.2 * k;
      rig.pitch = lerp(rig.pitch, -0.2, Math.min(1, dt * 2));
      if (G.render) { G.render.lens.red.value = 0.25 + 0.5 * k; G.render.lens.blur.value = 0.6 + 0.4 * k; }
      if (o.t > 3.2 && !o.done) { o.done = true; G.phases.onPlayerOut(p); }
    },
    frame() {},
    exit() {
      G.rig.lookEnabled = true; G.rig.rollTarget = 0;
      if (G.render) { G.render.lens.red.value = 0; G.render.lens.blur.value = 0; }
      G.audio.setMuffle(0);
    }
  },

  // ------------------------------------------------ STAIRS: the steep stair between the crew rest and the aft galley
  stairs: {
    enter(p, d) {
      const cab = G.world.cabin, cc = p.cc, rig = G.rig;
      const sx = (cab.stair.x[0] + cab.stair.x[1]) / 2, [sz0, sz1] = cab.stair.z, CR = CB.CREW_REST_FLOOR, FY = CB.FLOOR_Y;
      const down = d.dir === 'down';
      const eye0 = eyeHeight(p);
      const pts = down
        ? [[cc.pos.x, CR + eye0, cc.pos.z], [sx, CR + 0.85, sz1 + 0.25], [sx, CR - 0.25, sz1 - 0.35], [sx, FY + 1.5, sz0 + 0.3], [sx, FY + PL.EYE, sz0 - 0.35]]
        : [[cc.pos.x, FY + eyeHeight(p), cc.pos.z], [sx, FY + 1.55, sz0 + 0.3], [sx, CR - 0.2, sz1 - 0.35], [sx, CR + 0.8, sz1 + 0.2], [0.3, CR + CB.CREW_REST_EYE, sz1 + 0.45]];
      _path.points = pts.map((a) => new THREE.Vector3(...a));
      _path.updateArcLengths();
      p.stairs = { t: 0, down, yaw0: rig.yaw, yaw1: down ? 0 : Math.PI, pitch0: rig.pitch, steps: 0, doorOpened: false };
      rig.lookEnabled = false;
      rig.offsetLocal.set(0, 0, 0); rig.rollTarget = 0;
      if (!down) { cab.setStairDoor(1); audio().sfx('plastic', { gain: 0.7 }); p.stairs.doorOpened = true; }
      else if (!G.mission.stairBreached) { G.mission.stairBreached = true; G.bus.emit('breach:start', { id: 'B1', by: p.id }); }
    },
    step(p, dt) {
      const s = p.stairs, cab = G.world.cabin, rig = G.rig;
      s.t += dt;
      const k = clamp(s.t / CB.STAIR_TIME, 0, 1), e = smoothstep(0, 1, k);
      _path.getPointAt(e, _v);
      rig.target.copy(_v);
      rig.bob.set(0, Math.sin(k * Math.PI * 8) * 0.015, 0);
      const dy = wrapAngle(s.yaw1 - s.yaw0);
      rig.yaw = s.yaw0 + dy * smoothstep(0, 0.45, k);
      const look = s.down ? -28 * DEG : 18 * DEG;
      rig.pitch = lerp(s.pitch0, look, smoothstep(0, 0.3, k)) * (1 - smoothstep(0.75, 1, k));
      const steps = Math.floor(k * 9);
      if (steps > s.steps) { s.steps = steps; audio().sfx('footMetal', { gain: 0.5, rate: 0.9 + Math.random() * 0.2 }); }
      if (s.down && !s.doorOpened && k > 0.72) { s.doorOpened = true; cab.setStairDoor(1); audio().sfx('plastic', { gain: 0.8 }); G.bus.emit('breach:end', { id: 'B1', by: p.id }); }
      if (k >= 1) {
        rig.lookEnabled = true;
        const end = _path.points[_path.points.length - 1];
        const pos = new THREE.Vector3(end.x, s.down ? CB.FLOOR_Y : CB.CREW_REST_FLOOR, end.z);
        // the door swings shut behind you a moment later
        G.phases.after(1.6, () => { if (!p.stairs || p.state !== 'stairs') cab.setStairDoor(0); });
        p.stairs = null;
        p.setState('interior', { pos, yaw: rig.yaw, deck: s.down ? 'main' : 'crew', keepCamera: true });
      }
    },
    frame() {},
    exit() { G.rig.lookEnabled = true; }
  }
});

/** Checkpoint restarts inside the cabin (the phase machine calls these). */
export function installInteriorRestarters() {
  const ph = G.phases;
  const restartAt = (id, yaw) => (p) => {
    const cp = CHECKPOINTS[id];
    G.world.cabin.setActive(true);
    p.health = PL.HEALTH;
    if (G.combat) { G.combat.reset(); G.combat.setup(p); }
    p.setState('interior', { pos: new THREE.Vector3(cp.pos[0], cp.pos[1], cp.pos[2]), yaw, deck: cp.pos[1] > 1 ? 'crew' : 'main' });
    ph.go('INTERIOR');
  };
  ph.restarters.crewRest = restartAt('crewRest', 0);
  ph.restarters.business = restartAt('business', 0);
}

export { BREACH_POINTS };
