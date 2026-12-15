// All sound: procedural Web Audio effects, ambience loops, the score, and voice lines with subtitles.
// The score is the rendered orchestral one (audio/music, see score.js) when it is there, otherwise procedural; voice
// lines come from the voice pack (audio/voice/manifest.json), otherwise speechSynthesis.
// Buses: SFX, Ambience, Music (ducked under speech), Voice -> master -> muffle/slow-mo lowpass -> compressor -> output.
import { G } from './state.js';
import { CONFIG } from './config.js';
import { loadScoreMeta, warmScore, hasSet, StemSet, Hits, mixAt } from './score.js';

const A = CONFIG.audio;
const VOICES = A.VOICES;

// ---------------------------------------------------------------- Voice script: lineId -> [speaker, delivery note, text]
export const LINES = {
  // Briefing
  brief_atc_01: ['atc', 'Radio. Calm, professional, a little concerned. Repeats into silence.', 'Aurora nine-one-seven, London Control, how do you read?'],
  brief_atc_02: ['atc', 'Radio. Firmer, no answer expected.', 'Aurora nine-one-seven, London Control. Squawk ident.'],
  brief_voss_01: ['voss', 'Calm and cold, very close to the pilot. No hurry at all.', 'Down to ten thousand. Slowly.'],
  brief_mercer_01: ['mercer', 'Low, commanding, quiet. The room goes silent.', 'Listen up.'],
  brief_mercer_02: ['mercer', 'Measured. Lets it land.', 'Two hundred and fourteen people are on that aircraft. Families. Crew. People who just want to get home.'],
  brief_mercer_03_6: ['mercer', 'Matter-of-fact threat assessment.', 'Six hostiles, armed. Their leader is holding the cockpit.'],
  brief_mercer_03_8: ['mercer', 'Matter-of-fact threat assessment.', 'Eight hostiles, armed. Their leader is holding the cockpit.'],
  brief_mercer_03_10: ['mercer', 'Matter-of-fact threat assessment.', 'Ten hostiles, armed. Their leader is holding the cockpit.'],
  brief_mercer_04: ['mercer', 'Points at the hologram. Slight edge.', "They've forced her down to ten thousand feet and one-six-five knots. That's our window."],
  brief_mercer_storm: ['mercer', 'Dry, a hint of grim humour.', "And there's a storm cell over the target. Expect a rough ride."],
  brief_mercer_05: ['mercer', 'Walking the plan through, confident.', 'We go out the back, fall into her flight path, and put a hook in her spine as she passes under us.'],
  brief_mercer_06: ['mercer', 'Hard emphasis on the last three words.', "Reel in. Stay low. The wind up there will try to throw you off. Don't let it."],
  brief_overlord_01: ['overlord', 'Radio. Crisp controller voice.', 'Viper, Overlord. Time on target, two minutes.'],
  brief_mercer_07: ['mercer', 'Lower, conspiratorial.', 'Service hatch, aft crown. Quiet as you can, for as long as you can.'],
  brief_mercer_08: ['mercer', 'Slow and serious.', 'Every round you fire has a passenger behind it. Make every shot count.'],
  brief_mercer_09: ['mercer', 'Fist on the table on the second "Nobody".', 'Nobody gets left on that roof. Nobody.'],
  brief_mercer_10: ['mercer', 'Quiet pride, then steel.', "Viper. Let's bring them home."],
  brief_mercer_cs_1: ['mercer', 'Calls the callsign while looking at the player.', 'Viper One.'],
  brief_mercer_cs_2: ['mercer', 'Calls the callsign while looking at the player.', 'Viper Two.'],
  brief_mercer_cs_3: ['mercer', 'Calls the callsign while looking at the player.', 'Viper Three.'],
  brief_mercer_cs_4: ['mercer', 'Calls the callsign while looking at the player.', 'Viper Four.'],
  brief_squad_01: ['squad', 'Whole squad together, loud and short.', 'Hooah!'],
  // Ramp
  ramp_mercer_01: ['mercer', 'Shouted over hydraulics.', 'Ramp coming down!'],
  ramp_mercer_02: ['mercer', 'Shouted over the wind.', 'Red light!'],
  ramp_mercer_03: ['mercer', 'Full-throated, the big moment.', 'GREEN LIGHT! GO, GO, GO!'],
  ramp_mercer_push: ['mercer', 'Exasperated, shoving someone out.', 'Out you go!'],
  ramp_overlord_01: ['overlord', 'Radio. Crisp.', 'Viper, Overlord. Aurora 917 is holding ten thousand feet, one-six-five knots. You are cleared to jump.'],
  // Freefall, grapple, tow
  ff_mercer_01: ['mercer', 'Radio. Coaching.', 'Arch! Let the wind carry you back to her.'],
  ff_mercer_low: ['mercer', 'Radio. Urgent.', 'Too low! Belly to the wind!'],
  ff_overlord_01: ['overlord', 'Radio.', 'Viper, Aurora 917 passing beneath you now.'],
  gr_mercer_hit: ['mercer', 'Radio. Quick.', "Hook's in! Brace for the snatch!"],
  gr_mercer_miss: ['mercer', 'Radio.', 'Missed! Reel it back and go again.'],
  tow_mercer_engine: ['mercer', 'Radio. Sharp warning.', 'Stay off those engines!'],
  tow_mercer_fin: ['mercer', 'Radio. Sharp warning.', 'Watch the tail!'],
  tow_mercer_vortex: ['mercer', 'Radio.', 'Wingtip vortex! Get clear!'],
  tow_mercer_clean: ['mercer', 'Radio. Approving.', 'Clean catch. Textbook.'],
  tow_mercer_rough: ['mercer', 'Radio.', "Rough, but you're on. Hold on."],
  tow_mercer_slip: ['mercer', 'Radio. Urgent.', "Anchor's slipping! Re-hook!"],
  tow_mercer_cut: ['mercer', 'Radio. Urgent.', "Line's cut! Pull your reserve!"],
  // Roof
  roof_mercer_01: ['mercer', 'Radio. Firm.', 'Stay flat. Stand up and that wind takes you.'],
  roof_mercer_gust: ['mercer', 'Radio. Short.', 'Gust! Hold your grip!'],
  roof_mercer_peek: ['mercer', 'Radio.', 'Window check. Tag what you see.'],
  roof_mercer_hatch: ['mercer', 'Radio.', 'Hatch is yours. Get it open.'],
  roof_mercer_anchor: ['mercer', 'Radio.', "Anchor line's up. Clip in."],
  roof_mercer_reserve: ['mercer', 'Radio. Clipped.', "Reserve's out. You're out until the next checkpoint."],
  hatch_mercer_01: ['mercer', 'Radio. Calm.', 'Override running. Hold steady.'],
  hatch_mercer_02: ['mercer', 'Radio. Whispered.', "We're in. Quiet now."],
  // Mission radio
  overlord_hurry: ['overlord', 'Radio. Tense.', "Viper, be advised, they're getting nervous up front. Move."],
  overlord_alarm: ['overlord', 'Radio. Urgent.', "Viper, they know you're aboard. Clock's on six minutes."],
  overlord_time_3: ['overlord', 'Radio.', 'Three minutes, Viper.'],
  overlord_time_1: ['overlord', 'Radio. Urgent.', 'One minute! Get into that cockpit!'],
  overlord_hull: ['overlord', 'Radio. Grim.', 'Viper, hull integrity critical. Aurora is putting down. Mission is over.'],
  overlord_fail_time: ['overlord', 'Radio. Grim.', "Time's up. Aurora is turning south. Mission failed."],
  mercer_civilian: ['mercer', 'Radio. Angry.', 'Check your fire! Civilians!'],
  mercer_civfail: ['mercer', 'Radio. Bitter.', 'Too many civilians hit. Abort, abort.'],
  mercer_zone_clear: ['mercer', 'Radio. Approving.', 'Zone clear. Push forward.'],
  mercer_good: ['mercer', 'Radio. Brief praise.', 'Good shooting.'],
  mercer_alarm: ['mercer', 'Radio. Urgent.', "That's the alarm. Go loud, go fast."],
  mercer_down: ['mercer', 'Radio. Urgent.', "Viper's down! Get to them!"],
  mercer_allout: ['mercer', 'Radio. Heavy.', "We've lost the squad. Mission failed."],
  mercer_door: ['mercer', 'Radio.', "Door's coming down. Hold the galley."],
  mercer_sync: ['mercer', 'Radio. Counting the breach.', 'Sync breach on my mark. Three, two, one. Breach!'],
  mercer_dive: ['mercer', 'Radio. Shouting.', "She's diving! Take the right seat and pull!"],
  mercer_pull: ['mercer', 'Radio. Shouting.', 'Pull up! Wings level!'],
  mercer_recovered: ['mercer', 'Radio. Exhaling.', "That's it. Level. Level. Well done."],
  mercer_dive_fail: ['mercer', 'Radio. Quiet.', "We've lost her."],
  debrief_mercer_01: ['mercer', 'Radio. Warm, tired, proud.', 'Good work, Viper. Every one of them is going home.'],
  debrief_overlord_01: ['overlord', 'Radio.', 'Aurora 917, Overlord. Your escort is on the wing. Welcome home.'],
  debrief_pilot_01: ['pilot', 'Radio. Shaken but steady.', 'Overlord, Aurora 917. I have control. Thank you. All of you.'],
  // Voss
  voss_checkin: ['voss', 'Radio. Bored menace.', 'Check in.'],
  voss_report: ['voss', 'Radio. Colder.', 'Report. Now.'],
  voss_alarm: ['voss', 'Cabin PA. Icy.', 'You should not have come. Six minutes, and this aircraft goes into the sea.'],
  voss_cockpit: ['voss', 'Through the door. Calm.', 'Come in and the captain dies first.'],
  voss_hostage: ['voss', 'Shouting.', "Back off! I'll do it!"],
  voss_down: ['voss', 'A breath.', 'No... no.'],
  // Hijackers
  hj_who: ['hijacker', 'Suspicious, half to himself.', "Who's there?"],
  hj_checkback: ['hijacker', 'Calling to a mate.', 'Check the back!'],
  hj_hear: ['hijacker', 'Uneasy.', 'What was that?'],
  hj_contact: ['hijacker', 'Panicked shout.', "They're here!"],
  hj_alarm: ['hijacker', 'Shouting.', "We've got company!"],
  hj_cover: ['hijacker', 'Shouting.', 'Cover me!'],
  hj_reload: ['hijacker', 'Shouting.', 'Reloading!'],
  hj_body: ['hijacker', 'Alarmed.', 'Man down! We have a man down!'],
  hj_flash: ['hijacker', 'In pain, disoriented.', 'My eyes!'],
  hj_wounded: ['hijacker', 'Through gritted teeth.', "I'm hit!"],
  hj_surrender: ['hijacker', 'Terrified.', "Don't shoot! Don't shoot!"],
  hj_hostage: ['hijacker', 'Desperate.', 'Stay back or she dies!'],
  hj_checkin_01: ['hijacker', 'Radio. Bored.', 'Aft galley, all quiet.'],
  hj_checkin_02: ['hijacker', 'Radio. Bored.', 'Economy secure.'],
  hj_checkin_03: ['hijacker', 'Radio.', 'Nothing here, boss.'],
  // Passengers, crew
  pax_help: ['passenger', 'Frightened, pleading.', 'Help us!'],
  pax_please: ['passenger', 'Frightened.', "Please, don't hurt us!"],
  pax_thanks: ['passenger', 'Relieved, tearful.', 'Thank you! Oh, thank you!'],
  att_freed: ['attendant', 'Whispered, shaking.', 'Thank God. Who are you?'],
  att_intel_01: ['attendant', 'Whispered, quick.', "Two of them in the next cabin. One's watching the galley."],
  att_intel_02: ['attendant', 'Whispered.', "Their leader's in the cockpit. The captain's still alive."],
  pilot_shield: ['pilot', 'Strained.', 'Please. Just do what he says.'],
  pilot_freed: ['pilot', 'Steadying.', 'I have control. I have control.'],
  gpws_pullup: ['gpws', 'Synthetic cockpit warning.', 'Pull up. Pull up.'],
  gpws_sinkrate: ['gpws', 'Synthetic cockpit warning.', 'Sink rate.'],
  gpws_bank: ['gpws', 'Synthetic cockpit warning.', 'Bank angle. Bank angle.'],
  // Squad callouts and commands
  sq_contact: ['squad', 'Sharp.', 'Contact!'],
  sq_hostile_down: ['squad', 'Clipped.', 'Hostile down.'],
  sq_stacked: ['squad', 'Quiet.', 'Stacked up.'],
  sq_breaching: ['squad', 'Loud.', 'Breaching now!'],
  sq_stack: ['squad', 'Quiet command.', 'Stack up!'],
  sq_go: ['squad', 'Loud.', 'Go, go, go!'],
  sq_hold: ['squad', 'Calm.', 'Hold position.'],
  sq_medic: ['squad', 'Strained.', 'Need a medic!'],
  sq_follow: ['squad', 'Calm.', 'Follow me.'],
  sq_reloading: ['squad', 'Quick.', 'Reloading!'],
  sq_flash: ['squad', 'Loud.', 'Flashbang out!'],
  sq_clear: ['squad', 'Clipped.', 'Clear!'],
  sq_getdown: ['squad', 'Commanding shout.', 'Get down! Everybody down!'],
  sq_dropit: ['squad', 'Commanding shout.', 'Drop it! Drop the weapon!'],
  sq_calm: ['squad', 'Firm, reassuring.', "Stay calm. Stay in your seats. We're here to help."],
  sq_spoof: ['squad', 'Radio. Imitating a bored hijacker.', 'All quiet.'],
  sq_hooked: ['squad', 'Radio. Breathless.', 'Hooked in!'],
  sq_onroof: ['squad', 'Radio.', 'On the roof.'],
  sq_hatch: ['squad', 'Radio.', 'At the hatch.']
};
export const COMMS_LINES = { stack: 'sq_stack', breach: 'sq_breaching', go: 'sq_go', hold: 'sq_hold', contact: 'sq_contact', medic: 'sq_medic', follow: 'sq_follow', reloading: 'sq_reloading' };

