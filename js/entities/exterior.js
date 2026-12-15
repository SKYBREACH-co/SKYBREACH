// Exterior player states: lobby (cargo bay), ramp, freefall (+ hook in flight), tow, roof traverse, window peek,
// hatch override, rope slide (breach) and out (reserve parachute). All physics runs in the Airliner Frame.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { registerStates } from './player.js';
import { stepFreefall, applyHazards, predictHookArc, bestAnchorTarget, solveLaunch, interceptInfo, flyingQuat, alongQuat, airSpeed } from '../physics/freefall.js';
import { stepTow, bodyContact, LineMesh } from '../physics/grapple.js';
import { roofY } from '../physics/collision.js';
import { fuselage } from '../models/airliner.js';
import { buildTablet } from '../models/weapons.js';
import { makeGlow } from '../textures.js';
import { clamp, damp, dampAngle, lerp, smoothstep, DEG } from '../utils.js';
const GOOD = [0.45, 1.0, 0.3], BAD = [1.0, 0.7, 0.28], CB_GOOD = [0.24, 0.62, 1.0], CB_BAD = [1.0, 0.55, 0.1];   // grapple arc colours

const GR = CONFIG.grapple, FF = CONFIG.freefall, RF = CONFIG.roof, T = CONFIG.transport, AL = CONFIG.airliner, CAM = CONFIG.camera;
const SC = CONFIG.scoring, P = CONFIG.physics;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _aim = new THREE.Vector3(), _start = new THREE.Vector3(), _tgt = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _yAxis = new THREE.Vector3(), _e = new THREE.Euler();
const BODY_UP = 1.05;   // feet-to-centre-of-mass along the body

