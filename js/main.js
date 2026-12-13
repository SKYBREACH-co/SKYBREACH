// Boot, loading, world build with progress, and the fixed-step main loop.
import { G } from './state.js';
import { CONFIG } from './config.js';
import { EventBus, yieldFrame } from './utils.js';
import * as Save from './save.js';

const $ = (id) => document.getElementById(id);

// ---------- Error overlay ----------
const errorLog = [];
function showError(msg) {
  errorLog.push(msg);
  if (errorLog.length > 20) errorLog.shift();
  $('error-text').textContent = errorLog.join('\n\n');
  $('error').classList.remove('hidden');
}
window.onerror = function (message, source, line, col, err) {
  showError((err && err.stack) ? err.stack : (message + ' @ ' + source + ':' + line + ':' + col));
  return false;
};
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  showError('Unhandled promise rejection: ' + ((r && r.stack) ? r.stack : String(r)));
});
$('error-copy').addEventListener('click', () => {
  const text = errorLog.join('\n\n');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(() => {});
  else {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (err) { /* clipboard unavailable */ }
    ta.remove();
  }
});
$('error-close').addEventListener('click', () => $('error').classList.add('hidden'));

// ---------- Screen scale and safe areas ----------
function updateScale() {
  const w = window.innerWidth, h = window.innerHeight;
  const s = Math.min(w / CONFIG.hud.REF_W, h / CONFIG.hud.REF_H);
  document.documentElement.style.setProperty('--s', s.toFixed(4));
  G.uiScale = s;
}
window.addEventListener('resize', updateScale);
window.addEventListener('orientationchange', () => setTimeout(updateScale, 200));
updateScale();

export function isIPad() {
  const ua = navigator.userAgent;
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

// ---------- Loading progress ----------
export function setProgress(frac, label) {
  $('load-fill').style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  if (label) $('load-label').textContent = label;
}
/** The loading screen again (a mission being built after boot), or away. */
export function showLoading(on, label) {
  const l = $('loading');
  if (on) {
    l.classList.remove('hidden');
    void l.offsetWidth;
    l.classList.remove('done');
    setProgress(0, label || 'Loading…');
  } else {
    l.classList.add('done');
    setTimeout(() => { if (l.classList.contains('done')) l.classList.add('hidden'); }, 600);
  }
}

// ---------- Systems registry ----------
// Each system may have step(dt) (fixed simulation), frame(realDt, alpha) (per render frame).
const systems = [];
export function addSystem(s) { systems.push(s); return s; }

// ---------- FPS overlay ----------
let fpsAcc = 0, fpsFrames = 0, fpsShown = false;
function updateFps(realDt) {
  fpsAcc += realDt; fpsFrames++;
  if (fpsAcc >= 0.5) {
    G.debug.fps = fpsFrames / fpsAcc;
    fpsAcc = 0; fpsFrames = 0;
    if (fpsShown) {
      const d = G.debug;
      let txt = d.fps.toFixed(0) + ' FPS  ' + d.frameMs.toFixed(1) + ' ms\nsim ' + d.simMs.toFixed(2) + ' ms';
      if (d.drawCalls) txt += '\ncalls ' + d.drawCalls + '  tris ' + (d.tris / 1000).toFixed(0) + 'k';
      if (G.render && G.render.pixelRatio) txt += '\npx ' + G.render.pixelRatio.toFixed(2) + '  ' + G.quality;
      txt += '\n' + G.phase + (G.local && G.local.sub !== undefined ? ' / ' + G.local.subName() : '');
      $('fps').textContent = txt;
    }
  }
}
export function toggleFps(on) {
  fpsShown = on === undefined ? !fpsShown : on;
  $('fps').classList.toggle('hidden', !fpsShown);
}

// ---------- Main loop ----------
let last = 0, acc = 0, running = false;
function loop(now) {
  requestAnimationFrame(loop);
  if (!running) return;
  const t0 = performance.now();
  let realDt = last ? (now - last) / 1000 : CONFIG.DT;
  last = now;
  if (realDt > 0.25) realDt = 0.25;
  if (realDt < 0) realDt = 0;
  G.realTime += realDt;

  const simStart = performance.now();
  if (!G.paused) {
    acc += realDt;
    let steps = 0;
    while (acc >= CONFIG.DT && steps < CONFIG.MAX_STEPS) {
      const dt = CONFIG.DT * G.timeScale;
      if (G.input) G.input.poll();
      G.time += dt;
      G.phaseTime += dt;
      for (let i = 0; i < systems.length; i++) if (systems[i].step) systems[i].step(dt);
      if (G.input) G.input.endStep();
      acc -= CONFIG.DT;
      steps++;
    }
    if (steps >= CONFIG.MAX_STEPS) acc = 0;
  } else {
    acc = 0;
    if (G.input) G.input.poll();
    for (let i = 0; i < systems.length; i++) if (systems[i].pausedStep) systems[i].pausedStep(realDt);
    if (G.input) G.input.endStep();
  }
  G.debug.simMs = performance.now() - simStart;
  const alpha = acc / CONFIG.DT;
  for (let i = 0; i < systems.length; i++) if (systems[i].frame) systems[i].frame(realDt, alpha);
  updateFps(realDt);
  G.debug.frameMs = performance.now() - t0;
}

// ---------- Boot ----------
export async function boot() {
  G.bus = new EventBus();
  G.bus.active = () => G.missionId;   // mission-scoped listeners only hear their own mission
  if (new URLSearchParams(location.search).has('dev')) window.G = G; // console access for testing
  G.save = Save.load();
  G.settings = G.save.settings;
  G.isIPad = isIPad();
  G.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  if (G.settings.fps) toggleFps(true);
  setProgress(0.02, 'Building aircraft…');
  await yieldFrame();

  const world = await import('./world.js');
  await world.buildWorld(setProgress);
  // Mission Select's pictures: each mission's hero scene, drawn once
  const missions = await import('./missions/index.js');
  await missions.renderHeroes((label) => setProgress(0.97, label));

  setProgress(1, 'Ready');
  await yieldFrame();
  $('loading').classList.add('done');
  setTimeout(() => $('loading').classList.add('hidden'), 600);
  running = true;
  requestAnimationFrame(loop);
  world.showSplash();
}

boot().catch((e) => showError('Boot failed: ' + (e && e.stack ? e.stack : e)));
