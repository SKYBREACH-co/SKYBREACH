// Mission 2's procedural score, plugged into the shared audio system while Highwire runs (G.audio.setExtMusic):
//  - the gala quartet: four voices (triangle and filtered sawtooth, soft attack) playing a 3/4 waltz over
//    C - Am - F - G at 92 bpm; it can thin to one violin, be cut off dead, or be muffled by a low-pass sweep;
//  - the Highwire theme: E minor at 128 bpm, a sixteenth-note synth-bass ostinato, taiko drums, offbeat string
//    stabs and a rain-noise bed, with layers crossfaded by intensity as Mission 1's score does;
//  - per-phase beds: the Overwatch pulse, plant-room machinery, the lift shaft's drone and cable creaks, the vault's
//    ticking clock, the crash's rain and heartbeat;
//  - the ending strings: a slow E major resolution in the timbre of Mission 1's sunrise strings.
// When the rendered orchestral score is there (audio/music, see js/score.js), its Highwire stems, the recorded gala
// quartet, the ending and the hits replace the synthesised music; the sound-design beds (machinery, rain, the clock,
// the heartbeat, cable creaks, the Overwatch pulse) stay procedural. Until the stems are decoded the synth covers.
// Nodes are built the first time a mode is set once the audio context exists.
import { HW } from './config.js';
import { hasSet, StemSet, Hits, mixAt, preloadScore } from '../../score.js';

const M = HW.music;
const N = (name) => {
  // note name (C, C#, Db ... B) plus octave, e.g. 'E2', 'F#3', 'Bb4'
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 440 * Math.pow(2, (base + (+m[3] + 1) * 12 - 69) / 12);
};
// chord voicings: [bass, then three upper voices]
const CH = {
  C: ['C2', 'E3', 'G3', 'C4'], Am: ['A1', 'E3', 'A3', 'C4'], F: ['F1', 'F3', 'A3', 'C4'], G: ['G1', 'D3', 'G3', 'B3'],
  Em: ['E2', 'E3', 'G3', 'B3'], Cmaj: ['C2', 'E3', 'G3', 'C4'], D: ['D2', 'D3', 'F#3', 'A3'], Gmaj: ['G1', 'D3', 'G3', 'B3'],
  E: ['E2', 'E3', 'G#3', 'B3'], B: ['B1', 'D#3', 'F#3', 'B3'], 'C#m': ['C#2', 'E3', 'G#3', 'C#4'], A: ['A1', 'E3', 'A3', 'C#4']
};
const THEME = M.THEME_PROG.map((c) => (c === 'C' ? 'Cmaj' : c === 'G' ? 'Gmaj' : c));
// the waltz melody (violin 1): two eight-bar phrases, three notes a bar ('-' holds), over C Am F G C Am F G
const WALTZ = [
  ['E5', 'G5', 'C6'], ['C6', '-', 'B5'], ['A5', 'C6', 'A5'], ['E5', '-', 'E5'], ['F5', 'A5', 'C6'], ['C6', 'B5', 'A5'], ['G5', 'B5', 'D6'], ['D6', '-', 'B5'],
  ['C6', 'E6', 'G5'], ['G5', '-', 'E5'], ['A5', 'C6', 'E6'], ['E6', 'D6', 'C6'], ['A5', 'F5', 'C6'], ['C6', 'B5', 'A5'], ['G5', 'D5', 'F5'], ['E5', '-', 'D5']
];
// the Highwire bass ostinato over each bar: semitones above the chord root, sixteen steps (null rests)
const OSTINATO = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 7, 0, 12, 10];
const OSTINATO_LOW = [0, null, 0, null, 0, null, 0, 0, 0, null, 0, null, 0, null, 7, null];

function setP(p, v, t, tc = 0.05) { if (!p) return; try { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tc); } catch (e) { p.value = v; } }

const MODES = ['gala', 'hwLobby', 'hwBriefing', 'hwOverwatch', 'hwDrums', 'hwStorm', 'hwMachinery', 'hwRiser', 'hwCombat', 'hwStealth',
  'hwShaft', 'hwVault', 'hwSting', 'hwFinale', 'hwCrash', 'hwEnding', 'hwQuiet'];
