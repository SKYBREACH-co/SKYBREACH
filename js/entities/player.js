// The local player: one operator with a rig, an animator and a state machine whose states live in their own modules
// (exterior.js: lobby, ramp, freefall, tow, roof, peek, override, rope, out; interior states join from the cabin milestone).
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ROLES, DIFFICULTY, UNLOCKS } from '../config.js';
import { buildCharacter } from '../models/characters.js';
import { buildGrappleLauncher } from '../models/weapons.js';
import { Animator } from '../anim/animator.js';
import { createBody } from '../physics/freefall.js';
import { Hook, Line, LineMesh, HookMesh } from '../physics/grapple.js';
import { BayWalker, RoofController } from '../physics/controller.js';
import { clamp } from '../utils.js';
import { stripeFor } from './remote.js';

const GR = CONFIG.grapple, PL = CONFIG.player;
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

/** The colour of the local player's chosen cosmetic (stripe or line). */
export function cosmeticColour(kind, fallback) {
  const id = G.save.cosmetic && G.save.cosmetic[kind];
  const u = (UNLOCKS[kind] || []).find((x) => x.id === id);
  return (u && u.colour) || fallback;
}

/** State handlers register here: { name: { enter(p, data), step(p, dt), frame(p, dt), exit(p) } } */
export const STATES = {};
export function registerStates(obj) { Object.assign(STATES, obj); }
/** States in which the first-person fight runs (Mission 1: 'interior'; other missions add theirs). */
export const FP_STATES = new Set(['interior']);

export class LocalPlayer {
  constructor(opts = {}) {
    this.id = opts.id || G.localId;
    this.local = true;
    this.slot = opts.slot || 0;
    this.name = (opts.name || G.settings.name || 'Operator').slice(0, 16);
    this.role = opts.role || G.settings.role || 'breacher';
    this.stripe = opts.stripe || (this.slot === 0 ? cosmeticColour('stripe', CONFIG.hud.STRIPES[0]) : CONFIG.hud.STRIPES[this.slot % 4]);
    this.camo = opts.camo || (G.save.cosmetic && G.save.cosmetic.camo) || 'night';
    this.c = buildCharacter('operator', { seed: 7 + this.slot * 31, stripe: this.stripe, camo: this.camo });
    this.a = new Animator(this.c, { seed: 7 + this.slot * 31 });
    this.c.animator = this.a;
    this.launcher = buildGrappleLauncher({ heads: GR.HEADS });
    this.c.root.name = 'localPlayer';

    this.state = null; this.stateT = 0; this.handler = null;
    this.health = PL.HEALTH; this.heads = GR.HEADS;
    this.stun = 0; this.hurtFlash = 0; this.outReason = '';
    this.body = createBody();
    this.hook = new Hook(); this.line = new Line();
    this.lineMesh = new LineMesh(opts.line || cosmeticColour('line', '#FF7A1A'));
    this.hookMesh = new HookMesh();
    G.world.scene.add(this.lineMesh.mesh, this.hookMesh.group);
    this.walker = new BayWalker();
    this.roof = new RoofController();
    this.space = null;
    this.ui = { prompt: null, prompt2: null, warn: '', warnLevel: 0, panel: null, info: {}, banner: null };
    this.catch = { hooksFired: 0, firstShotHit: false, contacts: 0, slipped: false, grade: null, firstHookDist: 0 };
    this.flags = { anchorLineFired: false, clipped: false, roofReached: false, hatchDone: false };
    this.stats = { hooksFired: 0 };
  }

  get roleDef() { return ROLES[this.role] || ROLES.breacher; }

  /** After the Locker: callsign, role, line colour, and a new body if the helmet stripe or camo changed (lobby only). */
  applyLook() {
    this.name = (G.settings.name || 'Operator').slice(0, 16);
    this.role = G.settings.role || 'breacher';
    this.lineMesh.setColour(cosmeticColour('line', '#FF7A1A'));
    // solo, the squad AI wear the other slots' colours; online everyone wears their own choice (the default: their seat's)
    const stripe = G.mode !== 'solo' ? stripeFor(G.save.cosmetic, this.slot) : this.slot === 0 ? cosmeticColour('stripe', CONFIG.hud.STRIPES[0]) : this.stripe;
    const camo = (G.save.cosmetic && G.save.cosmetic.camo) || 'night';
    if (stripe === this.stripe && camo === (this.camo || 'night')) return;
    const old = this.c, parent = old.root.parent;
    const c = buildCharacter('operator', { seed: 7 + this.slot * 31, stripe, camo });
    c.root.name = 'localPlayer';
    c.root.position.copy(old.root.position); c.root.quaternion.copy(old.root.quaternion); c.root.visible = old.root.visible;
    if (parent) { parent.remove(old.root); parent.add(c.root); }
    old.dispose();
    this.c = c; this.stripe = stripe; this.camo = camo;
    this.a = new Animator(c, { seed: 7 + this.slot * 31 });
    c.animator = this.a;
    if (this.handler && this.handler.enter && this.state === 'lobby') { const pos = this.walker.pos.clone(), yaw = this.walker.yaw; this.setState('lobby'); this.walker.pos.copy(pos); this.walker.yaw = yaw; }
  }
  get diff() { return DIFFICULTY[G.difficulty] || DIFFICULTY.operator; }
  get assist() { return this.diff.towAssist && G.settings.towAssist !== false; }
  get crawlAssist() { return this.diff.crawlAssist && G.settings.towAssist !== false; }

