// Cinematic Replay (Director Mode) and photo mode.
// Recorder: from the green light to the end of the dive, 20 times a second, it keeps the world's moving parts (the
// transport and airliner transforms, the cabin's doors, curtains, lights and masks, the hatch, the ramp and the dawn),
// every operator's packed state (the same compact sample the network sends, so a replayed operator is just a
// RemotePlayer driven by the replay's clock), and every other character's pose (root, the 19 rig joints and the
// weapon and shield transforms) in chunked typed arrays, plus the hijackers' shots and every dismemberment's time.
// Director: after the debrief the mission plays back with the simulation paused. Scrub the timeline, play from 0.1x
// to 2x, and film it with a follow, orbit, free-fly or dolly camera; hide the interface, letterbox to 2.39:1, show a
// 9:16 framing guide, add depth of field (High and Ultra) and film grain, and override the time of day.
// Photo mode (solo): from the pause menu, the same free camera and options over the frozen moment.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG } from './config.js';
import { JOINTS } from './models/characters.js';
import { RemotePlayer, cosmeticFor } from './entities/remote.js';
import { SmokeTrails } from './entities/smoke.js';
import { clamp, lerp, damp, el, formatTime, easeInOut, DEG } from './utils.js';

const R = CONFIG.replay, CB = CONFIG.cabin;
const DT = 1 / R.HZ, SH = 8, CH = 1 << SH;   // 256 samples a chunk
const NJ = JOINTS.length;
const NF_NPC = 26;          // root p3 q4 · pelvis p3 · weapon p3 q4 · shield p3 q4 · flags · held until
const NEAR2 = 14 * 14;      // characters this close to an operator are kept at the full rate, the rest at a quarter
const SPARSE = 4;
const NF_OP = 16;           // x y z yaw pitch sub anim animT hp flags ax ay az len roll w (the packed state)
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const CAMS = ['follow', 'orbit', 'free', 'dolly'];
const CAM_NAME = { follow: 'FOLLOW', orbit: 'ORBIT', free: 'FREE', dolly: 'DOLLY' };
const TOD = [['auto', 'AS FLOWN', null], ['night', 'NIGHT', 0], ['predawn', 'PRE-DAWN', 0.2], ['dawn', 'DAWN', 0.6], ['sunrise', 'SUNRISE', 1]];
const MODES = ['silent', 'alarm', 'dive', 'dark'];
const F_VIS = 1, F_LOD = 2, F_WATT = 4, F_WVIS = 8, F_SATT = 16, F_SVIS = 32;

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

// ---------------------------------------------------------------- chunked sample storage
class Track {
  constructor(nf, nq = 0) { this.nf = nf; this.nq = nq; this.n = 0; this.t = []; this.F = []; this.Q = []; }
  push(t) {
    const i = this.n++, c = i >> SH;
    if (!this.F[c]) { this.F[c] = new Float32Array(CH * this.nf); if (this.nq) this.Q[c] = new Int16Array(CH * this.nq); }
    this.t[i] = t;
    return i;
  }
  F_(i) { return this.F[i >> SH]; }
  Q_(i) { return this.Q[i >> SH]; }
  fo(i) { return (i & (CH - 1)) * this.nf; }
  qo(i) { return (i & (CH - 1)) * this.nq; }
  /** The last sample at or before t, or −1. */
  find(t) {
    const a = this.t;
    if (!this.n || t < a[0]) return -1;
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid] <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }
  truncate(t) { const i = this.find(t); this.n = i + 1; this.t.length = this.n; this.F.length = this.n ? (this.n - 1 >> SH) + 1 : 0; this.Q.length = this.nq ? this.F.length : 0; }
  bytes() { return this.F.length * CH * this.nf * 4 + this.Q.length * CH * this.nq * 2 + this.n * 8; }
}

/** The world sample's layout depends on the cabin (curtains and lavatories). */
function worldLayout() {
  const cab = G.world.cabin;
  const lavIds = Object.keys(cab.lavs);
  const L = { tr: 0, al: 7, active: 14, mode: 15, stair: 16, cockpit: 17, masks: 18, hatch: 19, ramp: 20, door: 21, dawn: 22, curtains: 23 };
  L.lavs = L.curtains + cab.curtains.length;
  L.n = L.lavs + lavIds.length;
  L.lavIds = lavIds;
  return L;
}