// the rendered score's layers per mode (see SCORE_MODES in audio.js): Highwire's four stems, the gala, the ending
const SCORE_MODES = {
  gala: { set: 'gala', mix: { v1: 1, lower: 1 } },
  hwBriefing: { set: 'm2', lo: { bed: 0.6, pulse: 0.25 }, hi: { bed: 0.85, pulse: 0.8, perc: 0.8, power: 0.5 } },
  hwOverwatch: { set: 'm2', mix: { bed: 0.5, pulse: 0.45 } },
  hwDrums: { set: 'm2', mix: { bed: 0.4, pulse: 0.6, perc: 1 } },
  hwStorm: { set: 'm2', lo: { bed: 0.6, pulse: 0.6, perc: 0.5 }, hi: { bed: 0.7, pulse: 0.8, perc: 0.9, power: 0.5 } },
  hwMachinery: { set: 'm2', mix: { bed: 0.22 } },
  hwRiser: { set: 'm2', mix: { bed: 0.6, pulse: 0.3 } },
  hwCombat: { set: 'm2', lo: { bed: 0.6, pulse: 0.9, perc: 0.8, power: 0.5 }, hi: { bed: 0.8, pulse: 1, perc: 1, power: 1 } },
  hwVault: { set: 'm2', lo: { bed: 0.6, pulse: 0.9, perc: 0.7, power: 0.4 }, hi: { bed: 0.8, pulse: 1, perc: 1, power: 0.9 } },
  hwFinale: { set: 'm2', mix: { bed: 0.9, pulse: 1, perc: 1, power: 1 } },
  hwStealth: { set: 'm2', lo: { bed: 0.55 }, hi: { bed: 0.8, pulse: 1, perc: 1, power: 0.8 } },
  hwShaft: { set: 'm2', mix: { bed: 0.3 } },
  hwEnding: { set: 'hw_ending', mix: { main: 1 } },
  hwQuiet: { set: 'hw_ending', mix: { main: 0.45 } }
};
const HW_HITS = ['hit_big_e', 'hit_slam', 'hit_drum', 'hit_breach_e', 'riser', 'sting_e'];
const SYNTH_LAYERS = ['gala', 'pad', 'choir', 'drone', 'bass', 'drums', 'stabs'];

// Mission 1 mode names the shared code may set during Highwire, and what they mean here
const ALIAS = { stealth: 'hwStealth', alarm: 'hwCombat', lobby: 'hwLobby', silence: 'off', sunrise: 'hwEnding', briefing: 'hwBriefing' };

export class HighwireMusic {
  constructor(audio) {
    this.a = audio;
    this.built = false; this.mode = 'off'; this.intensity = 0;
    this.layers = {};
    this.voices = [];
    this.gala = { on: false, next: 0, bar: 0, beat: 0, thin: false };
    this.theme = { on: false, next: 0, step: 0, bar: 0, bass: false, low: false, drums: 0, stabs: false, chord: THEME[0] };
    this.clock = { on: false, next: 0, beat: 0 };
    this.heart = { on: false, next: 0 };
    this.creak = { on: false, next: 0 };
    this.overwatch = { on: false, next: 0, beat: 0 };
    this.prog = null; this.progIdx = 0; this.nextBar = 0; this.barLen = 4;
    this.file = null;
    this.sets = {}; this.hits = null; this.cueMix = null; this.cueBoost = null; this.scoring = false;
  }
  /** Decode the rendered score while the tower loads (the cold open starts on the gala). */
  preload() { preloadScore(this.a, ['m2', 'gala'], HW_HITS); }
  // ---- the rendered score
  scoreSet(id) {
    if (!hasSet(id) || !this.built) return null;
    let set = this.sets[id];
    if (!set) set = this.sets[id] = new StemSet(this.a, id, id === 'gala' ? this.galaLP : this.out);   // the gala can be muffled
    if (!set.ready && !set.loading) set.load().then((ok) => { if (ok) this.applyScore(1.2); });
    return set;
  }
  /** Play this mode's stems (or a cue's override) and silence the synthesised music; false if none are ready. */
  applyScore(tc = 1.2, restart = false) {
    if (!this.built) return false;
    const want = this.file ? null : SCORE_MODES[this.mode];
    const set = want ? this.scoreSet(want.set) : null;
    const active = set && set.ready ? set : null;
    for (const k of Object.keys(this.sets)) if (this.sets[k] !== active) this.sets[k].mix(null, tc);
    this.scoring = !!active;
    if (!active) return false;
    const mix = { ...(this.cueMix || mixAt(want, this.intensity)) };
    if (this.cueBoost) for (const k in this.cueBoost) mix[k] = Math.max(mix[k] || 0, this.cueBoost[k]);   // a swell: at least this loud
    active.mix(mix, tc, restart);
    for (const k of SYNTH_LAYERS) this.layer(k, 0, Math.min(tc, 1.2));
    this.theme.on = false; this.gala.on = false; this.prog = null;
    return true;
  }
  hit(name, gain = 1, offset = 0) { return !!(this.hits && this.hits.play(name, gain, offset)); }
  get ctx() { return this.a.ctx; }
  get now() { return this.a.now; }

