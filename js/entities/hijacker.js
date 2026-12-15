// Hijackers and Voss: the body side (rig, weapon, health, armour, hit reactions, the three death types, ragdolls,
// takedowns, choke-outs, surrender and zip-ties, corpses that stay all mission). The brain (patrols, detection,
// cover, shooting, morale) attaches as this.brain and is ticked from step().
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { buildCharacter } from '../models/characters.js';
import { buildWeapon } from '../models/weapons.js';
import { Animator } from '../anim/animator.js';
import { Ragdoll } from '../anim/ragdoll.js';
import { CELL } from '../physics/collision.js';
import { clamp } from '../utils.js';

const AI = CONFIG.ai, GO = CONFIG.gore, CB = CONFIG.cabin;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
const LEGS = new Set(['thighL', 'thighR', 'shinL', 'shinR']);
const TORSO = new Set(['chest', 'belly']);

/** Keep a ragdoll particle (AF position, radius) inside the cabin: hull trim, walls and monuments, seat and cart tops. */
export function cabinCollide(pos, r) {
  const cab = G.world.cabin;
  if (cab.collide) return cab.collide(pos, r);
  let moved = false;
  const s = cab.section(pos.z), dy = pos.y - s.cy, rr = Math.hypot(pos.x, dy), lim = s.r - r;
  if (rr > lim) { const k = lim / rr; pos.x *= k; pos.y = s.cy + dy * k; moved = true; }
  if (pos.y > CB.CEIL_Y - r) { pos.y = CB.CEIL_Y - r; moved = true; }
  const g = cab.grid, c = g.col(pos.x), w = g.row(pos.z);
  if (!g.inside(c, w)) return moved;
  const v = g.data[w * g.cols + c];
  if (v === CELL.FREE || v === CELL.CURTAIN) return moved;
  const top = v === CELL.WALL ? 99 : v === CELL.SEAT ? CB.FLOOR_Y + CB.SEAT_BACK_H * 0.55 : CB.FLOOR_Y + 0.95;
  if (pos.y - r >= top) return moved;
  // close to a low top: rest on it; otherwise leave through the nearest free neighbour
  if (top < 50 && top - (pos.y - r) < 0.22) { pos.y = top + r; return true; }
  let best = null, bd = 1e9;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cc = c + dc, rr2 = w + dr;
    if (!g.inside(cc, rr2)) continue;
    const vv = g.data[rr2 * g.cols + cc];
    if (vv !== CELL.FREE && vv !== CELL.CURTAIN) continue;
    const fx = dc ? g.x0 + (dc > 0 ? (c + 1) * g.cell : c * g.cell) : pos.x;
    const fz = dr ? g.z0 + (dr > 0 ? (w + 1) * g.cell : w * g.cell) : pos.z;
    const d = Math.abs(fx - pos.x) + Math.abs(fz - pos.z);
    if (d < bd) { bd = d; best = [fx + dc * 0.01, fz + dr * 0.01]; }
  }
  if (best) { pos.x = best[0]; pos.z = best[1]; return true; }
  return moved;
}

let NEXT_ID = 1;

export class Hijacker {
  /** opts: { id, slot, kind: 'hijacker' | 'voss', weapon: 'smg' | 'pistol', pos (AF feet), yaw, seed } */
  constructor(opts = {}) {
    this.id = opts.id || 'h' + (NEXT_ID++);
    this.slot = opts.slot || null;
    this.kind = opts.kind || 'hijacker';
    this.c = buildCharacter(opts.model || this.kind, Object.assign({ seed: opts.seed ?? Math.floor(Math.random() * 1e6) }, opts.modelOpts));
    this.c.root.name = this.id;
    this.a = new Animator(this.c, { seed: opts.seed ?? 3 });
    this.c.animator = this.a;
    this.a.combat = true;
    this.weaponId = opts.weapon || (this.kind === 'voss' ? 'pistol' : 'smg');
    this.weapon = buildWeapon(this.weaponId);
    this.a.setWeapon(this.weapon, /pistol/i.test(this.weaponId) ? 'pistol' : 'rifle');
    this.a.setLocoClips('idle', 'patrolWalk', 'run');
    // in the cabin's group: hidden with the cabin outside, drawn with it inside
    (opts.parent || (G.world.cabin ? G.world.cabin.group : G.world.airliner.group)).add(this.c.root);
    this.pos = (opts.pos || new THREE.Vector3(0, CB.FLOOR_Y, 0)).clone();
    this.pos.y = opts.floorY ?? CB.FLOOR_Y;
    this.floorY = this.pos.y;        // the deck he stands on (Mission 2's tower has several)
    this.grid = opts.grid || null;   // that deck's collision grid (null: the cabin's)
    this.yaw = opts.yaw || 0;
    this.maxHealth = this.kind === 'voss' ? AI.VOSS_HEALTH : AI.HEALTH;
    this.health = this.maxHealth;
    this.state = 'active';       // active | wounded | dying | dead | surrender | unconscious | cuffed | held (takedown / choke in progress)
    this.alive = true;
    this.hittable = true;
    this.aware = false;          // the brain sets this; takedowns need an unaware target
    this.morale = 100;
    this.flashed = 0;
    this.woundedT = 0;
    this.ragdoll = null;
    this.corpseAt = 0;
    this.lastHit = null;
    this.brain = null;
    this.speed = 0; this.crouch = false;
    // online clients: a puppet of the host's hijacker (no brain of his own; the host's stream moves him)
    this.puppet = G.mode === 'client';
    this.place();
    this.a.update(0);
  }

