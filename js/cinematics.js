// Cinematics: a shot-list camera system with actor and audio cues on one timeline, and the briefing that opens
// every mission (2 minutes, or a 25 s short version from the ramp opening). The timeline waits for each voice line
// ("await voice") instead of using fixed times; the times in the comments are targets. The green light lands on the
// biggest music hit, and control passes to the players on that beat.
import * as THREE from 'three';
import { G } from './state.js';
import { CONFIG, ROLES, DIFFICULTY } from './config.js';
import { clamp, lerp, easeInOut, easeOut, easeIn, el, DEG } from './utils.js';
import { buildCharacter } from './models/characters.js';
import { Animator } from './anim/animator.js';
import { registerStates } from './entities/player.js';
import { makeGlow } from './textures.js';

const T = CONFIG.transport;
const C = CONFIG.cine;
const ABORT = { abort: true };
const CALLSIGNS = ['VIPER ONE', 'VIPER TWO', 'VIPER THREE', 'VIPER FOUR'];
const EXTRA_NAMES = ['Hale', 'Okafor', 'Brandt', 'Reyes'];
const EXTRA_ROLES = ['pointman', 'tech', 'medic', 'breacher'];
const SEAT_Z = [0.4, 1.0, 1.6, 2.2];              // the squad's troop seats on the left wall
const SEAT_X = -2.42;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const EASE = { linear: (k) => k, inOut: easeInOut, out: easeOut, in: easeIn };

// ---------------------------------------------------------------- timeline
/** A clock advanced by the fixed simulation step; waits resolve on it and reject with ABORT when the script is cut. */
class Timeline {
  constructor() { this.t = 0; this.waits = []; this.gen = 0; }
  step(dt) {
    this.t += dt;
    for (let i = this.waits.length - 1; i >= 0; i--) {
      const w = this.waits[i];
      if (this.t >= w.at) { this.waits.splice(i, 1); w.resolve(); }
    }
  }
  wait(s) {
    const gen = this.gen;
    return new Promise((res, rej) => {
      this.waits.push({ at: this.t + Math.max(0, s), resolve: () => (gen === this.gen ? res() : rej(ABORT)), reject: () => rej(ABORT) });
    });
  }
  abort() {
    this.gen++;
    const w = this.waits; this.waits = [];
    for (const x of w) x.reject();
  }
}

// ---------------------------------------------------------------- cast
/** One operator in the briefing: the player's own character (any player online), or a solo extra for the cutscene. */
class CastMember {
  constructor(slot, data) {
    this.slot = slot;
    this.name = data.name;
    this.role = data.role;
    this.stripe = data.stripe;
    this.player = data.player || null;
    this.extra = !data.player;
    if (this.player) { this.c = this.player.c; this.a = this.player.a; }
    else {
      this.c = buildCharacter('operator', { seed: 101 + slot * 37, stripe: data.stripe });
      this.a = new Animator(this.c, { seed: 101 + slot * 37 });
      this.c.animator = this.a;
    }
    this.pos = new THREE.Vector3(SEAT_X, 0, SEAT_Z[slot]);
    this.yaw = -Math.PI / 2;
    this.target = null; this.speed = 0;
    this.exit = null;             // the scripted run off the ramp on GREEN (solo extras)
    this.breathT = 0.5 + slot * 0.7;
  }
  sit() {
    const tr = G.world.transport;
    if (this.c.root.parent !== tr.group) tr.group.add(this.c.root);
    this.c.root.visible = true;
    this.pos.set(SEAT_X, 0, SEAT_Z[this.slot]); this.yaw = -Math.PI / 2;
    this.target = null; this.exit = null;
    const a = this.a;
    a.enabled = true; a.stopAll(0); a.setWeapon(null); a.setLook(0, 0);
    this.seatBase = ['lobbyIdle', 'lobbyIdle2', 'lobbyIdle', 'lobbyIdle3'][this.slot];
    a.setBase(this.seatBase, { fade: 0 });
    this.c.setNVG(false); this.c.nvgT = 0; this.c.setOxygen(false);
    a.update(1 / 60); this.place();
  }
  /** Standing at the ramp hinge, where the RAMP state puts the player on the green light. */
  stage() {
    this.pos.set(-0.9 + this.slot * 0.6, 0, 8.0); this.yaw = Math.PI;
    this.target = null;
    this.a.stopAll(0); this.a.setBase(null, { fade: 0 }); this.a.setLocomotion(0, false);
    this.a.update(1 / 60); this.place();
  }
  walkTo(x, z, speed) { this.target = new THREE.Vector3(x, 0, z); this.speed = speed; this.a.setBase(null); }
  step(dt) {
    if (this.exit) {
      const e = this.exit;
      e.t += dt;
      if (this.pos.z < T.EXIT_Z) {
        this.pos.z += 5.2 * dt; this.a.setLocomotion(5.2, false);
      } else {
        if (!e.jumped) { e.jumped = true; this.a.play('rampRunExit', { fade: 0.05, time: 0.6 }); }
        e.vy -= 9.8 * dt; this.pos.y += e.vy * dt; this.pos.z += 6 * dt;
      }
      if (this.pos.y < -25) { this.c.root.visible = false; this.exit = null; this.gone = true; }
      return;
    }
    if (!this.target) return;
    _v.subVectors(this.target, this.pos); _v.y = 0;
    const d = _v.length();
    if (d < 0.08) { this.target = null; this.a.setLocomotion(0, false); return; }
    const sp = Math.min(this.speed, d * 2.5 + 0.3);
    this.pos.addScaledVector(_v, Math.min(d, sp * dt) / d);
    const want = Math.atan2(-_v.x, -_v.z);
    this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 8);
    this.a.setLocomotion(sp, false);
  }
  place() {
    this.c.root.position.copy(this.pos);
    this.c.root.quaternion.setFromAxisAngle(_up, this.yaw);
  }
  /** Head position in the transport's (bay) frame (placing the rig first, so it is never a stale pose). */
  head(out) { return this.joint('head', out); }
  joint(name, out) {
    this.place(); this.c.root.updateMatrixWorld(true);
    this.c.joints[name].getWorldPosition(out);
    return G.world.transport.toLocal(out, out);
  }
}

// ---------------------------------------------------------------- props built for single shots
function canvasTex(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, g: c.getContext('2d'), t };
}

