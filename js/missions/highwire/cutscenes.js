// Mission 2's cutscenes on Mission 1's cinematics timeline (Timeline, ABORT, pathFn from ../../cinematics.js): the
// letterbox, subtitles, "await voice" cues, the hold-to-skip ring (a vote online) and the players' own characters in
// squad shots. Times in the comments are targets; the voice lines set the real pace.
//  1. Cold open, "The Gala" (about 75 s): the Sky Lounge taken over, Rook's entrance, the news, the title.
//  2. Briefing, "Wraith Inbound" (about 110 s): lift-off, the low run between the towers, Mercer's hologram, Hawk,
//     the close-ups, and the doors sliding open with the tower filling the frame (control passes on the hit).
import * as THREE from 'three';
import { G } from '../../state.js';
import { Timeline, ABORT, pathFn } from '../../cinematics.js';
import { CONFIG } from '../../config.js';
import { clamp, lerp, easeInOut, easeOut, easeIn, el, mulberry32 } from '../../utils.js';
import { buildCharacter } from '../../models/characters.js';
import { buildWeapon } from '../../models/weapons.js';
import { Animator } from '../../anim/animator.js';
import { HW } from './config.js';
import { stationPoint } from './paths.js';
import { owned } from './models/people.js';
import { disposeGear, buildHoloTablet } from './models/gear.js';
import { BAG, canvas, canvasTex } from './models/kit.js';
import { latheZ } from '../../models/geom.js';

const C = HW.cine, LV = HW.lounge, Y0 = HW.levels.f60.floor, YS = LV.STAGE.y;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0), _v3 = V(0, 0, 0), _up = V(0, 1, 0), _xAxis = V(1, 0, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const EASE = { linear: (k) => k, inOut: easeInOut, out: easeOut, in: easeIn };
const facing = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));

// ---------------------------------------------------------------- an actor: a rig, its animator, a place in a space
class Actor {
  constructor(c, a, parent, opts = {}) {
    this.c = c; this.a = a; this.own = !!opts.own;     // own: built for the cutscene (it updates and frees it)
    this.parent = parent;
    this.pos = V(0, 0, 0); this.yaw = 0; this.prone = false;
    this.route = null; this.speed = 0;
    this.weapon = null; this.props = [];
    if (parent) parent.add(c.root);
  }
  static build(kind, seed, parent, opts = {}) {
    const c = owned(buildCharacter(kind, Object.assign({ seed }, opts)));
    const a = new Animator(c, { seed });
    c.animator = a;
    return new Actor(c, a, parent, { own: true });
  }
  at(x, y, z, yaw = this.yaw) { this.pos.set(x, y, z); this.yaw = yaw; this.route = null; if (this.c.coat) this.c.coat.reset(); this.place(); return this; }
  setParent(p) { if (this.c.root.parent !== p) p.add(this.c.root); this.parent = p; if (this.c.coat) this.c.coat.reset(); }
  /** Walk a list of [x, z] points at speed (m/s) on the floor at y; onEnd when the last is reached. */
  walk(pts, speed, onEnd) { this.route = { pts: pts.map((p) => V(p[0], this.pos.y, p[1])), i: 0, onEnd }; this.speed = speed; this.a.setBase(null); }
  arm(kind, hold = 'rifle') { this.disarm(); this.weapon = buildWeapon(kind); this.a.setWeapon(this.weapon, hold); return this.weapon; }
  disarm() { if (this.weapon) { this.a.setWeapon(null); disposeGear(this.weapon); this.weapon = null; } }
  step(dt) {
    if (this.route) {
      const R = this.route, tg = R.pts[R.i];
      _v.subVectors(tg, this.pos); _v.y = 0;
      const d = _v.length();
      if (d < 0.1) {
        R.i++;
        if (R.i >= R.pts.length) { this.route = null; this.a.setLocomotion(0, false); if (R.onEnd) R.onEnd(this); }
      } else {
        const sp = Math.min(this.speed, d * 3 + 0.4);
        this.pos.addScaledVector(_v, Math.min(d, sp * dt) / d);
        const want = Math.atan2(-_v.x, -_v.z);
        this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 7);
        this.a.setLocomotion(sp, false);
      }
    }
    if (this.own) this.a.update(dt);
    if (this.c.coat) { this.place(); this.c.root.updateMatrixWorld(true); this.c.coat.step(dt); }
  }
  place() {
    const r = this.c.root;
    r.position.copy(this.pos);
    r.quaternion.setFromAxisAngle(_up, this.yaw);
    if (this.prone) r.quaternion.multiply(_q2.setFromAxisAngle(_xAxis, -Math.PI / 2));
  }
  frame() { this.place(); if (this.c.coat) this.c.coat.frame(); }
  /** A joint's position in the scene (TF). */
  joint(name, out) { this.place(); this.c.root.updateMatrixWorld(true); return this.c.joints[name].getWorldPosition(out); }
  dispose() {
    this.disarm();
    for (const p of this.props) disposeProp(p);
    this.props.length = 0;
    if (this.own) { this.c.dispose(); this.c.root.removeFromParent(); }
  }
}
/** Gear from gear.js or weapons.js shares its materials: free only its geometry. Anything else is freed whole. */
function disposeProp(o) { if (o.userData && o.userData.kind) disposeGear(o); else disposeObj(o); }
function disposeObj(o) {
  o.traverse((x) => { if (x.geometry) x.geometry.dispose(); const ms = Array.isArray(x.material) ? x.material : x.material ? [x.material] : []; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } });
  o.removeFromParent();
}

// ---------------------------------------------------------------- props
/** A champagne flute (lathe, glass with a little champagne). */
function fluteGeo() { return latheZ([[0, 0], [0.035, 0], [0.004, 0.008], [0.004, 0.11], [0.018, 0.13], [0.026, 0.2], [0.028, 0.24], [0, 0.24]], 10).rotateX(-Math.PI / 2); }
/** The countdown on the hologram: a canvas that redraws once a second. */
function clockSprite() {
  const c = canvas(512, 128), tex = canvasTex(c, { mip: false });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(32, 8, 1);
  let last = -1;
  s.userData.draw = (secs) => {
    const sec = Math.max(0, Math.floor(secs));
    if (sec === last) return;
    last = sec;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 512, 128);
    g.font = '700 30px monospace'; g.fillStyle = '#ff6a50'; g.textAlign = 'center';
    g.fillText('ROOK’S HELICOPTER · 00:30', 256, 46);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0'), ss = String(sec % 60).padStart(2, '0');
    g.font = '700 46px monospace'; g.fillStyle = '#ffd0c4'; g.fillText('T−' + mm + ':' + ss, 256, 104);
    tex.needsUpdate = true;
  };
  return s;
}
/**
 * Mercer's hologram of Halcyon Tower in metres (TF), drawn in cyan lines; the group is scaled to fit above the
 * tablet. Parts light up on cue: sentries, pad, rappel, hostages, stairs, plant, breach, shaft, vault, clock.
 */
