"""Render SKYBREACH's orchestral score: the looping stems and one-shot hits the game mixes live.

The score is original and written out below as notes. It is played through the GeneralUser GS SoundFont (S. Christian
Collins; free for any music production) with FluidSynth, then mixed here: a hall reverb, cinematic sub hits and reversed
cymbals, levelled per suite and encoded as MP3 into audio/music/, with audio/music/score.json describing the loops.

  Mission 1, "Skybreach"  D minor, 120 bpm, 16 bars: four stems that play together in sync and are faded in and out by
                          the game (bed: low strings, basses and choir; pulse: spiccato strings and synth bass; perc:
                          taiko, timpani, concert drums; power: the horn theme, trumpets, trombones, choir, high strings).
  Mission 2, "Highwire"   E minor, 128 bpm, 16 bars, the same four stems around a darker horn theme.
  The gala waltz           C major, 90 bpm, a string quartet as two stems (first violin; the other three).
  Sunrise / Highwire end   a slow major resolution of the theme (D major and E major).
  Hits                     braams, the green-light hit, taiko slams, breach timpani, a riser and the reveal sting.

Loops are rendered three times over and the middle pass kept, so release tails and reverb wrap round the loop point;
each file carries a second of the loop on either side so any MP3 decoder delay still loops cleanly.

Set up (once), in a virtual environment:
    pip install mido numpy scipy soundfile
    apt-get install fluidsynth          # or your system's package; ffmpeg must also be on the path
    git clone --depth 1 https://github.com/mrbumpy409/GeneralUser-GS
Run from the repository root:
    python tools/music/score.py --sf2 GeneralUser-GS/GeneralUser-GS.sf2 [--only m1,hits]
"""
import argparse, json, os, re, subprocess, sys, tempfile, zlib

import mido
import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 48000
TPB = 960
MARGIN = 1.0           # seconds of the loop kept either side of the loop points
OUT = 'audio/music'

# ---------------------------------------------------------------- notes and chords
def n(name):
    """'D4' -> 62 (C4 = 60); 'Bb1', 'F#3'."""
    m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', name)
    return {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[m[1]] + {'#': 1, 'b': -1, '': 0}[m[2]] + (int(m[3]) + 1) * 12


# upper four voices (close, voice-led) and the bass, by chord
VOICING = {
    'Dm': ('D3 F3 A3 D4', 'D2'), 'Bb': ('D3 F3 Bb3 D4', 'Bb1'), 'Gm': ('D3 G3 Bb3 D4', 'G1'), 'A': ('C#3 E3 A3 C#4', 'A1'),
    'C': ('E3 G3 C4 E4', 'C2'), 'Em': ('E3 G3 B3 E4', 'E2'), 'G': ('D3 G3 B3 D4', 'G1'), 'D': ('D3 F#3 A3 D4', 'D2'),
    'Am': ('E3 A3 C4 E4', 'A1'), 'B': ('D#3 F#3 B3 D#4', 'B1'), 'F': ('F3 A3 C4 F4', 'F1'),
    # the sunrise (D major)
    'DM': ('D3 F#3 A3 D4', 'D2'), 'A/C#': ('C#3 E3 A3 C#4', 'C#2'), 'Bm': ('D3 F#3 B3 D4', 'B1'), 'GM': ('D3 G3 B3 D4', 'G1'),
    'D/F#': ('D3 F#3 A3 D4', 'F#1'), 'Em7': ('D3 G3 B3 E4', 'E2'), 'AM': ('C#3 E3 A3 C#4', 'A1'),
}
def chord(name, shift=0):
    up, bass = VOICING[name]
    return [n(x) + shift for x in up.split()], n(bass) + shift


def melody(spec, shift=0):
    """'D4 2, A4 1.5, - 1' -> [(beat, beats, pitch)] ('-' rests)."""
    out, b = [], 0.0
    for tok in spec.replace('|', ',').split(','):
        tok = tok.strip()
        if not tok:
            continue
        p, d = tok.split()
        if p != '-':
            out.append((b, float(d), n(p) + shift))
        b += float(d)
    return out


# ---------------------------------------------------------------- instruments
GM = {  # (bank, program) in GeneralUser GS
    'strings': (0, 49), 'fast': (0, 48), 'trem': (0, 44), 'pizz': (0, 45), 'violin': (0, 40), 'viola': (0, 41), 'cello': (0, 42),
    'contrabass': (0, 43), 'harp': (0, 46), 'choir': (0, 52), 'oohs': (0, 53), 'trumpet': (0, 56), 'trombone': (0, 57),
    'tuba': (0, 58), 'horns': (0, 60), 'brass': (0, 61), 'taiko': (0, 116), 'bassdrum': (8, 116), 'synbass': (1, 38),
    'synstr': (0, 50), 'kit': (128, 48),
}
# orchestral kit notes
SNARE, CYMBAL, CYMBAL2, HAT, TIMP = 38, 57, 59, 27, {'F': 41, 'F#': 42, 'G': 43, 'G#': 44, 'A': 45, 'Bb': 46, 'A#': 46, 'B': 47,
                                                     'C': 48, 'C#': 49, 'D': 50, 'D#': 51, 'E': 52}
def timp(pitch):
    """Timpani note in the orchestral kit for a pitch class (F2 to E3)."""
    names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']
    return TIMP[names[pitch % 12]]


class Part:
    """One instrument's notes, rendered alone so it can be balanced, filtered and sent to the hall separately."""
    def __init__(self, name, inst, pan=64, db=-22, send=0.3, hp=0, lp=0, jitter=0.008, vel_jitter=6):
        # db: the part's level while it plays (RMS over its sounding moments), so the balance is written into the score
        # rather than left to how loud each SoundFont preset happens to be
        self.name, self.inst, self.pan, self.db, self.send, self.hp, self.lp = name, inst, pan, db, send, hp, lp
        self.jitter, self.vel_jitter = jitter, vel_jitter
        self.notes, self.ccs = [], []
        self.rng = np.random.default_rng(zlib.crc32(name.encode()))

    def note(self, beat, beats, pitch, vel, legato=1.0):
        self.notes.append([beat, beats * legato, int(pitch), int(vel)])
        return self

    def ramp(self, cc, b0, b1, v0, v1, step=0.125):
        k = max(1, int(round((b1 - b0) / step)))
        for i in range(k + 1):
            self.ccs.append((b0 + (b1 - b0) * i / k, cc, int(round(v0 + (v1 - v0) * i / k))))
        return self

    def cc(self, beat, cc, v):
        self.ccs.append((beat, cc, int(v)))
        return self

    def midi(self, bpm, reps, loop_beats, end_beats):
        """A MIDI file of this part, repeated reps times every loop_beats (the same humanisation each pass)."""
        spb = 60 / bpm
        drums = self.inst == 'kit'
        ch = 9 if drums else 0
        bank, prog = GM[self.inst]
        # humanise once: a little timing and velocity variation, kept identical on every pass of the loop
        ev = []
        notes = sorted(self.notes)
        for b, d, p, v in notes:
            dt = self.rng.normal(0, self.jitter / 3) / spb if self.jitter else 0
            dv = self.rng.normal(0, self.vel_jitter / 2) if self.vel_jitter else 0
            ev.append([max(0, b + dt), d, p, int(np.clip(v + dv, 1, 127))])
        # a note never runs into the next one on the same key
        by = {}
        for e in ev:
            by.setdefault(e[2], []).append(e)
        for lst in by.values():
            lst.sort()
            for a, b in zip(lst, lst[1:]):
                a[1] = min(a[1], b[0] - a[0] - 0.02)
        msgs = []
        for r in range(reps):
            off = r * loop_beats
            for b, d, p, v in ev:
                if d <= 0:
                    continue
                msgs.append((b + off, 1, mido.Message('note_on', channel=ch, note=p, velocity=v)))
                msgs.append((b + off + d, 0, mido.Message('note_off', channel=ch, note=p, velocity=0)))
            for b, c, v in self.ccs:
                if c == 'bend':
                    msgs.append((b + off, 0, mido.Message('pitchwheel', channel=ch, pitch=int(v))))
                else:
                    msgs.append((b + off, 0, mido.Message('control_change', channel=ch, control=c, value=v)))
        head = [mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(bpm), time=0)]
        if not drums:
            head += [mido.Message('control_change', channel=ch, control=0, value=bank),
                     mido.Message('control_change', channel=ch, control=32, value=0)]
        head += [mido.Message('program_change', channel=ch, program=prog),
                 mido.Message('control_change', channel=ch, control=7, value=110),
                 mido.Message('control_change', channel=ch, control=10, value=self.pan),
                 mido.Message('control_change', channel=ch, control=11, value=127),
                 mido.Message('control_change', channel=ch, control=91, value=0),
                 mido.Message('control_change', channel=ch, control=93, value=0),
                 # pitch-bend range: an octave, for the riser's slide
                 mido.Message('control_change', channel=ch, control=101, value=0), mido.Message('control_change', channel=ch, control=100, value=0),
                 mido.Message('control_change', channel=ch, control=6, value=12), mido.Message('control_change', channel=ch, control=38, value=0)]
        # an idle message at the end keeps the renderer going until every release has died away
        msgs.append((end_beats, 0, mido.Message('control_change', channel=ch, control=7, value=110)))
        msgs.sort(key=lambda m: (m[0], m[1]))
        mf = mido.MidiFile(type=0, ticks_per_beat=TPB)
        tr = mido.MidiTrack()
        mf.tracks.append(tr)
        for m in head:
            tr.append(m)
        last = 0
        for b, _, m in msgs:
            t = int(round(b * TPB))
            tr.append(m.copy(time=max(0, t - last)))
            last = max(last, t)
        return mf


