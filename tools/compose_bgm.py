"""Render the two original looping scores. Requires NumPy, SciPy and ffmpeg."""
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
from scipy import signal, fft
from scipy.io import wavfile

RATE = 44100
OUT = Path(__file__).resolve().parents[1] / 'assets/audio'
FF = ['/opt/homebrew/bin/ffmpeg', '-hide_banner', '-nostats']
TAU = 2 * np.pi


def pluck(rng, hz, t, harp):
    # Karplus-Strong comb in the frequency domain. Fractional delay FIR
    # also damps upper partials. Pad past the decay to avoid pre-echo.
    size = fft.next_fast_len(len(t) * 3)
    period = RATE / hz
    lag = int(period)
    excitation = rng.normal(size=lag)
    excitation -= excitation.mean()
    excitation += 1.2 * np.sin(TAU * np.arange(lag) / lag)
    z = np.exp(-1j * TAU * fft.rfftfreq(size))
    damping = np.exp(-(1.65 if harp else 2.4) / hz)
    loop = damping * np.exp(-1j * TAU * lag * fft.rfftfreq(size))
    loop *= (1 + (period - lag) * (z - 1)) * (.5 + .25 * (z + z.conj()))
    y = fft.irfft(fft.rfft(excitation, size) / (1 - loop), size)[:len(t)]
    y = signal.sosfilt(signal.butter(2, 3000 if harp else 1650, fs=RATE, output='sos'), y)
    for f in ([410, 890] if harp else [105, 215, 480]):
        y += .65 * signal.lfilter(*signal.iirpeak(f, 4, fs=RATE), y)
    return y * (1 - np.exp(-t * 230))


def voice(rng, kind, midi, seconds):
    t = np.arange(round(seconds * RATE)) / RATE
    hz = 440 * 2 ** ((midi - 69) / 12)
    phase = TAU * hz * t
    if kind in ('harp', 'oud'):
        y = pluck(rng, hz, t, kind == 'harp')
    elif kind in ('felt', 'bell'):
        ratios = [1, 2.002, 3.009, 4.023, 5.04] if kind == 'felt' else [1, 2.74, 5.41]
        y = sum(np.sin(phase * r) * np.exp(-t * (.85 + .35*i)) / (1+i)**1.65
                for i, r in enumerate(ratios))
        y *= 1 - np.exp(-t * 65)
    else:
        bow = kind != 'flute'
        vib = np.sin(TAU * rng.uniform(4.3, 5.1) * t + .32*np.sin(4*t))
        phase += TAU * hz * np.cumsum((.005 if bow else .0028)*vib*(1-np.exp(-3*t))
                                       + .0012*np.sin(5*t) - .009*np.exp(-25*t)) / RATE
        if bow:
            y = np.zeros_like(t)
            for i in range(1, 25):
                body = sum(np.exp(-((i*hz-f)/w)**2) for f, w in [(260,85),(540,160),(1100,260)])
                y += np.sin(i*phase + .4*i*i) * (.58 + body) / i**1.26
            y *= (.81 + .15*np.sin(3*t) + .04*vib)
        else:
            y = np.sin(phase) + .15*np.sin(2*phase) + .042*np.sin(3*phase)
        air = signal.lfilter(*signal.iirpeak(1450 if bow else 2350, 1.3, fs=RATE),
                             rng.normal(size=len(t)))
        y += air * (.045 if bow else .10 + .6*np.exp(-18*t))
        y *= np.sin(np.pi*t/seconds)**(.85 if kind == 'pad' else .43)
    y *= np.minimum(1, t*200) * np.clip((seconds-t)*6, 0, 1)
    return y / np.max(np.abs(y))


def hall(rng, mix):
    t = np.arange(round(2.8*RATE))/RATE
    for channel in range(2):
        ir = rng.normal(size=len(t)) * np.exp(-2.55*t) * np.clip((t-.028)*28, 0, 1)
        warm = signal.lfilter([.19], [1, -.81], ir)
        ir = warm + (ir-warm)*np.exp(-6*t)
        ir /= np.linalg.norm(ir)
        ir[rng.integers(760, 3600, 13)] += rng.uniform(.045, .17, 13)
        wet = signal.fftconvolve(mix[:,channel]*.7 + mix[:,1-channel]*.3, ir)
        wet[:len(ir)-1] += wet[len(mix):]
        yield mix[:,channel] + .36*wet[:len(mix)]