  get hostile() { return this.alive && (this.state === 'active' || this.state === 'wounded'); }
  get downed() { return !this.alive || this.state === 'unconscious' || this.state === 'cuffed'; }
  /** Chest and head in AF (for aim assist, AI sight lines and the HUD). */
  // (the joint's own world matrix and its parents': updateMatrixWorld(true) would also redo every mesh, the arms
  // and the head hung below it, for each hostile at every step of the aim assist)
  chestAF(out) { this.c.joints.chest.updateWorldMatrix(true, false); return G.world.airliner.toLocal(_w.set(0, 0.14, 0).applyMatrix4(this.c.joints.chest.matrixWorld), out); }
  headAF(out) { this.c.joints.head.updateWorldMatrix(true, false); return G.world.airliner.toLocal(_w.set(0, 0.1, 0).applyMatrix4(this.c.joints.head.matrixWorld), out); }
  forward(out) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  place() { this.c.root.position.copy(this.pos); this.c.root.rotation.set(0, this.yaw, 0); }

  // ---------------------------------------------------------------- damage
  /** A HitInfo from combat (damage already carries the weapon and part multipliers). Returns true if it killed. */
  takeHit(h) {
    if (this.kind === 'voss' && TORSO.has(h.part)) h.damage *= AI.VOSS_ARMOUR;
    const wasAlive = this.alive;
    if (this.alive) {
      // a surrendered or knocked-out man is still a man: rounds still kill
      this.health -= h.damage;
      h.lethal = this.health <= 0;
    } else h.lethal = false;
    this.lastHit = h;
    const g = G.gore ? G.gore.onHit(h) : {};
    if (wasAlive && (g.headDestroyed || g.severed)) h.lethal = true;
    if (!wasAlive) { this.corpseHit(h); return false; }
    if (h.lethal) { this.die(h, g); return true; }
    // survivable: flinch (a mission's heavier men flinch less: this.flinch), lose morale, maybe drop on a leg hit
    const fwd = this.forward(_d);
    const front = fwd.dot(h.dir) < 0 ? 1 : -1, fk = this.flinch ?? 1;
    this.a.hit(front, (Math.random() - 0.5), clamp(h.damage / 30, 0.4, 1.2) * fk);
    if (fk >= 0.5) this.a.play(front > 0 ? 'hitReactFront' : 'hitReactBack', { fade: 0.05 });
    if (this.brain && this.brain.onHurt && !this.puppet) this.brain.onHurt(h);
    G.bus.emit('hijacker:hurt', { id: this.id, part: h.part, damage: h.damage, by: h.by });
    return false;
  }

  /** The three deaths: headshots go limp at once, legs drop him wounded for 6 s, everything else staggers 0.3 s. */
  die(h, g = {}) {
    this.alive = false;
    this.health = 0;
    const by = h.by;
    G.bus.emit('hijacker:down', { id: this.id, kind: this.kind, by, part: h.part, weapon: h.weapon, headshot: h.part === 'head', head: !!g.headDestroyed, knife: h.weapon === 'knife', pos: this.pos.clone() });
    if (this.brain && this.brain.onDeath && !this.puppet) this.brain.onDeath(h);
    if (h.part === 'head' || g.headDestroyed || h.blast || h.weapon === 'knife' && h.damage >= 100) { this.startRagdoll(h); return; }
    if (LEGS.has(h.part) && !g.severed && this.state !== 'held') {
      // still alive enough to shoot from the floor for 6 s unless finished
      this.alive = true; this.health = 1;
      this.state = 'wounded'; this.woundedT = AI.WOUNDED_TIME;
      this.a.stopAll(0.15);
      this.a.setBase('woundedFloorShoot', { fade: 0.2 });
      G.audio.sfx('bodyFall', { pos: G.world.airliner.toWorld(this.pos, new THREE.Vector3()), gain: 0.7 });
      this.crawlDir = h.dir.clone().setY(0).normalize();
      return;
    }
    this.state = 'dying';
    this.a.stopAll(0.05);
    this.staggerDir = h.dir.clone().setY(0).normalize();
    this.staggerT = 0;
    this.a.play('deathStagger', { fade: 0.05 });
    const off = this.a.on((name) => { if (name === 'ragdoll') { off(); if (!this.ragdoll) this.startRagdoll(h); } });
    this.pendingRagdoll = { h, t: 0.32 };
  }

