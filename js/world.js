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

const $ = (id) => document.getElementById(id);
export const params = new URLSearchParams(location.search);

export async function buildWorld(progress) {
  progress(0.05, 'Preparing systems…');
  const input = initInput();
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

  // Core per-step and per-frame plumbing.
  addSystem({
    step(dt) {
      if (input.pressed('debug')) toggleFps();
      G.rig.step(dt);
      env.update(dt, G.rig.camera.position);
    },
    pausedStep() { if (input.pressed('debug')) toggleFps(); },
    frame(realDt) {
      G.rig.frame(realDt);
      render.render(realDt);
    }
  });

  if (params.get('debug') === 'fly') {
    G.rig.setMode('debug');
    G.rig.localPos.set(0, 20, 60);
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
