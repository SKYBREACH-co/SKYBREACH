// Another player's operator, drawn from their packed state string. Snapshots are rendered 120 ms in the past and
// interpolated; past the newest one they extrapolate for up to 250 ms, then hold. Outside the airliner the rig copies the
// sender's root transform and clip; in the cabin it is rebuilt from position, view yaw and pitch, stance and weapon.
// The fields the AI's perception reads (pos, inCabin, crouch, downed, nvg, shieldUp, yaw, speed, running) live here too.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ROLES, UNLOCKS } from '../config.js';
import { buildCharacter } from '../models/characters.js';
import { buildWeapon, buildShield } from '../models/weapons.js';
import { Animator } from '../anim/animator.js';
import { CLIP_NAMES, getClip } from '../anim/clips.js';
import { LineMesh, HookMesh } from '../physics/grapple.js';
import { COCKPIT } from '../models/cockpit.js';
import { DEG, clamp, lerp, wrapAngle } from '../utils.js';

const W = CONFIG.weapons, AI = CONFIG.ai, CB = CONFIG.cabin;
const DELAY = 120, EXTRAP = 250, BUF = 24;
export const SUB = { menu: -1, lobby: 0, briefing: 0, ramp: 1, freefall: 2, grapple: 3, tow: 4, roof: 5, peek: 5, override: 5, rope: 5, interior: 6, downed: 7, kia: 8, out: 8, pilot: 9 };
const SUB_STATE = ['lobby', 'ramp', 'freefall', 'freefall', 'tow', 'roof', 'interior', 'interior', 'out', 'pilot'];
export const FLAG = { crouch: 1, aiming: 2, nvg: 4, firing: 8, reloading: 16, leanL: 32, leanR: 64, streamline: 128, lance: 256, shield: 512 };
// clips that the receiving side plays from its own events (hits, deaths, takedowns): never copied from the stream
export const LOCAL_CLIPS = /hitReact|death|takedown|choke|zipTie|revive/;

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();

export function cosmeticFor(kind, id, fallback) {
  const u = (UNLOCKS[kind] || []).find((x) => x.id === id);
  return (u && u.colour) || fallback;
}
/** Online helmet stripes: your own pick, except the default, which gives way to your seat's colour so the squad differs. */
export function stripeFor(cos, slot) {
  const seat = CONFIG.hud.STRIPES[slot % 4], id = cos && cos.stripe;
  if (!id || id === UNLOCKS.stripe[0].id) return seat;
  return cosmeticFor('stripe', id, seat);
}

/** "x,y,z,yaw,pitch,sub,anim,animT,hp,flags,ax,ay,az,len,roll,w" → a sample. */
export function parseState(s, t) {
  const f = s.split(',');
  if (f.length < 10) return null;
  const n = (i) => (f[i] === '' || f[i] === undefined ? NaN : +f[i]);
  return {
    t, x: n(0), y: n(1), z: n(2), yaw: n(3) * DEG, pitch: n(4) * DEG, sub: n(5) | 0, anim: f[6] === '' ? -1 : n(6) | 0, animT: n(7) || 0,
    hp: n(8) | 0, flags: n(9) | 0, ax: n(10), ay: n(11), az: n(12), len: n(13), roll: (n(14) || 0) * DEG, w: (n(15) | 0) || 0
  };
}

export class RemotePlayer {
  constructor(uid, d, slot) {
    this.id = uid; this.local = false;
    this.slot = slot;
    this.name = 'Operator'; this.role = 'breacher'; this.cosmetic = {};
    this.stripe = CONFIG.hud.STRIPES[slot % 4]; this.camo = 'night';
    this.ready = false; this.health = 100; this.state = 'lobby'; this.sub = 0;
    this.buf = [];
    this.pos = new THREE.Vector3(); this.yaw = 0; this.pitch = 0;
    this.inCabin = false; this.crouch = false; this.downed = false; this.nvg = false; this.shieldUp = false;
    this.speed = 0; this.running = false; this.flags = 0;
    this.downedLeft = null; this.downAt = 0; this.downLimit = 0;
    this.cine = false; this.member = null;
    this.fireT = 0; this.firingWas = false; this.shotT = 0;
    this.prevPos = new THREE.Vector3(); this.hasPrev = false;
    this.c = null; this.a = null;
    this.weaponMode = -1; this.guns = null;
    this.clock = null;          // the replay's ghosts run on its clock (ms) instead of the server's
    this.ghost = false;         // a replay ghost: drawn and heard, but it tells the mission nothing
    this.lineMesh = new LineMesh('#FF7A1A');
    this.hookMesh = new HookMesh();
    G.world.scene.add(this.lineMesh.mesh, this.hookMesh.group);
    this.apply(d);
  }

