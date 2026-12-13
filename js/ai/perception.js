// What the hijackers can see and hear: per-step snapshots of every operator in the cabin, the 100° vision cone with a
// shared line-of-sight budget (at most 40 rays per AI tick, the rest reuse their last answer), the detection meter
// formula, footstep loudness, and the queue of noise events (shots, flashbangs, shouts, knives, doors).
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { cabinLOS, gridLOS } from '../physics/collision.js';
import { clamp, DEG } from '../utils.js';
import { FP_STATES } from '../entities/player.js';

const AI = CONFIG.ai, HEAR = AI.HEAR;
const COS_HALF = Math.cos(AI.FOV_DEG / 2 * DEG);

/** Operators the AI can perceive this step: { id, p, pos, eye, chest, crouch, speed, running, still, down, nvg, fired, noise, shield, yaw }. */
export const ops = [];
const pool = [];
const lastShot = new Map();
/** Recent noise events: { pos (AF), radius, kind, by, t }. */
export const noises = [];
/** The shared line-of-sight budget, refilled every AI tick (0.1 s). */
const budget = { left: AI.MAX_LOS_PER_TICK, t: 0, used: 0 };

let wired = false;
export function initPerception() {
  if (wired) return;
  wired = true;
  hearFor((name, fn) => G.bus.on(name, fn));
}
/**
 * Feed the shots and noises a mission's play makes into the snapshots, through that mission's own listen function
 * (Mission 1's listeners belong to Mission 1; another mission registers the same ones under its own scope).
 */
export function hearFor(on) {
  on('shot', (d) => lastShot.set(d.by, G.time));
  on('noise', (d) => { noises.push({ pos: d.pos.clone(), radius: d.radius, kind: d.kind, by: d.by, t: G.time }); if (noises.length > 48) noises.shift(); });
  on('mission:reset', () => { lastShot.clear(); noises.length = 0; });
  on('checkpoint:restart', () => { noises.length = 0; });
}

/** Rebuild the operator snapshots (once per fixed step, before the brains run). */
export function refreshOps(dt) {
  budget.t += dt;
  if (budget.t >= AI.TICK_NEAR) { budget.t -= AI.TICK_NEAR; budget.used = AI.MAX_LOS_PER_TICK - budget.left; budget.left = AI.MAX_LOS_PER_TICK; }
  ops.length = 0;
  let i = 0;
  for (const p of G.players.values()) {
    const o = pool[i] || (pool[i] = { pos: new THREE.Vector3(), eye: new THREE.Vector3(), chest: new THREE.Vector3() });
    if (!fill(o, p)) continue;
    ops.push(o); i++;
  }
  // drop noises older than two seconds
  while (noises.length && G.time - noises[0].t > 2) noises.shift();
}

function fill(o, p) {
  if (p.local) {
    if (!FP_STATES.has(p.state) || !p.cc || p.deck !== 'main') return false;
    const cc = p.cc, cb = G.combat;
    const down = !!(cb && cb.downed);
    o.pos.copy(cc.pos);
    const eyeH = down ? 0.38 : cc.eye();
    o.eye.set(cc.pos.x, cc.pos.y + eyeH, cc.pos.z);
    o.chest.set(cc.pos.x, cc.pos.y + Math.max(0.3, eyeH - 0.42), cc.pos.z);
    o.crouch = cc.crouchK > 0.5 || down; o.speed = cc.speed; o.running = !!cc.running; o.down = down;
    o.nvg = !!(cb && cb.nvg);
    o.shield = !!(cb && cb.shieldUp && cb.cur === 'p9' && !cb.busy);
    o.yaw = G.rig.yaw;
  } else {
    // remote operators (entities/remote.js) carry the same fields
    if (!p.inCabin || !p.pos) return false;
    o.pos.copy(p.pos);
    const eyeH = p.downed ? 0.38 : p.crouch ? 1.05 : 1.62;
    o.eye.set(p.pos.x, p.pos.y + eyeH, p.pos.z);
    o.chest.set(p.pos.x, p.pos.y + Math.max(0.3, eyeH - 0.42), p.pos.z);
    o.crouch = !!p.crouch || !!p.downed; o.speed = p.speed || 0; o.running = !!p.running; o.down = !!p.downed;
    o.nvg = !!p.nvg; o.shield = !!p.shieldUp; o.yaw = p.yaw || 0;
  }
  o.p = p; o.id = p.id;
  o.still = o.speed < 0.15;
  o.fired = G.time - (lastShot.get(p.id) ?? -99) < 0.2;
  o.noise = o.still || o.down ? 0 : o.running ? HEAR.run : o.crouch ? HEAR.crouch : HEAR.walk;
  return true;
}

