// Mission 2, Operation Highwire, behind the mission interface (see ../index.js). Its world (Port Calder in the storm,
// Halcyon Tower's real top floors and roof) is built when the mission is chosen and freed entirely on dispose. While it
// is active, its TowerSpace stands in for Mission 1's airliner and cabin (G.world.airliner and G.world.cabin), so the
// shared combat, AI, effects and gore run in the Tower Frame unchanged, and its own phase machine, scoring, effects,
// gore and people occupy the same slots of G that Mission 1's do.
import * as THREE from 'three';
import { G } from '../../state.js';
import { HW, OBJECTIVES, HW_MEDALS } from './config.js';
import { TowerSpace } from './space.js';
import { Storm } from './systems/storm.js';
import { buildCity } from './models/city.js';
import { buildTowerExterior, buildRoof, buildStructure, FLOORS } from './models/tower.js';
import { BAG, resetKit } from './models/kit.js';
import { Effects } from '../../effects.js';
import { Gore } from '../../gore.js';
import { HighwirePhases } from './phases.js';
import { yieldFrame } from '../../utils.js';
import { installSounds, uninstallSounds } from './sound.js';
import { Fleet } from './systems/fleet.js';
import { resetHeliTextures } from './models/helicopter.js';
import { buildAirStation } from './models/airstation.js';
import { buildSkyLounge, buildPlant, buildExec, buildShaft, buildVault } from './models/interiors.js';
import { furnishTower } from './models/furnish.js';
import { hwOn } from './hwbus.js';
import { lazyMatrices } from '../../scenepass.js';
import { GlassSystem } from './systems/glass.js';
import { PowerSystem } from './systems/power.js';
import { CctvSystem } from './systems/cctv.js';
import { installGear, uninstallGear } from './models/gear.js';
import { installPeople, uninstallPeople } from './models/people.js';
import { installLines, uninstallLines, HW_LINES } from './lines.js';
import { HighwireMusic } from './music.js';
import { HIGHWIRE_CLIPS } from './clips.js';
import { HighwireCine } from './cutscenes.js';
import { HighwireHud } from './hud.js';
import { Ragdoll } from '../../anim/ragdoll.js';
import { resetHostileKit, WeaponLights } from './ai/hostiles.js';
import { refreshOps } from '../../ai/perception.js';
import './states.js';
import './outside.js';
import './facade.js';
import './inside.js';
import './shaft.js';
import { TOUCH_LAYOUTS } from '../../ui/touch.js';
import { COMMS_STATES } from '../../ui/comms.js';
import { COMMS } from '../../config.js';
import { resetFragKit } from './systems/grenades.js';
import { GuestSystem } from './systems/guests.js';
import { FP_STATES } from '../../entities/player.js';

// Touch fallback buttons for Mission 2's own situations (Multiplayer, controls: SCOPE, BREATH, ...)
const HW_TOUCH = {
  sniper: [['FIRE', 'fire', 'big'], ['SCOPE', 'ads'], ['BREATH', 'run'], ['RELOAD', 'reload'], ['TAG', 'mark']],
  // the stick slides (up) and turns round the rope (left and right)
  rope: [['GRAB', 'action', 'big'], ['BRAKE', 'run']],
  // on the roof: Mission 1's fight on foot, plus running
  hwRoof: [['FIRE', 'fire', 'big'], ['ADS', 'ads'], ['RELOAD', 'reload'], ['CROUCH', 'crouch'], ['ACTION', 'action'], ['RUN', 'run'],
    ['FLASH', 'flash'], ['KNIFE', 'knife'], ['NVG', 'nvg']],
  // on the facade: the stick lowers, climbs and walks sideways; BREACH is the context key once every charge is armed
  rappel: [['BREACH', 'action', 'big'], ['BRAKE', 'run'], ['PUSH OFF', 'fire'], ['TAG', 'mark']],
  // in the lift shaft: the stick lowers; F places the door charge, then BREACH
  shaft: [['BREACH', 'action', 'big'], ['BRAKE', 'run']]
};
/** The comms wheel in this mission: "Follow me" becomes the call for Hawk (Gameplay: Hawk), in the states it opens in. */
const HW_COMMS = { follow: { id: 'overwatch', text: 'Overwatch, take the shot.' } };
const HW_COMMS_STATES = ['hwRoof', 'hwInside', 'hwRappel', 'hwShaft'];
const commsSaved = new Map();
/** What a player carries for Mission 2 (built on use) and drops when the mission is freed. */
const PLAYER_FIELDS = ['hwWalker', 'hwWalk', 'hwBody', 'hwRope', 'hwLand', 'hwDown', 'hwDownAt', 'hwSeat', 'hwRole', 'hwCrouch', 'hwAim', 'hwNet', 'hwFall',
  'hwRap', 'hwBreach', 'hwLevel', 'hwShaft', 'hwPlant'];
