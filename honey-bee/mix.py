# Honey Bee — score, foley and the two voices → out/mix.wav (48 kHz stereo).
# Run with the library's Python: "$LIB/.venv/bin/python" mix.py   (LIB = the Lemo-Opuscar library)
# Reads events.json (from core/render/events.mjs), voices/*.wav; writes out/score.wav and out/mix.wav.
import json, os, sys
import numpy as np, soundfile as sf
from scipy.signal import resample_poly, fftconvolve

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.environ.get('LIB') or os.path.expanduser('~/lemo-opuscar')
sys.path.insert(0, LIB)
os.chdir(LIB)                                    # the sampler finds its instruments relative to the library
from core.audio import sampler as S
from core.audio.sfx import SR, bp, lp, hp, add, compress, limit, click, whoosh, pop

EVF = json.load(open(os.path.join(HERE, 'events.json')))
DUR = EVF['dur']; EV = EVF['ev']; N = int(DUR * SR)
rng = np.random.default_rng(5)
BPM = 96; BEAT = 60 / BPM; BAR = 4 * BEAT
def at(b, beat=1.0): return (b - 1) * BAR + (beat - 1) * BEAT
def noise(d): return rng.standard_normal(int(round(d * SR)))
def norm(x, p=1.0): m = np.abs(x).max(); return x * (p / m) if m > 0 else x
def tt(d): return np.arange(int(round(d * SR))) / SR
def dbfs(x): return 20 * np.log10(np.sqrt(np.mean(np.square(x))) + 1e-12)
def pink(d):
    m = int(round(d * SR)); w = np.fft.rfft(rng.standard_normal(m)); f = np.arange(len(w)); f[0] = 1
    return np.fft.irfft(w / np.sqrt(f), m)

# ---------------- score (cue map in TREATMENT.md §6), F major ----------------
S.seed(9)
sc = []
def n(t, inst, p, d, v, pan=0.0, **k): sc.append(dict(t=t, inst=inst, pitch=p, dur=d, vel=v, pan=pan, **k))
def bounce(b, chord, bass, skip34=False, v=.5):      # oom-pah pizzicato: bass on 1 and 3, chord on 2 and 4
    for beat, what in [(1, 'bass'), (2, 'ch'), (3, 'bass2'), (4, 'ch')]:
        if skip34 and beat >= 3: continue
        if what == 'ch':
            for p in chord: n(at(b, beat), 'violins_pizz', p, BEAT * .8, v * .8, .25)
        else: n(at(b, beat), 'cellos_pizz', bass[0] if what == 'bass' else bass[1], BEAT, v, -.2)
# bar 1 · Dawn: pizzicato, a glockenspiel sparkle, a clarinet trill as the bee buzzes in
bounce(1, ['A4', 'C5'], ['F2', 'C3'])
for i, p in enumerate(['A5', 'C6', 'F6']): n(i * .14, 'glockenspiel', p, 1.6, .32, .3)
for k in range(8): n(1.0 + k * .1, 'clarinet', 'C5' if k % 2 == 0 else 'D5', .1, .34, -.3)
for i, p in enumerate(['E5', 'F5', 'A5']): n(1.85 + i * .12, 'clarinet', p, .14 if i < 2 else .4, .36, -.3)
# bar 2 · Knock: pizzicato bass alone, beats 3 and 4 left for the knocks
n(at(2, 1), 'contrabass_pizz', 'F2', BEAT, .5, -.1); n(at(2, 2), 'contrabass_pizz', 'C2', BEAT, .45, -.1)
# bars 3–6 · The joke: very light, between the lines
for b, (b1, b2) in zip(range(3, 7), [('F2', 'C3'), ('A#1', 'F2'), ('C2', 'G2'), ('F2', 'C3')]):
    n(at(b, 1), 'cellos_pizz', b1, BEAT, .34, -.2); n(at(b, 3), 'cellos_pizz', b2, BEAT, .3, -.2)
for t0, notes in [(at(3, 4), ['C3', 'F3']), (at(4, 4), ['D3', 'A#2']), (at(5, 4), ['E3', 'G3'])]:
    for i, p in enumerate(notes): n(t0 + i * BEAT / 2, 'bassoon_stac', p, BEAT / 2, .3, .1)
