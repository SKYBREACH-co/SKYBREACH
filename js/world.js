// World assembly: builds every system in order with loading progress, then hands over to the menus.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';
import { addSystem, toggleFps } from './main.js';
import { yieldFrame } from './utils.js';
import { initInput } from './input.js';
import { Renderer } from './render.js';
import { CameraRig } from './camera.js';
import { TouchControls } from './ui/touch.js';
import { buildEnvironment } from './models/environment.js';
import { buildAirliner } from './models/airliner.js';
import { buildTransport } from './models/transport.js';
import { buildCabin } from './models/cabin.js';
import { Audio } from './audio.js';
import { PhaseMachine } from './mission/phases.js';
import { HUD } from './ui/hud.js';
import { Mercer } from './entities/crew.js';
import { Cinematics } from './cinematics.js';
import './entities/exterior.js';
import { installInteriorRestarters } from './entities/interior.js';
import { Effects } from './effects.js';
import { Gore } from './gore.js';
import { Combat } from './combat.js';
import { Hijacker } from './entities/hijacker.js';
import { Ragdoll } from './anim/ragdoll.js';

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
  if (!q || q === 'auto') q = G.isIPad ? 'medium' : 'high';
  render.setQuality(q);
  G.world.scene = render.scene;
  G.world.vmScene = render.vmScene;
  G.rig = new CameraRig(render.camera);
  await yieldFrame();

  progress(0.2, 'Painting the night sky…');
  G.weather = G.settings.weather || 'clear';
  const env = buildEnvironment(G.quality, G.weather);
  render.scene.add(env.group);
  G.world.env = env;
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
  G.hud = new HUD($('hud'));
  G.phases = new PhaseMachine();
  G.combat = new Combat(render);
  installInteriorRestarters();
  G.bus.on('mission:reset', () => {
    for (const h of G.hijackers) h.dispose();
    G.hijackers.length = 0;
    Ragdoll.clear();
    fx.clear(); G.gore.clear();
  });
  await yieldFrame();

  // Systems run in this order every fixed step and every frame: the world, then gameplay, then the camera and render.
  addSystem({
    step(dt) {
      if (input.pressed('debug')) toggleFps();
      G.rig.step(dt);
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
  addSystem({
    step(dt) {
      G.phases.step(dt);
      const p = G.local;
      if (p) { p.step(dt); p.a.update(dt); }
      G.world.mercer.step(dt);
      for (const h of G.hijackers) h.step(dt);
      Ragdoll.update(dt);
      fx.update(dt);
      G.gore.update(dt);
    },
    frame(realDt) {
      const p = G.local;
      if (p) p.frame(realDt);
      G.combat.frame(realDt);
      fx.frame();
    }
  });
  addSystem({
    step(dt) { G.world.cine.step(dt); },
    frame(realDt) { G.world.cine.frame(realDt); }
  });
  addSystem({
    frame(realDt) {
      G.rig.frame(realDt);
      render.render(realDt);
      Audio.update(realDt, G.rig.camera);
      G.hud.update(realDt);
    }
  });

  if (params.get('debug') === 'anim') {
    const { startAnimPreview } = await import('./anim/preview.js');
    startAnimPreview(params);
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
    G.rig.setMode('debug');
    const p = (params.get('pos') || '0,20,60').split(',').map(Number);
    G.rig.localPos.set(p[0], p[1], p[2]);
    if (params.get('look')) { const l = params.get('look').split(',').map(Number); G.rig.yaw = l[0] * Math.PI / 180; G.rig.pitch = l[1] * Math.PI / 180; }
    if (params.get('ramp')) { transport.setRamp(+params.get('ramp')); transport.setDoor(+params.get('ramp')); }
  } else {
    G.rig.setMode('orbit');
    G.rig.target.set(0, 0, 0);
    // Until the title menu exists the splash goes straight into a solo mission; ?phase= jumps ahead for testing.
    G.bus.on('splash:done', () => {
      G.phases.startSolo({ difficulty: params.get('difficulty') || undefined, seed: params.get('seed') ? +params.get('seed') : undefined });
      const ph = params.get('phase');
      if (ph) devJump(ph.toUpperCase());
    });
  }
  // Compile the interior lighting setup now, so the first step into the cabin doesn't stall on shader builds.
  progress(0.9, 'Warming up shaders…');
  cabin.setActive(true);
  render.r.compile(render.scene, render.camera);
  cabin.setActive(false);
  render.r.compile(render.scene, render.camera);
  progress(0.95, 'Finishing…');
  await yieldFrame();
}
const _camL = new THREE.Vector3(), _fwdW = new THREE.Vector3(), _fwdL = new THREE.Vector3();

/** Test shortcuts: ?phase=RAMP | FREEFALL | TOW | TRAVERSE | HATCH | CABIN (crew rest) | BUSINESS */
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
    // ?spawn=N puts N test hijackers in the aisles ahead (combat and gore testing)
    const n = +params.get('spawn') || 0;
    for (let i = 0; i < n; i++) devSpawn(i % 2 ? 0.99 : -0.99, p.cc.pos.z - 4 - i * 2.2, Math.random() < 0.5 ? 0 : Math.PI);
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

/** Dev: a hijacker standing at (x, z) in the cabin facing yaw (no brain until the AI milestone). */
export function devSpawn(x, z, yaw = 0, opts = {}) {
  const h = new Hijacker(Object.assign({ pos: new THREE.Vector3(x, CONFIG.cabin.FLOOR_Y, z), yaw, seed: (Math.random() * 1e6) | 0 }, opts));
  h.a.setBase(null); h.a.play('aimShoot', { loop: true });
  G.hijackers.push(h);
  return h;
}
if (params.has('dev')) G.dev = { spawn: devSpawn, Hijacker };

export function showSplash() {
  const splash = $('splash');
  splash.classList.remove('hidden');
  const go = (e) => {
    if (e && e.code === 'Backquote') return;
    window.removeEventListener('keydown', go, true);
    splash.removeEventListener('pointerdown', go);
    splash.classList.add('hidden');
    if (e && e.type === 'pointerdown' && e.pointerType === 'touch') G.input.setMode('touch');
    requestFullscreen();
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