// ---------------------------------------------------------------- the recorder
export const Recorder = {
  on: false, t0: 0, next: 0, dur: 0, checks: 0, thin: false, world: null, L: null, ops: new Map(), npcs: new Map(), events: [], cps: {},
  init() {
    const bus = G.bus;
    bus.on('greenLight', () => this.start());
    bus.on('checkpoint', (d) => { if (this.on && this.cps[d.id] === undefined) this.cps[d.id] = this.now(); });
    bus.on('checkpoint:restart', (d) => { if (this.on || this.dur) this.truncate(this.cps[d.id] ?? 0); });
    bus.on('npc:shot', (d) => { if (this.on) this.events.push({ t: this.now(), k: 'shot', id: 'h:' + d.id }); });
    bus.on('mission:complete', () => this.stop());
    bus.on('mission:reset', () => this.clear());
  },
  now() { return G.time - this.t0; },
  get ready() { return !this.on && this.dur > 2 && this.world && this.world.n > 2; },
  clear() {
    this.on = false; this.dur = 0; this.world = null; this.ops.clear(); this.npcs.clear(); this.events.length = 0; this.cps = {};
  },
  start() {
    if (!G.world.cabin) return;
    this.clear();
    this.on = true; this.t0 = G.time; this.next = 0; this.checks = 0; this.thin = false;
    this.L = worldLayout();
    this.world = new Track(this.L.n);
  },
  stop() { if (!this.on) return; this.on = false; this.dur = this.now(); },
  truncate(t) {
    this.world && this.world.truncate(t);
    for (const o of this.ops.values()) o.tr.truncate(t);
    for (const n of this.npcs.values()) n.tr.truncate(t);
    this.events = this.events.filter((e) => e.t <= t);
    for (const k in this.cps) if (this.cps[k] > t) delete this.cps[k];
    this.next = t + DT;
    // the timeline carries on from the checkpoint, without a gap
    if (this.on) this.t0 = G.time - t;
    else this.dur = Math.min(this.dur, t);
  },
  /** Per frame, after the gameplay has posed everything and before it is drawn. */
  frame() {
    if (!this.on || G.paused) return;
    const t = this.now();
    if (t < this.next) return;
    if (t > R.MAX_SECONDS) { this.stop(); return; }
    // a memory budget: past 60% of it every character drops to a quarter rate; at the budget the recording ends there
    if ((++this.checks & 31) === 0) {
      const mb = this.bytes() / 1048576;
      if (mb > R.MAX_MB) { this.stop(); return; }
      this.thin = mb > R.MAX_MB * 0.6;
    }
    this.next = Math.max(this.next + DT, t);
    this.captureWorld(t);
    this.captureOps(t);
    this.captureNpcs(t);
  },
  bytes() {
    let b = this.world ? this.world.bytes() : 0;
    for (const o of this.ops.values()) b += o.tr.bytes();
    for (const n of this.npcs.values()) b += n.tr.bytes();
    return b;
  },

  captureWorld(t) {
    const W = this.world, L = this.L, i = W.push(t), F = W.F_(i), o = W.fo(i);
    const tr = G.world.transport, al = G.world.airliner, cab = G.world.cabin, env = G.world.env;
    tr.group.position.toArray(F, o + L.tr); tr.group.quaternion.toArray(F, o + L.tr + 3);
    al.group.position.toArray(F, o + L.al); al.group.quaternion.toArray(F, o + L.al + 3);
    F[o + L.active] = cab.active ? 1 : 0;
    F[o + L.mode] = Math.max(0, MODES.indexOf(cab.mode));
    F[o + L.stair] = cab.stair.open || 0;
    F[o + L.cockpit] = cab.cockpitDoor.t || 0;
    F[o + L.masks] = cab.masks.on ? 1 : 0;
    F[o + L.hatch] = al.state.hatchOpen || 0;
    F[o + L.ramp] = tr.state.ramp || 0;
    F[o + L.door] = tr.state.door || 0;
    F[o + L.dawn] = env.state.dawn || 0;
    for (let k = 0; k < cab.curtains.length; k++) { const c = cab.curtains[k]; F[o + L.curtains + k] = c.breached ? 1 : c.open; }
    for (let k = 0; k < L.lavIds.length; k++) F[o + L.lavs + k] = cab.lavs[L.lavIds[k]].open || 0;
  },

  /** Every operator: the local one packs their own state; the others' last shown sample is copied. */
  captureOps(t) {
    const p = G.local, on = G.online;
    if (p && on) {
      const s = on.packLocal();
      if (s) this.pushOp(t, G.localId || 'local', p, s);
    }
    if (on && on.active) for (const r of on.remotes.values()) if (r.cur && r.cur.sub !== undefined) this.pushOp(t, r.id, r, null, r.cur);
  },
  pushOp(t, id, who, str, cur) {
    let o = this.ops.get(id);
    if (!o) {
      const look = { name: who.name || 'Operator', role: who.role, cosmetic: (who.local ? G.save.cosmetic : who.cosmetic) || {}, slot: who.slot || 0 };
      o = Object.assign({ id, tr: new Track(NF_OP) }, look);
      this.ops.set(id, o);
    }
    const i = o.tr.push(t), F = o.tr.F_(i), b = o.tr.fo(i);
    if (str) {
      const f = str.split(',');
      for (let k = 0; k < NF_OP; k++) F[b + k] = f[k] === '' || f[k] === undefined ? NaN : +f[k];
      F[b + 6] = f[6] === '' ? -1 : +f[6];
    } else {
      // a shown sample is in radians; the packed form is in degrees
      F[b] = cur.x; F[b + 1] = cur.y; F[b + 2] = cur.z; F[b + 3] = cur.yaw / DEG; F[b + 4] = cur.pitch / DEG; F[b + 5] = cur.sub;
      F[b + 6] = cur.anim; F[b + 7] = cur.animT; F[b + 8] = cur.hp; F[b + 9] = cur.flags; F[b + 10] = cur.ax; F[b + 11] = cur.ay;
      F[b + 12] = cur.az; F[b + 13] = cur.len; F[b + 14] = (cur.roll || 0) / DEG; F[b + 15] = cur.w || 0;
    }
  },

  /** Hijackers, the crew and Mercer: their rig's pose, skipped while it has not moved. */
  captureNpcs(t) {
    // where the operators are in the cabin (the camera will mostly be near them)
    const ops = this.opsAt || (this.opsAt = []);
    ops.length = 0;
    const p = G.local;
    if (p && p.cc && p.state === 'interior') ops.push(p.cc.pos);
    if (G.online && G.online.active) for (const r of G.online.remotes.values()) if (r.inCabin) ops.push(r.pos);
    this.tick = (this.tick || 0) + 1;
    const all = this.tick % SPARSE === 0;
    for (const h of G.hijackers) this.capturePose(t, 'h:' + h.id, h, all, ops);
    for (const c of G.crew) this.capturePose(t, 'c:' + c.id, c, all, ops);
    if (G.world.mercer) this.capturePose(t, 'mercer', G.world.mercer, true, ops);
  },
  capturePose(t, key, who, all, ops) {
    const c = who.c;
    if (!c || !c.root.parent) return;
    let n = this.npcs.get(key);
    if (n && n.tr.n && !all) {
      if (this.thin) return;
      const rp = c.root.position;
      let near = false;
      for (const o of ops) if ((o.x - rp.x) ** 2 + (o.z - rp.z) ** 2 < NEAR2) { near = true; break; }
      if (!near) return;
    }
    if (!n) { n = { key, who, c, tr: new Track(NF_NPC, NJ * 4) }; this.npcs.set(key, n); }
    n.c = c; n.who = who;
    // a dismemberment is stamped with the replay's clock the first time it is seen (the clock shifts on a restart)
    if (c.cuts) for (const cut of c.cuts) if (cut.rt === undefined) cut.rt = t;
    const tr = n.tr, prev = tr.n - 1;
    const i = tr.push(t), F = tr.F_(i), o = tr.fo(i), Q = tr.Q_(i), qo = tr.qo(i);
    c.root.position.toArray(F, o); c.root.quaternion.toArray(F, o + 3);
    c.joints.pelvis.position.toArray(F, o + 7);
    let flags = (c.root.visible ? F_VIS : 0) | (c.scaleRoot.visible ? F_LOD : 0);
    const a = who.a, w = a && a.weapon ? a.weapon : who.weapon || who.droppedWeapon || null, sh = a && a.shield ? a.shield : null;
    if (w && w.parent) { flags |= F_WVIS * (w.visible ? 1 : 0); if (w.parent === c.root) { flags |= F_WATT; w.position.toArray(F, o + 10); w.quaternion.toArray(F, o + 13); } else this.afPose(w, F, o + 10); }
    if (sh && sh.parent) { flags |= F_SVIS * (sh.visible ? 1 : 0); if (sh.parent === c.root) { flags |= F_SATT; sh.position.toArray(F, o + 17); sh.quaternion.toArray(F, o + 20); } else this.afPose(sh, F, o + 17); }
    F[o + 24] = flags; F[o + 25] = t;
    for (let j = 0; j < NJ; j++) {
      const q = c.joints[JOINTS[j]].quaternion, b = qo + j * 4;
      Q[b] = Math.round(q.x * 32767); Q[b + 1] = Math.round(q.y * 32767); Q[b + 2] = Math.round(q.z * 32767); Q[b + 3] = Math.round(q.w * 32767);
    }
    n.w = w; n.sh = sh;
    // nothing moved since the last sample (a body at rest, a guard standing still): keep the earlier one
    if (prev >= 0 && this.same(tr, prev, i)) { tr.n--; tr.t.length = tr.n; tr.F_(prev)[tr.fo(prev) + 25] = t; }
  },
  same(tr, a, b) {
    const Fa = tr.F_(a), Fb = tr.F_(b), oa = tr.fo(a), ob = tr.fo(b);
    for (let k = 0; k < 25; k++) if (Math.abs(Fa[oa + k] - Fb[ob + k]) > 2e-3) return false;
    const Qa = tr.Q_(a), Qb = tr.Q_(b), qa = tr.qo(a), qb = tr.qo(b);
    for (let k = 0; k < tr.nq; k++) if (Math.abs(Qa[qa + k] - Qb[qb + k]) > 40) return false;
    return true;
  },
  /** An object's transform in the airliner frame (a dropped weapon lying in the cabin). */
  afPose(obj, F, o) {
    obj.updateMatrixWorld(true);
    _m.copy(G.world.airliner.group.matrixWorld).invert().multiply(obj.matrixWorld);
    _m.decompose(_p, _q, _s);
    _p.toArray(F, o); _q.toArray(F, o + 3);
  }
};