# bar 7 · Pause: silence
# bars 8–9 · Bloom: glockenspiel run up, strings and clarinet in F major
for i, p in enumerate(['A5', 'C6', 'F6', 'A6', 'C7', 'F7']): n(at(8) + i * BEAT / 4, 'glockenspiel', p, 1.4, .42, .3)
n(at(8), 'violins', 'F5', BAR * 2, .34, .3, attack=.15); n(at(8), 'violas', 'C5', BAR * 2, .3, -.1, attack=.15); n(at(8), 'cellos', 'F3', BAR * 2, .34, -.25, attack=.15)
for i, (p, d) in enumerate([('A5', .5), ('C6', .5), ('A5', .5), ('F5', 1.0)]): n(at(8, 2) + sum([.5, .5, .5, 1][:i]) * BEAT * 2 / 1, 'clarinet', p, d * BEAT * 2 * .95, .36, -.3)
bounce(9, ['A4', 'C5', 'F5'], ['F2', 'C3'], v=.55)
# bars 10–11 · Again: the bounce, knocks on bar 10 beats 3 and 4
bounce(10, ['A4', 'C5'], ['F2', 'C3'], skip34=True, v=.5)
bounce(11, ['A#4', 'D5'], ['A#1', 'F2'], v=.42)
for i, p in enumerate(['F3', 'E3', 'D3', 'C3']): n(at(11) + i * BEAT, 'bassoon_stac', p, BEAT * .5, .28, .1)
# bar 12 · Button: the bassoon "wah-wah" after the last line
n(28.6, 'bassoon', 'A#2', .42, .5, 0, attack=.03); n(29.05, 'bassoon', 'A2', .8, .5, 0, attack=.03)
n(29.85, 'cellos_pizz', 'F2', .15, .3, -.2)
score = S.render(sc, dur=DUR)
score = S.room(score, size=.35, mix=.16)
os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
sf.write(os.path.join(HERE, 'out', 'score.wav'), score, SR)

# ---------------- foley (sound design table in TREATMENT.md §7) ----------------
fx = np.zeros((N, 2)); buzzbuf = np.zeros((N, 2))
def put(buf, x, t, g, pan=0.0):
    if t < DUR: add(buf, x, t, g, pan)
def brush(d):
    t = tt(d); x = bp(noise(d), 1500, 7000) * (.6 + .4 * np.abs(np.sin(t * 2 * np.pi * 9))) + bp(pink(d), 300, 1500) * 4
    return norm(x * np.sin(np.pi * np.clip(t / d, 0, 1)) ** .8, .5)
def pencil(d):
    t = tt(d); jit = np.repeat(rng.uniform(.2, 1, int(d * 34) + 1), int(SR / 34) + 1)[:len(t)]
    return bp(noise(d), 2200, 6500) * jit * np.sin(np.pi * np.clip(t / d, 0, 1)) ** .5
def snore(d):          # a small, cute snore: two slow breaths through a nose
    t = tt(d); e = np.clip(np.sin(np.pi * 2 * t / d), 0, 1) ** 1.5
    return norm(bp(noise(d), 180, 900) * (.6 + .4 * np.sin(2 * np.pi * 28 * t)) * e, .5)
def buzz(d, p0, p1):   # wing buzz: a soft saw with vibrato and wingbeat tremolo, panned along the flight
    t = tt(d); f = 210 + 14 * np.sin(2 * np.pi * 5.5 * t) + 6 * np.sin(2 * np.pi * 1.3 * t); ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(np.sin(k * ph) / k for k in range(1, 9)) * (.65 + .35 * np.sin(2 * np.pi * 24 * t))
    x = bp(x, 150, 3500); e = np.minimum(1, t / .15) * np.minimum(1, (d - t) / .15)
    y = norm(x * e, .5); pan = p0 + (p1 - p0) * np.clip(t / d, 0, 1)
    return np.stack([y * np.cos((pan + 1) * np.pi / 4), y * np.sin((pan + 1) * np.pi / 4)], 1) * 1.414
def knock():           # a soft wooden knock on a petal
    t = tt(.25); f = 260 * (1 + .6 * np.exp(-t * 60))
    return norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 30) + lp(noise(.25), 1800) * np.exp(-t * 80) * .6, .8)
def puff(d=.7):
    t = tt(d); return norm(lp(pink(d), 1800) * np.exp(-t * 6) * np.minimum(1, t / .02), .6)
