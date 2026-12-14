#!/usr/bin/env python3
"""SKYBREACH voice pack generator: every line in audio/voice/script.csv, spoken by a neural voice.

Uses Kokoro-82M (Apache 2.0) through kokoro-onnx, on the CPU. Each speaker has their own voice (the squad and the
hijackers share a few, so their callouts sound like different people); each line's delivery note sets its pace and
level (shouted, quiet, calm, brisk). The lines are cleaned up, levelled, encoded as small mono MP3s and listed in
audio/voice/manifest.json, which the game reads at start.

With --asr-dir (a sherpa-onnx Whisper model), every line is checked by ear, as in a recording session: a take whose
transcript does not match the script is rendered again (another pace, or another of the speaker's voices), and the
take that matches best is kept.

Setup (once):
    python3 -m venv venv && . venv/bin/activate && pip install kokoro-onnx soundfile scipy
    curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
    curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
For the takes check (optional): pip install sherpa-onnx num2words, and unpack
    https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.en.tar.bz2
Run from the repository root (ffmpeg must be on the path):
    python tools/voices/generate.py --model-dir <folder with the two model files> [--asr-dir <whisper folder>]
        [--only id1,id2]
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

# speaker -> (voices, language, base speed). Several voices: a line's voice is picked by its id, so a speaker that is
# really many people (the squad, the hijackers) is heard as several.
CAST = {
    'mercer':    (['bm_george'], 'en-gb', 0.95),
    'voss':      (['bm_lewis'], 'en-gb', 0.88),
    'overlord':  (['am_michael'], 'en-us', 1.04),
    'atc':       (['bf_isabella'], 'en-gb', 1.0),
    'squad':     (['am_puck', 'am_liam', 'am_fenrir'], 'en-us', 1.04),
    'hijacker':  (['am_onyx', 'am_eric', 'am_echo'], 'en-us', 1.04),
    'passenger': (['af_bella', 'af_sarah'], 'en-us', 1.05),
    'pilot':     (['bm_daniel'], 'en-gb', 0.97),
    'attendant': (['af_heart'], 'en-us', 1.0),
    'gpws':      (['am_echo'], 'en-us', 0.98),
    # Mission 2
    'marsh':     (['bf_emma'], 'en-gb', 0.97),
    'rook':      (['bm_fable'], 'en-gb', 0.9),
    'rookPA':    (['bm_fable'], 'en-gb', 0.9),
    'news':      (['af_sarah'], 'en-us', 1.06),
    'hawk':      (['am_fenrir'], 'en-us', 1.0),
    'crew':      (['am_michael'], 'en-us', 1.02),
}
# the whole squad at once ("Hooah!"): these voices together, a few milliseconds apart
GROUP = {'brief_squad_01': ['am_puck', 'am_liam', 'am_fenrir', 'bm_george']}

SHOUT = re.compile(r'shout|loud|full-throated|panick|exasperat|angry|desperate|terrified|over the (wind|hydraulics|rotors)|fist on the table')
URGENT = re.compile(r'urgent|sharp warning|alarmed')    # shouted only when the line itself is an exclamation
QUIET = re.compile(r'whisper|\bquiet\b|\blow\b|lower|conspirat|hushed|a breath')
FIRM = re.compile(r'cutting through')
CALM = re.compile(r'calm|slow|measured|cold|unhurried|bored|level|serious|each word|lets it land|velvet|courteous|poised')
QUICK = re.compile(r'quick|brisk|clipped|sharp\b|crisp|breathless')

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


def finish(x, style, speaker):
    x = sosfilt(butter(2, 75, 'highpass', fs=SR, output='sos'), x.astype(np.float64))
    if speaker == 'gpws':
        # the cockpit's synthetic warning voice: a narrow band and a slightly coarse sample
        x = sosfilt(butter(2, [300, 3800], 'bandpass', fs=SR, output='sos'), x)
        x = x / (np.abs(x).max() + 1e-9)
        x = np.round(x * 96) / 96
    if style == 'shout':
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


def group(k, text, voices, speed):
    parts = [speak(k, text, v, 'en-gb' if v.startswith('b') else 'en-us', speed * (0.97 + 0.03 * i)) for i, v in enumerate(voices)]
    n = max(len(p) for p in parts) + int(0.08 * SR)
    mix = np.zeros(n)
    for i, p in enumerate(parts):
        off = int((0.012 * i + 0.006 * (i % 2)) * SR)
        mix[off:off + len(p)] += p * (1.0 if i == 0 else 0.8)
    return mix


# ---------------------------------------------------------------- takes, checked by ear (optional)
class Ear:
    """Whisper (sherpa-onnx) transcribes a take; the score is the word error rate against the script."""
    SAME = {'whiskey': 'whisky', 'century': 'sentry', 'ii': 'two', 'iii': 'three', 'iv': 'four', 'ok': 'okay', 'sync': 'sink'}

    def __init__(self, folder):
        import sherpa_onnx
        m = os.path.join(folder, 'base.en-')
        self.rec = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=m + 'encoder.int8.onnx', decoder=m + 'decoder.int8.onnx',
                                                              tokens=m + 'tokens.txt', language='en', task='transcribe', num_threads=4)

    def readings(self, text):
        """Every way the text can be read aloud: each number as a whole ('one hundred sixty-five') or digit by digit."""
        from itertools import product
        from num2words import num2words
        t = text.lower().replace('\u2019', "'")
        for a, b in (("can't", 'cannot'), ("won't", 'will not'), ("n't", ' not'), ("'ve", ' have'), ("'re", ' are'), ("'ll", ' will'),
                     ("'m", ' am'), ("'d", ' would')):
            t = t.replace(a, b)
        t = re.sub(r'(\d),(\d)', r'\1\2', t.replace("'", ''))
        parts = re.split(r'(\d+)', t)
        nums = parts[1::2][:4]
        out = []
        for pick_ in product((False, True), repeat=len(nums)):
            q = list(parts)
            for n, (num, digits) in enumerate(zip(nums, pick_)):
                q[2 * n + 1] = ' '.join(num2words(int(c)) for c in num) if digits else num2words(int(num))
            w = re.sub(r'[^a-z ]', ' ', ' '.join(q)).split()
            out.append([self.SAME.get(x, x) for x in w if x != 'and'])
        return out

    def score(self, x, script):
        from scipy.signal import resample_poly
        s = self.rec.create_stream()
        s.accept_waveform(16000, resample_poly(x, 2, 3).astype(np.float32))
        self.rec.decode_stream(s)
        heard = s.result.text
        return min(wer(r, h) for r in self.readings(script) for h in self.readings(heard)), heard.strip()


def wer(a, b):
    d = np.zeros((len(a) + 1, len(b) + 1), int)
    d[:, 0] = range(len(a) + 1)
    d[0, :] = range(len(b) + 1)
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            d[i, j] = min(d[i - 1, j] + 1, d[i, j - 1] + 1, d[i - 1, j - 1] + (a[i - 1] != b[j - 1]))
    return d[-1, -1] / max(1, len(a))


def takes(lid, voices, speed, style):
    """The takes to try, best guess first: the line's own voice at its pace, then other paces and voices, and for a
    shouted line, the same voices unshouted (the drive can blur a hard consonant)."""
    own = pick(voices, lid)
    out = [(own, speed, style), (own, speed * 0.93, style), (own, speed * 1.07, style)]
    out += [(v, speed, style) for v in voices if v != own]
    if style == 'shout':
        out += [(v, speed / 1.05, 'normal') for v in [own] + [v for v in voices if v != own]]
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
    ap.add_argument('--model-dir', required=True)
    ap.add_argument('--script', default='audio/voice/script.csv')
    ap.add_argument('--out', default='audio/voice')
    ap.add_argument('--only', default='', help='comma-separated line ids (default: every line)')
    ap.add_argument('--bitrate', default='56k')
    ap.add_argument('--asr-dir', default='', help='sherpa-onnx Whisper base.en folder: check every take by ear')
    ap.add_argument('--max-takes', type=int, default=8)
    a = ap.parse_args()

    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(a.model_dir, 'kokoro-v1.0.onnx'), os.path.join(a.model_dir, 'voices-v1.0.bin'))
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
        voices, lang, base = CAST[speaker]
        style, speed = delivery(note, text)
        said = prepare(text)
        if lid in GROUP:
            best, heard, err, n = finish(group(k, said, GROUP[lid], base * speed), style, speaker), '', None, 1
        else:
            best, err, heard, n = None, 9.0, '', 0
            for voice, sp, how in takes(lid, voices, base * speed, style)[:a.max_takes]:
                x = finish(speak(k, said, voice, lang, sp), how, speaker)
                n += 1
                if not ear:
                    best = x
                    break
                e, h = ear.score(as_shipped(x, a.bitrate), text)
                if e < err:
                    best, err, heard = x, e, h
                if err == 0:
                    break
        encode(best, os.path.join(a.out, lid + '.mp3'), a.bitrate)
        done.append(lid)
        report.append((err, lid))
        mark = '' if err is None else f' takes {n} heard {err:.2f} "{heard}"'
        print(f'{lid:24s} {speaker:9s} {style:6s} {len(best) / SR:5.2f}s  {said}{mark}')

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
