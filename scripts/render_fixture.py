"""Monta solos com gabarito a partir de amostras de guitarra gravada.
Uso: python3 scripts/render_fixture.py PASTA_DAS_AMOSTRAS_WAV
Amostras: github.com/nbrosowsky/tonejs-instruments (CC-BY 3.0)."""
import json, sys, pathlib
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly, fftconvolve
SR = 44100
OPEN = [40, 45, 50, 55, 59, 64]
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).parent.parent / 'test/fixtures'
N = dict(C=0, Cs=1, D=2, Ds=3, E=4, F=5, Fs=6, G=7, Gs=8, A=9, As=10, B=11)
bank = {}
for p in src.glob('*.wav'):
    sr, x = wavfile.read(p)
    x = x.astype(float) / 32768
    if x.ndim > 1: x = x.mean(1)
    if sr != SR: x = resample_poly(x, SR, sr)
    i = np.argmax(np.abs(x) > 0.02 * np.abs(x).max()); x = x[max(0, i - 60):]
    bank[12 * (int(p.stem[-1]) + 1) + N[p.stem[:-1]]] = x / np.abs(x).max()

def voice(pitch, dur, curve=None, amp=.6):
    """curve(t) = desvio em semitons; legato e bend usam a mesma vibração."""
    root = min(bank, key=lambda m: abs(m - pitch))
    n = int((dur + .06) * SR); t = np.arange(n) / SR
    dev = curve(t) if curve else np.zeros(n)
    pos = np.cumsum(2 ** ((pitch + dev - root) / 12))
    y = np.interp(pos, np.arange(len(bank[root])), bank[root], right=0)
    env = np.clip((dur + .05 - t) / .04, 0, 1)
    return y * env * amp

def smooth(t, a, b): return np.clip((t - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((t - a) / (b - a), 0, 1))

def render(name, items, noise=.002):
    total = max(i['t'] + i['d'] for i in items) + 1
    mix = np.zeros(int(total * SR)); truth = []
    for it in items:
        s, f = it['s'], it['f']; p = OPEN[s] + f; seq = it.get('seq', [])
        def curve(t, it=it, seq=seq, f=f):
            d = np.zeros_like(t)
            if 'bend' in it: d += it['bend'] * smooth(t, .08, .08 + it.get('bt', .14))
            if 'rel' in it: d -= it['bend'] * smooth(t, it['rel'], it['rel'] + .12)
            prev = f
            for at, nf, tech in seq:
                d += (nf - prev) * smooth(t, at, at + (.05 if tech == 's' else .006)); prev = nf
            if it.get('vib'): d += .3 * np.sin(2 * np.pi * 5.5 * t) * (t > .25)
            return d
        y = voice(p, it['d'], curve, it.get('amp', .6)); i = int(it['t'] * SR); mix[i:i + len(y)] += y
        stops = [0] + [x[0] for x in seq] + [it['d']]
        for k, (nf, tech) in enumerate([(f, None)] + [(x[1], x[2]) for x in seq]):
            truth.append(dict(start=round(it['t'] + stops[k], 4), end=round(it['t'] + stops[k + 1], 4), pitch=OPEN[s] + nf, s=s, f=nf, tech=tech,
                              bend=it.get('bend', 0) if k == 0 else 0, release=k == 0 and 'rel' in it, vibrato=bool(it.get('vib')) and k == len(seq)))
    rng = np.random.default_rng(1); ir = rng.normal(size=int(.5 * SR)) * np.exp(-np.arange(int(.5 * SR)) / SR / .1); ir /= np.sqrt((ir ** 2).sum())
    mix = mix + .12 * fftconvolve(mix, ir)[:len(mix)] + noise * rng.normal(size=len(mix))
    mix *= .85 / np.abs(mix).max()
    wavfile.write(out / f'{name}.wav', 22050, (resample_poly(mix, 1, 2) * 32767).astype(np.int16))
    (out / f'{name}.json').write_text(json.dumps(sorted(truth, key=lambda n: (n['start'], n['s'])), indent=0))
    print(name, round(total, 1), 's', len(truth), 'notas')

# Solo em lá menor, 5ª posição, com todas as técnicas, e subida para a 12ª.
q = .32
solo = [dict(t=.3, d=q, s=3, f=5), dict(t=.3+q, d=.5, s=3, f=7, bend=2), dict(t=1.2, d=q, s=4, f=5), dict(t=1.2+q, d=q, s=5, f=5),
  dict(t=1.2+2*q, d=.9, s=5, f=8, vib=1), dict(t=3.2, d=.6, s=4, f=8, seq=[(.2, 5, 'p')]), dict(t=3.85, d=.6, s=3, f=5, seq=[(.2, 7, 'h')]),
  dict(t=4.5, d=.3, s=3, f=5), dict(t=4.8, d=1.1, s=2, f=7, vib=1), dict(t=6.6, d=.25, s=2, f=5), dict(t=6.85, d=.25, s=2, f=7),
  dict(t=7.1, d=.7, s=3, f=5, seq=[(.25, 9, 's')]), dict(t=7.8, d=.25, s=4, f=8), dict(t=8.05, d=.25, s=4, f=10), dict(t=8.3, d=1.0, s=5, f=12, vib=1),
  dict(t=9.9, d=1.1, s=4, f=15, bend=2, rel=.55), dict(t=11.0, d=.3, s=4, f=13), dict(t=11.3, d=.3, s=3, f=14), dict(t=11.6, d=.3, s=3, f=12), dict(t=11.9, d=1.0, s=2, f=14, vib=1)]
render('solo', solo)
# Acordes abertos, power chords e arpejo.
def chord(t, d, shape, strum=.008): return [dict(t=t + i * strum, d=d - i * strum, s=s, f=f, amp=.35) for i, (s, f) in enumerate(shape)]
G = [(0, 3), (1, 2), (2, 0), (3, 0), (4, 0), (5, 3)]; C = [(1, 3), (2, 2), (3, 0), (4, 1), (5, 0)]; D = [(2, 0), (3, 2), (4, 3), (5, 2)]; Em = [(0, 0), (1, 2), (2, 2), (3, 0), (4, 0), (5, 0)]
ch = chord(.3, .9, G) + chord(1.3, .9, D) + chord(2.3, .9, Em) + chord(3.3, .9, C)
ch += chord(4.4, .4, [(1, 7), (2, 9), (3, 9)]) + chord(4.9, .4, [(1, 5), (2, 7), (3, 7)]) + chord(5.4, .8, [(0, 5), (1, 7), (2, 7)])
for i, (s, f) in enumerate([(1, 0), (2, 2), (3, 2), (4, 1), (5, 0), (4, 1), (3, 2), (2, 2)]): ch.append(dict(t=6.5 + .25 * i, d=.6, s=s, f=f, amp=.45))
render('acordes', ch)
