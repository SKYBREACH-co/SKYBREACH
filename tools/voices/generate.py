#!/usr/bin/env python3
"""SKYBREACH voice pack generator: every line in audio/voice/script.csv, performed by a neural voice.

Chatterbox (Resemble AI, MIT licence) speaks each line in the voice of a short recording of a real person, with an
emotion control that runs from flat to wild: each line's delivery note sets it (a shouted order, a whisper, a cold
threat). The cast's voices are real speakers from the CSTR VCTK Corpus (CC BY 4.0), fetched by references.py. The
cockpit's warning voice is meant to sound synthetic, so it alone is spoken by Kokoro-82M (Apache 2.0), which is also
kept as a faster engine for the whole pack (--engine kokoro). The lines are cleaned up, levelled, encoded as small
mono MP3s and listed in audio/voice/manifest.json, which the game reads at start.

With --asr-dir (a sherpa-onnx Whisper model), every line is checked by ear, as in a recording session: a take whose
transcript does not match the script is performed again (another take, a calmer read, or another of the speaker's
voices), and the take that matches best is kept.

Setup (once, Python 3.11 or later):
    python3 -m venv venv && . venv/bin/activate
    pip install chatterbox-tts "setuptools<81" kokoro-onnx soundfile scipy huggingface_hub pyarrow
    huggingface-cli download ResembleAI/chatterbox ve.safetensors t3_cfg.safetensors s3gen.safetensors \
        tokenizer.json conds.pt --local-dir chatterbox
    curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
    curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
    python tools/voices/references.py --out references
For the takes check (optional): pip install sherpa-onnx num2words, and unpack
    https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.en.tar.bz2
Run from the repository root (ffmpeg must be on the path):
    python tools/voices/generate.py --model-dir <folder with the two Kokoro files> --chatterbox-dir chatterbox \
        --refs-dir references [--asr-dir <whisper folder>] [--only id1,id2]
A line takes Chatterbox about ten times its own length on a four-core CPU, so the whole pack takes a few hours;
--only renders just the lines given.
"""
import argparse
import csv
import json
import os
import re
import subprocess
import sys
import tempfile
import zlib

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 24000

# Each speaker: Kokoro voices, language and base speed (the Kokoro engine), and VCTK speakers (Chatterbox). Several
# voices: a line's voice is picked by its id, so a speaker that is really many people (the squad, the hijackers) is
# heard as several. The hijackers are mercenaries from everywhere: Australian, South African, Canadian, Scottish.
CAST = {
    'mercer':    dict(kokoro=['bm_george'], lang='en-gb', speed=0.95, refs=['p254']),
    'voss':      dict(kokoro=['bm_lewis'], lang='en-gb', speed=0.88, refs=['p281']),
    'overlord':  dict(kokoro=['am_michael'], lang='en-us', speed=1.04, refs=['p311']),
    'atc':       dict(kokoro=['bf_isabella'], lang='en-gb', speed=1.0, refs=['p225']),
    'squad':     dict(kokoro=['am_puck', 'am_liam', 'am_fenrir'], lang='en-us', speed=1.04, refs=['p334', 'p360', 'p302', 'p363']),
    'hijacker':  dict(kokoro=['am_onyx', 'am_eric', 'am_echo'], lang='en-us', speed=1.04, refs=['p326', 'p347', 'p374', 'p316', 'p237']),
    'passenger': dict(kokoro=['af_bella', 'af_sarah'], lang='en-us', speed=1.05, refs=['p299', 'p306']),
    'pilot':     dict(kokoro=['bm_daniel'], lang='en-gb', speed=0.97, refs=['p227']),
    'attendant': dict(kokoro=['af_heart'], lang='en-us', speed=1.0, refs=['p318']),
    'gpws':      dict(kokoro=['am_echo'], lang='en-us', speed=0.98, refs=[]),     # synthetic on purpose
    # Mission 2
    'marsh':     dict(kokoro=['bf_emma'], lang='en-gb', speed=0.97, refs=['p268']),
    'rook':      dict(kokoro=['bm_fable'], lang='en-gb', speed=0.9, refs=['p258']),
    'rookPA':    dict(kokoro=['bm_fable'], lang='en-gb', speed=0.9, refs=['p258']),
    'news':      dict(kokoro=['af_sarah'], lang='en-us', speed=1.06, refs=['p341']),
    'hawk':      dict(kokoro=['am_fenrir'], lang='en-us', speed=1.0, refs=['p345']),
    'crew':      dict(kokoro=['am_michael'], lang='en-us', speed=1.02, refs=['p311']),
}
# the whole squad at once ("Hooah!"): these voices together, a few milliseconds apart
GROUP = {'brief_squad_01': dict(kokoro=['am_puck', 'am_liam', 'am_fenrir', 'bm_george'], refs=['p334', 'p360', 'p302', 'p254'])}

