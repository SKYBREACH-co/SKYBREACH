// World assembly: builds every system in order with loading progress, then hands over to the menus.
import { G } from './state.js';
import { addSystem, toggleFps } from './main.js';
import { yieldFrame } from './utils.js';

const $ = (id) => document.getElementById(id);

export async function buildWorld(progress) {
  progress(0.1, 'Preparing systems…');
  await yieldFrame();
  // Until the input system exists, the backquote key still toggles the FPS overlay.
  window.addEventListener('keydown', (e) => { if (e.code === 'Backquote' && !e.repeat) toggleFps(); });
  addSystem({ step() {}, frame() {} });
  progress(0.9, 'Finishing…');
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
    requestFullscreen();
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