/** Shot 2: lit cabin windows on the airliner's left side with a masked hijacker's silhouette walking past. */
function buildWindowSilhouette(al) {
  const z0 = 3.97, W = 4.0, H = 0.6;
  const theta = Math.acos(0.35 / 2.95);
  const n = new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0);
  const { c, g, t } = canvasTex(1024, 160);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: new THREE.Color(1.15, 1.05, 0.95), polygonOffset: true, polygonOffsetFactor: -4 }));
  const xAxis = new THREE.Vector3(0, 0, 1), yAxis = new THREE.Vector3().crossVectors(n, xAxis);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, n));
  mesh.position.set(-2.95 * Math.sin(theta), 2.95 * Math.cos(theta), z0).addScaledVector(n, 0.018);
  mesh.visible = false; mesh.renderOrder = 2;
  al.group.add(mesh);
  const CW = 1024, CH = 160, pxPerM = CW / W, pyPerM = CH / H, cy = CH / 2;
  const windows = [];
  for (let k = 46; k <= 52; k++) windows.push(-22 + 0.53 * k);
  const draw = (sz) => {
    g.clearRect(0, 0, CW, CH);
    g.globalCompositeOperation = 'source-over';
    for (const wz of windows) {
      const x = (wz - (z0 - W / 2)) * pxPerM;
      const w = 0.25 * pxPerM, h = 0.35 * pyPerM;
      const grd = g.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
      grd.addColorStop(0, '#F5B46E'); grd.addColorStop(1, '#C8743A');
      g.fillStyle = grd;
      g.beginPath();
      if (g.roundRect) g.roundRect(x - w / 2, cy - h / 2, w, h, w * 0.4); else g.rect(x - w / 2, cy - h / 2, w, h);
      g.fill();
    }
    if (sz != null) {
      // the silhouette: balaclava'd head, shoulders, a rifle muzzle ahead of him; only drawn over the lit glass
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(6,5,5,0.97)';
      const x = (sz - (z0 - W / 2)) * pxPerM, m = pyPerM / 133;
      g.beginPath(); g.ellipse(x, cy - 22 * m, 13 * m, 17 * m, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(x - 40 * m, CH); g.quadraticCurveTo(x - 36 * m, cy + 4 * m, x - 9 * m, cy + 1 * m); g.lineTo(x + 9 * m, cy + 1 * m);
      g.quadraticCurveTo(x + 36 * m, cy + 4 * m, x + 40 * m, CH); g.fill();
      g.fillRect(x - 70 * m, cy + 20 * m, 44 * m, 6 * m);
    }
    t.needsUpdate = true;
  };
  draw(null);
  return { mesh, draw };
}

/** Shot 3: a close-up set in the airliner's nose (pilot, yoke, panel, altimeter, Voss behind). */
function buildCockpitInsert(al) {
  const g = new THREE.Group();
  g.visible = false;
  const floorY = 0.15;
  const dark = new THREE.MeshStandardMaterial({ color: '#1A1D22', roughness: 0.85 });
  const panel = new THREE.MeshStandardMaterial({ color: '#202429', roughness: 0.6, emissive: new THREE.Color('#06131A'), emissiveIntensity: 1 });
  const seatM = new THREE.MeshStandardMaterial({ color: '#2B2620', roughness: 0.9 });
  const glowRed = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.35, 0.12) });
  const B = (w, h, d, x, y, z, m, rx = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.x = rx; g.add(b); return b; };
  B(2.6, 0.05, 3.6, 0, floorY - 0.025, -26.1, dark);
  B(2.6, 0.05, 2.8, 0, 2.3, -25.7, dark);
  for (const s of [-1, 1]) B(0.05, 2.2, 3.2, s * 1.3, 1.25, -25.9, dark);
  // back bulkhead with a red-lit doorway: Voss stands in front of it as a silhouette
  B(0.9, 2.2, 0.06, -0.85, 1.25, -24.4, dark); B(0.9, 2.2, 0.06, 0.85, 1.25, -24.4, dark); B(0.8, 0.3, 0.06, 0, 2.2, -24.4, dark);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.95), glowRed); door.position.set(0, 1.12, -24.32); door.rotation.y = Math.PI; g.add(door);
  // instrument panel, glare shield, screens
  B(2.1, 0.55, 0.12, 0, 1.0, -27.66, panel, -0.22);
  B(2.2, 0.06, 0.42, 0, 1.32, -27.55, dark);
  const scr = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.08, 0.3, 0.38) });
  for (const x of [-0.75, 0.15, 0.55]) { const s = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.17), scr); s.position.set(x, 1.04, -27.585); s.rotation.x = -0.22; g.add(s); }
  // the altimeter (a canvas dial redrawn as it unwinds)
  const alt = canvasTex(256, 256);
  const altMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), new THREE.MeshBasicMaterial({ map: alt.t, color: new THREE.Color(1.3, 1.3, 1.3) }));
  altMesh.position.set(-0.36, 1.04, -27.585); altMesh.rotation.x = -0.22;
  g.add(altMesh);
  const drawAlt = (ft) => {
    const c = alt.g;
    c.fillStyle = '#05080B'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#7FB8C8'; c.lineWidth = 3; c.beginPath(); c.arc(128, 128, 118, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#E8F4F8'; c.font = '700 22px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 - Math.PI / 2;
      c.fillText(String(i), 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
      c.beginPath(); c.moveTo(128 + Math.cos(a) * 108, 128 + Math.sin(a) * 108); c.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116); c.stroke();
    }
    c.fillStyle = '#000'; c.fillRect(70, 150, 116, 40);
    c.strokeStyle = '#7FB8C8'; c.strokeRect(70, 150, 116, 40);
    c.fillStyle = ft <= 10005 ? '#FFB547' : '#FFFFFF'; c.font = '700 26px monospace';
    c.fillText(Math.round(ft).toLocaleString('en-GB'), 128, 171);
    c.fillStyle = '#9FB5BF'; c.font = '700 14px monospace'; c.fillText('FT', 128, 82);
    const a = ((ft % 1000) / 1000) * Math.PI * 2 - Math.PI / 2;
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 6; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); c.stroke();
    c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(128, 128, 8, 0, Math.PI * 2); c.fill();
    alt.t.needsUpdate = true;
  };
  drawAlt(10420);
  // seats
  for (const x of [-0.55, 0.55]) {
    B(0.5, 0.1, 0.5, x, floorY + 0.42, -26.3, seatM);
    B(0.5, 0.75, 0.1, x, floorY + 0.85, -26.0, seatM, 0.12);
  }
  const pilot = buildCharacter('pilot', { seed: 11 });
  const pa = new Animator(pilot, { seed: 11 });
  pa.setBase('pilotSeated', { fade: 0 });
  pilot.root.position.set(-0.55, floorY + 0.02, -26.38);
  g.add(pilot.root);
  const voss = buildCharacter('voss', { seed: 5 });
  const va = new Animator(voss, { seed: 5 });
  voss.root.position.set(0.18, floorY, -25.05); voss.root.rotation.y = 0.3;
  g.add(voss.root);
  al.group.add(g);
  // the yokes go where the pilot's hands rest, so his hands are on the controls
  pa.update(1 / 60); g.updateMatrixWorld(true);
  const hL = g.worldToLocal(pilot.joints.handL.getWorldPosition(new THREE.Vector3()));
  const hR = g.worldToLocal(pilot.joints.handR.getWorldPosition(new THREE.Vector3()));
  const grip = hL.add(hR).multiplyScalar(0.5); grip.y -= 0.07;
  for (const x of [grip.x, -grip.x]) {
    const h = grip.y - floorY;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, h, 8), dark); col.position.set(x, floorY + h / 2, grip.z - 0.06); g.add(col);
    B(0.34, 0.05, 0.04, x, grip.y, grip.z - 0.02, dark);
    for (const sd of [-1, 1]) B(0.04, 0.12, 0.04, x + sd * 0.16, grip.y + 0.05, grip.z - 0.02, dark);
  }
  return { group: g, pilot, pa, voss, va, drawAlt, vossJaw: 0 };
}

