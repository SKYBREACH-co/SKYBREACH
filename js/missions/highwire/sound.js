// Mission 2's procedural sounds, synthesised like Mission 1's: they join the shared effect and loop tables while the
// mission is active and leave them on dispose.
import { SFX_LIST, LOOP_LIST } from '../../audio.js';

function setP(p, v, t, tc = 0.08) { if (!p) return; try { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tc); } catch (e) { p.value = v; } }
function chain(a, L, type, filters, gain = 1) {
  const s = a.src(type);
  let node = s;
  for (const [ft, f, q] of filters) { const b = a.ctx.createBiquadFilter(); b.type = ft; b.frequency.value = f; b.Q.value = q ?? 0.7; node.connect(b); node = b; }
  const g = a.ctx.createGain(); g.gain.value = gain; node.connect(g); g.connect(L.out);
  s.start(0, Math.random() * 1.5);
  L.nodes.push(s);
  return { s, g, last: node };
}
function osc(a, L, type, f, gain, dest) {
  const o = a.ctx.createOscillator(); o.type = type; o.frequency.value = f;
  const g = a.ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(dest || L.out); o.start(); L.nodes.push(o);
  return { o, g };
}

export const HW_SFX = {
  // ---------------------------------------------------------------- the storm
  hwThunder(a, o, t, r, opts) {
    const far = opts.far;
    a.burst(o, t, { dur: far ? 0.25 : 0.12, filter: 'lowpass', freq: far ? 700 : 2400, gain: far ? 0.4 : 0.9, noise: 'white' });
    a.burst(o, t + 0.05, { dur: 2.8, filter: 'lowpass', freq: far ? 160 : 260, gain: 1.0, noise: 'brown', attack: 0.15 });
    a.tone(o, t + 0.02, { f0: 48, f1: 28, dur: 2.2, gain: 0.5, attack: 0.1 });
    for (let i = 0; i < 4; i++) a.burst(o, t + 0.4 + i * (0.35 + Math.random() * 0.3), { dur: 0.6, filter: 'lowpass', freq: 200 + Math.random() * 120, gain: 0.45 * (1 - i * 0.18), noise: 'brown', attack: 0.06 });
  },
  hwGustWarn(a, o, t) { a.burst(o, t, { dur: 1.3, filter: 'bandpass', freq: 500, freq2: 1500, q: 0.7, gain: 0.55, noise: 'pink', attack: 0.5 }); },
  hwGlassCrack(a, o, t) { a.burst(o, t, { dur: 0.05, filter: 'highpass', freq: 3500, gain: 0.7 }); a.pings(o, t + 0.01, [5200, 7100, 6100], 0.12, 0.15); },
  hwGlassShatter(a, o, t, r) {
    a.burst(o, t, { dur: 0.08, filter: 'highpass', freq: 2500 * r, gain: 1.0 });
    for (let i = 0; i < 14; i++) a.tone(o, t + 0.02 + Math.random() * 0.6, { type: 'triangle', f0: 3000 + Math.random() * 5000, dur: 0.05 + Math.random() * 0.1, gain: 0.06 });
    a.burst(o, t + 0.05, { dur: 0.7, filter: 'highpass', freq: 4000, gain: 0.35 });
  },
  hwGlassTear(a, o, t) { a.burst(o, t, { dur: 0.6, filter: 'bandpass', freq: 1400, q: 0.8, gain: 0.7 }); a.tone(o, t, { type: 'sawtooth', f0: 120, f1: 60, dur: 0.5, gain: 0.15 }); for (let i = 0; i < 8; i++) a.tone(o, t + 0.2 + Math.random() * 0.8, { type: 'triangle', f0: 2500 + Math.random() * 3000, dur: 0.08, gain: 0.07 }); }
};

/**
 * A helicopter heard from outside: blade slap (brown noise whose level beats at the blade-pass frequency, rps x blades),
 * the turbine whine and the tail rotor's buzz. Positioned at the rotor hub.
 */
function rotorLoop(blades, whine) {
  return {
    level: 0.9, spatial: true, ref: 18, tc: 0.2,
    build(a, L) {
      L.beat = a.ctx.createGain(); L.beat.gain.value = 0.55; L.beat.connect(L.out);
      const body = chain(a, L, 'brown', [['lowpass', 380], ['peaking', 90, 1.2]], 1.4);
      body.g.disconnect(); body.g.connect(L.beat);
      L.slap = chain(a, L, 'pink', [['bandpass', 520, 1.4]], 0.0);
      L.slap.g.disconnect(); L.slap.g.connect(L.beat);
      L.lfo = a.ctx.createOscillator(); L.lfo.type = 'sawtooth'; L.lfo.frequency.value = 4.3 * blades;
      L.depth = a.ctx.createGain(); L.depth.gain.value = 0.45;
      L.lfo.connect(L.depth); L.depth.connect(L.beat.gain); L.lfo.start(); L.nodes.push(L.lfo);
      L.whine = osc(a, L, 'sine', whine, 0.03); L.whine2 = osc(a, L, 'sine', whine * 2.02, 0.01);
      L.tail = osc(a, L, 'sawtooth', 86, 0.0);
    },
    set(a, L, p) {
      const rps = p.rps || 0, k = Math.min(1, rps / 4.3), t = a.now;
      setP(L.lfo.frequency, Math.max(0.5, rps * (p.blades || blades)), t, 0.1);
      setP(L.slap.g.gain, 0.12 + k * 0.4, t, 0.2);
      setP(L.whine.o.frequency, whine * (0.45 + 0.55 * k), t, 0.4);
      setP(L.whine2.o.frequency, whine * 2.02 * (0.45 + 0.55 * k), t, 0.4);
      setP(L.tail.o.frequency, Math.max(10, rps * 5 * 4), t, 0.1);
      setP(L.tail.g.gain, 0.012 * k, t, 0.2);
    }
  };
}

