// On-screen fallback controls, shown only in touch mode during gameplay.
import { G } from '../state.js';
import { el, clamp } from '../utils.js';

const LAYOUTS = {
  foot: [['FIRE', 'fire', 'big'], ['ADS', 'ads'], ['RELOAD', 'reload'], ['CROUCH', 'crouch'], ['ACTION', 'action'],
    ['FLASH', 'flash'], ['KNIFE', 'knife'], ['COMMS', 'comms'], ['NVG', 'nvg'], ['GET DOWN', 'getdown'], ['DROP IT', 'dropit']],
  flight: [['GRAPPLE', 'fire', 'big'], ['AIM', 'ads'], ['REEL', 'reload'], ['PAY OUT', 'action'], ['STREAMLINE', 'run'], ['CUT', 'knife']],
  roof: [['GRIP', 'run', 'big'], ['ACTION', 'action'], ['L HAND', 'leanL'], ['R HAND', 'leanR'], ['STAND', 'crouch']],
  lobby: [['ACTION', 'action', 'big']],
  cine: [['HOLD TO SKIP', 'skip']],
  // Director Mode and photo mode: the stick flies the free camera, a drag looks, these climb, sink and speed up
  camera: [['UP', 'leanR'], ['DOWN', 'leanL'], ['FAST', 'run']],
  recovery: [],
  none: null
};

export class TouchControls {
  constructor(root) {
    this.root = root;
    this.layout = 'none';
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.look = { id: null, x: 0, y: 0 };
    this.buttons = el('div', 'tc-buttons');
    this.stickBase = el('div', 'tc-stick hidden');
    this.stickKnob = el('div', 'tc-knob');
    this.stickBase.appendChild(this.stickKnob);
    this.pauseBtn = el('button', 'tc-pause', 'II');
    this.root.appendChild(this.stickBase);
    this.root.appendChild(this.buttons);
    this.root.appendChild(this.pauseBtn);
    this.pauseBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); G.input.touchPress('pause'); setTimeout(() => G.input.touchRelease('pause'), 60); });
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.root.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    G.bus.on('input:mode', () => this.refresh());
    document.getElementById('game').addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && this.layout !== 'none') G.input.setMode('touch');
    });
    this.refresh();
  }

  setLayout(name) {
    if (this.layout === name) return;
    this.layout = name;
    this.buttons.innerHTML = '';
    const defs = LAYOUTS[name];
    if (defs) {
      for (const [label, action, cls] of defs) {
        const b = el('button', 'tc-btn' + (cls ? ' ' + cls : ''), label);
        b.dataset.action = action;
        b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); G.input.touchPress(action); });
        const up = (e) => { e.stopPropagation(); b.classList.remove('on'); G.input.touchRelease(action); };
        b.addEventListener('pointerup', up);
        b.addEventListener('pointercancel', up);
        b.addEventListener('lostpointercapture', () => { b.classList.remove('on'); G.input.touchRelease(action); });
        this.buttons.appendChild(b);
      }
    }
    this.resetSticks();
    this.refresh();
  }

  refresh() {
    const show = G.input && G.input.mode === 'touch' && this.layout !== 'none';
    this.root.classList.toggle('active', !!show);
    this.root.classList.toggle('lefty', !!G.settings.leftHanded);
  }

  resetSticks() {
    this.stick.id = null; this.look.id = null;
    if (G.input) { G.input.touch.move.x = 0; G.input.touch.move.y = 0; }
    this.stickBase.classList.add('hidden');
  }

  onDown(e) {
    if (this.layout === 'none') return;
    G.input.setMode('touch');
    const w = window.innerWidth;
    const lefty = !!G.settings.leftHanded;
    const inStickZone = lefty ? e.clientX > w * 0.6 : e.clientX < w * 0.4;
    if (inStickZone && this.stick.id === null) {
      this.stick.id = e.pointerId;
      this.stick.ox = e.clientX; this.stick.oy = e.clientY;
      this.stickBase.style.left = e.clientX + 'px';
      this.stickBase.style.top = e.clientY + 'px';
      this.stickKnob.style.transform = 'translate(-50%,-50%)';
      this.stickBase.classList.remove('hidden');
    } else if (this.look.id === null) {
      this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY;
    }
  }

  onMove(e) {
    if (e.pointerId === this.stick.id) {
      const R = 60 * (G.uiScale || 1);
      let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      this.stickKnob.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
      G.input.touch.move.x = clamp(dx / R, -1, 1);
      G.input.touch.move.y = clamp(-dy / R, -1, 1);
    } else if (e.pointerId === this.look.id) {
      G.input.touch.lookX += e.clientX - this.look.x;
      G.input.touch.lookY += e.clientY - this.look.y;
      this.look.x = e.clientX; this.look.y = e.clientY;
    }
  }

  onUp(e) {
    if (e.pointerId === this.stick.id) {
      this.stick.id = null;
      G.input.touch.move.x = 0; G.input.touch.move.y = 0;
      this.stickBase.classList.add('hidden');
    } else if (e.pointerId === this.look.id) this.look.id = null;
  }
}

/** The layout table, for missions that add their own button sets while they are loaded. */
export { LAYOUTS as TOUCH_LAYOUTS };
