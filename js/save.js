// localStorage persistence: settings, key bindings, unlocks, medals and best scores.
import { DEFAULT_SETTINGS } from './config.js';

export const SAVE_VERSION = 1;
const KEY = 'skybreach.save';

let data = null;

function fresh() {
  return {
    v: SAVE_VERSION,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    keymap: null,
    unlocks: [],
    medals: {},
    ratings: {},
    cosmetic: { stripe: 'amber', line: 'orange', smoke: 'none', camo: 'night' },
    best: {},
    daily: {},
    missions: 0,
    missionRecords: {}      // missions after the first: id → { ratings, best, medals } (Mission 1 keeps the keys above)
  };
}

function migrate(d) {
  if (!d || typeof d !== 'object') return fresh();
  const f = fresh();
  if (!d.v || d.v < 1) d.v = 1;
  // Fill any keys added since the save was written.
  for (const k in f) if (d[k] === undefined) d[k] = f[k];
  d.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
  d.cosmetic = Object.assign({}, f.cosmetic, d.cosmetic || {});
  d.v = SAVE_VERSION;
  return d;
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    data = migrate(raw ? JSON.parse(raw) : null);
  } catch (e) {
    console.warn('Save could not be read, starting fresh', e);
    data = fresh();
  }
  return data;
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('Save could not be written', e); }
}

export function get(key) {
  if (!data) load();
  return data[key];
}

export function set(key, value) {
  if (!data) load();
  data[key] = value;
  persist();
}

export function setSetting(key, value) {
  if (!data) load();
  data.settings[key] = value;
  persist();
}

export function all() { if (!data) load(); return data; }
export function flush() { persist(); }