def score(oasis):
    rng = np.random.default_rng(731 if oasis else 413)
    bars, duration = (26, 92) if oasis else (24, 100)
    mix = np.zeros((duration*RATE, 2))
    beat = duration/(4*bars)

    def note(b, kind, pitch, length, volume, pan):
        start = round((b*beat + .052*np.sin(b*.72) + rng.uniform(-.018,.018))*RATE)
        y = voice(rng, kind, pitch, length*beat)
        pan += rng.uniform(-.07, .07)
        stereo = y[:,None]*np.sqrt([1-pan,1+pan])*volume*rng.uniform(.86,1.09)
        start %= len(mix)
        cut = min(len(y), len(mix)-start)
        mix[start:start+cut] += stereo[:cut]
        mix[:len(y)-cut] += stereo[cut:]

    # Open voicings over a D/A pedal, with a raised fourth in the answers.
    chords = [(38,57,64,66),(45,61,64,71),(47,57,62,66),(42,57,61,68),
              (40,59,66,68),(45,59,64,73),(38,57,61,66),(45,54,59,64)]
    for bar in range(bars):
        b = bar*4
        root, mid, high, top = chords[bar%8]
        if oasis:
            note(b,'felt',root+12,5,.39,-.12)
            if bar%4 != 3:
                note(b+.04,'felt',high,4,.18,.24)
            for j, pitch in enumerate([mid, high, top, high+7]):
                if j and (j+bar)%4 == 0 or bar%4 == 3 and j>0:
                    continue
                note(b+[.52,1.04,1.75,3.04][j], 'harp' if j%2 else 'oud',
                     pitch, 3.5, .19 if j else .28, .48 if j%2 else -.51)
        else:
            for pitch, pan in [(38,-.48),(45,.45),(high-12,.18)]:
                note(b-.7,'pad',pitch+rng.uniform(-.055,.055),5.55,.18,pan)
            if bar%3 != 0:
                note(b+1.55,'oud',mid,3,.31,-.51)
                note(b+2.27,'harp',top,4,.22,.54)
            if bar%4 == 2:
                note(b+3,'bell',high+12,5,.059,.65)
                note(b+3.68,'bell',mid+12,5,.049,-.67)

    theme = [
        [(0,69,1.4),(1.55,73,.65),(2.3,76,2.9),(5.5,74,1.7),(8,71,2.6),(11,69,1.3)],
        [(0,66,1.6),(1.8,68,.8),(2.7,71,2.4),(6,73,1.4),(8,69,3.6)],
        [(0,69,1),(1.2,73,.9),(2.2,76,1.6),(4,78,3),(7.2,76,.7),(8,74,3.2),(12,71,1.6)],
        [(0,68,2.1),(2.4,69,1.3),(4,73,2.3),(6.6,71,1.1),(8,66,1.6),(10,62,4)]]
    if oasis:
        for i, phrase in enumerate(theme):
            for offset, pitch, length in phrase:
                note(16+i*16+offset,'flute',pitch,length,.265,.09)
    else:
        for i, pitches in enumerate([(50,57,54),(52,59,57),(47,54,61),
                                      (56,59,52),(50,57,64),(61,54,50)]):
            for offset, pitch, length in zip([0,5.3,9],[4.9,3.5,5.7],pitches):
                note(i*16+offset,'cello',pitch,length,.48,-.09)
    master = np.column_stack(list(hall(rng, mix)))
    # Leave a quiet breath at the splice, after folding both dry and hall tails.
    edge = np.sin(np.linspace(0,np.pi/2,1800))**2
    master[:len(edge)] *= edge[:,None]
    master[-len(edge):] *= edge[::-1,None]
    return master


def measure(path):
    log = subprocess.run(FF+['-i',str(path),'-af','ebur128,volumedetect','-f','null','-'],
                         check=True, capture_output=True, text=True).stderr
    return tuple(float(re.findall(key+r'\s+([-\d.]+)', log)[-1]) for key in ('I:', 'max_volume:'))


def render(name):
    OUT.mkdir(exist_ok=True)
    dest = OUT / ('bgm_'+name+'.mp3')
    data = score(name == 'oasis')
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp)/'mix.wav'
        wavfile.write(wav,RATE,data.astype('f'))
        gain = 10**((-18-measure(wav)[0])/20)
        for _ in range(3):
            wavfile.write(wav,RATE,(.79*np.tanh(data*gain/.79)).astype('f'))
            subprocess.run(FF+['-loglevel','error','-y','-i',str(wav),'-c:a','libmp3lame',
                               '-b:a','128k',str(dest)],check=True)
            loud, peak = measure(dest)
            if abs(loud+18)<.15:
                break
            gain *= 10**((-18-loud)/20)
    decoded = np.frombuffer(subprocess.check_output(FF+['-loglevel','error','-i',str(dest),
                                                       '-f','f32le','-']),'<f4').reshape(-1,2)
    delta = np.max(np.abs(decoded[-1]-decoded[0]))
    print(name,len(decoded)/RATE,dest.stat().st_size,loud,peak,delta, flush=True)
    assert 85<len(decoded)/RATE<110 and dest.stat().st_size<2200000
    assert abs(loud+18)<.5 and peak<=-1.5 and delta<.015 and np.max(abs(decoded))<1


if __name__ == '__main__':
    for track in ('oasis','dunes'):
        render(track)