SHOUT = re.compile(r'shout|loud|full-throated|panick|exasperat|angry|desperate|terrified|over the (wind|hydraulics|rotors)|fist on the table')
URGENT = re.compile(r'urgent|sharp warning|alarmed')    # shouted only when the line itself is an exclamation
QUIET = re.compile(r'whisper|\bquiet\b|\blow\b|lower|conspirat|hushed|a breath')
FIRM = re.compile(r'cutting through')
CALM = re.compile(r'calm|slow|measured|cold|unhurried|bored|level|serious|each word|lets it land|velvet|courteous|poised')
QUICK = re.compile(r'quick|brisk|clipped|sharp\b|crisp|breathless')
HEATED = re.compile(r'terrified|frightened|pleading|tearful|scared|panick|desperate|angry|furious|exasperat|strained|gritted|urgent|shaken|'
                    r'breathless|alarmed|triumph|fist')

# levels (dBFS, the loudness of the voiced part) by delivery
LEVEL = {'shout': -16.5, 'normal': -19.5, 'quiet': -23.5}


def delivery(note, text):
    n = note.lower()
    style = 'normal'
    shout = SHOUT.search(n) or (URGENT.search(n) and '!' in text)
    if QUIET.search(n) and not shout and not FIRM.search(n):
        style = 'quiet'
    elif shout:
        style = 'shout'
    speed = 1.0
    if style == 'shout':
        speed *= 1.05
    elif style == 'quiet':
        speed *= 0.97
    if CALM.search(n):
        speed *= 0.94
    if QUICK.search(n):
        speed *= 1.05
    return style, speed


def expression(note, style):
    """Chatterbox's emotion (exaggeration) and pacing (cfg weight: lower is slower and more deliberate) for a line."""
    n = note.lower()
    ex, cfg = {'shout': (0.85, 0.3), 'normal': (0.5, 0.5), 'quiet': (0.4, 0.5)}[style]
    if HEATED.search(n):
        ex += 0.15
    if CALM.search(n):
        ex -= 0.1
        cfg -= 0.1
    if QUICK.search(n):
        cfg += 0.1
    return float(np.clip(ex, 0.25, 1.0)), float(np.clip(cfg, 0.2, 0.6))


def prepare(text):
    """The script's text as the voice should read it."""
    t = text.replace('Aurora 917', 'Aurora nine-one-seven').replace('Ms ', 'Miz ')
    # shouted capitals are read as words, not spelled out (the CEO is still the C.E.O.)
    t = re.sub(r'\b[A-Z]{2,}\b', lambda m: m.group(0) if m.group(0) in ('CEO', 'PA') else m.group(0).capitalize(), t)
    t = re.sub(r'\bGo, [Gg]o, [Gg]o!', 'Go! Go! Go!', t)
    t = t.replace('Flashbang', 'Flash-bang')             # otherwise it comes out as "flashping"
    return t


def pick(voices, line_id):
    return voices[zlib.crc32(line_id.encode()) % len(voices)]


def level(x, target_db):
    """Scale so the voiced part (frames within 30 dB of the loudest) sits at target_db RMS."""
    frame = SR // 50
    n = len(x) // frame
    if n == 0:
        return x
    rms = np.sqrt(np.mean(x[:n * frame].reshape(n, frame) ** 2, axis=1) + 1e-12)
    voiced = rms[rms > rms.max() * 10 ** (-30 / 20)]
    cur = 20 * np.log10(np.sqrt(np.mean(voiced ** 2)) + 1e-12)
    return x * 10 ** ((target_db - cur) / 20)


def finish(x, style, speaker, drive=True):
    x = sosfilt(butter(2, 75, 'highpass', fs=SR, output='sos'), x.astype(np.float64))
    if speaker == 'gpws':
        # the cockpit's synthetic warning voice: a narrow band and a slightly coarse sample
        x = sosfilt(butter(2, [300, 3800], 'bandpass', fs=SR, output='sos'), x)
        x = x / (np.abs(x).max() + 1e-9)
        x = np.round(x * 96) / 96
    if style == 'shout' and drive:
        # a little grit: drive into a soft clipper, as a strained voice does
        x = x / (np.abs(x).max() + 1e-9)
        x = np.tanh(1.5 * x) / np.tanh(1.5)
    x = level(x, LEVEL[style])
    peak = np.abs(x).max()
    if peak > 0.89:  # soft limit to -1 dBFS
        x = 0.89 * np.tanh(x / 0.89)
    fade = int(0.012 * SR)
    ramp = np.linspace(0, 1, fade)
    x[:fade] *= ramp
    x[-fade:] *= ramp[::-1]
    return np.concatenate([np.zeros(int(0.03 * SR)), x, np.zeros(int(0.09 * SR))]).astype(np.float32)


