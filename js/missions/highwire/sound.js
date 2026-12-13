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
  // ---------------------------------------------------------------- glass
  /** A round into laminated glass: a crack ping, 3 to 6 kHz, 30 ms. */
  hwGlassCrack(a, o, t, r) {
    const f = (3000 + Math.random() * 3000) * r;
    a.burst(o, t, { dur: 0.03, filter: 'bandpass', freq: f, q: 1.4, gain: 0.85 });
    a.tone(o, t, { type: 'sine', f0: f, f1: f * 0.94, dur: 0.03, gain: 0.22 });
  },
  /** Tempered glass bursting: 300 ms of high-passed noise, then tinkles scattered over a second. */
  hwGlassShatter(a, o, t, r) {
    a.burst(o, t, { dur: 0.3, filter: 'highpass', freq: 2200 * r, gain: 1.0 });
    for (let i = 0; i < 16; i++) a.tone(o, t + 0.03 + Math.random() * 0.97, { type: 'triangle', f0: 3000 + Math.random() * 5000, dur: 0.04 + Math.random() * 0.1, gain: 0.06 });
  },
  /** A blown curtain-wall pane coming down: a low crunch, then a cascade of falling glass thinning out over 2 s. */
  hwGlassCollapse(a, o, t, r) {
    a.burst(o, t, { dur: 0.25, filter: 'lowpass', freq: 600 * r, gain: 1.0, noise: 'brown' });
    a.tone(o, t, { f0: 90, f1: 40, dur: 0.35, gain: 0.6 });
    a.burst(o, t + 0.04, { dur: 0.4, filter: 'bandpass', freq: 1400, q: 0.8, gain: 0.6 });
    a.burst(o, t + 0.15, { dur: 1.8, filter: 'highpass', freq: 3000, gain: 0.4, attack: 0.1 });
    for (let i = 0; i < 26; i++) { const k = Math.random(); a.tone(o, t + 0.15 + k * k * 2, { type: 'triangle', f0: 2500 + Math.random() * 5500, dur: 0.04 + Math.random() * 0.1, gain: 0.07 * (1 - k * 0.6) }); }
  },
  // ---------------------------------------------------------------- the lobby and the cutscenes
  /** A boot on wet concrete: a soft scuff and a splash. */
  footWet(a, o, t, r) { a.burst(o, t, { dur: 0.06, filter: 'lowpass', freq: 700 * r, gain: 0.3, noise: 'brown' }); a.burst(o, t + 0.01, { dur: 0.12, filter: 'bandpass', freq: 3200 * r, q: 0.9, gain: 0.18, noise: 'pink' }); },
  /** A boot on dry sealed concrete (the hangar floor). */
  footConcrete(a, o, t, r) { a.burst(o, t, { dur: 0.05, filter: 'bandpass', freq: 1400 * r, q: 1.2, gain: 0.3 }); a.tone(o, t, { f0: 90, f1: 60, dur: 0.05, gain: 0.15 }); },
  /** A boot on marble (the Sky Lounge). */
  footMarble(a, o, t, r) { a.burst(o, t, { dur: 0.03, filter: 'highpass', freq: 2600 * r, gain: 0.28 }); a.pings(o, t, [1900 * r, 2700 * r], 0.08, 0.06); },
  /** The helicopter's sliding door running on its rail and latching. */
  hwDoorSlide(a, o, t) { a.burst(o, t, { dur: 0.9, filter: 'bandpass', freq: 600, freq2: 900, q: 1.4, gain: 0.45, attack: 0.05 }); a.burst(o, t + 0.85, { dur: 0.04, freq: 1600, q: 2, gain: 0.6 }); a.tone(o, t + 0.85, { f0: 160, f1: 90, dur: 0.12, gain: 0.3 }); },
  /** A gunshot fired into a ceiling indoors, with a ballroom tail. */
  hwCeilingShot(a, o, t) { a.burst(o, t, { dur: 0.1, filter: 'highpass', freq: 900, gain: 1.0 }); a.tone(o, t, { f0: 120, f1: 40, dur: 0.2, gain: 0.9 }); a.burst(o, t + 0.04, { dur: 1.6, filter: 'lowpass', freq: 1800, gain: 0.35, noise: 'pink', attack: 0.02 }); a.burst(o, t + 0.2, { dur: 0.5, filter: 'highpass', freq: 3000, gain: 0.12 }); },
  /** A crowd screaming (a burst of band-passed noise voices). */
  hwScreams(a, o, t) { for (let i = 0; i < 9; i++) { const f = 900 + Math.random() * 1600, d = 0.6 + Math.random() * 1.2; a.burst(o, t + Math.random() * 0.5, { dur: d, freq: f, freq2: f * (0.75 + Math.random() * 0.4), q: 6, gain: 0.12, noise: 'pink', attack: 0.06 }); } a.burst(o, t, { dur: 2.2, freq: 1200, q: 0.6, gain: 0.12, noise: 'pink', attack: 0.2 }); },
  /** Champagne glasses shattering on marble. */
  hwGlassTinkle(a, o, t) { for (let i = 0; i < 10; i++) a.tone(o, t + Math.random() * 1.2, { type: 'triangle', f0: 3500 + Math.random() * 4500, dur: 0.05 + Math.random() * 0.12, gain: 0.05 }); a.burst(o, t, { dur: 0.06, filter: 'highpass', freq: 5000, gain: 0.3 }); },
  /** Swing doors slammed open against their stops. */
  hwDoorBurst(a, o, t) { a.burst(o, t, { dur: 0.12, filter: 'lowpass', freq: 900, gain: 0.9, noise: 'brown' }); a.tone(o, t, { f0: 110, f1: 55, dur: 0.18, gain: 0.6 }); a.burst(o, t + 0.09, { dur: 0.08, filter: 'lowpass', freq: 1200, gain: 0.5, noise: 'brown' }); },
  /** A lightning strike on the tower's spire: a crack right overhead and the long roll. */
  hwStrike(a, o, t) { a.burst(o, t, { dur: 0.06, filter: 'highpass', freq: 1800, gain: 1.0 }); a.burst(o, t + 0.02, { dur: 3.5, filter: 'lowpass', freq: 300, gain: 1.0, noise: 'brown', attack: 0.05 }); a.tone(o, t, { f0: 55, f1: 26, dur: 2.6, gain: 0.7 }); },
  /** A magazine seated and slapped home. */
  hwMagIn(a, o, t) { a.burst(o, t, { dur: 0.03, freq: 2400, q: 3, gain: 0.5 }); a.burst(o, t + 0.07, { dur: 0.04, freq: 1500, q: 2, gain: 0.6 }); a.pings(o, t + 0.07, [880, 1320], 0.08, 0.08); },
  /** A scope's flip cap snapping open. */
  hwCapFlip(a, o, t) { a.burst(o, t, { dur: 0.02, freq: 3200, q: 4, gain: 0.45 }); a.pings(o, t, [2400], 0.05, 0.06); },
  /** A glove creaking as it tightens on a rope. */
  hwGloveRope(a, o, t) { a.burst(o, t, { dur: 0.35, freq: 700, freq2: 500, q: 5, gain: 0.25, noise: 'brown', attack: 0.08 }); },
  /** The hologram projector powering up. */
  // ---------------------------------------------------------------- the fast-rope
  /** The crew chief kicks the rope bag out of the door: a heavy flap and the rope whipping out and down. */
  hwRopeThrow(a, o, t) {
    a.burst(o, t, { dur: 0.08, filter: 'lowpass', freq: 500, gain: 0.7, noise: 'brown' });
    a.burst(o, t + 0.05, { dur: 0.9, filter: 'bandpass', freq: 900, freq2: 300, q: 0.8, gain: 0.45, noise: 'pink', attack: 0.04 });
    for (let i = 0; i < 3; i++) a.burst(o, t + 0.35 + i * 0.22, { dur: 0.05, filter: 'bandpass', freq: 1400 - i * 250, q: 1.5, gain: 0.3 - i * 0.07 });
  },
  /** Both ropes let go at the top: a whip of the rope falling and the coils slapping the wet deck. */
  hwRopeDrop(a, o, t) {
    a.burst(o, t, { dur: 0.7, filter: 'bandpass', freq: 1100, freq2: 400, q: 0.9, gain: 0.35, noise: 'pink', attack: 0.05 });
    for (let i = 0; i < 6; i++) a.burst(o, t + 0.75 + i * (0.08 + Math.random() * 0.06), { dur: 0.07, filter: 'lowpass', freq: 600 + Math.random() * 300, gain: 0.5 - i * 0.06, noise: 'brown' });
  },
  /** Boots on to the deck off the rope (opts.gain grows with the touchdown speed), knees and kit taking it. */
  hwRopeLand(a, o, t, r) {
    a.burst(o, t, { dur: 0.09, filter: 'lowpass', freq: 420 * r, gain: 0.9, noise: 'brown' });
    a.tone(o, t, { f0: 85, f1: 45, dur: 0.14, gain: 0.5 });
    a.burst(o, t + 0.02, { dur: 0.15, filter: 'bandpass', freq: 3000, q: 0.9, gain: 0.22, noise: 'pink' });
    a.pings(o, t + 0.06, [1250 * r, 1900 * r], 0.06, 0.08);
  },
  // ---------------------------------------------------------------- the facade rappel and the frame charges
  /** Carabiners and the descender knocking together: two or three bright clinks, a little apart. */
  hwCarabiner(a, o, t, r) {
    const n = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.035 + Math.random() * 0.05), f = (2100 + Math.random() * 900) * r;
      a.burst(o, tt, { dur: 0.012, filter: 'highpass', freq: 3500, gain: 0.45 });
      a.pings(o, tt, [f, f * 1.47, f * 2.31], 0.12 + Math.random() * 0.06, 0.16);
    }
  },
  /** A boot on the curtain wall: a dull thud through the laminated glass, a faint ring of the pane over it. */
  hwBootGlass(a, o, t, r) {
    a.burst(o, t, { dur: 0.07, filter: 'lowpass', freq: 380 * r, gain: 0.8, noise: 'brown' });
    a.tone(o, t, { f0: 105 * r, f1: 62 * r, dur: 0.11, gain: 0.45 });
    a.pings(o, t + 0.005, [690 * r, 1130 * r], 0.18, 0.05);
  },
  /** The frame charge's adhesive pressed on to the glass: a tacky slap and the tape tabs smoothed down. */
  hwChargeStick(a, o, t) {
    a.burst(o, t, { dur: 0.05, filter: 'lowpass', freq: 900, gain: 0.55, noise: 'brown' });
    a.burst(o, t + 0.04, { dur: 0.18, freq: 2400, freq2: 1500, q: 0.8, gain: 0.18, noise: 'pink', attack: 0.03 });
    a.pings(o, t + 0.01, [760], 0.1, 0.04);
  },
  /** The detonator armed: a switch click and two short rising beeps. */
  hwChargeArm(a, o, t) {
    a.burst(o, t, { dur: 0.015, freq: 2600, q: 3, gain: 0.5 });
    a.tone(o, t + 0.08, { type: 'square', f0: 2200, dur: 0.06, gain: 0.07 });
    a.tone(o, t + 0.18, { type: 'square', f0: 2900, dur: 0.09, gain: 0.08 });
  },
  /**
   * A frame charge firing: a sharp crack, louder and brighter than a flashbang (a very short high-passed snap on top
   * of the flashbang's body), the boom's low end, and the pane bursting in under it.
   */
  hwChargeCrack(a, o, t, r) {
    a.burst(o, t, { dur: 0.025, filter: 'highpass', freq: 2600 * r, gain: 1.6, noise: 'white' });
    a.burst(o, t, { dur: 0.3, filter: 'lowpass', freq: 5200, gain: 1.4 });
    a.tone(o, t, { f0: 82, f1: 30, dur: 0.7, gain: 1.15 });
    a.burst(o, t + 0.01, { dur: 1.4, filter: 'lowpass', freq: 520, gain: 0.6, noise: 'brown' });
    a.burst(o, t + 0.05, { dur: 0.5, filter: 'highpass', freq: 3800, gain: 0.45 });
  },
  // ---------------------------------------------------------------- falls and the helipad's safety net
  /**
   * A body going over the BMU gap (Gore additions: Falls): a cry that fades and pitches down as it drops away, two
   * detuned voices through a vowel band sliding down with it, and the breath over them.
   */
  hwFallScream(a, o, t) {
    const d = 2.8, vowel = a.ctx.createBiquadFilter();
    vowel.type = 'bandpass'; vowel.Q.value = 2.2;
    vowel.frequency.setValueAtTime(1100, t); vowel.frequency.exponentialRampToValueAtTime(360, t + d);
    vowel.connect(o);
    a.tone(vowel, t, { type: 'sawtooth', f0: 560, f1: 140, dur: d, gain: 0.55, attack: 0.06 });
    a.tone(vowel, t + 0.02, { type: 'sawtooth', f0: 572, f1: 137, dur: d * 0.92, gain: 0.3, attack: 0.06, detune: 14 });
    a.burst(o, t, { dur: d * 0.85, filter: 'bandpass', freq: 2400, freq2: 600, q: 4, gain: 0.12, noise: 'pink', attack: 0.05 });
  },
  /** Falling: the air tearing past your ears, rising for the second and a half you see. */
  hwFallRush(a, o, t) {
    a.burst(o, t, { dur: 1.75, filter: 'bandpass', freq: 280, freq2: 1700, q: 0.6, gain: 0.75, noise: 'pink', attack: 1.3 });
    a.burst(o, t, { dur: 1.75, filter: 'lowpass', freq: 180, freq2: 520, gain: 0.6, noise: 'brown', attack: 1.2 });
  },
  /** The helipad's safety net taking a body: a thump into the mesh, its straps creaking, the frame ringing. */
  hwNetCatch(a, o, t) {
    a.burst(o, t, { dur: 0.16, filter: 'lowpass', freq: 380, gain: 0.9, noise: 'brown' });
    a.tone(o, t, { f0: 90, f1: 50, dur: 0.2, gain: 0.45 });
    a.burst(o, t + 0.05, { dur: 0.5, freq: 520, freq2: 330, q: 6, gain: 0.28, noise: 'brown', attack: 0.06 });
    a.pings(o, t + 0.03, [610, 930, 1460], 0.25, 0.12);
  },
  hwHoloOn(a, o, t) { a.tone(o, t, { type: 'sine', f0: 220, f1: 880, dur: 0.6, gain: 0.12, attack: 0.2 }); a.burst(o, t, { dur: 0.5, filter: 'highpass', freq: 6000, gain: 0.08, attack: 0.2 }); },
  /** A hologram element lighting up. */
  hwHoloPing(a, o, t, r) { a.tone(o, t, { type: 'sine', f0: 1320 * r, dur: 0.18, gain: 0.08 }); a.tone(o, t + 0.05, { type: 'sine', f0: 1980 * r, dur: 0.14, gain: 0.05 }); },
  // ---------------------------------------------------------------- the MR-12 and the fight from the door
  /** A supersonic crack, the boom, and two echoes off the neighbouring towers (0.3 s and 0.7 s). */
  hwMR12(a, o, t, r) {
    a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 4200, gain: 0.9 });
    a.burst(o, t, { dur: 0.09, freq: 1100 * r, q: 0.9, gain: 1.0 });
    a.tone(o, t, { f0: 110, f1: 36, dur: 0.32, gain: 1.0 });
    a.burst(o, t + 0.01, { dur: 0.5, filter: 'lowpass', freq: 380, gain: 0.8, noise: 'brown' });
    for (const [d, g] of [[0.3, 0.32], [0.7, 0.18]]) {
      a.burst(o, t + d, { dur: 0.35, filter: 'lowpass', freq: 900, gain: g, noise: 'pink', attack: 0.01 });
      a.tone(o, t + d, { f0: 80, f1: 40, dur: 0.3, gain: g * 0.8, attack: 0.01 });
    }
  },
  /** The bolt worked: up, back, forward, down. */
  hwBolt(a, o, t) {
    a.burst(o, t, { dur: 0.03, filter: 'highpass', freq: 2600, gain: 0.35 });
    a.burst(o, t + 0.12, { dur: 0.08, freq: 1300, q: 1.6, gain: 0.3, freq2: 900 });
    a.pings(o, t + 0.22, [3400, 5200], 0.06, 0.05);
    a.burst(o, t + 0.38, { dur: 0.07, freq: 1100, q: 1.6, gain: 0.32, freq2: 1600 });
    a.burst(o, t + 0.5, { dur: 0.025, filter: 'highpass', freq: 2300, gain: 0.45 });
  },
  /** An AR-9 heard from a distance: a flat crack with little body. */
  hwAR9(a, o, t, r) { a.burst(o, t, { dur: 0.06, filter: 'highpass', freq: 1200 * r, gain: 0.8 }); a.tone(o, t, { f0: 120, f1: 50, dur: 0.1, gain: 0.45 }); a.burst(o, t, { dur: 0.18, filter: 'lowpass', freq: 600, gain: 0.35, noise: 'brown' }); },
  /** A round punching the Wraith's skin near the door: a sharp clank and a rattle. */
  hwHullHit(a, o, t, r) { a.burst(o, t, { dur: 0.025, filter: 'highpass', freq: 3000, gain: 0.8 }); a.pings(o, t, [820 * r, 1370 * r, 2290 * r], 0.22, 0.35); a.tone(o, t, { f0: 240, f1: 120, dur: 0.12, gain: 0.3 }); },
  /** A near miss: the snap of a round passing close. */
  hwSnap(a, o, t, r) { a.burst(o, t, { dur: 0.012, filter: 'highpass', freq: 5200 * r, gain: 0.7 }); a.burst(o, t + 0.006, { dur: 0.05, freq: 2400, q: 2.5, gain: 0.25, freq2: 1200 }); },
  /** The scope coming up to the eye. */
  hwScopeIn(a, o, t) { a.burst(o, t, { dur: 0.06, filter: 'lowpass', freq: 900, gain: 0.3, noise: 'brown' }); a.burst(o, t + 0.05, { dur: 0.02, filter: 'highpass', freq: 3000, gain: 0.15 }); },
  /** Breath held, and let go. */
  hwBreathIn(a, o, t) { a.burst(o, t, { dur: 0.45, freq: 900, freq2: 1500, q: 0.6, gain: 0.22, noise: 'pink', attack: 0.15 }); },
  hwBreathOut(a, o, t) { a.burst(o, t, { dur: 0.8, freq: 1300, freq2: 600, q: 0.6, gain: 0.26, noise: 'pink', attack: 0.05 }); a.burst(o, t + 0.9, { dur: 0.5, freq: 900, freq2: 1300, q: 0.6, gain: 0.14, noise: 'pink', attack: 0.2 }); },
  /** A sentry's radio: a squelch, a burst of garbled speech, a squelch. */
  // ---------------------------------------------------------------- the working floors (H10)
  /** The main breaker taking the strain under a gloved hand: a ratchet and the spring loading up. */
  hwBreakerStrain(a, o, t) {
    for (let i = 0; i < 5; i++) a.burst(o, t + i * 0.42, { dur: 0.03, filter: 'bandpass', freq: 1700 + i * 120, q: 3, gain: 0.35 });
    a.burst(o, t, { dur: 2.4, filter: 'bandpass', freq: 380, freq2: 620, q: 6, gain: 0.12, noise: 'brown', attack: 0.4 });
  },
  /** The breaker trips: a heavy clunk through the floor, the contactors' bang and an arc's crackle. */
  hwPowerCut(a, o, t) {
    a.burst(o, t, { dur: 0.09, filter: 'lowpass', freq: 700, gain: 1.0, noise: 'brown' });
    a.tone(o, t, { f0: 95, f1: 38, dur: 0.35, gain: 0.9 });
    a.pings(o, t + 0.01, [410, 655, 1210], 0.4, 0.2);
    a.burst(o, t + 0.02, { dur: 0.25, filter: 'highpass', freq: 3500, gain: 0.35 });
    for (let i = 0; i < 6; i++) a.burst(o, t + 0.05 + Math.random() * 0.3, { dur: 0.015, filter: 'highpass', freq: 4000, gain: 0.3 });
  },
  /** Everything on the floors spinning down: chillers, fans, the hum, falling to near silence over 3 s. */
  hwPowerDown(a, o, t) {
    a.tone(o, t, { type: 'sawtooth', f0: 420, f1: 38, dur: 3.2, gain: 0.08, attack: 0.02 });
    a.tone(o, t, { type: 'sine', f0: 100, f1: 30, dur: 2.6, gain: 0.25 });
    a.tone(o, t, { type: 'sine', f0: 50, f1: 18, dur: 2.8, gain: 0.3 });
    a.burst(o, t, { dur: 3.0, filter: 'lowpass', freq: 900, freq2: 80, gain: 0.4, noise: 'brown' });
  },
  /** The landing doors forced with a pry bar: steel grinding in its track, the rubber seals parting. */
  hwPry(a, o, t) {
    a.burst(o, t, { dur: 0.06, filter: 'bandpass', freq: 2400, q: 4, gain: 0.5 });
    a.burst(o, t + 0.05, { dur: 1.8, filter: 'bandpass', freq: 520, freq2: 860, q: 7, gain: 0.32, noise: 'brown', attack: 0.3 });
    a.burst(o, t + 0.2, { dur: 1.5, filter: 'bandpass', freq: 2100, freq2: 1500, q: 9, gain: 0.12, noise: 'pink', attack: 0.4 });
  },
  /** The leaves giving way and sliding apart, then the shaft's cold breath. */
  hwLiftDoor(a, o, t) {
    a.burst(o, t, { dur: 0.05, filter: 'lowpass', freq: 1200, gain: 0.7, noise: 'brown' });
    a.pings(o, t, [310, 780], 0.3, 0.12);
    a.burst(o, t + 0.04, { dur: 0.7, filter: 'bandpass', freq: 1300, freq2: 900, q: 3, gain: 0.3, attack: 0.03 });
    a.burst(o, t + 0.3, { dur: 2.0, filter: 'lowpass', freq: 260, gain: 0.5, noise: 'brown', attack: 0.4 });
  },
  /** A heavy desk drawer running out on its slides. */
  hwDrawer(a, o, t) { a.burst(o, t, { dur: 0.35, filter: 'bandpass', freq: 700, freq2: 520, q: 2.5, gain: 0.35, noise: 'pink', attack: 0.02 }); a.burst(o, t + 0.34, { dur: 0.04, filter: 'lowpass', freq: 900, gain: 0.5, noise: 'brown' }); },
  /** A plastic card lifted out and pocketed. */
  hwCard(a, o, t) { a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 4200, gain: 0.35 }); a.burst(o, t + 0.25, { dur: 0.15, filter: 'bandpass', freq: 1800, q: 1.2, gain: 0.25, noise: 'pink' }); },
  /** A door charge on the lift doors: the crack, the leaves torn off their hangers, the boom up and down the shaft. */
  hwDoorBlast(a, o, t) {
    a.burst(o, t, { dur: 0.08, filter: 'highpass', freq: 1500, gain: 1.0 });
    a.burst(o, t, { dur: 0.6, filter: 'lowpass', freq: 500, gain: 1.0, noise: 'brown' });
    a.tone(o, t, { f0: 70, f1: 28, dur: 0.9, gain: 1.0 });
    a.pings(o, t + 0.05, [260, 410, 735], 0.9, 0.25);
    for (let i = 0; i < 4; i++) a.burst(o, t + 0.35 + i * 0.38, { dur: 0.5, filter: 'lowpass', freq: 220 - i * 30, gain: 0.45 * (1 - i * 0.2), noise: 'brown', attack: 0.04 });
  },
  hwSentryRadio(a, o, t) {
    a.burst(o, t, { dur: 0.08, filter: 'bandpass', freq: 2200, q: 2, gain: 0.5 });
    for (let i = 0; i < 6; i++) a.burst(o, t + 0.12 + i * 0.11, { dur: 0.09, filter: 'bandpass', freq: 700 + Math.random() * 900, q: 4, gain: 0.35 });
    a.burst(o, t + 0.85, { dur: 0.12, filter: 'bandpass', freq: 2500, q: 2, gain: 0.45 });
  },
  // ---------------------------------------------------------------- the fight inside
  /** The Heavy's K-60: a deeper, heavier crack than the AR-9, with more body. */
  hwK60(a, o, t, r) {
    a.burst(o, t, { dur: 0.07, filter: 'highpass', freq: 900 * r, gain: 0.85 });
    a.tone(o, t, { f0: 95, f1: 38, dur: 0.13, gain: 0.6 });
    a.burst(o, t, { dur: 0.24, filter: 'lowpass', freq: 480, gain: 0.45, noise: 'brown' });
  },
  /** A frag going off indoors: the crack, the low thump, the room ringing, fragments rattling off the walls. */
  hwFrag(a, o, t) {
    a.burst(o, t, { dur: 0.09, filter: 'highpass', freq: 1300, gain: 1.0 });
    a.burst(o, t, { dur: 0.9, filter: 'lowpass', freq: 650, gain: 1.1, noise: 'brown' });
    a.tone(o, t, { f0: 62, f1: 24, dur: 0.85, gain: 1.0 });
    a.burst(o, t + 0.03, { dur: 1.6, filter: 'lowpass', freq: 260, gain: 0.55, noise: 'brown', attack: 0.06 });
    for (let i = 0; i < 12; i++) a.burst(o, t + 0.05 + Math.random() * 0.5, { dur: 0.02, filter: 'bandpass', freq: 2200 + Math.random() * 3800, q: 3, gain: 0.18 });
  },
  /** A grenade's body clinking off a hard floor. */
  hwFragBounce(a, o, t, r) { a.pings(o, t, [1450 * r, 2380 * r, 3310 * r], 0.12, 0.22); a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 2600, gain: 0.35 }); },
  /** Side-cutters through a tripwire: a click, the wire's tension let go as a thin twang. */
  hwWireSnip(a, o, t) { a.burst(o, t, { dur: 0.015, filter: 'highpass', freq: 4200, gain: 0.5 }); a.tone(o, t + 0.01, { type: 'triangle', f0: 1650, f1: 820, dur: 0.22, gain: 0.08 }); },
  /** The drill winding down when it is stopped: the whine falling away, a last grind, the clunk of the feed. */
  hwDrillStop(a, o, t) {
    a.tone(o, t, { type: 'sawtooth', f0: 2400, f1: 180, dur: 1.4, gain: 0.12 });
    a.burst(o, t, { dur: 0.6, filter: 'bandpass', freq: 900, freq2: 220, q: 1.5, gain: 0.35, noise: 'brown' });
    a.burst(o, t + 1.3, { dur: 0.06, filter: 'lowpass', freq: 800, gain: 0.5, noise: 'brown' });
    a.tone(o, t + 1.3, { f0: 140, f1: 80, dur: 0.12, gain: 0.3 });
  },
  /** The drill timer: one dry tick a second in the last minute. */
  hwDrillTick(a, o, t) { a.tone(o, t, { type: 'square', f0: 1850, dur: 0.025, gain: 0.07 }); },
  // ---------------------------------------------------------------- the finale and the crash
  /** The Corsair's turbines surging for lift-off: the whine climbing, the blade slap thickening. */
  hwRotorSurge(a, o, t) {
    a.tone(o, t, { type: 'sine', f0: 900, f1: 1900, dur: 2.2, gain: 0.07, attack: 0.4 });
    a.burst(o, t, { dur: 2.4, filter: 'lowpass', freq: 260, freq2: 420, gain: 0.55, noise: 'brown', attack: 0.6 });
  },
  /** The tail rotor failing: the burst, a grinding shriek, a 60 Hz sawtooth judder and the cockpit's warning beeps. */
  hwTailFail(a, o, t) {
    a.burst(o, t, { dur: 0.08, filter: 'highpass', freq: 1800, gain: 0.9 });
    a.pings(o, t + 0.02, [820, 1310, 2140], 0.5, 0.2);
    a.burst(o, t + 0.05, { dur: 2.4, filter: 'bandpass', freq: 1400, freq2: 500, q: 2.5, gain: 0.45, noise: 'pink', attack: 0.05 });
    a.tone(o, t, { type: 'sawtooth', f0: 60, f1: 46, dur: 2.5, gain: 0.25, attack: 0.05 });
    for (let i = 0; i < 6; i++) a.tone(o, t + 0.2 + i * 0.38, { type: 'square', f0: 1000, dur: 0.18, gain: 0.06 });
  },
  /** The Corsair hitting the pad: the crunch, the blades shattering, the fuel going up in a rolling whoomph. */
  hwCrash(a, o, t) {
    a.burst(o, t, { dur: 0.12, filter: 'highpass', freq: 900, gain: 1.0 });
    a.burst(o, t, { dur: 1.2, filter: 'lowpass', freq: 520, gain: 1.2, noise: 'brown' });
    a.tone(o, t, { f0: 55, f1: 22, dur: 1.4, gain: 1.0 });
    a.pings(o, t + 0.04, [380, 610, 990, 1570], 0.9, 0.3);
    for (let i = 0; i < 10; i++) a.burst(o, t + 0.05 + Math.random() * 0.6, { dur: 0.03, filter: 'bandpass', freq: 1500 + Math.random() * 3500, q: 3, gain: 0.25 });
    a.burst(o, t + 0.15, { dur: 2.6, filter: 'lowpass', freq: 180, freq2: 900, gain: 0.9, noise: 'brown', attack: 0.25 });
  },
  /** Silas Rook dragging himself out of the wreck: a low, wet, breath-through-teeth groan. */
  hwRookGroan(a, o, t) {
    const v = a.ctx.createBiquadFilter();
    v.type = 'bandpass'; v.Q.value = 3; v.frequency.setValueAtTime(420, t); v.frequency.linearRampToValueAtTime(300, t + 1.2);
    v.connect(o);
    a.tone(v, t, { type: 'sawtooth', f0: 105, f1: 82, dur: 1.2, gain: 0.5, attack: 0.15 });
    a.burst(o, t, { dur: 1.1, filter: 'bandpass', freq: 1200, q: 1.2, gain: 0.08, noise: 'pink', attack: 0.2 });
  },
  /** A security camera's feed dying: a hiss of white noise and the line tone. */
  hwStatic(a, o, t, r, opts) {
    const d = opts.dur || 0.6;
    a.burst(o, t, { dur: d, filter: 'highpass', freq: 1800, gain: 0.45, noise: 'white' });
    a.tone(o, t, { type: 'square', f0: 15625 / 4, dur: d * 0.8, gain: 0.015 });
  }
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
  /** The burning wreck: a low roar of flame and the crackle of fuel and paint. Positioned at the wreck. */
  hwFire: {
    level: 0.75, spatial: true, ref: 10, tc: 0.4,
    build(a, L) {
      chain(a, L, 'brown', [['lowpass', 320]], 1.2);
      chain(a, L, 'pink', [['bandpass', 900, 0.8]], 0.18);
    },
    tick(a, L, now) {
      if (L.gain > 0.05 && Math.random() < 0.6) {
        const g = a.ctx.createGain(); g.gain.value = L.gain * 0.3; g.connect(L.out);
        a.burst(g, now + Math.random() * 0.05, { dur: 0.008 + Math.random() * 0.02, filter: 'bandpass', freq: 1200 + Math.random() * 3500, q: 2, gain: 0.6 });
        setTimeout(() => g.disconnect(), 300);
      }
    }
  },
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
  /** The gloves on the braid as you slide: a dry rush that rises with speed and grinds when you brake. */
  hwRopeSlide: {
    level: 0.6, tc: 0.06, bus: 'sfx',
    build(a, L) {
      L.rush = chain(a, L, 'pink', [['bandpass', 900, 0.8]], 0.0);
      L.grind = chain(a, L, 'brown', [['bandpass', 380, 2.5]], 0.0);
    },
    set(a, L, p) {
      const v = Math.min(1, (p.speed || 0) / 10), b = Math.min(1, p.brake || 0), t = a.now;
      setP(L.rush.g.gain, v * 0.5, t, 0.05);
      setP(L.rush.last.frequency, 600 + v * 1600, t, 0.08);
      setP(L.grind.g.gain, v * b * 1.4, t, 0.05);
      setP(L.grind.last.frequency, 260 + b * 300 + v * 200, t, 0.08);
    }
  },
  /** The rappel rope creaking over the parapet's edge under load (params load 0..1): a slow, stretched groan. */
  hwRopeCreak: {
    level: 0.4, tc: 0.15, bus: 'sfx',
    build(a, L) {
      L.groan = chain(a, L, 'brown', [['bandpass', 230, 9]], 0.0);
      L.fibre = chain(a, L, 'pink', [['bandpass', 1450, 6]], 0.0);
      L.lfo = a.ctx.createOscillator(); L.lfo.frequency.value = 0.7; const d = a.ctx.createGain(); d.gain.value = 60;
      L.lfo.connect(d); d.connect(L.groan.last.frequency); L.lfo.start(); L.nodes.push(L.lfo);
    },
    set(a, L, p) {
      const k = Math.min(1, p.load || 0), t = a.now;
      setP(L.groan.g.gain, k * 1.6, t, 0.12);
      setP(L.fibre.g.gain, k * k * 0.5, t, 0.12);
      setP(L.groan.last.frequency, 190 + k * 90, t, 0.3);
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
  /** Wind at the parapet: bandpassed noise round 800 Hz, and a whistle that rises with each gust (params gust 0..1). */
  hwEdgeWind: {
    level: 0.55, tc: 0.25,
    build(a, L) {
      L.band = chain(a, L, 'pink', [['bandpass', 800, 1.2]], 0.6);
      L.whistle = chain(a, L, 'white', [['bandpass', 820, 18]], 0.0);
    },
    set(a, L, p) {
      const g = Math.min(1, p.gust || 0), t = a.now;
      setP(L.band.g.gain, 0.4 + g * 0.5, t, 0.2);
      setP(L.band.last.frequency, 760 + g * 160, t, 0.3);
      setP(L.whistle.g.gain, g * 2.5, t, 0.25);
      setP(L.whistle.last.frequency, 800 + g * 180, t, 0.3);
    }
  },
  /** The storm through an open pane: a low roar, a rush and a whistle across the frame that rises with each gust (params gust 0..1). */
  hwPaneRoar: {
    level: 0.8, tc: 0.3,
    build(a, L) {
      L.roar = chain(a, L, 'brown', [['lowpass', 480]], 1.3);
      L.rush = chain(a, L, 'pink', [['bandpass', 1100, 0.6]], 0.3);
      L.whistle = chain(a, L, 'white', [['bandpass', 1350, 22]], 0.0);
      L.lfo = a.ctx.createOscillator(); L.lfo.frequency.value = 0.33; const d = a.ctx.createGain(); d.gain.value = 140;
      L.lfo.connect(d); d.connect(L.roar.last.frequency); L.lfo.start(); L.nodes.push(L.lfo);
    },
    set(a, L, p) {
      const g = Math.min(1, p.gust || 0), t = a.now;
      setP(L.rush.g.gain, 0.25 + g * 0.35, t, 0.2);
      setP(L.whistle.g.gain, g * 2.2, t, 0.25);
      setP(L.whistle.last.frequency, 1250 + g * 260, t, 0.3);
    }
  },
  /**
   * The plant room (params power 1 running .. 0 cut): brown noise, the 50 and 100 Hz hum and the steam vents' hiss.
   * With the mains off the machinery winds down and only the vents' last hiss is left.
   */
  hwPlantRoom: {
    level: 0.7, tc: 0.5,
    build(a, L) {
      L.room = chain(a, L, 'brown', [['lowpass', 420]], 1.1);
      L.hum50 = osc(a, L, 'sine', 50, 0.18); L.hum100 = osc(a, L, 'sine', 100, 0.09); L.hum150 = osc(a, L, 'triangle', 150, 0.015);
      L.hiss = chain(a, L, 'white', [['highpass', 3800], ['lowpass', 9000]], 0.16);
    },
    set(a, L, p) {
      const on = p.power === undefined ? 1 : p.power, t = a.now;
      setP(L.room.g.gain, 0.15 + 0.95 * on, t, 1.2);
      setP(L.hum50.g.gain, 0.18 * on, t, 1.2); setP(L.hum100.g.gain, 0.09 * on, t, 1.0); setP(L.hum150.g.gain, 0.015 * on, t, 0.8);
      setP(L.hum50.o.frequency, 35 + 15 * on, t, 1.4); setP(L.hum100.o.frequency, 70 + 30 * on, t, 1.4);
      setP(L.hiss.g.gain, 0.04 + 0.12 * on, t, 2.0);
    }
  },
  /** The server hall: fans as lowpassed white noise and a faint whine (on the racks' own supply: the cut leaves them). */
  hwServers: {
    level: 0.5, tc: 0.6,
    build(a, L) {
      chain(a, L, 'white', [['lowpass', 1600], ['highpass', 120]], 0.5);
      L.fan = osc(a, L, 'sine', 240, 0.015); L.fan2 = osc(a, L, 'sine', 487, 0.006);
    }
  },
  /**
   * The vault drill: a 2.4 kHz modulated sawtooth and its grinding noise (positioned at the bit; it runs on its
   * own generator, so the power cut leaves it). p.load 0..1 roughens the grind; p.jam drops the whine as it binds.
   */
  hwDrill: {
    level: 0.6, spatial: true, ref: 4, tc: 0.15,
    build(a, L) {
      L.saw = osc(a, L, 'sawtooth', 2400, 0.0);
      L.bp = a.ctx.createBiquadFilter(); L.bp.type = 'bandpass'; L.bp.frequency.value = 2400; L.bp.Q.value = 2;
      L.saw.g.disconnect(); L.saw.g.connect(L.bp); L.bp.connect(L.out); L.nodes.push(L.bp);
      L.saw.g.gain.value = 0.22;
      // the whine wavers: a 7 Hz wobble of 60 Hz on the saw
      L.lfo = a.ctx.createOscillator(); L.lfo.frequency.value = 7; const d = a.ctx.createGain(); d.gain.value = 60;
      L.lfo.connect(d); d.connect(L.saw.o.frequency); L.lfo.start(); L.nodes.push(L.lfo, d);
      L.grind = chain(a, L, 'brown', [['bandpass', 520, 1.1], ['peaking', 1800, 2]], 0.9);
      L.chatter = chain(a, L, 'white', [['bandpass', 3800, 3]], 0.08);
      // grinding comes in surges as the bit bites
      L.lfo2 = a.ctx.createOscillator(); L.lfo2.frequency.value = 1.7; const d2 = a.ctx.createGain(); d2.gain.value = 0.35;
      L.lfo2.connect(d2); d2.connect(L.grind.g.gain); L.lfo2.start(); L.nodes.push(L.lfo2, d2);
    },
    set(a, L, p) {
      const t = a.now, jam = p.jam ? 1 : 0;
      setP(L.saw.o.frequency, 2400 * (1 - 0.35 * jam), t, 0.3);
      setP(L.bp.frequency, 2400 * (1 - 0.35 * jam), t, 0.3);
      setP(L.chatter.g.gain, 0.08 + 0.12 * (p.load || 0), t, 0.3);
    }
  },
  /** The lift shaft: a low howling draught up the shaft, cable creaks, and every sound coming back off 80 m of concrete. */
  hwShaftAir: {
    level: 0.8, tc: 0.5,
    build(a, L) {
      L.howl = chain(a, L, 'brown', [['bandpass', 160, 1.5], ['lowpass', 500]], 1.4);
      L.whistle = chain(a, L, 'pink', [['bandpass', 640, 12]], 0.1);
      L.lfo = a.ctx.createOscillator(); L.lfo.frequency.value = 0.13; const d = a.ctx.createGain(); d.gain.value = 70;
      L.lfo.connect(d); d.connect(L.howl.last.frequency); L.lfo.start(); L.nodes.push(L.lfo);
      // the echo: about 3 s of repeats
      L.dl = a.ctx.createDelay(1.0); L.dl.delayTime.value = 0.37;
      L.fb = a.ctx.createGain(); L.fb.gain.value = 0.45;
      L.dl.connect(L.fb); L.fb.connect(L.dl); L.dl.connect(L.out); L.nodes.push(L.dl, L.fb);
      L.next = 0;
    },
    set(a, L, p) { setP(L.whistle.g.gain, 0.04 + 0.1 * (p.depth || 0), a.now, 0.6); },
    tick(a, L, now) {   // the cables creaking now and then, echoing down the shaft
      if (L.gain < 0.05 || now < L.next) return;
      L.next = now + 1.2 + Math.random() * 2.8;
      const g = a.ctx.createGain(); g.gain.value = L.gain * 0.5; g.connect(L.out); g.connect(L.dl);
      const f = 180 + Math.random() * 260;
      a.burst(g, now, { dur: 0.5 + Math.random() * 0.7, filter: 'bandpass', freq: f, freq2: f * (0.8 + Math.random() * 0.4), q: 14, gain: 0.7, noise: 'brown', attack: 0.15 });
      setTimeout(() => g.disconnect(), 6000);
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
