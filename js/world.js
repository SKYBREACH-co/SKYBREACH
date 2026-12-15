// World assembly: builds every system in order with loading progress, then hands over to the menus.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG, QUALITY } from './config.js';
import { addSystem, toggleFps } from './main.js';
import { yieldFrame } from './utils.js';
import { initInput } from './input.js';
import { Renderer, autoQuality } from './render.js';
import { CabinLight } from './models/cabinlight.js';
import { CameraRig } from './camera.js';
import { TouchControls } from './ui/touch.js';
import { buildEnvironment } from './models/environment.js';
import { buildAirliner } from './models/airliner.js';
import { buildTransport } from './models/transport.js';
import { buildCabin, ATTENDANTS } from './models/cabin.js';
import { COCKPIT } from './models/cockpit.js';
import { Audio } from './audio.js';
import { PhaseMachine } from './mission/phases.js';
import { HUD } from './ui/hud.js';
import { Menus, applyAllSettings } from './ui/menus.js';
import { CommsWheel, wireComms } from './ui/comms.js';
import { Mercer, Attendant, Pilot } from './entities/crew.js';
import { Cinematics } from './cinematics.js';
import './entities/exterior.js';
import { installInteriorRestarters } from './entities/interior.js';
import { Effects } from './effects.js';
import { Gore } from './gore.js';
import { Combat } from './combat.js';
import { Hijacker } from './entities/hijacker.js';
import { Ragdoll } from './anim/ragdoll.js';
import { ANIM_LOD } from './anim/animator.js';
import { PassengerSystem } from './entities/passengers.js';
import { HijackerBrain, AIShared } from './ai/brain.js';
import { initPerception, refreshOps } from './ai/perception.js';
import { Scoring } from './mission/scoring.js';
import { Director } from './mission/objectives.js';
import { loadSoldier } from './models/soldier.js';
import { Online } from './mission/online.js';
import { Drones } from './entities/drone.js';
import { Recorder, Replay } from './replay.js';
import { SmokeTrails } from './entities/smoke.js';
import { MISSIONS, switchMission } from './missions/index.js';

const $ = (id) => document.getElementById(id);
export const params = new URLSearchParams(location.search);