  // ---------------------------------------------------------------- the player node
  /** A change to rooms/{code}/players/{uid}: name, role, cosmetics, ready, downed clock and the packed state. */
  apply(d) {
    if (!d) return;
    this.name = String(d.name || 'Operator').slice(0, 16);
    if (d.role && ROLES[d.role]) this.role = d.role;
    this.ready = !!d.ready;
    this.lastD = d;
    const cos = d.cosmetic || {};
    const stripe = stripeFor(cos, this.slot);
    const camo = cos.camo || 'night';
    this.lineMesh.setColour(cosmeticFor('line', cos.line, '#FF7A1A'));
    this.cosmetic = cos;
    if (!this.c || stripe !== this.stripe || camo !== this.camo || d.role !== this.builtRole) { this.stripe = stripe; this.camo = camo; this.build(d.role); }
    if (d.down && d.downAt) { this.downLimit = d.down; this.downAt = d.downAt; } else { this.downLimit = 0; }
    if (d.s) {
      const smp = parseState(d.s, d.t || (G.net ? G.net.serverNow() : Date.now()));
      if (smp && (!this.buf.length || smp.t > this.buf[this.buf.length - 1].t)) {
        this.buf.push(smp);
        if (this.buf.length > BUF) this.buf.shift();
      }
    }
    if (d.dv && G.director && G.director.dive) G.director.dive.remoteAttitude(d.dv);
  }

  build(role) {
    const old = this.c;
    const parent = old && old.root.parent, vis = old ? old.root.visible : false;
    const c = buildCharacter('operator', { seed: 7 + this.slot * 31, stripe: this.stripe, camo: this.camo });
    c.root.name = 'remote:' + this.id;
    if (old) { c.root.position.copy(old.root.position); c.root.quaternion.copy(old.root.quaternion); if (parent) { parent.remove(old.root); parent.add(c.root); } old.dispose(); }
    c.root.visible = vis;
    this.c = c;
    this.a = new Animator(c, { seed: 7 + this.slot * 31 });
    c.animator = this.a;
    this.builtRole = role || this.role;
    this.guns = null; this.weaponMode = -1;
    if (this.member) { this.member.c = c; this.member.a = this.a; }
  }

  /** The briefing seats the squad: while the cinematic plays it drives this rig. */
  setState(name, data = {}) {
    if (name === 'briefing') { this.cine = true; this.member = data.member || null; this.weaponMode = -1; }
  }
  // the cinematic's player hooks (hook and line are the local player's own)
  get hook() { return { stow() {} }; }
  get line() { return { reset() {} }; }
  setSpace(space) { if (this.c.root.parent !== space) space.add(this.c.root); }

  // ---------------------------------------------------------------- weapons in the cabin
  /** 0 primary, 1 sidearm, 2 shield raised (the Pointman's P9 behind the shield). */
  setWeapons(mode) {
    if (mode === this.weaponMode) return;
    this.weaponMode = mode;
    const R = ROLES[this.role] || ROLES.breacher;
    if (!this.guns) {
      const shield = R.primary === 'shield';
      this.guns = { primary: shield ? null : buildWeapon(R.primary), sidearm: buildWeapon(R.sidearm || 'p9'), shield: shield ? buildShield() : null, primaryId: shield ? 'p9' : R.primary, sidearmId: R.sidearm || 'p9' };
    }
    const g = this.guns;
    if (mode < 0) { this.a.setWeapon(null); return; }
    if (g.shield) this.a.setWeapon(g.sidearm, 'shield', g.shield);
    else if (mode === 1) this.a.setWeapon(g.sidearm, 'pistol');
    else this.a.setWeapon(g.primary, 'rifle');
  }
  get gunId() { const g = this.guns; if (!g) return 'mk7'; return this.weaponMode === 1 || g.shield ? g.sidearmId : g.primaryId; }