  build() {
    if (this.built || !this.ctx) return;
    this.built = true;
    const ctx = this.ctx;
    this.out = ctx.createGain(); this.out.gain.value = 1;
    // the gala's muffle (the power cut): a low-pass on the quartet only
    this.galaLP = ctx.createBiquadFilter(); this.galaLP.type = 'lowpass'; this.galaLP.frequency.value = 18000; this.galaLP.Q.value = 0.7;
    this.out.connect(this.a.bus.music);
    const mk = (name, dest = this.out) => { const g = ctx.createGain(); g.gain.value = 0; g.connect(dest); this.layers[name] = g; return g; };
    // the quartet's room: a short reverb send
    const galaBus = mk('gala', this.galaLP); this.galaLP.connect(this.out);
    if (this.a.verb && this.a.verb.bay) { const send = ctx.createGain(); send.gain.value = 0.35; galaBus.connect(send); send.connect(this.a.verb.bay.cv); this.galaSend = send; }
    this.violin1 = ctx.createGain(); this.violin1.gain.value = 1; this.violin1.connect(galaBus);
    this.lower = ctx.createGain(); this.lower.gain.value = 1; this.lower.connect(galaBus);
    // one vibrato LFO shared by every string note
    this.vib = ctx.createOscillator(); this.vib.frequency.value = 5.5; this.vibG = ctx.createGain(); this.vibG.gain.value = 9; this.vib.connect(this.vibG); this.vib.start();
    // sustained strings (briefing pad and the ending strings): 4 voices x 2 detuned saws through an opening low-pass
    const pad = mk('pad');
    this.padLP = ctx.createBiquadFilter(); this.padLP.type = 'lowpass'; this.padLP.frequency.value = 900; this.padLP.Q.value = 0.8; this.padLP.connect(pad);
    this.padOsc = [];
    for (let v = 0; v < 4; v++) for (const d of [-9, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = N(CH.Em[v]) * (v === 0 ? 2 : 1); o.detune.value = d;
      const og = ctx.createGain(); og.gain.value = 0.05; o.connect(og); og.connect(this.padLP); o.start(); this.padOsc.push({ o, v });
    }
    // a choir "ahh" for the ending
    const choir = mk('choir');
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 730; f1.Q.value = 7;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 8;
    const cg = ctx.createGain(); cg.gain.value = 0.5; cg.connect(f1); cg.connect(f2); f1.connect(choir); f2.connect(choir);
    this.choirOsc = [];
    for (let v = 1; v < 4; v++) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = N(CH.E[v]) * 2; o.detune.value = (v - 2) * 6; o.connect(cg); o.start(); this.choirOsc.push({ o, v }); }
    // the low drone (Overwatch, shaft, stealth): detuned saws on E through a low-pass
    const drone = mk('drone');
    this.droneLP = ctx.createBiquadFilter(); this.droneLP.type = 'lowpass'; this.droneLP.frequency.value = 500; this.droneLP.connect(drone);
    this.droneOsc = [];
    for (const [f, d, g] of [[N('E2'), -8, 0.12], [N('E2'), 7, 0.12], [N('B2'), -4, 0.07], [N('E1'), 0, 0.25]]) {
      const o = ctx.createOscillator(); o.type = f < 50 ? 'sine' : 'sawtooth'; o.frequency.value = f; o.detune.value = d;
      const og = ctx.createGain(); og.gain.value = g; o.connect(og); og.connect(this.droneLP); o.start(); this.droneOsc.push(o);
    }
    // machinery (the plant room): a low hum with a beating metallic partial, amplitude-modulated
    const mach = mk('machinery');
    const am = ctx.createGain(); am.gain.value = 0.6; am.connect(mach);
    for (const [f, type, g] of [[N('E1') * 1.5, 'sawtooth', 0.18], [N('E1') * 1.5 * 1.007, 'sawtooth', 0.18], [N('E1') * 7.13, 'square', 0.02], [50, 'sine', 0.3]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const og = ctx.createGain(); og.gain.value = g; o.connect(lp); lp.connect(og); og.connect(am); o.start(); this.droneOsc.push(o);
    }
    const amL = ctx.createOscillator(); amL.frequency.value = 2.7; const amG = ctx.createGain(); amG.gain.value = 0.35; amL.connect(amG); amG.connect(am.gain); amL.start(); this.droneOsc.push(amL);
    // the rain-noise bed: looped pink noise, band-limited
    const rain = mk('rain');
    const rn = ctx.createBufferSource(); rn.buffer = this.a.noise.pink; rn.loop = true;
    const rhp = ctx.createBiquadFilter(); rhp.type = 'highpass'; rhp.frequency.value = 900;
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 7000;
    rn.connect(rhp); rhp.connect(rlp); rlp.connect(rain); rn.start(); this.droneOsc.push(rn);
    // the theme's step-sequenced parts
    mk('bass'); mk('drums'); mk('stabs'); mk('clock'); mk('beds');
    mk('hits'); this.layers.hits.gain.value = 1;
    this.bassLP = this.ctx.createBiquadFilter(); this.bassLP.type = 'lowpass'; this.bassLP.frequency.value = 900; this.bassLP.Q.value = 4; this.bassLP.connect(this.layers.bass);
    // the rendered score, if there is one: the stems the mission opens with, and the hits
    if (hasSet('m2')) { this.scoreSet('m2'); this.scoreSet('gala'); this.hits = new Hits(this.a, this.layers.hits); this.hits.load(HW_HITS); }
  }
  layer(name, g, tc = 1.2) { if (this.layers[name]) setP(this.layers[name].gain, g, this.now, tc); }

  /** A mode this score plays: returns false for anything it doesn't know (the base score takes it). */
  setMode(mode) {
    if (!this.ctx) return false;
    if (mode === 'off') { if (this.built) this.allOff(1.0); this.mode = 'off'; this.applyScore(1.0); return true; }
    const m = ALIAS[mode] || mode;
    if (m === 'off') { if (this.built) this.allOff(1.2); this.mode = 'off'; this.applyScore(1.2); return true; }
    if (!MODES.includes(m)) return false;
    this.build();
    this.cueMix = null; this.cueBoost = null;
    if (m === 'hwFinale' || m === 'hwCrash') this.scoreSet('hw_ending');      // ready for the end
    const t = this.now;
    if (this.file && m !== 'hwBriefing') { try { this.file.stop(); } catch (e) { /* stopped */ } this.file = null; }
    this.mode = m;
    this.gala.on = false; this.clock.on = false; this.heart.on = false; this.creak.on = false; this.overwatch.on = false;
    const th = this.theme;
    const L = (o) => { for (const k of ['gala', 'pad', 'choir', 'drone', 'machinery', 'rain', 'bass', 'drums', 'stabs', 'clock', 'beds']) this.layer(k, o[k] || 0, o.tc || 1.5); };
    const theme = (bass, low, drums, stabs) => {
      if (!th.on) { th.on = true; th.next = t + 0.05; th.step = 0; }
      th.bass = bass; th.low = low; th.drums = drums; th.stabs = stabs;
    };
    th.on = false;
    this.prog = null;
    switch (m) {
      case 'gala':
        L({ gala: 0.9, tc: 0.4 });
        setP(this.galaLP.frequency, 18000, t, 0.1); this.violin1.gain.value = 1; this.lower.gain.value = 1;
        this.gala.on = true; this.gala.thin = false; this.gala.next = t + 0.05; this.gala.bar = 0; this.gala.beat = 0;
        break;
      case 'hwLobby': L({ tc: 1.5 }); break;
      case 'hwBriefing':
        L({ pad: 0.32, drone: 0.25, bass: 0.0, drums: 0, tc: 2.5 }); setP(this.padLP.frequency, 800, t, 2);
        this.setPad(THEME[0], 0.5); this.prog = THEME; this.barLen = 1.875 * 2; this.nextBar = t; this.progIdx = 0;
        theme(true, true, 0, false); this.layer('bass', 0.28, 4);
        this.startFile('hw_briefing');
        break;
      case 'hwOverwatch':
        L({ drone: 0.35, bass: 0.22, rain: 0.05, tc: 1.2 }); theme(true, true, 0, false);
        this.overwatch.on = true; this.overwatch.next = t; this.layer('beds', 0.6, 0.5);
        break;
      case 'hwDrums': L({ drone: 0.2, bass: 0.35, drums: 0.7, pad: 0.12, tc: 0.6 }); theme(true, false, 1, false); this.prog = THEME; this.barLen = 1.875; break;
      case 'hwStorm': L({ drone: 0.25, bass: 0.3, drums: 0.45, pad: 0.15, rain: 0.12, tc: 1.5 }); theme(true, false, 0.6, false); this.prog = THEME; this.barLen = 1.875 * 2; setP(this.padLP.frequency, 1200, t, 2); this.applyIntensity(); break;
      case 'hwMachinery': L({ machinery: 0.45, drone: 0.15, tc: 1.5 }); break;
      case 'hwRiser': L({ drone: 0.35, pad: 0.2, bass: 0.15, tc: 1.5 }); theme(true, true, 0, false); setP(this.padLP.frequency, 700, t, 1); this.prog = ['Em']; break;
      case 'hwCombat': case 'hwVault': case 'hwFinale':
        L({ bass: 0.4, drums: 0.75, stabs: 0.4, pad: 0.2, drone: 0.12, tc: 0.5 }); theme(true, false, 1, true); this.prog = THEME; this.barLen = 1.875;
        setP(this.padLP.frequency, 2000, t, 1);
        if (m === 'hwVault') { this.clock.on = true; this.clock.next = t; this.layer('clock', 0.5, 0.4); }
        if (m === 'hwFinale') { this.intensity = 1; this.layer('rain', 0.1, 1); }
        this.applyIntensity();
        break;
      case 'hwStealth': L({ drone: 0.45, pad: 0.08, tc: 1.5 }); theme(false, false, 0, false); setP(this.padLP.frequency, 500, t, 1); this.prog = THEME; this.barLen = 1.875 * 2; this.applyIntensity(); break;
      case 'hwShaft': L({ drone: 0.5, beds: 0.7, tc: 2 }); setP(this.droneLP.frequency, 260, t, 2); this.creak.on = true; this.creak.next = t + 1.5; break;
      case 'hwSting': L({ tc: 0.15 }); if (!this.hit('sting_e')) this.sting(t); break;
      case 'hwCrash': L({ rain: 0.3, beds: 0.8, tc: 0.15 }); this.heart.on = true; this.heart.next = t + 0.3; break;
      case 'hwEnding': L({ pad: 0.6, choir: 0.3, rain: 0.04, tc: 3 }); this.prog = M.ENDING_PROG; this.barLen = 4; this.progIdx = 0; this.nextBar = t; setP(this.padLP.frequency, 2200, t, 3); break;
      case 'hwQuiet': L({ pad: 0.25, choir: 0.1, tc: 3 }); this.prog = M.ENDING_PROG; this.barLen = 5; setP(this.padLP.frequency, 1400, t, 3); break;
      default: break;
    }
    if (this.prog && m !== 'hwBriefing' && m !== 'hwEnding') { this.nextBar = t; }
    this.applyScore(m === 'gala' ? 0.4 : m === 'hwEnding' || m === 'hwQuiet' ? 3 : m === 'hwSting' ? 0.15 : 1.2);
    return true;
  }
  allOff(tc) {
    for (const k of Object.keys(this.layers)) if (k !== 'hits') this.layer(k, 0, tc);
    this.gala.on = false; this.theme.on = false; this.clock.on = false; this.heart.on = false; this.creak.on = false; this.overwatch.on = false;
    this.prog = null;
    if (this.file) { try { this.file.stop(); } catch (e) { /* stopped */ } this.file = null; }
  }
  setIntensity(x) { this.intensity = Math.max(0, Math.min(1, x)); if (this.built) this.applyIntensity(); }
  /** Intensity crossfades the theme's layers: 0 = drone and pad, 1 = full bass, drums and stabs. */
  applyIntensity() {
    const x = this.intensity, th = this.theme, t = this.now;
    switch (this.mode) {
      case 'hwStealth':
        this.layer('drone', 0.45 - x * 0.2, 1); this.layer('bass', x > 0.4 ? 0.35 * Math.min(1, (x - 0.4) * 2.5) : 0, 0.8);
        this.layer('drums', x > 0.7 ? 0.6 * (x - 0.7) / 0.3 : 0, 0.8); this.layer('stabs', x > 0.85 ? 0.35 : 0, 0.8);
        th.on = th.on || x > 0.4; if (th.on && !th.next) th.next = t; th.bass = x > 0.4; th.low = x < 0.7; th.drums = x > 0.7 ? 1 : 0; th.stabs = x > 0.85;
        setP(this.padLP.frequency, 500 + x * 1800, t, 1);
        break;
      case 'hwStorm':
        this.layer('drums', 0.3 + x * 0.45, 1); this.layer('stabs', x > 0.6 ? 0.3 : 0, 1); th.stabs = x > 0.6; th.drums = 0.6 + x * 0.4;
        break;
      case 'hwCombat': case 'hwVault': case 'hwFinale':
        this.layer('drums', 0.5 + x * 0.3, 0.6); this.layer('stabs', 0.2 + x * 0.25, 0.6); this.layer('bass', 0.32 + x * 0.12, 0.6);
        setP(this.bassLP.frequency, 600 + x * 1400, t, 0.4);
        break;
      case 'hwBriefing':
        setP(this.padLP.frequency, 700 + x * 2800, t, 2); setP(this.droneLP.frequency, 400 + x * 500, t, 2);
        this.layer('drums', x > 0.5 ? 0.55 : 0, 1.5); th.drums = x > 0.5 ? 1 : 0; th.low = x < 0.5;
        break;
      default: break;
    }
    if (this.scoring && !this.cueMix) this.applyScore(0.8);
  }
  setPad(name, tc = 0.35) {
    const ch = CH[name]; if (!ch || !this.built) return;
    const t = this.now;
    for (const s of this.padOsc) setP(s.o.frequency, N(ch[s.v]) * (s.v === 0 ? 2 : 1), t, tc);
    for (const c of this.choirOsc) setP(c.o.frequency, N(ch[c.v]) * 2, t, tc);
    this.theme.chord = name;
  }
  async startFile(name) {
    if (!this.a.manifest || !this.a.manifest.music.has(name)) return;
    try {
      const buf = await this.a.buffer(`audio/music/${name}.mp3`);
      if (this.mode !== 'hwBriefing') return;
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.out); s.start();
      this.file = s;
      this.allOffButFile();
    } catch (e) { this.file = null; }
  }
  allOffButFile() { for (const k of ['pad', 'drone', 'bass', 'drums', 'stabs']) this.layer(k, 0, 0.5); this.theme.on = false; this.prog = null; }