/** Mission 2's states in which Mission 1's fight runs (its HUD: crosshair, ammo, health), joined to FP_STATES while active. */
const FIGHT_STATES = ['hwRoof', 'hwInside'];

const OCCUPANTS = ['phases', 'director', 'scoring', 'online', 'fx', 'gore', 'hijackers', 'passengers', 'crew', 'events', 'mission', 'drones'];
const FLOOR_IDS = FLOORS.map((f) => f[0]);

/**
 * Build Port Calder, the storm and Halcyon Tower under `root`. Used for the mission itself and, once at boot, for its
 * Mission Select picture (opts.hero skips everything the picture can't see).
 */
async function buildTowerWorld(root, quality, renderer, progress = () => {}, opts = {}) {
  const space = new TowerSpace(root);
  progress(0.1, 'Gathering the storm…');
  const storm = new Storm(root, quality);
  await yieldFrame();
  progress(0.25, 'Lighting Port Calder…');
  const city = buildCity(quality);
  root.add(city.group);
  await yieldFrame();
  progress(0.45, 'Raising Halcyon Tower…');
  const exterior = buildTowerExterior(space);
  root.add(exterior.group);
  const roof = buildRoof(space, root);
  await yieldFrame();
  progress(0.6, 'Fitting out the top floors…');
  const floors = opts.hero ? {} : buildStructure(space, root);
  const lounge = opts.hero ? null : buildSkyLounge(space, floors);
  // the working floors: the plant room, the executive floor, the express shaft and the vault floor
  const plant = opts.hero ? null : buildPlant(space, floors);
  const exec = opts.hero ? null : buildExec(space, floors);
  const shaft = opts.hero ? null : buildShaft(space, root);
  const vault = opts.hero ? null : buildVault(space, floors);
  // every room's furniture (before finish(): the pathfinders and the cover take in its footprints)
  const furniture = opts.hero ? null : furnishTower(space, floors, { exec });
  space.finish();
  // the breakable glass: the curtain wall's panes and the interior panes the floors registered
  if (!opts.hero) space.glass = new GlassSystem(space, exterior, root, renderer, quality);
  progress(0.7, 'Fuelling the helicopters…');
  const fleet = opts.hero ? null : new Fleet(root);
  let station = null;
  if (!opts.hero) {
    station = buildAirStation();
    station.group.visible = false;          // shown for the lobby and the briefing's lift-off
    root.add(station.group);
  }
  const w = { space, storm, city, exterior, roof, floors, lounge, plant, exec, shaft, vault, furniture, fleet, station, power: null, cctv: null, lights: null };
  if (!opts.hero) {
    // the mains (the plant room's breaker, every floor's lights and the emergency red) and the security cameras
    w.power = new PowerSystem(w, root);
    w.cctv = new CctvSystem(w, renderer, quality);
    // the hostiles' weapon lights in the power cut (the six nearest the camera are real lights)
    w.lights = new WeaponLights(root, quality);
    // the hall's ambient light hangs from the tower, not from its floor: a light that came and went with the floor
    // would change the scene's light count, and with it every shader, each time a floor was shown or hidden (its
    // level already fades to nothing while the camera is on another floor)
    root.attach(lounge.hemi);
    // hidden floors, the shaft, the air station and Rook's helicopter skip the per-frame matrix pass (their
    // characters keep their own joints up to date; the CCTV refreshes the floor it shows)
    for (const id in floors) lazyMatrices(floors[id]);
    lazyMatrices(shaft.group); lazyMatrices(station.group); lazyMatrices(fleet.corsair.m.group);
  }
  return w;
}