# ---------------------------------------------------------------- rendering
class Renderer:
    def __init__(self, sf2):
        self.sf2 = sf2
        self.tmp = tempfile.mkdtemp(prefix='score-')

    def part(self, p, bpm, reps, loop_beats, seconds):
        end_beats = seconds * bpm / 60
        mid = os.path.join(self.tmp, 'p.mid')
        wav = os.path.join(self.tmp, 'p.wav')
        p.midi(bpm, reps, loop_beats, end_beats).save(mid)
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.5', '-r', str(SR), '-O', 'float', '-T', 'wav',
                        '-o', 'synth.reverb.active=0', '-o', 'synth.chorus.active=0', '-o', 'synth.polyphony=1024',
                        '-F', wav, self.sf2, mid], check=True, capture_output=True)
        y, sr = sf.read(wav, dtype='float32', always_2d=True)
        assert sr == SR
        n_ = int(seconds * SR)
        if len(y) < n_:
            y = np.vstack([y, np.zeros((n_ - len(y), 2), np.float32)])
        y = y[:n_]
        if p.hp:
            y = sosfilt(butter(2, p.hp, 'highpass', fs=SR, output='sos'), y, axis=0)
        if p.lp:
            y = sosfilt(butter(2, p.lp, 'lowpass', fs=SR, output='sos'), y, axis=0)
        return at_level(y, p.db)


def hall(rt=2.4, length=3.6, predelay=0.024, seed=11, size=1.0):
    """A stereo concert-hall impulse response: early reflections, then a diffuse tail that darkens as it decays."""
    rng = np.random.default_rng(seed)
    n_ = int(length * SR)
    t = np.arange(n_) / SR
    ir = np.zeros((n_, 2))
    bands = [(0, 220, 1.3), (220, 1500, 1.0), (1500, 5000, 0.72), (5000, 0, 0.42)]
    for c in range(2):
        noise = rng.standard_normal(n_)
        tail = np.zeros(n_)
        for lo, hi, k in bands:
            if lo and hi:
                sos = butter(3, [lo, hi], 'bandpass', fs=SR, output='sos')
            elif hi:
                sos = butter(3, hi, 'lowpass', fs=SR, output='sos')
            else:
                sos = butter(3, lo, 'highpass', fs=SR, output='sos')
            tail += sosfilt(sos, noise) * np.exp(-6.91 * t / (rt * k))
        tail *= np.clip(t / (0.07 * size), 0, 1) ** 2          # the diffuse field builds up
        ir[:, c] = tail * 0.6
        for _ in range(14):                                       # early reflections off the walls
            d = rng.uniform(0.006, 0.085) * size
            i = int(d * SR)
            ir[i, c] += rng.uniform(0.25, 0.7) * np.exp(-d * 18) * rng.choice([-1, 1])
    pre = int(predelay * SR)
    ir = np.vstack([np.zeros((pre, 2)), ir])
    return (ir / np.sqrt((ir ** 2).sum() / 2)).astype(np.float32)