  // ---------------------------------------------------------------- per step
  /** The sample to show now: interpolated 120 ms back, extrapolated up to 250 ms past the newest, then held. */
  sample(out) {
    const b = this.buf;
    if (!b.length) return null;
    const rt = this.clock ? this.clock() : (G.net ? G.net.serverNow() : Date.now()) - DELAY;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > rt) i--;
    const s1 = b[i], s0 = i > 0 ? b[i - 1] : null;
    Object.assign(out, s1);
    if (s0 && rt <= s1.t && s0.sub === s1.sub && s1.t > s0.t) {
      const k = clamp((rt - s0.t) / (s1.t - s0.t), 0, 1);
      this.mix(out, s0, s1, k);
      Object.assign(out, k < 0.5 ? { anim: s0.anim, animT: s0.animT + (rt - s0.t) / 1000, flags: s0.flags, w: s0.w } : {});
    } else if (rt > s1.t && s0 && s0.sub === s1.sub && s1.t > s0.t) {
      const ahead = Math.min(EXTRAP, rt - s1.t);
      this.mix(out, s0, s1, 1 + ahead / (s1.t - s0.t));
      out.animT = s1.animT + ahead / 1000;
    }
    return out;
  }
  mix(out, a, b, k) {
    out.x = lerp(a.x, b.x, k); out.y = lerp(a.y, b.y, k); out.z = lerp(a.z, b.z, k);
    out.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
    out.pitch = lerp(a.pitch, b.pitch, Math.min(1, k));
    out.roll = a.roll + wrapAngle(b.roll - a.roll) * Math.min(1, k);
    if (Number.isFinite(a.ax) && Number.isFinite(b.ax)) { out.ax = lerp(a.ax, b.ax, k); out.ay = lerp(a.ay, b.ay, k); out.az = lerp(a.az, b.az, k); }
  }

  step(dt) {
    const s = this.sample(this.cur || (this.cur = {}));
    if (!s) { if (this.c) this.c.root.visible = false; return; }
    const prevSub = this.sub;
    this.sub = s.sub; this.flags = s.flags; this.health = s.hp;
    this.state = SUB_STATE[s.sub] || 'out';
    this.inCabin = s.sub === 6 || s.sub === 7;
    this.downed = s.sub === 7;
    this.crouch = !!(s.flags & FLAG.crouch);
    this.nvg = !!(s.flags & FLAG.nvg);
    this.shieldUp = !!(s.flags & FLAG.shield);
    this.yaw = s.yaw; this.pitch = s.pitch;
    this.downedLeft = this.downed && this.downLimit ? Math.max(0, this.downLimit - ((G.net ? G.net.serverNow() : Date.now()) - this.downAt) / 1000) : null;
    // speed from the shown motion (feeds the locomotion blend and the AI's hearing)
    _v.set(s.x, s.y, s.z);
    if (this.hasPrev && prevSub === s.sub && dt > 0) {
      const sp = Math.hypot(_v.x - this.prevPos.x, _v.z - this.prevPos.z) / dt;
      this.speed += (Math.min(sp, 12) - this.speed) * Math.min(1, dt * 10);
    } else this.speed = 0;
    this.prevPos.copy(_v); this.hasPrev = true;
    this.running = this.speed > 3.2;
    if (this.inCabin || s.sub === 9) this.pos.copy(_v);
    // out of the fight: the mission's OUT list follows the stream
    const out = s.sub === 8;
    if (!this.ghost) { if (out) G.mission.outPlayers.add(this.id); else if (s.sub >= 0) G.mission.outPlayers.delete(this.id); }
    this.stepFire(s, dt);
  }

  /** Muzzle flashes and gunfire while their trigger is down; the host's AI hears it like any other shot. */
  stepFire(s, dt) {
    const firing = this.inCabin && !!(s.flags & FLAG.firing);
    if (!firing) { this.firingWas = false; return; }
    const def = W[this.gunId] || W.mk7;
    this.fireT -= dt;
    if (this.fireT > 0 && this.firingWas) return;
    this.firingWas = true;
    this.fireT = 60 / (def.rpm || 600);
    if (!this.c || !this.c.root.visible) return;
    const al = G.world.airliner;
    const muzzle = this.muzzleAF(_w);
    _d.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    if (G.fx) G.fx.muzzle(muzzle, _d, 1, !!def.suppressed);
    G.audio.sfx(this.gunId, { pos: al.toWorld(muzzle, new THREE.Vector3()), gain: 0.85, rate: 0.95 + Math.random() * 0.1 });
    this.a.kick(0.5);
    if (this.ghost) return;
    G.bus.emit('shot', { by: this.id, weapon: this.gunId, remote: true });
    G.bus.emit('noise', { pos: muzzle.clone(), radius: def.suppressed ? AI.HEAR.suppressed : AI.HEAR.loud, kind: 'shot', by: this.id });
  }
  muzzleAF(out) {
    const w = this.a.weapon, sk = w && w.userData.sockets && w.userData.sockets.muzzle;
    if (!sk) return out.set(this.pos.x, this.pos.y + 1.4, this.pos.z);
    w.updateMatrixWorld(true);
    _v.copy(sk.pos).applyMatrix4(w.matrixWorld);
    return G.world.airliner.toLocal(_v, out);
  }

  // ---------------------------------------------------------------- per frame
  frame(dt) {
    const s = this.cur, c = this.c;
    if (!c) return;
    if (this.cine) {
      // the cinematic owns the rig until the green light
      if (!G.cinematic) { this.cine = false; this.member = null; } else { c.updateNVG(dt); return; }
    }
    if (!s || s.sub < 0 || s.sub === 8) { c.root.visible = false; this.lineMesh.hide(); this.hookMesh.hide(); return; }
    const tr = G.world.transport, al = G.world.airliner, cab = G.world.cabin;
    const a = this.a;
    if (s.sub <= 5) {
      // exterior and bay: the sender's root transform in the transport's or the airliner's frame, and their clip
      this.setSpace(s.sub <= 1 ? tr.group : al.group);
      c.root.visible = true;
      c.root.position.set(s.x, s.y, s.z);
      c.root.quaternion.setFromEuler(_e.set(s.pitch, s.yaw, s.roll, 'YXZ'));
      if (this.weaponMode !== -1) this.setWeapons(-1);
      this.playClip(s);
      if (s.anim < 0) a.setLocomotion(this.speed, this.crouch);
      this.drawLine(s, dt);
    } else {
      this.lineMesh.hide(); this.hookMesh.hide();
      this.setSpace(cab.group);
      c.root.visible = cab.active;
      c.root.position.set(s.x, s.sub === 9 ? CB.FLOOR_Y : s.y, s.z);
      c.root.quaternion.setFromAxisAngle(_v.set(0, 1, 0), s.yaw);
      if (s.sub === 9) {
        this.setWeapons(-1);
        a.setBase('pilotSeated');
      } else if (this.downed) {
        this.setWeapons(-1);
        a.setBase(this.speed > 0.1 ? 'downedCrawl' : 'downed');
      } else {
        a.combat = true;
        if (this.actionClip && !a.isPlaying(this.actionClip)) this.actionClip = null;
        if (!this.actionClip) { this.setWeapons(s.flags & FLAG.shield ? 2 : s.w === 1 ? 1 : 0); a.setBase(null); }
        a.setLocomotion(this.speed, this.crouch);
        a.setLowReady(!(s.flags & (FLAG.aiming | FLAG.firing)));
        a.setAim(s.pitch, 1);
        a.setLean(s.flags & FLAG.leanL ? -1 : s.flags & FLAG.leanR ? 1 : 0);
      }
      if (s.flags & FLAG.lance && G.fx && cab.active && Math.random() < 0.6) G.fx.lance(_w.set(COCKPIT.DOOR_X[1] - 0.05, CB.FLOOR_Y + 0.25 + 1.65 * Math.random(), COCKPIT.Z_DOOR + 0.03), _d.set(0, 0, -1), 1);
    }
    c.setNVG(this.nvg);
    a.update(dt);
    c.updateNVG(dt);
  }

  /** Copy the sender's clip (base or full layer), keeping its time within a third of a second. */
  playClip(s) {
    const a = this.a;
    if (s.anim < 0 || s.anim >= CLIP_NAMES.length) {
      if (a.full.cur && a.full.cur.clip && !LOCAL_CLIPS.test(a.full.cur.clip.name)) a.stop('full', 0.2);
      a.setBase(null);
      return;
    }
    const name = CLIP_NAMES[s.anim];
    if (LOCAL_CLIPS.test(name)) return;
    const clip = getClip(name);
    if (!clip) return;
    const slot = clip.layer === 'base' || !clip.layer ? a.base : clip.layer === 'full' ? a.full : a.upper;
    const cur = slot.cur;
    if (!cur || !cur.clip || cur.clip.name !== name) {
      if (slot === a.base) a.setBase(name, { time: s.animT }); else { a.play(name, { time: s.animT }); if (a.base.cur && !a.base.cur.loco) a.setBase(null); }
    } else if (Math.abs((cur.time || 0) - s.animT) > 0.35 && clip.duration && s.animT < clip.duration) cur.time = s.animT;
  }

  /** Their hook and line, from the anchor and length in the stream. */
  drawLine(s, dt) {
    if (!(s.sub === 3 || s.sub === 4) || !Number.isFinite(s.ax)) { this.lineMesh.hide(); this.hookMesh.hide(); return; }
    const al = G.world.airliner;
    al.toWorld(_w.set(s.ax, s.ay, s.az), _w);
    this.c.joints.chest.updateMatrixWorld(true);
    this.c.joints.chest.getWorldPosition(_v);
    this.hookMesh.place(_w, null, null, dt);
    const d = _v.distanceTo(_w);
    this.lineMesh.update(_v, _w, s.len > 0 ? Math.max(0, s.len - d) : 1.5, 0, dt);
  }

  /** Their half of a paired action seen on this screen (takedown, choke, zip-tie, revive). */
  playAction(clip) {
    if (!this.a || !this.inCabin) return;
    this.setWeapons(-1);
    this.a.play(clip, { fade: 0.1 });
    // the frame loop re-arms them once the clip is over (weapons stay off while it plays)
    this.actionClip = clip;
  }

  dispose() {
    if (this.c && this.c.root.parent) this.c.root.parent.remove(this.c.root);
    G.world.scene.remove(this.lineMesh.mesh, this.hookMesh.group);
    if (this.c) this.c.dispose();
    if (!this.ghost) G.mission.outPlayers.delete(this.id);
  }
}