  /** Timeline cues. Returns false for a cue this score doesn't play. */
  cue(name, opts = {}) {
    if (!this.ctx) return false;
    const known = ['slam', 'drum', 'bigHit', 'riser', 'sting', 'thin', 'cut', 'muffle', 'unmuffle', 'breach', 'build', 'drop', 'braam', 'swell', 'drone', 'clock', 'clockOff', 'tick'];
    if (!known.includes(name)) return false;
    if (this.mode === 'off' && !['slam', 'drum', 'bigHit', 'riser', 'sting', 'breach', 'braam'].includes(name)) return false;
    this.build();
    const t = this.now, H = this.layers.hits, fileOn = !!this.file, S = this.scoring;
    const over = (mix, tc, restart = false) => { this.cueMix = mix; this.applyScore(tc, restart); };
    switch (name) {
      case 'slam': if (!this.hit('hit_slam')) { this.taiko(H, t, 1.0); this.subDrop(H, t); this.braam(H, t, 1.0); this.a.burst(H, t, { dur: 2.0, filter: 'highpass', freq: 5000, gain: 0.2 }); } break;
      case 'drum': if (!this.hit('hit_drum', opts.gain ?? 0.9)) this.taiko(H, t, opts.gain ?? 0.8); break;
      case 'bigHit':
        if (!this.hit('hit_big_e')) {
          this.braam(H, t, 1.2); this.taiko(H, t, 1.0); this.taiko(H, t + 0.25, 0.7); this.subDrop(H, t);
          this.a.burst(H, t, { dur: 2.5, filter: 'highpass', freq: 5000, gain: 0.25 });
        }
        if (S && SCORE_MODES[this.mode] && SCORE_MODES[this.mode].set === 'm2') over({ bed: 1, pulse: 1, perc: 1, power: 1 }, 0, true);
        else if (!fileOn) { this.layer('pad', 0.55, 0.05); setP(this.padLP.frequency, 4000, t, 0.05); this.setPad('Em', 0.05); }
        break;
      case 'riser': { const d = Math.min(8, opts.dur || 6); if (!this.hit('riser', 1, 8 - d)) this.riser(t, opts.dur || 6); break; }
      case 'sting': if (!this.hit('sting_e')) this.sting(t); break;
      case 'braam': this.braam(H, t, 1.0); break;
      case 'breach': if (!this.hit('hit_breach_e')) { this.timpani(H, t, 1.0); this.timpani(H, t + 0.18, 0.6); } break;
      case 'thin':
        if (S && this.mode === 'gala') over({ v1: 1, lower: 0 }, 0.6);
        else if (this.gala.on) { this.gala.thin = true; setP(this.lower.gain, 0, t, 0.6); }
        break;
      case 'cut':
        if (this.sets.gala) { this.sets.gala.cut(); this.cueMix = { v1: 0, lower: 0 }; }
        if (this.gala.on || this.mode === 'gala') { this.gala.on = false; for (const v of this.voices) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(0, t + 0.01); } catch (e) { /* ended */ } } this.layer('gala', 0, 0.01); }
        break;
      case 'muffle': setP(this.galaLP.frequency, opts.freq || 320, t, opts.tc ?? 0.5); break;
      case 'unmuffle': setP(this.galaLP.frequency, 18000, t, opts.tc ?? 0.8); break;
      case 'build':
        if (S) { this.intensity = 0.6; over({ bed: 0.85, pulse: 0.8, perc: 0.6, power: 0.3 }, 4); }
        else if (!fileOn) { this.intensity = 0.6; this.applyIntensity(); this.layer('pad', 0.45, 4); }
        break;
      case 'drop': if (S) { this.cueBoost = null; over({ bed: 0.45 }, 0.3); } else if (!fileOn) { for (const k of ['pad', 'bass', 'drums', 'stabs']) this.layer(k, 0, 0.3); this.layer('drone', 0.4, 0.5); } break;
      case 'swell': if (S) { this.cueBoost = { bed: 0.9, main: 1 }; this.applyScore(4); } else if (!fileOn) this.layer('pad', 0.4, 4); break;
      case 'drone': if (S) over({ bed: 0.55 }, 3); else if (!fileOn) this.layer('drone', 0.4, 3); break;
      case 'clock': this.clock.on = true; this.clock.next = t; this.layer('clock', 0.5, 0.4); break;
      case 'clockOff': this.clock.on = false; this.layer('clock', 0, 0.4); break;
      case 'tick': this.clickTick(this.layers.clock, t, 0); break;
      default: break;
    }
    return true;
  }

  // ---------------------------------------------------------------- instruments
  /** One string note of the quartet: triangle plus a filtered saw, soft attack, vibrato. */
  stringNote(dest, f, t, dur, g, bright = 1800) {
    const ctx = this.ctx, o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), v = ctx.createGain();
    o1.type = 'triangle'; o2.type = 'sawtooth'; o1.frequency.value = f; o2.frequency.value = f; o2.detune.value = 4;
    this.vibG.connect(o1.detune); this.vibG.connect(o2.detune);
    lp.type = 'lowpass'; lp.frequency.value = bright; lp.Q.value = 0.6;
    const sg = ctx.createGain(); sg.gain.value = 0.35;
    o1.connect(v); o2.connect(sg); sg.connect(lp); lp.connect(v); v.connect(dest);
    const att = Math.min(0.09, dur * 0.3);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + att); v.gain.setTargetAtTime(g * 0.7, t + att, dur * 0.4);
    v.gain.setTargetAtTime(0.0001, t + dur, 0.08);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.5); o2.stop(t + dur + 0.5);
    const rec = { g: v };
    this.voices.push(rec);
    o1.onended = () => { try { this.vibG.disconnect(o1.detune); this.vibG.disconnect(o2.detune); v.disconnect(); } catch (e) { /* gone */ } const i = this.voices.indexOf(rec); if (i >= 0) this.voices.splice(i, 1); };
  }
  /** The waltz: bass on beat one (cello), chord on two and three (viola, violin 2), the melody (violin 1). */
  galaBeat(t) {
    const gl = this.gala, beat = 60 / M.GALA_BPM, chord = CH[M.GALA_PROG[gl.bar % 4]], bar = WALTZ[gl.bar % WALTZ.length];
    if (!gl.thin) {
      if (gl.beat === 0) this.stringNote(this.lower, N(chord[0]) * 2, t, beat * 2.6, 0.16, 900);
      else for (let v = 1; v < 3; v++) this.stringNote(this.lower, N(chord[v]), t, beat * 0.45, 0.07, 1400);
    }
    const note = bar[gl.beat];
    if (note !== '-') {
      let held = 1; for (let k = gl.beat + 1; k < 3 && bar[k] === '-'; k++) held++;
      this.stringNote(this.violin1, N(note), t, beat * held * 0.95, gl.thin ? 0.12 : 0.1, 2600);
    }
    if (++gl.beat >= 3) { gl.beat = 0; gl.bar++; }
  }
  /** One sixteenth of the theme: the bass ostinato, the drums and the offbeat stabs. */
  themeStep(t) {
    const th = this.theme, s = th.step % 16, ch = CH[th.chord] || CH.Em, root = N(ch[0]);
    if (th.bass) {
      const pat = th.low ? OSTINATO_LOW : OSTINATO, st = pat[s];
      if (st !== null) this.bassNote(root * Math.pow(2, st / 12), t, th.low ? 0.2 : 0.1);
    }
    if (th.drums > 0) {
      const D = this.layers.drums, k = th.drums;
      if (s === 0 || s === 10) this.taiko(D, t, 0.9 * k);
      if (s === 6 || s === 14) this.taiko(D, t, 0.45 * k, 90);
      if (s === 4 || s === 12) this.a.burst(D, t, { dur: 0.09, freq: 1800, q: 0.9, gain: 0.35 * k });                 // rim crack on 2 and 4
      if (k > 0.8 && s % 2 === 1) this.a.burst(D, t, { dur: 0.02, filter: 'highpass', freq: 7000, gain: 0.07 });      // shaker
      if (s === 15 && th.bar % 4 === 3) { this.taiko(D, t, 0.5 * k, 120); this.taiko(D, t + 0.06, 0.6 * k, 100); }
    }
    if (th.stabs && (s === 2 || s === 6 || s === 10 || s === 14)) this.stab(ch, t);
    th.step++;
    if (th.step % 16 === 0) th.bar++;
  }
  bassNote(f, t, dur) {
    const ctx = this.ctx, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = f; o2.frequency.value = f / 2;
    lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.setValueAtTime(1600, t); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.4;
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(this.bassLP);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  stab(ch, t) {
    const ctx = this.ctx, lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(600, t + 0.18); lp.Q.value = 1.5;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    lp.connect(g); g.connect(this.layers.stabs);
    for (let v = 1; v < 4; v++) for (const d of [-10, 10]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = N(ch[v]) * 2; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + 0.22); }
  }
  taiko(out, t, g, f0 = 62) { this.a.tone(out, t, { f0, f1: f0 * 0.55, dur: 0.85, gain: 0.9 * g, attack: 0.004 }); this.a.burst(out, t, { dur: 0.07, filter: 'lowpass', freq: 1500, gain: 0.45 * g }); }
  timpani(out, t, g) { this.a.tone(out, t, { f0: N('E2') * 1.5, f1: N('E2') * 0.75, dur: 1.4, gain: 0.8 * g }); this.a.burst(out, t, { dur: 0.05, filter: 'lowpass', freq: 900, gain: 0.3 * g }); }
  subDrop(out, t) { this.a.tone(out, t, { f0: 66, f1: 24, dur: 2.4, gain: 0.95 }); }
  braam(out, t, g) {
    const ctx = this.ctx, lp = ctx.createBiquadFilter(), vg = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = 2; lp.frequency.setValueAtTime(100, t); lp.frequency.exponentialRampToValueAtTime(1800, t + 0.6); lp.frequency.exponentialRampToValueAtTime(300, t + 3);
    vg.gain.setValueAtTime(0.0001, t); vg.gain.exponentialRampToValueAtTime(0.35 * g, t + 0.08); vg.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    lp.connect(vg); vg.connect(out);
    for (const [f, d] of [[N('E1'), 0], [N('E2'), -6], [N('E2'), 7], [N('B1'), 3], [N('E3'), -4]]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + 3.3); }
    setTimeout(() => { try { vg.disconnect(); } catch (e) { /* gone */ } }, 4000);
  }
  riser(t, dur) {
    const H = this.layers.hits;
    this.a.burst(H, t, { dur, freq: 200, freq2: 5000, q: 1.5, gain: 0.3, attack: dur * 0.9, noise: 'pink' });
    this.a.tone(H, t, { type: 'sawtooth', f0: N('E3'), f1: N('E3') * 4, dur, gain: 0.06, attack: dur * 0.9 });
  }
  /** The reveal's sting: a dissonant string cluster over a hit. */
  sting(t) {
    const ctx = this.ctx, H = this.layers.hits, lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 2600; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    lp.connect(g); g.connect(H);
    for (const n of ['E4', 'F4', 'A#4', 'B4', 'E5']) for (const d of [-12, 12]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = N(n); o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + 2.5); }
    this.taiko(H, t, 0.9); this.subDrop(H, t);
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* gone */ } }, 3000);
  }
  clickTick(out, t, beat) { this.a.burst(out, t, { dur: 0.012, filter: 'highpass', freq: beat % 2 ? 2600 : 3400, gain: 0.35 }); this.a.burst(out, t, { dur: 0.03, freq: beat % 2 ? 900 : 1200, q: 6, gain: 0.15 }); }
  heartbeat(t) { const B = this.layers.beds; this.a.tone(B, t, { f0: 70, f1: 40, dur: 0.18, gain: 0.7 }); this.a.tone(B, t + 0.28, { f0: 60, f1: 36, dur: 0.22, gain: 0.5 }); }
  /** A cable creak in the shaft: a slow, rough, band-passed sweep. */
  creakSound(t) {
    const B = this.layers.beds, f = 300 + Math.random() * 500;
    this.a.burst(B, t, { dur: 0.6 + Math.random() * 0.8, freq: f, freq2: f * (0.7 + Math.random() * 0.6), q: 9, gain: 0.25, noise: 'brown', attack: 0.15 });
    this.a.tone(B, t, { type: 'sawtooth', f0: f * 0.25, f1: f * 0.22, dur: 0.5, gain: 0.03, attack: 0.1 });
  }
  /** The Overwatch beat: a low pulse in time with the rotor (about 5 blade passes a second, felt as a slow pulse). */
  overwatchBeat(t) { const o = this.overwatch; this.a.tone(this.layers.beds, t, { f0: 48, f1: 38, dur: 0.35, gain: o.beat % 4 === 0 ? 0.5 : 0.25 }); o.beat++; }

  tick(now) {
    if (!this.built) return;
    for (const k in this.sets) this.sets[k].tick(now);
    const ahead = now + 0.15;
    if (this.prog && this.nextBar <= ahead && !this.file) {
      if (this.prog.length > 1 || this.theme.chord !== this.prog[0]) { this.setPad(this.prog[this.progIdx % this.prog.length], this.mode === 'hwEnding' || this.mode === 'hwQuiet' ? 1.2 : 0.3); this.progIdx++; }
      this.nextBar = Math.max(this.nextBar, now) + this.barLen;
    }
    if (this.gala.on) while (this.gala.next < ahead) { this.galaBeat(Math.max(now, this.gala.next)); this.gala.next += 60 / M.GALA_BPM; }
    const th = this.theme;
    if (th.on && !this.file) {
      if (!th.next) th.next = now;
      const sixteenth = 60 / M.THEME_BPM / 4;
      while (th.next < ahead) { this.themeStep(Math.max(now, th.next)); th.next += sixteenth; }
    } else th.next = 0;
    if (this.clock.on) while (this.clock.next < ahead) { this.clickTick(this.layers.clock, Math.max(now, this.clock.next), this.clock.beat++); this.clock.next += 0.5; }
    if (this.heart.on) while (this.heart.next < ahead) { this.heartbeat(Math.max(now, this.heart.next)); this.heart.next += 60 / 72; }
    if (this.creak.on && this.creak.next < ahead) { this.creakSound(Math.max(now, this.creak.next)); this.creak.next += 2.5 + Math.random() * 4; }
    if (this.overwatch.on) while (this.overwatch.next < ahead) { this.overwatchBeat(Math.max(now, this.overwatch.next)); this.overwatch.next += 60 / M.THEME_BPM; }
  }
  dispose() {
    if (!this.built) return;
    this.allOff(0.05);
    for (const k of Object.keys(this.sets)) this.sets[k].dispose();
    this.sets = {}; this.scoring = false;
    if (this.hits) this.hits.release();
    const stopAll = () => {
      for (const o of [...this.droneOsc, ...this.padOsc.map((p) => p.o), ...this.choirOsc.map((c) => c.o), this.vib]) { try { o.stop(); } catch (e) { /* stopped */ } try { o.disconnect(); } catch (e) { /* gone */ } }
      try { this.out.disconnect(); } catch (e) { /* gone */ }
      if (this.galaSend) try { this.galaSend.disconnect(); } catch (e) { /* gone */ }
    };
    setTimeout(stopAll, 300);
    this.built = false;
  }
}