def speak(k, text, voice, lang, speed):
    samples, sr = k.create(text, voice=voice, speed=float(np.clip(speed, 0.6, 1.6)), lang=lang)
    assert sr == SR, sr
    return np.asarray(samples, dtype=np.float64)


class Chatterbox:
    """Chatterbox on the CPU, in the voice of a reference recording (references/<speaker>.wav)."""

    def __init__(self, model_dir, refs_dir):
        import torch
        from chatterbox.tts import ChatterboxTTS
        self.torch = torch
        self.m = ChatterboxTTS.from_local(model_dir, 'cpu')
        assert self.m.sr == SR, self.m.sr
        self.refs_dir = refs_dir
        self.conds = {}

    def speak(self, text, ref, ex, cfg, seed):
        if ref not in self.conds:
            path = os.path.join(self.refs_dir, ref + '.wav')
            if not os.path.exists(path):
                sys.exit(f'no reference voice {path}: run tools/voices/references.py --out {self.refs_dir}')
            self.m.prepare_conditionals(path, exaggeration=ex)
            self.conds[ref] = self.m.conds
        self.m.conds = self.conds[ref]
        self.torch.manual_seed(seed)
        x = self.m.generate(text, exaggeration=ex, cfg_weight=cfg).squeeze().numpy()
        return trim(np.asarray(x, dtype=np.float64))


def tempo(x, factor):
    """Speed a take up without changing its pitch (Rubber Band, through ffmpeg): Chatterbox has no pace control."""
    with tempfile.TemporaryDirectory() as d:
        sf.write(os.path.join(d, 'in.wav'), x, SR, subtype='FLOAT')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(d, 'in.wav'), '-af', f'rubberband=tempo={factor}',
                        '-c:a', 'pcm_f32le', os.path.join(d, 'out.wav')], check=True)
        y, _ = sf.read(os.path.join(d, 'out.wav'))
    return np.asarray(y, dtype=np.float64)


def frames_db(x, ms=10):
    f = SR * ms // 1000
    n = len(x) // f
    return 20 * np.log10(np.sqrt(np.mean(x[:n * f].reshape(n, f) ** 2, axis=1)) + 1e-9), f


def trim(x, floor=45):
    """Cut the silence (and the faint room tone) before and after the voice."""
    db, f = frames_db(x)
    on = np.nonzero(db > db.max() - floor)[0]
    if len(on) == 0:
        return x
    return x[max(0, on[0] * f - int(0.03 * SR)):min(len(x), (on[-1] + 1) * f + int(0.08 * SR))]


def longest_pause(x):
    """The longest silence inside a take, in seconds: a take that stalls mid-line has gone wrong."""
    db, f = frames_db(x, 20)
    on = db > db.max() - 35
    idx = np.nonzero(on)[0]
    if len(idx) < 2:
        return 0.0
    gaps = np.diff(idx) - 1
    return float(gaps.max() * f / SR)


def group(parts):
    """Several voices on one line, a few milliseconds apart."""
    n = max(len(p) for p in parts) + int(0.08 * SR)
    mix = np.zeros(n)
    for i, p in enumerate(parts):
        off = int((0.012 * i + 0.006 * (i % 2)) * SR)
        mix[off:off + len(p)] += p * (1.0 if i == 0 else 0.8)
    return mix