// ---------------------------------------------------------------- helpers
const NOTE = { D1: 36.71, A1: 55, Bb1: 58.27, C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98, A2: 110, Bb2: 116.54, C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, Fs3: 185, G3: 196, A3: 220, Bb3: 233.08, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, A4: 440 };
const CHORDS = {
  Dm: ['D3', 'F3', 'A3', 'D4'], Bb: ['Bb2', 'D3', 'F3', 'Bb3'], F: ['F2', 'C3', 'F3', 'A3'], C: ['C3', 'E3', 'G3', 'C4'], D: ['D3', 'Fs3', 'A3', 'D4'], Gm: ['G2', 'D3', 'G3', 'Bb3']
};
const PROG = { minor: ['Dm', 'Bb', 'F', 'C'], sunrise: ['Bb', 'F', 'C', 'D'], hold: ['Dm'] };

function makeNoise(ctx, type, secs = 2) {
  const n = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (type === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else d[i] = w;
  }
  return b;
}
// Generated impulse responses: tight and metallic for the cabin, big and boomy for the cargo bay
function makeIR(ctx, secs, metallic) {
  const n = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const w = (Math.random() * 2 - 1) * Math.pow(1 - t, metallic ? 3.2 : 2.2);
      lp = metallic ? w : lp + (w - lp) * 0.18; // boomy: lowpassed tail
      d[i] = lp;
    }
    if (metallic) for (let k = 0; k < 14; k++) { const i = Math.floor(ctx.sampleRate * (0.003 + k * 0.0047 + Math.random() * 0.002)); if (i < n) d[i] += (Math.random() < 0.5 ? -1 : 1) * 0.6 * (1 - k / 14); }
  }
  return b;
}
// the events that count as a user gesture for starting audio (iPad Safari: the end of a tap, not its start)
const GESTURE_EVENTS = ['touchend', 'pointerup', 'click', 'keydown', 'mousedown', 'pointerdown'];
function setParam(p, v, t, tc = 0.05) { if (!p) return; try { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tc); } catch (e) { p.value = v; } }