export async function buildWorld(progress) {
  progress(0.05, 'Preparing systems…');
  const input = initInput();
  G.audio = Audio;
  // Audio must start inside the first user gesture (iPad Safari): the splash tap or key press.
  G.bus.on('splash:done', () => Audio.init());
  G.touch = new TouchControls($('touch'));
  await yieldFrame();

  progress(0.1, 'Starting renderer…');
  const render = new Renderer().init($('game'));
  G.render = render;
  let q = G.settings.quality;
  if (!q || q === 'auto') q = autoQuality(render.r);
  render.setQuality(q);
  G.world.scene = render.scene;
  G.world.vmScene = render.vmScene;
  G.rig = new CameraRig(render.camera);
  await yieldFrame();

  progress(0.15, 'Kitting out the squad…');
  await loadSoldier();

  // Everything from here to the shared HUD and menus is Mission 1's: its bus listeners only hear Operation Nightjar.
  G.bus.scope = 'nightjar';
  progress(0.2, 'Painting the night sky…');
  G.weather = G.settings.weather || 'clear';
  const env = buildEnvironment(G.quality, G.weather);
  render.scene.add(env.group);
  G.world.env = env;
  // the exterior is lit by its own sky: night above, the moonlit cloud deck below
  env.bakeEnv(render.r);
  render.scene.environment = env.envMap;
  render.preRender.push((r, cam) => { if (G.missionId === 'nightjar') env.deck.prerender(r, cam); });
  await yieldFrame();

  progress(0.3, 'Building aircraft…');
  const airliner = buildAirliner(G.quality);
  render.scene.add(airliner.group);
  G.world.airliner = airliner;
  airliner.setHaze(G.qualityCfg.fx >= 2);
  await yieldFrame();

  progress(0.35, 'Fitting out the cabin…');
  const cabin = buildCabin(airliner);
  airliner.interior.add(cabin.group);
  G.world.cabin = cabin;
  G.world.cockpit = cabin.cockpit;
  // combat effects, gore and the first-person fight (lights exist before the shader warm-up)
  const fx = new Effects(airliner, cabin);
  G.fx = fx; G.world.fx = fx;
  G.gore = new Gore(airliner, cabin, fx);
  await yieldFrame();

  progress(0.4, 'Building the transport…');
  const transport = buildTransport();
  render.scene.add(transport.group);
  G.world.transport = transport;
  await yieldFrame();

  progress(0.6, 'Briefing the crew…');
  G.world.mercer = new Mercer(transport);
  G.world.cine = new Cinematics();
  G.bus.scope = null;
  // shared by every mission: the HUD, the menus, the comms wheel and the first-person fight
  G.hud = new HUD($('hud'));
  G.menus = new Menus($('menus'));
  G.comms = new CommsWheel($('app'));
  wireComms();
  applyAllSettings();
  G.combat = new Combat(render);
  G.bus.scope = 'nightjar';
  G.bus.on('quality:change', (name) => { env.setQuality(name); cabin.setQuality(QUALITY[name] || G.qualityCfg); });
  G.phases = new PhaseMachine();
  installInteriorRestarters();
  // the people on board, the AI's shared data, scoring and the mission director
  G.passengers = new PassengerSystem(cabin);
  G.crew = ATTENDANTS.map((d, i) => new Attendant(i, d));
  G.crew.push(new Pilot(COCKPIT.SEATS[0]));
  initPerception();
  AIShared.init(cabin);
  G.scoring = new Scoring();
  const director = new Director();
  Online.init();
  Drones.init();
  Recorder.init();
  Replay.init();
  SmokeTrails.init();
  G.bus.on('mission:reset', () => {
    for (const h of G.hijackers) h.dispose();
    G.hijackers.length = 0;
    Ragdoll.clear();
    fx.clear(); G.gore.clear();
  });
  G.bus.scope = null;
  // Mission 1 is the mission the game boots into; its occupants of G are saved for when it comes back.
  MISSIONS.nightjar.captureOccupants(G);
  G.missionId = 'nightjar';
  G.activeMission = MISSIONS.nightjar;
  MISSIONS.nightjar.ready = true;
  await yieldFrame();

  // Systems run in this order every fixed step and every frame: the world, then gameplay, then the camera and render.
  const m1 = () => G.missionId === 'nightjar';
  addSystem({
    step(dt) {
      if (input.pressed('debug')) toggleFps();
      G.rig.step(dt);
      if (!m1()) return;
      airliner.update(dt);
      transport.update(dt);
      env.update(dt, G.rig.camera.position);
      if (cabin.active) {
        airliner.toLocal(G.rig.camera.position, _camL);
        G.rig.camera.getWorldDirection(_fwdW);
        airliner.dirToLocal(_fwdW, _fwdL);
        cabin.update(dt, _camL, _fwdL);
      }
    },
    pausedStep() { if (input.pressed('debug')) toggleFps(); }
  });
  // menus and the comms wheel read their keys before gameplay does
  addSystem({
    step() { G.menus.step(); G.comms.step(); },
    pausedStep() { G.menus.pausedStep(); },
    frame(realDt) { G.menus.frame(realDt); }
  });
  // online: the other operators and the host's hijackers move first, so the AI and the HUD see this step's positions
  addSystem({
    step(dt) { if (G.online && G.online.step) G.online.step(dt); },
    frame(realDt) { if (G.online && G.online.frame) G.online.frame(realDt); }
  });
  addSystem({
    step(dt) {
      if (!m1()) return;
      G.phases.step(dt);
      const p = G.local;
      if (p) { p.step(dt); p.a.update(dt); }
      G.world.mercer.step(dt);
      // the cabin's people only live while the cabin is drawn (and stop under the MISSION FAILED panel)
      if ((cabin.active || Online.cabinLive()) && !director.frozen) {
        refreshOps(dt);
        for (const h of G.hijackers) h.step(dt);
        G.passengers.step(dt);
        for (const c of G.crew) c.step(dt);
        Drones.step(dt);
      }
      director.step(dt);
      SmokeTrails.step(dt);
      Ragdoll.update(dt);
      fx.update(dt);
      G.gore.update(dt);
    },
    frame(realDt) {
      if (!m1()) return;
      // Director Mode poses everything itself; only the flashes and smoke it fires carry on here
      if (G.replay) { fx.frame(); return; }
      const p = G.local;
      if (p) p.frame(realDt);
      G.combat.frame(realDt);
      Drones.frame();
      SmokeTrails.frame();
      director.frame(realDt);
      fx.frame();
    }
  });
  addSystem({
    step(dt) { if (m1()) G.world.cine.step(dt); },
    frame(realDt) { if (m1() && !G.replay) G.world.cine.frame(realDt); }
  });
  // every other mission runs its world, its phases and its people in its own step and frame
  addSystem({
    step(dt) { const m = G.activeMission; if (m && m !== MISSIONS.nightjar && m.step) m.step(G, dt); },
    frame(realDt) { const m = G.activeMission; if (m && m !== MISSIONS.nightjar && m.frame) m.frame(G, realDt); },
    pausedStep(realDt) { const m = G.activeMission; if (m && m !== MISSIONS.nightjar && m.pausedStep) m.pausedStep(G, realDt); }
  });
  // the replay: the recorder samples the posed world before it is drawn; Director Mode and photo mode take over the view
  addSystem({
    pausedStep(realDt) { Replay.pausedStep(realDt); },
    frame(realDt) { if (G.replay) Replay.frame(realDt); else if (m1()) Recorder.frame(); }
  });
  addSystem({
    frame(realDt) {
      G.rig.frame(realDt);
      render.render(realDt);
      // next step's animation detail: half-rate posing beyond 14 m (24 m on High and Ultra)
      ANIM_LOD.cam.setFromMatrixPosition(render.camera.matrixWorld);
      ANIM_LOD.far2 = ((G.qualityCfg && G.qualityCfg.rigLod) >= 2 ? 24 : 14) ** 2;
      Audio.update(realDt, G.rig.camera);
      if (!G.replay) G.hud.update(realDt);
    }
  });

  if (params.get('debug') === 'anim') {
    const { startAnimPreview } = await import('./anim/preview.js');
    await startAnimPreview(params);
    G.rig.setMode('debug');
    const p = (params.get('pos') || '0,1.9,-6.2').split(',').map(Number);
    G.rig.localPos.set(p[0], p[1], p[2]);
    const l = (params.get('look') || '180,-8').split(',').map(Number);
    G.rig.yaw = l[0] * Math.PI / 180; G.rig.pitch = l[1] * Math.PI / 180;
  } else if (params.get('debug') === 'audio') {
    const { soundBoard } = await import('./audio.js');
    G.bus.on('splash:done', () => soundBoard());
    G.rig.setMode('orbit');
  } else if (params.get('debug') === 'fly') {
    const flyCam = () => {
      G.rig.setMode('debug', { space: null });
      const p = (params.get('pos') || '0,20,60').split(',').map(Number);
      G.rig.localPos.set(p[0], p[1], p[2]);
      if (params.get('look')) { const l = params.get('look').split(',').map(Number); G.rig.yaw = l[0] * Math.PI / 180; G.rig.pitch = l[1] * Math.PI / 180; }
    };
    flyCam();
    if (params.get('ramp')) { transport.setRamp(+params.get('ramp')); transport.setDoor(+params.get('ramp')); }
    // ?mission=highwire&debug=fly: the flight camera round another mission's world
    const mid = params.get('mission');
    if (mid && mid !== 'nightjar') G.bus.on('splash:done', async () => { await switchMission(mid); flyCam(); });
  } else {
    G.rig.setMode('orbit');
    G.rig.target.set(0, 0, 0);
    // After the splash: the title menu. For testing, ?solo goes straight into a solo mission and ?phase= jumps ahead.
    G.bus.on('splash:done', async () => {
      // ?mission=highwire: load another mission first (then ?solo or ?phase= start it, as for Mission 1)
      const mid = params.get('mission');
      if (mid && mid !== 'nightjar' && MISSIONS[mid]) {
        await switchMission(mid);
        if (params.has('solo') || params.has('phase')) {
          G.phases.startSolo({ difficulty: params.get('difficulty') || undefined, seed: params.get('seed') ? +params.get('seed') : undefined });
          const ph = params.get('phase');
          if (ph && G.phases.devJump) G.phases.devJump(ph.toUpperCase());
          return;
        }
        G.audio.musicMode('menu');
        G.menus.open('title');
        return;
      }
      if (params.has('solo') || params.has('phase')) {
        G.phases.startSolo({ difficulty: params.get('difficulty') || undefined, seed: params.get('seed') ? +params.get('seed') : undefined });
        const ph = params.get('phase');
        if (ph) devJump(ph.toUpperCase());
        return;
      }
      G.audio.musicMode('menu');
      G.menus.open('title');
    });
  }
  // Each lighting set (the cabin, the transport's lit bay, the open sky) needs its own shader variants: compile all three
  // now, so stepping into the cabin or leaving the bay never stalls on shader builds. The briefing's props (the cockpit
  // cast) are built first so their shaders are among them.
  progress(0.9, 'Warming up shaders…');
  G.world.cine.ensureProps();
  render.warmLighting = () => {
    // compiled as drawn: into the composer's (linear, untone-mapped) target, not for the screen, or none would match
    const warm = () => { render.warmScene(render.scene, render.camera); render.warmScene(render.vmScene, render.vmCamera); };
    if (cabin.active) { warm(); return; }   // mid-mission: only the set in use
    const lit = !!transport.state.bayLit;
    cabin.setActive(true); warm();
    cabin.setActive(false);
    transport.setBayLit(!lit); warm();
    transport.setBayLit(lit); warm();
  };
  render.warmLighting();
  // the cabin's reflections for every lighting mode, so the alarm never stops the game to build one
  for (const mode of Object.keys(CONFIG.cabin.MODES)) CabinLight.envFor(render.r, mode);
  // and the first-person weapon's, for every mode either mission lights it in
  G.combat.vm.warmEnvs();
  // a new mission builds its people (and their materials): compile them for every lighting set before play starts
  G.bus.withScope('nightjar', () => {
    G.bus.on('mission:reset', () => render.warmLighting());
    G.bus.on('mission:setup', () => render.warmLighting());
  });
  progress(0.95, 'Finishing…');
  await yieldFrame();
}
const _camL = new THREE.Vector3(), _fwdW = new THREE.Vector3(), _fwdL = new THREE.Vector3();