function buildHologram() {
  const group = new THREE.Group(); group.name = 'hologram';
  // the model in TF metres, lifted so the cut at y -34 sits on the base of the projection
  const inner = new THREE.Group(); inner.position.y = 34; group.add(inner);
  const parts = {};
  const lineMat = (colour, o = 0.4) => new THREE.LineBasicMaterial({ color: new THREE.Color(colour), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const addLines = (name, segs, colour, o) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    const l = new THREE.LineSegments(g, lineMat(colour, o)); inner.add(l);
    parts[name] = { obj: l, base: o, k: 0 };
    return l;
  };
  const oct = (h, y, c = HW.tower.CHAMFER, out = []) => {
    const P = [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]];
    for (let i = 0; i < 8; i++) { const a = P[i], b = P[(i + 1) % 8]; out.push(a[0], y, a[1], b[0], y, b[1]); }
    return out;
  };
  const boxL = (x0, x1, y0, y1, z0, z1, out = []) => {
    const X = [x0, x1], Y = [y0, y1], Z = [z0, z1];
    for (const y of Y) for (const z of Z) out.push(x0, y, z, x1, y, z);
    for (const x of X) for (const z of Z) out.push(x, y0, z, x, y1, z);
    for (const x of X) for (const y of Y) out.push(x, y, z0, x, y, z1);
    return out;
  };
  const H = HW.tower.HALF, Ls = HW.levels;
  // the tower: floor outlines, the corners down to the cut, the core, the pad and the mast
  const tw = [];
  for (const y of [0, Ls.f63.floor, Ls.f62.floor, Ls.f61.floor, Ls.f60.floor, Ls.f59.floor, -34]) oct(H, y, HW.tower.CHAMFER, tw);
  const P = [[-H + HW.tower.CHAMFER, -H], [H - HW.tower.CHAMFER, -H], [H, -H + HW.tower.CHAMFER], [H, H - HW.tower.CHAMFER], [H - HW.tower.CHAMFER, H], [-H + HW.tower.CHAMFER, H], [-H, H - HW.tower.CHAMFER], [-H, -H + HW.tower.CHAMFER]];
  for (const [x, z] of P) tw.push(x, -34, z, x, 1.1, z);
  boxL(-8, 8, 0, 5.5, -8, 8, tw);
  tw.push(18, 0, -18, 18, 14, -18);
  addLines('tower', tw, '#19D3C5', 0.42);
  addLines('pad', oct(11, 6, 3.2), '#ffd24a', 0.3);
  addLines('rappel', HW.lounge.BREACH_X.flatMap((x) => [x, 1.0, 21, x, LV.BREACH_Y, 21]), '#7CFF7A', 0.0);
  addLines('breach', HW.lounge.BREACH_X.flatMap((x) => boxL(x - 1.2, x + 1.2, LV.BREACH_Y - 1.5, LV.BREACH_Y + 1.5, 21, 21)), '#7CFF7A', 0.0);
  addLines('stairs', [...boxL(-8, -4, Ls.f59.floor, 0, -8, 2), ...boxL(4, 8, Ls.f59.floor, 0, -8, 2)], '#ff3b2f', 0.0);
  addLines('shaft', [...boxL(-2, 0, Ls.f59.floor, 0, -8, -5.5), -1, 0, -6.7, -1, Ls.f59.floor, -6.7], '#56D8FF', 0.0);
  const VR = HW.vault.ROOM;
  addLines('vault', boxL(VR.x[0], VR.x[1], Ls.f59.floor, Ls.f59.floor + 3.4, VR.z[0], VR.z[1]), '#ffd24a', 0.0);
  addLines('plant', oct(H - 0.5, Ls.f63.floor + 0.2), '#ffb547', 0.0);
  addLines('lounge', [...oct(H - 0.5, Ls.f60.floor + 0.2), ...oct(H - 0.5, Ls.f61.floor + 0.2)], '#ffffff', 0.0);
  // dots: the sentries and the hostages
  const dots = (name, pts, colour, size) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(colour), size, sizeAttenuation: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    inner.add(p); parts[name] = { obj: p, base: 0, k: 0 };
  };
  dots('sentries', [0, 6.6, 7, 16, 0.6, -16, -17, 0.6, 0, 14, 0.6, 15], '#ff3b2f', 6);
  const hp = [], Hs = LV.HOSTAGES;
  for (let r = 0; r < Hs.rows; r++) for (let c = 0; c < Hs.cols; c++) hp.push(Hs.centre[0] + (c - (Hs.cols - 1) / 2) * Hs.dx, Hs.centre[1] + 0.4, Hs.centre[2] + (r - (Hs.rows - 1) / 2) * Hs.dz);
  dots('hostages', hp, '#ffffff', 2.5);
  const clock = clockSprite(); clock.position.set(0, 24, 0); clock.visible = false; inner.add(clock);
  parts.clock = { obj: clock, base: 0, k: 0, sprite: true };
  const s = 0.33 / 44;
  group.scale.setScalar(s);
  group.visible = false;
  let t = 0, countdown = 44 * 60;
  return {
    group, parts,
    show(name, on = true) { const p = parts[name]; if (p) p.k = on ? 1 : 0; if (name === 'clock') clock.visible = on; G.audio.sfx('hwHoloPing', { gain: 0.5, rate: 0.9 + Math.random() * 0.2 }); },
    clear() { for (const p of Object.values(parts)) p.k = 0; clock.visible = false; },
    update(dt) {
      t += dt; countdown -= dt;
      group.rotation.y += dt * 0.25;
      for (const [name, p] of Object.entries(parts)) {
        if (p.sprite) { if (clock.visible) clock.userData.draw(countdown); continue; }
        const pulse = p.k ? 0.75 + 0.25 * Math.sin(t * 7) : 0;
        p.obj.material.opacity = name === 'tower' ? p.base * (0.85 + 0.15 * Math.sin(t * 3.1)) : lerp(p.obj.material.opacity, p.base + pulse, Math.min(1, dt * 8));
      }
    },
    dispose() { disposeObj(group); }
  };
}

// ---------------------------------------------------------------- the cutscene player
export class HighwireCine {
  constructor(mission) {
    this.mission = mission;
    this.tl = new Timeline();
    this.active = false; this.name = null;
    this.cur = null;
    this.actors = []; this.cast = []; this.gala = null; this.props = [];
    this.stepHooks = []; this.frameHooks = [];
    this.slow = 1;                  // the gala's slow motion (the timeline itself runs at full speed)
    this.skipHold = 0; this.skipLatch = false;
    this.root = document.getElementById('cine');
    this.resolve = null;
    this.cabin = null;              // the briefing's cabin cast, kept aboard the Wraiths after the briefing
    this.unsubs = [];               // animator listeners a script added (removed when it is cut)
    this.rope = null;               // the close-up's fast-rope coil
    this.inDoors = false;           // the last sequence of the briefing: a second skip finishes
  }
  get w() { return this.mission.w; }
  get playing() { return this.active; }