// ---------------------------------------------------------------- the system
class AudioSystem {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.manifest = { lines: new Set(), music: new Set() };
    this.buffers = new Map();
    this.vbytes = new Map(); this.vdecoded = new Map(); this.vwarm = null;   // voice pack: compressed bytes, a few decoded lines
    this.loops = {};
    this.vq = []; this.speaking = null; this.voiceLevel = 0; this.lipPulse = 0;
    this.space = 'outside';
    this.slowmo = false;
    this.muffleAmt = 0; this.muffleUntil = 0;
    this.ttsVoices = [];
    this.music = null;
    this.extMusic = null;      // a mission's own score while it is loaded (setExtMusic)
  }

  // Called from the first user gesture (the splash tap or key press) so iPad Safari unlocks audio.
  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { this.ctx = new AC(); } catch (e2) { return; } }
    const ctx = this.ctx;
    this.unlockSession();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.knee.value = 10; this.comp.ratio.value = 4; this.comp.attack.value = 0.004; this.comp.release.value = 0.25;
    this.slowLP = ctx.createBiquadFilter(); this.slowLP.type = 'lowpass'; this.slowLP.frequency.value = 20000; this.slowLP.Q.value = 0.5;
    this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000; this.muffle.Q.value = 0.6;
    this.master = ctx.createGain();
    this.master.connect(this.muffle); this.muffle.connect(this.slowLP); this.slowLP.connect(this.comp); this.comp.connect(ctx.destination);
    this.post = ctx.createGain(); this.post.connect(this.comp); // unfiltered path (flashbang ring)
    this.bus = {};
    for (const k of ['sfx', 'amb', 'music', 'voice']) { this.bus[k] = ctx.createGain(); this.bus[k].connect(this.master); }
    // the music dips while someone speaks
    this.duck = ctx.createGain(); this.bus.music.disconnect(); this.bus.music.connect(this.duck); this.duck.connect(this.master);
    // reverbs
    this.noise = { white: makeNoise(ctx, 'white'), pink: makeNoise(ctx, 'pink'), brown: makeNoise(ctx, 'brown', 4) };
    this.verb = {};
    for (const [k, secs, metal] of [['cabin', A.CABIN_REVERB, true], ['bay', A.BAY_REVERB, false]]) {
      const cv = ctx.createConvolver(); cv.buffer = makeIR(ctx, secs, metal);
      const ret = ctx.createGain(); ret.gain.value = metal ? 0.5 : 0.7;
      const send = ctx.createGain(); send.gain.value = 0;
      this.bus.sfx.connect(send); this.bus.voice.connect(send);
      send.connect(cv); cv.connect(ret); ret.connect(this.master);
      this.verb[k] = { cv, ret, send };
    }
    // radio voice chain: bandpass 300-3000 Hz with a little drive
    this.radio = ctx.createBiquadFilter(); this.radio.type = 'bandpass'; this.radio.frequency.value = 1200; this.radio.Q.value = 0.7;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    const shaper = ctx.createWaveShaper(); const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.2); }
    shaper.curve = curve;
    this.radio.connect(hp); hp.connect(lp); lp.connect(shaper); shaper.connect(this.bus.voice);
    // lip-sync tap: voice lines also feed an analyser whose output goes nowhere audible
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 256; this.anaData = new Float32Array(256);
    const tapSink = ctx.createGain(); tapSink.gain.value = 0; this.analyser.connect(tapSink); tapSink.connect(this.master);
    this.applySettings();
    this.setSpace(this.space);
    this.music = new Music(this);
    this.loadManifest();
    loadScoreMeta().then((meta) => { if (!meta || !this.music) return; this.music.scoreReady(); setTimeout(warmScore, 8000); });
    this.sched = setInterval(() => this.tick(), 50);
    // iPad Safari starts and resumes audio only inside a completed tap or a key press: not the pointerdown that
    // dismissed the splash. Every gesture until then (and after an interruption: a call, the app switcher) unlocks.
    this.gesture = (e) => this.unlockGesture(e);
    for (const t of GESTURE_EVENTS) window.addEventListener(t, this.gesture, true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.resume(); });
    this.ready = true;
    this.loadVoices();
    this.resume();
  }

  /**
   * Each user gesture: resume the context (it can also be interrupted later: a call, the app switcher). The first
   * real gesture (a touch's pointerdown is not one on iPad) also starts a one-sample sound, which older iOS needs, the
   * silent element and a silent utterance, which speech synthesis needs before it will speak.
   */
  unlockGesture(e) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.resume();
    if (!e || (e.type === 'pointerdown' && e.pointerType !== 'mouse')) return;
    if (!this.kicked) {
      try { const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0); this.kicked = true; } catch (err) { /* closed */ }
    }
    if (this.silentEl && this.silentEl.paused) { const p = this.silentEl.play(); if (p && p.catch) p.catch(() => {}); }
    if (!this.speechPrimed) { this.speechPrimed = true; this.primeSpeech(); }
  }

  // The iPad's mute setting silences Web Audio unless the page plays as media: Safari 16.4 and later take the audio
  // session type; older versions are moved into the playback session by a looping silent HTML audio element.
  unlockSession() {
    try { if (navigator.audioSession) { navigator.audioSession.type = 'playback'; return; } } catch (e) { /* read-only */ }
    if (!/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return;
    try {
      const sr = 8000, n = 800;
      const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
      const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      const el = document.createElement('audio');
      el.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
      el.loop = true; el.setAttribute('playsinline', ''); el.volume = 0.01;
      this.silentEl = el;
    } catch (e) { /* not available */ }
  }

  resume() { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); } }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  applySettings() {
    if (!this.ctx) return;
    const s = G.settings || {}, t = this.now;
    setParam(this.master.gain, (s.master ?? 0.9) * A.MASTER / 0.9, t);
    setParam(this.bus.sfx.gain, s.sfx ?? 0.9, t);
    setParam(this.bus.amb.gain, (s.sfx ?? 0.9) * 0.9, t);
    setParam(this.bus.music.gain, (s.music ?? 0.8) * 0.8, t);
    setParam(this.bus.voice.gain, s.voice ?? 1, t);
  }

  setSpace(space) {
    this.space = space;
    if (!this.ctx) return;
    const t = this.now;
    setParam(this.verb.cabin.send.gain, space === 'cabin' ? 0.32 : 0, t, 0.2);
    setParam(this.verb.bay.send.gain, space === 'bay' ? 0.4 : 0, t, 0.2);
  }

  async loadManifest() {
    try {
      const r = await fetch('audio/voice/manifest.json', { cache: 'no-cache' });
      if (!r.ok) return;
      const j = await r.json();
      this.manifest.lines = new Set(Array.isArray(j.lines) ? j.lines : []);
      this.manifest.music = new Set(Array.isArray(j.music) ? j.music : []);
    } catch (e) { /* no manifest: everything is procedural */ }
    this.warmVoices();
  }
  /** Fetch the voice pack's small compressed files in the background, a few at a time, so a line starts at once. */
  warmVoices() {
    if (this.vwarm || !this.manifest.lines.size) return;
    const ids = [...this.manifest.lines];
    let i = 0;
    const next = () => {
      while (i < ids.length && this.vbytes.has(ids[i])) i++;
      if (i >= ids.length) return Promise.resolve();
      return this.voiceBytes(ids[i++]).catch(() => null).then(next);
    };
    this.vwarm = new Promise((res) => setTimeout(res, 4000)).then(() => Promise.all([next(), next(), next()]));
  }
  voiceBytes(id) {
    let p = this.vbytes.get(id);
    if (!p) {
      p = fetch(`audio/voice/${id}.mp3`).then((r) => { if (!r.ok) throw new Error('missing voice ' + id); return r.arrayBuffer(); });
      p.catch(() => this.vbytes.delete(id));
      this.vbytes.set(id, p);
    }
    return p;
  }
  /** A decoded voice line. Only the most recent few stay decoded (they are large); the compressed bytes are kept. */
  voiceBuffer(id) {
    let p = this.vdecoded.get(id);
    if (p) { this.vdecoded.delete(id); this.vdecoded.set(id, p); return p; }
    p = this.voiceBytes(id).then((ab) => new Promise((res, rej) => this.ctx.decodeAudioData(ab.slice(0), res, rej)));
    p.catch(() => this.vdecoded.delete(id));
    this.vdecoded.set(id, p);
    while (this.vdecoded.size > A.VOICE_DECODED) this.vdecoded.delete(this.vdecoded.keys().next().value);
    return p;
  }
  async buffer(url) {
    if (this.buffers.has(url)) return this.buffers.get(url);
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error('missing ' + url); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej)));
    this.buffers.set(url, p);
    return p;
  }

  // ---------------------------------------------------------------- 3D
  updateListener(camera) {
    if (!this.ctx || !camera) return;
    const L = this.ctx.listener, e = camera.matrixWorld.elements, t = this.now;
    const px = e[12], py = e[13], pz = e[14], fx = -e[8], fy = -e[9], fz = -e[10], ux = e[4], uy = e[5], uz = e[6];
    if (L.positionX) {
      L.positionX.setTargetAtTime(px, t, 0.02); L.positionY.setTargetAtTime(py, t, 0.02); L.positionZ.setTargetAtTime(pz, t, 0.02);
      L.forwardX.setTargetAtTime(fx, t, 0.02); L.forwardY.setTargetAtTime(fy, t, 0.02); L.forwardZ.setTargetAtTime(fz, t, 0.02);
      L.upX.setTargetAtTime(ux, t, 0.02); L.upY.setTargetAtTime(uy, t, 0.02); L.upZ.setTargetAtTime(uz, t, 0.02);
    } else { L.setPosition(px, py, pz); L.setOrientation(fx, fy, fz, ux, uy, uz); }
    this.listenerPos = { x: px, y: py, z: pz };
  }
  panner(pos, ref = 2) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.maxDistance = 600; p.rolloffFactor = 1;
    this.placePanner(p, pos, true);
    return p;
  }
  placePanner(p, pos, snap) {
    if (!pos) return;
    const t = this.now;
    if (p.positionX) {
      if (snap) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
      else { p.positionX.setTargetAtTime(pos.x, t, 0.03); p.positionY.setTargetAtTime(pos.y, t, 0.03); p.positionZ.setTargetAtTime(pos.z, t, 0.03); }
    } else p.setPosition(pos.x, pos.y, pos.z);
  }

  // ---------------------------------------------------------------- synthesis primitives
  src(type = 'white') { const s = this.ctx.createBufferSource(); s.buffer = this.noise[type]; s.loop = true; return s; }
  /** Noise burst through a filter with an exponential decay. */
  burst(out, t, { dur = 0.1, filter = 'bandpass', freq = 1000, freq2 = null, q = 1, gain = 0.5, noise = 'white', attack = 0.002, rate = 1 } = {}) {
    const ctx = this.ctx, s = this.src(noise), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.playbackRate.value = rate;
    f.type = filter; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freq2) f.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    return dur;
  }
  /** Oscillator with a pitch sweep and a gain envelope. */
  tone(out, t, { type = 'sine', f0 = 440, f1 = null, dur = 0.2, gain = 0.3, attack = 0.003, sweep = 'exp', detune = 0 } = {}) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f0, t);
    if (f1) { if (sweep === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur); else o.frequency.linearRampToValueAtTime(f1, t + dur); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    return dur;
  }
  pings(out, t, freqs, dur, gain) { for (const f of freqs) this.tone(out, t, { type: 'triangle', f0: f, dur, gain: gain / freqs.length }); }

  /** Play a one-shot effect. opts: { pos (world, 3D), gain, rate, bus } */
  sfx(name, opts = {}) {
    if (!this.ctx || this.ctx.state === 'closed') return;
    const fn = SFX[name];
    if (!fn) return;
    const ctx = this.ctx, t = this.now + (opts.delay || 0);
    const g = ctx.createGain();
    g.gain.value = (opts.gain ?? 1);
    let out = g;
    if (opts.pos) { const p = this.panner(opts.pos, opts.ref || 2); g.connect(p); p.connect(this.bus[opts.bus || 'sfx']); setTimeout(() => { try { p.disconnect(); } catch (e) { /* gone */ } }, 6000); }
    else g.connect(this.bus[opts.bus || 'sfx']);
    try { fn(this, out, t, opts.rate || 1, opts); } catch (e) { /* a missing node feature must never crash the game */ }
    setTimeout(() => { try { g.disconnect(); } catch (e) { /* gone */ } }, 6500);
  }

  // ---------------------------------------------------------------- loops
  /** Continuous sounds. set(name, params): params.gain 0..1 plus loop-specific values. Loops stop themselves when silent. */
  loop(name, params = {}) {
    if (!this.ctx) return;
    let L = this.loops[name];
    if (!L) {
      if (!(params.gain > 0)) return;
      const def = LOOPS[name];
      if (!def) return;
      L = { name, def, out: this.ctx.createGain(), idle: 0, gain: 0, nodes: [], params: {} };
      L.out.gain.value = 0;
      L.panner = def.spatial ? this.panner(params.pos || { x: 0, y: 0, z: 0 }, def.ref || 4) : null;
      if (L.panner) { L.out.connect(L.panner); L.panner.connect(this.bus[def.bus || 'amb']); } else L.out.connect(this.bus[def.bus || 'amb']);
      def.build(this, L);
      this.loops[name] = L;
    }
    Object.assign(L.params, params);
    if (params.gain !== undefined) { L.gain = params.gain; setParam(L.out.gain, params.gain * (L.def.level || 1), this.now, L.def.tc || 0.08); }
    if (params.pos && L.panner) this.placePanner(L.panner, params.pos, false);
    if (L.def.set) L.def.set(this, L, L.params);
  }
  stopLoop(name) { const L = this.loops[name]; if (!L) return; for (const n of L.nodes) { try { n.stop(); } catch (e) { /* already */ } try { n.disconnect(); } catch (e) { /* gone */ } } try { L.out.disconnect(); if (L.panner) L.panner.disconnect(); } catch (e) { /* gone */ } delete this.loops[name]; }
  stopAllLoops() { for (const k of Object.keys(this.loops)) this.stopLoop(k); }

  setWind(airspeed, muffled = false) { const v = Math.min(1.4, airspeed / A.WIND_REF); this.loop('wind', { gain: muffled ? Math.min(0.12, v * v * 0.12) : Math.min(1, v * v), speed: airspeed, muffled }); }
  setMusic(intensity) { if (this.extMusic) this.extMusic.setIntensity(intensity); if (this.music) this.music.setIntensity(intensity); }
  /** A mission's own score (extMusic) plays the modes it knows; any other mode silences it and goes to the base score. */
  musicMode(mode) {
    if (this.extMusic && this.ctx && this.extMusic.setMode(mode)) { if (this.music) this.music.setMode('off'); return; }
    if (this.extMusic && this.ctx) this.extMusic.setMode('off');
    if (this.music) this.music.setMode(mode);
  }
  cue(name, opts) { if (this.extMusic && this.ctx && this.extMusic.cue(name, opts)) return; if (this.music) this.music.cue(name, opts); }
  /** Plug in (or with null, unplug) a mission's score: { setMode(mode) → handled, cue(name) → handled, setIntensity(x), tick(now) }. */
  setExtMusic(m) {
    if (this.extMusic && this.extMusic !== m && this.extMusic.dispose) this.extMusic.dispose();
    this.extMusic = m;
    if (m && this.music) this.music.releaseScore();          // a mission with its own score: free Mission 1's stems
    if (m && m.preload) m.preload();
  }

  setSlowMo(on) {
    if (!this.ctx || on === this.slowmo) return;
    this.slowmo = on;
    const t = this.now;
    setParam(this.slowLP.frequency, on ? 800 : 20000, t, on ? 0.05 : 0.25);
    if (on) { this.sfx('slowIn'); this.loop('heartbeat', { gain: 0.8, bpm: 54 }); } else { this.sfx('slowOut'); this.loop('heartbeat', { gain: 0 }); }
  }
  /** Lowpass everything (downed, flashbang): 0 = clear, 1 = heavily muffled. */
  setMuffle(amount, seconds = 0) {
    if (!this.ctx) return;
    this.muffleAmt = Math.max(0, Math.min(1, amount));
    this.muffleUntil = seconds > 0 ? this.now + seconds : 0;
    setParam(this.muffle.frequency, 20000 * Math.pow(400 / 20000, this.muffleAmt), this.now, 0.06);
  }

  // ---------------------------------------------------------------- scheduler (50 ms)
  tick() {
    if (!this.ctx) return;
    const now = this.now;
    if (this.muffleUntil && now > this.muffleUntil) { this.muffleUntil = 0; this.muffleAmt = 0; setParam(this.muffle.frequency, 20000, now, 0.6); }
    for (const k in this.loops) {
      const L = this.loops[k];
      if (L.def.tick) L.def.tick(this, L, now);
      if (L.gain <= 0.0001) { L.idle += 0.05; if (L.idle > A.LOOP_IDLE_STOP) this.stopLoop(k); } else L.idle = 0;
    }
    if (this.music) this.music.tick(now);
    if (this.extMusic) this.extMusic.tick(now);
  }

  /** Per render frame: listener and lip-sync level. */
  update(dt, camera) {
    if (!this.ctx) return;
    this.updateListener(camera);
    if (this.speaking && this.speaking.analyser) {
      this.analyser.getFloatTimeDomainData(this.anaData);
      let s = 0; for (let i = 0; i < this.anaData.length; i++) s += this.anaData[i] * this.anaData[i];
      this.voiceLevel = Math.min(1, Math.sqrt(s / this.anaData.length) * 6);
    } else {
      this.lipPulse = Math.max(0, this.lipPulse - dt * 6);
      this.voiceLevel = this.speaking ? Math.max(0.15 * (0.5 + 0.5 * Math.sin(G.realTime * 22)), this.lipPulse) : 0;
    }
  }

  // ---------------------------------------------------------------- voice
  loadVoices() {
    const ss = window.speechSynthesis;
    if (!ss) return;
    const pick = () => { this.ttsVoices = ss.getVoices() || []; };
    pick();
    if (ss.addEventListener) ss.addEventListener('voiceschanged', pick);
  }
  primeSpeech() {
    const ss = window.speechSynthesis;
    if (!ss) return;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; ss.speak(u); } catch (e) { /* unsupported */ }
  }
  pickVoice(speaker) {
    const vs = this.ttsVoices.filter((v) => /^en/i.test(v.lang));
    if (!vs.length) return null;
    const score = (v) => (/enhanced|premium|natural|neural/i.test(v.name) ? 4 : 0) + (/en[-_]GB/i.test(v.lang) ? 2 : 0) + (v.localService ? 1 : 0);
    const female = /kate|serena|martha|stephanie|samantha|karen|moira|tessa|fiona|victoria|female|susan|zira|hazel|libby|sonia/i;
    const wantFemale = speaker === 'attendant' || speaker === 'atc' || speaker === 'marsh' || speaker === 'news';
    const pool = vs.filter((v) => female.test(v.name) === wantFemale);
    const list = (pool.length ? pool : vs).slice().sort((a, b) => score(b) - score(a));
    // spread speakers across voices so Mercer, Voss and OVERLORD don't sound identical
    const order = ['mercer', 'overlord', 'voss', 'hijacker', 'squad', 'pilot', 'passenger', 'gpws', 'atc', 'attendant', 'rook', 'hawk', 'marsh', 'news', 'crew', 'rookPA'];
    return list[Math.max(0, order.indexOf(speaker)) % list.length];
  }
  lineText(id, opts = {}) {
    const L = LINES[id];
    if (!L) return '';
    let text = L[2];
    if (opts.name && /^Viper (One|Two|Three|Four)\.$/.test(text)) text = text.replace('.', ` (${opts.name}).`);
    return text;
  }

  /** Speak a voice line; resolves when it has finished. opts: { name (player name for subtitles), now (interrupt), radio, priority } */
  say(id, opts = {}) {
    const L = LINES[id];
    if (!L) return Promise.resolve();
    return new Promise((resolve) => {
      const item = { id, L, opts, resolve };
      if (this.ctx && this.manifest.lines.has(id)) this.voiceBuffer(id).catch(() => null);   // decode while it waits its turn
      if (opts.now) {
        for (const q of this.vq) q.resolve();
        this.vq.length = 0;
        this.cancelSpeech();
      }
      this.vq.push(item);
      while (this.vq.length > A.VOICE_QUEUE) { const i = this.vq.findIndex((q) => !q.opts.priority); if (i < 0) break; this.vq.splice(i, 1)[0].resolve(); }
      if (!this.speaking) this.nextVoice();
    });
  }
  cancelSpeech() {
    const s = this.speaking;
    if (!s) return;
    if (s.source) try { s.source.stop(); } catch (e) { /* stopped */ }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (s.finish) s.finish();
  }
  async nextVoice() {
    const item = this.vq.shift();
    if (!item) { this.speaking = null; return; }
    const [speaker] = item.L;
    const cfg = VOICES[speaker] || VOICES.squad;
    const radio = item.opts.radio ?? !!(cfg.radio || /^Radio/.test(item.L[1]));
    const text = this.lineText(item.id, item.opts);
    const est = 0.5 + text.length / A.CHARS_PER_SEC;
    const state = { id: item.id, speaker, radio, analyser: false, source: null, done: false };
    this.speaking = state;
    const sub = this.subtitle(cfg, text, speaker);
    if (G.bus) G.bus.emit('voice:line', { id: item.id, speaker, text, name: cfg.name, colour: cfg.colour, radio, estimate: est });
    if (radio) this.sfx('radioIn', { bus: 'voice' });
    if (this.duck) setParam(this.duck.gain, A.VOICE_DUCK, this.now, 0.08);
    let timer = 0;
    const finish = () => {
      if (state.done) return;
      state.done = true;
      clearTimeout(timer);
      if (radio) this.sfx('radioOut', { bus: 'voice' });
      if (this.duck && !this.vq.length) setParam(this.duck.gain, 1, this.now + 0.2, 0.5);
      setTimeout(() => this.clearSubtitle(sub), 450);
      item.resolve();
      this.speaking = null;
      setTimeout(() => this.nextVoice(), radio ? 140 : 60);
    };
    state.finish = finish;
    const vol = (G.settings ? (G.settings.voice ?? 1) * (G.settings.master ?? 0.9) : 1);
    // 1) recorded line from the voice pack
    if (this.ctx && this.manifest.lines.has(item.id)) {
      try {
        const buf = await this.voiceBuffer(item.id);
        if (state.done) return;
        const s = this.ctx.createBufferSource(); s.buffer = buf;
        const g = this.ctx.createGain(); g.gain.value = 1.0;
        s.connect(g);
        g.connect(radio ? this.radio : this.bus.voice);
        if (cfg.pa && this.verb.bay) g.connect(this.verb.bay.cv);   // a building PA: straight into the hall reverb
        g.connect(this.analyser);
        state.source = s; state.analyser = true;
        s.onended = finish;
        s.start(this.now + (radio ? 0.12 : 0));
        timer = setTimeout(finish, (buf.duration + 2) * 1000);
        return;
      } catch (e) { /* fall through to speech synthesis */ }
    }
    // 2) speech synthesis
    const ss = window.speechSynthesis;
    if (ss && vol > 0.001 && typeof SpeechSynthesisUtterance !== 'undefined') {
      try {
        const u = new SpeechSynthesisUtterance(text.replace(/GO, GO, GO/i, 'Go, go, go'));
        const v = this.pickVoice(speaker);
        if (v) u.voice = v;
        u.lang = v ? v.lang : 'en-GB';
        u.pitch = cfg.pitch; u.rate = cfg.rate * (this.slowmo ? 0.85 : 1); u.volume = Math.min(1, vol);
        u.onend = finish; u.onerror = finish;
        u.onboundary = () => { this.lipPulse = 1; };
        ss.speak(u);
        timer = setTimeout(finish, (est * 2 + 2) * 1000);
        return;
      } catch (e) { /* fall through to a silent subtitle */ }
    }
    // 3) no voice available: subtitle only, timed by length
    timer = setTimeout(finish, est * 1000);
  }
  subtitle(cfg, text, speaker) {
    if (!G.settings || G.settings.subtitles === false) return null;
    const box = document.getElementById('subtitles');
    if (!box) return null;
    const d = document.createElement('div');
    const s = document.createElement('span');
    s.className = 'sub';
    const b = document.createElement('b');
    b.textContent = cfg.name || speaker.toUpperCase();
    b.style.color = cfg.colour || '#fff';
    s.appendChild(b);
    s.appendChild(document.createTextNode(text));
    d.appendChild(s);
    box.appendChild(d);
    while (box.children.length > 2) box.removeChild(box.firstChild);
    return d;
  }
  clearSubtitle(d) { if (d && d.parentNode) { d.style.opacity = '0'; setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 250); } }
  stopVoices() { for (const q of this.vq) q.resolve(); this.vq.length = 0; this.cancelSpeech(); }
}