// ---------------------------------------------------------------- the director
export const Replay = {
  active: false, mode: null, t: 0, speed: 1, playing: false, ui: null, onExit: null,
  cam: 'follow', target: 0, targets: [], ghosts: new Map(), saved: null,
  opts: { ui: true, letterbox: false, vertical: false, dof: false, grain: false, tod: 0 },
  free: { pos: new THREE.Vector3(), yaw: 0, pitch: 0 },
  camPos: new THREE.Vector3(), camLook: new THREE.Vector3(), camInit: false,
  dolly: { a: null, b: null, t0: 0 }, orbitA: 0,

  init() {
    G.bus.on('mission:reset', () => { if (this.active) this.close(true); });
  },

  // ------------------------------------------------ open and close
  /** Watch the recorded mission. onExit runs after everything has been put back. */
  openReplay(onExit) {
    if (this.active || !Recorder.ready) return false;
    this.mode = 'replay'; this.onExit = onExit || null;
    this.enter();
    // replay ghosts for every operator
    for (const o of Recorder.ops.values()) {
      const g = new RemotePlayer('replay:' + o.id, { name: o.name, role: o.role, cosmetic: o.cosmetic }, o.slot);
      g.ghost = true; g.clock = () => this.t * 1000;
      g.s0 = {}; g.s1 = {};
      this.ghosts.set(o.id, { g, o });
    }
    this.targets = [...this.ghosts.values()].sort((a, b) => a.o.slot - b.o.slot).map((x) => ({ name: x.o.name, ghost: x.g }));
    this.targets.push({ name: 'Airliner', ghost: null });
    this.target = 0; this.cam = 'follow';
    this.t = 0; this.speed = 1; this.playing = true; this.camInit = false;
    this.buildUI();
    this.apply(0, 0);
    return true;
  },
  /** Solo photo mode: the frozen moment, a free camera and the same picture options. */
  openPhoto(onExit) {
    if (this.active) return false;
    this.mode = 'photo'; this.onExit = onExit || null;
    this.enter();
    this.cam = 'free';
    // start where the game camera is, in the airliner's frame
    const cam = G.render.camera, al = G.world.airliner;
    al.toLocal(cam.getWorldPosition(_v), this.free.pos);
    cam.getWorldDirection(_f);
    al.dirToLocal(_f, _f);
    this.free.yaw = Math.atan2(-_f.x, -_f.z); this.free.pitch = Math.asin(clamp(_f.y, -1, 1));
    this.buildUI();
    return true;
  },
  finale() { return G.director && G.director.finale && G.director.finale.root ? G.director.finale : null; },
  enter() {
    const cab = G.world.cabin, al = G.world.airliner, tr = G.world.transport, env = G.world.env, rig = G.rig, r = G.render;
    this.active = true;
    G.replay = this;
    if (this.mode === 'replay') SmokeTrails.clearAll();
    this.opts = { ui: true, letterbox: false, vertical: false, dof: false, grain: false, tod: 0 };
    this.wasPaused = G.paused;
    G.paused = true;
    // what goes back afterwards
    const s = this.saved = {
      rig: { mode: rig.mode, space: rig.space, pos: rig.cine.pos.clone(), look: rig.cine.look.clone(), fov: rig.cine.fov, roll: rig.cine.roll, handheld: rig.handheld, trauma: rig.trauma, lookEnabled: rig.lookEnabled },
      letterbox: r.letterbox, grain: r.lens.grain.value, dof: !!r.dofWanted, vm: r.vmEnabled !== false, red: r.lens.red.value, blur: r.lens.blur.value, damage: r.lens.damage.value, pulse: r.lens.pulse.value, flash: r.lens.flash.value, streak: r.lens.streak ? r.lens.streak.value : 0,
      dawn: env.state.dawn || 0, hud: document.getElementById('hud').style.display
    };
    if (this.mode === 'replay') {
      s.world = {
        active: cab.active, mode: cab.mode, stair: cab.stair.open || 0, cockpit: cab.cockpitDoor.t || 0, masks: cab.masks.on, hatch: al.state.hatchOpen || 0,
        ramp: tr.state.ramp || 0, door: tr.state.door || 0,
        curtains: cab.curtains.map((c) => [c.open, c.target, c.breached, c.hold]),
        lavs: Object.fromEntries(Object.keys(cab.lavs).map((k) => [k, cab.lavs[k].open || 0])),
        trP: tr.group.position.clone(), trQ: tr.group.quaternion.clone(), alP: al.group.position.clone(), alQ: al.group.quaternion.clone()
      };
      // the live characters as they are now (the replay poses them, then they are put back)
      s.npcs = [];
      for (const n of Recorder.npcs.values()) {
        const c = n.c;
        const snap = { n, rootP: c.root.position.clone(), rootQ: c.root.quaternion.clone(), vis: c.root.visible, lod: c.scaleRoot.visible, pelvis: c.joints.pelvis.position.clone(),
          joints: JOINTS.map((j) => c.joints[j].quaternion.clone()), w: null, sh: null, cuts: (c.cuts || []).map((x) => x.applied !== false), frozen: !!n.who.static };
        // a corpse frozen into a static mesh moves again for the replay
        if (snap.frozen) c.root.traverse((x) => { x.matrixAutoUpdate = true; });
        for (const k of ['w', 'sh']) { const o = n[k]; if (o) snap[k] = { o, parent: o.parent, p: o.position.clone(), q: o.quaternion.clone(), vis: o.visible }; }
        s.npcs.push(snap);
      }
      // the live operators are hidden: the ghosts take their place
      s.live = [];
      const hide = (c) => { if (c) { s.live.push([c.root, c.root.visible]); c.root.visible = false; } };
      if (G.local) hide(G.local.c);
      if (G.online && G.online.active) for (const r2 of G.online.remotes.values()) hide(r2.c);
      if (G.world.escorts) for (const e of G.world.escorts) { s.live.push([e, e.visible]); e.visible = false; }
      for (const d of G.drones || []) { s.live.push([d.mesh, d.mesh.visible]); d.mesh.visible = false; }
      const fin = this.finale();
      if (fin) fin.root.classList.add('hidden');
    }
    rig.handheld = 0; rig.trauma = 0; rig.lookEnabled = false;
    rig.setMode('cine', { space: al.group });
    r.lens.red.value = 0; r.lens.blur.value = 0; r.lens.damage.value = 0; r.lens.pulse.value = 0; r.lens.flash.value = 0; if (r.lens.streak) r.lens.streak.value = 0;
    r.setViewModel(false);
    document.getElementById('hud').style.display = 'none';
    if (G.audio && G.audio.ctx && G.audio.ctx.state === 'suspended' && this.mode === 'replay') G.audio.ctx.resume();
    if (G.touch) { this.touchWas = G.touch.layout; G.touch.setLayout('camera'); }
    this.applyOpts();
  },
  /** Back to where it was opened. quick: the mission is being torn down anyway (back to the lobby), only undo the view. */
  close(quick = false) {
    if (!this.active) return;
    const s = this.saved, cab = G.world.cabin, al = G.world.airliner, tr = G.world.transport, rig = G.rig, r = G.render;
    if (this.mode === 'replay') {
      for (const { g } of this.ghosts.values()) g.dispose();
      this.ghosts.clear();
      SmokeTrails.clearAll();
      if (!quick) {
        const w = s.world;
        cab.setActive(w.active); cab.setLighting(w.mode);
        cab.setStairDoor(w.stair); cab.setCockpitDoor(w.cockpit); al.setHatch(w.hatch); tr.setRamp(w.ramp); tr.setDoor(w.door);
        if (w.masks) cab.dropMasks(); else cab.resetMasks();
        cab.curtains.forEach((c, k) => { [c.open, c.target, c.breached, c.hold] = w.curtains[k]; });
        for (const k in w.lavs) cab.setLavDoor(k, w.lavs[k]);
        tr.group.position.copy(w.trP); tr.group.quaternion.copy(w.trQ); tr.group.updateMatrixWorld(true);
        al.group.position.copy(w.alP); al.group.quaternion.copy(w.alQ); al.group.updateMatrixWorld(true);
      }
      for (const sn of s.npcs) {
        const c = sn.n.c;
        c.root.position.copy(sn.rootP); c.root.quaternion.copy(sn.rootQ); c.root.visible = sn.vis; c.scaleRoot.visible = sn.lod;
        c.joints.pelvis.position.copy(sn.pelvis);
        JOINTS.forEach((j, k) => c.joints[j].quaternion.copy(sn.joints[k]));
        for (const k of ['w', 'sh']) { const x = sn[k]; if (!x) continue; if (x.parent) x.parent.add(x.o); else if (x.o.parent) x.o.parent.remove(x.o); x.o.position.copy(x.p); x.o.quaternion.copy(x.q); x.o.visible = x.vis; }
        (c.cuts || []).forEach((cut, k) => this.setCut(c, cut, sn.cuts[k] !== false));
        if (sn.frozen) { c.root.updateMatrixWorld(true); c.root.traverse((x) => { x.matrixAutoUpdate = false; }); }
      }
      for (const [o, v] of s.live) o.visible = v;
      if (G.fx) G.fx.clear();
      const fin = this.finale();
      if (!quick && fin && fin.shown) fin.root.classList.remove('hidden');
    }
    rig.setMode(s.rig.mode, { space: s.rig.space });
    rig.cine.pos.copy(s.rig.pos); rig.cine.look.copy(s.rig.look); rig.cine.fov = s.rig.fov; rig.cine.roll = s.rig.roll;
    rig.handheld = s.rig.handheld; rig.lookEnabled = s.rig.lookEnabled;
    r.setLetterbox(s.letterbox); r.lens.grain.value = s.grain; r.setDOF(s.dof);
    r.lens.red.value = s.red; r.lens.blur.value = s.blur; r.lens.damage.value = s.damage; r.lens.pulse.value = s.pulse; r.lens.flash.value = s.flash; if (r.lens.streak) r.lens.streak.value = s.streak;
    r.setViewModel(s.vm);
    G.world.env.setTimeOfDay(s.dawn);
    document.getElementById('hud').style.display = s.hud;
    if (G.touch) G.touch.setLayout(this.touchWas || 'none');
    if (this.ui) { this.ui.root.remove(); this.ui = null; }
    this.active = false;
    G.replay = null;
    G.paused = quick ? false : this.wasPaused;
    if (G.input) G.input.clear();
    const cb = this.onExit; this.onExit = null; this.mode = null;
    if (cb && !quick) cb();
  },

  // ------------------------------------------------ per frame
  /** Keys arrive between steps; while paused they are read here, once per frame. */
  pausedStep() {
    if (!this.active) return;
    const inp = G.input, k = (c) => inp.rawPressed(c), pd = (a) => inp.padPressed(a);
    if (inp.pressed('pause')) { this.close(); return; }
    if (k('KeyH') || pd('rUI')) this.setOpt('ui', !this.opts.ui);
    if (k('KeyB')) this.setOpt('letterbox', !this.opts.letterbox);
    if (k('KeyV')) this.setOpt('vertical', !this.opts.vertical);
    if (k('KeyF')) this.setOpt('dof', !this.opts.dof);
    if (k('KeyG')) this.setOpt('grain', !this.opts.grain);
    if (k('KeyN')) this.setOpt('tod', (this.opts.tod + 1) % TOD.length);
    if (this.mode !== 'replay') return;
    if (k('Space') || pd('rPlay')) this.togglePlay();
    if (k('KeyR')) this.seek(0);
    if (k('Comma') || k('ArrowLeft') || pd('rBack')) this.seek(this.t - 5);
    if (k('Period') || k('ArrowRight') || pd('rFwd')) this.seek(this.t + 5);
    for (let i = 0; i < SPEEDS.length; i++) if (k('Digit' + (i + 1))) this.setSpeed(SPEEDS[i]);
    if (k('KeyC') || pd('rCam')) this.setCam(CAMS[(CAMS.indexOf(this.cam) + 1) % CAMS.length]);
    if (k('KeyT') || pd('rTarget')) this.setTarget(this.target + 1);
    if (k('BracketLeft')) this.setDolly('a');
    if (k('BracketRight')) this.setDolly('b');
  },
  frame(realDt) {
    if (!this.active) return;
    const prev = this.t;
    if (this.mode === 'replay') {
      if (this.playing) {
        this.t += realDt * this.speed;
        if (this.t >= Recorder.dur) { this.t = Recorder.dur; this.playing = false; this.refreshUI(); }
      }
      this.apply(this.t, this.playing ? realDt * this.speed : 0, prev);
      // flashes, smoke and casings age with the replay's clock; the operators' smoke trails are drawn again
      if (G.fx && this.playing) G.fx.update(realDt * this.speed);
      if (this.playing) SmokeTrails.step(realDt * this.speed, this.smokeSources());
      SmokeTrails.frame();
    }
    this.updateCamera(realDt);
    this.updateWorld(realDt);
    if (this.ui && this.opts.ui) this.tickUI();
  },

  // ------------------------------------------------ the recorded state at time t
  apply(t, dt, prevT = t) {
    this.applyWorld(t);
    for (const { g, o } of this.ghosts.values()) this.applyGhost(g, o.tr, t, dt);
    for (const n of Recorder.npcs.values()) this.applyPose(n, t);
    // muzzle flashes and gunfire between the last frame and this one (forward play only)
    if (dt > 0 && this.speed >= 0.25 && t > prevT) {
      for (const e of Recorder.events) if (e.t > prevT && e.t <= t && e.k === 'shot') this.npcShot(e);
    }
  },
  applyWorld(t) {
    const W = Recorder.world, L = Recorder.L, i = Math.max(0, W.find(t));
    const j = Math.min(W.n - 1, i + 1), k = j > i ? clamp((t - W.t[i]) / (W.t[j] - W.t[i]), 0, 1) : 0;
    const F = W.F_(i), o = W.fo(i), F2 = W.F_(j), o2 = W.fo(j);
    const tr = G.world.transport, al = G.world.airliner, cab = G.world.cabin;
    const lerpT = (grp, off) => {
      grp.position.set(lerp(F[o + off], F2[o2 + off], k), lerp(F[o + off + 1], F2[o2 + off + 1], k), lerp(F[o + off + 2], F2[o2 + off + 2], k));
      _q.fromArray(F, o + off + 3); _q2.fromArray(F2, o2 + off + 3);
      grp.quaternion.slerpQuaternions(_q, _q2, k);
      grp.updateMatrixWorld(true);
    };
    lerpT(tr.group, L.tr); lerpT(al.group, L.al);
    cab.setActive(F[o + L.active] > 0.5);
    cab.setLighting(MODES[F[o + L.mode] | 0] || 'silent');
    cab.setStairDoor(F[o + L.stair]); cab.setCockpitDoor(F[o + L.cockpit]);
    if (F[o + L.masks] > 0.5) { if (!cab.masks.on) { cab.dropMasks(); cab.masks.t = 3; } } else if (cab.masks.on) cab.resetMasks();
    al.setHatch(F[o + L.hatch]); tr.setRamp(F[o + L.ramp]); tr.setDoor(F[o + L.door]);
    if (this.opts.tod === 0) G.world.env.setTimeOfDay(F[o + L.dawn]);
    for (let c = 0; c < cab.curtains.length; c++) { const cu = cab.curtains[c]; const v = lerp(F[o + L.curtains + c], F2[o2 + L.curtains + c], k); cu.breached = false; cu.open = cu.target = v; cu.hold = undefined; }
    for (let c = 0; c < L.lavIds.length; c++) cab.setLavDoor(L.lavIds[c], F[o + L.lavs + c]);
  },
  applyGhost(g, tr, t, dt) {
    const i = tr.find(t);
    if (i < 0) { g.buf.length = 0; if (g.c) g.c.root.visible = false; g.lineMesh.hide(); g.hookMesh.hide(); return; }
    const j = Math.min(tr.n - 1, i + 1);
    this.opSample(tr, i, g.s0); this.opSample(tr, j, g.s1);
    g.buf.length = 0; g.buf.push(g.s0); if (j > i) g.buf.push(g.s1);
    g.step(dt);
    g.frame(dt);
  },
  opSample(tr, i, s) {
    const F = tr.F_(i), b = tr.fo(i);
    s.t = tr.t[i] * 1000;
    s.x = F[b]; s.y = F[b + 1]; s.z = F[b + 2]; s.yaw = F[b + 3] * DEG; s.pitch = F[b + 4] * DEG; s.sub = F[b + 5] | 0;
    s.anim = F[b + 6] | 0; s.animT = F[b + 7]; s.hp = F[b + 8] | 0; s.flags = F[b + 9] | 0;
    s.ax = F[b + 10]; s.ay = F[b + 11]; s.az = F[b + 12]; s.len = F[b + 13]; s.roll = (F[b + 14] || 0) * DEG; s.w = F[b + 15] | 0;
    return s;
  },
  applyPose(n, t) {
    const tr = n.tr, c = n.c;
    let i = tr.find(t);
    if (i < 0) i = 0;
    if (!tr.n) return;
    const j = Math.min(tr.n - 1, i + 1);
    const F = tr.F_(i), o = tr.fo(i), F2 = tr.F_(j), o2 = tr.fo(j), Q = tr.Q_(i), qo = tr.qo(i), Q2 = tr.Q_(j), qo2 = tr.qo(j);
    // a sample is held while nothing moved (its last field says until when), then blends into the next one
    let k = 0;
    if (j > i) { const h = Math.min(F[o + 25], tr.t[j]); k = t <= h ? 0 : clamp((t - h) / Math.max(1e-3, tr.t[j] - h), 0, 1); }
    const flags = F[o + 24] | 0;
    c.root.visible = !!(flags & F_VIS); c.scaleRoot.visible = !!(flags & F_LOD);
    c.root.position.set(lerp(F[o], F2[o2], k), lerp(F[o + 1], F2[o2 + 1], k), lerp(F[o + 2], F2[o2 + 2], k));
    c.root.quaternion.slerpQuaternions(_q.fromArray(F, o + 3), _q2.fromArray(F2, o2 + 3), k);
    c.joints.pelvis.position.set(lerp(F[o + 7], F2[o2 + 7], k), lerp(F[o + 8], F2[o2 + 8], k), lerp(F[o + 9], F2[o2 + 9], k));
    for (let jn = 0; jn < NJ; jn++) {
      const b = qo + jn * 4, b2 = qo2 + jn * 4;
      _q.set(Q[b] / 32767, Q[b + 1] / 32767, Q[b + 2] / 32767, Q[b + 3] / 32767).normalize();
      _q2.set(Q2[b2] / 32767, Q2[b2 + 1] / 32767, Q2[b2 + 2] / 32767, Q2[b2 + 3] / 32767).normalize();
      c.joints[JOINTS[jn]].quaternion.slerpQuaternions(_q, _q2, k);
    }
    this.placeProp(n.w, c, flags & F_WATT, flags & F_WVIS, F, o + 10);
    this.placeProp(n.sh, c, flags & F_SATT, flags & F_SVIS, F, o + 17);
    if (c.cuts) for (const cut of c.cuts) this.setCut(c, cut, cut.rt === undefined || cut.rt <= t);
  },
  placeProp(obj, c, attached, visible, F, o) {
    if (!obj) return;
    const parent = attached ? c.root : G.world.cabin.group;
    if (obj.parent !== parent) parent.add(obj);
    obj.visible = !!visible;
    obj.position.fromArray(F, o); obj.quaternion.fromArray(F, o + 3);
  },
  /** A limb or head on or off (the replay rewinding through a dismemberment). */
  setCut(c, cut, on) {
    if ((cut.applied !== false) === on) return;
    cut.applied = on;
    for (const [m, was] of cut.hidden) m.visible = on ? false : was;
    if (cut.cap) cut.cap.visible = on;
    if (c.skin) { if (on) c.skin.cut(cut.cut); else c.skin.uncut(cut.cut); }
  },
  /** A hijacker's round: the flash at his muzzle and the report. */
  npcShot(e) {
    const n = Recorder.npcs.get(e.id);
    if (!n || !n.w || !n.c.root.visible) return;
    const w = n.w, sk = w.userData.sockets && w.userData.sockets.muzzle, al = G.world.airliner;
    w.updateMatrixWorld(true);
    _v.copy(sk ? sk.pos : _p.set(0, 0, -0.4)).applyMatrix4(w.matrixWorld);
    _f.set(0, 0, -1).applyQuaternion(n.c.root.getWorldQuaternion(_q));
    const muzzle = al.toLocal(_v, new THREE.Vector3());
    al.dirToLocal(_f, _f);
    if (G.fx) G.fx.muzzle(muzzle, _f, 1, false);
    if (G.audio) G.audio.sfx(n.who.weaponId || 'smg', { pos: _v, gain: 0.9, rate: (0.95 + Math.random() * 0.1) * clamp(this.speed, 0.5, 1.2) });
  },

  // ------------------------------------------------ the cameras (all in the airliner's frame)
  /** Where the target is and which way it faces, in the airliner frame; inside says whether it is in the cabin. */
  focus(out) {
    const tg = this.targets[this.target], al = G.world.airliner;
    if (!tg || !tg.ghost || !tg.ghost.c || !tg.ghost.c.root.visible) { out.pos.set(0, 1, -4); out.yaw = 0; out.inside = false; out.plane = true; return out; }
    const g = tg.ghost;
    g.c.joints.chest.getWorldPosition(_w);
    al.toLocal(_w, out.pos);
    out.inside = g.inCabin || g.sub === 9;
    out.yaw = out.inside ? g.yaw : 0;
    out.plane = false;
    return out;
  },
  updateCamera(realDt) {
    const rig = G.rig, cine = rig.cine, fo = this.fo || (this.fo = { pos: new THREE.Vector3() });
    if (this.mode === 'replay') this.focus(fo);
    let pos = _v, look = _w, fov = 60, snap = !this.camInit;
    switch (this.mode === 'photo' ? 'free' : this.cam) {
      case 'follow': {
        if (fo.plane) { pos.set(-34, 9, 46); look.set(0, 0, -6); fov = 45; break; }
        if (fo.inside) {
          const fx = -Math.sin(fo.yaw), fz = -Math.cos(fo.yaw);
          const crew = fo.pos.y > CB.CREW_REST_FLOOR - 0.2;
          pos.set(fo.pos.x - fx * 1.5 + fz * 0.35, Math.min(fo.pos.y + (crew ? 0.35 : 0.55), crew ? CB.CREW_REST_CEIL - 0.15 : CB.CEIL_Y - 0.12), fo.pos.z - fz * 1.5 - fx * 0.35);
          look.set(fo.pos.x + fx * 2, fo.pos.y + 0.1, fo.pos.z + fz * 2);
          fov = 70;
        } else { pos.copy(fo.pos).add(_p.set(1.6, 1.6, 6)); look.copy(fo.pos).add(_p.set(0, 0.2, -3)); fov = 55; }
        if (snap || pos.distanceTo(this.camPos) > 6) { this.camPos.copy(pos); this.camLook.copy(look); }
        else { this.camPos.lerp(pos, 1 - Math.exp(-6 * realDt)); this.camLook.lerp(look, 1 - Math.exp(-9 * realDt)); }
        pos = this.camPos; look = this.camLook;
        break;
      }
      case 'orbit': {
        this.orbitA += realDt * 0.3;
        const rad = fo.plane ? 62 : fo.inside ? 1.9 : 7, up = fo.plane ? 14 : fo.inside ? 0.5 : 2.5;
        pos.set(fo.pos.x + Math.sin(this.orbitA) * rad, fo.pos.y + up, fo.pos.z + Math.cos(this.orbitA) * rad);
        if (fo.inside) { pos.x = clamp(pos.x, -2.2, 2.2); pos.y = Math.min(pos.y, (fo.pos.y > CB.CREW_REST_FLOOR - 0.2 ? CB.CREW_REST_CEIL : CB.CEIL_Y) - 0.12); }
        look.copy(fo.pos);
        fov = fo.plane ? 45 : fo.inside ? 72 : 55;
        break;
      }
      case 'free': {
        const inp = G.input, fr = this.free;
        const lk = inp.updateLook(realDt, 1);
        fr.yaw -= lk.yaw * DEG; fr.pitch = clamp(fr.pitch + lk.pitch * DEG, -85 * DEG, 85 * DEG);
        const mv = inp.axis('move'), fast = inp.held('run') ? 4 : 1;
        const sp = (this.near() ? 2 : 14) * fast * realDt;
        _e.set(fr.pitch, fr.yaw, 0, 'YXZ'); _q.setFromEuler(_e);
        _p.set(mv.x, 0, -mv.y).applyQuaternion(_q).multiplyScalar(sp);
        if (inp.held('leanR')) _p.y += sp;
        if (inp.held('leanL')) _p.y -= sp;
        fr.pos.add(_p);
        pos.copy(fr.pos);
        look.set(0, 0, -1).applyQuaternion(_q).add(fr.pos);
        fov = 60;
        break;
      }
      case 'dolly': {
        const d = this.dolly;
        if (!d.a || !d.b) { pos.copy(this.camPos); look.copy(this.camLook); break; }
        const u = ((G.realTime - d.t0) / R.DOLLY_TIME) % 2, k = easeInOut(u < 1 ? u : 2 - u);
        pos.lerpVectors(d.a.pos, d.b.pos, k); look.lerpVectors(d.a.look, d.b.look, k);
        fov = 60;
        break;
      }
      default: break;
    }
    if (pos !== this.camPos) this.camPos.copy(pos);
    if (look !== this.camLook) this.camLook.copy(look);
    this.camInit = true;
    rig.space = G.world.airliner.group;
    cine.pos.copy(this.camPos); cine.look.copy(this.camLook); cine.fov = fov; cine.roll = 0;
    if (this.opts.dof) G.render.setDOF(true, Math.max(0.5, this.camPos.distanceTo(this.mode === 'replay' ? fo.pos : this.camLook)));
  },
  /** Close to (or in) the airliner: the free camera slows down. */
  near() { const p = this.free.pos; return Math.abs(p.x) < 6 && Math.abs(p.y) < 5 && p.z > -36 && p.z < 24; },
  /** The camera-driven parts of the world: clouds and sky follow it, the cabin draws the zones around it. */
  updateWorld(realDt) {
    const cam = G.render.camera, al = G.world.airliner, cab = G.world.cabin;
    G.rig.camera.updateMatrixWorld(true);
    G.world.env.update(this.mode === 'replay' && this.playing ? realDt * this.speed : 0, cam.position);
    if (cab.active) {
      al.toLocal(cam.position, _p);
      cam.getWorldDirection(_f); al.dirToLocal(_f, _f);
      // the lights settle in real time even while the replay is paused (a seek into the alarm, the flicker)
      cab.update(this.mode === 'replay' && this.playing ? realDt * this.speed : realDt, _p, _f);
    }
  },

  // ------------------------------------------------ controls
  togglePlay() { if (this.mode !== 'replay') return; if (!this.playing && this.t >= Recorder.dur - 0.05) this.t = 0; this.playing = !this.playing; this.refreshUI(); },
  /** The replay's operators in the air with a smoke cosmetic. */
  smokeSources() {
    const out = this._smoke || (this._smoke = []);
    out.length = 0;
    for (const { g, o } of this.ghosts.values()) {
      if (!g.c || !g.c.root.visible || g.sub < 2 || g.sub > 4) continue;
      const col = cosmeticFor('smoke', o.cosmetic && o.cosmetic.smoke, null);
      if (col) out.push({ id: g.id, c: g.c, colour: col });
    }
    return out;
  },
  seek(t) { SmokeTrails.clearAll(); this.t = clamp(t, 0, Recorder.dur); this.camInit = false; this.apply(this.t, 0); this.refreshUI(); },
  setSpeed(v) { this.speed = v; this.refreshUI(); },
  setCam(c) {
    if (c === 'free') {
      // the free camera starts where the last one was
      this.free.pos.copy(this.camPos);
      _f.subVectors(this.camLook, this.camPos).normalize();
      this.free.yaw = Math.atan2(-_f.x, -_f.z); this.free.pitch = Math.asin(clamp(_f.y, -1, 1));
    }
    if (c === 'dolly' && (!this.dolly.a || !this.dolly.b)) { this.toast('SET A AND B FIRST: [ AND ] STORE THE CAMERA'); if (!this.dolly.a) return; }
    this.cam = c; this.camInit = false; this.dolly.t0 = G.realTime; this.refreshUI();
  },
  setTarget(i) { this.target = (i + this.targets.length) % this.targets.length; this.camInit = false; this.refreshUI(); },
  setDolly(which) { this.dolly[which] = { pos: this.camPos.clone(), look: this.camLook.clone() }; this.dolly.t0 = G.realTime; this.toast('DOLLY POINT ' + which.toUpperCase() + ' SET'); this.refreshUI(); },
  setOpt(k, v) {
    if (k === 'dof' && v && !(G.qualityCfg && G.qualityCfg.fx >= 1)) { this.toast('DEPTH OF FIELD NEEDS HIGH OR ULTRA QUALITY'); return; }
    this.opts[k] = v;
    this.applyOpts();
    this.refreshUI();
  },
  applyOpts() {
    const r = G.render, o = this.opts;
    r.setLetterbox(o.letterbox);
    r.lens.grain.value = o.grain ? 0.07 : (this.saved ? this.saved.grain : 0.02);
    if (!o.dof) r.setDOF(false);
    const tod = TOD[o.tod];
    if (tod[2] !== null) G.world.env.setTimeOfDay(tod[2]);
    else if (this.mode === 'photo' && this.saved) G.world.env.setTimeOfDay(this.saved.dawn);
    if (this.ui) {
      this.ui.guide.classList.toggle('hidden', !o.vertical);
      this.ui.panel.classList.toggle('hidden', !o.ui);
      this.ui.peek.classList.toggle('hidden', o.ui);
    }
  },
  toast(text) { if (!this.ui) return; this.ui.toast.textContent = text; this.ui.toast.classList.remove('go'); void this.ui.toast.offsetWidth; this.ui.toast.classList.add('go'); },

  // ------------------------------------------------ the panel
  buildUI() {
    const root = el('div', 'dir');
    const guide = el('div', 'dir-guide hidden'); guide.appendChild(el('div', 'dir-guide-box'));
    const panel = el('div', 'dir-panel');
    const peek = el('button', 'dir-peek hidden', 'SHOW CONTROLS  ·  H');
    peek.addEventListener('pointerdown', (e) => { e.preventDefault(); this.setOpt('ui', true); });
    const toast = el('div', 'dir-toast');
    root.append(guide, panel, peek, toast);
    document.getElementById('app').appendChild(root);
    const btn = (parent, text, fn, cls = '') => { const b = el('button', 'dir-btn ' + cls, text); b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }); parent.appendChild(b); return b; };
    const ui = this.ui = { root, panel, guide, peek, toast, b: {} };
    const head = el('div', 'dir-head');
    head.append(el('div', 'dir-title stencil', this.mode === 'replay' ? 'DIRECTOR MODE' : 'PHOTO MODE'));
    if (this.mode === 'replay') {
      ui.time = el('div', 'dir-time', '0:00 / ' + formatTime(Recorder.dur));
      head.appendChild(ui.time);
    }
    btn(head, 'EXIT  ·  P', () => this.close(), 'quiet');
    panel.appendChild(head);
    if (this.mode === 'replay') {
      const bar = el('div', 'dir-bar');
      ui.b.play = btn(bar, '❚❚', () => this.togglePlay(), 'play');
      ui.scrub = el('input', 'dir-scrub');
      ui.scrub.type = 'range'; ui.scrub.min = 0; ui.scrub.max = Math.round(Recorder.dur * 10); ui.scrub.step = 1; ui.scrub.value = 0;
      ui.scrub.addEventListener('input', () => this.seek(ui.scrub.value / 10));
      ui.scrub.addEventListener('pointerdown', (e) => e.stopPropagation());
      // the arrow keys belong to the replay, not the slider
      ui.scrub.addEventListener('change', () => ui.scrub.blur());
      bar.appendChild(ui.scrub);
      ui.b.speeds = SPEEDS.map((v) => btn(bar, v + '×', () => this.setSpeed(v), 'speed'));
      panel.appendChild(bar);
      const cams = el('div', 'dir-row');
      cams.appendChild(el('span', 'dir-label', 'CAMERA  C'));
      ui.b.cams = CAMS.map((c) => btn(cams, CAM_NAME[c], () => this.setCam(c)));
      cams.appendChild(el('span', 'dir-label', 'TARGET  T'));
      ui.b.target = btn(cams, '', () => this.setTarget(this.target + 1));
      ui.b.a = btn(cams, 'SET A  [', () => this.setDolly('a'), 'small');
      ui.b.b = btn(cams, 'SET B  ]', () => this.setDolly('b'), 'small');
      panel.appendChild(cams);
    }
    const opts = el('div', 'dir-row');
    opts.appendChild(el('span', 'dir-label', 'PICTURE'));
    ui.b.ui = btn(opts, 'HIDE UI  H', () => this.setOpt('ui', false));
    ui.b.letterbox = btn(opts, 'LETTERBOX  B', () => this.setOpt('letterbox', !this.opts.letterbox));
    ui.b.vertical = btn(opts, '9:16 GUIDE  V', () => this.setOpt('vertical', !this.opts.vertical));
    ui.b.dof = btn(opts, 'DEPTH OF FIELD  F', () => this.setOpt('dof', !this.opts.dof));
    ui.b.grain = btn(opts, 'FILM GRAIN  G', () => this.setOpt('grain', !this.opts.grain));
    ui.b.tod = btn(opts, '', () => this.setOpt('tod', (this.opts.tod + 1) % TOD.length));
    panel.appendChild(opts);
    panel.appendChild(el('div', 'dir-keys', this.mode === 'replay'
      ? 'SPACE play · , . ±5 s · 1–5 speed · R restart · FREE: WASD move, IJKL look, Q/E down/up, SHIFT fast'
      : 'WASD move · IJKL look · Q/E down/up · SHIFT fast · P back to the pause menu'));
    this.applyOpts();
    this.refreshUI();
  },
  refreshUI() {
    const ui = this.ui;
    if (!ui) return;
    const on = (b, v) => b && b.classList.toggle('on', !!v);
    if (this.mode === 'replay') {
      ui.b.play.textContent = this.playing ? '❚❚' : '▶';
      ui.b.speeds.forEach((b, i) => on(b, SPEEDS[i] === this.speed));
      ui.b.cams.forEach((b, i) => on(b, CAMS[i] === this.cam));
      ui.b.target.textContent = (this.targets[this.target] || {}).name || '—';
      on(ui.b.a, !!this.dolly.a); on(ui.b.b, !!this.dolly.b);
    }
    on(ui.b.letterbox, this.opts.letterbox); on(ui.b.vertical, this.opts.vertical); on(ui.b.dof, this.opts.dof); on(ui.b.grain, this.opts.grain);
    ui.b.tod.textContent = 'TIME: ' + TOD[this.opts.tod][1] + '  N';
    on(ui.b.tod, this.opts.tod !== 0);
  },
  tickUI() {
    const ui = this.ui;
    if (this.mode !== 'replay' || !ui.time) return;
    const txt = formatTime(this.t) + ' / ' + formatTime(Recorder.dur);
    if (ui.timeTxt !== txt) { ui.timeTxt = txt; ui.time.textContent = txt; }
    if (document.activeElement !== ui.scrub) ui.scrub.value = Math.round(this.t * 10);
  }
};

/** The spec's name for the replay director (imported as Replay where the mission Director is also in scope). */
export { Replay as Director };