# ---------------------------------------------------------------- takes, checked by ear (optional)
class Ear:
    """Whisper (sherpa-onnx) transcribes a take; the score is the word error rate against the script."""
    SAME = {'whiskey': 'whisky', 'century': 'sentry', 'centuries': 'sentries', 'ii': 'two', 'iii': 'three', 'iv': 'four',
            'ok': 'okay', 'sync': 'sink', 'anker': 'anchor'}

    def __init__(self, folder):
        import sherpa_onnx
        m = os.path.join(folder, 'base.en-')
        self.rec = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=m + 'encoder.int8.onnx', decoder=m + 'decoder.int8.onnx',
                                                              tokens=m + 'tokens.txt', language='en', task='transcribe', num_threads=4)

    def readings(self, text):
        """Every way the text can be read aloud: each number as a whole ('one hundred sixty-five'), digit by digit, or
        (four digits) as a clock time ('zero zero thirty'); '60th' as 'sixtieth'."""
        from itertools import product
        from num2words import num2words
        t = text.lower().replace('\u2019', "'")
        for a, b in (("can't", 'cannot'), ("won't", 'will not'), ("n't", ' not'), ("'ve", ' have'), ("'re", ' are'), ("'ll", ' will'),
                     ("'m", ' am'), ("'d", ' would')):
            t = t.replace(a, b)
        t = re.sub(r'(\d),(\d)', r'\1\2', t.replace("'", ''))
        t = re.sub(r'(\d+)(st|nd|rd|th)\b', lambda m: num2words(int(m.group(1)), to='ordinal'), t)
        parts = re.split(r'(\d+)', t)
        nums = parts[1::2][:4]

        def ways(num):
            out = [num2words(int(num)), ' '.join(num2words(int(c)) for c in num)]
            if len(num) == 4:
                out.append(' '.join(' '.join(num2words(int(c)) for c in h) if h[0] == '0' else num2words(int(h)) for h in (num[:2], num[2:])))
            return out
        out = []
        for said in product(*(ways(n) for n in nums)):
            q = list(parts)
            for n, w in enumerate(said):
                q[2 * n + 1] = w
            w = re.sub(r'[^a-z ]', ' ', ' '.join(q)).split()
            out.append([self.SAME.get(x, x) for x in w if x != 'and'])
        return out

    def score(self, x, script):
        from scipy.signal import resample_poly
        s = self.rec.create_stream()
        s.accept_waveform(16000, resample_poly(x, 2, 3).astype(np.float32))
        self.rec.decode_stream(s)
        heard = s.result.text
        pairs = [(r, h) for r in self.readings(script) for h in self.readings(heard)]
        if any(''.join(r) == ''.join(h) for r, h in pairs):
            return 0.0, heard.strip()       # the same words, only joined or split differently ('flash bang', 'rehook')
        return min(wer(r, h) for r, h in pairs), heard.strip()


def wer(a, b):
    d = np.zeros((len(a) + 1, len(b) + 1), int)
    d[:, 0] = range(len(a) + 1)
    d[0, :] = range(len(b) + 1)
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            d[i, j] = min(d[i - 1, j] + 1, d[i, j - 1] + 1, d[i - 1, j - 1] + (a[i - 1] != b[j - 1]))
    return d[-1, -1] / max(1, len(a))


def takes(lid, voices, speed, style):
    """Kokoro: the takes to try, best guess first: the line's own voice at its pace, then other paces and voices, and
    for a shouted line, the same voices unshouted (the drive can blur a hard consonant)."""
    own = pick(voices, lid)
    out = [(own, speed, style), (own, speed * 0.93, style), (own, speed * 1.07, style)]
    out += [(v, speed, style) for v in voices if v != own]
    if style == 'shout':
        out += [(v, speed / 1.05, 'normal') for v in [own] + [v for v in voices if v != own]]
    return out


def cb_takes(lid, refs, ex, cfg, style):
    """Chatterbox: the takes to try: three performances in the line's own voice, then (for a shout) two a little less
    wild, so a hard consonant survives, then the speaker's other voices, then two plainer reads, then more."""
    own = pick(refs, lid)
    seed = zlib.crc32(lid.encode()) % 100000
    out = [(own, ex, cfg, seed + i) for i in range(3)]
    if style == 'shout':
        out += [(own, ex - 0.2, min(0.5, cfg + 0.15), seed + 10 + i) for i in range(2)]
    out += [(r, ex, cfg, seed) for r in refs if r != own]
    out += [(own, max(0.3, ex - 0.2), 0.5, seed + 20 + i) for i in range(2)]
    out += [(own, ex, cfg, seed + 30 + i) for i in range(8)]       # and, if still needed, more of the same
    return out


def encode(x, path, bitrate):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        sf.write(tmp.name, x, SR, subtype='PCM_16')
    try:
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-ac', '1', '-ar', str(SR),
                        '-codec:a', 'libmp3lame', '-b:a', bitrate, path], check=True)
    finally:
        os.unlink(tmp.name)