// ---------------------------------------------------------------- one-shot effects
const SFX = {
  // weapons
  mk7(a, o, t, r) { a.burst(o, t, { dur: 0.04, freq: 1500 * r, q: 1.1, gain: 0.9 }); a.burst(o, t, { dur: 0.018, filter: 'highpass', freq: 3200, gain: 0.35 }); a.tone(o, t, { f0: 130, f1: 55, dur: 0.07, gain: 0.35 });
    a.tone(o, t + 0.028, { type: 'square', f0: 950, f1: 600, dur: 0.018, gain: 0.08 }); a.burst(o, t + 0.03, { dur: 0.012, filter: 'highpass', freq: 2600, gain: 0.25 }); },
  p9(a, o, t, r) { a.burst(o, t, { dur: 0.035, freq: 1800 * r, q: 1.2, gain: 0.8 }); a.tone(o, t, { f0: 160, f1: 70, dur: 0.05, gain: 0.25 }); a.burst(o, t + 0.022, { dur: 0.012, filter: 'highpass', freq: 3000, gain: 0.3 }); },
  smg(a, o, t, r) { a.burst(o, t, { dur: 0.12, filter: 'highpass', freq: 900 * r, gain: 1.0 }); a.tone(o, t, { f0: 95, f1: 38, dur: 0.18, gain: 0.9 }); a.burst(o, t, { dur: 0.25, filter: 'lowpass', freq: 420, gain: 0.55, noise: 'brown' }); },
  pistol(a, o, t, r) { a.burst(o, t, { dur: 0.1, filter: 'highpass', freq: 1100 * r, gain: 0.95 }); a.tone(o, t, { f0: 110, f1: 45, dur: 0.15, gain: 0.8 }); a.burst(o, t, { dur: 0.2, filter: 'lowpass', freq: 500, gain: 0.45, noise: 'brown' }); },
  dryFire(a, o, t) { a.tone(o, t, { type: 'square', f0: 1400, f1: 900, dur: 0.02, gain: 0.12 }); a.burst(o, t, { dur: 0.015, filter: 'highpass', freq: 3000, gain: 0.2 }); },
  magOut(a, o, t) { a.burst(o, t, { dur: 0.03, filter: 'highpass', freq: 2400, gain: 0.35 }); a.burst(o, t + 0.02, { dur: 0.09, freq: 1200, q: 2, gain: 0.2 }); },
  magIn(a, o, t) { a.burst(o, t, { dur: 0.06, freq: 1400, q: 2, gain: 0.3 }); a.burst(o, t + 0.05, { dur: 0.025, filter: 'highpass', freq: 2200, gain: 0.5 }); a.tone(o, t + 0.05, { f0: 300, f1: 180, dur: 0.05, gain: 0.15 }); },
  charge(a, o, t) { a.burst(o, t, { dur: 0.04, filter: 'highpass', freq: 2000, gain: 0.4 }); a.burst(o, t + 0.13, { dur: 0.05, filter: 'highpass', freq: 1700, gain: 0.55 }); a.tone(o, t + 0.13, { f0: 420, f1: 260, dur: 0.05, gain: 0.15 }); },
  casing(a, o, t) { a.pings(o, t, [3200, 4700], 0.05, 0.12); a.pings(o, t + 0.12, [3000, 4500], 0.04, 0.06); },
  flashPin(a, o, t) { a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 3500, gain: 0.3 }); a.tone(o, t + 0.25, { f0: 2400, dur: 0.12, gain: 0.08 }); },
  flashbang(a, o, t, r, opts) {
    a.burst(o, t, { dur: 0.35, filter: 'lowpass', freq: 3500, gain: 1.2 }); a.tone(o, t, { f0: 70, f1: 28, dur: 0.6, gain: 1.0 }); a.burst(o, t, { dur: 1.2, filter: 'lowpass', freq: 600, gain: 0.5, noise: 'brown' });
    if (opts.ring) { const g = a.ctx.createGain(); g.gain.value = opts.ring; g.connect(a.post); a.tone(g, t + 0.02, { f0: 4000, dur: 4, gain: 0.25, attack: 0.01 }); setTimeout(() => g.disconnect(), 4500); a.setMuffle(0.8 * opts.ring, 3); }
  },
  // bodies and gore
  footCarpet(a, o, t, r) { a.burst(o, t, { dur: 0.08, filter: 'lowpass', freq: 260 * r, gain: 0.35, noise: 'brown' }); a.tone(o, t, { f0: 75, f1: 50, dur: 0.06, gain: 0.18 }); },
  footMetal(a, o, t, r) { a.burst(o, t, { dur: 0.05, freq: 2200 * r, q: 3, gain: 0.28 }); a.pings(o, t, [420 * r, 611 * r, 937 * r], 0.15, 0.12); },
  footRoof(a, o, t) { a.burst(o, t, { dur: 0.06, filter: 'lowpass', freq: 900, gain: 0.3 }); a.pings(o, t, [310, 470], 0.2, 0.08); },
  gear(a, o, t) { for (let i = 0; i < 3; i++) a.tone(o, t + i * 0.028 + Math.random() * 0.01, { type: 'triangle', f0: 3000 + Math.random() * 3000, dur: 0.04, gain: 0.04 }); },
  cloth(a, o, t) { a.burst(o, t, { dur: 0.22, freq: 2200, q: 0.5, gain: 0.12, attack: 0.05 }); },
  bodyFall(a, o, t) { a.tone(o, t, { f0: 85, f1: 38, dur: 0.22, gain: 0.7 }); a.burst(o, t, { dur: 0.25, filter: 'lowpass', freq: 420, gain: 0.5, noise: 'brown' }); a.burst(o, t + 0.12, { dur: 0.1, filter: 'lowpass', freq: 600, gain: 0.25 }); },
  flesh(a, o, t, r) { a.burst(o, t, { dur: 0.06, freq: 550 * r, q: 0.8, gain: 0.8 }); a.tone(o, t, { f0: 95, f1: 48, dur: 0.08, gain: 0.5 }); },
  fabric(a, o, t) { a.burst(o, t, { dur: 0.07, filter: 'lowpass', freq: 900, gain: 0.45 }); a.burst(o, t, { dur: 0.04, freq: 2500, q: 0.6, gain: 0.12 }); },
  metal(a, o, t, r) { a.burst(o, t, { dur: 0.03, filter: 'highpass', freq: 2000, gain: 0.6 }); a.pings(o, t, [1200 * r, 1870 * r, 2650 * r], 0.32, 0.35); },
  plastic(a, o, t) { a.burst(o, t, { dur: 0.04, freq: 1600, q: 1.5, gain: 0.45 }); a.tone(o, t, { type: 'triangle', f0: 700, f1: 520, dur: 0.06, gain: 0.12 }); },
  glass(a, o, t) { a.burst(o, t, { dur: 0.12, filter: 'highpass', freq: 4200, gain: 0.5 }); a.pings(o, t, [3900, 5200, 6100], 0.25, 0.2); },
  ricochet(a, o, t) { a.tone(o, t, { f0: 3000, f1: 1100, dur: 0.28, gain: 0.12 }); a.burst(o, t, { dur: 0.03, filter: 'highpass', freq: 2500, gain: 0.3 }); },
  knifeSwish(a, o, t) { a.burst(o, t, { dur: 0.2, freq: 800, freq2: 3200, q: 2.5, gain: 0.45, attack: 0.04 }); },
  wetHit(a, o, t) { a.burst(o, t, { dur: 0.12, filter: 'lowpass', freq: 700, gain: 0.7 }); a.tone(o, t, { f0: 140, f1: 60, dur: 0.1, gain: 0.45 }); a.burst(o, t + 0.02, { dur: 0.15, freq: 320, q: 4, gain: 0.35 }); },
  gibSplat(a, o, t) { a.burst(o, t, { dur: 0.2, filter: 'lowpass', freq: 500, gain: 0.7 }); a.burst(o, t + 0.03, { dur: 0.18, freq: 260, q: 3, gain: 0.4 }); },
  spurt(a, o, t) { for (let i = 0; i < 8; i++) a.burst(o, t + i * 0.07, { dur: 0.06, filter: 'lowpass', freq: 280 + Math.random() * 120, gain: 0.25 * (1 - i / 10), noise: 'brown' }); },
  bone(a, o, t) { a.burst(o, t, { dur: 0.025, filter: 'highpass', freq: 2500, gain: 0.9 }); a.tone(o, t, { type: 'square', f0: 1800, f1: 900, dur: 0.02, gain: 0.12 }); },
  zip(a, o, t) { for (let i = 0; i < 12; i++) a.burst(o, t + i * 0.022, { dur: 0.012, freq: 4200, q: 3, gain: 0.25 }); },
  velcro(a, o, t) { for (let i = 0; i < 9; i++) a.burst(o, t + i * 0.03, { dur: 0.025, freq: 3000, q: 1.5, gain: 0.18 }); },
  punch(a, o, t) { a.tone(o, t, { f0: 120, f1: 50, dur: 0.12, gain: 0.7 }); a.burst(o, t, { dur: 0.06, filter: 'lowpass', freq: 1200, gain: 0.5 }); },
  // grapple, line, winch
  grappleLaunch(a, o, t) { a.burst(o, t, { dur: 0.18, filter: 'lowpass', freq: 900, gain: 1.0 }); a.tone(o, t, { f0: 150, f1: 45, dur: 0.2, gain: 0.8 }); a.burst(o, t + 0.02, { dur: 0.35, filter: 'highpass', freq: 3000, gain: 0.28 }); },
  anchorLock(a, o, t) { a.tone(o, t, { f0: 160, f1: 70, dur: 0.12, gain: 0.7 }); a.burst(o, t, { dur: 0.05, filter: 'highpass', freq: 1800, gain: 0.5 }); a.tone(o, t + 0.1, { f0: 1800, dur: 0.06, gain: 0.15 }); a.tone(o, t + 0.2, { f0: 1800, dur: 0.06, gain: 0.15 }); },
  brake(a, o, t) { let tt = t, gap = 0.012; for (let i = 0; i < 28 && tt < t + 1.4; i++) { a.burst(o, tt, { dur: 0.01, filter: 'highpass', freq: 2200, gain: 0.45 }); a.tone(o, tt, { type: 'square', f0: 700, dur: 0.008, gain: 0.05 }); tt += gap; gap *= 1.1; } },
  hookMiss(a, o, t) { a.tone(o, t, { type: 'sawtooth', f0: 320, f1: 140, dur: 1.4, gain: 0.08 }); },
  slip(a, o, t) { a.tone(o, t, { type: 'sawtooth', f0: 900, f1: 640, dur: 0.6, gain: 0.12 }); a.burst(o, t, { dur: 0.5, freq: 1800, q: 3, gain: 0.3 }); },
  chafe(a, o, t) { for (let i = 0; i < 6; i++) a.burst(o, t + i * 0.06, { dur: 0.05, freq: 1800, q: 2, gain: 0.2 }); },
  lineCut(a, o, t) { a.tone(o, t, { type: 'triangle', f0: 240, f1: 55, dur: 0.6, gain: 0.5 }); a.burst(o, t, { dur: 0.08, filter: 'highpass', freq: 2000, gain: 0.6 }); },
  reserveChute(a, o, t) { a.burst(o, t, { dur: 0.6, filter: 'lowpass', freq: 800, gain: 0.8, attack: 0.1 }); a.tone(o, t + 0.4, { f0: 90, f1: 50, dur: 0.3, gain: 0.6 }); },
  // aircraft, hatch, ramp
  rampClunk(a, o, t) { a.tone(o, t, { type: 'triangle', f0: 90, f1: 60, dur: 0.35, gain: 0.7 }); a.burst(o, t, { dur: 0.25, filter: 'lowpass', freq: 600, gain: 0.6 }); a.pings(o, t, [230, 370, 520], 0.7, 0.25); },
  hatchClunk(a, o, t) { a.tone(o, t, { f0: 110, f1: 60, dur: 0.25, gain: 0.7 }); a.pings(o, t, [410, 690], 0.4, 0.2); a.burst(o, t + 0.1, { dur: 0.5, filter: 'highpass', freq: 2500, gain: 0.2, attack: 0.05 }); },
  hiss(a, o, t) { a.burst(o, t, { dur: 0.9, filter: 'highpass', freq: 2500, gain: 0.3, attack: 0.05 }); },
  beep(a, o, t) { a.tone(o, t, { f0: 1200, dur: 0.08, gain: 0.15 }); },
  tap(a, o, t) { a.burst(o, t, { dur: 0.02, freq: 1500, q: 2, gain: 0.5 }); a.tone(o, t, { type: 'triangle', f0: 420, dur: 0.08, gain: 0.18 }); },
  slam(a, o, t) { a.tone(o, t, { f0: 105, f1: 48, dur: 0.25, gain: 0.9 }); a.burst(o, t, { dur: 0.15, filter: 'lowpass', freq: 800, gain: 0.6 }); a.pings(o, t, [180, 290], 0.5, 0.25); },
  jumpBuzz(a, o, t) { a.tone(o, t, { type: 'square', f0: 220, dur: 0.6, gain: 0.12, attack: 0.01 }); },
  greenLight(a, o, t) { a.tone(o, t, { type: 'square', f0: 660, dur: 0.25, gain: 0.1 }); a.tone(o, t + 0.25, { type: 'square', f0: 880, dur: 0.4, gain: 0.1 }); },
  engineCough(a, o, t) { a.burst(o, t, { dur: 0.6, filter: 'lowpass', freq: 300, gain: 0.9, noise: 'brown' }); a.tone(o, t, { type: 'sawtooth', f0: 70, f1: 30, dur: 0.8, gain: 0.4 }); for (let i = 0; i < 4; i++) a.burst(o, t + 0.1 + i * 0.13, { dur: 0.05, filter: 'lowpass', freq: 500, gain: 0.6 }); },
  thunder(a, o, t, r, opts) { const d = opts.distance ?? 2; a.burst(o, t, { dur: 4, filter: 'lowpass', freq: 220, gain: 0.9, noise: 'brown', attack: 0.15 }); if (d < 1.5) a.burst(o, t, { dur: 0.4, filter: 'highpass', freq: 1500, gain: 0.5 }); for (let i = 0; i < 4; i++) a.burst(o, t + 0.4 + i * 0.6 + Math.random() * 0.3, { dur: 0.9, filter: 'lowpass', freq: 150, gain: 0.5, noise: 'brown', attack: 0.1 }); },
  gust(a, o, t) { a.burst(o, t, { dur: 1.8, freq: 300, freq2: 900, q: 0.8, gain: 0.8, attack: 0.4, noise: 'pink' }); },
  warn(a, o, t) { a.tone(o, t, { f0: 1000, dur: 0.1, gain: 0.12 }); a.tone(o, t + 0.13, { f0: 1400, dur: 0.1, gain: 0.12 }); },
  alarmChime(a, o, t) { a.tone(o, t, { f0: 880, dur: 0.7, gain: 0.2 }); a.tone(o, t + 0.45, { f0: 660, dur: 1.0, gain: 0.2 }); },
  windowCrack(a, o, t) { a.burst(o, t, { dur: 0.05, filter: 'highpass', freq: 3500, gain: 0.6 }); a.pings(o, t, [2700, 4100], 0.15, 0.15); },
  lanceIgnite(a, o, t) { a.burst(o, t, { dur: 0.4, filter: 'highpass', freq: 1500, gain: 0.6, attack: 0.01 }); a.tone(o, t, { f0: 200, f1: 400, dur: 0.3, gain: 0.2 }); },
  doorFall(a, o, t) { a.tone(o, t, { f0: 80, f1: 35, dur: 0.5, gain: 1.0 }); a.pings(o, t, [150, 260, 390, 610], 1.2, 0.4); a.burst(o, t, { dur: 0.3, filter: 'lowpass', freq: 900, gain: 0.7 }); },
  nvgOn(a, o, t) { a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 2500, gain: 0.25 }); a.tone(o, t + 0.02, { f0: 6000, f1: 9500, dur: 0.5, gain: 0.03 }); },
  nvgOff(a, o, t) { a.burst(o, t, { dur: 0.02, filter: 'highpass', freq: 2500, gain: 0.25 }); a.tone(o, t + 0.02, { f0: 9000, f1: 5000, dur: 0.25, gain: 0.02 }); },
  heartbeat(a, o, t) { a.tone(o, t, { f0: 62, f1: 40, dur: 0.12, gain: 0.7 }); a.tone(o, t + 0.28, { f0: 55, f1: 38, dur: 0.12, gain: 0.5 }); },
  slowIn(a, o, t) { const g = a.ctx.createGain(); g.connect(a.post); a.burst(g, t, { dur: 0.7, freq: 300, freq2: 2400, q: 0.7, gain: 0.5, attack: 0.6 }); a.tone(g, t + 0.6, { f0: 50, f1: 30, dur: 0.6, gain: 0.6 }); setTimeout(() => g.disconnect(), 2000); },
  slowOut(a, o, t) { a.burst(o, t, { dur: 0.5, freq: 2000, freq2: 300, q: 0.7, gain: 0.35 }); },
  radioIn(a, o, t) { a.burst(o, t, { dur: 0.012, filter: 'highpass', freq: 2500, gain: 0.4 }); a.burst(o, t + 0.01, { dur: 0.12, freq: 1200, q: 0.5, gain: 0.18 }); },
  radioOut(a, o, t) { a.burst(o, t, { dur: 0.18, freq: 1300, q: 0.5, gain: 0.22 }); a.burst(o, t + 0.17, { dur: 0.012, filter: 'highpass', freq: 2500, gain: 0.35 }); },
  squelch(a, o, t) { a.burst(o, t, { dur: 0.35, freq: 1200, q: 0.5, gain: 0.25 }); },
  // interface
  uiMove(a, o, t) { a.tone(o, t, { f0: 880, dur: 0.035, gain: 0.08 }); },
  uiSelect(a, o, t) { a.tone(o, t, { f0: 1320, dur: 0.07, gain: 0.1 }); a.tone(o, t + 0.05, { f0: 1760, dur: 0.07, gain: 0.07 }); },
  uiBack(a, o, t) { a.tone(o, t, { f0: 660, f1: 440, dur: 0.08, gain: 0.08 }); },
  uiError(a, o, t) { a.tone(o, t, { type: 'square', f0: 180, dur: 0.14, gain: 0.08 }); },
  medal(a, o, t) { [880, 1109, 1319, 1760].forEach((f, i) => a.tone(o, t + i * 0.07, { type: 'triangle', f0: f, dur: 0.35, gain: 0.12 })); },
  score(a, o, t) { a.tone(o, t, { type: 'triangle', f0: 1568, dur: 0.05, gain: 0.06 }); },
  civilianHit(a, o, t) { a.tone(o, t, { type: 'square', f0: 330, dur: 0.18, gain: 0.1 }); a.tone(o, t + 0.2, { type: 'square', f0: 247, dur: 0.3, gain: 0.1 }); }
};