  /** Finish a wounded man, or let him bleed out. */
  finish(h) { this.alive = false; this.state = 'dying'; this.startRagdoll(h || this.lastHit); }

  startRagdoll(h) {
    if (this.ragdoll) return;
    this.alive = false;
    this.state = 'dead';
    this.pendingRagdoll = null;
    this.dropWeapon(h ? h.dir : null);
    this.c.root.updateMatrixWorld(true);
    const dir = h && h.dir ? _d.copy(h.dir) : _d.set(0, 0, 0);
    // a blast throws the whole body (h.velocity, its impulse over the body's mass) instead of the round's push
    this.ragdoll = Ragdoll.fromPose(this.c, { dir: h && h.velocity ? null : dir, velocity: h && h.velocity, damage: h ? h.damage : 30, part: h ? h.part : 'chest', floorY: this.floorY, collide: cabinCollide });
    this.ragdoll.onFreeze = () => this.onRagdollFrozen();
    this.corpseAt = G.time;
    G.audio.sfx('bodyFall', { pos: G.world.airliner.toWorld(this.pos, new THREE.Vector3()), gain: 0.8, delay: 0.5 });
    Hijacker.corpses.push(this);
    // the oldest corpses beyond 20 become static meshes
    if (Hijacker.corpses.length > GO.CORPSE_FREEZE_AFTER) {
      for (let i = 0; i < Hijacker.corpses.length - GO.CORPSE_FREEZE_AFTER; i++) Hijacker.corpses[i].freezeStatic();
    }
    G.bus.emit('kill', { id: this.id });
  }

  onRagdollFrozen() {
    // a pool grows under the chest (Full and Reduced)
    if (G.gore) {
      this.c.joints.chest.updateMatrixWorld(true);
      const p = G.world.airliner.toLocal(this.c.joints.chest.getWorldPosition(_w), _v);
      G.gore.pool(p.x, p.z, this.floorY);
    }
  }

  freezeStatic() {
    if (this.static) return;
    if (this.ragdoll && !this.ragdoll.frozen) return;
    this.static = true;
    this.c.root.updateMatrixWorld(true);
    this.c.root.traverse((o) => { o.matrixAutoUpdate = false; });
  }

  /** A round into a corpse: gore (and dismemberment) only. */
  corpseHit(h) {
    if (this.static) { this.c.root.traverse((o) => { o.matrixAutoUpdate = true; }); this.static = false; }
  }

