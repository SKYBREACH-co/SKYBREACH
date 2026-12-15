// Menus over the live 3D scene: title, solo set-up (also the lobby's mission table), host and join, the Locker (role and
// cosmetics with a turning character preview), settings (saved to localStorage, applied at once, key rebinding) and
// pause. Keyboard: W / S or the arrow keys move, A / D or left / right change a value, Return or Space selects, P or
// Escape goes back. Every item can also be tapped. Solo pause stops the simulation; online it only opens the menu.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, DIFFICULTY, WEATHER, ROLES, UNLOCKS, REBINDABLE, ACTION_LABELS, MEDALS } from '../config.js';
import * as Save from '../save.js';
import { el, dailySeed } from '../utils.js';
import { toggleFps } from '../main.js';
import { FIREBASE_CONFIG } from '../firebase-config.js';
import { isUnlocked } from '../mission/scoring.js';
import { buildCharacter } from '../models/characters.js';
import { buildWeapon, buildShield } from '../models/weapons.js';
import { Animator } from '../anim/animator.js';
import { codeGlyph } from '../input.js';
import { registerStates } from '../entities/player.js';
import { Net, onlineConfigured as netConfigured, MAX_PLAYERS } from '../net.js';
import { Replay } from '../replay.js';
import { autoQuality } from '../render.js';
import { MISSIONS, MISSION_ORDER, HEROES, switchMission, missionRecords, bestRatingOf } from '../missions/index.js';

const RATING_ORDER = ['D', 'C', 'B', 'A', 'S'];
const PCT = (v) => Math.round(v * 100) + '%';
const ALL_KEYS = { has: () => true };            // suppress every gameplay key while a menu sits over live play

// The local player while the title is up: hidden and idle.
registerStates({
  menu: {
    enter(p) { p.c.root.visible = false; p.a.setLocomotion(0, false); p.lineMesh.hide(); p.hookMesh.hide(); if (G.touch) G.touch.setLayout('none'); }
  }
});

/** Online play needs a Firebase project pasted into js/firebase-config.js. */
export function onlineConfigured() { return netConfigured(FIREBASE_CONFIG); }

function bestRating(save) {
  let best = null;
  for (const r of Object.values(save.ratings || {})) if (!best || RATING_ORDER.indexOf(r) > RATING_ORDER.indexOf(best)) best = r;
  return best;
}
function requirementText(req) {
  if (!req) return '';
  if (req === 'goldenGrapple') return 'S rank on Tier One';
  const [k, v] = req.split(':');
  if (k === 'medal') return (MEDALS[v] ? MEDALS[v].name : v) + ' medal';
  if (k === 'rating') return v + ' rank or better';
  return req;
}