def zip_(d):
    t = tt(d); f = 230 + 260 * (t / d); ph = 2 * np.pi * np.cumsum(f) / SR
    x = bp(sum(np.sin(k * ph) / k for k in range(1, 7)), 200, 4000) * np.sin(np.pi * t / d)
    return norm(x, .5)
def chirp():
    d = rng.uniform(.07, .14); t = tt(d); f0 = rng.uniform(3000, 4400)
    return np.sin(2 * np.pi * np.cumsum(f0 + 800 * np.sin(np.pi * t / d)) / SR) * np.sin(np.pi * t / d)
for e in EV:
    k, t, p = e['type'], e['t'], e.get('pan', 0)
    if k == 'brush': put(fx, brush(e['d']), t, .12, p)
    elif k == 'pencil': put(fx, pencil(e['d']), t, .08, p)
    elif k == 'snore': put(fx, snore(e['d']), t, .16, .1)
    elif k == 'buzz':                             # stereo (panned along the flight): placed directly
        y = buzz(e['d'], e['pan0'], e['pan1']); i = int(t * SR); j = min(N, i + len(y)); buzzbuf[i:j] += y[:j - i]
    elif k == 'knock': put(fx, knock(), t, .5, p)
    elif k == 'tick': put(fx, click(1.6, .6), t, .25, .1)
    elif k == 'whoosh': put(fx, whoosh(e['d'], .8), t, .3)
    elif k == 'pop': put(fx, pop(.8), t, .35); put(fx, puff(.9), t, .25)
    elif k == 'puff': put(fx, puff(.8), t, .32, .2)
    elif k == 'zip': put(fx, zip_(e['d']), t, .25, .3)
amb = lp(pink(DUR), 900) * 3; amb = norm(amb, .05); fx += np.stack([amb, np.roll(amb, 3000)], 1)
for i in range(10):                                   # a few far birds through the morning
    t0 = rng.uniform(.5, 29); pan = rng.uniform(-.8, .8)
    for j in range(rng.integers(1, 3)): put(fx, chirp(), t0 + j * .11, .025, pan)

# ---------------- voices (Bee a little left, Tulip a little right) ----------------
vo = np.zeros((N, 2))
for e in EV:
    if e['type'] != 'vo': continue
    x, sr = sf.read(os.path.join(HERE, 'voices', e['id'] + '.wav'), dtype='float32')
    if x.ndim > 1: x = x.mean(1)
    x = compress(resample_poly(x, SR, sr), thr=.2, ratio=3)
    add(vo, x, e['t'], 1.0, -.12 if e['who'] == 'bee' else .12)
ir = rng.standard_normal((int(.5 * SR), 2)) * np.exp(-np.arange(int(.5 * SR)) / SR * 10)[:, None]
ir = np.stack([lp(ir[:, 0], 4000), lp(ir[:, 1], 4000)], 1); ir /= np.sqrt((ir ** 2).sum(0))
vo = vo + .08 * np.stack([fftconvolve(vo[:, 0], ir[:, 0])[:N], fftconvolve(vo[:, 1], ir[:, 1])[:N]], 1)
vo = limit(vo, .9)

# ---------------- balance: voices ~10 dB over the music, music and buzz ducked under the voices ----------------
act = np.abs(vo).mean(1) > 1e-3
win = int(.25 * SR)
envv = np.convolve(act.astype(float), np.ones(win) / win, 'same')
duck = 10 ** (-4 * np.clip(envv * 1.6, 0, 1) / 20)
mus = score * duck[:, None]
vrms = dbfs(vo[act]) if act.any() else -20
mus *= 10 ** ((vrms - 10 - dbfs(mus[act] if act.any() else mus)) / 20)
buzzbuf *= 10 ** ((vrms - 16 - dbfs(buzzbuf[np.abs(buzzbuf).mean(1) > 1e-4])) / 20)
buzzbuf *= (10 ** (-8 * np.clip(envv * 1.6, 0, 1) / 20))[:, None]          # the buzz drops further under a line
fx *= 10 ** ((dbfs(mus) - 4 - dbfs(fx)) / 20)
mix = limit(vo + mus + fx + buzzbuf, .95)
sf.write(os.path.join(HERE, 'out', 'mix.wav'), mix.astype(np.float32), SR)
print(f'mix: {DUR:.1f}s  voice {vrms:.1f} dBFS  music {dbfs(mus):.1f}  fx {dbfs(fx):.1f}  buzz {dbfs(buzzbuf):.1f}')