/** Test shortcuts: ?phase=RAMP | FREEFALL | TOW | TRAVERSE | HATCH | CABIN (crew rest) | BUSINESS | COCKPIT | RECOVERY | DEBRIEF */
function devJump(ph) {
  const p = G.local, tr = G.world.transport, al = G.world.airliner;
  if (ph === 'LOBBY') return;
  G.phases.greenLight();
  if (ph === 'RAMP') return;
  if (ph === 'CABIN' || ph === 'BUSINESS') {
    G.phases.go('INTERIOR');
    G.mission.hatchOpen = true; al.setHatch(1);
    G.phases.checkpoint(ph === 'CABIN' ? 'crewRest' : 'business', true);
    G.phases.restarters[ph === 'CABIN' ? 'crewRest' : 'business'](p);
    if (ph === 'BUSINESS') {
      // as if the squad had fought its way here: the zones aft of Business are clear, and the restart rules apply
      for (let i = G.hijackers.length - 1; i >= 0; i--) {
        const h = G.hijackers[i];
        if (h.kind !== 'voss' && h.zone !== 'business' && h.zone !== 'fwdGalley') { G.mission.zonesCleared.add(h.zone); h.dispose(); G.hijackers.splice(i, 1); }
      }
      G.director.takeSnapshot('business');
      G.director.restore('business');
    }
    // ?spawn=N puts N test hijackers in the aisles ahead (combat and gore testing)
    const n = +params.get('spawn') || 0;
    if (n) for (const h of G.hijackers.splice(0)) h.dispose();
    for (let i = 0; i < n; i++) devSpawn(i % 2 ? 0.99 : -0.99, p.cc.pos.z - 4 - i * 2.2, Math.random() < 0.5 ? 0 : Math.PI, { brain: params.get('brain') !== '0' });
    return;
  }
  // the flight deck: everyone but Voss gone, standing at the door (COCKPIT), in the dive (RECOVERY) or at the end (DEBRIEF)
  if (ph === 'COCKPIT' || ph === 'RECOVERY' || ph === 'DEBRIEF') {
    G.phases.go('INTERIOR');
    G.mission.hatchOpen = true; al.setHatch(1);
    G.phases.checkpoint('business', true);
    G.phases.restarters.business(p);
    for (let i = G.hijackers.length - 1; i >= 0; i--) if (G.hijackers[i].kind !== 'voss') { G.hijackers[i].dispose(); G.hijackers.splice(i, 1); }
    G.director.takeSnapshot('business');
    const FY = CONFIG.cabin.FLOOR_Y;
    if (ph === 'COCKPIT') { p.setState('interior', { pos: new THREE.Vector3(0, FY, -26.9), yaw: 0, deck: 'main' }); return; }
    G.mission.doorCut = true; G.world.cabin.setCockpitDoor(1);
    p.setState('interior', { pos: new THREE.Vector3(0.25, FY, -28.5), yaw: 0, deck: 'main' });
    const v = G.director.voss;
    if (v) { G.hijackers.splice(G.hijackers.indexOf(v), 1); v.dispose(); }
    const pilot = G.crew.find((c) => c.role === 'pilot');
    pilot.state = 'hostage'; pilot.releaseHostage();
    G.mission.vossDown = false;
    G.director.onVossDown();
    if (ph === 'DEBRIEF') G.phases.after(1, () => { G.director.dive.reset(); G.mission.recoveredIn = 8; G.mission.endedAt = G.time; G.director.debrief(); });
    return;
  }
  if (ph === 'FREEFALL') { p.walker.pos.set(0, 0, CONFIG.transport.EXIT_Z + 0.1); p.setState('freefall', { fromRamp: true }); return; }
  if (ph === 'TOW') {
    // falling just behind and above the tail with a hook already in the roof
    p.setState('freefall', {});
    p.body.pos.set(0, 22, 55); p.body.vel.set(0, -8, 40);
    const h = p.hook;
    h.state = 'locked'; h.grip = 'vacuum'; h.part = 'fuselage';
    h.local.set(0, al.colliders.fuselage(4).cy + al.colliders.fuselage(4).r, 4); h.normal.set(0, 1, 0);
    al.toWorld(h.local, h.pos);
    p.catch.hooksFired = 1; p.catch.firstShotHit = true; p.heads = 2;
    p.setState('tow');
    return;
  }
  if (ph === 'TRAVERSE' || ph === 'HATCH') {
    p.catch.hooksFired = 1; p.catch.firstShotHit = true; p.heads = 2;
    p.body.pos.set(0, 4, 2);
    p.setState('roof', { fromTow: true });
    if (ph === 'HATCH') { p.roof.placeAt(new THREE.Vector3(0, 3, CONFIG.airliner.HATCH_Z + 1.2)); }
  }
}

