// Mission 1, Operation Nightjar, behind the mission interface. Its files stay exactly where they were: world.js builds
// its world once at boot (the transport, the airliner and its cabin, the moonlit sky), and this module shows or hides
// that world and hands Mission 1's occupants of G (phase machine, director, scoring, online layer, effects, gore and
// the people aboard) back to the shared systems whenever it becomes the active mission again.
import * as THREE from 'three';
import { CONFIG, MEDALS, DIFFICULTY, PHASES } from '../../config.js';
import { LINES } from '../../audio.js';
import { Online } from '../../mission/online.js';

// What Mission 1 owns while it is active; another mission moves its own objects into these slots.
export const OCCUPANTS = ['phases', 'director', 'scoring', 'online', 'fx', 'gore', 'hijackers', 'passengers', 'crew', 'events', 'mission', 'drones'];
// Parts of G.world another mission stands in for (Mission 2's TowerSpace is its airliner and its cabin).
const WORLD_OCCUPANTS = ['airliner', 'cabin', 'cockpit'];
const saved = {}, savedWorld = {};

/** The orbiting title camera around the airliner. */
function titleCamera(G) {
  if (!G.rig) return;
  G.rig.setMode('orbit', { space: null });
  G.rig.target.set(0, 0, 0);
  G.rig.orbitR = CONFIG.camera.MENU_ORBIT_R; G.rig.orbitH = 12;
}

const nightjar = {
  id: 'nightjar',
  title: 'Operation Nightjar',
  subtitle: 'Aurora 917 · 10,000 ft over the sea at night',
  blurb: 'Jump from the transport, hook a hijacked airliner in flight, crawl her roof against the wind and clear the cabin to the cockpit.',
  frame: 'AF',
  config: CONFIG,
  clips: {},
  voiceLines: Object.keys(LINES).filter((k) => !/^hw_/.test(k)),
  loadingLabel: 'Building aircraft…',
  heroLabel: 'The airliner in moonlit cloud',
  ready: false,

  /** At boot, straight after world.js has built Mission 1: remember its occupants of G. */
  captureOccupants(G) { for (const k of OCCUPANTS) saved[k] = G[k]; for (const k of WORLD_OCCUPANTS) savedWorld[k] = G.world[k]; },

  /** Mission 1's world is built at boot; coming back to it only shows it again and restores its occupants. */
  async build(G, onProgress) {
    for (const k of OCCUPANTS) if (saved[k] !== undefined) G[k] = saved[k];
    for (const k of WORLD_OCCUPANTS) G.world[k] = savedWorld[k];
    G.online = Online;
    const w = G.world, sc = w.scene;
    w.env.group.visible = true; w.airliner.group.visible = true; w.transport.group.visible = true;
    sc.environment = w.env.envMap;
    sc.background = null; sc.fog = null;
    w.env.bakeEnv(G.render.r);
    G.weather = G.settings.weather || 'clear';
    if (w.env.state.weather !== G.weather) w.env.setWeather(G.weather);
    w.env.setQuality(G.quality);
    if (G.local) { G.local.setSpace(w.transport.group); G.local.setState('menu'); }
    titleCamera(G);
    if (onProgress) onProgress(1, 'Ready');
  },

  /** Leaving Mission 1: its world is hidden (kept for the next visit), its people and effects cleared. */
  dispose(G) {
    if (G.phase !== 'MENU' && G.phases && G.phases.quitToTitle) G.phases.quitToTitle();
    for (const k of OCCUPANTS) saved[k] = G[k];
    if (G.director && G.director.finale) G.director.finale.stop();
    if (G.fx) G.fx.clear();
    if (G.gore) G.gore.clear();
    const w = G.world;
    w.env.group.visible = false; w.airliner.group.visible = false; w.transport.group.visible = false;
    if (w.cabin) w.cabin.setActive(false);
    G.world.scene.environment = null;
    if (G.audio) { G.audio.stopVoices(); G.audio.stopAllLoops(); }
  },

  /** Mission 1's phases through the shared interface: each delegates to its phase machine. */
  phases: Object.fromEntries(PHASES.map((name) => [name, {
    enter(G) { G.phases.go(name); },
    update(G, dt) { if (G.phase === name) G.phases.step(dt); }
  }])),

  /** The hijackers from the seeded layout (the director owns the slots, the Voss spawn and the restore rules). */
  spawn(G, difficulty, rng) {
    if (difficulty && DIFFICULTY[difficulty]) G.difficulty = difficulty;
    if (rng) G.rng.layout = rng;
    G.director.spawnAll();
  },

  hud: {
    objectives: ['Jump from the transport', 'Hook Aurora 917', 'Cross the roof to the hatch', 'Clear the cabin', 'Breach the cockpit', 'Recover the dive'],
    widgets: []
  },

  scoring: { table: CONFIG.scoring, medals: MEDALS, thresholds: CONFIG.scoring.RATINGS },

  /** Saved records: Mission 1 keeps the keys it always had at the top of the save. */
  records(save) { return { ratings: save.ratings || {}, best: save.best || {}, medals: save.medals || {} }; },

  net: {
    /** One hijacker as the host streams him: "id|x|z|yaw|state|anim|animT|hp|morale|flags|watching|meter|shots". */
    encodeNpc(h) {
      const all = Online.packNpcs.call(Object.assign(Object.create(Online), { npcShots: new Map() }));
      return all.split(';').find((r) => r.split('|')[0] === h.id) || '';
    },
    decodeNpc(rec) {
      const f = rec.split('|');
      return { id: f[0], x: +f[1], z: +f[2], yaw: +f[3] * Math.PI / 180, L: f[4], anim: f[5] === '' ? -1 : +f[5], animT: +f[6] || 0, hp: +f[7],
        morale: +f[8], flags: +f[9] || 0, w: f[10], m: +f[11] || 0, shots: +f[12] || 0 };
    },
    onEvent(e) { Online.onEvent(e); }
  },

  /** The Mission Select card's picture: the airliner over the moonlit cloud deck, drawn once at boot. */
  hero(G, size) {
    const w = G.world, r = G.render.r;
    const cam = new THREE.PerspectiveCamera(32, size.w / size.h, 0.5, 30000);
    cam.position.set(-34, 7.5, -36);
    cam.lookAt(2, -1.2, 4);
    cam.updateMatrixWorld(true);
    w.env.update(0, cam.position);
    w.env.deck.prerender(r, cam);
    return { scene: w.scene, camera: cam };
  }
};

export default nightjar;
