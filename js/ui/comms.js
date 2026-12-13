// The comms wheel: hold Z, press one of the eight keys round K to choose a call, release Z to send it to the squad.
// While the wheel is open those keys (and the look keys among them) do nothing else. In touch mode the COMMS button
// opens the wheel and each call is a button. Sent calls play the squad voice line, show for everyone and go out as a
// 'comms' event (the network layer forwards it to the other players).
import { G } from '../state.js';
import { COMMS } from '../config.js';
import { COMMS_LINES } from '../audio.js';
import { el } from '../utils.js';
import { codeGlyph } from '../input.js';

// the 3 x 3 block round K, row by row; K itself is the centre
const GRID = ['KeyU', 'KeyI', 'KeyO', 'KeyJ', 'KeyK', 'KeyL', 'KeyM', 'Comma', 'Period'];
const SUPPRESS = new Set(GRID);
/** The player states the wheel opens in (a mission adds its own while it is active). */
export const COMMS_STATES = new Set(['lobby', 'ramp', 'freefall', 'tow', 'roof', 'peek', 'override', 'interior', 'pilot']);

export class CommsWheel {
  constructor(parent) {
    this.root = el('div', 'comms hidden');
    parent.appendChild(this.root);
    this.open = false; this.choice = null; this.touch = false;
    this.cells = new Map();
    const grid = el('div', 'cw-grid');
    for (const code of GRID) {
      const def = COMMS.find((c) => c.code === code);
      const cell = el('div', 'cw-cell' + (def ? '' : ' centre'));
      if (def) {
        cell.innerHTML = '<span class="key">' + codeGlyph(code) + '</span><b></b>';
        cell.querySelector('b').textContent = def.text;
        // the call is looked up when it is chosen: a mission may give a key a call of its own
        cell.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.choice = COMMS.find((c) => c.code === code); this.highlight(); this.send(); this.close(); });
        this.cells.set(code, cell);
      } else cell.innerHTML = '<span class="label">COMMS</span>';
      grid.appendChild(cell);
    }
    this.hint = el('div', 'cw-hint');
    this.root.append(grid, this.hint);
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(); });
    G.bus.on('phase:enter', () => this.close());
  }

  canOpen() {
    const p = G.local;
    return !!p && !G.paused && !G.cinematic && COMMS_STATES.has(p.state) && !(G.menus && G.menus.isOpen()) && !G.mission.outPlayers.has(p.id);
  }

  /** Per fixed step: open while the comms key is held, pick with the keys round K, send on release. */
  step() {
    const inp = G.input;
    if (!this.open) {
      if (inp.pressed('comms') && this.canOpen()) this.show(inp.mode === 'touch');
      return;
    }
    if (!this.canOpen()) { this.close(); return; }
    for (const def of COMMS) if (inp.rawPressed(def.code)) { this.choice = def; this.highlight(); G.audio.sfx('uiMove'); }
    // a gamepad: the right stick points at a call in the 3 x 3 grid round the centre
    const pl = inp.pad && inp.pad.connected ? inp.pad.look : null;
    if (pl && Math.hypot(pl.x, pl.y) > 0.6) {
      const col = pl.x > 0.38 ? 2 : pl.x < -0.38 ? 0 : 1, row = pl.y > 0.38 ? 2 : pl.y < -0.38 ? 0 : 1;
      const def = COMMS.find((d) => d.code === GRID[row * 3 + col]);
      if (def && def !== this.choice) { this.choice = def; this.highlight(); G.audio.sfx('uiMove'); }
    }
    if (!this.touch && !inp.held('comms')) { if (this.choice) this.send(); this.close(); }
    else if (this.touch && inp.pressed('comms')) this.close();
  }

  show(touch) {
    this.open = true; this.touch = touch; this.choice = null;
    for (const [code, cell] of this.cells) { const def = COMMS.find((c) => c.code === code); if (def) cell.querySelector('b').textContent = def.text; }
    this.highlight();
    this.hint.innerHTML = touch ? 'Tap a call' : G.input.mode === 'pad' ? 'Point the right stick at a call, release the D-pad to send'
      : 'Press a key, release <span class="key">' + G.input.keyLabel('comms') + '</span> to send';
    this.root.classList.remove('hidden');
    this.root.classList.toggle('touch', touch);
    G.input.suppressCodes = SUPPRESS;
    G.input.suppressLook = true;
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.root.classList.add('hidden');
    if (G.input.suppressCodes === SUPPRESS) G.input.suppressCodes = null;
    G.input.suppressLook = false;
  }
  highlight() { for (const [code, c] of this.cells) c.classList.toggle('sel', !!this.choice && this.choice.code === code); }

  send() {
    const def = this.choice, p = G.local;
    if (!def || !p) return;
    G.bus.emit('comms', { id: def.id, by: p.id, name: p.name, local: true });
  }
}

/** Every call, local or from the network: the voice line and a line on everyone's screen. */
export function wireComms() {
  G.bus.on('comms', (d) => {
    const def = COMMS.find((c) => c.id === d.id);
    if (!def) return;
    const line = COMMS_LINES[def.id];
    if (line && G.audio) G.audio.say(line, { radio: !d.local });
    if (G.hud) G.hud.toast((d.name || 'SQUAD').toUpperCase() + ': ' + def.text.toUpperCase(), '#56D8FF', 2.4);
  });
}