// ---------------------------------------------------------------- loops
function noiseChain(a, L, type, filters, gain = 1) {
  const s = a.src(type);
  let node = s;
  for (const [ft, f, q] of filters) { const b = a.ctx.createBiquadFilter(); b.type = ft; b.frequency.value = f; b.Q.value = q ?? 0.7; node.connect(b); node = b; }
  const g = a.ctx.createGain(); g.gain.value = gain; node.connect(g); g.connect(L.out);
  s.start(0, Math.random() * 1.5);
  L.nodes.push(s);
  return { s, g, last: node };
}
function osc(a, L, type, f, gain, dest, detune = 0) {
  const o = a.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
  const g = a.ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(dest || L.out); o.start(); L.nodes.push(o);
  return { o, g };
}
const LOOPS = {
  wind: {
    level: 0.9, tc: 0.15,
    build(a, L) {
      // brown + pink noise through bandpass and lowpass; helmet buffet = 6-12 Hz wobble on the gain at speed
      L.buffet = a.ctx.createGain(); L.buffet.gain.value = 1; L.buffet.connect(L.out);
      const lo = a.src('brown'), bp = a.ctx.createBiquadFilter(), lp = a.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.5; lp.type = 'lowpass'; lp.frequency.value = 600;
      const g1 = a.ctx.createGain(); g1.gain.value = 1.2;
      lo.connect(bp); bp.connect(lp); lp.connect(g1); g1.connect(L.buffet);
      const hi = a.src('pink'), hp = a.ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1800; hp.Q.value = 0.6;
      const g2 = a.ctx.createGain(); g2.gain.value = 0.25; hi.connect(hp); hp.connect(g2); g2.connect(L.buffet);
      lo.start(0, Math.random()); hi.start(0, Math.random());
      const lfo = a.ctx.createOscillator(); lfo.frequency.value = 8; const depth = a.ctx.createGain(); depth.gain.value = 0;
      lfo.connect(depth); depth.connect(L.buffet.gain); lfo.start();
      L.nodes.push(lo, hi, lfo);
      Object.assign(L, { lp, bp, hp, lfo, depth, g2 });
    },
    set(a, L, p) {
      const v = Math.min(1.4, (p.speed || 0) / A.WIND_REF), v2 = v * v, t = a.now;
      setParam(L.lp.frequency, p.muffled ? 260 : 350 + v2 * 3800, t, 0.1);
      setParam(L.bp.frequency, 280 + v2 * 900, t, 0.1);
      setParam(L.g2.gain, p.muffled ? 0.02 : 0.08 + v2 * 0.35, t, 0.1);
      setParam(L.lfo.frequency, 6 + Math.min(1, v) * 6, t, 0.2);
      setParam(L.depth.gain, p.muffled ? 0 : Math.max(0, v - 0.55) * 0.5, t, 0.2);
    }
  },
  transport: {
    level: 0.55, tc: 0.4,
    build(a, L) {
      const lp = a.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.connect(L.out);
      for (const d of [-9, -3, 4, 11]) osc(a, L, 'sawtooth', 72, 0.09, lp, d * 2);
      noiseChain(a, L, 'brown', [['lowpass', 220]], 0.8);
      L.lp = lp;
    },
    tick(a, L, now) { // cargo-bay rattle clicks
      if (L.gain > 0.1 && Math.random() < 0.18) { const g = a.ctx.createGain(); g.gain.value = L.gain * 0.4; g.connect(a.bus.amb); a.burst(g, now + Math.random() * 0.05, { dur: 0.015, filter: 'highpass', freq: 2500 + Math.random() * 2000, gain: 0.25 }); setTimeout(() => g.disconnect(), 400); }
    }
  },
  airliner: {
    level: 0.7, spatial: true, ref: 12, tc: 0.3,
    build(a, L) {
      osc(a, L, 'sine', 4800, 0.02); osc(a, L, 'sine', 5650, 0.012);
      noiseChain(a, L, 'brown', [['lowpass', 380]], 0.9);
      noiseChain(a, L, 'pink', [['bandpass', 1200, 0.6]], 0.08);
    }
  },
  get airliner2() { return this.airliner; }, // the second engine: the same sound, placed at the other nacelle
  cabin: {
    level: 0.5, tc: 0.4,
    build(a, L) {
      osc(a, L, 'sine', 200, 0.08); osc(a, L, 'sine', 400, 0.02); osc(a, L, 'sine', 118, 0.05);
      noiseChain(a, L, 'pink', [['highpass', 3000]], 0.12); // air conditioning hiss
      // murmuring passengers: formant-filtered noise whose formants wander
      L.murmur = [];
      for (const [f, q] of [[500, 6], [1100, 7], [2400, 8]]) { const n = noiseChain(a, L, 'white', [['bandpass', f, q]], 0.0); L.murmur.push({ n, f }); }
    },
    set(a, L, p) { const m = p.murmur ?? 0.5; for (const x of L.murmur) setParam(x.n.g.gain, m * 0.35, a.now, 0.3); },
    tick(a, L, now) {
      if (!L.murmur || Math.random() > 0.25) return;
      for (const x of L.murmur) { const f = x.n.last; setParam(f.frequency, x.f * (0.8 + Math.random() * 0.45), now, 0.08); }
      const m = (L.params.murmur ?? 0.5) * 0.35;
      for (const x of L.murmur) setParam(x.n.g.gain, m * (0.3 + Math.random()), now, 0.06);
    }
  },
  ramp: {
    level: 0.6, tc: 0.2,
    build(a, L) {
      const lp = a.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.connect(L.out);
      osc(a, L, 'sawtooth', 55, 0.25, lp); osc(a, L, 'sine', 110, 0.2, lp);
      noiseChain(a, L, 'white', [['highpass', 3000]], 0.05);
    }
  },
  whistle: {
    level: 0.5, spatial: true, ref: 3,
    build(a, L) { L.w = noiseChain(a, L, 'white', [['bandpass', 2600, 9]], 1.0); },
    set(a, L, p) { if (p.pitch) setParam(L.w.last.frequency, 1800 + p.pitch * 1600, a.now, 0.05); }
  },
  lineHum: {
    level: 0.4, tc: 0.05,
    build(a, L) { L.o1 = osc(a, L, 'sine', 90, 0.6); L.o2 = osc(a, L, 'triangle', 181, 0.25); L.o3 = osc(a, L, 'sine', 273, 0.08); },
    set(a, L, p) { const tn = Math.max(0, Math.min(1, p.tension || 0)), f = 80 + tn * 320, t = a.now; setParam(L.o1.o.frequency, f, t, 0.04); setParam(L.o2.o.frequency, f * 2.01, t, 0.04); setParam(L.o3.o.frequency, f * 3.02, t, 0.04); }
  },
  winch: {
    level: 0.35, tc: 0.08,
    build(a, L) {
      const bp = a.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 2; bp.connect(L.out);
      L.o = osc(a, L, 'sawtooth', 220, 0.5, bp); L.o2 = osc(a, L, 'square', 110, 0.12, bp);
      noiseChain(a, L, 'white', [['bandpass', 1600, 3]], 0.15);
    },
    set(a, L, p) { const f = 180 + (p.speed || 0) * 140 - (p.load || 0) * 60, t = a.now; setParam(L.o.o.frequency, f, t, 0.1); setParam(L.o2.o.frequency, f / 2, t, 0.1); }
  },
  lance: {
    level: 0.6, spatial: true, ref: 2,
    build(a, L) { noiseChain(a, L, 'white', [['highpass', 1800]], 0.5); noiseChain(a, L, 'brown', [['lowpass', 300]], 0.5); osc(a, L, 'sawtooth', 160, 0.04); },
    tick(a, L, now) { if (L.gain > 0.05 && Math.random() < 0.6) { const g = a.ctx.createGain(); g.gain.value = L.gain; g.connect(L.out); a.burst(g, now, { dur: 0.01, filter: 'highpass', freq: 4000, gain: 0.5 }); setTimeout(() => g.disconnect(), 300); } }
  },
  drone: {
    level: 0.4, spatial: true, ref: 1.5,
    build(a, L) { osc(a, L, 'sawtooth', 190, 0.08); osc(a, L, 'sawtooth', 193, 0.08); noiseChain(a, L, 'white', [['bandpass', 3000, 2]], 0.1); }
  },
  horn: {
    level: 0.25, tc: 0.05,
    build(a, L) {
      const o = osc(a, L, 'sawtooth', 400, 0.4);
      const lfo = a.ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 1.25; const d = a.ctx.createGain(); d.gain.value = 260;
      lfo.connect(d); d.connect(o.o.frequency); lfo.start(); L.nodes.push(lfo);
    }
  },
  rain: { level: 0.4, build(a, L) { noiseChain(a, L, 'white', [['highpass', 3500]], 0.6); noiseChain(a, L, 'pink', [['bandpass', 900, 0.5]], 0.2); } },
  heartbeat: {
    level: 1, tc: 0.1,
    build(a, L) { L.next = a.now; },
    tick(a, L, now) { if (L.gain <= 0.01) return; if (now >= L.next) { a.sfx('heartbeat', { gain: L.gain, bus: 'sfx' }); L.next = now + 60 / (L.params.bpm || 60); } }
  }
};