def as_shipped(x, bitrate):
    """The take as the game will hear it: through the MP3 encoder and back."""
    with tempfile.TemporaryDirectory() as d:
        encode(x, os.path.join(d, 't.mp3'), bitrate)
        pcm = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(d, 't.mp3'), '-f', 's16le', '-ac', '1',
                              '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--model-dir', required=True, help='folder with the two Kokoro model files')
    ap.add_argument('--engine', choices=['chatterbox', 'kokoro'], default='chatterbox')
    ap.add_argument('--chatterbox-dir', default='chatterbox', help='folder with the Chatterbox model files')
    ap.add_argument('--refs-dir', default='references', help='reference voices from references.py')
    ap.add_argument('--script', default='audio/voice/script.csv')
    ap.add_argument('--out', default='audio/voice')
    ap.add_argument('--only', default='', help='comma-separated line ids (default: every line)')
    ap.add_argument('--bitrate', default='56k')
    ap.add_argument('--asr-dir', default='', help='sherpa-onnx Whisper base.en folder: check every take by ear')
    ap.add_argument('--max-takes', type=int, default=6)
    a = ap.parse_args()

    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(a.model_dir, 'kokoro-v1.0.onnx'), os.path.join(a.model_dir, 'voices-v1.0.bin'))
    cb = Chatterbox(a.chatterbox_dir, a.refs_dir) if a.engine == 'chatterbox' else None
    ear = Ear(a.asr_dir) if a.asr_dir else None
    report = []
    rows = list(csv.DictReader(open(a.script, newline='', encoding='utf-8')))
    only = set(filter(None, a.only.split(',')))
    done = []
    for r in rows:
        lid, speaker, note, text = r['lineId'], r['speaker'], r['delivery note'], r['text']
        if speaker not in CAST:
            sys.exit(f'no voice cast for speaker {speaker!r} ({lid})')
        if only and lid not in only:
            done.append(lid)
            continue
        cast = CAST[speaker]
        style, speed = delivery(note, text)
        ex, cfg = expression(note, style)
        said = prepare(text)
        neural = cb is not None and bool(cast['refs'])
        if neural:
            plan = cb_takes(lid, cast['refs'], ex, cfg, style)

            pace = 1.12 if QUICK.search(note.lower()) else 1.0

            def render(t):
                x = cb.speak(said, *t)
                return finish(tempo(x, pace) if pace != 1.0 else x, style, speaker, drive=False)
        else:
            plan = takes(lid, cast['kokoro'], cast['speed'] * speed, style)

            def render(t):
                return finish(speak(k, said, t[0], cast['lang'], t[1]), t[2], speaker)
        if lid in GROUP:
            if neural:
                parts = [cb.speak(said, ref, ex, cfg, 1 + i) for i, ref in enumerate(GROUP[lid]['refs'])]
            else:
                parts = [speak(k, said, v, 'en-gb' if v.startswith('b') else 'en-us', cast['speed'] * speed * (0.97 + 0.03 * i))
                         for i, v in enumerate(GROUP[lid]['kokoro'])]
            best, heard, err, n = finish(group(parts), style, speaker, drive=not neural), '', None, 1
        else:
            best, err, heard, n = None, 9.0, '', 0
            for t in plan[:a.max_takes]:
                x = render(t)
                n += 1
                if not ear:
                    best = x
                    break
                e, h = ear.score(as_shipped(x, a.bitrate), text)
                if neural and longest_pause(x) > 1.2:
                    e += 0.3        # stalled mid-line: keep it only if nothing better comes
                if e < err:
                    best, err, heard = x, e, h
                if err == 0:
                    break
        encode(best, os.path.join(a.out, lid + '.mp3'), a.bitrate)
        done.append(lid)
        report.append((err, lid))
        mark = '' if err is None else f' takes {n} heard {err:.2f} "{heard}"'
        print(f'{lid:24s} {speaker:9s} {style:6s} {len(best) / SR:5.2f}s  {said}{mark}', flush=True)

    man_path = os.path.join(a.out, 'manifest.json')
    man = json.load(open(man_path)) if os.path.exists(man_path) else {}
    man['lines'] = [lid for lid in done if os.path.exists(os.path.join(a.out, lid + '.mp3'))]
    man.setdefault('music', [])
    with open(man_path, 'w') as f:
        f.write('{ "lines": ' + json.dumps(man['lines']) + ', "music": ' + json.dumps(man['music']) + ' }\n')
    print(len(man['lines']), 'lines in', man_path)
    checked = [e for e, _ in report if e is not None]
    if checked:
        off = sorted(((e, lid) for e, lid in report if e), reverse=True)
        print(f'checked by ear: {sum(1 for e in checked if e == 0)} of {len(checked)} heard word for word; '
              f'not word for word (often only how a number or name was written): {", ".join(lid for _, lid in off)}')


if __name__ == '__main__':
    main()