// ---------------------------------------------------------------- the cinematic system
export class Cinematics {
  constructor() {
    this.tl = new Timeline();
    this.active = false;
    this.cur = null;              // current shot
    this.cast = [];
    this.frozen = false;
    this.skipHold = 0;
    this.inRamp = false;
    this.rampAnim = null;         // { t, door, ramp } door and ramp timings in the ramp sequence
    this.stepHooks = [];
    this.breathOn = false;
    this.root = document.getElementById('cine');
    this.props = null;
    this.flash = 0;
    this.wispBoost = 0; this.wispDecay = 0.2;
    this.lightMode = null;
    this.altAnim = null;
    this.silAnim = null;
    this.exitRunners = [];
  }

  // ------------------------------------------------ public
  /** Play the briefing. Resolves on the green light, after control has passed to the players. */
  playBriefing(opts = {}) {
    const short = opts.short ?? (G.settings.briefing === 'short');
    return new Promise((resolve) => {
      this.resolveGreen = resolve;
      this.begin(short);
      this.run(short ? () => this.rampSequence(C.SHORT_LEAD) : () => this.fullBriefing());
    });
  }
  get playing() { return this.active; }
  /** Stop without a green light (a reset or a return to the menu): extras are removed, nothing is resolved. */
  stop() {
    if (!this.active) return;
    this.tl.abort();
    G.audio.stopVoices();
    this.rampAnim = null;
    this.end();
    for (const m of this.cast) if (m.extra && m.c.root.parent) m.c.root.parent.remove(m.c.root);
    this.resolveGreen = null;
  }

  // ------------------------------------------------ setup and teardown
  ensureProps() {
    if (this.props) return this.props;
    const al = G.world.airliner;
    const breathTex = makeGlow(64, 'rgba(220,225,235,1)', 'rgba(220,225,235,0)');
    const breath = [];
    for (let i = 0; i < 24; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: breathTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; G.world.scene.add(s);
      breath.push({ s, life: 0, vel: new THREE.Vector3() });
    }
    this.props = { sil: buildWindowSilhouette(al), cockpit: buildCockpitInsert(al), breath };
    return this.props;
  }
  buildCast() {
    for (const m of this.cast) if (m.extra && m.c.root.parent) m.c.root.parent.remove(m.c.root);
    this.cast = [];
    const bySlot = new Map();
    for (const p of G.players.values()) if (p.c) bySlot.set(p.slot, p);
    for (let slot = 0; slot < 4; slot++) {
      const p = bySlot.get(slot);
      if (p) this.cast.push(new CastMember(slot, { name: p.name, role: p.role, stripe: p.stripe, player: p }));
      else if (G.mode === 'solo') {
        const role = EXTRA_ROLES.find((r) => r !== (G.local && G.local.role) && !this.cast.some((m) => m.role === r)) || 'breacher';
        this.cast.push(new CastMember(slot, { name: EXTRA_NAMES[slot], role, stripe: CONFIG.hud.STRIPES[slot] }));
      }
    }
    for (const m of this.cast) { if (m.player) m.player.setState('briefing', { member: m }); m.sit(); }
  }
  begin(short) {
    this.ensureProps();
    this.tl.abort(); this.tl.t = 0;
    this.active = true; this.inRamp = false; this.frozen = false; this.skipHold = 0; this.skipLatch = false;
    this.stepHooks.length = 0; this.exitRunners.length = 0; this.breathOn = false;
    G.cinematic = true;
    G.render.setLetterbox(true);
    G.render.lens.grain.value = C.GRAIN;
    this.root.innerHTML = '';
    this.blackEl = el('div', 'cine-black'); this.root.appendChild(this.blackEl);
    this.grainEl = el('div', 'grain'); this.root.appendChild(this.grainEl);
    this.overlay = el('div', 'cine-overlay'); this.root.appendChild(this.overlay);
    this.skipEl = el('div', 'skipvote');
    this.skipEl.innerHTML = '<svg class="skipring" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8"/></svg><span></span>';
    this.root.appendChild(this.skipEl);
    this.updateSkipLabel();
    G.touch.setLayout('cine');
    const tr = G.world.transport, m = G.world.mercer;
    tr.setRamp(0); tr.setDoor(0); tr.setJumpLight('off'); tr.setDrift(false); tr.setInteriorLights(1);
    for (const k of ['hijackers', 'cockpit', 'hatch', 'grapple']) tr.setMarkers(k, false);
    m.setMode('cine');
    m.place(1.15, -1.3, 2.2);
    this.buildCast();
    this.black(short ? 0 : 1, 0);
  }
  end() {
    this.active = false; this.inRamp = false;
    this.tl.abort();
    this.freeze(false);
    this.breathOn = false;
    for (const b of this.props.breath) { b.life = 0; b.s.visible = false; }
    G.cinematic = false;
    G.render.setLetterbox(false);
    G.render.setDOF(false);
    G.render.lens.grain.value = 0.02;
    G.render.lens.flash.value = 0;
    G.rig.handheld = 0;
    this.cur = null;
    this.root.innerHTML = '';
    this.props.cockpit.group.visible = false;
    this.props.sil.mesh.visible = false;
    this.silAnim = null; this.altAnim = null;
    this.borrowLights(null);
    this.wispBoost = 0; this.applyWisps();
    const tr = G.world.transport;
    for (const k of ['hijackers', 'cockpit', 'hatch', 'grapple']) tr.setMarkers(k, false);
    G.world.mercer.lookAtPoint(null);
    for (const m of this.cast) if (m.player) { m.c.setNVG(false); m.a.setLook(0, 0); }
  }

  // ------------------------------------------------ script runner, skip
  async run(fn) {
    const gen = this.tl.gen;
    try { await fn(); } catch (e) { if (e !== ABORT) throw e; return; }
    if (gen === this.tl.gen && this.active) this.green();
  }
  skip() {
    const a = G.audio;
    a.sfx('uiSelect');
    if (this.inRamp) {
      // a second skip during the ramp opening goes straight to the green light
      this.tl.abort();
      this.green();
      return;
    }
    this.tl.abort();
    a.stopVoices();
    this.overlay.innerHTML = '';
    this.freeze(false);
    this.props.cockpit.group.visible = false;
    this.props.sil.mesh.visible = false; this.silAnim = null;
    this.wispBoost = 0; this.applyWisps();
    this.stepHooks.length = 0;
    this.borrowLights(null);
    const tr = G.world.transport;
    for (const k of ['hijackers', 'cockpit', 'hatch', 'grapple']) tr.setMarkers(k, false);
    a.musicMode('briefing'); a.cue('drone'); a.cue('build');
    this.black(1, 0);
    this.run(() => this.rampSequence(C.SKIP_LEAD));
  }
  /** GREEN LIGHT: control passes to the players on the hit; solo extras run off the ramp ahead of the player. */
  green() {
    this.rampAnim = null;
    for (const m of this.cast) if (m.extra) { m.exit = { t: 0, vy: 0, jumped: false }; m.a.setBase(null); }
    this.exitRunners = this.cast.filter((m) => m.extra);
    this.end();
    G.phases.greenLight();
    // blend from the last shot into the gameplay camera
    const rig = G.rig;
    rig.fromPos.copy(rig.lastWorldPos); rig.fromQuat.copy(rig.lastWorldQuat);
    rig.blend = { t: 0, dur: C.BLEND_OUT };
    const r = this.resolveGreen; this.resolveGreen = null;
    if (r) r();
  }

