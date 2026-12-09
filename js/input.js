// Keyboard-first input. Physical key codes (event.code), per-step pressed/released sets,
// the IJKL camera turn curve, a touch fallback feed and rebinding.
import { G } from './state.js';
import { CONFIG, KEYMAP_PRESETS, REBINDABLE } from './config.js';
import * as Save from './save.js';
import { clamp } from './utils.js';

const C = CONFIG.camera;

const GLYPHS = {
  Space: 'SPACE', ShiftLeft: '⇧', ShiftRight: 'R⇧', Enter: '↵', Escape: 'ESC', Tab: 'TAB', Backquote: '`',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backspace: '⌫',
  AltLeft: '⌥', AltRight: 'R⌥', CapsLock: '⇪'
};
const FORBIDDEN = new Set(['MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'Fn', 'FnLock', 'OSLeft', 'OSRight']);

// Gamepads (the standard layout: Xbox, PlayStation, MFi). Button index -> action, per context. The sticks are analogue:
// the left one moves (and flies), the right one looks. Y swaps between the primary and the sidearm.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD_PLAY = [
  [PAD.A, ['action', 'skip']], [PAD.B, ['crouch']], [PAD.X, ['reload']], [PAD.Y, ['swap']], [PAD.LB, ['flash']], [PAD.RB, ['gadget']],
  [PAD.LT, ['ads']], [PAD.RT, ['fire']], [PAD.L3, ['run']], [PAD.R3, ['knife']], [PAD.BACK, ['score']], [PAD.START, ['pause']],
  [PAD.UP, ['comms']], [PAD.DOWN, ['nvg']], [PAD.LEFT, ['leanL']], [PAD.RIGHT, ['leanR']]
];
const PAD_MENU = [
  [PAD.A, ['menuSelect']], [PAD.B, ['menuBack']], [PAD.START, ['menuBack']],
  [PAD.UP, ['menuUp']], [PAD.DOWN, ['menuDown']], [PAD.LEFT, ['menuLeft']], [PAD.RIGHT, ['menuRight']]
];
// Director Mode and photo mode: A plays, X changes camera, Y the target, the bumpers seek, the triggers sink and climb
const PAD_REPLAY = [
  [PAD.A, ['rPlay']], [PAD.B, ['pause']], [PAD.START, ['pause']], [PAD.X, ['rCam']], [PAD.Y, ['rTarget']], [PAD.BACK, ['rUI']],
  [PAD.LB, ['rBack']], [PAD.RB, ['rFwd']], [PAD.LT, ['leanL']], [PAD.RT, ['leanR']], [PAD.L3, ['run']]
];
const DEAD = 0.18;
const deadzone = (v) => (Math.abs(v) < DEAD ? 0 : Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD));

export function codeGlyph(code) {
  if (!code) return '?';
  if (GLYPHS[code]) return GLYPHS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'N' + code.slice(6);
  return code;
}

class LookAxis {
  constructor(maxRate) { this.maxRate = maxRate; this.dir = 0; this.held = 0; this.rate = 0; this.tap = 0; }
  press(dir) { this.dir = dir; this.held = 0; this.tap += dir * C.TAP_DEG; }
  update(negHeld, posHeld, dt) {
    const dir = (posHeld ? 1 : 0) - (negHeld ? 1 : 0);
    let out = this.tap;
    this.tap = 0;
    if (dir !== 0) {
      if (dir !== this.dir) { this.dir = dir; this.held = 0; }
      this.held += dt;
      if (this.held > C.TAP_TIME) {
        const t = clamp((this.held - C.TAP_TIME) / C.TURN_RAMP, 0, 1);
        this.rate = Math.min(this.maxRate, C.TURN_START + (C.TURN_MAX - C.TURN_START) * t * t);
      } else this.rate = 0;
      out += dir * this.rate * dt;
    } else {
      // stop within 0.06 s, no drift
      this.rate *= Math.exp(-dt / (C.STOP_TIME / 4));
      if (this.rate < 1) this.rate = 0;
      out += this.dir * this.rate * dt;
      this.held = 0;
    }
    return out;
  }
  reset() { this.dir = 0; this.held = 0; this.rate = 0; this.tap = 0; }
}