// ---------------------------------------------------------------- visual helpers (built once)
let FX = null;
function fx() {
  if (FX) return FX;
  const scene = G.world.scene, al = G.world.airliner;
  const glow = makeGlow(64);
  FX = {};
  // aim arc: 40 dots
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  arcGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(40 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  FX.arc = new THREE.Points(arcGeo, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  FX.arc.frustumCulled = false; FX.arc.visible = false; FX.arc.renderOrder = 5;
  FX.arcPts = Array.from({ length: 40 }, () => new THREE.Vector3());
  scene.add(FX.arc);
  // anchor highlights on the airliner (claw points and the radome): glow when within range while aiming
  const mkSprite = (colour, scale) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(colour), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(scale); s.renderOrder = 6; s.visible = false; return s;
  };
  FX.anchors = [];
  for (const c of al.claws) { const s = mkSprite('#38FF8A', 1.4); s.position.copy(c.pos); al.group.add(s); FX.anchors.push(s); }
  { const s = mkSprite('#38FF8A', 1.6); s.position.set(AL.RADOME[0], AL.RADOME[1] + 0.2, AL.RADOME[2]); al.group.add(s); FX.anchors.push(s); }
  FX.target = mkSprite('#B6FF3A', 2.2); scene.add(FX.target);
  // window peek markers and the hatch marker (airliner-local, on the roof)
  FX.peeks = AL.WINDOW_PEEKS.map((w) => {
    const s = mkSprite('#56D8FF', 0.42);
    s.material.opacity = 0.75;
    const th = w.side < 0 ? 0.62 : -0.62, f = fuselage(w.z);
    s.position.set(-Math.sin(th) * (f.r + 0.12), f.cy + Math.cos(th) * (f.r + 0.12), w.z);
    al.group.add(s);
    return { sprite: s, z: w.z, side: w.side, theta: th, reveal: w.reveal, used: false };
  });
  FX.hatch = mkSprite('#FFB547', 0.55);
  FX.hatch.position.set(0, roofY(al, AL.HATCH_Z) + 0.15, AL.HATCH_Z + 0.9);
  al.group.add(FX.hatch);
  // roof anchor line (teammates clip on)
  FX.anchorLine = new LineMesh('#FFB547', 0.018);
  al.group.add(FX.anchorLine.mesh);
  FX.anchorLineA = new THREE.Vector3(); FX.anchorLineB = new THREE.Vector3();
  G.bus.on('mission:reset', () => FX.anchorLine.hide());
  // reserve parachute
  const canopy = new THREE.Group(); canopy.name = 'reserveCanopy';
  const shell = new THREE.Mesh(new THREE.SphereGeometry(3.4, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2.6),
    new THREE.MeshStandardMaterial({ color: '#4A5236', roughness: 0.9, side: THREE.DoubleSide }));
  shell.scale.set(1, 0.55, 1.15); shell.position.y = 6.2; canopy.add(shell);
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; pts.push(Math.cos(a) * 2.9, 6.6, Math.sin(a) * 3.2, 0, 1.55, 0); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  canopy.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#2B2E25' })));
  canopy.visible = false;
  scene.add(canopy);
  FX.canopy = canopy;
  FX.tablet = buildTablet();
  return FX;
}
export function exteriorFX() { return fx(); }

function audio() { return G.audio; }
function events() { return G.events; }

// ---------------------------------------------------------------- shared helpers
function setCam(mode, opts) {
  G.rig.setMode(mode, Object.assign({ bounds: null, side: 0, autoCentre: true }, opts));
}
/** Upright rig orientation in a parent space with yaw. */
function placeUpright(p, pos, yaw) {
  p.c.root.position.copy(pos);
  p.c.root.quaternion.setFromAxisAngle(_up, yaw);
}
/** Place a prone/flying rig so its centre of mass sits at com (in the rig's parent space). */
function placeBody(p, com, quat) {
  p.c.root.quaternion.copy(quat);
  _yAxis.set(0, 1, 0).applyQuaternion(quat);
  p.c.root.position.copy(com).addScaledVector(_yAxis, -BODY_UP);
}
function engineLoops(on) {
  const al = G.world.airliner;
  if (!on) { audio().loop('airliner', { gain: 0 }); audio().loop('airliner2', { gain: 0 }); return; }
  audio().loop('airliner', { gain: 0.9, pos: al.toWorld(al.engines[0].centre, _v) });
  audio().loop('airliner2', { gain: 0.9, pos: al.toWorld(al.engines[1].centre, _v) });
}
function hazardWarnings(p) {
  const H = p.body.hazard;
  if (H.intake) {
    p.warn('ENGINE INTAKE', 3);
    if (G.time - (p.warnBeep || 0) > 0.35) { p.warnBeep = G.time; audio().sfx('warn', { gain: 0.6 }); }
    sayOnce(p, 'tow_mercer_engine', 12);
  }
  if (H.blast) { p.warn('JET BLAST', 2); sayOnce(p, 'tow_mercer_engine', 12); }
  if (H.vortex) { p.warn('WINGTIP VORTEX', 2); sayOnce(p, 'tow_mercer_vortex', 12); }
  if (H.blast || H.vortex) G.rig.addTrauma(0.08);
}
/** Radio call with a per-line cooldown (solo only: online, Mercer's coaching would talk over the squad). */
function sayOnce(p, id, cooldown) {
  if (G.mode !== 'solo') return;
  p.said = p.said || {};
  if (G.time - (p.said[id] ?? -1e9) < cooldown) return;
  p.said[id] = G.time;
  audio().say(id);
}
/** Engine ingestion: fatal (gore handles the red mist; with Gore Off you are flung clear onto your reserve). */
function ingest(p) {
  const H = p.body.hazard;
  const eng = H.intake ? H.intake.engine : 0;
  G.world.airliner.cough(eng);
  audio().sfx('engineCough', { pos: G.world.airliner.toWorld(G.world.airliner.engines[eng].centre, _v), ref: 10 });
  G.bus.emit('player:ingested', { id: p.id, engine: eng });
  p.goOut((G.settings.gore || 'full') === 'off' ? 'flungClear' : 'ingested');
}

// Hook firing, shared by freefall and tow (after a slip)
function aimAndFire(p, dt, allowFire) {
  const al = G.world.airliner, F = fx();
  const ads = G.input.held('ads');
  p.aiming = ads;
  G.rig.lookDir(_aim);
  _start.copy(p.body.pos).addScaledVector(_aim, 0.6);
  // aim assist: bend the arc onto the best anchor near the aim (a wide cone on Recruit, a narrow one on Tier One)
  let assisted = false;
  const assistDeg = p.diff.aimAssistDeg ?? FF.AIM_ASSIST_DEG;
  if (assistDeg > 0 && bestAnchorTarget(_start, _aim, al, assistDeg, _tgt)) { solveLaunch(_start, p.body.vel, _tgt, al, _aim); assisted = true; }
  if (ads) {
    const r = predictHookArc(_start, p.body.vel, _aim, al, F.arcPts, 40);
    const pos = F.arc.geometry.attributes.position.array, col = F.arc.geometry.attributes.color.array;
    const good = r.hit && r.hit.grip && (r.rangeIdx < 0), cbm = !!G.settings.colourBlind;
    for (let i = 0; i < 40; i++) {
      const pt = F.arcPts[Math.min(i, r.count - 1)];
      pos[i * 3] = pt.x; pos[i * 3 + 1] = pt.y; pos[i * 3 + 2] = pt.z;
      const dim = (r.rangeIdx >= 0 && i >= r.rangeIdx) || i >= r.count ? 0.15 : 1;
      const c = good ? (cbm ? CB_GOOD : GOOD) : (cbm ? CB_BAD : BAD);
      col[i * 3] = c[0] * dim; col[i * 3 + 1] = c[1] * dim; col[i * 3 + 2] = c[2] * dim;
    }
    // colour-blind-friendly markers: blue for a good anchor instead of green
    if (F.cbm !== cbm) { F.cbm = cbm; for (const s of F.anchors) s.material.color.set(cbm ? '#3DB2FF' : '#38FF8A'); F.target.material.color.set(cbm ? '#7FD0FF' : '#B6FF3A'); }
    F.arc.geometry.attributes.position.needsUpdate = true; F.arc.geometry.attributes.color.needsUpdate = true;
    F.arc.visible = true;
    // anchor points within range glow
    for (const s of F.anchors) { s.getWorldPosition(_v); s.visible = _v.distanceTo(p.body.pos) < GR.RANGE * 1.6; s.material.opacity = _v.distanceTo(p.body.pos) < GR.RANGE ? 1 : 0.35; }
    F.target.visible = !!(r.hit && r.hit.grip);
    if (r.hit) F.target.position.copy(r.hit.world);
    p.ui.info.aimGood = good; p.ui.info.aimAssist = assisted;
    p.a.play('grappleAim', { fade: 0.15 });
  } else {
    F.arc.visible = false; F.target.visible = false;
    for (const s of F.anchors) s.visible = false;
    if (p.a.isPlaying('grappleAim')) p.a.stop('upper', 0.2);
  }
  if (!allowFire) return;
  if (p.hook.state === 'stowed' && p.heads > 0) p.prompt('fire', ads ? 'FIRE GRAPPLE' : 'FIRE GRAPPLE (hold ' + G.input.keyLabel('ads') + ' to aim)');
  if (G.input.pressed('fire') && p.hook.state === 'stowed') {
    if (p.heads <= 0) { audio().sfx('uiError'); p.toast('NO ANCHOR HEADS LEFT', '#FF4D4D'); return; }
    p.heads--;
    p.catch.hooksFired++;
    _v.copy(p.body.vel).addScaledVector(_aim, GR.LAUNCH);
    p.hook.launch(_start, _v);
    p.hook.firedFrom = _start.distanceTo(G.world.airliner.group.position);
    p.a.play('grappleFire', { fade: 0.05 });
    audio().sfx('grappleLaunch', { pos: _start });
    audio().loop('whistle', { gain: 0.6, pos: _start, pitch: 0.8 });
    G.bus.emit('grapple:fire', { id: p.id, heads: p.heads });
    G.rig.addTrauma(0.15);
  }
}
/** Step the hook in flight; returns 'lock' when it grips. */
function stepHook(p, dt) {
  if (p.hook.state === 'stowed') return null;
  p.muzzleWorld(_v3);
  const ev = p.hook.step(dt, G.world.airliner, _v3, p.diff.hookSeek || 0);
  if (p.hook.state === 'flying') audio().loop('whistle', { gain: 0.6, pos: p.hook.pos, pitch: clamp(p.hook.vel.length() / 120, 0, 1.4) });
  else audio().loop('whistle', { gain: 0 });
  if (ev === 'lock') {
    if (p.catch.hooksFired === 1) { p.catch.firstShotHit = true; p.catch.firstHookDist = p.hook.pos.distanceTo(_v3); }
    return 'lock';
  }
  if (ev === 'bounce' || ev === 'miss') {
    audio().sfx(ev === 'bounce' ? 'metal' : 'hookMiss', { pos: p.hook.pos });
    p.toast(ev === 'bounce' ? 'NO GRIP — HOOK BOUNCED' : 'MISSED', '#FFB547', 1.6);
    audio().say('gr_mercer_miss');
    G.bus.emit('grapple:miss', { id: p.id, heads: p.heads });
  }
  return null;
}
function drawHookAndLine(p, dt) {
  const h = p.hook;
  if (h.state === 'stowed') { p.hookMesh.hide(); if (!p.line.active) p.lineMesh.hide(); return; }
  p.muzzleWorld(_v3);
  p.hookMesh.place(h.pos, h.state === 'flying' ? h.vel : null, h.state === 'locked' ? G.world.airliner.dirToWorld(_v2.copy(p.line.anchorNormal), _v2) : null, dt);
  if (p.line.active) {
    const d = _v3.distanceTo(h.pos);
    p.lineMesh.update(_v3, h.pos, Math.max(0, p.line.L - d), p.line.vib, dt);
  } else p.lineMesh.update(_v3, h.pos, h.state === 'returning' ? 6 : 1.5, 0, dt);
}

// ---------------------------------------------------------------- states
registerStates({
  // ------------------------------------------------ LOBBY: walk the cargo bay under red light
  lobby: {
    enter(p) {
      const tr = G.world.transport;
      p.setSpace(tr.group);
      p.c.root.visible = true;
      p.walker.rampOpen = false;
      p.walker.pos.set(-0.9 + p.slot * 0.6, 0, 3.2); p.walker.vel.set(0, 0, 0); p.walker.yaw = 0;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setBase(null); p.a.setLocomotion(0, false);
      tr.setRamp(0); tr.setDoor(0); tr.setJumpLight('off'); tr.setDrift(false); tr.setInteriorLights(1);
      setCam('follow', { space: tr.group, dist: CAM.LOBBY_DIST, up: CAM.LOBBY_UP, yaw: 0, pitch: -8 * DEG, fov: 70,
        bounds: { min: new THREE.Vector3(-2.55, 0.4, -9.4), max: new THREE.Vector3(2.55, 3.8, 9.7) } });
      G.touch.setLayout('lobby');
      audio().setSpace('bay'); audio().loop('transport', { gain: 0.85 }); audio().setWind(0); engineLoops(false);
      audio().musicMode('lobby');
      p.footPhase = 0;
    },
    step(p, dt) {
      const mv = G.input.axis('move');
      p.walker.step(mv, G.input.held('run'), G.rig.yaw, dt);
      G.rig.target.copy(p.walker.pos); G.rig.heading = p.walker.yaw; G.rig.moving = p.walker.speed > 0.2;
      p.a.setLocomotion(p.walker.speed, false);
      footsteps(p, p.walker.speed, dt, 'footMetal');
      // interactions
      const w = p.walker.pos, tr = G.world.transport;
      for (const l of tr.lockers) if (Math.hypot(w.x - l.pos.x, w.z - l.pos.z) < 1.1) {
        p.prompt('action', 'GEAR LOCKER');
        if (G.input.pressed('action')) { audio().sfx('uiSelect'); G.bus.emit('ui:open', { panel: 'locker' }); }
      }
      if (Math.abs(w.x - T.TABLE[0]) < 1.5 && Math.abs(w.z - T.TABLE[2]) < 1.3) {
        p.prompt('action', 'MISSION SETUP');
        if (G.input.pressed('action')) { audio().sfx('uiSelect'); G.bus.emit('ui:open', { panel: 'table' }); }
      }
      const onReady = Math.abs(w.x - T.READY_MARKER[0]) < 0.85 && Math.abs(w.z - T.READY_MARKER[2]) < 0.45;
      if (onReady !== p.ready) { p.ready = onReady; G.bus.emit('lobby:ready', { id: p.id, ready: onReady }); if (onReady) audio().sfx('beep'); }
      const on = G.online;
      if (onReady && G.mode === 'solo') {
        p.prompt('action', 'START MISSION');
        if (G.input.pressed('action')) { audio().sfx('uiSelect'); G.phases.startBriefing(); }
      } else if (onReady && on && on.host && on.allReady()) {
        // online: the host starts once the whole squad is on the marker
        p.prompt('action', 'START MISSION');
        if (G.input.pressed('action')) { audio().sfx('uiSelect'); on.hostStart(); }
      } else if (onReady) p.ui.info.hint = on && on.host ? 'READY — WAITING FOR THE SQUAD TO STAND ON THE MARKER' : 'READY — WAITING FOR THE HOST TO START';
      else if (G.mode === 'solo') p.ui.info.hint = 'Stand on the yellow READY marker by the ramp';
      else p.ui.info.hint = 'Stand on the yellow READY marker when you are kitted out';
    },
    frame(p) { placeUpright(p, p.walker.pos, p.walker.yaw); }
  },

  // ------------------------------------------------ RAMP: stand by while the ramp opens; on the green light, run and dive off
  ramp: {
    enter(p) {
      const tr = G.world.transport;
      p.setSpace(tr.group);
      p.c.root.visible = true;
      const green = G.mission.greenAt != null;
      if (green) { tr.setRamp(1); tr.setDoor(1); tr.setJumpLight('green'); tr.setInteriorLights(0.5); }
      p.walker.rampOpen = green;
      p.walker.pos.set(-0.9 + p.slot * 0.6, 0, 8.0); p.walker.vel.set(0, 0, 0); p.walker.yaw = Math.PI;
      p.a.enabled = true; p.a.stopAll(0); p.a.setWeapon(null); p.a.setBase(null); p.a.setLocomotion(0, false);
      setCam('follow', { space: tr.group, dist: CAM.RAMP_DIST, up: 1.6, yaw: Math.PI, pitch: -10 * DEG, fov: 72, bounds: null });
      G.touch.setLayout('foot');
      audio().setSpace('bay'); audio().loop('transport', { gain: 1 }); engineLoops(false);
      p.pushPhase = 0;
      p.hook.stow(); p.line.reset(); p.lineMesh.hide(); p.hookMesh.hide();
      p.body.hazard.intake = null; p.body.tumble = 0;
      const m = G.world.mercer; if (m) m.setMode('ramp');
    },
    step(p, dt) {
      const green = G.mission.greenAt != null;
      p.walker.rampOpen = green;
      const mv = G.input.axis('move');
      const ev = p.walker.step(mv, G.input.held('run') || mv.y > 0.5, G.rig.yaw, dt);
      G.rig.target.copy(p.walker.pos); G.rig.heading = p.walker.yaw; G.rig.moving = p.walker.speed > 0.2;
      p.a.setLocomotion(p.walker.speed, false);
      footsteps(p, p.walker.speed, dt, 'footMetal');
      const open = G.world.transport.state.ramp;
      audio().loop('wind', { gain: open * (0.35 + smoothstep(8, 16, p.walker.pos.z) * 0.6), speed: 40 + open * 30 + p.walker.pos.z * 2 });
      if (!green) { p.ui.info.hint = 'WAIT FOR THE GREEN LIGHT'; return; }
      p.prompt('moveF', 'RUN AND JUMP');
      if (ev === 'exit') { p.setState('freefall', { fromRamp: true }); return; }
      // Captain Mercer's comedic push for anyone still aboard 20 s after the green light
      const m = G.world.mercer, since = G.time - G.mission.greenAt;
      if (p.pushPhase === 0 && since > T.PUSH_TIME - 3) {
        p.pushPhase = 1;
        if (m) m.walkTo(_v.copy(p.walker.pos).add(_v2.set(0.3, 0, -0.9)), 3.0, () => { m.lookAt(p.walker.pos); });
      }
      if (m && p.pushPhase === 1) { m.target && m.target.copy(p.walker.pos).add(_v2.set(0.3, 0, -0.9)); }
      if (p.pushPhase === 1 && since > T.PUSH_TIME) {
        p.pushPhase = 2;
        if (m) m.push();
        p.setState('freefall', { fromRamp: true, pushed: true });
      }
    },
    frame(p) { placeUpright(p, p.walker.pos, p.walker.yaw); }
  },

  // ------------------------------------------------ FREEFALL (and GRAPPLE while a hook is flying)
  freefall: {
    enter(p, d) {
      const tr = G.world.transport, b = p.body;
      if (d.fromRamp) {
        tr.group.updateMatrixWorld(true);
        _v.copy(p.walker.pos); _v.y += 1.0; _v.z = Math.max(_v.z, T.EXIT_Z);
        tr.group.localToWorld(b.pos.copy(_v));
        b.vel.fromArray(P.EXIT_VEL).add(tr.driftVelocity(_v2));
        if (d.pushed) { b.vel.z += 1.5; b.tumble = 1.0; }
        b.heading = Math.PI; b.dive = 0; b.track = 0; b.tuck = 0; b.roll = 0; b.rollRate = 0;
        p.exitBlend = 1;
        p.a.stopAll(0);
        p.a.play('rampRunExit', { fade: 0.05, time: 0.6 });
        audio().sfx('cloth');
        G.bus.emit('player:jump', { id: p.id, t: G.time });
        if (G.mode === 'solo') setTimeout(() => audio().say('ff_mercer_01'), 1800);
      } else p.exitBlend = 0;
      p.setSpace(G.world.scene);
      p.a.enabled = true;
      p.a.setWeapon(p.launcher, 'launcher');
      p.a.setBase('freefallArch', { fade: 0.3 });
      setCam('follow', { space: null, dist: FF.CAM_DIST, up: 0.6, yaw: d.fromRamp ? Math.PI : G.rig.yaw, pitch: d.fromRamp ? -28 * DEG : G.rig.pitch, fov: FF.FOV_MIN, bounds: null });
      G.rig.lookMult = 1;
      G.touch.setLayout('flight');
      audio().setSpace('outside'); audio().loop('transport', { gain: d.fromRamp ? 0.5 : 0 }); engineLoops(true);
      audio().musicMode('freefall');
      events().gustsOn = false; events().turbOn = true;
      p.lineMesh.hide();
      if (p.hook.state === 'locked') p.hook.startReturn();
    },
    step(p, dt) {
      const b = p.body, al = G.world.airliner;
      const mv = G.input.axis('move');
      const stunned = p.stun > 0;
      // the body turns to face where the camera looks
      b.heading = dampAngle(b.heading, G.rig.yaw, 2.5, dt);
      if (applyHazards(b, al, dt) === 'fatal') { ingest(p); return; }
      stepFreefall(b, { x: stunned ? 0 : mv.x, y: stunned ? 0 : mv.y, tuck: !stunned && G.input.held('run') }, dt);
      const hit = bodyContact(b, al, 0.45);
      if (hit && hit.impact > 3) surfaceHit(p, hit, false);
      if (p.exitBlend > 0) p.exitBlend = Math.max(0, p.exitBlend - dt / 0.7);
      aimAndFire(p, dt, !stunned);
      if (stepHook(p, dt) === 'lock') { p.setState('tow'); return; }
      // GRAPPLE is the phase while a hook is in the air
      if (p.local) { const want = p.hook.state === 'flying' ? 'GRAPPLE' : 'FREEFALL'; if (G.phase !== want && (G.phase === 'FREEFALL' || G.phase === 'GRAPPLE')) G.phases.go(want); }
      hazardWarnings(p);
      // pose clips
      const want = b.tumble > 0 ? 'tumble' : b.dive > 0.5 ? 'freefallHeadDown' : Math.abs(b.track) > 0.5 ? 'freefallTrack' : 'freefallArch';
      if (want === 'tumble') { if (!p.a.isPlaying('tumble')) p.a.play('tumble', { fade: 0.15 }); }
      else { if (p.a.isPlaying('tumble')) p.a.stop('full', 0.3); p.a.setBase(want, { fade: 0.4 }); }
      // aim pitch for the chest: the angle from the body's front (down) up to the aim
      G.rig.lookDir(_aim);
      p.a.setAim(clamp(Math.asin(clamp(-_aim.y, -1, 1)) - Math.PI / 2 + 0.2, -1.2, 1.2) * -1, p.aiming ? 1 : 0);
      // camera: chase along the velocity, FOV widens with airspeed
      G.rig.target.copy(b.pos);
      G.rig.heading = Math.atan2(-b.vel.x, -b.vel.z); G.rig.moving = true;
      G.rig.autoCentre = !p.aiming; // never pull the view off the aim
      G.rig.lookMult = p.aiming ? CAM.ADS_MULT * (G.settings.adsSens || 1) : 1;
      G.rig.fovTarget = lerp(FF.FOV_MIN, FF.FOV_MAX, smoothstep(FF.FOV_SPEED_MIN, FF.FOV_SPEED_MAX, b.airspeed)) - (p.aiming ? 12 : 0);
      if (G.rig.shakeAmp !== undefined) G.rig.handheld = smoothstep(30, 80, b.airspeed) * 0.6;
      audio().setWind(b.airspeed);
      engineLoops(true);
      // HUD numbers
      interceptInfo(b, al, p.ui.info);
      p.ui.info.heads = p.heads; p.ui.info.airspeed = b.airspeed; p.ui.info.vy = b.vel.y;
      p.ui.panel = 'freefall';
      if (p.ui.info.aboveRoof < 15 && p.ui.info.localZ > -30 && p.ui.info.localZ < 30 && p.hook.state === 'stowed' && p.heads > 0) {
        p.warn('TOO LOW — FIRE NOW', 1);
        sayOnce(p, 'ff_mercer_low', 15);
      }
      // formation
      G.bus.emit('freefall:tick', { id: p.id, pos: b.pos });
      // out: far below the airliner, or nothing left to catch it with
      const li = p.ui.info;
      if (li.localY < -FF.OUT_BELOW) { p.goOut('tooLow'); return; }
      if (p.heads <= 0 && p.hook.state === 'stowed' && (li.localZ > 45 || li.aboveRoof < -45)) { p.goOut('noHeads'); return; }
      if (li.localZ > 160) { p.goOut('passed'); return; }
    },
    frame(p, dt) {
      const b = p.body;
      flyingQuat(b.heading, b.dive, b.roll + b.track * 0.35, _q);
      if (p.exitBlend > 0) { _q2.setFromAxisAngle(_up, b.heading); _q.slerp(_q2, p.exitBlend); }
      placeBody(p, b.pos, _q);
      drawHookAndLine(p, dt);
      if (G.world.env) G.world.env.setShadowTarget(b.pos);
      if (G.render && G.render.lens.streak) G.render.lens.streak.value = G.settings.speedStreaks === false ? 0 : smoothstep(35, 85, b.airspeed) * 0.8;
    },
    exit(p) {
      const F = fx();
      F.arc.visible = false; F.target.visible = false; for (const s of F.anchors) s.visible = false;
      G.rig.handheld = 0; G.rig.autoCentre = true; G.rig.lookMult = 1;
    }
  },

  // ------------------------------------------------ TOW: snatch, kite and reel in
  tow: {
    enter(p) {
      const b = p.body, al = G.world.airliner;
      p.line.attach(p.hook, b.pos);
      p.towT = 0; p.slowmoDone = false;
      p.catch.contacts = p.catch.contacts || 0;
      p.a.setBase('towedSpread', { fade: 0.3 });
      p.a.stop('upper', 0.2);
      p.hookMesh.flash = 1.2;
      audio().sfx('anchorLock', { pos: p.hook.pos, ref: 4 });
      audio().loop('whistle', { gain: 0 });
      audio().say(p.line.grip === 'claw' ? 'gr_mercer_hit' : 'gr_mercer_hit');
      audio().musicMode('tow');
      setCam('follow', { space: null, dist: CAM.TOW_DIST, up: 1.0, fov: 80, bounds: null });
      events().gustsOn = true;
      G.bus.emit('grapple:lock', { id: p.id, grip: p.line.grip, part: p.line.part, dist: p.catch.firstHookDist });
      p.lookIdle = 0;
    },
    step(p, dt) {
      const b = p.body, al = G.world.airliner, line = p.line;
      p.towT += dt;
      const stunned = p.stun > 0;
      const mv = stunned ? { x: 0, y: 0 } : G.input.axis('move');
      if (applyHazards(b, al, dt) === 'fatal') { ingest(p); return; }
      // emergency cut
      if (G.input.pressed('knife')) {
        audio().sfx('lineCut'); line.reset(); p.hook.startReturn(); p.heads = Math.max(0, p.heads);
        p.toast('LINE CUT', '#FF4D4D'); G.bus.emit('line:cut', { id: p.id, reason: 'manual' });
        p.setState('freefall', {}); return;
      }
      // with the assist the winch reels in by itself once the brake holds (paying out overrides it)
      const autoReel = p.assist && p.diff.autoReel && line.brakeLocked && !line.snatching;
      const ev = stepTow(b, line, { x: mv.x, y: mv.y, stream: !stunned && G.input.held('run'), reel: !stunned && (G.input.held('reload') || autoReel), payout: !stunned && G.input.held('action') }, dt,
        { airliner: al, assist: p.assist, winch: p.diff.winch, slipT: p.diff.slipT, slipTime: p.diff.slipTime });
      if (ev === 'snatch') {
        p.a.play('snatch', { fade: 0.05 });
        audio().sfx('brake', { pos: b.pos });
        G.rig.addTrauma(0.55);
        if (!p.slowmoDone) { p.slowmoDone = true; G.phases.slowMo(GR.SNATCH_SLOWMO, GR.SNATCH_SLOWMO_TIME); }
      } else if (ev === 'slip') {
        audio().sfx('slip', { pos: line.anchorWorld });
        audio().say('tow_mercer_slip', { now: true });
        p.catch.slipped = true;
        G.bus.emit('grapple:slip', { id: p.id, heads: p.heads });
        line.reset(); p.hook.startReturn();
        if (p.heads > 0) { p.toast('ANCHOR SLIP — RE-GRAPPLE', '#FFB547'); p.setState('freefall', {}); }
        else p.goOut('slip');
        return;
      } else if (ev === 'cutIntake' || ev === 'cutChafe') {
        audio().sfx('lineCut', { pos: b.pos });
        audio().say('tow_mercer_cut', { now: true });
        G.bus.emit('line:cut', { id: p.id, reason: ev === 'cutIntake' ? 'intake' : 'chafe' });
        line.reset(); p.hook.stow();
        // with the assist, a cut line is one grapple head gone, not the end: fall free and fire again
        if (p.assist && p.heads > 0) { p.toast('LINE CUT — RE-GRAPPLE', '#FFB547'); p.setState('freefall', {}); }
        else p.goOut(ev === 'cutIntake' ? 'lineIntake' : 'lineChafe');
        return;
      } else if (ev === 'arrive') { p.setState('roof', { fromTow: true }); return; }
      // surfaces on the swing or the reel-in make a rough catch
      const hit = bodyContact(b, al, 0.45);
      if (hit && hit.impact > 2) surfaceHit(p, hit, true);
      // body: head towards the anchor, belly down, rolled by the kite steer
      _v.subVectors(line.anchorWorld, b.pos);
      p.towDir = (p.towDir || new THREE.Vector3()).copy(_v).normalize();
      p.a.setSteer(mv.x);
      if (line.reeling && !p.a.isPlaying('snatch')) { if (!p.a.isPlaying('reelIn')) p.a.play('reelIn', { fade: 0.25 }); }
      else if (p.a.isPlaying('reelIn')) p.a.stop('full', 0.25);
      p.a.setBase(b.stream > 0.5 ? 'towedStreamline' : 'towedSpread', { fade: 0.3 });
      // warnings
      hazardWarnings(p);
      if (line.chafe && line.brakeLocked) { p.warn('LINE CHAFE ' + Math.max(0, GR.CHAFE_TIME - line.chafeTimer).toFixed(1) + ' s', 3); if ((p.towT * 4 | 0) % 2 === 0) audio().sfx('chafe', { gain: 0.5, pos: b.pos }); }
      if (line.slipTimer > 0.05) p.warn('ANCHOR SLIPPING — STREAMLINE', 3);
      else if (line.stalled) p.warn('WINCH STALLED — STREAMLINE', 2);
      al.toLocal(b.pos, _v2);
      if (_v2.z > 30 && _v2.y < roofY(al, 32) + 1) p.warn('TOO LOW — KITE UP', 2); // behind the tail, the line drags over the tail cone
      if (line.snatching) p.prompt('run', 'STREAMLINE');
      else if (!line.reeling) p.prompt('reload', 'REEL IN (hold)');
      p.prompt('knife', 'CUT LINE');
      // camera: 7 m behind, looking along the line at the anchor
      G.rig.target.copy(b.pos);
      G.rig.heading = Math.atan2(-_v.x, -_v.z); G.rig.moving = true;
      if (G.realTime - G.input.lastLookTime > CAM.AUTO_CENTRE_DELAY) {
        const linePitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
        G.rig.pitch = damp(G.rig.pitch, clamp(linePitch - 0.12, CAM.TP_PITCH[0] * DEG, CAM.TP_PITCH[1] * DEG), 2, dt);
      }
      G.rig.fovTarget = lerp(75, 88, smoothstep(0, GR.BRAKE_T, line.tension));
      // sound and music
      audio().setWind(b.airspeed);
      audio().loop('lineHum', { gain: line.taut ? 0.7 : 0, tension: line.tension / GR.SLIP_T });
      audio().loop('winch', { gain: line.reeling && !line.stalled ? 0.7 : line.reeling ? 0.35 : line.paying ? 0.4 : 0, speed: line.stalled ? 0.1 : 1, load: line.tension / GR.WINCH_STALL });
      audio().setMusic(clamp(line.tension / GR.SLIP_T, 0, 1));
      engineLoops(true);
      p.ui.panel = 'tow';
      interceptInfo(b, al, p.ui.info);
      Object.assign(p.ui.info, { lineL: line.L, dist: b.pos.distanceTo(line.anchorWorld), tension: line.tension, reeling: line.reeling, stalled: line.stalled,
        payout: line.payout, snatching: line.snatching, heads: p.heads, chafe: line.chafe ? line.chafeTimer : 0, slip: line.slipTimer, airspeed: b.airspeed });
    },
    frame(p, dt) {
      const b = p.body;
      alongQuat(p.towDir || _v.set(0, 0, -1), _up, p.body.steerX * 0.45, _q);
      placeBody(p, b.pos, _q);
      drawHookAndLine(p, dt);
      if (G.world.env) G.world.env.setShadowTarget(b.pos);
      if (G.render && G.render.lens.streak) G.render.lens.streak.value = G.settings.speedStreaks === false ? 0 : 0.45 + G.mission.wind.gust * 0.4;
    },
    exit(p, next) {
      audio().loop('lineHum', { gain: 0 }); audio().loop('winch', { gain: 0 });
      p.a.setSteer(0);
      if (next !== 'roof') { p.lineMesh.hide(); }
    }
  },

  // ------------------------------------------------ ROOF: prone traverse in 85 m/s wind
  roof: {
    enter(p, d) {
      const al = G.world.airliner, F = fx();
      p.setSpace(al.group);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.setWeapon(null);
      if (d.fromTow) {
        al.toLocal(p.body.pos, _v);
        _v.set(_v.x * 0.3, _v.y, _v.z);
        p.roof.placeAt(_v);
        p.roof.heading = 0;
        p.a.stopAll(0.1); p.a.play('roofClamp', { fade: 0.08 });
        audio().sfx('anchorLock', { gain: 0.8 }); audio().sfx('bodyFall', { gain: 0.6 });
        p.clampAt = _v.clone();
        gradeCatch(p);
        p.line.reset(); p.hook.stow(); p.lineMesh.hide(); p.hookMesh.hide();
      } else if (d.checkpoint) {
        p.roof.placeAt(_v.set(0, roofY(al, 16), 16)); p.roof.heading = 0;
        p.a.stopAll(0);
        p.clampAt = _v.clone();
      }
      p.roof.clipped = p.flags.clipped;
      // face the hatch: the camera (and so the crawl direction) points along the roof towards it
      const towardsHatch = AL.HATCH_Z + 0.9 > p.roof.z ? Math.PI : 0;
      if (d.fromTow || d.checkpoint) { p.roof.heading = towardsHatch; p.roof.update(); }
      p.a.setBase('crawlProne', { fade: 0.3 });
      if (!p.flags.roofReached) {
        p.flags.roofReached = true;
        G.phases.checkpoint('roof');
        if (G.mode === 'solo') audio().say('roof_mercer_01');
      }
      setCam('follow', { space: al.group, dist: CAM.ROOF_DIST, up: CAM.ROOF_UP, yaw: d.fromTow || d.checkpoint ? towardsHatch : G.rig.yaw, pitch: d.fromTow || d.checkpoint ? -14 * DEG : G.rig.pitch, fov: 72, bounds: null });
      G.touch.setLayout('roof');
      audio().musicMode('traverse');
      events().gustsOn = true; events().turbOn = true;
      for (const pk of F.peeks) pk.sprite.visible = !pk.used;
      F.hatch.visible = !p.flags.hatchDone;
      p.roofGustVoice = 0;
    },
    step(p, dt) {
      const al = G.world.airliner, R = p.roof, F = fx();
      const mv = G.input.axis('move');
      const gust = events().gust;
      // try to stand: the wind rips you off (about twice your body weight)
      if (p.stateT > 0.6 && (G.input.pressed('crouch') || G.input.pressed('fire'))) {
        p.toast('STANDING IN 85 m/s WIND IS IMPOSSIBLE', '#FF4D4D', 3);
        audio().sfx('gust');
        p.goOut('ripped'); return;
      }
      const ev = R.step({ move: mv, grip: G.input.held('run'), leftHand: G.input.pressed('leanL'), rightHand: G.input.pressed('leanR'), camYaw: G.rig.yaw },
        { wind: airSpeed(), gust: { active: gust.active, slide: gust.slide, dur: gust.dur, side: gust.side }, crawlAssist: p.crawlAssist, blocked: p.a.isPlaying('roofClamp') }, dt);
      if (ev === 'fall') { audio().sfx('gust'); p.goOut('fell'); return; }
      if (ev === 'grab') { p.toast('HANDHOLD!', '#FFB547', 1.2); audio().sfx('metal', { gain: 0.6 }); }
      roofCommon(p, dt, gust);
      // interactions: window peeks, the hatch, the anchor line
      for (const pk of F.peeks) {
        if (pk.used) continue;
        if (R.distTo(pk.theta * 0.75, pk.z) < 1.4) {
          p.prompt('action', 'WINDOW PEEK');
          if (G.input.pressed('action')) { p.setState('peek', { peek: pk }); return; }
        }
      }
      const hd = R.distTo(0, AL.HATCH_Z + 0.9);
      const lineUp = p.flags.anchorLineFired || !!G.mission.anchorLine;
      if (hd < RF.HATCH_RADIUS && G.mission.hatchOpen && !p.flags.hatchDone) {
        // online: a teammate already opened it, so straight down the rope after them
        p.prompt('action', 'DROP IN THROUGH THE HATCH');
        if (G.input.pressed('action')) { p.flags.hatchDone = true; p.setState('rope'); return; }
      } else if (hd < RF.HATCH_RADIUS) {
        if (!lineUp) {
          p.prompt('action', 'FIRE ANCHOR LINE');
          if (G.input.pressed('action')) fireAnchorLine(p);
        } else {
          p.prompt('action', 'HATCH OVERRIDE');
          if (G.input.pressed('action')) { p.setState('override'); return; }
        }
      } else if (lineUp && !R.clipped && nearAnchorLine(p) < RF.CLIP_DIST) {
        p.prompt('action', 'CLIP ON');
        if (G.input.pressed('action')) { lineClipZ(p); R.clipped = p.flags.clipped = true; audio().sfx('zip'); p.toast('CLIPPED ON', '#7CFF7A', 1.4); }
      }
      if (!p.flags.hatchDone) p.ui.info.hatchDist = hd;
      if (!p.crawlAssist && Math.abs(mv.y) > 0.1) p.prompt2 = null, p.prompt('leanL', 'ALTERNATE ' + G.input.keyLabel('leanL') + ' / ' + G.input.keyLabel('leanR') + ' TO CRAWL');
      // animation
      const moving = R.moving > 0;
      if (R.gripping || gust.active > 0.1 || R.grabbed) p.a.setBase('gripBrace', { fade: 0.2 });
      else p.a.setBase('crawlProne', { fade: 0.25 });
      p.a.setLocomotion(moving ? 0.6 : 0, false);
      const base = p.a.current('base');
      if (base && base.clip && base.clip.name === 'crawlProne') base.speed = moving ? 1 : 0.0001;
    },
    frame(p, dt) { roofFrame(p, dt); }
  },

  // ------------------------------------------------ PEEK: slide down the curve on a tether and tag through a window
  peek: {
    enter(p, d) {
      const R = p.roof, pk = d.peek;
      p.peek = { pk, t: 0, theta0: R.theta, z0: R.z, h0: R.heading, tagged: false };
      pk.used = true; pk.sprite.visible = false;
      p.a.play('windowPeek', { mirror: pk.side > 0, fade: 0.2 });
      audio().sfx('zip', { gain: 0.6 }); audio().sfx('cloth');
      const al = G.world.airliner;
      const f = fuselage(pk.z), wth = (pk.side < 0 ? 1 : -1) * 1.38;
      G.rig.cine.pos.set(-Math.sin(wth) * (f.r + 0.8), CONFIG.cabin.WINDOW_Y + 0.25, pk.z + 0.35);
      G.rig.cine.look.set(pk.side * 0.4, 0.1, pk.z - 0.6);
      G.rig.cine.fov = 58; G.rig.cine.roll = 0;
      G.rig.setMode('cine', { space: al.group, blend: 0.6 });
      if (G.mode === 'solo') audio().say('roof_mercer_peek');
    },
    step(p, dt) {
      const pe = p.peek, R = p.roof, pk = pe.pk;
      pe.t += dt;
      const targetTheta = (pk.side < 0 ? 1 : -1) * RF.PEEK_SLIDE_DEG * DEG;
      const targetH = pk.side < 0 ? Math.PI / 2 : -Math.PI / 2;
      let k;
      if (pe.t < 0.6) k = smoothstep(0, 0.6, pe.t); else if (pe.t < 0.6 + RF.PEEK_TIME) k = 1; else k = 1 - smoothstep(0.6 + RF.PEEK_TIME, 1.2 + RF.PEEK_TIME, pe.t);
      R.theta = lerp(pe.theta0, targetTheta, k); R.z = lerp(pe.z0, pk.z, k); R.heading = lerp(pe.h0, targetH, Math.min(1, k * 1.5));
      R.update();
      if (!pe.tagged && pe.t > 0.6 + RF.PEEK_TIME * 0.5) { pe.tagged = true; tagThroughWindow(p, pk); }
      roofCommon(p, dt, events().gust);
      if (pe.t > 1.2 + RF.PEEK_TIME) { G.rig.setMode('follow', { space: G.world.airliner.group, blend: 0.5, dist: CAM.ROOF_DIST, up: CAM.ROOF_UP, bounds: null }); p.setState('roof', {}); }
    },
    frame(p, dt) { roofFrame(p, dt); }
  },

  // ------------------------------------------------ OVERRIDE: the hatch mini-game (and a gust always hits)
  override: {
    enter(p) {
      const tech = p.role === 'tech';
      p.ovr = { step: p.ovr && p.ovr.keep ? p.ovr.step : 0, need: tech ? RF.OVERRIDE_STEPS_TECH : RF.OVERRIDE_STEPS, angle: 0, speed: 3.0,
        zone: 0, width: 0.85, flash: 0, miss: 0, keep: true };
      newZone(p.ovr);
      events().forceGust(1.6);
      p.a.setBase('gripBrace', { fade: 0.2 });
      const F = fx();
      p.c.joints.handL.add(F.tablet);
      F.tablet.position.set(0.0, -0.09, -0.05); F.tablet.rotation.set(-1.2, 0, 0);
      F.tablet.visible = true;
      audio().sfx('beep');
      if (G.mode === 'solo') audio().say('roof_mercer_hatch');
      G.bus.emit('override:start', { id: p.id });
    },
    step(p, dt) {
      const o = p.ovr, R = p.roof, gust = events().gust;
      o.angle = (o.angle + o.speed * dt) % (Math.PI * 2);
      o.flash = Math.max(0, o.flash - dt); o.miss = Math.max(0, o.miss - dt);
      const ev = R.step({ move: { x: 0, y: 0 }, grip: G.input.held('run'), camYaw: G.rig.yaw }, { wind: airSpeed(), gust: { active: gust.active, slide: gust.slide, dur: gust.dur, side: gust.side }, crawlAssist: true }, dt);
      if (ev === 'fall') { p.goOut('fell'); return; }
      roofCommon(p, dt, gust);
      // a gust without GRIP slides you off the hatch: the override pauses
      if (R.slideV > 0.4) { p.toast('OVERRIDE INTERRUPTED', '#FF4D4D', 1.8); p.setState('roof', {}); return; }
      if (G.input.pressed('action')) {
        const d = Math.atan2(Math.sin(o.angle - o.zone), Math.cos(o.angle - o.zone));
        if (Math.abs(d) < o.width / 2) {
          o.step++; o.flash = 0.35; audio().sfx('beep'); audio().sfx('tap', { gain: 0.5 });
          if (o.step >= o.need) { completeOverride(p); return; }
          newZone(o); o.speed = 3.0 + o.step * 0.25;
        } else { o.miss = 0.4; o.speed = Math.min(5, o.speed * 1.1); audio().sfx('uiError'); }
      }
      if (G.input.pressed('pause') || G.input.pressed('moveB')) { p.setState('roof', {}); return; }
      p.prompt('action', 'TAP IN THE GREEN');
      if (gust.phase !== 'idle') p.prompt('run', 'GRIP!');
      p.ui.panel = 'override';
      p.ui.info.override = o;
    },
    frame(p, dt) { roofFrame(p, dt); },
    exit(p) { const F = fx(); if (F.tablet.parent) F.tablet.parent.remove(F.tablet); }
  },

  // ------------------------------------------------ ROPE (BREACH): slide 2.5 m into the crew rest, blend to first person
  rope: {
    enter(p) {
      const al = G.world.airliner;
      p.rope = { t: 0, done: false };
      p.setSpace(al.group);
      p.roof.clipped = false;
      p.a.stopAll(0.1);
      p.a.setBase(null); p.a.setLocomotion(0, false);
      p.a.play('ropeSlide', { fade: 0.1 });
      audio().sfx('hatchClunk', { gain: 0.9 }); audio().sfx('hiss');
      G.bus.emit('breach:start', { id: 'B0' });
      fx().hatch.visible = false;
      for (const pk of fx().peeks) pk.sprite.visible = false;   // drawn on top of everything: never from inside
      p.ropeY0 = roofY(al, AL.HATCH_Z) + 1.3;
      p.ropeY1 = CONFIG.cabin.CREW_REST_FLOOR;
    },
    step(p, dt) {
      const r = p.rope, al = G.world.airliner;
      r.t += dt;
      al.setHatch(clamp(r.t / 0.5, 0, 1));
      if (r.t > 0.35 && !r.blend) {
        r.blend = true;
        G.rig.target.set(0, p.ropeY0 + 0.4, AL.HATCH_Z);
        G.rig.setMode('first', { space: al.group, blend: CONFIG.roof.CAM_BLEND, yaw: 0, pitch: -20 * DEG, fov: G.settings.fov || CAM.FP_FOV });
        p.c.setLOD && p.c.setLOD(0);
      }
      // the cabin lights up below as the head drops through the hatch (exterior lights dim to their interior levels)
      if (r.t > 0.6 && !r.cabin) { r.cabin = true; G.world.cabin.setActive(true); }
      const k = smoothstep(0.1, RF.ROPE_TIME, r.t);
      p.ropePos = (p.ropePos || new THREE.Vector3()).set(0, lerp(p.ropeY0, p.ropeY1, k), AL.HATCH_Z);
      G.rig.target.set(0, p.ropePos.y + CONFIG.player.CROUCH_EYE, AL.HATCH_Z);
      // the wind cuts to a muffled hum as you drop inside
      const inside = smoothstep(0.4, 1.1, r.t);
      audio().setWind(lerp(85, 40, inside), inside > 0.5);
      if (r.t > 0.8 && !r.space) { r.space = true; audio().setSpace('cabin'); audio().loop('cabin', { gain: 0.8, murmur: 0.5 }); engineLoops(false); audio().musicMode('stealth'); events().gustsOn = false; }
      if (r.t >= RF.ROPE_TIME && !r.done) {
        r.done = true;
        al.setHatch(G.mode === 'solo' ? 0 : 1);   // online it stays open for the rest of the squad
        audio().sfx('footCarpet', { gain: 0.9 }); audio().sfx('gear');
        G.bus.emit('breach:end', { id: 'B0' });
        G.phases.breachDone(p);
      }
    },
    frame(p) {
      if (p.ropePos) placeUpright(p, p.ropePos, 0);
    }
  },

  // ------------------------------------------------ OUT: reserve parachute (or killed outside) until the next checkpoint
  out: {
    enter(p, d) {
      const F = fx(), reason = d.reason;
      p.out = { t: 0, reason };
      p.c.root.updateMatrixWorld(true);
      if (p.space !== G.world.scene) {
        // keep the world position when leaving the transport or the airliner
        p.chestWorld(p.body.pos);
        p.body.vel.set(0, 0, 0);
        if (p.space === G.world.airliner.group) p.body.vel.set(0, 2, 30);
      }
      p.setSpace(G.world.scene);
      p.line.reset(); p.hook.stow(); p.lineMesh.hide(); p.hookMesh.hide();
      F.arc.visible = false; F.target.visible = false;
      const killed = reason === 'ingested';
      p.c.root.visible = !killed;
      F.canopy.visible = !killed;
      p.out.canopy = !killed;
      p.out.vel = new THREE.Vector3(0, -6, P.AIR_SPEED); // the canopy goes with the air (falls back at 85 m/s)
      p.out.open = 0;
      p.a.stopAll(0.2); p.a.setBase(null); p.a.setLocomotion(0, false); p.a.setWeapon(null);
      if (!killed) { audio().sfx('reserveChute', { gain: 0.9 }); if (G.mode === 'solo') audio().say(reason === 'fell' || reason === 'ripped' ? 'roof_mercer_reserve' : 'tow_mercer_cut', {}); }
      // camera holds near the airliner and watches you fall away
      G.rig.cine.pos.copy(p.body.pos).add(_v.set(4, 3, -10));
      G.rig.cine.look.copy(p.body.pos); G.rig.cine.fov = 60; G.rig.cine.roll = 0;
      G.rig.setMode('cine', { space: null, blend: 0.4 });
      events().gustsOn = false;
      audio().loop('lineHum', { gain: 0 }); audio().loop('winch', { gain: 0 }); audio().loop('whistle', { gain: 0 });
      p.ui.panel = 'out';
      G.bus.emit('player:out', { id: p.id, reason });
    },
    step(p, dt) {
      const o = p.out;
      o.t += dt;
      o.open = Math.min(1, o.open + dt * 1.5);
      // drift with the air: forward speed bleeds to the air's, sink at 6 m/s under canopy
      const b = p.body;
      b.vel.lerp(o.vel, 1 - Math.exp(-dt * (o.canopy ? 2.5 : 0.6)));
      if (!o.canopy) b.vel.y -= 9.81 * dt;
      b.pos.addScaledVector(b.vel, dt);
      G.rig.cine.look.copy(b.pos);
      p.ui.panel = 'out';
      p.ui.info.outReason = o.reason;
      p.ui.info.outT = o.t;
      if (o.t > 4.2 && !o.done) { o.done = true; G.phases.onPlayerOut(p); }
    },
    frame(p) {
      const F = fx(), b = p.body, o = p.out;
      if (o.canopy) {
        F.canopy.position.copy(b.pos).add(_v.set(0, -0.4, 0));
        F.canopy.scale.setScalar(0.25 + o.open * 0.75);
        F.canopy.rotation.set(-0.35, 0, Math.sin(o.t * 1.3) * 0.08);
        _q.setFromEuler(_e.set(-0.15, Math.PI, Math.sin(o.t * 1.3) * 0.08));
        p.c.root.quaternion.copy(_q);
        p.c.root.position.copy(b.pos).add(_v.set(0, -1.4, 0));
      } else {
        p.c.root.position.copy(b.pos);
      }
    },
    exit() { fx().canopy.visible = false; }
  }
});

// ---------------------------------------------------------------- roof helpers
function roofCommon(p, dt, gust) {
  const R = p.roof;
  if (gust.phase === 'warn') {
    p.warn('GUST — ' + G.input.keyLabel('run') + ' GRIP', 2);
    p.prompt('run', 'GRIP');
    if (G.mode === 'solo' && G.time - (p.roofGustVoice || -99) > 20) { p.roofGustVoice = G.time; audio().say('roof_mercer_gust'); }
  }
  if (gust.active > 0 && !R.gripping && !R.grabbed && R.slideV > 0.2) p.warn('SLIDING!', 3);
  if (Math.abs(R.theta) > (RF.MAX_ANGLE_DEG - 14) * DEG && !R.clipped && p.state === 'roof') p.warn('EDGE — MOVE TO THE CENTRE', 2);
  audio().setWind(airSpeed() * 0.92);
  engineLoops(true);
  p.ui.panel = p.ui.panel || 'roof';
  Object.assign(p.ui.info, { wind: airSpeed(), gust: gust.active, gripping: R.gripping, clipped: R.clipped, z: R.z });
  G.rig.target.copy(R.local);
  G.rig.heading = R.heading; G.rig.moving = R.moving > 0;
  if (G.render && G.render.lens.streak) G.render.lens.streak.value = G.settings.speedStreaks === false ? 0 : 0.25 + gust.active * 0.5 + gust.warn * 0.3;
}
function roofFrame(p, dt) {
  const R = p.roof;
  placeBody(p, R.local, R.quat);
  if (G.world.env) { G.world.airliner.toWorld(R.local, _v); G.world.env.setShadowTarget(_v); }
  const F = fx();
  if (p.flags.anchorLineFired || G.mission.anchorLine) F.anchorLine.update(F.anchorLineA, F.anchorLineB, 0.4, 0, dt);
  F.hatch.material.opacity = 0.6 + 0.4 * Math.sin(G.realTime * 4);
}
function nearAnchorLine(p) {
  const F = fx(), R = p.roof;
  const za = Math.min(F.anchorLineA.z, F.anchorLineB.z), zb = Math.max(F.anchorLineA.z, F.anchorLineB.z);
  const z = clamp(R.z, za, zb);
  return Math.hypot(R.z - z, R.theta * R.radius());
}
function fireAnchorLine(p) {
  const F = fx(), al = G.world.airliner;
  p.flags.anchorLineFired = true;
  const from = p.clampAt ? p.clampAt.z : 16;
  F.anchorLineA.set(0, roofY(al, AL.HATCH_Z) + 0.06, AL.HATCH_Z + 0.4);
  const zEnd = clamp(from, -20, 22);
  F.anchorLineB.set(0, roofY(al, zEnd) + 0.06, Math.abs(zEnd - F.anchorLineA.z) < 3 ? Math.min(22, F.anchorLineA.z + 7) : zEnd);
  lineClipZ(p);
  G.mission.anchorLine = { a: F.anchorLineA.clone(), b: F.anchorLineB.clone(), by: p.id };
  p.roof.clipped = p.flags.clipped = true;
  audio().sfx('grappleLaunch', { gain: 0.7 }); audio().sfx('anchorLock', { gain: 0.7 });
  p.toast('ANCHOR LINE SET — CLIPPED ON', '#FFB547', 2);
  G.bus.emit('anchorLine', { id: p.id, a: F.anchorLineA.clone(), b: F.anchorLineB.clone() });
}
/** Clipped on, you can crawl only as far as the line runs (with a metre of slack either end). */
function lineClipZ(p) {
  const F = fx();
  p.roof.clipZ = [Math.min(F.anchorLineA.z, F.anchorLineB.z) - 1, Math.max(F.anchorLineA.z, F.anchorLineB.z) + 1];
}
/** Online: a teammate's anchor line, fired on their screen. Anyone on the roof can clip on to it. */
export function setAnchorLine(a, b, by) {
  const F = fx();
  F.anchorLineA.copy(a); F.anchorLineB.copy(b);
  G.mission.anchorLine = { a: a.clone(), b: b.clone(), by };
  const p = G.local;
  if (p && (p.state === 'roof' || p.state === 'peek' || p.state === 'override') && G.hud) G.hud.toast('ANCHOR LINE SET — CLIP ON', '#FFB547', 2);
}
function newZone(o) { o.zone = Math.random() * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(o.zone - o.angle), Math.cos(o.zone - o.angle))) < 1.2) o.zone += Math.PI; }
function completeOverride(p) {
  p.flags.hatchDone = true;
  p.ovr = null;
  audio().sfx('alarmChime', { gain: 0.3 });
  p.toast('HATCH OPEN', '#7CFF7A', 1.6);
  if (G.mode === 'solo') audio().say('hatch_mercer_02');
  G.bus.emit('override:done', { id: p.id });
  p.setState('rope');
}
function tagThroughWindow(p, pk) {
  const now = G.time;
  let n = 0;
  for (const h of G.hijackers) {
    if (!h.alive || !h.pos) continue;
    if (h.pos.z >= pk.reveal[0] && h.pos.z <= pk.reveal[1]) { G.mission.tags.set(h.id, { until: now + RF.TAG_TIME, by: p.id, source: 'peek' }); n++; }
  }
  audio().sfx('beep');
  p.toast(n ? n + (n === 1 ? ' HOSTILE TAGGED' : ' HOSTILES TAGGED') : 'NO HOSTILES IN VIEW', n ? '#FF4D4D' : '#56D8FF', 2.2);
  G.bus.emit('tag', { source: 'peek', count: n, id: p.id });
}