  dropWeapon(dir) {
    const w = this.weapon;
    if (!w || !w.parent) return;
    this.a.setWeapon(null);
    if (!G.gore) return;
    w.updateMatrixWorld(true);
    const m = new THREE.Matrix4().copy(G.gore.group.matrixWorld).invert().multiply(w.matrixWorld);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 1.5, 1, (Math.random() - 0.5) * 1.5);
    if (dir) vel.addScaledVector(dir, 1.2);
    const gb = G.gore.addGib(w, pos, q, vel, 0.05);
    gb.clean = true;
    this.droppedWeapon = w;
  }

  // ---------------------------------------------------------------- takedowns, surrender and zip-ties
  /** Paired lethal takedown: the victim's half (2.4 s, spray at 0.6 s, lowered to the floor quietly). */
  takedownLethal(attacker) {
    this.state = 'held'; this.hittable = false;
    this.a.stopAll(0.1); this.a.setBase(null);
    this.a.play('takedownVictim', { fade: 0.1 });
    const dir = attacker.forwardAF ? attacker.forwardAF(new THREE.Vector3()) : this.forward(new THREE.Vector3());
    const off = this.a.on((name) => {
      if (name === 'stiffen' && G.gore) G.gore.takedownSpray(this, dir, !!attacker.local);
      if (name === 'ragdoll') {
        off();
        this.hittable = true;
        this.alive = false; this.health = 0;
        G.bus.emit('hijacker:down', { id: this.id, kind: this.kind, by: attacker.id, part: 'neck', weapon: 'knife', takedown: true, pos: this.pos.clone() });
        this.startRagdoll({ dir: _d.set(0, -1, 0), damage: 0, part: 'chest' });
      }
    });
  }
  /** Arrest takedown: choked out (2 s), then lies unconscious until zip-tied. */
  choke(attacker) {
    this.state = 'held'; this.hittable = false;
    this.a.stopAll(0.1); this.a.setBase(null);
    this.a.play('chokeVictim', { fade: 0.1 });
    const off = this.a.on((name) => {
      if (name === 'unconscious') {
        off();
        this.state = 'unconscious'; this.hittable = true; this.aware = false;
        this.dropWeapon(null);
        this.a.setBase('downed', { fade: 0.3 });
        G.bus.emit('hijacker:subdued', { id: this.id, by: attacker.id, how: 'choke' });
      }
    });
  }
  /** Hands up and kneel (morale broke). fake: draws a hidden pistol if not zip-tied within 3 s (Tier One). */
  surrender(fake = false) {
    if (!this.hostile) return;
    this.state = 'surrender'; this.fake = fake; this.surrenderT = 0;
    this.dropWeapon(null);
    this.a.stopAll(0.2);
    this.a.setBase('surrenderKneel', { fade: 0.4 });
    G.bus.emit('hijacker:surrender', { id: this.id, fake });
  }
  canZipTie() { return this.alive && (this.state === 'surrender' || this.state === 'unconscious'); }
  zipTie(by) {
    const wasUnconscious = this.state === 'unconscious';
    this.state = 'held';
    this.a.play('zipTieVictim', { fade: 0.15 });
    this.zipT = CONFIG.weapons.ZIPTIE_TIME;
    this.zipBy = by;
    this.zipLie = wasUnconscious;
  }

  // ---------------------------------------------------------------- per step
  step(dt) {
    if (this.static) return;
    if (this.flashed > 0) this.flashed = Math.max(0, this.flashed - dt);
    if (this.state === 'dying' && !this.ragdoll) {
      // stagger in the shot direction, then ragdoll (the clip's event, or this timer as a backstop)
      this.staggerT += dt;
      if (this.staggerT < 0.3) { this.pos.addScaledVector(this.staggerDir, dt * 0.5); this.place(); }
      if (this.pendingRagdoll) { this.pendingRagdoll.t -= dt; if (this.pendingRagdoll.t <= 0) this.startRagdoll(this.pendingRagdoll.h); }
    }
    if (this.state === 'wounded') {
      this.woundedT -= dt;
      // drags himself back for the first 2 s, leaving a smear
      if (this.woundedT > AI.WOUNDED_TIME - 2 && this.crawlDir) {
        const nx = this.pos.x + this.crawlDir.x * 0.25 * dt, nz = this.pos.z + this.crawlDir.z * 0.25 * dt;
        const g = this.grid || G.world.cabin.grid;
        if (g.walkable(g.col(nx), g.row(nz))) {
          this.pos.x = nx; this.pos.z = nz; this.place();
          this.trailD = (this.trailD || 0) + 0.25 * dt;
          if (this.trailD > 0.3 && G.gore) { this.trailD = 0; G.gore.trail(this.pos.x, this.pos.z, this.crawlDir.x, this.crawlDir.z, this.floorY); }
        }
      }
      // a puppet waits for the host's word (with a backstop if it never comes)
      if (this.woundedT <= (this.puppet ? -3 : 0)) this.finish(this.lastHit);
    }
    if (this.state === 'held' && this.zipT !== undefined && this.zipT > 0) {
      this.zipT -= dt;
      if (this.zipT <= 0) {
        this.state = 'cuffed'; this.zipT = undefined;
        this.a.setBase(this.zipLie ? 'downed' : 'cuffedKneel', { fade: 0.3 });
        G.bus.emit('arrest', { id: this.id, by: this.zipBy });
      }
    }
    if (this.state === 'surrender') {
      this.surrenderT += dt;
      if (this.fake && !this.puppet && this.surrenderT > AI.FAKE_WINDOW && this.brain && this.brain.onFakeSurrender) this.brain.onFakeSurrender();
    }
    if (this.brain && !this.puppet && (this.alive || this.state === 'held')) this.brain.step(dt);
    if (!this.ragdoll) {
      this.place();
      this.a.setLocomotion(this.speed, this.crouch);
      this.a.update(dt);
    }
  }

  dispose() {
    if (this.ragdoll) { const i = Ragdoll.active.indexOf(this.ragdoll); if (i >= 0) Ragdoll.active.splice(i, 1); }
    if (this.brain && this.brain.hostage) this.brain.releaseHostage();
    if (this.c.root.parent) this.c.root.parent.remove(this.c.root);
    if (this.droppedWeapon && this.droppedWeapon.parent) this.droppedWeapon.parent.remove(this.droppedWeapon);
    const i = Hijacker.corpses.indexOf(this); if (i >= 0) Hijacker.corpses.splice(i, 1);
    this.c.dispose();
  }
}
Hijacker.corpses = [];