  /** Parent the rig to a space (transport, scene or airliner group) without moving it in the world. */
  setSpace(space, keepWorld = false) {
    if (this.space === space && this.c.root.parent === space) return;
    const root = this.c.root;
    if (keepWorld && root.parent) {
      root.updateMatrixWorld(true);
      _m.copy(root.matrixWorld);
      space.updateMatrixWorld(true);
      _m.premultiply(new THREE.Matrix4().copy(space.matrixWorld).invert());
      _m.decompose(root.position, root.quaternion, _s);
    }
    space.add(root);
    this.space = space;
  }

  setState(name, data = {}) {
    const prev = this.state;
    if (this.handler && this.handler.exit) this.handler.exit(this, name);
    this.state = name; this.stateT = 0;
    this.ui.info = {};
    this.handler = STATES[name];
    if (!this.handler) throw new Error('Unknown player state ' + name);
    if (this.handler.enter) this.handler.enter(this, data, prev);
    if (G.phases) G.phases.onPlayerState(this, name);
  }

  resetForMission() {
    this.health = PL.HEALTH; this.heads = GR.HEADS; this.stun = 0; this.hurtFlash = 0; this.locked = false;
    this.catch = { hooksFired: 0, firstShotHit: false, contacts: 0, slipped: false, grade: null, firstHookDist: 0 };
    this.flags = { anchorLineFired: false, clipped: false, roofReached: false, hatchDone: false };
    this.hook.stow(); this.line.reset();
    this.lineMesh.hide(); this.hookMesh.hide();
    this.c.root.visible = true;
  }

  clearUI() {
    const u = this.ui;
    u.prompt = null; u.prompt2 = null; u.warn = ''; u.warnLevel = 0;
  }
  prompt(action, text) { if (!this.ui.prompt) this.ui.prompt = [action, text]; else if (!this.ui.prompt2) this.ui.prompt2 = [action, text]; }
  warn(text, level = 1) { if (level >= this.ui.warnLevel) { this.ui.warn = text; this.ui.warnLevel = level; } }
  toast(text, colour, time = 2.2) { if (G.hud) G.hud.toast(text, colour, time); }

  step(dt) {
    this.stateT += dt;
    this.clearUI();
    if (this.stun > 0) this.stun = Math.max(0, this.stun - dt);
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.handler && this.handler.step) this.handler.step(this, dt);
  }
  frame(dt) {
    if (this.handler && this.handler.frame) this.handler.frame(this, dt);
    this.c.updateNVG(dt);
  }

  /** Damage from the environment (exterior) or weapons (interior states override onDamage). */
  damage(amount, info = {}) {
    if (this.handler && this.handler.onDamage) { this.handler.onDamage(this, amount, info); return; }
    const mult = this.diff.damageTaken;
    this.health = clamp(this.health - amount * mult, 0, PL.HEALTH);
    this.hurtFlash = 0.6;
    if (G.rig) G.rig.addTrauma(clamp(amount / 30, 0.15, 0.7));
    G.bus.emit('player:hurt', { id: this.id, amount, info });
    if (this.health <= 0) this.goOut(info.reason || 'injured');
  }

  /** Out of the mission until the next checkpoint (reserve parachute, or killed outside). */
  goOut(reason) {
    if (this.state === 'out') return;
    this.outReason = reason;
    this.setState('out', { reason });
  }

  /** Muzzle of the grapple launcher in world space. */
  muzzleWorld(out) {
    const s = this.launcher.userData.sockets.muzzle;
    this.launcher.updateMatrixWorld(true);
    return out.copy(s.pos).applyMatrix4(this.launcher.matrixWorld);
  }
  /** Chest (centre of mass) in world space. */
  chestWorld(out) { return out.setFromMatrixPosition(this.c.joints.chest.matrixWorld); }

  dispose() {
    if (this.c.root.parent) this.c.root.parent.remove(this.c.root);
    G.world.scene.remove(this.lineMesh.mesh, this.hookMesh.group);
    this.c.dispose();
  }
}