// ---------------------------------------------------------------- the settings list
const SETTINGS = [
  ['GAMEPLAY'],
  { k: 'aimAssist', t: 'Aim assist', o: [['off', 'Off'], ['low', 'Low'], ['high', 'High']], d: 'Slows and pulls your aim onto hostiles near the crosshair. Never onto civilians.' },
  { k: 'towAssist', t: 'Tow and crawl assist', toggle: true, d: 'Recruit and Operator only: steadier kiting on the line and an easier roof crawl.' },
  { k: 'guide', t: 'Objective marker', toggle: true, d: 'Operation Highwire: a diamond on the way to the next objective (by the stairs when it is on another floor), and the last two hostiles of a floor.' },
  { k: 'towAssist', t: 'Tow and crawl assist', toggle: true, d: 'Recruit and Operator only: steadier kiting on the line, a winch that reels you in by itself and an easier roof crawl.' },
  { k: 'adsToggle', t: 'Aim down sights', o: [[false, 'Hold'], [true, 'Toggle']] },
  { k: 'briefing', t: 'Briefing', o: [['full', 'Full'], ['short', 'Short']], d: 'Short starts the cutscene at the ramp opening.' },
  { k: 'gore', t: 'Gore', o: [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']], d: 'Reduced: no dismemberment, darker blood. Off: no blood, enemies collapse.' },
  ['CONTROLS'],
  { k: 'keyPreset', t: 'Key layout', o: [['ijkl', 'IJKL'], ['arrows', 'Arrows']], apply: (v) => G.input.setPreset(v), d: 'IJKL looks with the right hand; Arrows looks with the arrow keys.' },
  { k: 'lookSens', t: 'Look sensitivity', min: 0.5, max: 2, step: 0.1, fmt: PCT },
  { k: 'adsSens', t: 'Aiming sensitivity', min: 0.5, max: 2, step: 0.1, fmt: PCT },
  { k: 'invertY', t: 'Invert look up and down', toggle: true },
  { bindings: true },
  ['VIDEO'],
  { k: 'quality', t: 'Quality', o: [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], apply: (v) => applyQuality(v), d: 'Auto picks by your graphics chip; the resolution then adjusts itself to hold the frame rate.' },
  { k: 'fov', t: 'Field of view', min: 60, max: 100, step: 5, fmt: (v) => v + '°' },
  { k: 'speedStreaks', t: 'Speed streaks', toggle: true },
  { k: 'shake', t: 'Camera shake', min: 0, max: 1, step: 0.1, fmt: PCT },
  { k: 'phosphor', t: 'Night vision phosphor', o: [['green', 'Green'], ['white', 'White']] },
  { k: 'fps', t: 'FPS counter', toggle: true, apply: (v) => toggleFps(!!v) },
  ['AUDIO'],
  { k: 'master', t: 'Master volume', min: 0, max: 1, step: 0.05, fmt: PCT, apply: () => G.audio.applySettings() },
  { k: 'music', t: 'Music', min: 0, max: 1, step: 0.05, fmt: PCT, apply: () => G.audio.applySettings() },
  { k: 'sfx', t: 'Effects', min: 0, max: 1, step: 0.05, fmt: PCT, apply: () => G.audio.applySettings() },
  { k: 'voice', t: 'Voice', min: 0, max: 1, step: 0.05, fmt: PCT, apply: () => G.audio.applySettings() },
  ['ACCESSIBILITY'],
  { k: 'subtitles', t: 'Subtitles', toggle: true },
  { k: 'colourBlind', t: 'Colour-blind-friendly markers', toggle: true, apply: (v) => document.body.classList.toggle('cb', !!v), d: 'Red and green markers become orange and blue.' },
  { k: 'leftHanded', t: 'Left-handed touch layout', toggle: true, apply: () => G.touch.refresh() }
];
function applyQuality(v) {
  const q = !v || v === 'auto' ? autoQuality(G.render.r) : v;
  G.render.setQuality(q);
}
/** Settings that act outside the code that reads them every frame: run once at boot and after changes. */
export function applyAllSettings() {
  document.body.classList.toggle('cb', !!G.settings.colourBlind);
  if (G.touch) G.touch.refresh();
}

// ---------------------------------------------------------------- the Locker's turning preview, in the cargo bay
const PREVIEW = { pos: new THREE.Vector3(0.55, 0, -6.6), cam: new THREE.Vector3(-0.25, 1.32, -3.75), look: new THREE.Vector3(-0.25, 1.0, -6.6) };
class LockerStage {
  constructor() { this.c = null; this.a = null; this.key = ''; this.yaw = 0.5; this.saved = null; this.on = false; this.try = null; }
  show() {
    const rig = G.rig, tr = G.world.transport;
    this.saved = { mode: rig.mode, space: rig.space, yaw: rig.yaw, pitch: rig.pitch, fov: rig.fovTarget, dist: rig.dist, up: rig.up, bounds: rig.bounds,
      cine: { pos: rig.cine.pos.clone(), look: rig.cine.look.clone(), fov: rig.cine.fov, roll: rig.cine.roll } };
    rig.setMode('cine', { space: tr.group });
    rig.cine.pos.copy(PREVIEW.cam); rig.cine.look.copy(PREVIEW.look); rig.cine.fov = 40; rig.cine.roll = 0;
    if (G.phase === 'MENU') tr.setInteriorLights(1);
    tr.setWorkLight(true);
    this.on = true;
    this.refresh();
  }
  /** Rebuild the preview if the look changed. try_ holds a cosmetic being browsed (possibly locked): { kind, id }. */
  refresh(try_) {
    if (try_ !== undefined) this.try = try_;
    const role = G.settings.role || 'breacher', cos = Object.assign({}, G.save.cosmetic || {});
    if (this.try && (this.try.kind === 'stripe' || this.try.kind === 'camo')) cos[this.try.kind] = this.try.id;
    const stripe = (UNLOCKS.stripe.find((u) => u.id === cos.stripe) || UNLOCKS.stripe[0]).colour;
    const key = role + '|' + stripe + '|' + (cos.camo || 'night');
    if (key === this.key && this.c) return;
    this.key = key;
    this.clear();
    const c = buildCharacter('operator', { seed: 7, stripe, camo: cos.camo || 'night' });
    c.root.position.copy(PREVIEW.pos);
    G.world.transport.group.add(c.root);
    const a = new Animator(c, { seed: 7 });
    c.animator = a;
    const R = ROLES[role] || ROLES.breacher;
    if (R.primary === 'shield') a.setWeapon(buildWeapon('p9'), 'shield', buildShield());
    else a.setWeapon(buildWeapon(R.primary), 'rifle');
    a.setLowReady(true);
    a.setLocomotion(0, false);
    this.c = c; this.a = a;
  }
  frame(dt) {
    if (!this.on || !this.c) return;
    this.yaw += dt * 0.45;
    this.c.root.rotation.y = this.yaw;
    this.a.update(dt);
  }
  clear() {
    if (!this.c) return;
    if (this.c.root.parent) this.c.root.parent.remove(this.c.root);
    this.c.dispose();
    this.c = null; this.a = null;
  }
  hide() {
    if (!this.on) return;
    this.on = false;
    this.clear(); this.key = ''; this.try = null;
    G.world.transport.setWorkLight(false);
    const s = this.saved, rig = G.rig;
    if (s) {
      rig.setMode(s.mode, { space: s.space, yaw: s.yaw, pitch: s.pitch, fov: s.fov, dist: s.dist, up: s.up, bounds: s.bounds });
      rig.cine.pos.copy(s.cine.pos); rig.cine.look.copy(s.cine.look); rig.cine.fov = s.cine.fov; rig.cine.roll = s.cine.roll;
    }
  }
}

// ---------------------------------------------------------------- menus
export class Menus {
  constructor(root) {
    this.root = root;
    this.stack = [];
    this.capturing = false;
    this.stage = new LockerStage();
    this.pausedGame = false;
    G.bus.on('ui:open', (d) => {
      if (this.isOpen()) return;
      if (d.panel === 'locker') this.open('locker', { inGame: true });
      else if (d.panel === 'table') this.open(G.online && G.online.active ? 'room' : 'solo', { inGame: true });
    });
  }
  /** Online: the room went away (the host left before anyone could take over, or it was closed). */
  roomClosed(text) {
    this.closeAll();
    G.phases.quitToTitle();
    this.open('title');
    this.open('notice', { title: 'ROOM CLOSED', text });
  }
  /** Online: leave the room for the title (the debrief and the pause menu). */
  leaveRoom() { quitToTitle(this); }

  isOpen() { return this.stack.length > 0; }
  get top() { return this.stack[this.stack.length - 1]; }

  // ------------------------------------------------ stack
  open(id, data = {}) {
    const s = { id, data, items: [], sel: 0, node: null, onClose: null };
    this.build(s);
    if (this.top) this.top.node.classList.add('under');
    this.stack.push(s);
    this.root.appendChild(s.node);
    this.root.classList.add('open');
    this.focus(s, firstFocusable(s));
    this.updateInputBlock();
    if (G.audio && G.audio.ctx) G.audio.sfx('uiSelect');
    return s;
  }
  back() {
    const s = this.stack.pop();
    if (!s) return;
    if (s.onClose) s.onClose();
    s.node.remove();
    if (this.top) { this.top.node.classList.remove('under'); this.rebuildTop(); }
    else this.root.classList.remove('open');
    this.updateInputBlock();
    if (G.audio && G.audio.ctx) G.audio.sfx('uiMove');
  }
  closeAll() { while (this.stack.length) this.back(); }
  /** Rebuild the screen on top (values may have changed underneath, e.g. a key preset). */
  rebuildTop() {
    const s = this.top;
    if (!s || !s.rebuild) return;
    const sel = s.sel, scroll = s.list ? s.list.scrollTop : 0;
    const old = s.node;
    s.items = [];
    this.build(s);
    old.replaceWith(s.node);
    if (s.list) s.list.scrollTop = scroll;
    this.focus(s, Math.min(sel, s.items.length - 1), false);
  }
  /** Over live play (online pause, the lobby's locker and table) the game ignores every key until the menu closes. */
  updateInputBlock() {
    document.body.classList.toggle('menu-open', this.isOpen());
    const inp = G.input;
    if (!inp) return;
    const block = this.isOpen() && G.phase !== 'MENU' && !G.paused;
    if (block) { inp.suppressCodes = ALL_KEYS; inp.suppressLook = true; }
    else if (inp.suppressCodes === ALL_KEYS) { inp.suppressCodes = null; inp.suppressLook = false; }
  }

  // ------------------------------------------------ input, once per simulation step (or per frame while paused)
  step() { this.input(); }
  pausedStep() { this.input(); }
  frame(realDt) { this.stage.frame(realDt); }
  input() {
    const inp = G.input;
    if (!inp || G.replay) return;          // Director Mode and photo mode read their own keys
    if (!this.isOpen()) {
      if (inp.pressed('pause') && this.canPause()) this.pause();
      return;
    }
    if (this.capturing || inp.textFocus) return;
    const hit = (action, extra) => inp.codes(action).some((c) => inp.rawPressed(c)) || (extra && inp.rawPressed(extra)) || inp.padPressed(action);
    const s = this.top;
    if (hit('menuUp', 'ArrowUp')) this.move(s, -1);
    else if (hit('menuDown', 'ArrowDown')) this.move(s, 1);
    else if (hit('menuLeft', 'ArrowLeft')) this.adjust(s, -1);
    else if (hit('menuRight', 'ArrowRight')) this.adjust(s, 1);
    else if (hit('menuSelect')) this.activate(s);
    else if (hit('menuBack')) { if (s.onBack) s.onBack(); else if (s.id !== 'title') this.back(); }
  }
  move(s, dir) {
    const n = s.items.length;
    if (!n) return;
    let i = s.sel;
    for (let k = 0; k < n; k++) { i = (i + dir + n) % n; if (!s.items[i].skip) break; }
    this.focus(s, i);
    G.audio.sfx('uiMove');
  }
  focus(s, i, scroll = true) {
    if (i < 0 || !s.items[i]) return;
    const prev = s.items[s.sel];
    if (prev) { prev.node.classList.remove('sel'); if (prev !== s.items[i] && prev.blur) prev.blur(); }
    s.sel = i;
    const it = s.items[i];
    it.node.classList.add('sel');
    if (scroll && it.node.scrollIntoView) it.node.scrollIntoView({ block: 'nearest' });
    if (s.onFocus) s.onFocus(it);
  }
  adjust(s, dir) { const it = s.items[s.sel]; if (it && it.adjust) { it.adjust(dir); G.audio.sfx('uiMove'); } }
  activate(s) { const it = s.items[s.sel]; if (it && it.activate && !it.disabled) it.activate(); else if (it && it.disabled) G.audio.sfx('uiError'); }

  // ------------------------------------------------ pause
  canPause() {
    const ph = G.phase;
    if (ph === 'MENU' || ph === 'DEBRIEF' || !G.local) return false;
    if (G.local.state === 'peek') return false;            // P leaves the window
    return true;
  }
  pause() {
    if (G.mode === 'solo') {
      G.paused = true; this.pausedGame = true;
      if (G.audio && G.audio.ctx && G.audio.ctx.state === 'running') G.audio.ctx.suspend();
    }
    const s = this.open('pause');
    s.onClose = () => this.resume();
  }
  /** Solo photo mode over the frozen moment; P or Escape comes back to this menu. */
  photo() {
    this.root.classList.add('hidden');
    if (!Replay.openPhoto(() => this.root.classList.remove('hidden'))) this.root.classList.remove('hidden');
  }
  resume() {
    if (!this.pausedGame) return;
    this.pausedGame = false;
    G.paused = false;
    if (G.audio && G.audio.ctx && G.audio.ctx.state === 'suspended') G.audio.ctx.resume();
    if (G.input) G.input.clear();
  }

  // ------------------------------------------------ screens
  build(s) {
    s.node = el('div', 'mn mn-' + s.id);
    s.rebuild = true;
    const fn = SCREENS[s.id];
    fn.call(this, s);
  }

  // item helpers: each returns the item; items are focusable rows unless skip is set
  add(s, parent, it) {
    s.items.push(it);
    parent.appendChild(it.node);
    it.node.addEventListener('pointerdown', (e) => {
      if (e.target.closest('input')) { this.focus(s, s.items.indexOf(it), false); return; }
      e.preventDefault();
      const arrow = e.target.closest('.mn-arr');
      this.focus(s, s.items.indexOf(it), false);
      if (arrow && it.adjust) { it.adjust(arrow.classList.contains('l') ? -1 : 1); G.audio.sfx('uiMove'); }
      else if (it.activate && !it.disabled) it.activate();
    });
    return it;
  }
  button(s, parent, label, fn, opts = {}) {
    const node = el('div', 'mn-item mn-btn' + (opts.cls ? ' ' + opts.cls : '') + (opts.disabled ? ' off' : ''));
    node.appendChild(el('b', '', label));
    if (opts.sub) node.appendChild(el('span', '', opts.sub));
    return this.add(s, parent, { node, activate: () => { G.audio.sfx('uiSelect'); fn(); }, disabled: !!opts.disabled });
  }
  /** options: [{ v, t, locked, why, swatch }]; get/set the stored value. */
  choice(s, parent, label, options, get, set, opts = {}) {
    const node = el('div', 'mn-item mn-row mn-choice');
    const lab = el('b', '', label), val = el('div', 'mn-val'), txt = el('span', '');
    const sw = el('i', 'mn-sw');
    val.append(el('em', 'mn-arr l', '◀'), sw, txt, el('em', 'mn-arr r', '▶'));
    node.append(lab, val);
    const desc = opts.desc ? el('div', 'mn-desc') : null;
    if (desc) node.appendChild(desc);
    // browse: the index being looked at when it differs from the stored value (a locked option can be looked at, not chosen)
    let browse = -1;
    const show = () => {
      const cur = get();
      const o = browse >= 0 ? options[browse] : options.find((x) => x.v === cur) || options[0];
      txt.textContent = o.t + (o.locked ? '  🔒' : '');
      sw.style.display = o.swatch ? '' : 'none';
      if (o.swatch) sw.style.background = o.swatch;
      node.classList.toggle('locked', !!o.locked);
      if (desc) desc.textContent = typeof opts.desc === 'function' ? opts.desc(o) : opts.desc;
    };
    const it = {
      node,
      adjust: (dir) => {
        const cur = browse >= 0 ? browse : options.findIndex((x) => x.v === get());
        let i = cur < 0 ? 0 : cur;
        for (let k = 0; k < options.length; k++) {
          i = (i + dir + options.length) % options.length;
          if (!options[i].locked || opts.browseLocked) break;
        }
        if (options[i].locked) browse = i;
        else { browse = -1; set(options[i].v, options[i]); }
        if (opts.onBrowse) opts.onBrowse(options[i]);
        show();
      },
      activate: () => it.adjust(1),
      // leaving a locked option that was only being looked at: back to the stored one
      blur: () => { if (browse < 0) return; browse = -1; show(); if (opts.onBrowse) opts.onBrowse(options.find((x) => x.v === get()) || options[0]); }
    };
    show();
    it.refresh = show;
    return this.add(s, parent, it);
  }
  slider(s, parent, label, min, max, step, get, set, fmt) {
    const node = el('div', 'mn-item mn-row mn-slider');
    const bar = el('div', 'mn-bar'), fill = el('i'), txt = el('span', '');
    bar.appendChild(fill);
    const val = el('div', 'mn-val');
    val.append(el('em', 'mn-arr l', '◀'), bar, txt, el('em', 'mn-arr r', '▶'));
    node.append(el('b', '', label), val);
    const show = () => { const v = get(); fill.style.width = ((v - min) / (max - min) * 100).toFixed(1) + '%'; txt.textContent = fmt ? fmt(v) : String(v); };
    const it = {
      node,
      adjust: (dir) => { const v = Math.round((Math.min(max, Math.max(min, get() + dir * step))) / step) * step; set(+v.toFixed(3)); show(); },
      activate: () => {}
    };
    show();
    return this.add(s, parent, it);
  }
  toggle(s, parent, label, get, set, desc) {
    return this.choice(s, parent, label, [{ v: false, t: 'Off' }, { v: true, t: 'On' }], () => !!get(), set, desc ? { desc } : {});
  }
  text(s, parent, label, get, set, opts = {}) {
    const node = el('div', 'mn-item mn-row mn-text');
    const input = el('input');
    input.type = 'text'; input.maxLength = opts.max || 16; input.value = get() || '';
    input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('autocapitalize', opts.upper ? 'characters' : 'words');
    if (opts.placeholder) input.placeholder = opts.placeholder;
    node.append(el('b', '', label), input);
    const commit = () => { let v = input.value.trim(); if (opts.upper) v = v.toUpperCase(); if (opts.filter) v = opts.filter(v); input.value = v; set(v); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); input.blur(); } e.stopPropagation(); });
    input.addEventListener('blur', commit);
    input.addEventListener('input', () => { if (opts.upper) input.value = input.value.toUpperCase(); });
    return this.add(s, parent, { node, input, activate: () => input.focus() });
  }
  key(s, parent, action) {
    const node = el('div', 'mn-item mn-row mn-key');
    const glyph = el('span', 'key');
    node.append(el('b', '', ACTION_LABELS[action] || action), glyph);
    const show = () => { glyph.textContent = codeGlyph(G.input.codes(action)[0]); };
    show();
    const it = {
      node,
      activate: () => {
        this.capturing = true;
        node.classList.add('capture');
        glyph.textContent = 'PRESS A KEY';
        G.input.captureKey((code) => {
          // the key that ended the capture must not reach the menu as a press
          setTimeout(() => { this.capturing = false; }, 0);
          node.classList.remove('capture');
          if (code && !G.input.rebind(action, code)) G.audio.sfx('uiError');
          else if (code) G.audio.sfx('uiSelect');
          for (const x of s.items) if (x.refreshKey) x.refreshKey();
        });
      }
    };
    it.refreshKey = show;
    return this.add(s, parent, it);
  }
  heading(parent, text) { parent.appendChild(el('div', 'mn-head', text)); }

  /** PLAY on a Mission Select card: load that mission (the loading bar shows while it builds), then start or host it. */
  async playMission(id, mode) {
    if (this.loading) return;
    this.loading = true;
    try {
      const st = G.settings;
      await switchMission(id);
      if (mode === 'host') { this.open('host', { mission: id }); return; }
      if (id === 'nightjar') { this.open('solo'); return; }
      this.closeAll();
      // a mission chosen in Mission Select opens with its cold open
      startSolo({ difficulty: st.difficulty || 'operator', weather: 'storm', daily: false, coldOpen: true });
    } catch (e) {
      console.error(e);
      this.open('notice', { title: 'COULD NOT LOAD', text: String(e && e.message ? e.message : e) });
    } finally { this.loading = false; }
  }
}