/** Dev: a hijacker guarding (x, z) facing yaw; opts.brain === false leaves him a static target. */
let devN = 0;
export function devSpawn(x, z, yaw = 0, opts = {}) {
  // test hijackers get their own ids (the mission's are h1..h8 and voss)
  const h = new Hijacker(Object.assign({ id: 'dev' + (++devN), pos: new THREE.Vector3(x, CONFIG.cabin.FLOOR_Y, z), yaw, seed: (Math.random() * 1e6) | 0 }, opts));
  if (opts.brain === false) { h.a.setBase(null); h.a.play('aimShoot', { loop: true }); }
  else { h.brain = new HijackerBrain(h, { kind: 'guard', home: h.pos, yaw }); h.zone = G.world.cabin.zoneAt(h.pos); }
  G.hijackers.push(h);
  return h;
}
if (params.has('dev')) G.dev = { spawn: devSpawn, Hijacker, Recorder, Replay };

export function showSplash() {
  const splash = $('splash');
  splash.classList.remove('hidden');
  const go = (e) => {
    if (e && e.code === 'Backquote') return;
    // the key that dismisses the splash is used up here: it must not reach the game as a press (Space would fire)
    if (e && e.type === 'keydown') { e.preventDefault(); e.stopImmediatePropagation(); }
    window.removeEventListener('keydown', go, true);
    splash.removeEventListener('pointerdown', go);
    splash.classList.add('hidden');
    if (e && e.type === 'pointerdown' && e.pointerType === 'touch') G.input.setMode('touch');
    // full screen (and the audio, in audio.js) need a gesture: on a touch screen that is the end of the tap
    if (e && e.type === 'pointerdown' && e.pointerType !== 'mouse') window.addEventListener('pointerup', requestFullscreen, { once: true, capture: true });
    else requestFullscreen();
    G.bus.emit('splash:done');
  };
  window.addEventListener('keydown', go, true);
  splash.addEventListener('pointerdown', go);
}

export function requestFullscreen() {
  const d = document.documentElement;
  const fn = d.requestFullscreen || d.webkitRequestFullscreen;
  if (fn && !document.fullscreenElement && !document.webkitFullscreenElement) {
    try { const p = fn.call(d, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not supported */ }
  }
}

export { THREE, CONFIG };