  // ------------------------------------------------ helpers for scripts
  wait(s) { return this.tl.wait(s); }
  until(t) { return this.tl.wait(t - this.tl.t); }
  /** Speak a line and wait for it to finish (and at least min seconds). */
  async voice(id, opts = {}, min = 0) {
    const gen = this.tl.gen;
    await Promise.all([G.audio.say(id, opts), this.tl.wait(min)]);
    if (gen !== this.tl.gen) throw ABORT;
  }
  /** Run a callback at a timeline offset without blocking the script. */
  at(s, fn) { const gen = this.tl.gen; this.tl.wait(s).then(() => { if (gen === this.tl.gen) fn(); }, () => {}); }
  black(to, seconds = 0.6) {
    if (!this.blackEl) return;
    this.blackEl.style.transition = 'opacity ' + seconds + 's ease';
    this.blackEl.style.opacity = String(to);
  }
  freeze(on) {
    this.frozen = on;
    for (const m of this.cast) m.a.enabled = !on;
    G.world.mercer.a.enabled = !on;
  }
  space(name) {
    if (name === 'airliner') return G.world.airliner.group;
    if (name === 'world') return null;
    return G.world.transport.group;
  }
  /**
   * Start a shot. def: { space: 'bay'|'airliner'|'world', dur, pos, look, fov, roll, ease, handheld, dof, blend }.
   * pos/look are [x,y,z] keys (1, 2 or a Catmull-Rom path through 3+) or a function (k, t, out) in the shot's space.
   * fov/roll are a number or [from, to]. dof is a focus distance, 'look' (focus on the look target) or null.
   */
  shot(def) {
    this.shotN = (this.shotN || 0) + 1;
    const s = Object.assign({ space: 'bay', dur: 4, fov: 50, roll: 0, ease: 'inOut', handheld: 0, dof: null, blend: 0 }, def);
    s.t = 0;
    s.posFn = pathFn(s.pos);
    s.lookFn = pathFn(s.look);
    this.cur = s;
    G.rig.setMode('cine', { space: this.space(s.space), blend: s.blend || undefined });
    G.rig.handheld = s.handheld;
    this.evalShot(0);
    if (!s.dof || G.qualityCfg.fx < 2) G.render.setDOF(false);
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
    if (s.dof && G.qualityCfg.fx >= 2) G.render.setDOF(true, s.dof === 'look' ? cine.pos.distanceTo(cine.look) : s.dof);
    // keep the moon's shadow map centred on what the camera is looking at
    const sp = this.space(s.space);
    _v.copy(cine.look);
    if (sp) sp.localToWorld(_v);
    G.world.env.setShadowTarget(_v);
  }
  /** A close-up on one operator's joint while they play a gear clip (sitting up straight for it). off is in the bay frame. */
  async insert(member, clip, joint, off, dur = 1.9, onEvent) {
    if (!member) return;
    member.a.setBase('seatedIdle', { fade: 0.15 });
    const fn = (k, t, out) => member.joint(joint, out);
    this.shot({ dur, pos: (k, t, out) => member.joint(joint, out).add(_v3.set(off[0] * (1 - 0.08 * k), off[1], off[2] * (1 - 0.08 * k))),
      look: fn, fov: 40, dof: 'look', handheld: 0.25, ease: 'linear' });
    this.key(member.joint(joint, _v2).add(_v3.set(off[0] * 0.6, off[1] + 0.35, off[2] * 0.6)), 4.5);
    const unlisten = onEvent ? member.a.on((name) => onEvent(name)) : null;
    if (clip) this.at(0.15, () => member.a.play(clip, { fade: 0.1 }));
    try { await this.wait(dur); } finally { if (unlisten) unlisten(); }
    this.key(null);
    member.a.setBase(member.seatBase, { fade: 0.4 });
  }
  card(m) {
    const role = ROLES[m.role] || ROLES.breacher;
    const d = el('div', 'namecard');
    d.style.borderLeftColor = m.stripe;
    d.innerHTML = `<div class="cs">${CALLSIGNS[m.slot]}</div><div class="nm"></div><div class="rl" style="color:${m.stripe}">${role.icon} ${role.name.toUpperCase()}</div>`;
    d.querySelector('.nm').textContent = m.name.toUpperCase();
    this.overlay.innerHTML = '';
    this.overlay.appendChild(d);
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
    const s = el('small', null, sub);
    d.appendChild(s);
    this.overlay.innerHTML = '';
    this.overlay.appendChild(d);
    return d;
  }
  updateSkipLabel(votes) {
    if (!this.skipEl) return;
    const span = this.skipEl.querySelector('span');
    const key = G.input.mode === 'touch' ? 'SKIP' : G.input.keyLabel('skip');
    span.textContent = votes ? votes : (this.inRamp ? 'HOLD ' + key + ' FOR GREEN LIGHT' : 'HOLD ' + key + ' TO SKIP');
  }
  lightMarkers(kind, count, over) {
    const tr = G.world.transport;
    for (let i = 0; i < count; i++) this.at((i / Math.max(1, count)) * over, () => { tr.setMarkers(kind, true, i + 1); G.audio.sfx('beep', { gain: 0.25 }); });
  }
  applyWisps() {
    const env = G.world.env;
    if (!env || !env.wisps) return;
    const base = G.weather === 'storm' ? 0.32 : 0.16;
    env.wisps.material.uniforms.uAlpha.value = base + this.wispBoost;
  }