export const HW_LOOPS = {
  hwRotorW1: rotorLoop(4, 1250),
  hwRotorW2: rotorLoop(4, 1180),
  hwRotorC: rotorLoop(5, 1700),
  /** Inside the cabin, through the headset: a low, muffled beat that opens up when the doors are open. */
  hwRotorCabin: {
    level: 0.8, tc: 0.25,
    build(a, L) {
      L.lp = a.ctx.createBiquadFilter(); L.lp.type = 'lowpass'; L.lp.frequency.value = 260; L.lp.connect(L.out);
      L.beat = a.ctx.createGain(); L.beat.gain.value = 0.6; L.beat.connect(L.lp);
      const s = a.src('brown'); const g = a.ctx.createGain(); g.gain.value = 1.6; s.connect(g); g.connect(L.beat); s.start(0, Math.random()); L.nodes.push(s);
      L.lfo = a.ctx.createOscillator(); L.lfo.type = 'sawtooth'; L.lfo.frequency.value = 17;
      const d = a.ctx.createGain(); d.gain.value = 0.35; L.lfo.connect(d); d.connect(L.beat.gain); L.lfo.start(); L.nodes.push(L.lfo);
      L.hum = osc(a, L, 'triangle', 115, 0.05, L.lp);
      L.air = chain(a, L, 'white', [['highpass', 2500]], 0.0);
    },
    set(a, L, p) {
      const t = a.now;
      setP(L.lfo.frequency, Math.max(0.5, (p.rps || 4.3) * 4), t, 0.1);
      setP(L.lp.frequency, p.open ? 900 : 260, t, 0.3);
      setP(L.air.g.gain, p.open ? 0.12 : 0, t, 0.3);
    }
  },
  hwRain: {
    level: 0.5, tc: 0.4,
    build(a, L) {
      chain(a, L, 'white', [['highpass', 2800], ['lowpass', 9000]], 0.55);
      chain(a, L, 'pink', [['bandpass', 700, 0.4]], 0.35);
      L.drip = 0;
    },
    tick(a, L, now) {   // heavy drops on hard surfaces
      if (L.gain > 0.05 && Math.random() < 0.5) { const g = a.ctx.createGain(); g.gain.value = L.gain * 0.25; g.connect(L.out); a.burst(g, now + Math.random() * 0.05, { dur: 0.01, filter: 'bandpass', freq: 1500 + Math.random() * 3000, q: 3, gain: 0.5 }); setTimeout(() => g.disconnect(), 300); }
    }
  },
  hwWind: {
    level: 0.7, tc: 0.25,
    build(a, L) {
      L.lo = chain(a, L, 'brown', [['bandpass', 300, 0.5], ['lowpass', 700]], 1.0);
      L.hi = chain(a, L, 'pink', [['bandpass', 1200, 0.9]], 0.18);
      // gusty moan: a slow wobble on the band
      L.lfo = a.ctx.createOscillator(); L.lfo.frequency.value = 0.21; const d = a.ctx.createGain(); d.gain.value = 120;
      L.lfo.connect(d); d.connect(L.lo.last.frequency); L.lfo.start(); L.nodes.push(L.lfo);
    },
    set(a, L, p) {
      const v = Math.min(1.5, (p.speed || 11) / 18), t = a.now;
      setP(L.lo.last.frequency, 400 + v * 900, t, 0.3);
      setP(L.hi.g.gain, 0.08 + v * v * 0.3, t, 0.3);
      setP(L.hi.last.frequency, 900 + v * 900, t, 0.3);
    }
  }
};

let installed = false;
/** Add Mission 2's sounds to the shared tables (their names never clash with Mission 1's). */
export function installSounds() {
  if (installed) return;
  Object.assign(SFX_LIST, HW_SFX);
  for (const [k, v] of Object.entries(HW_LOOPS)) Object.defineProperty(LOOP_LIST, k, { value: v, configurable: true, enumerable: true, writable: true });
  installed = true;
}
export function uninstallSounds() {
  if (!installed) return;
  for (const k of Object.keys(HW_SFX)) delete SFX_LIST[k];
  for (const k of Object.keys(HW_LOOPS)) delete LOOP_LIST[k];
  installed = false;
}
export { setP, chain, osc };