// ---------------------------------------------------------------- Mission 1's score
// The rendered score's layers per mode (score.js): Mission 1's four stems (bed, pulse, perc, power) or the sunrise.
// lo/hi: the mix at intensity 0 and 1 (each stem fades in over its own part of the range); mix: fixed.
const SCORE_MODES = {
  menu: { set: 'm1', mix: { bed: 0.85, pulse: 0.55, perc: 0.5, power: 0.9 } },
  briefing: { set: 'm1', lo: { bed: 0.6 }, hi: { bed: 0.9, pulse: 0.8, perc: 0.6, power: 0.4 } },
  ramp: { set: 'm1', mix: { bed: 1, pulse: 1, perc: 1, power: 1 } },
  freefall: { set: 'm1', mix: { bed: 0.75, pulse: 1, perc: 0.9, power: 0.55 } },
  tow: { set: 'm1', lo: { bed: 0.6, pulse: 0.85 }, hi: { bed: 0.8, pulse: 1, perc: 1, power: 0.85 } },
  traverse: { set: 'm1', mix: { bed: 0.75, pulse: 0.3 } },
  stealth: { set: 'm1', lo: { bed: 0.55 }, hi: { bed: 0.8, pulse: 1, perc: 1, power: 0.9 } },
  alarm: { set: 'm1', mix: { bed: 0.8, pulse: 1, perc: 1, power: 0.9 } },
  recovery: { set: 'm1', mix: { bed: 1, pulse: 1, perc: 0.75, power: 1 } },
  sunrise: { set: 'sunrise', mix: { main: 1 } }
};
const M1_HITS = ['hit_braam', 'hit_big', 'hit_slam', 'hit_drum', 'hit_breach', 'riser'];
const SYNTH_LAYERS = ['drone', 'strings', 'choir', 'pulse', 'arp'];