def active_db(x):
    """Loudness while sounding: the RMS of the 50 ms frames within 40 dB of the loudest."""
    f = int(0.05 * SR)
    m = len(x) // f
    if m == 0:
        return -120.0
    e = (x[:m * f] ** 2).reshape(m, f, -1).mean(axis=(1, 2))
    if e.max() <= 0:
        return -120.0
    on = e[e > e.max() * 1e-4]
    return 10 * np.log10(on.mean())


def at_level(x, db):
    cur = active_db(x)
    return (x * 10 ** ((db - cur) / 20) if cur > -120 else x).astype(np.float32)


def reverb(x, ir):
    return np.stack([fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], axis=1).astype(np.float32)


def glue(x, thr_db=-16, ratio=2.5, tc=0.04):
    """Bus compression: a smooth RMS envelope pulls the loud moments down so the stem sits dense."""
    e = np.sqrt(lfilter([1 - np.exp(-1 / (tc * SR))], [1, -np.exp(-1 / (tc * SR))], (x ** 2).mean(axis=1)) + 1e-12)
    over = np.maximum(0, 20 * np.log10(e) - thr_db)
    g = 10 ** (-over * (1 - 1 / ratio) / 20)
    return (x * g[:, None]).astype(np.float32)


# ---------------------------------------------------------------- sound design (the hybrid layers)
def sub_boom(dur=2.6, f0=58, f1=27):
    t = np.arange(int(dur * SR)) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 3.2)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.tanh(1.6 * np.sin(ph)) / np.tanh(1.6) * np.exp(-t * 1.6) * np.minimum(1, t / 0.004)
    return np.stack([y, y], axis=1).astype(np.float32)