function firstFocusable(s) { return s.items.findIndex((x) => !x.skip); }
function frame(s, title, sub) {
  const panel = el('div', 'mn-panel');
  const head = el('div', 'mn-title');
  head.append(el('div', 'stencil', title));
  if (sub) head.append(el('div', 'mn-sub', sub));
  panel.appendChild(head);
  const list = el('div', 'mn-list');
  panel.appendChild(list);
  s.node.appendChild(panel);
  s.list = list;
  return { panel, list };
}
function footer(panel, html) { const f = el('div', 'mn-foot'); f.innerHTML = html; panel.appendChild(f); return f; }
const KEYS_HINT = () => {
  const k = (a) => '<span class="key">' + G.input.keyLabel(a) + '</span>';
  return k('menuUp') + k('menuDown') + ' move &nbsp; ' + k('menuLeft') + k('menuRight') + ' change &nbsp; ' + k('menuSelect') + ' select &nbsp; ' + k('menuBack') + ' back';
};

// ---------------------------------------------------------------- screen builders (this = Menus)
const SCREENS = {
  title(s) {
    s.rebuild = false;
    s.node.classList.add('mn-left');
    const panel = el('div', 'mn-panel');
    const logo = el('div', 'logo big');
    logo.innerHTML = 'SKY<span>BREACH</span>';
    const active = MISSIONS[G.missionId] || MISSIONS.nightjar;
    panel.append(logo, el('div', 'mn-op', active.title.toUpperCase()));
    const list = el('div', 'mn-list mn-main');
    panel.appendChild(list);
    s.node.appendChild(panel);
    const online = onlineConfigured();
    this.button(s, list, 'SOLO', () => this.open('missions', { mode: 'solo' }), { sub: 'Mission Select: you and the squad AI channel.' });
    this.button(s, list, 'HOST', () => this.open('missions', { mode: 'host' }), { sub: online ? 'Pick a mission, then open a room for up to four players' : 'Online co-op needs a Firebase project' });
    this.button(s, list, 'JOIN', () => this.open('join'), { sub: online ? 'Enter a room code' : 'Online co-op needs a Firebase project' });
    this.button(s, list, 'LOCKER', () => this.open('locker'), { sub: 'Role, helmet stripe, line, smoke and camo' });
    this.button(s, list, 'SETTINGS', () => this.open('settings'), { sub: 'Controls, video, audio, accessibility' });
    const sv = G.save, rec = missionRecords(active.id, sv), best = bestRatingOf(active.id, sv);
    const dBest = active.id === 'nightjar' && sv.daily && sv.daily[String(dailySeed())];
    let html = '<span>MISSIONS <b>' + (sv.missions || 0) + '</b></span>';
    for (const d of Object.keys(DIFFICULTY)) html += '<span>' + DIFFICULTY[d].name.toUpperCase() + ' <b>' + ((rec.ratings || {})[d] || '—') + '</b></span>';
    if (dBest) html += '<span>TODAY <b>' + dBest.toLocaleString('en-GB') + '</b></span>';
    if (best) html += '<span>BEST <b>' + best + '</b></span>';
    footer(panel, html);
    footer(s.node, KEYS_HINT()).classList.add('mn-keys');
  },

  /**
   * Mission Select: a large card for each mission (its hero picture from boot, best rating, medals earned), the
   * difficulty and PLAY. Solo: Mission 1 goes on to its set-up screen as before; Mission 2 starts with its cold open.
   * Host: the chosen mission is written into the room (meta.mission) and every client loads it on joining.
   */
  missions(s) {
    const mode = s.data.mode || 'solo';
    s.node.classList.add('mn-missions');
    const { panel, list } = frame(s, 'MISSION SELECT', mode === 'host' ? 'Choose the mission for your room' : 'Both operations are open from the start');
    const st = G.settings, sv = G.save;
    const diffOpts = Object.keys(DIFFICULTY).map((k) => ({ v: k, t: DIFFICULTY[k].name }));
    const cards = el('div', 'mn-cards');
    list.appendChild(cards);
    for (const id of MISSION_ORDER) {
      const m = MISSIONS[id], rec = missionRecords(id, sv), best = bestRatingOf(id, sv);
      const card = el('div', 'mn-card' + (G.missionId === id ? ' cur' : ''));
      const hero = el('div', 'mn-hero');
      if (HEROES[id]) hero.style.backgroundImage = 'url(' + HEROES[id] + ')';
      hero.appendChild(el('span', 'mn-hero-l', m.heroLabel || ''));
      card.append(hero, el('div', 'stencil mn-card-t', m.title.toUpperCase()), el('div', 'mn-card-s', m.subtitle || ''), el('p', 'mn-card-b', m.blurb || ''));
      const medals = m.scoring.medals || {}, ids = Object.keys(medals), won = ids.filter((k) => (rec.medals || {})[k]);
      const stats = el('div', 'mn-card-stats');
      stats.innerHTML = '<span>BEST <b class="rk">' + (best || '—') + '</b></span>' +
        Object.keys(DIFFICULTY).map((d) => '<span>' + DIFFICULTY[d].name.toUpperCase() + ' <b>' + ((rec.ratings || {})[d] || '—') + '</b></span>').join('') +
        '<span>MEDALS <b>' + won.length + ' / ' + ids.length + '</b></span>';
      card.appendChild(stats);
      const strip = el('div', 'mn-medals');
      for (const k of ids) { const i = el('i', won.includes(k) ? 'won' : '', medals[k].name.split(' ').map((w) => w[0]).join('')); i.title = medals[k].name + ' — ' + medals[k].desc; strip.appendChild(i); }
      card.appendChild(strip);
      cards.appendChild(card);
      this.choice(s, card, 'Difficulty', diffOpts, () => st.difficulty || 'operator', (v) => Save.setSetting('difficulty', v));
      this.button(s, card, 'PLAY', () => this.playMission(id, mode), { cls: 'go', sub: m.id === 'highwire' ? 'Weather: Night Storm' : 'Weather and briefing on the next screen' });
    }
    this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
  },

  solo(s) {
    if (G.missionId === 'highwire') { soloHighwire.call(this, s); return; }
    const inGame = !!s.data.inGame;
    const { panel, list } = frame(s, inGame ? 'MISSION SETUP' : 'SOLO', 'Operation Nightjar · Aurora 917');
    const st = G.settings;
    const diffOpts = Object.keys(DIFFICULTY).map((k) => ({ v: k, t: DIFFICULTY[k].name }));
    const desc = {
      recruit: '6 hijackers, they react slowly and miss. Tow, crawl and arc assists. 5 civilian hits fail.',
      operator: '8 hijackers, the intended game. Tow and crawl assists. 3 civilian hits fail.',
      tierOne: '10 hijackers, fast and accurate, some fake surrender. No assists, no ammo count. Score ×2.'
    };
    this.choice(s, list, 'Difficulty', diffOpts, () => st.difficulty || 'operator', (v) => Save.setSetting('difficulty', v), { desc: (o) => desc[o.v] });
    const wOpts = Object.keys(WEATHER).map((k) => ({ v: k, t: WEATHER[k].name }));
    const wdesc = { clear: 'Calm air, bright moonlit cloud.', storm: 'Lightning, rain, double turbulence and stronger gusts.', predawn: 'The sun comes up during the mission.' };
    this.choice(s, list, 'Weather', wOpts, () => st.weather || 'clear', (v) => Save.setSetting('weather', v), { desc: (o) => wdesc[o.v] });
    const dBest = G.save.daily && G.save.daily[String(dailySeed())];
    this.toggle(s, list, 'Daily seed', () => st.daily, (v) => Save.setSetting('daily', v),
      'Today’s hijacker layout, the same for everyone. ' + (dBest ? 'Your best today: ' + dBest.toLocaleString('en-GB') + '.' : 'No score yet today.'));
    this.choice(s, list, 'Briefing', [{ v: 'full', t: 'Full' }, { v: 'short', t: 'Short' }], () => st.briefing || 'full', (v) => Save.setSetting('briefing', v));
    const roles = Object.keys(ROLES).map((k) => ({ v: k, t: ROLES[k].icon + '  ' + ROLES[k].name }));
    this.choice(s, list, 'Role', roles, () => st.role || 'breacher', (v) => Save.setSetting('role', v), { desc: (o) => ROLES[o.v].desc });
    this.button(s, list, inGame ? 'APPLY AND RESTART THE LOBBY' : 'START MISSION', () => {
      const opts = { difficulty: st.difficulty, weather: st.weather, daily: !!st.daily };
      this.closeAll();
      startSolo(opts);
    }, { cls: 'go' });
    this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
  },

  host(s) {
    const { panel, list } = frame(s, 'HOST', (MISSIONS[G.missionId] || MISSIONS.nightjar).title + ' · a room for up to four players');
    this.text(s, list, 'Callsign', () => G.settings.name, (v) => { Save.setSetting('name', (v || 'Operator').slice(0, 16)); }, { max: 16, placeholder: 'Operator' });
    onlineSection.call(this, s, list, panel, 'host');
  },
  join(s) {
    const { panel, list } = frame(s, 'JOIN', 'Enter the host’s room code');
    this.text(s, list, 'Callsign', () => G.settings.name, (v) => { Save.setSetting('name', (v || 'Operator').slice(0, 16)); }, { max: 16, placeholder: 'Operator' });
    this.text(s, list, 'Room code', () => s.data.code || '', (v) => { s.data.code = v; }, { max: 5, upper: true, placeholder: 'ABCDE', filter: (v) => v.replace(/[^A-Z0-9]/g, '') });
    onlineSection.call(this, s, list, panel, 'join');
  },

  locker(s) {
    s.node.classList.add('mn-left', 'mn-locker');
    const { panel, list } = frame(s, 'LOCKER', 'Role and cosmetics');
    const sv = G.save, best = bestRating(sv);
    const cos = sv.cosmetic || (sv.cosmetic = { stripe: 'amber', line: 'orange', smoke: 'none', camo: 'night' });
    this.text(s, list, 'Callsign', () => G.settings.name, (v) => Save.setSetting('name', (v || 'Operator').slice(0, 16)), { max: 16, placeholder: 'Operator' });
    const roles = Object.keys(ROLES).map((k) => ({ v: k, t: ROLES[k].icon + '  ' + ROLES[k].name }));
    this.choice(s, list, 'Role', roles, () => G.settings.role || 'breacher', (v) => { Save.setSetting('role', v); this.stage.refresh(); }, { desc: (o) => ROLES[o.v].desc });
    const kinds = [['stripe', 'Helmet stripe'], ['line', 'Grapple line'], ['smoke', 'Smoke trail'], ['camo', 'Camo']];
    for (const [kind, label] of kinds) {
      const opts = UNLOCKS[kind].map((u) => ({ v: u.id, t: u.name, locked: !isUnlocked(u.req, sv, best), why: requirementText(u.req),
        swatch: u.colour || (u.colours ? 'linear-gradient(90deg,' + u.colours[0] + ' 0 33%,' + u.colours[1] + ' 33% 66%,' + u.colours[2] + ' 66%)' : null) }));
      this.choice(s, list, label, opts, () => cos[kind], (v) => {
        cos[kind] = v; Save.set('cosmetic', cos);
        this.stage.refresh();
      }, { browseLocked: true, onBrowse: (o) => this.stage.refresh(o.locked ? { kind, id: o.v } : null), desc: (o) => o.locked ? 'Locked: earn the ' + o.why + '.' : kind === 'smoke' ? 'Coloured smoke from your boots in freefall.' : kind === 'line' ? 'The colour of your grapple line.' : '' });
    }
    const n = Object.values(UNLOCKS).reduce((a, l) => a + l.length, 0);
    const have = Object.values(UNLOCKS).reduce((a, l) => a + l.filter((u) => isUnlocked(u.req, sv, best)).length, 0);
    this.button(s, list, 'DONE', () => this.back(), { cls: 'go', sub: have + ' of ' + n + ' cosmetics unlocked' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
    this.stage.show();
    s.onClose = () => {
      this.stage.hide();
      if (G.local && (G.local.state === 'lobby' || G.local.state === 'menu')) G.local.applyLook();
      if (G.online && G.online.active) G.online.sendSelf();
    };
  },

  settings(s) {
    const { panel, list } = frame(s, 'SETTINGS', 'Saved on this device');
    const st = G.settings;
    for (const d of SETTINGS) {
      if (Array.isArray(d)) { this.heading(list, d[0]); continue; }
      if (d.bindings) {
        for (const a of REBINDABLE) this.key(s, list, a);
        this.button(s, list, 'RESET KEYS TO THE ' + (st.keyPreset === 'arrows' ? 'ARROWS' : 'IJKL') + ' LAYOUT', () => { G.input.setPreset(st.keyPreset || 'ijkl'); this.rebuildTop(); }, { cls: 'quiet' });
        list.appendChild(el('div', 'mn-note', 'Gamepad: left stick move · right stick look · RT fire · LT aim · A action · B crouch · X reload · Y swap weapon · '
          + 'LB flashbang · RB gadget · L3 run, streamline, grip · R3 knife · D-pad comms, NVG, lean · View score · Menu pause.'));
        continue;
      }
      const set = (v) => { Save.setSetting(d.k, v); if (d.apply) d.apply(v); if (d.k === 'keyPreset') this.rebuildTop(); };
      if (d.toggle) this.toggle(s, list, d.t, () => st[d.k], set, d.d);
      else if (d.o) this.choice(s, list, d.t, d.o.map(([v, t]) => ({ v, t })), () => st[d.k], set, d.d ? { desc: d.d } : {});
      else this.slider(s, list, d.t, d.min, d.max, d.step, () => st[d.k] ?? d.min, set, d.fmt);
    }
    this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
  },

  pause(s) {
    s.node.classList.add('mn-dim');
    const online = G.mode !== 'solo';
    const { panel, list } = frame(s, 'PAUSED', online ? 'The mission carries on while this menu is open' : (MISSIONS[G.missionId] || MISSIONS.nightjar).title + ' · ' + (DIFFICULTY[G.difficulty] || {}).name);
    this.button(s, list, 'RESUME', () => this.back(), { cls: 'go' });
    const cp = G.mission.checkpoint;
    if (!online && cp && G.phase !== 'LOBBY') this.button(s, list, 'RESTART FROM THE ' + cp.toUpperCase() + ' CHECKPOINT', () => { this.closeAll(); G.phases.restartCheckpoint(); });
    if (!online && G.phase !== 'LOBBY') this.button(s, list, 'RESTART THE MISSION', () => { const o = { difficulty: G.difficulty, weather: G.weather, daily: G.daily }; this.closeAll(); startSolo(o); });
    if (!online && G.phase !== 'LOBBY' && G.phase !== 'BRIEFING') this.button(s, list, 'PHOTO MODE', () => this.photo());
    this.button(s, list, 'SETTINGS', () => this.open('settings'));
    this.button(s, list, online ? 'LEAVE THE ROOM' : 'QUIT TO TITLE', () => this.open('confirm', { text: online ? 'Leave the room and return to the title?' : 'Quit the mission and return to the title?', yes: () => quitToTitle(this) }), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
  },

  /** Online: the mission table in the cargo bay. The room code, the squad, the host's settings and START. */
  room(s) {
    const on = G.online, host = on.host, meta = on.meta || {};
    const { panel, list } = frame(s, 'ROOM ' + (Net.code || ''), host ? 'You are the host: share the code with your squad' : 'The host sets the mission and starts it');
    const squad = el('div', 'mn-squad');
    const rows = [...G.players.values()].sort((a, b) => a.slot - b.slot);
    for (const q of rows) {
      const R = ROLES[q.role] || ROLES.breacher;
      const isHost = q.local ? host : meta.host === q.id;
      const row = el('div', 'mn-squad-row' + (q.ready ? ' ready' : ''));
      const sw = el('i', 'mn-swatch'); sw.style.background = q.stripe || CONFIG.hud.STRIPES[q.slot % 4];
      row.append(sw, el('b', '', (q.name || 'Operator') + (q.local ? ' (you)' : '')), el('span', '', R.icon + ' ' + R.name + (isHost ? ' · HOST' : '')),
        el('em', '', q.ready ? 'READY' : 'NOT READY'));
      squad.appendChild(row);
    }
    for (let i = rows.length; i < MAX_PLAYERS; i++) squad.appendChild(el('div', 'mn-squad-row empty', 'Open seat'));
    list.appendChild(squad);
    const st = G.settings;
    if (host) {
      const diffOpts = Object.keys(DIFFICULTY).map((k) => ({ v: k, t: DIFFICULTY[k].name }));
      this.choice(s, list, 'Difficulty', diffOpts, () => (on.meta || {}).difficulty || 'operator', (v) => on.hostSettings({ difficulty: v }));
      const wOpts = Object.keys(WEATHER).map((k) => ({ v: k, t: WEATHER[k].name }));
      this.choice(s, list, 'Weather', wOpts, () => (on.meta || {}).weather || 'clear', (v) => on.hostSettings({ weather: v }));
    } else {
      const d = DIFFICULTY[meta.difficulty] || DIFFICULTY.operator, w = WEATHER[meta.weather] || WEATHER.clear;
      list.appendChild(el('div', 'mn-note', 'Difficulty: ' + d.name + ' · Weather: ' + w.name));
    }
    this.choice(s, list, 'Briefing', [{ v: 'full', t: 'Full' }, { v: 'short', t: 'Short' }], () => st.briefing || 'full', (v) => Save.setSetting('briefing', v));
    const roles = Object.keys(ROLES).map((k) => ({ v: k, t: ROLES[k].icon + '  ' + ROLES[k].name }));
    this.choice(s, list, 'Role', roles, () => st.role || 'breacher', (v) => {
      Save.setSetting('role', v);
      if (G.local) G.local.applyLook();
      on.sendSelf();
    }, { desc: (o) => ROLES[o.v].desc });
    if (host) {
      // from the table the host counts as ready: the rest of the squad must be on the marker
      const ready = on.allReady(false);
      this.button(s, list, 'START MISSION', () => { if (on.hostStart(true)) this.closeAll(); },
        { cls: 'go', disabled: !ready, sub: ready ? (rows.length > 1 ? 'The squad is on the READY marker' : 'Solo in the room: start when you like') : 'The rest of the squad stands on the yellow READY marker first' });
    }
    this.button(s, list, 'BACK TO THE BAY', () => this.back());
    this.button(s, list, 'LEAVE THE ROOM', () => this.open('confirm', { text: host ? 'Leave and close the room for everyone?' : 'Leave the room and return to the title?', yes: () => quitToTitle(this) }), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
    // the squad list follows the room while the table is open
    const refresh = () => { if (this.top === s && !this.capturing) this.rebuildTop(); };
    if (s.offs) s.offs.forEach((off) => off());
    // only changes the list shows (a packed state arrives 15 times a second and changes nothing here)
    const sig = () => [...G.players.values()].map((q) => q.id + q.name + q.role + q.ready + q.stripe).join('|') + JSON.stringify(on.meta || {});
    s.sig = sig();
    const maybe = () => setTimeout(() => { if (sig() !== s.sig) refresh(); }, 0);
    s.offs = ['net:player', 'net:playerLeft', 'net:meta', 'lobby:ready'].map((ev) => G.bus.on(ev, maybe));
    s.onClose = () => { s.offs.forEach((off) => off()); s.offs = null; };
  },

  notice(s) {
    s.node.classList.add('mn-dim');
    const { list } = frame(s, s.data.title || 'NOTICE', s.data.text || '');
    this.button(s, list, 'OK', () => this.back(), { cls: 'go' });
  },

  confirm(s) {
    s.node.classList.add('mn-dim');
    const { list } = frame(s, 'ARE YOU SURE?', s.data.text);
    this.button(s, list, 'NO', () => this.back());
    this.button(s, list, 'YES', () => s.data.yes(), { cls: 'warn' });
  }
};

/** The online screens: without a Firebase project they explain how to switch online play on. */
function onlineSection(s, list, panel, kind) {
  if (!onlineConfigured()) {
    const n = el('div', 'mn-note');
    n.innerHTML = '<b>Online co-op is switched off in this copy.</b> Paste a Firebase project’s web config into <code>js/firebase-config.js</code> ' +
      '(the README walks through it: Realtime Database, anonymous sign-in, the rules file) and Host and Join come alive. Solo needs none of it.';
    list.appendChild(n);
    this.button(s, list, kind === 'host' ? 'CREATE ROOM' : 'JOIN ROOM', () => {}, { disabled: true });
    this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
    footer(panel, KEYS_HINT()).classList.add('mn-keys');
    return;
  }
  const status = el('div', 'mn-note');
  status.textContent = kind === 'host' ? 'A room code is made for you; share it with your squad.' : 'Room codes are five letters and numbers.';
  list.appendChild(status);
  this.button(s, list, kind === 'host' ? 'CREATE ROOM' : 'JOIN ROOM', async () => {
    status.textContent = 'Connecting…';
    try {
      const ok = await Net.init(FIREBASE_CONFIG);
      if (!ok) throw new Error('Firebase did not start. Check js/firebase-config.js and the connection.');
      const st = G.settings;
      const self = { name: (st.name || 'Operator').slice(0, 16), role: st.role || 'breacher', cosmetic: Object.assign({}, G.save.cosmetic || {}) };
      if (kind === 'host') {
        const storm = G.missionId === 'highwire';
        await Net.createRoom({ seed: (Math.random() * 0x7FFFFFFF) >>> 0, weather: storm ? 'storm' : st.weather || 'clear', difficulty: st.difficulty || 'operator', mission: G.missionId, self });
      } else {
        const res = await Net.joinRoom((s.data.code || '').toUpperCase(), { self });
        // the room's mission (meta.mission, set by the host in Mission Select) loads before the lobby
        const want = (res.meta && MISSIONS[res.meta.mission]) ? res.meta.mission : 'nightjar';
        if (want !== G.missionId) { status.textContent = 'Loading ' + MISSIONS[want].title + '…'; await switchMission(want); }
      }
      this.closeAll();
      G.online.start();
    } catch (e) {
      status.textContent = 'Could not ' + (kind === 'host' ? 'open the room' : 'join') + ': ' + (e && e.message ? e.message : e);
      G.audio.sfx('uiError');
    }
  }, { cls: 'go' });
  this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
  footer(panel, KEYS_HINT()).classList.add('mn-keys');
}
export { SCREENS };

/** Mission 2's setup at the hangar table: difficulty, daily seed and role (the weather is always the storm). */
function soloHighwire(s) {
  const inGame = !!s.data.inGame;
  const { panel, list } = frame(s, inGame ? 'MISSION SETUP' : 'SOLO', 'Operation Highwire · Halcyon Tower');
  const st = G.settings;
  const diffOpts = Object.keys(DIFFICULTY).map((k) => ({ v: k, t: DIFFICULTY[k].name }));
  const desc = {
    recruit: '3 rooftop sentries, slower mercenaries, a ballistic dot in the scope, auto-braking ropes. 5 civilian hits fail.',
    operator: '4 rooftop sentries, the intended game: the Heavy, grenades and the full guard. 3 civilian hits fail.',
    tierOne: '5 rooftop sentries, every guard post manned, no ballistic dot. Score ×2. 3 civilian hits fail.'
  };
  this.choice(s, list, 'Difficulty', diffOpts, () => st.difficulty || 'operator', (v) => Save.setSetting('difficulty', v), { desc: (o) => desc[o.v] });
  const dBest = G.save.daily && G.save.daily[String(dailySeed())];
  this.toggle(s, list, 'Daily seed', () => st.daily, (v) => Save.setSetting('daily', v),
    'Today’s guard layout, the same for everyone. ' + (dBest ? 'Your best today: ' + dBest.toLocaleString('en-GB') + '.' : 'No score yet today.'));
  const roles = Object.keys(ROLES).map((k) => ({ v: k, t: ROLES[k].icon + '  ' + ROLES[k].name }));
  this.choice(s, list, 'Role', roles, () => st.role || 'breacher', (v) => Save.setSetting('role', v), { desc: (o) => ROLES[o.v].desc });
  list.appendChild(el('div', 'mn-note', 'Weather: Night Storm, always.'));
  this.button(s, list, inGame ? 'APPLY AND RESTART THE LOBBY' : 'START MISSION', () => {
    const opts = { difficulty: st.difficulty, daily: !!st.daily, coldOpen: !inGame };
    this.closeAll();
    startSolo(opts);
  }, { cls: 'go' });
  this.button(s, list, 'BACK', () => this.back(), { cls: 'quiet' });
  footer(panel, KEYS_HINT()).classList.add('mn-keys');
}

function startSolo(opts) {
  if (G.director && G.director.finale) G.director.finale.stop();
  G.phases.startSolo(opts);
}

/** Back to the title: the mission is wound down, the squad leaves the bay, the camera circles the aircraft. */
export function quitToTitle(menus) {
  menus.closeAll();
  if (G.online && G.online.active) G.online.stop();
  else if (G.net && G.net.leave) G.net.leave();
  G.phases.quitToTitle();
  menus.open('title');
}