class InputSystem {
  constructor() {
    this.held_ = new Set();
    this.pressed_ = new Set();
    this.released_ = new Set();
    this.mode = 'keyboard';
    this.textFocus = false;
    this.gameplay = false;
    this.suppressLook = false;
    this.suppressCodes = null;
    this.captureNext = null;
    this.listeners = [];
    this.touch = { move: { x: 0, y: 0 }, lookX: 0, lookY: 0, held: new Set(), pressed: new Set(), released: new Set() };
    this.pad = { connected: false, ctx: '', move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, held: new Set(), pressed: new Set(), released: new Set(), want: new Set(), raw: new Set(), latch: new Set() };
    this.yaw = new LookAxis(C.TURN_MAX);
    this.pitch = new LookAxis(C.PITCH_MAX_RATE);
    this.lookOut = { yaw: 0, pitch: 0 };
    this.lookActive = false;
    this.lastLookTime = 0;
    this.setPreset(G.settings.keyPreset || 'ijkl', false);
    const custom = Save.get('keymap');
    if (custom && custom.preset === this.preset) {
      for (const a of REBINDABLE) if (custom.map[a]) this.map[a] = custom.map[a].slice();
    }
    this.rebuildIndex();
    this.bind();
  }

  setPreset(name, persist = true) {
    this.preset = KEYMAP_PRESETS[name] ? name : 'ijkl';
    this.map = {};
    const p = KEYMAP_PRESETS[this.preset];
    for (const k in p) this.map[k] = p[k].slice();
    this.rebuildIndex();
    if (persist) Save.set('keymap', null);
  }