class Music {
  constructor(audio) {
    this.a = audio; const ctx = audio.ctx;
    this.out = ctx.createGain(); this.out.gain.value = 1; this.out.connect(audio.bus.music);
    this.mode = 'off'; this.intensity = 0; this.built = false;
    this.layers = {};
    this.chordIdx = 0; this.prog = PROG.minor; this.barLen = 4; this.nextBar = 0;
    this.clockOn = false; this.nextClock = 0; this.clockBeat = 0;
    this.arpOn = false; this.nextArp = 0; this.arpStep = 0;
    this.file = null;
    this.sets = {}; this.hits = null; this.cueMix = null; this.cueBoost = null; this.scoring = false;
  }
  // ---- the rendered score
  /** score.json has arrived: load Mission 1's stems and hits, and take over from the synth once they are decoded. */
  scoreReady() { this.build(); this.scoreSet('m1'); this.loadHits(); }
  loadHits() { if (!this.hits) this.hits = new Hits(this.a, this.layers.hits); this.hits.load(M1_HITS); }
  scoreSet(id) {
    if (!hasSet(id) || !this.a.ctx) return null;
    this.build();
    let set = this.sets[id];
    if (!set) set = this.sets[id] = new StemSet(this.a, id, this.out);
    if (!set.ready && !set.loading) set.load().then((ok) => { if (ok) this.applyScore(1.5); });
    return set;
  }
  /** Play the mode's stems (or the cue's override of them) and silence the synth; false if this mode has none ready. */
  applyScore(tc = 1.2, restart = false) {
    const want = this.file ? null : SCORE_MODES[this.mode];
    const set = want ? this.scoreSet(want.set) : null;
    const active = set && set.ready ? set : null;
    for (const k of Object.keys(this.sets)) if (this.sets[k] !== active) this.sets[k].mix(null, tc);
    this.scoring = !!active;
    if (!active) return false;
    const mix = { ...(this.cueMix || mixAt(want, this.intensity)) };
    if (this.cueBoost) for (const k in this.cueBoost) mix[k] = Math.max(mix[k] || 0, this.cueBoost[k]);   // a swell: at least this loud
    active.mix(mix, tc, restart);
    for (const k of SYNTH_LAYERS) this.layer(k, 0, Math.min(tc, 1.5));
    this.arpOn = false;
    return true;
  }
  /** A rendered hit if it is loaded (offset skips into it); false means play the synth's version. */
  hit(name, gain = 1, offset = 0) { return !!(this.hits && this.hits.play(name, gain, offset)); }
  /** Free the decoded stems and hits (a mission with its own score is running); they reload when next needed. */
  releaseScore() {
    for (const k of Object.keys(this.sets)) this.sets[k].release();
    if (this.hits) this.hits.release();
    this.hits = null; this.scoring = false;
  }
  build() {
    if (this.built) return;
    this.built = true;
    const a = this.a, ctx = a.ctx;
    const mk = (name) => { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.out); this.layers[name] = g; return g; };
    // drone: detuned sawtooths on D, lowpass 600 Hz, slow attack
    const drone = mk('drone');
    this.droneLP = ctx.createBiquadFilter(); this.droneLP.type = 'lowpass'; this.droneLP.frequency.value = 600; this.droneLP.connect(drone);
    this.droneOsc = [];
    for (const [f, d, g] of [[NOTE.D2, -8, 0.12], [NOTE.D2, 7, 0.12], [NOTE.A2, -4, 0.08], [NOTE.D1, 0, 0.25]]) {
      const o = ctx.createOscillator(); o.type = f < 50 ? 'sine' : 'sawtooth'; o.frequency.value = f; o.detune.value = d;
      const og = ctx.createGain(); og.gain.value = g; o.connect(og); og.connect(this.droneLP); o.start(); this.droneOsc.push(o);
    }
    // strings: 4 voices x 2 detuned saws through an opening lowpass
    const strings = mk('strings');
    this.strLP = ctx.createBiquadFilter(); this.strLP.type = 'lowpass'; this.strLP.frequency.value = 900; this.strLP.Q.value = 0.8; this.strLP.connect(strings);
    this.strOsc = [];
    for (let v = 0; v < 4; v++) for (const d of [-9, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTE[CHORDS.Dm[v]]; o.detune.value = d;
      const og = ctx.createGain(); og.gain.value = 0.05; o.connect(og); og.connect(this.strLP); o.start(); this.strOsc.push({ o, v });
    }
    // choir pad: saws through two formant bandpasses ("ahh")
    const choir = mk('choir');
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 730; f1.Q.value = 7;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 8;
    const cg = ctx.createGain(); cg.gain.value = 0.5; cg.connect(f1); cg.connect(f2); f1.connect(choir); f2.connect(choir);
    this.choirOsc = [];
    for (let v = 0; v < 3; v++) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTE[CHORDS.Dm[v]] * 2; o.detune.value = (v - 1) * 6; o.connect(cg); o.start(); this.choirOsc.push({ o, v }); }
    // freefall / tension pulse synth: one bass saw gated by a square LFO
    const pulse = mk('pulse');
    this.pulseLP = ctx.createBiquadFilter(); this.pulseLP.type = 'lowpass'; this.pulseLP.frequency.value = 420; this.pulseLP.Q.value = 6;
    const gate = ctx.createGain(); gate.gain.value = 0.5; gate.connect(pulse); this.pulseLP.connect(gate);
    this.pulseOsc = ctx.createOscillator(); this.pulseOsc.type = 'sawtooth'; this.pulseOsc.frequency.value = NOTE.D2; this.pulseOsc.connect(this.pulseLP); this.pulseOsc.start();
    this.pulseLFO = ctx.createOscillator(); this.pulseLFO.type = 'square'; this.pulseLFO.frequency.value = 4;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.5; this.pulseLFO.connect(lfoG); lfoG.connect(gate.gain); this.pulseLFO.start();
    mk('arp'); mk('clock'); mk('hits');
    this.layers.hits.gain.value = 1;
  }
  layer(name, g, tc = 1.2) { if (this.layers[name]) setParam(this.layers[name].gain, g, this.a.now, tc); }
  setChord(name, tc = 0.35) {
    const ch = CHORDS[name], t = this.a.now;
    for (const s of this.strOsc) setParam(s.o.frequency, NOTE[ch[s.v]], t, tc);
    for (const c of this.choirOsc) setParam(c.o.frequency, NOTE[ch[c.v]] * 2, t, tc);
    this.chord = name;
  }
  setMode(mode) {
    if (!this.a.ctx) return;
    this.build();
    this.mode = mode;
    this.cueMix = null; this.cueBoost = null;
    if (!this.hits && hasSet('m1') && mode !== 'off') this.loadHits();
    if (mode === 'recovery') this.scoreSet('sunrise');            // ready for the debrief
    if (this.file && mode !== 'briefing') { try { this.file.stop(); } catch (e) { /* stopped */ } this.file = null; }
    this.clockOn = false; this.arpOn = false;
    const L = (o) => { for (const k of ['drone', 'strings', 'choir', 'pulse', 'arp', 'clock']) this.layer(k, o[k] || 0, o.tc || 1.5); };
    this.prog = PROG.minor; this.barLen = 4;
    switch (mode) {
      case 'menu': L({ drone: 0.5, strings: 0.3, choir: 0.08 }); setParam(this.strLP.frequency, 900, this.a.now, 1); break;
      case 'briefing': L({ tc: 2 }); this.startBriefingFile(); break;
      case 'freefall': L({ pulse: 0.45, drone: 0.2, tc: 1.5 }); this.pulseLFO.frequency.value = 4; break;
      case 'tow': L({ pulse: 0.5, drone: 0.2 }); break;
      case 'traverse': L({ drone: 0.45, pulse: 0.08 }); break;
      case 'stealth': L({ drone: 0.5, strings: 0.1 }); setParam(this.strLP.frequency, 500, this.a.now, 1); this.applyIntensity(); break;
      case 'recovery': L({ strings: 0.6, drone: 0.3, tc: 0.6 }); setParam(this.strLP.frequency, 3500, this.a.now, 4); this.prog = PROG.minor; this.barLen = 2; break;
      case 'sunrise': L({ strings: 0.7, choir: 0.35, tc: 3 }); this.prog = PROG.sunrise; this.barLen = 4; setParam(this.strLP.frequency, 2200, this.a.now, 3); break;
      case 'silence': case 'lobby': case 'off': default: L({ tc: 1.2 });
    }
    this.nextBar = this.a.now;
    this.applyScore(mode === 'sunrise' ? 3 : mode === 'recovery' ? 0.6 : 1.5);
  }
  setIntensity(x) { this.intensity = Math.max(0, Math.min(1, x)); this.applyIntensity(); }
  applyIntensity() {
    const x = this.intensity;
    if (this.mode === 'stealth' || this.mode === 'alarm') {
      // 0 = stealth drone, 1 = Alarm: 120 bpm arpeggio pulse and strings
      this.layer('drone', 0.5 - x * 0.15, 1); this.layer('arp', x > 0.5 ? 0.45 * Math.min(1, (x - 0.5) * 2.5) : 0, 0.8); this.layer('strings', 0.1 + x * 0.25, 1.5);
      this.arpOn = x > 0.5;
      setParam(this.strLP.frequency, 500 + x * 1800, this.a.now, 1);
    } else if (this.mode === 'tow') {
      setParam(this.pulseLFO.frequency, 4 + x * 6, this.a.now, 0.3); setParam(this.pulseLP.frequency, 300 + x * 1500, this.a.now, 0.3); this.layer('pulse', 0.35 + x * 0.3, 0.3);
    } else if (this.mode === 'briefing') {
      setParam(this.strLP.frequency, 600 + x * 3000, this.a.now, 2);
      setParam(this.droneLP.frequency, 500 + x * 500, this.a.now, 2);
    }
    if (this.scoring && !this.cueMix) this.applyScore(0.8);
  }
  async startBriefingFile() {
    if (!this.a.manifest.music.has('briefing')) return;
    try {
      const buf = await this.a.buffer('audio/music/briefing.mp3');
      if (this.mode !== 'briefing') return;
      const s = this.a.ctx.createBufferSource(); s.buffer = buf; s.connect(this.out); s.start();
      this.file = s;
    } catch (e) { this.file = null; }
  }
  /** Timeline cues from the briefing, breaches and the ending. */
  cue(name) {
    if (!this.a.ctx) return;
    this.build();
    const a = this.a, t = a.now, H = this.layers.hits;
    const fileOn = !!this.file, S = this.scoring;
    // with the rendered score: the timeline's cues move its layers, and the hits are recorded ones
    const over = (mix, tc, restart = false) => { this.cueMix = mix; this.applyScore(tc, restart); };
    switch (name) {
      case 'drone': if (S) over({ bed: 0.55 }, 3); else if (!fileOn) this.layer('drone', 0.45, 3); break;
      case 'swell':
        if (S) { this.cueBoost = { bed: 0.95 }; this.applyScore(4); }
        else if (!fileOn) { this.layer('strings', 0.3, 4); this.setChord('Dm', 2); }
        break;
      case 'clock': if (!fileOn) { this.clockOn = true; this.layer('clock', 0.5, 0.5); this.nextClock = t; } break;
      case 'clockOff': this.clockOn = false; this.layer('clock', 0, 0.5); break;
      case 'build':
        if (S) { this.intensity = 0.6; over({ bed: 0.9, pulse: 0.8, perc: 0.5, power: 0.3 }, 4); }
        else if (!fileOn) { this.layer('strings', 0.5, 4); this.layer('choir', 0.22, 6); this.layer('pulse', 0.18, 4); this.pulseLFO.frequency.value = 3.33; this.intensity = 0.6; this.applyIntensity(); }
        break;
      case 'drop':
        this.clockOn = false;
        if (S) { this.layer('clock', 0, 0.3); this.intensity = 0.3; this.cueBoost = null; over({ bed: 0.45 }, 0.25); }
        else if (!fileOn) { for (const k of ['strings', 'choir', 'pulse', 'arp', 'clock']) this.layer(k, 0, 0.3); this.prog = PROG.hold; this.setChord('Dm'); this.layer('drone', 0.4, 0.5); }
        break;
      case 'riser': if (!fileOn && !this.hit('riser')) this.riser(t, 8); break;
      case 'braam': if (!fileOn && !this.hit('hit_braam')) this.braam(H, t, 1.0); break;
      case 'drum': if (!fileOn && !this.hit('hit_drum', 0.9)) this.taiko(H, t, 0.8); break;
      case 'slam': if (!fileOn && !this.hit('hit_slam')) { this.taiko(H, t, 1.0); this.subDrop(H, t); this.braam(H, t, 0.8); } break;
      case 'bigHit': case 'greenLight':
        if (!fileOn) {
          if (!this.hit('hit_big')) {
            this.braam(H, t, 1.2); this.taiko(H, t, 1.0); this.taiko(H, t + 0.25, 0.7); this.subDrop(H, t);
            a.burst(H, t, { dur: 2.5, filter: 'highpass', freq: 5000, gain: 0.25 }); // cymbal wash
          }
          if (S) { this.mode = 'ramp'; over({ bed: 1, pulse: 1, perc: 1, power: 1 }, 0, true); }   // the whole orchestra, from bar one
          else {
            this.prog = PROG.minor; this.setChord('Dm', 0.05); this.layer('strings', 0.7, 0.05); this.layer('choir', 0.45, 0.05);
            setParam(this.strLP.frequency, 4000, t, 0.05);
          }
        }
        setTimeout(() => { if (this.mode === 'briefing' || this.mode === 'ramp') this.setMode('freefall'); }, 2600);
        this.mode = 'ramp';
        break;
      case 'breach': if (!this.hit('hit_breach')) { this.timpani(H, t, 1.0); this.timpani(H, t + 0.18, 0.6); } break;
      case 'tick': this.clickTick(this.layers.clock, t, 0); break;
      default: break;
    }
  }
  // instruments
  taiko(out, t, g) { this.a.tone(out, t, { f0: 60, f1: 35, dur: 0.9, gain: 0.9 * g, attack: 0.004 }); this.a.burst(out, t, { dur: 0.08, filter: 'lowpass', freq: 1500, gain: 0.5 * g }); }
  timpani(out, t, g) { this.a.tone(out, t, { f0: 110, f1: 58, dur: 1.4, gain: 0.8 * g }); this.a.tone(out, t, { f0: 165, f1: 90, dur: 0.8, gain: 0.2 * g }); this.a.burst(out, t, { dur: 0.05, filter: 'lowpass', freq: 900, gain: 0.3 * g }); }
  subDrop(out, t) { this.a.tone(out, t, { f0: 62, f1: 24, dur: 2.2, gain: 0.9 }); }
  braam(out, t, g) {
    const ctx = this.a.ctx, lp = ctx.createBiquadFilter(), vg = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = 2; lp.frequency.setValueAtTime(100, t); lp.frequency.exponentialRampToValueAtTime(1800, t + 0.6); lp.frequency.exponentialRampToValueAtTime(300, t + 3);
    vg.gain.setValueAtTime(0.0001, t); vg.gain.exponentialRampToValueAtTime(0.35 * g, t + 0.08); vg.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    lp.connect(vg); vg.connect(out);
    for (const [f, d] of [[NOTE.D1, 0], [NOTE.D2, -6], [NOTE.D2, 7], [NOTE.A1, 3], [NOTE.D3, -4]]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + 3.3); }
    setTimeout(() => vg.disconnect(), 4000);
  }
  riser(t, dur) {
    const a = this.a, H = this.layers.hits;
    a.burst(H, t, { dur, freq: 200, freq2: 5000, q: 1.5, gain: 0.3, attack: dur * 0.9, noise: 'pink' });
    a.tone(H, t, { type: 'sawtooth', f0: NOTE.D3, f1: NOTE.D3 * 4, dur, gain: 0.06, attack: dur * 0.9 });
  }
  clickTick(out, t, beat) { this.a.burst(out, t, { dur: 0.012, filter: 'highpass', freq: beat % 2 ? 2600 : 3400, gain: 0.35 }); this.a.burst(out, t, { dur: 0.03, freq: beat % 2 ? 900 : 1200, q: 6, gain: 0.15 }); }
  arpNote(t) {
    const ch = CHORDS[this.chord || 'Dm'];
    const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
    const f = NOTE[ch[pattern[this.arpStep % 8]]] * (this.arpStep % 16 >= 8 ? 2 : 1);
    const ctx = this.a.ctx, o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.Q.value = 5; lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(300, t + 0.11);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(lp); lp.connect(g); g.connect(this.layers.arp); o.start(t); o.stop(t + 0.15);
    this.arpStep++;
  }
  tick(now) {
    if (!this.built) return;
    for (const k in this.sets) this.sets[k].tick(now);
    const ahead = now + 0.15;
    if (this.nextBar <= ahead && this.mode !== 'off' && !this.scoring) {
      if (this.prog.length > 1) { this.setChord(this.prog[this.chordIdx % this.prog.length], 0.6); this.chordIdx++; }
      this.nextBar = Math.max(this.nextBar, now) + this.barLen;
    }
    if (this.clockOn) while (this.nextClock < ahead) { this.clickTick(this.layers.clock, Math.max(now, this.nextClock), this.clockBeat++); this.nextClock += 0.6; } // 100 bpm
    if (this.arpOn) while (this.nextArp < ahead) { this.arpNote(Math.max(now, this.nextArp)); this.nextArp += 0.125; } // 16ths at 120 bpm
    else this.nextArp = now;
  }
}