def saw_stack(freqs, dur, seed=3):
    """Detuned sawtooths (the synth half of a braam)."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(dur * SR)) / SR
    out = np.zeros((len(t), 2))
    for f in freqs:
        for c in range(2):
            d = f * (1 + rng.uniform(-0.006, 0.006))
            out[:, c] += 2 * ((t * d + rng.uniform()) % 1) - 1
    return out / len(freqs)


def swept(x, cutoffs, env):
    """A filter sweep without a time-varying filter: crossfade copies low-passed at fixed cut-offs, led by env (0..1)."""
    copies = [sosfilt(butter(2, f, 'lowpass', fs=SR, output='sos'), x, axis=0) for f in cutoffs]
    pos = np.clip(env, 0, 1) * (len(copies) - 1)
    out = np.zeros_like(x)
    for i, c in enumerate(copies):
        w = np.clip(1 - np.abs(pos - i), 0, 1)
        out += c * w[:, None]
    return out


def synth_braam(root_hz, dur=3.4):
    t = np.arange(int(dur * SR)) / SR
    x = saw_stack([root_hz, root_hz * 2, root_hz * 3, root_hz * 2 * 1.003], dur)
    env = np.minimum(1, t / 0.12) * np.exp(-np.maximum(0, t - 0.5) * 1.1)
    sweep = np.minimum(1, t / 0.5) * np.exp(-np.maximum(0, t - 0.5) * 0.8)
    y = swept(x, [180, 500, 1400, 3200], sweep) * env[:, None]
    return (np.tanh(2.2 * y) / np.tanh(2.2) * 0.55).astype(np.float32)


def noise_riser(dur):
    rng = np.random.default_rng(5)
    t = np.arange(int(dur * SR)) / SR
    x = rng.standard_normal((len(t), 2))
    x = sosfilt(butter(1, 2500, 'lowpass', fs=SR, output='sos'), x, axis=0)     # pink-ish
    hp = [sosfilt(butter(2, f, 'highpass', fs=SR, output='sos'), x, axis=0) for f in (200, 900, 3000)]
    k = (t / dur)
    y = hp[0] * np.clip(1 - 2 * k, 0, 1)[:, None] + hp[1] * np.clip(1 - np.abs(2 * k - 1), 0, 1)[:, None] + hp[2] * np.clip(2 * k - 1, 0, 1)[:, None]
    return (y * (k ** 2.2)[:, None] * 0.35).astype(np.float32)


def place(dst, src, at):
    i = int(at * SR)
    if i >= len(dst):
        return
    m = min(len(src), len(dst) - i)
    dst[i:i + m] += src[:m]


# ---------------------------------------------------------------- the suites
class Suite:
    def __init__(self, sid, bpm, bars, beats_per_bar=4):
        self.id, self.bpm, self.bars, self.bpb = sid, bpm, bars, beats_per_bar
        self.beats = bars * beats_per_bar
        self.stems = {}
        self.design = {}           # sound-design layers per stem: [(seconds into the loop, stereo array)]
        self.reverse_cymbals = []  # reversed cymbals in the perc stem, ending at these times

    @property
    def period(self):
        return self.beats * 60 / self.bpm


def m1_parts():
    """Mission 1, 'Skybreach': D minor, 120 bpm."""
    S = Suite('m1', 120, 16)
    prog = ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A', 'Dm', 'Dm', 'Bb', 'C', 'Gm', 'Bb', 'A', 'A']
    theme = ('D4 2, A4 1.5, G4 0.5 | F4 1.5, E4 0.5, D4 1, E4 1 | F4 2, Bb4 1.5, A4 0.5 | F4 3, D4 1 |'
             'G4 2, D5 1.5, C5 0.5 | Bb4 1.5, A4 0.5, G4 1, Bb4 1 | A4 3, C#5 1 | E5 2, D5 1, C#5 1 |'
             'D5 3, A4 1 | F5 2, E5 1, D5 1 | D5 2, F5 1.5, E5 0.5 | E5 2, G5 1.5, F5 0.5 |'
             'D5 3, Bb4 1 | F5 2, D5 2 | E5 2, C#5 1, A4 1 | A4 4')
    mel = melody(theme)
    # --- bed: low strings, basses, a soft choir
    strings = Part('m1 bed strings', 'strings', pan=60, db=-22, send=0.35, hp=60)
    basses = Part('m1 bed basses', 'contrabass', pan=78, db=-24, send=0.25)
    celli = Part('m1 bed celli', 'cello', pan=84, db=-27, send=0.3)
    oohs = Part('m1 bed oohs', 'oohs', pan=64, db=-30, send=0.55, hp=150)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        v = 70 if i < 8 else 80
        for p in up:
            strings.note(b, 4, p, v, 1.02)
        basses.note(b, 4, bass, 88, 1.0)
        celli.note(b, 4, bass + 12, 72, 1.0)
        for p in up[1:]:
            oohs.note(b, 4, p + 12, 50 if i < 8 else 60, 1.02)
    for k in range(0, 16, 2):
        strings.ramp(11, k * 4, k * 4 + 4, 88, 118).ramp(11, k * 4 + 4, k * 4 + 8, 118, 96)
    S.stems['bed'] = [strings, basses, celli, oohs]
    # --- pulse: spiccato low strings in a 3-3-2 sixteenth pattern, violins' arpeggio, synth bass
    spic = Part('m1 pulse spiccato', 'fast', pan=74, db=-21, send=0.22, hp=70, jitter=0.004)
    pat = [0, 0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 7, 0, 0, 12, 7]
    acc = {0, 3, 6, 8, 11, 14}
    vio = Part('m1 pulse violins', 'fast', pan=36, db=-26, send=0.3, hp=200, jitter=0.004)
    sb = Part('m1 pulse synth bass', 'synbass', pan=64, db=-25, send=0.05, lp=1800, jitter=0.002)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        for s in range(16):
            spic.note(b + s / 4, 0.2, bass + 12 + pat[s], 110 if s in acc else 72)
        if i >= 4:
            arp = [up[1], up[2], up[3], up[1] + 12, up[3], up[2], up[3], up[1] + 12]
            for s, p in enumerate(arp):
                vio.note(b + s / 2, 0.4, p + 12, (78 if i < 8 else 92) + (8 if s % 4 == 0 else 0))
        for s in range(8):
            sb.note(b + s / 2, 0.42, bass + (12 if s == 6 else 0), 100 if s in (0, 3, 6) else 84)
    S.stems['pulse'] = [spic, vio, sb]
    # --- perc: taiko ensemble, concert bass drum, snare rolls, timpani, cymbals
    taiko = Part('m1 perc taiko', 'taiko', pan=64, db=-17, send=0.28, jitter=0.003)
    bd = Part('m1 perc bass drum', 'bassdrum', pan=64, db=-22, send=0.3, jitter=0.002)
    kit = Part('m1 perc kit', 'kit', pan=64, db=-21, send=0.32, jitter=0.003)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        hits = {0: (36, 122), 10: (36, 110), 3: (41, 92), 8: (41, 100), 14: (43, 96)}
        if i % 2:
            hits[6] = (38, 104)
        for s, (p, v) in hits.items():
            taiko.note(b + s / 4, 1.0, p, v)
        if i % 4 == 3:
            for k, p in enumerate([45, 43, 41, 38]):
                taiko.note(b + 3 + k / 4, 0.5, p, 82 + k * 11)
        if i % 2 == 0:
            bd.note(b, 2, 36, 118)
        kit.note(b, 1.5, timp(bass), 104 if i % 2 == 0 else 86)
        if i >= 8 and i not in (7, 15):
            kit.note(b + 1, 0.2, SNARE, 58).note(b + 3, 0.2, SNARE, 62)
        if i in (7, 15):                                     # rolls into the phrase: snare and timpani on A
            for k in range(32):
                kit.note(b + k / 8, 0.12, SNARE, int(26 + k * 2.6))
            for k in range(16):
                kit.note(b + 2 + k / 8, 0.12, timp(n('A2')), int(50 + k * 4.5))
        if i in (0, 8):
            kit.note(b, 4, CYMBAL, 112)
    S.stems['perc'] = [taiko, bd, kit]
    S.design['perc'] = [(0.0, at_level(sub_boom(2.4, 60, 28), -19)), (S.period / 2, at_level(sub_boom(2.4, 60, 28), -21))]
    S.reverse_cymbals = [S.period / 2, S.period]             # reversed cymbals land on bars 9 and 1
    # --- power: the theme (horns, then horns, trumpets and violins an octave up), trombones, tuba, choir, high strings
    horns = Part('m1 power horns', 'horns', pan=50, db=-17, send=0.38, hp=90)
    bones = Part('m1 power trombones', 'trombone', pan=86, db=-20, send=0.32, hp=60)
    tuba = Part('m1 power tuba', 'tuba', pan=80, db=-25, send=0.28)
    tpts = Part('m1 power trumpets', 'trumpet', pan=70, db=-23, send=0.38, hp=200)
    vlns = Part('m1 power violins', 'strings', pan=34, db=-21, send=0.42, hp=200)
    choir = Part('m1 power choir', 'choir', pan=64, db=-21, send=0.55, hp=150)
    trem = Part('m1 power tremolo', 'trem', pan=30, db=-30, send=0.45, hp=300)
    stabs = Part('m1 power stabs', 'brass', pan=58, db=-25, send=0.3, hp=120, jitter=0.003)
    for b, d, p in mel:
        bar = int(b // 4)
        if bar < 8:
            horns.note(b, d, p, 100, 1.02)
            bones.note(b, d, p - 12, 92, 1.02)
        else:
            horns.note(b, d, p, 116, 1.02)
            tpts.note(b, d, p, 100, 1.0)
            vlns.note(b, d, p, 104, 1.03)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        if i < 8:
            for p in up[2:]:
                trem.note(b, 4, p + 24, 58, 1.02)
        else:
            for p in (bass + 12, bass + 19):
                bones.note(b, 2, p, 108, 1.0).note(b + 2, 2, p, 90, 1.0)
            tuba.note(b, 4, bass, 104, 1.0)
            for p in up:
                choir.note(b, 4, p + 12, 92, 1.02)
            for s in (6, 10):
                for p in up[1:]:
                    stabs.note(b + s / 4, 0.35, p + 12, 96)
    horns.ramp(11, 0, 32, 96, 120).ramp(11, 32, 64, 112, 127)
    S.stems['power'] = [horns, bones, tuba, tpts, vlns, choir, trem, stabs]
    return S


def m2_parts():
    """Mission 2, 'Highwire': E minor, 128 bpm, the ostinato the procedural score used."""
    S = Suite('m2', 128, 16)
    prog = ['Em', 'Em', 'C', 'C', 'G', 'G', 'D', 'D', 'Em', 'C', 'G', 'D', 'Em', 'C', 'Am', 'B']
    theme = ('E4 1.5, F#4 0.5, G4 1, B4 1 | C5 2, B4 1, G4 1 | D5 1.5, B4 0.5, G4 1, D4 1 | F#4 3, A4 1 |'
             'G4 1.5, F#4 0.5, E4 1, B3 1 | E4 2, G4 1, C5 1 | C5 1.5, B4 0.5, A4 1, E4 1 | D#4 2, F#4 1, B4 1')
    mel = [(b + 32, d, p) for b, d, p in melody(theme)]
    minor = {'Em', 'Am'}
    strings = Part('m2 bed strings', 'strings', pan=60, db=-22, send=0.35, hp=60)
    basses = Part('m2 bed basses', 'contrabass', pan=78, db=-23, send=0.25)
    oohs = Part('m2 bed oohs', 'oohs', pan=64, db=-30, send=0.55, hp=150)
    pad = Part('m2 bed synth strings', 'synstr', pan=64, db=-29, send=0.4, hp=120, lp=5000)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        for p in up:
            strings.note(b, 4, p, 72 if i < 8 else 80, 1.02)
        basses.note(b, 4, bass, 90)
        for p in up[1:]:
            oohs.note(b, 4, p + 12, 52, 1.02)
        for p in up[::2]:
            pad.note(b, 4, p + 12, 60, 1.02)
    for k in range(0, 16, 4):
        strings.ramp(11, k * 4, k * 4 + 8, 90, 120).ramp(11, k * 4 + 8, k * 4 + 16, 120, 92)
    S.stems['bed'] = [strings, basses, oohs, pad]
    ost = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 7, 0, 12, 10]
    sb = Part('m2 pulse synth bass', 'synbass', pan=64, db=-22, send=0.05, lp=2000, jitter=0.002)
    spic = Part('m2 pulse spiccato', 'fast', pan=72, db=-23, send=0.22, hp=80, jitter=0.004)
    pizz = Part('m2 pulse pizzicato', 'pizz', pan=40, db=-27, send=0.3, hp=150, jitter=0.004)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        pat = ost if c in minor else ost[:15] + [7]
        for s in range(16):
            sb.note(b + s / 4, 0.22, bass + pat[s], 104 if s % 4 == 0 else 86)
            spic.note(b + s / 4, 0.2, bass + 12 + pat[s], 104 if s in (0, 6, 12) else 70)
        for s in (2, 6, 10, 14):
            pizz.note(b + s / 4, 0.3, up[1 + (s // 4) % 3] + 12, 86)
    S.stems['pulse'] = [sb, spic, pizz]
    taiko = Part('m2 perc taiko', 'taiko', pan=64, db=-17, send=0.26, jitter=0.003)
    bd = Part('m2 perc bass drum', 'bassdrum', pan=64, db=-22, send=0.28, jitter=0.002)
    kit = Part('m2 perc kit', 'kit', pan=64, db=-21, send=0.3, jitter=0.003)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        for s, (p, v) in {0: (36, 124), 10: (36, 112), 6: (40, 96), 14: (40, 100)}.items():
            taiko.note(b + s / 4, 1.0, p, v)
        bd.note(b, 2, 36, 116)
        kit.note(b + 1, 0.2, SNARE, 92).note(b + 3, 0.2, SNARE, 98)
        if i >= 8:
            for s in range(1, 16, 2):
                kit.note(b + s / 4, 0.1, HAT, 40 + (s % 4 == 3) * 14)
        kit.note(b, 1.2, timp(bass), 100)
        if i % 4 == 3:
            for k, p in enumerate([45, 43, 41, 38, 36, 36]):
                taiko.note(b + 2.5 + k / 4, 0.5, p, 84 + k * 7)
        if i in (0, 8):
            kit.note(b, 4, CYMBAL, 112)
    S.stems['perc'] = [taiko, bd, kit]
    S.design['perc'] = [(0.0, at_level(sub_boom(2.2, 62, 30), -19)), (S.period / 2, at_level(sub_boom(2.2, 62, 30), -21))]
    S.reverse_cymbals = [S.period / 2, S.period]
    horns = Part('m2 power horns', 'horns', pan=50, db=-17, send=0.38, hp=90)
    bones = Part('m2 power trombones', 'trombone', pan=86, db=-19, send=0.3, hp=60, jitter=0.003)
    tuba = Part('m2 power tuba', 'tuba', pan=80, db=-24, send=0.26, jitter=0.003)
    vlns = Part('m2 power violins', 'strings', pan=34, db=-21, send=0.42, hp=200)
    choir = Part('m2 power choir', 'choir', pan=64, db=-22, send=0.55, hp=150)
    trem = Part('m2 power tremolo', 'trem', pan=30, db=-30, send=0.45, hp=300)
    stabs = Part('m2 power stabs', 'brass', pan=58, db=-25, send=0.3, hp=120, jitter=0.003)
    for b, d, p in mel:
        horns.note(b, d, p, 114, 1.02)
        bones.note(b, d, p - 12, 100, 1.02)
        vlns.note(b, d, p + 12, 98, 1.03)
    for i, c in enumerate(prog):
        up, bass = chord(c)
        b = i * 4
        if i < 8:
            for s in (0, 3, 6):                              # the low brass 'spy' hits
                for p in (bass + 12, bass + 19, bass + 24):
                    bones.note(b + s / 4, 0.55, p, 112 if s == 0 else 100)
                tuba.note(b + s / 4, 0.55, bass, 106)
            for p in up[2:]:
                trem.note(b, 4, p + 24, 56, 1.02)
            if i % 2:
                for p in up[1:]:
                    stabs.note(b + 2.5, 0.3, p + 12, 100)
        else:
            tuba.note(b, 4, bass, 100)
            for p in up:
                choir.note(b, 4, p + 12, 88, 1.02)
            for s in (6, 14):
                for p in up[1:]:
                    stabs.note(b + s / 4, 0.3, p + 12, 92)
    S.stems['power'] = [horns, bones, tuba, vlns, choir, trem, stabs]
    return S


def gala_parts():
    """The gala's string quartet: a waltz in C at 90 bpm (the procedural score's melody, now played properly)."""
    S = Suite('gala', 90, 16, 3)
    waltz = [['E5', 'G5', 'C6'], ['C6', '-', 'B5'], ['A5', 'C6', 'A5'], ['E5', '-', 'E5'], ['F5', 'A5', 'C6'], ['C6', 'B5', 'A5'],
             ['G5', 'B5', 'D6'], ['D6', '-', 'B5'], ['C6', 'E6', 'G5'], ['G5', '-', 'E5'], ['A5', 'C6', 'E6'], ['E6', 'D6', 'C6'],
             ['A5', 'F5', 'C6'], ['C6', 'B5', 'A5'], ['G5', 'D5', 'F5'], ['E5', '-', 'D5']]
    prog = ['C', 'Am', 'F', 'G']
    vc = {'C': ('C3', 'E3', 'G4'), 'Am': ('A2', 'E3', 'C5'), 'F': ('F2', 'A3', 'C5'), 'G': ('G2', 'D4', 'B4')}
    v1 = Part('gala violin 1', 'violin', pan=40, db=-18, send=0.3, hp=180, jitter=0.012)
    cello = Part('gala cello', 'cello', pan=88, db=-22, send=0.28, hp=50, jitter=0.01)
    viola = Part('gala viola', 'viola', pan=74, db=-27, send=0.28, hp=120, jitter=0.01)
    v2 = Part('gala violin 2', 'violin', pan=54, db=-28, send=0.28, hp=180, jitter=0.01)
    for i, bar in enumerate(waltz):
        b = i * 3
        lo, mid, hi = vc[prog[i % 4]]
        cello.note(b, 2.6, n(lo), 82)
        for k in (1, 2):
            viola.note(b + k, 0.5, n(mid), 62 if k == 1 else 56)
            v2.note(b + k, 0.5, n(hi), 60 if k == 1 else 54)
        k = 0
        while k < 3:
            p = bar[k]
            held = 1
            while k + held < 3 and bar[k + held] == '-':
                held += 1
            if p != '-':
                v1.note(b + k, held, n(p), 84 if k == 0 else 74, 0.98)
            k += held
    for k in range(0, 16, 4):
        v1.ramp(11, k * 3, k * 3 + 6, 96, 122).ramp(11, k * 3 + 6, k * 3 + 12, 122, 100)
    S.stems['v1'] = [v1]
    S.stems['lower'] = [cello, viola, v2]
    return S


def ending_parts(sid, shift):
    """The theme resolved in a major key, slow: the Mission 1 sunrise (D major) and the Highwire ending (E major)."""
    S = Suite(sid, 64, 8)
    prog = ['DM', 'A/C#', 'Bm', 'GM', 'D/F#', 'Em7', 'AM', 'DM']
    theme = ('F#4 2, A4 1.5, G4 0.5 | E4 2, A4 1, C#5 1 | D5 2, B4 1.5, A4 0.5 | B4 3, A4 0.5, G4 0.5 |'
             'F#4 2, A4 1.5, D5 0.5 | E5 1.5, D5 0.5, B4 1, G4 1 | A4 2, C#5 1, E5 1 | D5 4')
    mel = melody(theme, shift)
    strings = Part(sid + ' strings', 'strings', pan=60, db=-21, send=0.45, hp=60)
    basses = Part(sid + ' basses', 'contrabass', pan=78, db=-25, send=0.35)
    celli = Part(sid + ' celli', 'cello', pan=84, db=-27, send=0.4)
    horn = Part(sid + ' horn', 'horns', pan=48, db=-19, send=0.5, hp=90, jitter=0.012)
    vlns = Part(sid + ' violins', 'strings', pan=34, db=-20, send=0.5, hp=200, jitter=0.012)
    harp = Part(sid + ' harp', 'harp', pan=28, db=-24, send=0.45, hp=100, jitter=0.01)
    oohs = Part(sid + ' choir', 'oohs', pan=64, db=-28, send=0.6, hp=150)
    for i, c in enumerate(prog):
        up, bass = chord(c, shift)
        b = i * 4
        for p in up:
            strings.note(b, 4, p, 66 if i < 4 else 76, 1.02)
        basses.note(b, 4, bass, 80)
        celli.note(b, 4, bass + 12, 66)
        arp = [bass + 12, up[1], up[2], up[3], up[1] + 12, up[2] + 12, up[3] + 12, up[2] + 12]
        for s, p in enumerate(arp):
            harp.note(b + s / 2, 1.5, p, 70 + (10 if s == 0 else 0))
        if i >= 4:
            for p in up[1:]:
                oohs.note(b, 4, p + 12, 58, 1.02)
    for b, d, p in mel:
        if b < 16:
            horn.note(b, d, p, 92, 1.02)
        else:
            vlns.note(b, d, p + 12, 92, 1.03)
            horn.note(b, d, p, 66, 1.02)
    strings.ramp(11, 0, 16, 90, 112).ramp(11, 16, 28, 112, 124).ramp(11, 28, 32, 124, 100)
    S.stems['main'] = [strings, basses, celli, horn, vlns, harp, oohs]
    return S


# ---------------------------------------------------------------- one-shot hits
def hits(R, ir):
    """Every hit: (name, seconds, parts at 60 bpm (a beat is a second), design layers [(time, array)], reversed cymbal end)."""
    out = {}

    def build(name, dur, parts, design=(), rev_cymbal=None):
        mix = np.zeros((int((dur + 3.5) * SR), 2), np.float32)
        send = np.zeros_like(mix)
        for p in parts:
            y = R.part(p, 60, 1, 0, dur + 3.5)
            mix += y
            send += y * p.send
        if rev_cymbal is not None:
            c = Part(name + ' cymbal', 'kit', db=-22, send=0.0, jitter=0, vel_jitter=0).note(0, 4, CYMBAL, 120)
            y = R.part(c, 60, 1, 0, 4.0)[::-1]
            y = y[int(0.02 * SR):]
            place(mix, y, max(0, rev_cymbal - len(y) / SR))
        for at, arr in design:
            place(mix, arr, at)
        return mix + reverb(send, ir)

    def brass_braam(root, name):
        P = []
        tuba = Part(name + ' tuba', 'tuba', db=-20, send=0.4, jitter=0, vel_jitter=0).note(0, 3, root, 127)
        bones = Part(name + ' trombones', 'trombone', pan=80, db=-17, send=0.45, jitter=0, vel_jitter=0)
        for p in (root, root + 7, root + 12):
            bones.note(0, 3, p, 127)
        horns = Part(name + ' horns', 'horns', pan=48, db=-17, send=0.5, jitter=0, vel_jitter=0)
        for p in (root + 12, root + 19, root + 24):
            horns.note(0, 3, p, 127)
        sec = Part(name + ' brass', 'brass', pan=64, db=-20, send=0.45, jitter=0, vel_jitter=0)
        for p in (root + 12, root + 19):
            sec.note(0, 3, p, 127)
        for p in (tuba, bones, horns, sec):
            p.ramp(11, 0, 0.12, 70, 127).ramp(11, 0.8, 3.0, 127, 50)
            P.append(p)
        return P

    def orchestra_stab(root, name, minor=True):
        third = 3 if minor else 4
        st = Part(name + ' stab strings', 'fast', db=-17, send=0.45, jitter=0, vel_jitter=0)
        for p in (root + 12, root + 24, root + 24 + third, root + 24 + 7, root + 36, root + 36 + third, root + 36 + 7):
            st.note(0, 0.7, p, 127)
        ch = Part(name + ' stab choir', 'choir', db=-20, send=0.6, jitter=0, vel_jitter=0)
        for p in (root + 24, root + 24 + third, root + 24 + 7, root + 36):
            ch.note(0, 2.2, p, 120)
        ch.ramp(11, 0.4, 2.2, 127, 40)
        return [st, ch]

    def drums(name, big=True):
        tk = Part(name + ' taiko', 'taiko', db=-14, send=0.35, jitter=0, vel_jitter=0)
        for p in (33, 36, 40):
            tk.note(0, 2, p, 127)
        if big:
            tk.note(0.25, 2, 36, 110).note(0.5, 2, 33, 100)
        bd = Part(name + ' bass drum', 'bassdrum', db=-18, send=0.35, jitter=0, vel_jitter=0).note(0, 3, 36, 127)
        return [tk, bd]

    D, E = n('D1'), n('E1')
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    out['hit_braam'] = build('braam', 4.0, brass_braam(D, 'braam'), [(0, at_level(synth_braam(hz(D) * 2), -19)), (0, at_level(sub_boom(2.6, 55, 27), -17))])
    for key, root, tag in (('hit_big', D, 'd'), ('hit_big_e', E, 'e')):
        k = Part(key + ' kit', 'kit', db=-18, send=0.35, jitter=0, vel_jitter=0).note(0, 4, CYMBAL, 127).note(0, 2, timp(root), 127)
        out[key] = build(key, 5.0, brass_braam(root, key) + orchestra_stab(root, key) + drums(key) + [k],
                         [(0, at_level(synth_braam(hz(root) * 2), -20)), (0, at_level(sub_boom(2.8, 58, 26), -15))])
    k = Part('slam kit', 'kit', db=-20, send=0.3, jitter=0, vel_jitter=0).note(0, 3, CYMBAL2, 120)
    out['hit_slam'] = build('slam', 3.5, drums('slam') + [k], [(0, at_level(sub_boom(2.6, 66, 24), -14))])
    out['hit_drum'] = build('drum', 2.5, drums('drum', big=False), [(0, at_level(sub_boom(1.2, 70, 36), -22))])
    for key, root in (('hit_breach', D), ('hit_breach_e', E)):
        k = Part(key + ' kit', 'kit', db=-15, send=0.3, jitter=0, vel_jitter=0).note(0, 2, timp(root), 127).note(0.18, 2, timp(root + 7), 108)
        lo = Part(key + ' low strings', 'fast', db=-18, send=0.35, jitter=0, vel_jitter=0)
        for p in (root + 12, root + 24, root + 31):
            lo.note(0, 0.45, p, 124)
        br = Part(key + ' low brass', 'trombone', db=-19, send=0.35, jitter=0, vel_jitter=0)
        for p in (root + 12, root + 19):
            br.note(0, 0.5, p, 124)
        out[key] = build(key, 3.0, [k, lo, br], [(0, at_level(sub_boom(1.4, 64, 32), -20))])
    # the riser: string tremolo sliding up an octave and swelling, a snare roll, a reversed cymbal, rising noise
    tr = Part('riser strings', 'trem', db=-18, send=0.45, hp=120, jitter=0, vel_jitter=0)
    for p in (n('D3'), n('A3'), n('D4'), n('E4'), n('A4')):
        tr.note(0, 8, p, 110)
    tr.ramp(11, 0, 8, 18, 127, 0.05)
    tr.ccs += [(k * 0.05, 'bend', int(8191 * (k * 0.05 / 8) ** 2)) for k in range(161)]     # slides up, faster at the end
    sn = Part('riser snare', 'kit', db=-22, send=0.35, jitter=0, vel_jitter=0)
    for k in range(64):
        sn.note(4 + k / 16, 0.06, SNARE, int(18 + 105 * (k / 63) ** 1.6))
    out['riser'] = build('riser', 8.0, [tr, sn], [(0, at_level(noise_riser(8.0), -24))], rev_cymbal=8.0)[:int(8.6 * SR)]
    # the reveal sting: a dissonant string and brass cluster over taiko and a sub drop
    cl = Part('sting strings', 'fast', db=-16, send=0.5, jitter=0, vel_jitter=0)
    for p in ('E4', 'F4', 'A#4', 'B4', 'E5', 'F5'):
        cl.note(0, 2.4, n(p), 124)
    cl.ramp(11, 0.3, 2.4, 127, 30)
    bc = Part('sting brass', 'brass', db=-19, send=0.45, jitter=0, vel_jitter=0)
    for p in ('E3', 'F3', 'B3'):
        bc.note(0, 1.6, n(p), 124)
    bc.ramp(11, 0.2, 1.6, 127, 30)
    k = Part('sting kit', 'kit', db=-20, send=0.3, jitter=0, vel_jitter=0).note(0, 3, CYMBAL, 120)
    out['sting_e'] = build('sting', 3.5, [cl, bc, k] + drums('sting', big=False), [(0, at_level(sub_boom(2.4, 60, 26), -16))])
    return out


# ---------------------------------------------------------------- render, level, encode
def render_suite(R, S, ir):
    """Each stem: three passes of the loop rendered, reverb applied, the middle pass kept with a margin either side."""
    P = S.period
    # the synth renders in blocks of 64 samples: a loop that is not a whole number of blocks long would not repeat exactly
    if abs(P * SR / 64 - round(P * SR / 64)) > 1e-6:
        sys.exit(f'{S.id}: a loop of {P:.4f} s is not a whole number of 64-sample blocks; choose another tempo')
    total = 3 * P + 4.0
    stems = {}
    for name, parts in S.stems.items():
        dry = np.zeros((int(total * SR), 2), np.float32)
        send = np.zeros_like(dry)
        for p in parts:
            y = R.part(p, S.bpm, 3, S.beats, total)
            dry += y
            send += y * p.send
        # sound design, placed in every pass so it wraps like the rest
        for at, arr in S.design.get(name, []):
            for r in range(3):
                place(dry, arr, r * P + at)
        if name == 'perc' and S.reverse_cymbals:
            c = Part(S.id + ' rev cymbal', 'kit', db=-24, send=0.3, jitter=0, vel_jitter=0).note(0, 4, CYMBAL, 112)
            y = R.part(c, 60, 1, 0, 3.0)[::-1]
            for r in range(3):
                for end in S.reverse_cymbals:
                    place(dry, y, r * P + end - len(y) / SR)
        mix = dry + reverb(send, ir)
        if name == 'perc':
            mix = glue(mix, -14, 2.2, 0.03)
        a, b, p = int(round((P - MARGIN) * SR)), int(round((2 * P + MARGIN) * SR)), int(round(P * SR))
        seam = np.abs(mix[p:p + SR] - mix[2 * p:2 * p + SR]).max()
        if seam > 1e-3:
            sys.exit(f'{S.id} {name}: the loop does not repeat exactly (difference {seam:.4f})')
        stems[name] = mix[a:b]
    return stems


def write(x, name, bitrate):
    os.makedirs(OUT, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        sf.write(tmp.name, np.clip(x, -1, 1), SR, subtype='PCM_16')
    try:
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-codec:a', 'libmp3lame', '-b:a', bitrate,
                        '-ar', str(SR), os.path.join(OUT, name + '.mp3')], check=True)
    finally:
        os.unlink(tmp.name)


def soft_limit(x, ceiling=0.89):
    a = np.abs(x)
    over = a > ceiling * 0.8
    y = x.copy()
    k = ceiling * 0.8
    y[over] = np.sign(x[over]) * (k + (ceiling - k) * np.tanh((a[over] - k) / (ceiling - k)))
    return y


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--sf2', required=True, help='GeneralUser-GS.sf2')
    ap.add_argument('--only', default='', help='comma-separated: m1, m2, gala, sunrise, hw_ending, hits')
    ap.add_argument('--bitrate', default='112k')
    a = ap.parse_args()
    only = set(filter(None, a.only.split(',')))
    want = lambda k: not only or k in only
    R = Renderer(a.sf2)
    ir = hall()
    room = hall(rt=1.5, length=2.4, predelay=0.014, seed=23, size=0.6)       # the gala's ballroom
    meta_path = os.path.join(OUT, 'score.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {'sets': {}, 'hits': {}}
    suites = [('m1', m1_parts, ir), ('m2', m2_parts, ir), ('gala', gala_parts, room),
              ('sunrise', lambda: ending_parts('sunrise', 0), ir), ('hw_ending', lambda: ending_parts('hw_ending', 2), ir)]
    for sid, make, verb in suites:
        if not want(sid):
            continue
        S = make()
        stems = render_suite(R, S, verb)
        full = sum(stems.values())
        k = 0.89 / max(1e-6, np.abs(full).max())
        names = []
        for name, x in stems.items():
            fid = sid if len(stems) == 1 else f'{sid}_{name}'
            write(soft_limit(x * k), fid, a.bitrate)
            names.append(fid)
            rms = 20 * np.log10(np.sqrt(((x * k) ** 2).mean()) + 1e-9)
            print(f'{fid:14s} {len(x) / SR:6.2f}s  peak {np.abs(x * k).max():.2f}  rms {rms:6.1f} dB')
        meta['sets'][sid] = {'stems': list(stems.keys()), 'files': names, 'bpm': S.bpm, 'bars': S.bars, 'beatsPerBar': S.bpb,
                             'loopStart': MARGIN, 'loopEnd': round(MARGIN + S.period, 6)}
    if want('hits'):
        H = hits(R, ir)
        for name, x in H.items():
            x = x * (0.89 / max(1e-6, np.abs(x).max()))
            write(soft_limit(x), name, a.bitrate)
            meta['hits'][name] = round(len(x) / SR, 3)
            print(f'{name:14s} {len(x) / SR:6.2f}s')
    with open(meta_path, 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')
    print('wrote', meta_path)


if __name__ == '__main__':
    main()