  // ------------------------------------------------ per step / per frame
  step(dt) {
    for (const m of this.exitRunners) m.step(dt);
    if (this.exitRunners.length && this.exitRunners.every((m) => m.gone || !m.exit)) {
      for (const m of this.exitRunners) { m.c.root.visible = false; if (m.c.root.parent) m.c.root.parent.remove(m.c.root); }
      this.exitRunners.length = 0;
    }
    if (!this.active) {
      for (const m of this.exitRunners) m.a.update(dt);
      return;
    }
    this.tl.step(dt);
    for (const h of this.stepHooks) h(dt);
    for (const m of this.cast) {
      if (!this.frozen) m.step(dt);
      if (m.extra) m.a.update(dt);
    }
    // the ramp sequence drives the door and ramp
    if (this.rampAnim) {
      const r = this.rampAnim, tr = G.world.transport;
      r.t += dt;
      tr.setDoor(clamp((r.t - r.door) / T.DOOR_TIME, 0, 1));
      tr.setRamp(clamp((r.t - r.ramp) / T.RAMP_TIME, 0, 1));
      const open = tr.state.ramp;
      G.audio.loop('wind', { gain: open * 0.55, speed: 40 + open * 40 });
    }
    // the cockpit insert's characters and altimeter
    const ck = this.props.cockpit;
    if (ck.group.visible) {
      ck.pa.update(dt); ck.va.update(dt);
      if (this.altAnim) {
        const a = this.altAnim;
        a.t += dt;
        const k = clamp(a.t / a.dur, 0, 1);
        a.acc += dt;
        if (a.acc > 0.05 || k >= 1) { a.acc = 0; ck.drawAlt(lerp(a.from, a.to, easeOut(k))); }
        if (k >= 1) this.altAnim = null;
      }
      const sp = G.audio.speaking;
      ck.vossJaw += ((sp && sp.speaker === 'voss' ? G.audio.voiceLevel : 0) - ck.vossJaw) * Math.min(1, dt * 18);
      ck.voss.setJaw(ck.vossJaw);
    }
    if (this.silAnim) {
      const s = this.silAnim;
      s.t += dt;
      const k = (s.t - s.delay) / s.dur;
      s.acc += dt;
      if (s.acc > 1 / 30) { s.acc = 0; this.props.sil.draw(k >= 0 && k <= 1 ? lerp(s.from, s.to, k) : null); }
    }
    if (this.wispBoost > 0) { this.wispBoost = Math.max(0, this.wispBoost - dt * this.wispDecay); this.applyWisps(); }
    this.stepBreath(dt);
  }
  stepBreath(dt) {
    const pool = this.props.breath;
    for (const b of pool) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.s.position.addScaledVector(b.vel, dt);
      b.vel.multiplyScalar(1 - dt * 0.8);
      const k = 1 - b.life / 1.7;
      b.s.scale.setScalar(0.14 + k * 0.55);
      b.s.material.opacity = Math.sin(Math.PI * clamp(k, 0, 1)) * 0.07;
      if (b.life <= 0) b.s.visible = false;
    }
    if (!this.breathOn || this.frozen) return;
    const emit = (headJoint, fwdYaw) => {
      const b = pool.find((x) => x.life <= 0);
      if (!b) return;
      headJoint.getWorldPosition(b.s.position);
      _v.set(-Math.sin(fwdYaw), 0, -Math.cos(fwdYaw));
      G.world.transport.group.getWorldQuaternion(_q).normalize();
      _v.applyQuaternion(_q);
      b.s.position.addScaledVector(_v, 0.13); b.s.position.y -= 0.06;
      b.vel.copy(_v).multiplyScalar(0.3); b.vel.y += 0.06;
      b.life = 1.7; b.s.visible = true;
    };
    for (const m of this.cast) {
      if (!m.c.root.visible) continue;
      m.breathT -= dt;
      if (m.breathT <= 0) { m.breathT = 2.4 + Math.random() * 1.4; emit(m.c.joints.head, m.yaw); }
    }
    const mer = G.world.mercer;
    mer.breathT = (mer.breathT ?? 1) - dt;
    if (mer.breathT <= 0) { mer.breathT = 2.2 + Math.random() * 1.2; emit(mer.c.joints.head, mer.yaw + mer.lookYaw); }
  }
  frame(realDt) {
    for (const m of this.exitRunners) m.place();
    if (!this.active) return;
    if (!G.paused) this.evalShot(realDt);
    for (const m of this.cast) m.place();
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - realDt * 2.5); G.render.lens.flash.value = this.flash * this.flash; }
    // hold SKIP for 1 s of real time (solo); online, a player holding it is a vote
    if (!G.paused) {
      const held = G.input.held('skip');
      if (!held) this.skipLatch = false;            // a second skip needs a fresh hold
      this.skipHold = held && !this.skipLatch ? this.skipHold + realDt : Math.max(0, this.skipHold - realDt * 3);
      if (this.skipHold >= C.SKIP_HOLD && this.tl.t > 0.5) {
        this.skipHold = 0; this.skipLatch = true;
        if (G.mode === 'solo') this.skip();
        else G.bus.emit('cine:skipVote', { id: G.localId });
      }
    }
    // skip ring
    if (this.skipEl) {
      const arc = this.skipEl.querySelector('.arc');
      if (arc) arc.style.strokeDashoffset = String(50.3 * (1 - clamp(this.skipHold / C.SKIP_HOLD, 0, 1)));
    }
  }

  // ------------------------------------------------ THE BRIEFING (shots 1-9), then the ramp opening (10-11)
  /** The full briefing; from (a section number 1-5) starts part-way, for testing a section on its own. */
  async fullBriefing(from = 1) {
    G.audio.musicMode('briefing');
    this.tl.t = Math.max(this.tl.t, [0, 0, 40, 52, 58, 90][from] || 0);
    if (from <= 1) await this.secOpening();
    if (from <= 2) await this.secBay();
    if (from <= 3) await this.secCards();
    if (from <= 4) await this.secHolo();
    await this.secStand();
    await this.rampSequence(0, true);
  }
  /** Shots 1-5: the title, the airliner, the cockpit, the transport, OPERATION NIGHTJAR. */
  async secOpening() {
    const A = G.audio, P = this.props;

    // 1 — 0-8 s: black screen, typewriter title, ATC calling Aurora 917 with no answer, low drone
    this.black(1, 0);
    A.setSpace('outside');
    A.loop('transport', { gain: 0 }); A.loop('airliner', { gain: 0 }); A.loop('wind', { gain: 0 });
    A.cue('drone');
    this.shot({ space: 'airliner', dur: 8, pos: [[-40, 6, 70]], look: [[0, 0, 0]], fov: 50 });
    this.typewriter('NORTH ATLANTIC — 02:14 LOCAL');
    await this.wait(2.6);
    A.sfx('squelch', { gain: 0.5 });
    await this.voice('brief_atc_01', { radio: true });
    await this.wait(0.7);
    await this.voice('brief_atc_02', { radio: true });
    await this.until(8);

    // 2 — 8-18 s: slow dolly along the airliner through moonlit cloud, strobes flashing; push in on a cabin window
    //        as a masked hijacker's silhouette walks past
    this.overlay.innerHTML = '';
    this.black(0, 1.6);
    A.loop('airliner', { gain: 0.9 }); A.loop('wind', { gain: 0.35, speed: 85 });
    A.cue('swell');
    this.wispBoost = 0.25; this.wispDecay = 0.025; this.applyWisps();
    P.sil.mesh.visible = true; P.sil.draw(null);
    this.silAnim = { t: 0, delay: 5.0, dur: 4.6, from: 6.1, to: 1.9, acc: 1 };
    this.shot({ space: 'airliner', dur: 10,
      pos: [[-38, 7, 58], [-19, 3.2, 26], [-9.5, 1.4, 10.2], [-5.7, 0.7, 4.9]],
      look: [[-3, 0.5, 14], [-2.8, 0.4, 7], [-2.95, 0.36, 4.5], [-2.95, 0.36, 4.0]],
      fov: [52, 36], ease: 'inOut', handheld: 0.25 });
    await this.until(18);

    // 3 — 18-24 s: cockpit close-up: the altimeter unwinding to 10,000, the pilot's hands on the yoke, Voss behind
    P.sil.mesh.visible = false; this.silAnim = null;
    P.cockpit.group.visible = true;
    this.borrowLights('cockpit');
    A.loop('airliner', { gain: 0.35 }); A.loop('wind', { gain: 0.12, speed: 85, muffled: true });
    A.cue('clock');
    this.altAnim = { t: 0, dur: 2.5, from: 10420, to: 10000, acc: 1 };
    this.shot({ space: 'airliner', dur: 2.6, pos: [[-0.37, 1.13, -27.13], [-0.36, 1.08, -27.28]], look: [[-0.36, 1.04, -27.585]], fov: 40, dof: 'look', handheld: 0.12, ease: 'out' });
    await this.wait(2.6);
    this.shot({ space: 'airliner', dur: 4.2, pos: [[0.42, 1.22, -27.32], [0.36, 1.2, -27.26]], look: [[-0.42, 1.1, -26.5], [-0.3, 1.32, -26.0]], fov: 52, dof: 'look', handheld: 0.18 });
    await this.wait(0.6);
    await this.voice('brief_voss_01', {}, 2.2);
    await this.until(24);

    // 4 — 24-32 s: the C-190 breaks out of the clouds above, formation lights glowing; the camera sweeps beneath its tail
    P.cockpit.group.visible = false;
    this.borrowLights(null);
    A.cue('braam');
    A.loop('airliner', { gain: 0 }); A.loop('transport', { gain: 1.0 }); A.loop('wind', { gain: 0.45, speed: 85 });
    this.wispBoost = 0.7; this.wispDecay = 0.2; this.applyWisps();
    this.shot({ space: 'bay', dur: 8,
      pos: [[-44, -26, -70], [-22, -15, -24], [-6, -8.5, 6], [3, -5.5, 24]],
      look: [[0, 1, -14], [0, 0.5, -4], [0, 1, 6], [0, 2.5, 13]],
      fov: [48, 64], roll: [0.18, -0.12], handheld: 0.35 });
    await this.until(32);

    // 5 — 32-40 s: title slam over the transport, huge drum hit and sub drop
    A.cue('slam');
    this.flash = 0.6;
    this.titleSlam('OPERATION NIGHTJAR', 'TASK UNIT VIPER');
    this.shot({ space: 'bay', dur: 8, pos: [[9, -16, 64], [6, -12, 54]], look: [[0, 0, 2], [0, 0.5, 0]], fov: [38, 34], handheld: 0.12, ease: 'linear' });
    this.at(6.2, () => { const d = this.overlay.firstChild; if (d) { d.style.transition = 'opacity 1.2s'; d.style.opacity = '0'; } });
    await this.until(40);
  }
  /** Shot 6: the cargo bay, Mercer walking the line. */
  async secBay() {
    const A = G.audio, tr = G.world.transport, mer = G.world.mercer, cast = this.cast;
    this.black(0, 0.3);
    this.borrowLights('bay'); G.world.transport.setInteriorLights(C.BAY_LIGHT);

    // 6 — 40-52 s: the cargo bay under red light; tracking down the row of seated operators as Mercer walks the line
    //        tapping each helmet. Breath fog, loose straps swaying
    this.overlay.innerHTML = '';
    A.setSpace('bay'); A.loop('transport', { gain: 0.85 }); A.loop('wind', { gain: 0 });
    this.breathOn = true;
    mer.place(-1.3, -0.95, Math.PI);
    mer.walkTo(new THREE.Vector3(-1.3, 0, 2.6), 0.55, () => { mer.yaw = Math.PI; });
    const tapped = new Set();
    this.stepHooks.push(() => {
      for (const m of cast) {
        if (tapped.has(m.slot) || mer.pos.z < SEAT_Z[m.slot] - 0.4) continue;
        tapped.add(m.slot);
        mer.lookAtPoint(m.head(_v2));
        mer.a.play('mercerHelmetTap', { fade: 0.15 });
        this.at(0.6, () => A.sfx('tap', { gain: 0.7 }));
      }
    });
    this.shot({ space: 'bay', dur: 9,
      pos: (k, t, out) => out.set(0.55, 1.22, mer.pos.z + 1.45),
      look: (k, t, out) => out.set(-1.55, 1.25, mer.pos.z - 0.1),
      fov: 46, dof: 'look', handheld: 0.45, ease: 'linear' });
    await this.wait(8.2);
    this.stepHooks.length = 0;
    mer.target = null; mer.a.setLocomotion(0, false);
    await this.wait(0.3);
    mer.yaw = Math.PI / 2; mer.lookAtPoint(_v.set(-2.2, 1.2, 1.3));
    this.shot({ space: 'bay', dur: 3.2, pos: [[-1.98, 1.42, 1.85], [-1.95, 1.45, 1.92]], look: (k, t, out) => this.mercerHead(out).add(_v3.set(0, -0.08, 0)), fov: 46, dof: 'look', handheld: 0.3 });
    await this.wait(0.5);
    await this.voice('brief_mercer_01', {}, 1.6);
    await this.until(52);
  }
  /** Shot 7: the squad intro cards. */
  async secCards() {
    const A = G.audio, mer = G.world.mercer, cast = this.cast;
    this.black(0, 0.3);
    this.borrowLights('bay'); G.world.transport.setInteriorLights(C.BAY_LIGHT);

    // 7 — 52-58 s: squad intro: a freeze-frame on each player with a name card; Mercer turns to each as he calls them
    for (const m of cast) {
      const h = m.head(new THREE.Vector3());
      mer.lookAtPoint(h);
      m.a.setLook(-22 * DEG, 24 * DEG);
      this.key(_v2.set(h.x + 0.9, h.y + 0.45, h.z - 0.35), 4);
      this.shot({ space: 'bay', dur: 2, pos: [[h.x + 1.45, h.y + 0.12, h.z - 0.75], [h.x + 1.38, h.y + 0.1, h.z - 0.7]], look: [[h.x + 0.05, h.y - 0.12, h.z]], fov: 44, dof: 'look', handheld: 0.15 });
      await this.wait(0.45);
      this.freeze(true);
      this.flash = 0.45;
      A.cue('drum');
      this.card(m);
      await this.voice('brief_mercer_cs_' + (m.slot + 1), { name: m.name }, 1.5);
      this.overlay.innerHTML = '';
      this.freeze(false);
      m.a.setLook(0, 0);
    }
    this.key(null);
  }
  /** Shot 8: the holo table and the main speech, with gear close-ups between lines. */
  async secHolo() {
    const A = G.audio, tr = G.world.transport, mer = G.world.mercer, cast = this.cast;
    const mem = (i) => cast[Math.min(i, cast.length - 1)];
    this.black(0, 0.3);
    this.borrowLights('bay'); G.world.transport.setInteriorLights(C.BAY_LIGHT);
    this.breathOn = true;
    A.setSpace('bay'); A.loop('transport', { gain: 0.85 });

    // 8 — 58-90 s: the holo table: the hologram rotates and lights up as Mercer mentions each thing; close-ups of
    //        the squad gearing up between lines. Strings and pulse build
    A.cue('build');
    mer.place(0, -2.85, Math.PI);
    mer.lookAtPoint(_v.set(-2.1, 1.2, 1.2));
    this.shot({ space: 'bay', dur: 7, pos: [[2.1, 1.85, 0.6], [1.6, 1.75, -0.1]], look: [[0, 1.45, -2.3], [0, 1.5, -2.5]], fov: 44, dof: 'look', handheld: 0.2 });
    await this.voice('brief_mercer_02', {}, 3);

    const hostiles = (DIFFICULTY[G.difficulty] || DIFFICULTY.operator).hijackers;
    this.shot({ space: 'bay', dur: 5.5, pos: [[0.75, 1.62, -0.95], [0.55, 1.55, -1.15]], look: [[0, 1.36, -2], [0, 1.34, -2]], fov: 40, dof: 'look', handheld: 0.15 });
    this.lightMarkers('hijackers', hostiles, 1.8);
    this.at(2.2, () => { tr.setMarkers('cockpit', true); A.sfx('beep', { gain: 0.4 }); });
    await this.voice('brief_mercer_03_' + clamp(hostiles, 6, 10), {}, 2.6);

    await this.insert(mem(1), 'loadGrapple', 'chest', [0.72, 0.2, 0.42], 2.1, (n) => { if (n === 'click') A.sfx('magIn', { gain: 0.6 }); });

    this.shot({ space: 'bay', dur: 5, pos: [[0.55, 1.7, -1.35], [0.45, 1.68, -1.5]], look: (k, t, out) => this.mercerHead(out), fov: 38, dof: 'look', handheld: 0.25 });
    mer.a.play('mercerPoint', { fade: 0.2 });
    await this.voice('brief_mercer_04', {}, 2.5);

    if (G.weather === 'storm') {
      this.shot({ space: 'bay', dur: 4, pos: [[-0.6, 1.45, -0.5], [-0.7, 1.45, -0.3]], look: [[-2.3, 1.2, 1.3]], fov: 48, dof: 'look', handheld: 0.3 });
      this.at(1.2, () => G.world.env.flash(1));
      await this.voice('brief_mercer_storm', {}, 2.4);
    }

    this.shot({ space: 'bay', dur: 6, pos: [[-0.7, 1.58, -1.15], [-0.55, 1.56, -1.3]], look: [[0, 1.36, -2], [0, 1.36, -2]], fov: 40, dof: 'look', handheld: 0.15 });
    this.lightMarkers('grapple', 4, 2.2);
    await this.voice('brief_mercer_05', {}, 3);

    await this.insert(mem(2), 'clipLine', 'chest', [0.7, 0.05, -0.45], 1.9, (n) => { if (n === 'clip') A.sfx('zip', { gain: 0.5 }); });

    // over the shoulder of an operator, looking at Mercer
    const os = mem(0).head(new THREE.Vector3());
    this.shot({ space: 'bay', dur: 5.5, pos: [[os.x + 0.25, os.y + 0.12, os.z + 0.35], [os.x + 0.3, os.y + 0.1, os.z + 0.25]], look: (k, t, out) => this.mercerHead(out), fov: 44, dof: 'look', handheld: 0.3 });
    mer.lookAtPoint(os);
    await this.voice('brief_mercer_06', {}, 3);

    await this.insert(mem(3), 'setAltimeter', 'handL', [0.5, 0.22, -0.32], 1.9, (n) => { if (n === 'beep') A.sfx('beep', { gain: 0.35 }); });

    // OVERLORD on the radio: the squad looks up at the speaker
    this.shot({ space: 'bay', dur: 4.5, pos: [[0.2, 1.05, 3.2], [0.15, 1.08, 3.0]], look: [[-2.3, 1.25, 1.0]], fov: 50, dof: 'look', handheld: 0.25 });
    for (const m of cast) m.a.setLook(0, 14 * DEG);
    this.key(_v2.set(-1.0, 2.2, 1.6), 5, '#C8D6FF');
    await this.voice('brief_overlord_01', { radio: true }, 2.4);
    this.key(null);
    for (const m of cast) m.a.setLook(0, 0);

    this.shot({ space: 'bay', dur: 5, pos: [[0.45, 1.5, -1.45], [0.38, 1.48, -1.6]], look: [[0, 1.42, -1.65], [0, 1.42, -1.65]], fov: 34, dof: 'look', handheld: 0.15 });
    tr.setMarkers('hatch', true); A.sfx('beep', { gain: 0.4 });
    await this.voice('brief_mercer_07', {}, 2.6);

    await this.insert(mem(1), 'nvgDown', 'head', [0.62, 0.04, 0.3], 2.0, (n) => { if (n === 'nvgDown') { mem(1).c.setNVG(true); A.sfx('nvgOn', { gain: 0.5 }); } });

    this.shot({ space: 'bay', dur: 5, pos: [[0.3, 1.66, -1.55], [0.25, 1.67, -1.7]], look: (k, t, out) => this.mercerHead(out), fov: 32, dof: 'look', handheld: 0.2 });
    mer.lookAtPoint(_v.set(-2.2, 1.2, 1.3));
    await this.voice('brief_mercer_08', {}, 3);

    this.at(0.7, () => { mem(2).c.setOxygen(true); A.sfx('velcro', { gain: 0.5 }); });
    await this.insert(mem(2), null, 'head', [0.58, -0.02, -0.32], 1.6);
    for (const m of cast) m.c.setOxygen(true);
    await this.wait(0.4);

    // "Nobody gets left on that roof. Nobody." The fist lands on the table on the second "Nobody"
    this.shot({ space: 'bay', dur: 5, pos: [[0.95, 0.95, -1.3], [0.8, 0.98, -1.45]], look: (k, t, out) => this.mercerHead(out).add(_v3.set(0, -0.25, 0)), fov: 44, dof: 'look', handheld: 0.3 });
    const off = G.bus.on('voice:line', (d) => {
      if (d.id !== 'brief_mercer_09') return;
      this.at(Math.max(0.3, d.estimate * 0.8 - 0.6), () => {
        mer.a.play('mercerFistTable', { fade: 0.12 });
        this.at(0.6, () => { A.sfx('slam', { gain: 0.9 }); G.rig.addTrauma(0.35); tr.holo.visible = false; this.at(0.08, () => { tr.holo.visible = true; }); });
      });
    });
    await this.voice('brief_mercer_09', {}, 3.2);
    off();
    await this.wait(0.6);
  }
  /** Shot 9: "Viper. Let's bring them home." and the squad stands. */
  async secStand() {
    const A = G.audio, tr = G.world.transport, mer = G.world.mercer, cast = this.cast;
    this.black(0, 0.3);
    if (mer.pos.z > -2) mer.place(0, -2.85, Math.PI);
    this.borrowLights('bay'); G.world.transport.setInteriorLights(C.BAY_LIGHT);

    // 9 — 90-96 s: Mercer looks down the line, then the whole squad stands together. The music drops to one held note
    A.cue('drop');
    for (const k of ['hijackers', 'cockpit', 'hatch', 'grapple']) tr.setMarkers(k, false);
    mer.lookAtPoint(_v.set(-2.2, 1.2, 0.4));
    this.at(1.0, () => mer.lookAtPoint(_v.set(-2.2, 1.2, 2.3)));
    this.shot({ space: 'bay', dur: 4.2, pos: [[1.05, 1.95, -3.95], [0.95, 1.92, -3.75]], look: [[-2.2, 1.2, 1.2], [-2.1, 1.25, 1.4]], fov: 46, dof: 'look', handheld: 0.2 });
    await this.wait(0.8);
    await this.voice('brief_mercer_10', {}, 2.4);
    this.shot({ space: 'bay', dur: 3.4, pos: [[-0.25, 0.42, -0.9], [-0.2, 0.5, -0.7]], look: [[-2.3, 1.35, 1.4], [-2.3, 1.5, 1.4]], fov: 56, handheld: 0.35 });
    this.key(_v2.set(-1.1, 1.0, 0.6), 5, '#C8D6FF');
    for (const m of cast) { m.a.setBase(null); m.a.play('squadStandUp', { fade: 0.12 }); }
    A.sfx('gear', { gain: 0.8 });
    await this.wait(0.9);
    await this.voice('brief_squad_01', {}, 1.6);
    await this.until(96);
  }

  /**
   * Shots 10-11: the upper tail door lifts and the ramp lowers, moonlight floods in, the airliner's strobes blink far
   * below, RED, then Mercer shouting over the wind as the light flips GREEN on the biggest hit.
   * lead adds seconds of pre-roll (the 25 s short version); walk makes the squad walk from their seats.
   */
  async rampSequence(lead = 0, walk = false) {
    const A = G.audio, tr = G.world.transport, mer = G.world.mercer, cast = this.cast;
    this.inRamp = true; this.updateSkipLabel();
    this.overlay.innerHTML = '';
    this.breathOn = true;
    A.musicMode('briefing');
    A.setSpace('bay'); A.loop('transport', { gain: 1 }); A.loop('airliner', { gain: 0 });
    this.props.cockpit.group.visible = false; this.props.sil.mesh.visible = false;
    for (const k of ['hijackers', 'cockpit', 'hatch', 'grapple']) tr.setMarkers(k, false);
    this.borrowLights(null);
    tr.setInteriorLights(C.BAY_LIGHT); tr.setJumpLight('off'); tr.setRamp(0); tr.setDoor(0);
    mer.setMode('cine');
    mer.place(1.25, 6.4, Math.PI);
    mer.walkTo(new THREE.Vector3(1.3, 0, 9.55), 1.0, () => { mer.yaw = 0.4; mer.lookAtPoint(_v.set(0, 1.6, 8)); });
    if (walk) {
      cast.forEach((m, i) => this.at(0.25 * i, () => m.walkTo(-0.9 + m.slot * 0.6, 8.0, 1.25)));
      this.at(5.6, () => { for (const m of cast) { m.target = null; m.stage(); } });
    } else for (const m of cast) { m.stage(); }
    for (const m of cast) m.c.setOxygen(true);
    this.black(0, lead > 1 ? 1.2 : 0.4);
    this.rampAnim = { t: 0, door: lead, ramp: lead + 1 };

    // 10a — looking aft down the bay as the tail door lifts and the ramp lowers
    this.shot({ space: 'bay', dur: lead + 5.5, pos: [[1.35, 1.75, -0.9], [1.1, 1.6, 1.4]], look: [[0, 1.5, 10], [0, 1.4, 12]], fov: 52, handheld: 0.3, ease: 'linear' });
    if (lead > 0) await this.wait(lead);
    A.say('ramp_mercer_01');
    A.sfx('hiss', { gain: 0.8 }); A.loop('ramp', { gain: 0.8 });
    tr.setInteriorLights(1);
    this.at(1.0, () => { tr.setJumpLight('red'); A.sfx('rampClunk'); });
    this.at(2.6, () => A.say('ramp_mercer_02'));
    await this.wait(5.5);

    // 10b — out past the ramp's edge: the airliner's strobes blinking far below
    this.shot({ space: 'bay', dur: 4.5, pos: [[-1.1, 2.3, 14.2], [-1.2, 2.2, 14.8]], look: (k, t, out) => this.airlinerInBay(out), fov: 40, handheld: 0.45, ease: 'linear' });
    await this.wait(2.0);
    A.loop('ramp', { gain: 0 }); A.sfx('rampClunk', { gain: 1 });
    A.say('ramp_overlord_01', { radio: true });
    await this.wait(2.5);

    // 10c — low angle from the floor: the squad in silhouette against the night outside
    this.shot({ space: 'bay', dur: 4, pos: [[0.45, 0.28, 4.4], [0.35, 0.3, 4.9]], look: [[0, 2.0, 12], [0, 2.1, 12]], fov: 58, handheld: 0.35 });
    await this.wait(4);

    // 11 — Mercer at the ramp edge, shouting over the wind; the riser builds to the green light 8 s later
    A.cue('riser');
    this.shot({ space: 'bay', dur: 8, pos: [[0.2, 1.62, 7.7], [0.4, 1.66, 8.05]], look: (k, t, out) => this.mercerHead(out).add(_v3.set(0, -0.1, 0)), fov: [44, 36], dof: 'look', handheld: 0.55, ease: 'linear' });
    this.at(5.8, () => mer.a.play('mercerPoint', { fade: 0.2 }));
    await this.wait(8);
  }

  // ------------------------------------------------ small helpers
  mercerHead(out) { G.world.mercer.c.joints.head.getWorldPosition(out); return G.world.transport.toLocal(out, out); }
  airlinerInBay(out) { G.world.airliner.group.getWorldPosition(out); return G.world.transport.toLocal(out, out); }
  /** Move the bay fill light to act as a key light near the camera (bay frame), or back to its fill position (null). */
  key(pos, intensity = 5, colour = '#FFE2C8') {
    if (this.lightMode !== 'bay') return;
    const b = G.world.transport.jumpLights[1];
    if (pos) { b.position.copy(pos); b.intensity = intensity; b.distance = 3.2; b.color.set(colour); }
    else { b.position.set(-1.2, 3.2, 1.4); b.color.set('#9DB4FF'); b.intensity = 3.0; b.distance = 5.5; }
  }
  /**
   * The cutscene borrows the two jump-light point lights (always in the scene, so no shader recompiles):
   * 'cockpit' lights the shot-3 set, 'bay' is a cyan holo-table glow and a cool fill on the squad, null hands them back.
   */
  borrowLights(mode) {
    const tr = G.world.transport;
    const [a, b] = tr.jumpLights;
    if (mode === this.lightMode) return;
    this.lightMode = mode;
    if (mode === 'cockpit') {
      const ck = this.props.cockpit.group;
      ck.add(a); ck.add(b);
      a.position.set(-0.4, 1.12, -27.25); a.color.set('#5FC8E8'); a.intensity = 2.2; a.distance = 2.2;
      b.position.set(0.3, 1.9, -24.6); b.color.set('#FF5A28'); b.intensity = 5; b.distance = 3.5;
    } else if (mode === 'bay') {
      tr.bay.add(a); tr.bay.add(b);
      a.position.set(0, 1.05, -2.3); a.color.set('#56D8FF'); a.intensity = 2.2; a.distance = 3.5;
      b.position.set(-1.2, 3.2, 1.4); b.color.set('#9DB4FF'); b.intensity = 3.0; b.distance = 5.5;
    } else {
      tr.bay.add(a); tr.bay.add(b);
      T.JUMP_LIGHTS.forEach(([x, y, z], i) => { const l = i ? b : a; l.position.set(x, y, z - 0.3); l.distance = 7; });
      tr.setJumpLight(tr.state.jump);
    }
  }
}
const _q = new THREE.Quaternion();

/** Turn keyframes (or a function) into f(k, t, out). */
function pathFn(p) {
  if (typeof p === 'function') return p;
  const pts = p.map((a) => new THREE.Vector3(a[0], a[1], a[2]));
  if (pts.length === 1) return (k, t, out) => out.copy(pts[0]);
  if (pts.length === 2) return (k, t, out) => out.lerpVectors(pts[0], pts[1], k);
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return (k, t, out) => curve.getPoint(clamp(k, 0, 1), out);
}

// ---------------------------------------------------------------- the player's state while the briefing plays
registerStates({
  briefing: {
    enter(p) {
      const tr = G.world.transport;
      p.setSpace(tr.group);
      p.c.root.visible = true;
      p.a.enabled = true; p.a.setWeapon(null);
      p.hook.stow(); p.line.reset(); p.lineMesh.hide(); p.hookMesh.hide();
      G.touch.setLayout('cine');
    },
    step() { /* the cinematic drives the character */ },
    frame() { /* placed by the cinematic */ },
    exit(p) { p.a.setLook(0, 0); }
  }
});