const highwire = {
  id: 'highwire',
  title: 'Operation Highwire',
  subtitle: 'Halcyon Tower · 268 m above Port Calder in a storm',
  blurb: 'Snipe the roof from a circling helicopter, fast-rope onto the helipad, rappel down the glass and crash a gala held hostage, then stop Rook before his helicopter leaves the roof.',
  frame: 'TF',
  config: HW,
  clips: HIGHWIRE_CLIPS,
  voiceLines: Object.keys(HW_LINES),
  loadingLabel: 'Raising Halcyon Tower…',
  heroLabel: 'The tower in the storm',
  ready: false,
  objectives: OBJECTIVES,
  w: null,                  // this mission's world while it is built
  cine: null,               // its cutscenes (cutscenes.js)
  hudLayer: null,

  /** Put this mission's weapons, people, voices, lines, sounds and score into the shared tables (before build). */
  install(G) {
    installGear(); installPeople(); installLines(); installSounds();
    Object.assign(TOUCH_LAYOUTS, HW_TOUCH);
    for (const c of COMMS) { const r = HW_COMMS[c.id]; if (r && !commsSaved.has(c)) { commsSaved.set(c, { id: c.id, text: c.text }); Object.assign(c, r); } }
    for (const st of HW_COMMS_STATES) COMMS_STATES.add(st);
    if (G.audio) G.audio.setExtMusic(new HighwireMusic(G.audio));
  },
  /** Take them out again, leaving Mission 1's tables exactly as they were. */
  uninstall(G) {
    if (G.audio) G.audio.setExtMusic(null);
    uninstallSounds(); uninstallLines(); uninstallPeople(); uninstallGear();
    for (const k of Object.keys(HW_TOUCH)) delete TOUCH_LAYOUTS[k];
    for (const [c, v] of commsSaved) Object.assign(c, v);
    commsSaved.clear();
    for (const st of HW_COMMS_STATES) COMMS_STATES.delete(st);
  },

  /** Build the world and this mission's occupants of G; report progress 0..1. */
  async build(G, onProgress = () => {}) {
    const sc = G.world.scene;
    const root = new THREE.Group(); root.name = 'highwire';
    sc.add(root);
    const w = await buildTowerWorld(root, G.quality, G.render.r, onProgress);
    w.root = root;
    this.w = w;
    w.storm.apply(sc, G.render.r);
    G.world.tower = w;
    G.world.airliner = w.space;
    G.world.cabin = w.space;
    G.world.cockpit = null;
    onProgress(0.8, 'Briefing the team…');
    // the mission's own occupants of G
    for (const k of OCCUPANTS) G[k] = null;
    G.hijackers = []; G.passengers = null; G.crew = []; G.drones = null; G.director = null; G.scoring = null; G.online = null;
    G.fx = new Effects(w.space, w.space);
    G.gore = new Gore(w.space, w.space, G.fx);
    this.cine = new HighwireCine(this);
    this.hudLayer = new HighwireHud();
    G.phases = new HighwirePhases(this);
    // the gala's ninety-six hostages, kneeling in the Sky Lounge from the start (Mission 1's passengers' place)
    onProgress(0.85, 'Seating the gala…');
    G.passengers = new GuestSystem(w);
    await yieldFrame();
    onProgress(0.9, 'Warming up shaders…');
    this.warmShaders(G);
    // the hostiles and their kit are spawned with each mission: warm their shaders for both light sets as they arrive
    hwOn('mission:setup', () => this.warmShaders(G));
    this.titleCamera(G);
    if (G.local) { G.local.setSpace(root); G.local.setState('menu'); }
    for (const st of FIGHT_STATES) FP_STATES.add(st);
    onProgress(1, 'Ready');
  },

  /**
   * Compile and draw once (render.warmHidden) what the mission draws in play for both of its light sets, before the
   * power cut and after it (the hostiles' weapon lights), with everything hidden shown for the moment: neither a new
   * floor, a new face nor the cut then builds shaders or pipelines in play.
   */
  warmShaders(G) {
    const w = this.w, sc = G.world.scene, cam = G.render.camera, rd = G.render;
    // everything under the tower's root (the air station is the lobby's, under its own lights: the briefing warms it)
    const skip = new Set(w.station ? [w.station.group] : []);
    rd.warmHidden(sc, cam, w.root, skip);
    if (w.lights && !w.lights.on) { w.lights.setOn(true); rd.warmHidden(sc, cam, w.root, skip); w.lights.setOn(false); }
  },

  /** The title camera: a slow circle round the tower's crown in the rain. */
  titleCamera(G) {
    G.rig.setMode('orbit', { space: null });
    G.rig.target.set(0, -6, 0);
    G.rig.orbitR = 95; G.rig.orbitH = 22;
  },

  /** Free everything this mission made: geometry, materials, textures, render targets, sounds and its occupants of G. */
  dispose(G) {
    if (G.phases && G.phases.quitToTitle && G.phase !== 'MENU') G.phases.quitToTitle();
    if (this.cine) { this.cine.stop(); this.cine = null; }
    if (this.hudLayer) { this.hudLayer.dispose(); this.hudLayer = null; }
    if (G.phases && G.phases.dispose) G.phases.dispose();
    for (const p of G.players.values()) {
      if (p.hwGuns) {
        if (p.a) p.a.setWeapon(null);
        for (const m of Object.values(p.hwGuns)) if (m) m.removeFromParent();
        delete p.hwGuns;
      }
      if (p.cc && p.cc === p.hwWalk) delete p.cc;          // Mission 1 builds its own controller again
      for (const k of PLAYER_FIELDS) delete p[k];
    }
    if (G.fx) G.fx.clear();
    if (G.gore) G.gore.clear();
    for (const h of G.hijackers || []) h.dispose();
    if (G.passengers && G.passengers.dispose) G.passengers.dispose();
    Ragdoll.active.length = 0;
    const w = this.w;
    if (w) {
      w.cctv.dispose();
      w.power.dispose();
      w.lights.dispose();
      BAG.sweep(w.root);
      w.root.removeFromParent();
      w.space.dispose();
      this.w = null;
    }
    // effects and gore made their own pooled meshes under the tower root: swept above with it
    BAG.dispose();
    resetKit(); resetHeliTextures(); resetHostileKit(); resetFragKit();
    const sc = G.world.scene;
    sc.fog = null; sc.environment = null;
    G.world.tower = null;
    if (G.audio) { G.audio.stopVoices(); G.audio.stopAllLoops(); }
    for (const k of OCCUPANTS) G[k] = null;
    for (const st of FIGHT_STATES) FP_STATES.delete(st);
  },

  phases: Object.fromEntries(HW.PHASES.map((name) => [name, {
    enter(G) { G.phases.go(name); },
    update(G, dt) { if (G.phase === name) G.phases.step(dt); },
    exit() {}
  }])),

  spawn(G, difficulty, rng) { if (G.phases && G.phases.spawnAll) G.phases.spawnAll(difficulty, rng); },

  hud: {
    objectives: OBJECTIVES.map((o) => o.text), widgets: [],
    update(hud, p, info, st, realDt) { if (highwire.hudLayer) highwire.hudLayer.update(hud, p, info, st, realDt); }
  },

  scoring: { table: HW.scoring, medals: HW_MEDALS, thresholds: HW.scoring.RATINGS },

  net: {
    encodeNpc(h) { return [h.id, h.pos.x.toFixed(2), h.pos.y.toFixed(2), h.pos.z.toFixed(2), Math.round(h.yaw * 180 / Math.PI), h.state, Math.round(h.hp)].join('|'); },
    decodeNpc(rec) { const f = rec.split('|'); return { id: f[0], x: +f[1], y: +f[2], z: +f[3], yaw: +f[4] * Math.PI / 180, state: f[5], hp: +f[6] }; },
    onEvent(e) { if (G.phases && G.phases.onNetEvent) G.phases.onNetEvent(e); }
  },

  // ---------------------------------------------------------------- per step and frame (world.js calls these while active)
  step(G, dt) {
    const w = this.w;
    if (!w) return;
    w.storm.step(dt);
    w.fleet.step(dt, w.storm, w.space);
    w.lounge.update(dt);
    w.shaft.update(dt);
    if (w.floors.f59.visible) w.vault.update(dt);
    w.power.step(dt);
    if (this.cine) this.cine.step(dt);
    if (G.phases) G.phases.step(dt);
    if (G.local) { G.local.step(dt); G.local.a.update(dt); }
    // what the hostiles inside can see and hear of the squad this step (Mission 1's perception), then their brains
    refreshOps(dt);
    for (const h of G.hijackers) h.step(dt);
    if (G.passengers) G.passengers.step(dt);
    Ragdoll.update(dt);
    if (w.space.glass) w.space.glass.step(dt);
    if (G.fx) G.fx.update(dt);
    if (G.gore) G.gore.update(dt);
  },
  frame(G, realDt) {
    const w = this.w;
    if (!w) return;
    const cam = G.rig.camera;
    w.city.update(realDt, w.storm.t);
    w.exterior.frame(cam.position);
    this.updateFloors(cam.position);
    w.storm.frame(realDt, cam);
    w.fleet.frame(realDt, cam);
    w.station.update(realDt, w.storm);
    if (this.cine) this.cine.frame(realDt);
    if (G.phases && G.phases.frame) G.phases.frame(realDt);
    if (G.local) G.local.frame(realDt);
    // the floors' light for where the camera is now, then the security cameras (they borrow the rig for floor 59)
    w.power.frame(realDt, cam.position);
    w.cctv.frame(realDt, cam.position);
    w.lights.setOn(w.space.mode === 'dark');
    w.lights.frame(cam.position);
    // Mission 1's fight (the roof): its view model clock (aiming down the sights) and the HUD's feed
    if (G.combat && G.combat.enabled) G.combat.frame(realDt);
    if (w.space.glass) w.space.glass.frame(realDt);
    if (G.fx) G.fx.frame();
  },
  pausedStep() {},

  /**
   * Only the floor the camera is on and the ones directly above and below it are drawn (the Sky Lounge's two levels
   * count as one). Outside the tower, floors within 6 m of the camera's height are drawn (the facade rappel).
   */
  updateFloors(p) {
    const w = this.w, sp = w.space;
    const inside = Math.abs(p.x) < 21 && Math.abs(p.z) < 21 && Math.abs(p.x) + Math.abs(p.z) < 38;
    let idx = -1;
    if (inside) {
      if (p.y > -0.3) idx = -1;
      else for (let i = 0; i < FLOOR_IDS.length; i++) if (p.y >= sp.level(FLOOR_IDS[i]).y - 0.3) { idx = i; break; }
    }
    const lounge = (i) => FLOOR_IDS[i] === 'f60' || FLOOR_IDS[i] === 'f61';
    for (let i = 0; i < FLOOR_IDS.length; i++) {
      const g = w.floors[FLOOR_IDS[i]];
      if (!g) continue;
      const fy = sp.level(FLOOR_IDS[i]).y;
      let on;
      if (inside && p.y > -0.3) on = i === 0;                       // the roof and penthouse: floor 63 below
      else if (inside) on = Math.abs(i - idx) <= 1 || (lounge(i) && (lounge(idx) || Math.abs(i - idx) <= 2 && (lounge(idx + 1) || lounge(idx - 1))));
      else on = p.y > fy - 6 && p.y < fy + HW.tower.FLOOR_H + 6;
      g.visible = on;
    }
    // the express shaft runs through every floor: drawn whenever the camera is inside below the roof
    if (w.shaft) w.shaft.group.visible = inside && p.y < -0.3;
    const level = inside ? sp.levelAt(p.x, p.y, p.z) : null;
    sp.localLevel = level;
    const target = inside && p.y < -0.3 ? 1 : 0;
    w.storm.indoor += (target - w.storm.indoor) * Math.min(1, 0.15);
  },

  /** The Mission Select picture: the crown of Halcyon Tower in the rain, lightning over the city. */
  async hero(G, size) {
    const scene = new THREE.Scene();
    const root = new THREE.Group(); scene.add(root);
    const w = await buildTowerWorld(root, 'medium', G.render.r, () => {}, { hero: true });
    w.storm.apply(scene, G.render.r);
    w.storm.flash = 0.22; w.storm.bolt.k = 1; w.storm.shapeBolt();
    const cam = new THREE.PerspectiveCamera(38, size.w / size.h, 0.5, 26000);
    cam.position.set(-62, 26, 88);
    cam.lookAt(0, -10, 0);
    cam.updateMatrixWorld(true);
    w.storm.t = 12;
    w.storm.frame(0, cam);
    w.city.update(0, 12);
    return {
      scene, camera: cam,
      dispose() {
        BAG.sweep(root);
        BAG.dispose();
        resetKit();
        w.space.dispose();
        scene.environment = null;
      }
    };
  }
};

export default highwire;
