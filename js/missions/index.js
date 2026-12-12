// The mission registry. Every mission implements one interface (see highwire/index.js): build, dispose, phases,
// spawn, hud, scoring, net, clips and voice lines, and optionally install / uninstall (what it adds to the shared
// tables: weapons, character kinds, voices, sounds and music, put in before its clips and lines are checked). Shared systems (input, render, audio, characters, animation, gore,
// net, HUD, menus) read the active mission's occupants of G, so switching missions swaps the world and those occupants
// and nothing else. Mission Select's hero pictures are drawn here once at boot.
import { G } from '../state.js';
import { showLoading, setProgress } from '../main.js';
import { mergeClips, removeClips } from '../anim/clips.js';
import { LINES } from '../audio.js';
import { yieldFrame } from '../utils.js';
import nightjar from './nightjar/index.js';
import highwire from './highwire/index.js';

export const MISSIONS = { nightjar, highwire };
export const MISSION_ORDER = ['nightjar', 'highwire'];
const RATING_ORDER = ['D', 'C', 'B', 'A', 'S'];

export function activeMission() { return MISSIONS[G.missionId] || nightjar; }

let switching = null;
/**
 * Make `id` the active mission: the current one is wound down and disposed, the new one's clips join CLIPS, its voice
 * lines are checked against the script and the voice manifest, and it builds with the loading bar showing.
 */
export function switchMission(id) {
  const next = MISSIONS[id];
  if (!next) return Promise.reject(new Error('Unknown mission ' + id));
  if (G.missionId === id && next.ready) return Promise.resolve(next);
  if (switching) return switching;
  switching = (async () => {
    const prev = MISSIONS[G.missionId];
    showLoading(true, next.loadingLabel);
    await yieldFrame();
    if (prev && prev !== next && prev.ready) {
      prev.dispose(G);
      prev.ready = false;
      if (prev._clipNames) { removeClips(prev._clipNames); prev._clipNames = null; }
      if (prev.uninstall) prev.uninstall(G);
    }
    if (next.install) next.install(G);
    next._clipNames = mergeClips(next.clips || {});
    checkVoiceLines(next);
    G.missionId = id;
    G.activeMission = next;
    await next.build(G, (k, label) => setProgress(k, label));
    next.ready = true;
    setProgress(1, 'Ready');
    await yieldFrame();
    showLoading(false);
    G.bus.emit('mission:switched', { id });
    return next;
  })();
  return switching.finally(() => { switching = null; });
}

/** Every line a mission names must be in the script; lines in the voice manifest play recorded, the rest are spoken. */
function checkVoiceLines(m) {
  const missing = (m.voiceLines || []).filter((id) => !LINES[id]);
  if (missing.length) console.warn('[' + m.id + '] voice lines missing from the script: ' + missing.join(', '));
  const man = G.audio && G.audio.manifest ? G.audio.manifest.lines : null;
  m.recordedLines = man ? (m.voiceLines || []).filter((id) => man.has(id)).length : 0;
}

// ---------------------------------------------------------------- saved records per mission
/** { ratings, best, medals } for a mission. Mission 1 keeps its old top-level keys; the others live under save.missionRecords. */
export function missionRecords(id, save = G.save) {
  const m = MISSIONS[id];
  if (m && m.records) return m.records(save);
  save.missionRecords = save.missionRecords || {};
  const r = save.missionRecords[id] || (save.missionRecords[id] = { ratings: {}, best: {}, medals: {} });
  return r;
}
export function bestRatingOf(id, save = G.save) {
  let best = null;
  for (const r of Object.values(missionRecords(id, save).ratings || {})) if (!best || RATING_ORDER.indexOf(r) > RATING_ORDER.indexOf(best)) best = r;
  return best;
}

// ---------------------------------------------------------------- hero pictures
export const HEROES = {};
const HERO = { w: 640, h: 300 };
/**
 * Draw each mission's Mission Select picture once: its hero scene is rendered straight to the game canvas and copied
 * into a small 2D canvas in the same task (so no drawing buffer needs preserving), then kept as a data URL.
 */
export async function renderHeroes(progress) {
  const r = G.render.r, canvas = r.domElement;
  const size = { w: HERO.w, h: HERO.h };
  for (const id of MISSION_ORDER) {
    const m = MISSIONS[id];
    if (!m.hero) continue;
    if (progress) progress('Picturing ' + m.title + '…');
    await yieldFrame();
    let made = null;
    try {
      made = await m.hero(G, size);
      if (!made) continue;
      const W = canvas.width, H = canvas.height;
      const sw = Math.min(W, Math.round(H * size.w / size.h)), sh = Math.round(sw * size.h / size.w);
      made.camera.aspect = W / H; made.camera.updateProjectionMatrix();
      const prevBg = made.scene.background;
      r.setRenderTarget(null);
      r.render(made.scene, made.camera);
      const out = document.createElement('canvas');
      out.width = size.w; out.height = size.h;
      out.getContext('2d').drawImage(canvas, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, size.w, size.h);
      HEROES[id] = out.toDataURL('image/jpeg', 0.86);
      made.scene.background = prevBg;
    } catch (e) {
      console.warn('[hero ' + id + ']', e);
    } finally {
      if (made && made.dispose) made.dispose();
    }
  }
}