  rebuildIndex() {
    this.bound = new Set();
    for (const a in this.map) for (const c of this.map[a]) this.bound.add(c);
    ['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].forEach((c) => this.bound.add(c));
  }

  rebind(action, code) {
    if (FORBIDDEN.has(code) || !REBINDABLE.includes(action)) return false;
    const old = this.map[action][0];
    for (const other of REBINDABLE) {
      if (other === action) continue;
      const i = this.map[other].indexOf(code);
      if (i >= 0) this.map[other][i] = old;
    }
    this.map[action][0] = code;
    this.rebuildIndex();
    const map = {};
    for (const a of REBINDABLE) map[a] = this.map[a].slice();
    Save.set('keymap', { preset: this.preset, map });
    return true;
  }

  captureKey(cb) { this.captureNext = cb; }

  on(target, type, fn, opts) { target.addEventListener(type, fn, opts); this.listeners.push([target, type, fn, opts]); }

  bind() {
    this.on(window, 'keydown', (e) => {
      if (this.isTextTarget(e.target)) return;
      if (FORBIDDEN.has(e.code) || e.metaKey || e.ctrlKey) return;
      if (this.captureNext) {
        e.preventDefault();
        const cb = this.captureNext; this.captureNext = null;
        if (e.code !== 'Escape') cb(e.code); else cb(null);
        return;
      }
      if (this.bound.has(e.code) || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.setMode('keyboard');
      if (!this.held_.has(e.code)) {
        this.held_.add(e.code);
        this.pressed_.add(e.code);
        if (!this.suppressLook) {
          if (this.map.lookL.includes(e.code)) this.yaw.press(-1);
          else if (this.map.lookR.includes(e.code)) this.yaw.press(1);
          else if (this.map.lookU.includes(e.code)) this.pitch.press(1);
          else if (this.map.lookD.includes(e.code)) this.pitch.press(-1);
        }
      }
    }, { capture: false });
    this.on(window, 'keyup', (e) => {
      if (this.held_.has(e.code)) { this.held_.delete(e.code); this.released_.add(e.code); }
      if (this.bound.has(e.code)) e.preventDefault();
    });
    const clearAll = () => this.clear();
    this.on(window, 'blur', clearAll);
    this.on(document, 'visibilitychange', () => { if (document.hidden) clearAll(); });
    this.on(document, 'focusin', (e) => { this.textFocus = this.isTextTarget(e.target); });
    this.on(document, 'focusout', () => { this.textFocus = false; });
  }

  isTextTarget(t) {
    if (!t || !t.tagName) return false;
    const tag = t.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || t.isContentEditable;
  }

  clear() {
    for (const c of this.held_) this.released_.add(c);
    this.held_.clear();
    this.touch.held.clear();
    this.touch.move.x = this.touch.move.y = 0;
    this.padRelease();
    this.yaw.reset(); this.pitch.reset();
  }

  setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    document.body.classList.toggle('touchmode', m === 'touch');
    if (G.bus) G.bus.emit('input:mode', m);
  }

  codes(action) { return this.map[action] || []; }

  held(action) {
    if (this.textFocus) return false;
    const cs = this.map[action];
    if (cs) for (let i = 0; i < cs.length; i++) if (this.held_.has(cs[i]) && !this.isSuppressed(cs[i])) return true;
    return this.touch.held.has(action) || this.pad.held.has(action);
  }
  pressed(action) {
    if (this.textFocus) return false;
    const cs = this.map[action];
    if (cs) for (let i = 0; i < cs.length; i++) if (this.pressed_.has(cs[i]) && !this.isSuppressed(cs[i])) return true;
    return this.touch.pressed.has(action) || this.pad.pressed.has(action);
  }
  /** A gamepad press of an action (menus and Director Mode read their keys raw, the pad through this). */
  padPressed(action) { return this.pad.pressed.has(action); }
  released(action) {
    const cs = this.map[action];
    if (cs) for (let i = 0; i < cs.length; i++) if (this.released_.has(cs[i])) return true;
    return this.touch.released.has(action) || this.pad.released.has(action);
  }
  isSuppressed(code) { return this.suppressCodes !== null && this.suppressCodes.has(code); }
  rawHeld(code) { return this.held_.has(code); }
  rawPressed(code) { return this.pressed_.has(code); }
  anyPressed() { return this.pressed_.size > 0 || this.touch.pressed.size > 0 || this.pad.pressed.size > 0; }

  // Touch feed (called by TouchControls)
  touchPress(action) { this.setMode('touch'); if (!this.touch.held.has(action)) { this.touch.held.add(action); this.touch.pressed.add(action); } }
  touchRelease(action) { if (this.touch.held.delete(action)) this.touch.released.add(action); }

  axis(name) {
    if (name === 'move') {
      let x = 0, y = 0;
      if (this.held('moveR')) x += 1;
      if (this.held('moveL')) x -= 1;
      if (this.held('moveF')) y += 1;
      if (this.held('moveB')) y -= 1;
      x += this.touch.move.x + this.pad.move.x; y += this.touch.move.y + this.pad.move.y;
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      return { x, y };
    }
    if (name === 'look') return this.lookOut;
    return { x: 0, y: 0 };
  }

  // Called once per fixed step by the camera owner. Returns degrees to turn this step.
  updateLook(dtReal, mult = 1) {
    const sens = G.settings.lookSens || 1;
    let dy = 0, dp = 0;
    if (!this.suppressLook && !this.textFocus) {
      dy = this.yaw.update(this.held('lookL'), this.held('lookR'), dtReal);
      dp = this.pitch.update(this.held('lookD'), this.held('lookU'), dtReal);
    } else { this.yaw.reset(); this.pitch.reset(); }
    dy += this.touch.lookX * 0.22; dp -= this.touch.lookY * 0.22;
    // the right stick: a squared response for fine aim, up to three quarters of the key turn rate
    const lx = this.pad.look.x, ly = this.pad.look.y;
    if (!this.suppressLook && (lx || ly)) { dy += Math.sign(lx) * lx * lx * C.TURN_MAX * 0.75 * dtReal; dp -= Math.sign(ly) * ly * ly * C.PITCH_MAX_RATE * 0.75 * dtReal; }
    this.touch.lookX = 0; this.touch.lookY = 0;
    if (G.settings.invertY) dp = -dp;
    this.lookOut.yaw = dy * sens * mult;
    this.lookOut.pitch = dp * sens * mult;
    this.lookActive = this.held('lookL') || this.held('lookR') || this.held('lookU') || this.held('lookD') || Math.abs(dy) + Math.abs(dp) > 0.001;
    if (this.lookActive) this.lastLookTime = G.realTime;
    return this.lookOut;
  }

  endStep() {
    this.pressed_.clear();
    this.released_.clear();
    this.touch.pressed.clear();
    this.touch.released.clear();
    this.pad.pressed.clear();
    this.pad.released.clear();
  }

  /** Read the first connected gamepad (before every step, and every frame while paused). */
  poll() {
    const pad = this.pad;
    const list = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    let gp = null;
    if (list) for (const g of list) if (g && g.connected) { gp = g; break; }
    if (!gp) { if (pad.connected) this.padRelease(); pad.connected = false; return; }
    pad.connected = true;
    const ctx = G.replay ? 'replay' : (G.menus && G.menus.isOpen()) || G.phase === 'MENU' || (G.director && G.director.finale && G.director.finale.shown) ? 'menu' : 'play';
    if (ctx !== pad.ctx) { this.padRelease(); pad.ctx = ctx; }
    const ax = (i) => deadzone(gp.axes[i] || 0);
    const mx = ax(0), my = -ax(1), lx = ax(2), ly = ax(3);
    // a button (or the menu stick, 99) held through a context change or a clear counts again only once let go
    pad.raw.clear();
    gp.buttons.forEach((b, i) => { if (b && (b.pressed || b.value > 0.4)) pad.raw.add(i); });
    if (Math.max(Math.abs(mx), Math.abs(my)) > 0.6) pad.raw.add(99);
    for (const i of pad.latch) if (!pad.raw.has(i)) pad.latch.delete(i);
    const btn = (i) => pad.raw.has(i) && !pad.latch.has(i);
    const want = pad.want;
    want.clear();
    const map = ctx === 'menu' ? PAD_MENU : ctx === 'replay' ? PAD_REPLAY : PAD_PLAY;
    for (const [i, acts] of map) if (btn(i)) for (const a of acts) want.add(a);
    if (ctx === 'menu') {
      // the left stick steps through menus like the D-pad
      const d = !btn(99) ? '' : my > 0.6 ? 'menuUp' : my < -0.6 ? 'menuDown' : mx > 0.6 ? 'menuRight' : mx < -0.6 ? 'menuLeft' : '';
      if (d) want.add(d);
      pad.move.x = pad.move.y = 0; pad.look.x = pad.look.y = 0;
    } else { pad.move.x = mx; pad.move.y = my; pad.look.x = lx; pad.look.y = ly; }
    // Y swaps weapons: whichever of the two is not in hand
    if (want.delete('swap')) { const cb = G.combat; want.add(cb && cb.cur && cb.cur === cb.sidearm && cb.primary !== cb.sidearm ? 'primary' : 'sidearm'); }
    for (const a of want) if (!pad.held.has(a)) pad.pressed.add(a);
    for (const a of pad.held) if (!want.has(a)) pad.released.add(a);
    pad.held.clear();
    for (const a of want) pad.held.add(a);
    if (want.size || mx || my || lx || ly) this.setMode('pad');
  }
  padRelease() {
    const pad = this.pad;
    for (const i of pad.raw) pad.latch.add(i);
    for (const a of pad.held) pad.released.add(a);
    pad.held.clear();
    pad.move.x = pad.move.y = pad.look.x = pad.look.y = 0;
  }

  keyLabel(action) { const c = this.codes(action)[0]; return codeGlyph(c); }
  glyphHTML(action) { return '<span class="key">' + this.keyLabel(action) + '</span>'; }

  dispose() {
    for (const [t, type, fn, opts] of this.listeners) t.removeEventListener(type, fn, opts);
    this.listeners.length = 0;
  }
}

export let Input = null;
export function initInput() {
  Input = new InputSystem();
  G.input = Input;
  return Input;
}
