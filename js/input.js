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
    return this.touch.held.has(action);
  }
  pressed(action) {
    if (this.textFocus) return false;
    const cs = this.map[action];
    if (cs) for (let i = 0; i < cs.length; i++) if (this.pressed_.has(cs[i]) && !this.isSuppressed(cs[i])) return true;
    return this.touch.pressed.has(action);
  }
  released(action) {
    const cs = this.map[action];
    if (cs) for (let i = 0; i < cs.length; i++) if (this.released_.has(cs[i])) return true;
    return this.touch.released.has(action);
  }
  isSuppressed(code) { return this.suppressCodes !== null && this.suppressCodes.has(code); }
  rawHeld(code) { return this.held_.has(code); }
  rawPressed(code) { return this.pressed_.has(code); }
  anyPressed() { return this.pressed_.size > 0 || this.touch.pressed.size > 0; }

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
      x += this.touch.move.x; y += this.touch.move.y;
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