  // ------------------------------------------------ public
  /** Play 'coldOpen' or 'briefing'; resolves when it ends or is skipped. */
  play(name) {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.name = name;
      this.begin();
      this.run(name === 'coldOpen' ? () => this.coldOpen() : () => this.briefing());
    });
  }
  /** Stop without finishing (a reset or a return to the menu): nothing is resolved. */
  stop() {
    if (!this.active) { this.clearCabin(); return; }
    this.tl.abort();
    G.audio.stopVoices();
    this.cleanup();
    this.end();
    this.clearCabin();
    this.resolve = null;
  }

  // ------------------------------------------------ setup and teardown
  begin() {
    this.tl.abort(); this.tl.t = 0;
    this.active = true; this.skipHold = 0; this.skipLatch = false; this.slow = 1; this.inDoors = false;
    this.stepHooks.length = 0; this.frameHooks.length = 0;
    G.cinematic = true;
    G.render.setLetterbox(true);
    G.render.lens.grain.value = 0.06;
    this.root.innerHTML = '';
    this.blackEl = el('div', 'cine-black'); this.root.appendChild(this.blackEl);
    this.grainEl = el('div', 'grain'); this.root.appendChild(this.grainEl);
    this.overlay = el('div', 'cine-overlay'); this.root.appendChild(this.overlay);
    this.skipEl = el('div', 'skipvote');
    this.skipEl.innerHTML = '<svg class="skipring" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8"/></svg><span></span>';
    this.root.appendChild(this.skipEl);
    this.updateSkipLabel();
    G.touch.setLayout('cine');
    this.black(1, 0);
  }
  end() {
    this.active = false;
    this.tl.abort();
    G.cinematic = false;
    G.render.setLetterbox(false);
    G.render.setDOF(false);
    G.render.lens.grain.value = 0.02;
    G.render.lens.flash.value = 0;
    G.rig.handheld = 0;
    G.audio.setSlowMo(false);
    this.cur = null;
    this.root.innerHTML = '';
  }
  /** Free what this cutscene built (the gala cast and its props). The briefing's cabin cast stays aboard. */
  cleanup() {
    for (const a of this.actors) a.dispose();
    this.actors.length = 0;
    for (const p of this.props) { if (p.dispose) p.dispose(); else disposeObj(p); }
    this.props.length = 0;
    for (const un of this.unsubs) un();
    this.unsubs.length = 0;
    this.rope = null;
    this.gala = null;
    this.stepHooks.length = 0; this.frameHooks.length = 0;
    this.slow = 1;
    const w = this.w;
    if (w && w.lounge) {
      w.lounge.setPower(1);
      w.lounge.setTidy(false);
      for (const d of w.lounge.doors) { d.open = 0; d.vel = 0; }
      for (const c of w.lounge.chandeliers) { c.ax = c.az = c.vx = c.vz = 0; }
    }
    if (w && w.storm) w.storm.shelters[1] = null;
  }
  clearCabin() {
    if (!this.cabin) return;
    for (const a of this.cabin.actors) a.dispose();
    if (this.cabin.holo) this.cabin.holo.dispose();
    this.cabin = null;
  }

  // ------------------------------------------------ the script runner and skipping
  async run(fn) {
    const gen = this.tl.gen;
    try { await fn(); } catch (e) { if (e !== ABORT) throw e; return; }
    if (gen === this.tl.gen && this.active) this.finish();
  }
  finish() {
    const name = this.name;
    this.cleanup();
    if (name === 'briefing') this.keepCabin();
    // blend from the last shot into the gameplay camera
    const rig = G.rig;
    this.end();
    rig.fromPos.copy(rig.lastWorldPos); rig.fromQuat.copy(rig.lastWorldQuat);
    rig.blend = { t: 0, dur: C.BLEND_OUT };
    const r = this.resolve; this.resolve = null;
    if (r) r(name);
  }
  skip() {
    const a = G.audio;
    a.sfx('uiSelect');
    if (this.name === 'coldOpen' || this.inDoors) {
      this.tl.abort();
      a.stopVoices();
      this.finish();
      return;
    }
    // the briefing: straight to the doors at the orbit entry, the cabin as it is before them
    this.tl.abort();
    a.stopVoices();
    this.overlay.innerHTML = '';
    this.stepHooks.length = 0; this.frameHooks.length = 0;
    this.resetCabin();
    this.w.fleet.atOrbitEntry();
    for (const h of [this.w.fleet.w1, this.w.fleet.w2]) { h.m.setDoor('left', 0); h.m.setDoor('right', 0); }
    this.w.fleet.w2.m.setDoor('left', 1);
    a.musicMode('hwBriefing'); a.setMusic(0.8);
    this.black(1, 0);
    this.run(() => this.doors(true));
  }

  // ------------------------------------------------ helpers for the scripts
  wait(s) { return this.tl.wait(s); }
  at(s, fn) { const gen = this.tl.gen; this.tl.wait(s).then(() => { if (gen === this.tl.gen) fn(); }, () => {}); }
  async voice(id, opts = {}, min = 0) {
    const gen = this.tl.gen;
    await Promise.all([G.audio.say(id, opts), this.tl.wait(min)]);
    if (gen !== this.tl.gen) throw ABORT;
  }
  black(to, seconds = 0.6) {
    if (!this.blackEl) return;
    this.blackEl.style.transition = 'opacity ' + seconds + 's ease';
    this.blackEl.style.opacity = String(to);
  }
  /**
   * Start a shot: { space (an Object3D, or null for TF), dur, pos, look, fov, roll, ease, handheld, blend }.
   * pos/look are [x,y,z] keys (1, 2 or a Catmull-Rom path through 3+) or a function (k, t, out) in the shot's space.
   */
  shot(def) {
    const s = Object.assign({ space: null, dur: 4, fov: 50, roll: 0, ease: 'inOut', handheld: 0, blend: 0 }, def);
    s.t = 0;
    s.posFn = pathFn(s.pos);
    s.lookFn = pathFn(s.look);
    this.cur = s;
    G.rig.setMode('cine', { space: s.space, blend: s.blend || undefined });
    G.rig.handheld = s.handheld;
    this.evalShot(0);
  }
  evalShot(dt) {
    const s = this.cur;
    if (!s) return;
    s.t += dt;
    const k = clamp(s.t / s.dur, 0, 1), e = (EASE[s.ease] || easeInOut)(k);
    const cine = G.rig.cine;
    s.posFn(e, s.t, cine.pos);
    s.lookFn(e, s.t, cine.look);
    cine.fov = Array.isArray(s.fov) ? lerp(s.fov[0], s.fov[1], e) : s.fov;
    cine.roll = Array.isArray(s.roll) ? lerp(s.roll[0], s.roll[1], e) : s.roll;
  }
  typewriter(text, cps = 14) {
    const d = el('div', 'typewriter');
    this.overlay.appendChild(d);
    let i = 0;
    const tick = () => {
      if (!d.parentNode) return;
      i++;
      d.textContent = text.slice(0, i);
      if (text[i - 1] && text[i - 1] !== ' ') G.audio.sfx('tap', { gain: 0.18 });
      if (i < text.length) this.at(1 / cps, tick);
    };
    this.at(0.2, tick);
    return d;
  }
  titleSlam(title, sub) {
    const d = el('div', 'title-slam');
    d.textContent = title;
    if (sub) d.appendChild(el('small', null, sub));
    this.overlay.innerHTML = '';
    this.overlay.appendChild(d);
    return d;
  }
  newsBanner(text) {
    const d = el('div', 'news-banner');
    d.innerHTML = '<div class="tag">BREAKING</div><div class="txt"></div><div class="sub"><span class="live">● LIVE</span>PORT CALDER · HALCYON TOWER</div>';
    d.querySelector('.txt').textContent = text.replace(/^BREAKING — /, '');
    this.overlay.innerHTML = '';
    this.overlay.appendChild(d);
    return d;
  }
  updateSkipLabel(votes) {
    if (!this.skipEl) return;
    const span = this.skipEl.querySelector('span');
    const key = G.input.mode === 'touch' ? 'SKIP' : G.input.keyLabel('skip');
    span.textContent = votes || 'HOLD ' + key + ' TO SKIP';
  }

  // ------------------------------------------------ per step and frame
  step(dt) {
    if (!this.active) {
      if (this.cabin) this.stepCabin(dt);
      return;
    }
    this.tl.step(dt);
    for (const h of this.stepHooks) h(dt);
    const gdt = dt * this.slow;
    for (const a of this.actors) a.step(gdt);
    if (this.cabin) this.stepCabin(dt);
  }
  stepCabin(dt) {
    for (const a of this.cabin.actors) a.step(dt);
    if (this.cabin.holo && this.cabin.holo.group.visible) this.cabin.holo.update(dt);
  }
  frame(realDt) {
    if (this.cabin) { for (const a of this.cabin.actors) a.frame(); this.placeRifle(); }
    if (!this.active) return;
    if (!G.paused) this.evalShot(realDt);
    for (const a of this.actors) a.frame();
    for (const h of this.frameHooks) h(realDt);
    if (!G.paused) {
      const held = G.input.held('skip');
      if (!held) this.skipLatch = false;
      this.skipHold = held && !this.skipLatch ? this.skipHold + realDt : Math.max(0, this.skipHold - realDt * 3);
      if (this.skipHold >= C.SKIP_HOLD && this.tl.t > 0.5) {
        this.skipHold = 0; this.skipLatch = true;
        if (G.mode === 'solo') this.skip();
        else G.bus.emit('cine:skipVote', { id: G.localId });
      }
    }
    if (this.skipEl) {
      const arc = this.skipEl.querySelector('.arc');
      if (arc) arc.style.strokeDashoffset = String(50.3 * (1 - clamp(this.skipHold / C.SKIP_HOLD, 0, 1)));
    }
  }

  // =============================================================================================== 1. THE GALA
  /** The gala's cast in the Sky Lounge: guests, staff, Elena Marsh, Rook and his mercenaries (hidden in the kitchen). */
  buildGala() {
    const g = this.w.floors.f60, rng = mulberry32(2310);
    const guests = [], staff = [], mercs = [];
    const rows = [12.6, 13.6, 14.6, 15.6, 16.6];
    let n = 0;
    for (const z of rows) for (let i = 0; i < 7 && n < C.GALA_GUESTS; i++, n++) {
      const x = -5.4 + i * 1.8 + (rng() - 0.5) * 0.6, zz = z + (rng() - 0.5) * 0.3;
      const fem = rng() < 0.5;
      const a = Actor.build(fem ? 'guestFemale' : 'guestMale', 500 + n * 13, g);
      a.at(x, Y0, zz, facing(x, zz, 0, 9.9) + (rng() - 0.5) * 0.7);
      a.a.setBase('guestChat', { fade: 0, time: rng() * 5 });
      a.fem = fem;
      guests.push(a);
    }
    // staff: [0] carries the tray to the table by the stage, [1] is his partner; the rest serve round the room
    const staffAt = [[-7.1, 11.7, Math.PI / 2], [-5.6, 12.0, -0.5], [9.2, 2.6, 0.8], [-9.4, 2.2, -1.2], [11.4, 13.4, 2.4], [-11.4, 15.4, -2.0]];
    staffAt.slice(0, C.GALA_STAFF).forEach(([x, z, yaw], i) => {
      const a = Actor.build('staff', 800 + i * 17, g).at(x, Y0, z, yaw);
      a.a.setBase(i === 1 ? 'guestChat' : 'staffTray', { fade: 0, time: rng() * 4 });
      staff.push(a);
    });
    const marsh = Actor.build('marsh', 61, g).at(0, YS, 9.95, Math.PI);
    marsh.a.setBase('marshStage', { fade: 0 });
    const fluteMat = new THREE.MeshPhysicalMaterial({ color: '#f4f0d8', roughness: 0.05, transparent: true, opacity: 0.55, depthWrite: false });
    const flute = new THREE.Mesh(BAG.add(fluteGeo()), fluteMat);
    marsh.c.joints.handR.add(flute); flute.position.set(0, -0.08, 0.02); flute.rotation.x = Math.PI;
    marsh.props.push(flute);
    // Rook and the mercenaries wait in the kitchen behind the service doors: always in the scene (hidden by its walls)
    // so their lights and materials are compiled with everything else and nothing recompiles when they burst out
    const rook = Actor.build('rook', 77, g).at(-6.2, Y0, -9.3, Math.PI / 2);
    rook.arm('rookPistol', 'pistol');
    if (rook.c.coat) { rook.c.coat.floorY = Y0; rook.c.coat.wet = 1; }
    for (let i = 0; i < C.GALA_MERCS; i++) {
      const sx = i < C.GALA_MERCS / 2 ? -1 : 1, k = i % 3;
      const a = Actor.build('merc', 900 + i * 23, g).at(sx * (7.4 - k * 0.6), Y0, -9.3, -sx * Math.PI / 2);
      a.beam = this.weaponBeam(a.arm('ar9'), k === 0);
      a.sx = sx; a.k = k;
      mercs.push(a);
    }
    this.actors.push(...guests, ...staff, marsh, rook, ...mercs);
    // the tray with the pistol under its napkin, carried to the table by the stage
    const tray = new THREE.Group();
    const trayM = new THREE.MeshStandardMaterial({ color: '#c9c9c4', roughness: 0.25, metalness: 0.9 });
    tray.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.015, 24), trayM));
    const pistol = buildWeapon('p9'); pistol.rotation.set(0, 1.1, Math.PI / 2); pistol.position.set(0, 0.03, 0); tray.add(pistol);
    const napkin = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.28, 4, 4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.9, side: THREE.DoubleSide }));
    const napPivot = new THREE.Group(); napPivot.position.set(-0.15, 0.07, 0); napkin.position.set(0.15, 0, 0); napPivot.add(napkin); tray.add(napPivot);
    tray.position.set(-7.9, Y0 + 1.25, 11.5);
    g.add(tray);
    tray.userData.napkin = napPivot;
    this.props.push({ dispose: () => { disposeGear(pistol); disposeObj(tray); } });
    // the emergency light after the power cut (in the scene from the start at zero, for the same reason)
    const red = new THREE.HemisphereLight('#ff2a1a', '#2a0404', 0); red.position.set(0, -12, 0); g.add(red);
    this.props.push(red);
    const glasses = this.fallingGlasses(g, fluteMat);
    this.gala = { guests, staff, mercs, marsh, rook, tray, red, glasses };
    return this.gala;
  }
  /** A weapon light: an additive cone along the barrel, with a real spotlight on the first one per side. */
  weaponBeam(wpn, real) {
    const so = wpn.userData.sockets && wpn.userData.sockets.light;
    const holder = new THREE.Object3D();
    if (so) holder.position.copy(so.pos); else holder.position.set(0.03, 0.04, -0.4);
    wpn.add(holder);
    const c = canvas(4, 64), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    const tex = new THREE.CanvasTexture(c);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 10, 16, 1, true).translate(0, -5, 0).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.95, 1.0), map: tex, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    cone.visible = false;
    holder.add(cone);
    let spot = null;
    if (real) {
      spot = new THREE.SpotLight('#eef4ff', 0, 22, 0.32, 0.5, 1.4);
      const tg = new THREE.Object3D(); tg.position.set(0, 0, -10); holder.add(spot, tg); spot.target = tg;
    }
    this.props.push({ dispose: () => { cone.geometry.dispose(); cone.material.dispose(); tex.dispose(); holder.removeFromParent(); } });
    return { cone, spot, on(k) { cone.visible = k > 0; if (spot) spot.intensity = 45 * k; } };
  }
  /** Champagne flutes on the tables nearest the camera that topple and shatter on the marble, in slow motion. */
  fallingGlasses(parent, mat) {
    const geo = BAG.add(fluteGeo());
    const shardGeo = new THREE.BufferGeometry(); shardGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.025, 0.004, 0.012, 0.008, 0.002, 0.03], 3)); shardGeo.computeVertexNormals();
    const shardMat = new THREE.MeshPhysicalMaterial({ color: '#eef6ff', roughness: 0.02, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
    const N = 14, PER = 8;
    const shards = new THREE.InstancedMesh(shardGeo, shardMat, N * PER); shards.count = 0; shards.frustumCulled = false;
    parent.add(shards);
    const items = [], sh = [];
    const spots = [[-8.3, 16.3], [-3.5, 18.9], [-8.3, 11]];
    const rng = mulberry32(99);
    for (let i = 0; i < N; i++) {
      const [tx, tz] = spots[i % spots.length], a = rng() * Math.PI * 2, r = 0.62 + rng() * 0.2;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(tx + Math.cos(a) * r, Y0 + 0.77, tz + Math.sin(a) * r);
      parent.add(m);
      items.push({ m, vel: V(Math.cos(a) * (0.6 + rng()), 0.6 + rng() * 0.8, Math.sin(a) * (0.6 + rng())), spin: V((rng() - 0.5) * 9, (rng() - 0.5) * 4, (rng() - 0.5) * 9), live: false, delay: rng() * 1.2 });
    }
    let t = 0, on = false;
    const self = {
      start() { on = true; t = 0; for (const it of items) it.live = true; },
      step(dt) {
        if (!on) return;
        t += dt;
        for (const it of items) {
          if (!it.live || t < it.delay) continue;
          it.vel.y -= 9.81 * dt;
          it.m.position.addScaledVector(it.vel, dt);
          it.m.rotation.x += it.spin.x * dt; it.m.rotation.y += it.spin.y * dt; it.m.rotation.z += it.spin.z * dt;
          if (it.m.position.y <= Y0 + 0.02) {
            it.live = false; it.m.visible = false;
            G.audio.sfx('hwGlassTinkle', { gain: 0.5, pos: it.m.position });
            for (let k = 0; k < PER && sh.length < N * PER; k++) sh.push({ p: it.m.position.clone().setY(Y0 + 0.03), v: V((rng() - 0.5) * 3, 0.5 + rng() * 1.6, (rng() - 0.5) * 3), r: V(rng() * 6, rng() * 6, rng() * 6), w: V((rng() - 0.5) * 20, (rng() - 0.5) * 20, (rng() - 0.5) * 20), rest: false });
          }
        }
        for (const s of sh) {
          if (s.rest) continue;
          s.v.y -= 9.81 * dt; s.p.addScaledVector(s.v, dt); s.r.addScaledVector(s.w, dt);
          if (s.p.y <= Y0 + 0.004) { s.p.y = Y0 + 0.004; s.v.multiplyScalar(0.3); s.v.y = Math.abs(s.v.y) * 0.2; if (s.v.lengthSq() < 0.01) s.rest = true; }
        }
        sh.forEach((s, i) => { _m.compose(s.p, _q.setFromEuler(new THREE.Euler(s.r.x, s.r.y, s.r.z)), _v3.set(1, 1, 1)); shards.setMatrixAt(i, _m); });
        shards.count = sh.length; shards.instanceMatrix.needsUpdate = true;
      },
      dispose() { for (const it of items) it.m.removeFromParent(); shards.removeFromParent(); shardGeo.dispose(); shardMat.dispose(); mat.dispose(); }
    };
    this.props.push(self);
    return self;
  }
  /** Water dripping from Rook's coat hem as he walks in out of the storm. */
  coatDrips(actor) {
    const N = 40, pos = new Float32Array(N * 3), life = new Float32Array(N), vel = new Float32Array(N);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfe6ff', size: 0.018, transparent: true, opacity: 0.7, depthWrite: false }));
    p.frustumCulled = false;
    this.w.floors.f60.add(p);
    let acc = 0, idx = 0;
    this.stepHooks.push((dt) => {
      if (!actor.c.root.visible) return;
      acc += dt;
      while (acc > 0.04) {
        acc -= 0.04;
        const a = Math.random() * Math.PI * 2, r = 0.22 + Math.random() * 0.12;
        actor.joint('pelvis', _v);
        pos[idx * 3] = _v.x + Math.cos(a) * r; pos[idx * 3 + 1] = Y0 + 0.75 + Math.random() * 0.25; pos[idx * 3 + 2] = _v.z + Math.sin(a) * r;
        life[idx] = 1; vel[idx] = 0; idx = (idx + 1) % N;
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { pos[i * 3 + 1] = -1e4; continue; }
        vel[i] -= 9.81 * dt; pos[i * 3 + 1] += vel[i] * dt;
        if (pos[i * 3 + 1] < Y0) life[i] = 0;
      }
      g.attributes.position.needsUpdate = true;
    });
    this.props.push(p);
  }

  async coldOpen() {
    const w = this.w, a = G.audio, lounge = w.lounge, storm = w.storm;
    lounge.setPower(1);
    lounge.setTidy(true);
    const gala = this.buildGala();
    this.coatDrips(gala.rook);
    this.stepHooks.push((dt) => gala.glasses.step(dt * this.slow));
    G.render.r.compile(G.world.scene, G.rig.camera);
    // ---- 1. 0-6 s: black, the typewriter title; a string quartet's waltz, muffled as if through glass; distant thunder
    a.musicMode('gala'); a.cue('muffle', { freq: 650, tc: 0.01 });
    a.sfx('hwThunder', { far: true, gain: 0.5 });
    this.typewriter(C.TITLE_TIME, 13);
    await this.wait(5.5);
    this.overlay.innerHTML = '';
    // ---- 2. 6-14 s: the crane up Halcyon Tower's wet south face from the street to the glowing Sky Lounge
    this.shot({ dur: 8.5, fov: 46, ease: 'inOut', pos: [[7, -255, 46], [5, -150, 38], [3, -55, 33], [1, -12.5, 29]], look: [[0, -225, 21], [0, -120, 21], [0, -30, 21], [0, -13.5, 19]] });
    this.black(0, 1.2);
    a.cue('unmuffle', { tc: 4 });
    await this.wait(8.2);
    // ---- 3. 14-24 s: inside, a slow dolly through the gala; Marsh's toast from the stage
    this.shot({ dur: 5, fov: 42, ease: 'linear', pos: [[-8.0, Y0 + 1.6, 19.2], [-4.6, Y0 + 1.55, 17.6]], look: [[-2, Y0 + 1.4, 12], [0, Y0 + 1.6, 10]] });
    await this.wait(4.6);
    this.shot({ dur: 6, fov: 34, ease: 'inOut', pos: [[2.2, Y0 + 1.6, 13.9], [1.6, Y0 + 1.62, 13.2]], look: [[0, YS + 1.5, 9.95], [0, YS + 1.55, 9.95]] });
    gala.marsh.a.play('guestToast', { fade: 0.2 });
    this.at(0.9, () => { for (const g of gala.guests) if (Math.random() < 0.7) g.a.play('guestToast', { fade: 0.25, speed: 0.9 + Math.random() * 0.2 }); });
    await this.voice('hw_marsh_01', {}, 5.5);
    // ---- 4. 24-28 s: close-up: a waiter sets a tray down; under the napkin, a pistol. Two waiters share a look
    a.cue('thin');
    const tray = gala.tray, w0 = gala.staff[0], w1 = gala.staff[1];
    this.shot({ dur: 2.4, fov: 30, ease: 'out', pos: [[-8.9, Y0 + 1.3, 12.5], [-8.75, Y0 + 1.18, 12.3]], look: [[-7.9, Y0 + 0.85, 11.5], [-7.9, Y0 + 0.8, 11.5]] });
    const t0 = this.tl.t;
    this.stepHooks.push(() => {
      const k = clamp((this.tl.t - t0) / 1.0, 0, 1);
      tray.position.y = lerp(Y0 + 1.25, Y0 + 0.785, easeOut(k));
      tray.userData.napkin.rotation.z = easeOut(clamp((this.tl.t - t0 - 1.2) / 0.6, 0, 1)) * 1.15;
    });
    w0.a.setBase(null, { fade: 0.9 });
    await this.wait(2.4);
    this.shot({ dur: 1.8, fov: 28, ease: 'linear', pos: [[-5.25, Y0 + 1.72, 12.3], [-5.3, Y0 + 1.72, 12.25]], look: [[-7.1, Y0 + 1.62, 11.7], [-7.1, Y0 + 1.62, 11.7]] });
    w1.yaw = facing(w1.pos.x, w1.pos.z, w0.pos.x, w0.pos.z); w0.yaw = facing(w0.pos.x, w0.pos.z, w1.pos.x, w1.pos.z);
    await this.wait(1.8);
    // ---- 5. 28-32 s: hard cut to black, the music dies; red emergency light; the service doors burst; a shot into the ceiling
    this.black(1, 0);
    a.cue('cut');
    a.musicMode('off');
    lounge.setPower(0);
    gala.red.intensity = 1.1;
    await this.wait(1.0);
    this.shot({ dur: 3.2, fov: 40, ease: 'linear', handheld: 0.6, pos: [[-13.5, Y0 + 1.3, -3.4], [-13.3, Y0 + 1.3, -3.6]], look: [[-8.6, Y0 + 1.2, -9.0], [-8.7, Y0 + 1.25, -8.6]] });
    this.black(0, 0.15);
    await this.wait(0.5);
    lounge.kickDoors(0, 1); lounge.kickDoors(1, 1);
    a.sfx('hwDoorBurst', { gain: 1 });
    G.rig.addTrauma(0.3);
    const spread = [[[6.8, 8.7]], [[6.6, 9.6], [6.9, 13.6]], [[6.6, 9.6], [6.6, 17.4], [6.2, 18.2]]];
    for (const m of gala.mercs) {
      m.beam.on(1);
      const route = [[8.6, -9.3], [8.3, -8.2], [8.3, 8.4], ...spread[m.k]].map(([x, z]) => [m.sx * x, z]);
      this.at(m.k * 0.35, () => m.walk(route, 3.6, (x) => { x.yaw = facing(x.pos.x, x.pos.z, 0, 14); x.a.play('weaponLightSweep', { fade: 0.2 }); }));
    }
    await this.wait(0.9);
    a.sfx('hwCeilingShot', { gain: 1 });
    G.rig.addTrauma(0.25);
    a.sfx('hwScreams', { gain: 0.9 });
    // ---- 6. 32-44 s: slow motion (0.25x): guests diving, glasses falling and shattering, weapon lights, a chandelier swinging
    await this.wait(1.0);
    this.slow = C.SLOWMO;
    a.setSlowMo(true);
    // from the south-west corner of the mezzanine, over the glass balustrade
    const SB = LV.SOUTH_BALCONY;
    this.shot({ dur: 12, fov: 46, ease: 'linear', pos: [[-16.0, SB.y + 1.75, SB.z[0] + 0.35], [-14.6, SB.y + 1.6, SB.z[0] + 0.2]], look: [[-3, Y0 + 1.0, 12.5], [-1, Y0 + 0.8, 12.0]] });
    gala.glasses.start();
    lounge.setTidy(false);
    lounge.swing(0, 0.18, 0.4); lounge.swing(1, 0.1, 2.1);
    gala.guests.forEach((g, i) => {
      this.at(Math.random() * 1.2, () => {
        g.a.play('guestFlinch', { fade: 0.08 });
        g.a.setBase(i % 3 ? 'kneelHandsOnHead' : 'guestCower', { fade: 0.5, time: Math.random() * 2 });
        if (g.fem && g.c.setSkirt) g.c.setSkirt('pool');
      });
    });
    gala.staff.forEach((s) => this.at(Math.random() * 1.5, () => s.a.setBase('staffKneel', { fade: 0.5 })));
    gala.marsh.a.play('guestFlinch', { fade: 0.08 });
    this.at(0.4, () => a.sfx('hwScreams', { gain: 0.6 }));
    await this.wait(11.5);
    this.slow = 1;
    a.setSlowMo(false);
    // ---- 7. 44-58 s: Rook walks in through the service doors, coat dripping, perfectly calm
    const rook = gala.rook;
    lounge.kickDoors(0, 0.6);
    rook.walk([[-8.6, -9.3], [-8.3, -8.2], [-8.3, -4.8]], 1.25);
    this.shot({ dur: 4.2, fov: 40, ease: 'linear', pos: [[-8.28, Y0 + 0.3, -1.9], [-8.3, Y0 + 0.34, -2.2]],
      look: (k, t, out) => rook.joint('head', out).add(_v3.set(0, -0.2, 0)) });
    await this.wait(4.2);
    // at the stage: Rook at the lectern with Marsh's microphone; Marsh pushed aside
    rook.at(0, YS, 9.95, Math.PI); rook.a.setLocomotion(0, false);
    gala.marsh.at(1.15, YS, 9.75, Math.PI / 2); gala.marsh.a.setBase('guestCower', { fade: 0 });
    gala.marsh.props.forEach((p) => p.removeFromParent());
    const mic = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.2, 8).translate(0, -0.08, 0), new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.4, metalness: 0.6 }));
    rook.c.joints.handL.add(mic); mic.position.set(0, -0.05, 0.03);
    rook.props.push(mic);
    this.shot({ dur: 7, fov: 32, ease: 'inOut', pos: [[1.4, YS + 1.35, 13.6], [1.0, YS + 1.45, 12.9]], look: [[0, YS + 1.65, 9.95], [0, YS + 1.7, 9.95]] });
    await this.voice('hw_rook_01', {}, 5.5);
    // he turns to her
    rook.yaw = facing(0, 9.95, 1.15, 9.75);
    this.shot({ dur: 5, fov: 34, ease: 'inOut', pos: [[-0.75, YS + 1.85, 10.75], [-0.65, YS + 1.82, 10.65]], look: [[1.15, YS + 1.0, 9.75], [1.15, YS + 0.95, 9.75]] });
    await this.voice('hw_rook_02', {}, 4);
    // ---- 8. 58-68 s: the pull-back: the tower in the storm, police lights far below, the news banner
    this.shot({ dur: 10.5, fov: 48, ease: 'out', pos: [[0, -12, 34], [-40, 2, 120], [-75, 18, 220]], look: [[0, -13, 18], [0, -20, 0], [0, -40, 0]] });
    this.at(1.2, () => this.newsBanner(C.NEWS_BANNER));
    await this.wait(1.4);
    await this.voice('hw_news_01', {}, 7.6);
    // ---- 9. 68-75 s: lightning strikes the spire; the title slam
    const spire = V(HW.tower.MAST.pos[0], HW.tower.MAST.pos[1] + HW.tower.MAST.h, HW.tower.MAST.pos[2]);
    this.overlay.innerHTML = '';
    this.shot({ dur: 7, fov: 40, ease: 'linear', pos: [[-46, -26, 78], [-44, -25, 74]], look: [[6, 2, -6], [6, 3, -6]] });
    await this.wait(0.5);
    storm.strike(spire);
    a.sfx('hwStrike', { gain: 1 });
    G.rig.addTrauma(0.35);
    a.cue('slam');
    await this.wait(0.25);
    this.titleSlam('OPERATION HIGHWIRE', 'HALCYON TOWER · PORT CALDER');
    await this.wait(5.2);
    this.black(1, 1.0);
    await this.wait(1.1);
  }

  // =============================================================================================== 2. THE BRIEFING
  /**
   * Seat the squad (the players' own characters; solo extras on the empty Wraith 1 bench seats), Mercer with his
   * tablet, the crew chief, and Hawk prone in Wraith 2's open left door. Overwatch players ride Wraith 2's aft seats.
   */
  buildCabin() {
    this.clearCabin();
    const f = this.w.fleet, w1 = f.w1, w2 = f.w2, seats = w1.m.seats;
    const actors = [], squad = [];
    const bySlot = new Map();
    for (const p of G.players.values()) if (p.c) bySlot.set(p.slot, p);
    let aft = 0;
    for (let slot = 0; slot < 4; slot++) {
      const p = bySlot.get(slot);
      const inW2 = !!(p && p.hwSeat && p.hwSeat.heli === 'wraith2');
      const body = inW2 ? w2.m.body : w1.m.body;
      let m;
      if (p) {
        p.setState('hwBriefing');
        p.setSpace(body);
        m = new Actor(p.c, p.a, body);
        m.player = p;
      } else if (G.mode === 'solo') {
        m = Actor.build('operator', 101 + slot * 37, body, { stripe: CONFIG.hud.STRIPES[slot] });
      } else continue;
      m.slot = slot; m.body = body;
      m.seat = inW2 ? { s: w2.m.seats.benchAft[aft++ % 2], yaw: 0 } : { s: seats.bench[slot], yaw: Math.PI };
      this.seatMember(m);
      if (!inW2) squad.push(m);
      actors.push(m);
    }
    const mercer = Actor.build('mercer', 41, w1.m.body).at(seats.mercer.x, seats.mercer.y - 0.40, seats.mercer.z, 0);
    mercer.a.setBase('sitHeli', { fade: 0 });
    const tablet = buildHoloTablet(); w1.m.body.add(tablet); tablet.visible = false;
    mercer.props.push(tablet);
    const chief = Actor.build('crewChief', 53, w1.m.body).at(seats.chief.x - 0.05, 0.4, seats.chief.z + 0.05, Math.PI / 2);
    chief.a.setBase('chiefKneel', { fade: 0 });
    const hawk = Actor.build('hawk', 71, w2.m.body).at(0.55, 0.52, -0.1, Math.PI / 2);
    hawk.prone = true;
    hawk.a.setBase('hawkProne', { fade: 0 });
    // the MR-12 rests on its bipod at the door sill under his hands, pointing out of the door (the standing hold
    // would put it through the floor with him lying flat), placed each frame at his right hand
    const mr12 = buildWeapon('mr12');
    if (mr12.userData.setCaps) mr12.userData.setCaps(0);
    w2.m.body.add(mr12); mr12.rotation.set(0, Math.PI / 2, 0);
    hawk.props.push(mr12);
    actors.push(mercer, chief, hawk);
    const holo = buildHologram();
    w1.m.body.add(holo.group);
    this.cabin = { actors, squad, mercer, chief, hawk, tablet, mr12, holo, w1, w2 };
    return this.cabin;
  }
  /** Hawk's rifle under his right hand, level, out of Wraith 2's left door (Wraith 2's body frame). */
  placeRifle() {
    const cb = this.cabin, body = cb.w2.m.body, g = cb.mr12.userData.sockets.handR;
    body.worldToLocal(cb.hawk.joint('handR', _v));
    _v2.copy(g.pos).applyQuaternion(cb.mr12.quaternion);
    cb.mr12.position.copy(_v).sub(_v2);
    cb.mr12.position.y = Math.max(cb.mr12.position.y, 0.47);
  }
  /** On the bench in headset, belted in: sitHeli on the seat, no weapon. */
  seatMember(m) {
    const { s, yaw } = m.seat;
    m.disarm();
    m.at(s.x, s.y - 0.40, s.z, yaw);
    m.a.stopAll(0); m.a.setWeapon(null); m.a.setBase('sitHeli', { fade: 0, time: m.slot * 1.3 });
  }
  /** After the briefing the cabin cast stays aboard (the hologram and tablet put away); the players go to the phase. */
  keepCabin() {
    const cb = this.cabin;
    if (!cb) return;
    cb.holo.group.visible = false; cb.tablet.visible = false;
    cb.mercer.a.stop('upper', 0.3);
    this.doorLight(cb.w2, false);
    cb.actors = cb.actors.filter((x) => !x.player);
    cb.squad = cb.squad.filter((x) => !x.player);
  }
  /** The cabin cast seated as the briefing leaves it (for anything that starts in the orbit without the briefing). */
  seatCabin() { this.buildCabin(); this.keepCabin(); }
  /** Put the cabin back as it is before the doors (a skip from anywhere in the briefing). */
  resetCabin() {
    const cb = this.cabin;
    if (!cb) return;
    for (const un of this.unsubs) un();
    this.unsubs.length = 0;
    if (this.rope) { this.rope.removeFromParent(); this.rope = null; }
    for (const m of cb.actors) if (m.seat) this.seatMember(m);
    cb.holo.group.visible = false; cb.tablet.visible = false;
    cb.mercer.a.stop('upper', 0.2);
    this.doorLight(cb.w2, false);
    if (cb.mr12.userData.setCaps) cb.mr12.userData.setCaps(1);
    cb.chief.a.stopAll(0.1); cb.chief.a.setBase('chiefKneel', { fade: 0.1 });
  }
  /** Keep Mercer's tablet in his hands and the hologram over it (Wraith 1's body frame). */
  placeTablet() {
    const cb = this.cabin;
    if (!cb || !cb.tablet.visible) return;
    const body = cb.w1.m.body;
    cb.mercer.joint('handL', _v); cb.mercer.joint('handR', _v2);
    _v.add(_v2).multiplyScalar(0.5);
    body.worldToLocal(_v);
    cb.tablet.position.copy(_v).add(_v3.set(0, 0.02, -0.06));
    cb.tablet.rotation.set(-0.35, 0, 0);
    cb.holo.group.position.copy(cb.tablet.position).add(_v3.set(0, 0.11, -0.12));
  }
  /** Wraith 1's cabin is dry with its doors shut: a rain shelter on the body until the door is hauled open. */
  shelterCabin(w1) {
    const marker = new THREE.Object3D(); marker.position.set(0, 1.45, -0.05); w1.m.body.add(marker);
    this.props.push(marker);
    this.w.storm.shelters[1] = { object: marker, half: V(1.25, 1.1, 2.0) };
  }
  mercerHead(out) { return this.cabin.w1.m.body.worldToLocal(this.cabin.mercer.joint('head', out)); }
  /** Wraith 2's red light moved low to the open door to key Hawk's face and scope (no new light: no recompile). */
  doorLight(w2, on) {
    w2.m.cabinLight.position.set(on ? -0.85 : 0, on ? 1.15 : 1.9, -0.05);
    w2.m.cabinLight.intensity = on ? C.CABIN_RED * 0.8 : C.CABIN_RED;
  }

  async briefing() {
    const w = this.w, a = G.audio, f = w.fleet;
    f.toAirStation();
    const cb = this.buildCabin(), w1 = f.w1, w2 = f.w2;
    this.shelterCabin(w1);
    this.frameHooks.push(() => this.placeTablet());
    w2.m.setDoor('left', 1);
    w1.m.cabinLight.intensity = 0;
    w2.m.cabinLight.intensity = C.CABIN_RED;
    w.station.group.visible = true;
    a.musicMode('off');
    G.render.r.compile(G.world.scene, G.rig.camera);
    // ---- 1. 0-10 s: the apron; Wraith 1 lifts off and dips its nose; a low camera under it; Wraith 2 follows
    const lowCam = stationPoint(-5, 0.45, -15, V(0, 0, 0));
    this.shot({ dur: 10, fov: 54, ease: 'linear', handheld: 0.4, pos: (k, t, out) => out.copy(lowCam).add(_v3.set(0, k * 1.2, 0)),
      look: (k, t, out) => out.copy(w1.pos).add(_v3.set(0, 2.2, 0)) });
    this.black(0, 1.0);
    f.briefing(C.BRIEFING - 14);
    await this.wait(10);
    // ---- 2. 10-22 s: the fast, low run between the towers; neon smeared on wet glass; lightning
    a.musicMode('hwBriefing'); a.setMusic(0.2);
    this.shot({ dur: 6.5, fov: 58, ease: 'linear', handheld: 0.5, pos: (k, t, out) => w1.toWorld(_v3.set(-4.5 + k * 1.5, 1.8, 15 - k * 3), out),
      look: (k, t, out) => w1.toWorld(_v3.set(0, 1.6, -12), out) });
    await this.wait(6.5);
    w.storm.bolt.next = 0.6;
    this.shot({ dur: 5.5, fov: 44, ease: 'linear', pos: (k, t, out) => w1.toWorld(_v3.set(-24 + k * 6, -3 + k * 2, -18 + k * 30), out),
      look: (k, t, out) => w1.toWorld(_v3.set(0, 1.5, 0), out) });
    await this.wait(5.5);
    // ---- 3. 22-30 s: the cabin under red light, the squad in headsets
    f.setRiding(w1, false);
    w1.m.cabinLight.intensity = C.CABIN_RED;
    this.shot({ space: w1.m.body, dur: 8, fov: 56, ease: 'linear', handheld: 0.35, pos: [[-0.15, 1.6, 1.05], [0.1, 1.56, 0.7]], look: [[-0.4, 1.3, -1.55], [-0.1, 1.25, -1.55]] });
    a.cue('swell'); a.setMusic(0.35);
    await this.wait(7.5);
    // ---- 4. 30-90 s: Mercer's hologram; the parts light up as he speaks
    cb.tablet.visible = true; cb.holo.group.visible = true; cb.holo.clear();
    cb.mercer.a.play('mercerTablet', { fade: 0.4 });
    a.sfx('hwHoloOn', { gain: 0.8 });
    this.placeTablet();
    const overSquad = () => this.shot({ space: w1.m.body, dur: 9, fov: 46, ease: 'linear', handheld: 0.25, pos: [[0.0, 1.62, -1.8], [0.05, 1.6, -1.72]], look: (k, t, out) => this.mercerHead(out) });
    const onHolo = (dz = 0) => this.shot({ space: w1.m.body, dur: 7, fov: 38, ease: 'linear', pos: (k, t, out) => out.copy(cb.holo.group.position).add(_v3.set(-0.78 + k * 0.1, 0.12, -0.3 + dz * 3)),
      look: (k, t, out) => out.copy(cb.holo.group.position).add(_v3.set(0, 0.2, 0)) });
    const faces = () => this.shot({ space: w1.m.body, dur: 6, fov: 40, ease: 'linear', handheld: 0.3, pos: [[0.4, 1.55, 0.2], [0.1, 1.55, 0.15]], look: [[-0.5, 1.66, -1.55], [0.3, 1.66, -1.55]] });
    const lines = [
      ['hw_brief_01', ['hostages', 'lounge'], overSquad],
      ['hw_brief_02', ['stairs'], onHolo],
      ['hw_brief_03', ['sentries'], () => onHolo(0.05)],
      ['hw_brief_04', ['pad', 'rappel'], overSquad],
      ['hw_brief_05', ['breach'], faces],
      ['hw_brief_06', ['plant'], onHolo],
      ['hw_brief_07', ['shaft', 'vault'], () => onHolo(-0.05)],
      ['hw_brief_08', ['clock'], overSquad],
      ['hw_brief_09', [], faces]
    ];
    let i = 0;
    for (const [id, parts, cam] of lines) {
      cam();
      cb.holo.clear();
      for (const p of parts) cb.holo.show(p);
      if (id === 'hw_brief_09') for (const p of Object.keys(cb.holo.parts)) if (p !== 'clock') cb.holo.parts[p].k = 1;
      a.setMusic(0.35 + 0.4 * (i++ / lines.length));
      await this.voice(id, {}, 4.5);
    }
    cb.holo.clear();
    // ---- 5. 90-96 s: Wraith 2, Hawk prone in the open door behind his rifle
    this.doorLight(w2, true);
    w.storm.bolt.next = 1.2;
    this.shot({ space: w2.m.body, dur: 6, fov: 40, ease: 'linear', handheld: 0.3, pos: [[-2.25, 0.82, -1.15], [-2.05, 0.78, -0.95]], look: [[-1.15, 0.62, -0.3], [-1.1, 0.6, -0.25]] });
    await this.voice('hw_hawk_01', {}, 5.5);
    // ---- 6. 96-104 s: close-ups: a magazine locked in, a scope uncapped, a glove tightening on a rope
    await this.closeUps();
    // ---- 7. 104-110 s: "Doors!"
    await this.doors(false);
  }
  async closeUps() {
    const a = G.audio, cb = this.cabin, w1 = cb.w1, w2 = cb.w2, body1 = w1.m.body, body2 = w2.m.body;
    a.setMusic(0.6);
    // a magazine seated (a solo extra, or the first player, with a rifle for the moment)
    const m = cb.squad.find((x) => !x.player) || cb.squad[0];
    if (m) {
      const rifle = m.player ? null : m.arm('mk7');
      m.a.setBase('sitHeliArmed', { fade: 0.15 });
      this.unsubs.push(m.a.on((ev) => { if (ev === 'magSeat') a.sfx('hwMagIn', { gain: 0.9 }); }));
      a.cue('drum');
      m.a.play('magCheck', { fade: 0.1 });
      this.shot({ space: body1, dur: 2.4, fov: 36, ease: 'linear', pos: (k, t, out) => body1.worldToLocal(m.joint('handL', out)).add(_v3.set(0.38 - k * 0.04, 0.3, 0.62)),
        look: (k, t, out) => body1.worldToLocal(m.joint('handL', out)) });
      await this.wait(2.4);
      for (const un of this.unsubs) un();
      this.unsubs.length = 0;
      if (rifle) m.disarm();
      m.a.setBase('sitHeli', { fade: 0.2 });
    }
    // the scope's caps flipped open
    a.cue('drum');
    const sight = cb.mr12.userData.sockets.sight;
    const scopeAt = (out) => { cb.mr12.updateMatrixWorld(true); return out.copy(sight.pos).applyMatrix4(cb.mr12.matrixWorld); };
    this.shot({ space: body2, dur: 2.2, fov: 30, ease: 'linear', pos: (k, t, out) => body2.worldToLocal(scopeAt(out)).add(_v3.set(-0.12, 0.34 - k * 0.04, 0.36)),
      look: (k, t, out) => body2.worldToLocal(scopeAt(out)) });
    this.at(0.6, () => { if (cb.mr12.userData.setCaps) cb.mr12.userData.setCaps(1); a.sfx('hwCapFlip', { gain: 0.9 }); });
    await this.wait(2.2);
    this.doorLight(w2, false);
    // a glove tightening on the fast-rope at the door
    a.cue('drum');
    const chief = cb.chief;
    chief.at(-0.75, 0.4, 0.95, Math.PI / 2);
    chief.a.play('crewChiefSignal', { fade: 0.1, time: 0.85, speed: 0.12 });
    const rope = this.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.2, 8), new THREE.MeshStandardMaterial({ color: '#2b2b26', roughness: 0.95 }));
    body1.add(rope);
    this.props.push(rope);
    this.frameHooks.push(() => { if (rope.parent) rope.position.copy(body1.worldToLocal(chief.joint('handR', _v))); });
    this.shot({ space: body1, dur: 2.2, fov: 32, ease: 'linear', pos: (k, t, out) => body1.worldToLocal(chief.joint('handR', out)).add(_v3.set(0.55, 0.12, -0.5 + k * 0.05)),
      look: (k, t, out) => body1.worldToLocal(chief.joint('handR', out)) });
    this.at(0.3, () => a.sfx('hwGloveRope', { gain: 0.9 }));
    await this.wait(2.2);
    rope.removeFromParent(); this.rope = null;
  }
  /** Mercer calls "Doors!"; the crew chief hauls the left door back, rain blasts in, the tower fills the frame. */
  async doors(fromSkip) {
    const a = G.audio, cb = this.cabin, w1 = cb.w1;
    this.inDoors = true;
    if (fromSkip) { w1.m.cabinLight.intensity = C.CABIN_RED; this.w.fleet.setRiding(w1, false); }
    const chief = cb.chief;
    chief.at(-0.75, 0.4, 1.05, Math.PI / 2);
    chief.a.stopAll(0.1); chief.a.setBase('chiefKneel', { fade: 0 });
    this.shot({ space: w1.m.body, dur: 2.0, fov: 40, ease: 'linear', handheld: 0.3, pos: [[0.85, 1.5, -0.6], [0.8, 1.5, -0.5]], look: (k, t, out) => this.mercerHead(out) });
    this.black(0, fromSkip ? 0.4 : 0);
    a.cue('riser', { dur: 2 });
    await this.voice('hw_mercer_doors', { now: true }, 1.0);
    // the door hauled back: the tower fills the frame
    const tower = V(0, -2, 0);
    this.shot({ space: null, dur: 5.5, fov: [52, 42], ease: 'out', handheld: 0.5, pos: (k, t, out) => w1.toWorld(_v3.set(0.75, 1.55, 0.15 - k * 0.1), out),
      look: (k, t, out) => out.copy(tower) });
    chief.a.play('doorSlideKneel', { fade: 0.08 });
    const t0 = this.tl.t;
    let opened = false, wet = false;
    this.stepHooks.push(() => {
      const k = clamp((this.tl.t - t0 - 0.3) / 0.8, 0, 1);
      w1.m.setDoor('left', easeInOut(k));
      if (k > 0 && !opened) { opened = true; a.sfx('hwDoorSlide', { gain: 1 }); }
      if (k > 0.3 && !wet) { wet = true; this.w.storm.shelters[1] = null; this.w.fleet.setRiding(w1, true); }
    });
    await this.wait(1.1);
    a.cue('bigHit');
    a.setMusic(1);
    G.rig.addTrauma(0.3);
    await this.wait(3.8);
    this.inDoors = false;
  }
}
