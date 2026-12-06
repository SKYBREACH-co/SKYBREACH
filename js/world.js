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
import { Audio } from './audio.js';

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

  progress(0.4, 'Building the transport…');
  const transport = buildTransport();
  render.scene.add(transport.group);
  G.world.transport = transport;
  await yieldFrame();

  // Core per-step and per-frame plumbing.
  addSystem({
    step(dt) {
      if (input.pressed('debug')) toggleFps();
      G.rig.step(dt);
      airliner.update(dt);
      transport.update(dt);
      env.update(dt, G.rig.camera.position);
    },
    pausedStep() { if (input.pressed('debug')) toggleFps(); },
    frame(realDt) {
      G.rig.frame(realDt);
      render.render(realDt);
      Audio.update(realDt, G.rig.camera);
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
  }
  progress(0.95, 'Finishing…');
  await yieldFrame();
}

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
