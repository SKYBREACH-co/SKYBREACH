#!/usr/bin/env python3
"""Reference voices for the SKYBREACH voice pack: a few sentences from real speakers of the CSTR VCTK Corpus.

Chatterbox speaks in the voice of a short recording it is given. This script fetches each cast speaker's first dozen
sentences (microphone 1, silence-trimmed, from the corpus's Parquet copy on Hugging Face, reading only the parts it
needs) and joins about eleven seconds of them into references/<speaker>.wav, at 24 kHz.

VCTK: Yamagishi, Veaux and MacDonald, CSTR VCTK Corpus: English Multi-speaker Corpus for CSTR Voice Cloning Toolkit
(version 0.92), University of Edinburgh, Centre for Speech Technology Research, 2019. CC BY 4.0.

Setup (once): pip install huggingface_hub pyarrow soundfile librosa
Run from the repository root:
    python tools/voices/references.py --out <folder> [speaker ids, default: every speaker the cast uses]
"""
import argparse
import io
import os
import sys

import numpy as np
import soundfile as sf

SR = 24000
PARQUET = 'datasets/CSTR-Edinburgh/vctk@refs%2Fconvert%2Fparquet/main/train/*.parquet'


def index(fs, pq):
    """speaker id -> the (file, row group) pairs that hold their sentences, from the Parquet footers alone."""
    out = {}
    for f in sorted(fs.glob(PARQUET)):
        with fs.open(f, 'rb', block_size=1 << 20) as fh:
            md = pq.ParquetFile(fh).metadata
            col = md.schema.names.index('speaker_id')
            for g in range(md.num_row_groups):
                st = md.row_group(g).column(col).statistics
                for s in {st.min, st.max}:
                    out.setdefault(s, []).append((f, g))
    return out


def sentences(fs, pq, where, speaker, want=12):
    found = []
    for f, g in where:
        with fs.open(f, 'rb', block_size=1 << 20) as fh:
            rows = pq.ParquetFile(fh).read_row_group(g, columns=['speaker_id', 'audio', 'file']).to_pylist()
        for r in rows:
            if r['speaker_id'] == speaker and r['file'].endswith('mic1.flac'):
                x, sr = sf.read(io.BytesIO(r['audio']['bytes']))
                found.append((r['file'], x, sr))
        if len(found) >= want:
            break
    return sorted(found)[:want]


def reference(clips, seconds=11.0):
    import librosa
    parts, n = [], 0
    gap = np.zeros(int(0.3 * SR))
    for _, x, sr in clips:
        y, _ = librosa.effects.trim(librosa.resample(x, orig_sr=sr, target_sr=SR), top_db=35)
        if len(y) < 1.2 * SR:
            continue
        parts += [y, gap]
        n += len(y) + len(gap)
        if n > seconds * SR:
            break
    y = np.concatenate(parts)
    y = y / (np.sqrt(np.mean(y[np.abs(y) > 0.01] ** 2)) + 1e-9) * 0.1
    return np.clip(y, -0.98, 0.98).astype(np.float32)


def main():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from generate import CAST, GROUP
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', required=True)
    ap.add_argument('speakers', nargs='*')
    a = ap.parse_args()
    from huggingface_hub import HfFileSystem
    import pyarrow.parquet as pq
    fs = HfFileSystem()
    want = a.speakers or sorted({r for c in CAST.values() for r in c['refs']} | {r for g in GROUP.values() for r in g['refs']})
    os.makedirs(a.out, exist_ok=True)
    where = index(fs, pq)
    for s in want:
        path = os.path.join(a.out, s + '.wav')
        if os.path.exists(path):
            continue
        if s not in where:
            sys.exit(f'{s} is not a VCTK speaker')
        y = reference(sentences(fs, pq, where[s], s))
        sf.write(path, y, SR)
        print(f'{s}: {len(y) / SR:.1f} s')


if __name__ == '__main__':
    main()