// ---------------------------------------------------------------- shared
function footsteps(p, speed, dt, sound) {
  if (speed < 0.2) return;
  const prev = p.footPhase || 0;
  p.footPhase = prev + speed * dt / (speed > 2.5 ? 1.2 : 0.75);
  if (Math.floor(prev) !== Math.floor(p.footPhase)) { audio().sfx(sound, { gain: speed > 2.5 ? 0.8 : 0.5, rate: 0.9 + Math.random() * 0.2 }); if (Math.random() < 0.4) audio().sfx('gear', { gain: 0.4 }); }
}
/** Hitting the airliner while flying or towed: tail surfaces hurt (15), anything else on the swing is a rough catch (10, stun). */
function surfaceHit(p, hit, towed) {
  if (p.hitCooldown && G.time < p.hitCooldown) return;
  p.hitCooldown = G.time + 0.8;
  const tail = hit.part === 'fin' || hit.part === 'tailplane';
  const dmg = tail ? CONFIG.hazards.TAIL_DAMAGE : GR.ROUGH_DAMAGE;
  audio().sfx('metal', { pos: p.body.pos, gain: 0.9 }); audio().sfx('punch', { pos: p.body.pos });
  p.stun = GR.ROUGH_STUN;
  p.body.tumble = Math.max(p.body.tumble, 0.8);
  p.a.hit(1, Math.random() - 0.5, 1);
  if (towed) { p.catch.contacts++; if (tail) audio().say('tow_mercer_fin'); }
  p.damage(dmg, { reason: 'impact', part: hit.part });
}
function gradeCatch(p) {
  const c = p.catch;
  const clean = c.firstShotHit && c.contacts === 0 && !c.slipped;
  c.grade = clean ? 'clean' : 'rough';
  const pts = clean ? SC.cleanCatch : SC.roughCatch;
  G.bus.emit('catch', { id: p.id, grade: c.grade, points: pts, bullseye: c.firstShotHit && c.firstHookDist >= 50 });
  if (G.hud) G.hud.banner(clean ? 'CLEAN CATCH' : 'ROUGH CATCH', '+' + pts, clean ? '#7CFF7A' : '#FFB547');
  if (G.mode === 'solo') audio().say(clean ? 'tow_mercer_clean' : 'tow_mercer_rough');
}