/** Spend one ray from the budget: true / false, or null when the budget for this tick is gone. */
export function los(a, b, curtains = true) {
  if (budget.left <= 0) return null;
  budget.left--;
  return cabinLOS(G.world.cabin, a, b, curtains);
}
export function budgetLeft() { return budget.left; }
export function budgetUsed() { return budget.used; }

/** Is the cabin in Alarm lighting (full white)? Silent and dark lighting shorten sight. */
export function litCabin() { const m = G.world.cabin.mode; return m === 'alarm' || m === 'dive' || m === 'lit'; }

const _f = new THREE.Vector3(), _to = new THREE.Vector3();
/**
 * Can a hijacker with an eye at `eye` facing `yaw` see operator o? cache is a per-pair { v, low } the brain keeps.
 * range: the sight range to use instead of the cabin lighting's (Mission 2's weapon lights in a power cut).
 * Returns { visible, d, low } (low: crouched behind low cover).
 */
export function canSee(eye, yaw, o, cache, wide = false, rangeOverride = null) {
  const out = cache || {};
  _to.subVectors(o.chest, eye);
  const d = _to.length();
  out.d = d;
  const range = rangeOverride ?? (litCabin() ? AI.RANGE_LIT : AI.RANGE_DIM);
  // an operator in plain view while firing is visible a lot further away (muzzle flash)
  const reach = o.fired ? Math.max(range, AI.RANGE_LIT) : range;
  if (d > reach || o.down && d > reach * 0.5) { out.visible = false; return out; }
  if (!wide) {
    _f.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const flat = Math.hypot(_to.x, _to.z) || 1;
    if ((_f.x * _to.x + _f.z * _to.z) / flat < COS_HALF && d > 1.2) { out.visible = false; return out; }
  }
  let v = los(eye, o.eye);
  if (v === null) { out.visible = !!out.v; return out; }
  if (!v) { const v2 = los(eye, o.chest); if (v2 !== null) v = v2; }
  out.v = v; out.visible = v;
  // crouched behind seat backs or a cart: partly hidden
  const cab = G.world.cabin, g = cab.gridAt ? cab.gridAt(o.pos.y) : cab.grid;
  out.low = v && o.crouch && !gridLOS(g, eye.x, eye.z, o.pos.x, o.pos.z, true);
  return out;
}

/**
 * The detection formula: meter units per second for an operator in view (Formulas and tuning). range and lit stand in
 * for the cabin lighting's when given (Mission 2: an operator in a weapon light's beam in a power cut is lit).
 */
export function seeRate(d, o, low, rangeOverride = null, litOverride = null) {
  const lit = litOverride ?? litCabin();
  const range = rangeOverride ?? (lit ? AI.RANGE_LIT : AI.RANGE_DIM);
  const distF = Math.pow(clamp(1 - d / range, 0, 1), 0.7);
  let lightF = lit ? 1.0 : 0.5;
  const al = G.world.airliner;
  if (o.fired || (al && al.strobeOn && !lit && Math.abs(o.pos.x) > 1.6) || (G.world.env && G.world.env.state && G.world.env.state.flash > 0.3)) lightF = 1.6;
  // NVG users with the lights off are harder to spot in the dark
  if (o.nvg && !lit && !o.fired) lightF *= 0.8;
  const stanceF = !o.crouch ? 1.0 : (low ? 0.45 : 0.6);
  const moveF = o.still ? 0.8 : (o.running ? 1.4 : 1.0);
  return (1 / AI.DETECT_TIME) * Math.max(distF, o.fired ? 0.35 : 0) * lightF * stanceF * moveF;
}