export const Audio = new AudioSystem();
export { SFX as SFX_LIST, LOOPS as LOOP_LIST };

// ---------------------------------------------------------------- debug sound board (?debug=audio)
export function soundBoard() {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;inset:12px;z-index:70;overflow:auto;background:rgba(6,10,16,0.92);color:#fff;font:12px var(--mono);padding:12px;border-radius:8px';
  const section = (title, items, fn) => {
    const h = document.createElement('div'); h.textContent = title; h.style.cssText = 'margin:10px 0 6px;color:#FFB547;font-weight:700'; panel.appendChild(h);
    for (const it of items) { const b = document.createElement('button'); b.textContent = it; b.style.cssText = 'margin:2px;padding:6px 8px;background:#1A2230;color:#fff;border:1px solid #33415A;border-radius:4px;font:inherit'; b.onclick = () => { Audio.init(); fn(it, b); }; panel.appendChild(b); }
  };
  section('Effects', Object.keys(SFX), (n) => Audio.sfx(n, { ring: n === 'flashbang' ? 1 : 0 }));
  section('Loops (toggle)', Object.keys(LOOPS), (n, b) => { const on = !(Audio.loops[n] && Audio.loops[n].gain > 0); Audio.loop(n, { gain: on ? 0.8 : 0, speed: 85, tension: 0.6, murmur: 0.6, pos: { x: 3, y: 0, z: -5 } }); b.style.background = on ? '#2A5A2A' : '#1A2230'; });
  section('Music modes', ['menu', 'briefing', 'freefall', 'tow', 'traverse', 'stealth', 'recovery', 'sunrise', 'off'], (m) => Audio.musicMode(m));
  section('Music intensity', ['0', '0.5', '1'], (x) => Audio.setMusic(+x));
  section('Cues', ['drone', 'swell', 'clock', 'clockOff', 'build', 'braam', 'drum', 'slam', 'riser', 'drop', 'bigHit', 'breach'], (c) => Audio.cue(c));
  section('Voice', Object.keys(LINES), (id) => Audio.say(id, { name: 'Tester' }));
  section('Filters', ['slowmo on', 'slowmo off', 'muffle 0.8', 'muffle 0', 'space cabin', 'space bay', 'space outside'], (f) => {
    const [k, v] = f.split(' ');
    if (k === 'slowmo') Audio.setSlowMo(v === 'on'); else if (k === 'muffle') Audio.setMuffle(+v); else Audio.setSpace(v);
  });
  document.body.appendChild(panel);
  return panel;
}
