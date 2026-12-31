#!/usr/bin/env python3
"""MagicWish 2027 — Local Procedural SFX Synthesizer.

Uses numpy, scipy, and soundfile to generate 16 crisp, gentle, magical,
festive stereo 48 kHz WAV sound effects right now locally.

STRICT RULE: NO realistic air-raid sirens, explosions, gunfire, or scary sounds.
Every output is clearly labeled "model": "local-procedural-synth-v1".
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path
from typing import Callable

import numpy as np
import soundfile as sf
from scipy import signal

SR = 48000


def note_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def stereo_reverb(x: np.ndarray, rt60: float = 1.6, wet: float = 0.28, seed: int = 7) -> np.ndarray:
    """Lush, fast stereo convolution reverb using a decorrelated shaped noise IR."""
    rng = np.random.default_rng(seed)
    ir_len = int(SR * min(rt60, 3.0))
    t = np.arange(ir_len, dtype=np.float64) / SR
    decay = np.exp(-6.91 * t / max(rt60, 0.2))
    # Smooth onset (pre-delay + soft fade-in)
    pre = int(SR * 0.012)
    onset = np.clip((np.arange(ir_len) - pre) / (SR * 0.025), 0.0, 1.0)
    env = decay * onset

    b, a = signal.butter(2, 4200.0 / (SR / 2), btype="low")
    out = np.zeros_like(x, dtype=np.float64)
    for ch in range(2):
        ir = rng.standard_normal(ir_len) * env
        ir = signal.lfilter(b, a, ir)
        ir /= (np.sqrt(np.sum(ir**2)) + 1e-12)
        rev = signal.fftconvolve(x[:, ch], ir, mode="full")[: x.shape[0]]
        out[:, ch] = (1.0 - wet) * x[:, ch] + wet * rev
    return out


def pan_mono(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Equal-power pan: pan in [-1, 1]."""
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.column_stack([mono * math.cos(angle), mono * math.sin(angle)])


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    """Approximate pink noise via Voss-style FFT shaping."""
    white = rng.standard_normal(n)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    scale = 1.0 / np.maximum(freqs, 18.0) ** 0.55
    pink = np.fft.irfft(np.fft.rfft(white) * scale, n=n)
    pink /= (np.max(np.abs(pink)) + 1e-12)
    return pink


def add_stereo(buf: np.ndarray, clip: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    idx = int(start_s * SR)
    if idx >= buf.shape[0]:
        return
    end = min(buf.shape[0], idx + clip.shape[0])
    length = end - idx
    if length > 0:
        buf[idx:end] += clip[:length] * gain


def bell_tone(freq: float, dur: float, brightness: float = 1.0, decay_rate: float = 3.2) -> np.ndarray:
    """Pure crystalline bell/chime harmonic synthesis."""
    t = np.arange(int(SR * dur), dtype=np.float64) / SR
    attack = np.clip(t / 0.004, 0.0, 1.0)
    partials = [
        (1.0, 1.0, 1.0),
        (2.0, 0.34 * brightness, 1.45),
        (2.756, 0.22 * brightness, 2.1),
        (4.07, 0.14 * brightness, 2.8),
        (5.43, 0.07 * brightness, 3.6),
    ]
    sig = np.zeros_like(t)
    for ratio, amp, d_mult in partials:
        if freq * ratio < SR * 0.45:
            sig += amp * np.sin(2.0 * math.pi * freq * ratio * t) * np.exp(-decay_rate * d_mult * t)
    return sig * attack


def normalize_stereo(x: np.ndarray, peak_db: float = -1.5) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    # Remove any DC offset
    x = x - np.mean(x, axis=0, keepdims=True)
    peak = float(np.max(np.abs(x))) if x.size else 1.0
    target = 10.0 ** (peak_db / 20.0)
    if peak > 1e-8:
        x = x * (target / peak)
    # Gentle edge safety fade
    fade = min(int(SR * 0.006), x.shape[0] // 8)
    if fade > 1:
        win = np.linspace(0.0, 1.0, fade)[:, None]
        x[:fade] *= win
        x[-fade:] *= win[::-1]
    return x.astype(np.float32)


# ---------------------------------------------------------------------------
# 16 Festive Procedural SFX Generators
# ---------------------------------------------------------------------------

def sfx_winter_wind(rng: np.random.Generator) -> np.ndarray:
    dur = 6.5
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros((n, 2), dtype=np.float64)

    for ch in range(2):
        noise = pink_noise(n, rng)
        # Layer 1: deep soothing breeze
        b_lo, a_lo = signal.butter(2, [140.0 / (SR / 2), 620.0 / (SR / 2)], btype="band")
        low = signal.lfilter(b_lo, a_lo, noise)
        # Layer 2: drifting frosty air whisper
        b_hi, a_hi = signal.butter(2, [850.0 / (SR / 2), 2600.0 / (SR / 2)], btype="band")
        high = signal.lfilter(b_hi, a_hi, noise)
        phase = ch * 1.4
        lfo_lo = 0.55 + 0.45 * np.sin(2.0 * math.pi * 0.19 * t + phase)
        lfo_hi = 0.25 + 0.75 * (0.5 + 0.5 * np.sin(2.0 * math.pi * 0.31 * t + 0.8 + phase)) ** 2.0
        # Soft whistle harmonic sweeping softly
        w_freq = 480.0 + 130.0 * np.sin(2.0 * math.pi * 0.23 * t + phase)
        whistle = np.sin(2.0 * math.pi * np.cumsum(w_freq) / SR) * (0.018 * lfo_hi)
        out[:, ch] = low * lfo_lo * 0.85 + high * lfo_hi * 0.30 + whistle

    # Soft swell envelope
    env = np.sin(np.clip(t / dur, 0.0, 1.0) * math.pi) ** 0.5
    out *= env[:, None]
    return stereo_reverb(out, rt60=1.8, wet=0.22, seed=101)


def sfx_holiday_chimes(rng: np.random.Generator) -> np.ndarray:
    dur = 4.0
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # D major pentatonic crystalline notes
    midi_notes = [74, 78, 81, 86, 88, 90, 93, 98, 90, 86, 93, 98]
    times = [0.05, 0.18, 0.31, 0.48, 0.66, 0.82, 1.04, 1.25, 1.55, 1.82, 2.08, 2.32]
    for midi, t0 in zip(midi_notes, times):
        jitter = rng.uniform(-0.015, 0.015)
        tone = bell_tone(note_hz(midi), 1.8, brightness=1.1, decay_rate=2.4)
        pan = rng.uniform(-0.7, 0.7)
        add_stereo(buf, pan_mono(tone, pan), max(0.0, t0 + jitter), gain=rng.uniform(0.18, 0.28))

    # Subtle sleigh-bell sparkle shimmer layer
    for t0 in np.linspace(0.2, 2.2, 9):
        sh_n = int(SR * 0.18)
        st = np.arange(sh_n) / SR
        burst = pink_noise(sh_n, rng)
        b, a = signal.butter(3, [4800.0 / (SR / 2), 11500.0 / (SR / 2)], btype="band")
        sh = signal.lfilter(b, a, burst) * np.exp(-26.0 * st)
        add_stereo(buf, pan_mono(sh, rng.uniform(-0.6, 0.6)), t0, gain=0.12)

    return stereo_reverb(buf, rt60=2.2, wet=0.40, seed=102)


def sfx_magic_sparkle(rng: np.random.Generator) -> np.ndarray:
    dur = 2.8
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Ascending D major stardust run
    midis = [74, 78, 81, 86, 90, 93, 98, 102, 105]
    for idx, midi in enumerate(midis):
        t0 = 0.03 + idx * 0.068 + rng.uniform(-0.008, 0.008)
        tone = bell_tone(note_hz(midi), 1.5, brightness=1.3, decay_rate=3.0)
        pan = -0.75 + 1.5 * (idx / (len(midis) - 1))
        add_stereo(buf, pan_mono(tone, pan), t0, gain=0.22 * (0.85 + 0.04 * idx))
    # Tiny fairy dust noise tail
    d_n = int(SR * 1.4)
    dt = np.arange(d_n) / SR
    dust = rng.standard_normal(d_n) * np.exp(-3.2 * dt) * np.clip(dt / 0.18, 0.0, 1.0)
    b, a = signal.butter(3, [5500.0 / (SR / 2), 13000.0 / (SR / 2)], btype="band")
    dust = signal.lfilter(b, a, dust)
    add_stereo(buf, np.column_stack([dust, np.roll(dust, 90)]), 0.05, gain=0.08)
    return stereo_reverb(buf, rt60=2.0, wet=0.42, seed=103)


def sfx_ice_glint(rng: np.random.Generator) -> np.ndarray:
    dur = 1.6
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    for i, (m, dt, p) in enumerate([(98, 0.02, -0.25), (105, 0.07, 0.25), (102, 0.11, 0.0)]):
        tone = bell_tone(note_hz(m), 1.35, brightness=1.25, decay_rate=3.8)
        add_stereo(buf, pan_mono(tone, p), dt, gain=0.28 / (i + 1) ** 0.45)
    # Soft frosty shimmer
    s_n = int(SR * 0.55)
    st = np.arange(s_n) / SR
    b, a = signal.butter(2, [6500.0 / (SR / 2), 14000.0 / (SR / 2)], btype="band")
    frost = signal.lfilter(b, a, rng.standard_normal(s_n)) * np.exp(-7.0 * st)
    add_stereo(buf, pan_mono(frost, 0.1), 0.02, gain=0.09)
    return stereo_reverb(buf, rt60=1.5, wet=0.38, seed=104)


def sfx_gift_open(rng: np.random.Generator) -> np.ndarray:
    dur = 2.6
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Paper rustling bursts (ribbon + wrapping paper)
    b, a = signal.butter(2, [1400.0 / (SR / 2), 7200.0 / (SR / 2)], btype="band")
    for t0, length, gain, pan in [
        (0.05, 0.34, 0.34, -0.25),
        (0.32, 0.28, 0.28, 0.20),
        (0.58, 0.42, 0.38, -0.10),
        (1.02, 0.24, 0.24, 0.15),
    ]:
        rn = int(SR * length)
        rt = np.arange(rn) / SR
        env = np.sin(np.pi * rt / length) ** 1.3 * (0.65 + 0.35 * np.sin(2.0 * math.pi * 16.0 * rt))
        rustle = signal.lfilter(b, a, rng.standard_normal(rn)) * env
        add_stereo(buf, pan_mono(rustle, pan), t0, gain=gain)
    # Gentle lid lift pop
    pn = int(SR * 0.18)
    pt = np.arange(pn) / SR
    f = 220.0 + 180.0 * np.exp(-28.0 * pt)
    pop = np.sin(2.0 * math.pi * np.cumsum(f) / SR) * np.exp(-24.0 * pt)
    add_stereo(buf, pan_mono(pop, 0.0), 1.15, gain=0.45)
    # Joyful warm surprise chime chord (D-F#-A-D)
    for idx, m in enumerate([74, 78, 81, 86]):
        add_stereo(buf, pan_mono(bell_tone(note_hz(m), 1.3, 1.0, 2.8), -0.35 + idx * 0.23), 1.24 + idx * 0.045, gain=0.18)
    return stereo_reverb(buf, rt60=1.3, wet=0.26, seed=105)


def sfx_champagne_pop(rng: np.random.Generator) -> np.ndarray:
    dur = 1.8
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Classic woody cork pop: rapid upward resonant pitch sweep
    pn = int(SR * 0.14)
    pt = np.arange(pn) / SR
    f_sweep = 190.0 + 620.0 * (1.0 - np.exp(-45.0 * pt))
    cork = np.sin(2.0 * math.pi * np.cumsum(f_sweep) / SR) * np.exp(-34.0 * pt) * np.clip(pt / 0.002, 0.0, 1.0)
    add_stereo(buf, pan_mono(cork, 0.0), 0.12, gain=0.95)
    # Crisp transient snap
    sn = int(SR * 0.05)
    st = np.arange(sn) / SR
    b_sn, a_sn = signal.butter(2, [900.0 / (SR / 2), 4600.0 / (SR / 2)], btype="band")
    snap = signal.lfilter(b_sn, a_sn, rng.standard_normal(sn)) * np.exp(-85.0 * st)
    add_stereo(buf, pan_mono(snap, 0.0), 0.12, gain=0.6)
    # Soft celebratory fizzy mist tail
    fn = int(SR * 1.15)
    ft = np.arange(fn) / SR
    b_f, a_f = signal.butter(2, [2800.0 / (SR / 2), 11000.0 / (SR / 2)], btype="band")
    fizz = signal.lfilter(b_f, a_f, rng.standard_normal(fn)) * np.exp(-3.4 * ft) * np.clip(ft / 0.015, 0.0, 1.0)
    add_stereo(buf, np.column_stack([fizz, np.roll(fizz, 45)]), 0.14, gain=0.28)
    return stereo_reverb(buf, rt60=0.9, wet=0.18, seed=106)


def sfx_champagne_bubbles(rng: np.random.Generator) -> np.ndarray:
    dur = 4.5
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Soft effervescent bed
    t = np.arange(n) / SR
    b_f, a_f = signal.butter(2, [3600.0 / (SR / 2), 13000.0 / (SR / 2)], btype="band")
    bed = signal.lfilter(b_f, a_f, rng.standard_normal(n))
    swell = np.clip(t / 0.35, 0.0, 1.0) * np.clip((dur - t) / 0.7, 0.0, 1.0)
    buf[:, 0] += bed * swell * 0.09
    buf[:, 1] += np.roll(bed, 120) * swell * 0.09
    # Delicate popping micro-bubbles
    for _ in range(110):
        t0 = rng.uniform(0.08, dur - 0.18)
        bn = int(SR * rng.uniform(0.012, 0.028))
        bt = np.arange(bn) / SR
        f0 = rng.uniform(900.0, 3200.0)
        f = f0 * (1.0 + 0.65 * (bt / max(bt[-1], 1e-4)))
        pop = np.sin(2.0 * math.pi * np.cumsum(f) / SR) * np.maximum(0.0, np.sin(math.pi * bt / max(bt[-1], 1e-6))) ** 1.4
        add_stereo(buf, pan_mono(pop, rng.uniform(-0.85, 0.85)), t0, gain=rng.uniform(0.04, 0.13))
    return stereo_reverb(buf, rt60=0.65, wet=0.14, seed=107)


def sfx_festive_firework(rng: np.random.Generator) -> np.ndarray:
    """Gentle whimsical magical firework — NO loud boom, NO explosion!"""
    dur = 4.2
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Soft fairy-tale rising whistle
    wn = int(SR * 0.72)
    wt = np.arange(wn) / SR
    wf = 620.0 + 1450.0 * (wt / 0.72) ** 1.5
    whistle = np.sin(2.0 * math.pi * np.cumsum(wf) / SR) * np.sin(math.pi * wt / 0.72) ** 0.7
    add_stereo(buf, pan_mono(whistle, -0.15), 0.08, gain=0.16)
    # Soft airy bloom (gentle low-mid cushion, NOT a harsh bang)
    bln = int(SR * 0.48)
    blt = np.arange(bln) / SR
    b_bl, a_bl = signal.butter(2, [260.0 / (SR / 2), 1800.0 / (SR / 2)], btype="band")
    bloom = signal.lfilter(b_bl, a_bl, pink_noise(bln, rng)) * np.exp(-6.2 * blt) * np.clip(blt / 0.03, 0.0, 1.0)
    add_stereo(buf, np.column_stack([bloom, np.roll(bloom, 70)]), 0.78, gain=0.45)
    # Glittering twinkling sparkle shower cascade
    b_sp, a_sp = signal.butter(2, [3400.0 / (SR / 2), 12500.0 / (SR / 2)], btype="band")
    for i in range(28):
        t0 = 0.80 + rng.uniform(0.0, 2.0) ** 1.15
        midi = rng.choice([78, 81, 86, 88, 90, 93, 98])
        add_stereo(buf, pan_mono(bell_tone(note_hz(midi), 0.9, 1.2, 4.2), rng.uniform(-0.85, 0.85)), t0, gain=rng.uniform(0.06, 0.14))
        cn = int(SR * 0.06)
        ct = np.arange(cn) / SR
        crackle = signal.lfilter(b_sp, a_sp, rng.standard_normal(cn)) * np.exp(-55.0 * ct)
        add_stereo(buf, pan_mono(crackle, rng.uniform(-0.85, 0.85)), t0, gain=rng.uniform(0.06, 0.15))
    return stereo_reverb(buf, rt60=2.3, wet=0.45, seed=108)


def sfx_ui_chime(rng: np.random.Generator) -> np.ndarray:
    dur = 1.2
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    add_stereo(buf, pan_mono(bell_tone(note_hz(81), 1.0, 0.95, 4.2), -0.15), 0.01, gain=0.42)
    add_stereo(buf, pan_mono(bell_tone(note_hz(86), 1.1, 1.05, 3.6), 0.15), 0.065, gain=0.36)
    return stereo_reverb(buf, rt60=1.2, wet=0.30, seed=109)


def sfx_scene_transition(rng: np.random.Generator) -> np.ndarray:
    dur = 2.8
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    t = np.arange(n) / SR
    # Smooth airy whoosh
    env = np.sin(np.clip(t / 1.4, 0.0, 1.0) * math.pi) ** 1.6
    noise = pink_noise(n, rng)
    b1, a1 = signal.butter(2, [350.0 / (SR / 2), 2600.0 / (SR / 2)], btype="band")
    whoosh = signal.lfilter(b1, a1, noise) * env
    pan_curve = np.linspace(-0.8, 0.8, n)
    ang = (pan_curve + 1.0) * (math.pi / 4.0)
    buf[:, 0] += whoosh * np.cos(ang) * 0.42
    buf[:, 1] += whoosh * np.sin(ang) * 0.42
    # Dreamy Dmaj9 harp sweep
    for idx, m in enumerate([62, 66, 69, 73, 76, 78, 81, 86]):
        t0 = 0.22 + idx * 0.095
        add_stereo(buf, pan_mono(bell_tone(note_hz(m), 1.7, 0.9, 2.3), -0.65 + idx * 0.185), t0, gain=0.18)
    return stereo_reverb(buf, rt60=2.1, wet=0.40, seed=110)


def sfx_snow_throw(rng: np.random.Generator) -> np.ndarray:
    dur = 0.7
    n = int(SR * dur)
    t = np.arange(n) / SR
    noise = pink_noise(n, rng)
    # Two-stage filtered whoosh
    b, a = signal.butter(2, [550.0 / (SR / 2), 3400.0 / (SR / 2)], btype="band")
    env = np.exp(-((t - 0.22) / 0.11) ** 2)
    sig = signal.lfilter(b, a, noise) * env
    ang = (np.linspace(-0.5, 0.6, n) + 1.0) * (math.pi / 4.0)
    out = np.column_stack([sig * np.cos(ang), sig * np.sin(ang)])
    return stereo_reverb(out, rt60=0.45, wet=0.12, seed=111)


def sfx_snow_hit(rng: np.random.Generator) -> np.ndarray:
    dur = 0.8
    n = int(SR * dur)
    t = np.arange(n) / SR
    buf = np.zeros((n, 2), dtype=np.float64)
    # Soft fluffy low thud
    f = 135.0 * np.exp(-16.0 * t) + 52.0
    thud = np.sin(2.0 * math.pi * np.cumsum(f) / SR) * np.exp(-18.0 * t) * np.clip(t / 0.008, 0.0, 1.0)
    # Powdery crunch burst
    b, a = signal.butter(2, [700.0 / (SR / 2), 5200.0 / (SR / 2)], btype="band")
    crunch = signal.lfilter(b, a, rng.standard_normal(n)) * np.exp(-14.0 * t) * np.clip(t / 0.006, 0.0, 1.0)
    mono = thud * 0.6 + crunch * 0.55
    buf += pan_mono(mono, rng.uniform(-0.15, 0.15))
    return stereo_reverb(buf, rt60=0.55, wet=0.15, seed=112)


def sfx_salad_chop(rng: np.random.Generator) -> np.ndarray:
    """Four crisp gentle wooden cutting-board chops (festive kitchen foley)."""
    dur = 1.6
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    b_wood, a_wood = signal.butter(2, [280.0 / (SR / 2), 1400.0 / (SR / 2)], btype="band")
    b_veg, a_veg = signal.butter(2, [2200.0 / (SR / 2), 7500.0 / (SR / 2)], btype="band")
    for idx, t0 in enumerate([0.10, 0.42, 0.72, 1.05]):
        cn = int(SR * 0.12)
        ct = np.arange(cn) / SR
        wood = signal.lfilter(b_wood, a_wood, rng.standard_normal(cn)) * np.exp(-62.0 * ct)
        thock = np.sin(2.0 * math.pi * (240.0 + idx * 14.0) * ct) * np.exp(-52.0 * ct)
        slice_n = signal.lfilter(b_veg, a_veg, rng.standard_normal(cn)) * np.exp(-38.0 * ct)
        chop = wood * 0.85 + thock * 0.45 + slice_n * 0.42
        add_stereo(buf, pan_mono(chop, rng.uniform(-0.2, 0.2)), t0, gain=0.8)
    return stereo_reverb(buf, rt60=0.35, wet=0.10, seed=113)


def sfx_glass_clink(rng: np.random.Generator) -> np.ndarray:
    dur = 2.0
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Realistic crystal flute partials with gentle shimmer beating
    freqs = [(2140.0, 0.55, 2.6), (2146.5, 0.45, 2.7), (3310.0, 0.26, 3.6), (4820.0, 0.15, 4.8)]
    t = np.arange(n) / SR
    for t0, pan, pitch_m in [(0.04, -0.18, 1.0), (0.042, 0.18, 1.045)]:
        cn = int(SR * 1.7)
        ct = np.arange(cn) / SR
        sig = np.zeros_like(ct)
        for f, amp, dec in freqs:
            sig += amp * np.sin(2.0 * math.pi * f * pitch_m * ct) * np.exp(-dec * ct)
        sig *= np.clip(ct / 0.0015, 0.0, 1.0)
        add_stereo(buf, pan_mono(sig, pan), t0, gain=0.38)
    return stereo_reverb(buf, rt60=1.4, wet=0.28, seed=114)


def sfx_fireplace_crackling(rng: np.random.Generator) -> np.ndarray:
    dur = 6.5
    n = int(SR * dur)
    t = np.arange(n) / SR
    buf = np.zeros((n, 2), dtype=np.float64)
    # Cozy warm low ember rumble
    b_lo, a_lo = signal.butter(2, [45.0 / (SR / 2), 240.0 / (SR / 2)], btype="band")
    rumble_l = signal.lfilter(b_lo, a_lo, pink_noise(n, rng))
    rumble_r = signal.lfilter(b_lo, a_lo, pink_noise(n, rng))
    swell = np.clip(t / 0.4, 0.0, 1.0) * np.clip((dur - t) / 0.6, 0.0, 1.0)
    buf[:, 0] += rumble_l * swell * 0.45
    buf[:, 1] += rumble_r * swell * 0.45
    # Gentle wooden crackles and tiny ember pops
    b_cr, a_cr = signal.butter(2, [1600.0 / (SR / 2), 8500.0 / (SR / 2)], btype="band")
    for _ in range(48):
        t0 = rng.uniform(0.1, dur - 0.15)
        cn = int(SR * rng.uniform(0.008, 0.032))
        ct = np.arange(cn) / SR
        pop = signal.lfilter(b_cr, a_cr, rng.standard_normal(cn)) * np.exp(-rng.uniform(95.0, 220.0) * ct)
        add_stereo(buf, pan_mono(pop, rng.uniform(-0.7, 0.7)), t0, gain=rng.uniform(0.18, 0.62))
    # Soft mid-frequency wood snap warmth
    b_wm, a_wm = signal.butter(2, [500.0 / (SR / 2), 1700.0 / (SR / 2)], btype="band")
    for _ in range(14):
        t0 = rng.uniform(0.2, dur - 0.25)
        cn = int(SR * 0.055)
        ct = np.arange(cn) / SR
        snap = signal.lfilter(b_wm, a_wm, rng.standard_normal(cn)) * np.exp(-65.0 * ct)
        add_stereo(buf, pan_mono(snap, rng.uniform(-0.5, 0.5)), t0, gain=rng.uniform(0.22, 0.42))
    return stereo_reverb(buf, rt60=0.75, wet=0.14, seed=115)


def sfx_dog_bark_soft(rng: np.random.Generator) -> np.ndarray:
    """Two cute, gentle, friendly small-dog barks (warm & non-startling)."""
    dur = 1.5
    n = int(SR * dur)
    buf = np.zeros((n, 2), dtype=np.float64)
    b_f, a_f = signal.butter(2, [340.0 / (SR / 2), 1950.0 / (SR / 2)], btype="band")

    for t0, length, base_f, gain in [(0.12, 0.16, 460.0, 0.65), (0.48, 0.19, 510.0, 0.72)]:
        bn = int(SR * length)
        bt = np.arange(bn) / SR
        # Friendly rising-falling pitch contour
        u = bt / length
        f = base_f * (0.85 + 0.42 * np.sin(math.pi * u) ** 0.7)
        phase = 2.0 * math.pi * np.cumsum(f) / SR
        voice = 0.6 * np.sin(phase) + 0.28 * np.sin(2.0 * phase) + 0.14 * np.sin(3.0 * phase)
        breath = rng.standard_normal(bn) * 0.18
        env = np.sin(math.pi * u) ** 1.15 * np.exp(-2.8 * u)
        bark = signal.lfilter(b_f, a_f, (voice + breath) * env)
        add_stereo(buf, pan_mono(bark, 0.08), t0, gain=gain)

    return stereo_reverb(buf, rt60=0.55, wet=0.16, seed=116)


GENERATORS: list[tuple[str, Callable[[np.random.Generator], np.ndarray], int, str]] = [
    ("winter_wind", sfx_winter_wind, 5001, "Gentle stereo winter breeze through pine trees"),
    ("holiday_chimes", sfx_holiday_chimes, 5002, "Crystalline D-major wind chimes and soft sleigh bells"),
    ("magic_sparkle", sfx_magic_sparkle, 5003, "Ascending stardust glockenspiel sparkle"),
    ("ice_glint", sfx_ice_glint, 5004, "Delicate frozen crystal frost ping"),
    ("gift_open", sfx_gift_open, 5005, "Festive paper rustle, box pop, and surprise chime"),
    ("champagne_pop", sfx_champagne_pop, 5006, "Gentle cork pop and airy fizz"),
    ("champagne_bubbles", sfx_champagne_bubbles, 5007, "Sparkling effervescent crystal flute bubbles"),
    ("festive_firework", sfx_festive_firework, 5008, "Whimsical gentle firework whistle and twinkle shower"),
    ("ui_chime", sfx_ui_chime, 5009, "Clean soft glassy UI notification chime"),
    ("scene_transition", sfx_scene_transition, 5010, "Airy dreamy whoosh with Dmaj9 harp sweep"),
    ("snow_throw", sfx_snow_throw, 5011, "Soft brisk snowball whoosh"),
    ("snow_hit", sfx_snow_hit, 5012, "Fluffy powdery snow impact"),
    ("salad_chop", sfx_salad_chop, 5013, "Light festive wooden cutting-board vegetable chops"),
    ("glass_clink", sfx_glass_clink, 5014, "Warm sparkling crystal flute toast clink"),
    ("fireplace_crackling", sfx_fireplace_crackling, 5015, "Cozy wooden hearth rumble and gentle ember crackles"),
    ("dog_bark_soft", sfx_dog_bark_soft, 5016, "Two cute gentle friendly small-dog barks"),
]


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize local procedural SFX for MagicWish 2027")
    parser.add_argument(
        "--output-dir",
        default=r"C:\project\new-year\assets\audio_raw\sfx",
        help="Destination folder for raw 48 kHz WAV SFX files",
    )
    args = parser.parse_args()
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t_start = time.perf_counter()
    manifest_items = []

    for sfx_id, fn, seed, desc in GENERATORS:
        rng = np.random.default_rng(seed)
        audio = normalize_stereo(fn(rng), peak_db=-1.5)
        wav_path = out_dir / f"{sfx_id}.wav"
        sf.write(str(wav_path), audio, SR, subtype="PCM_16")
        dur = round(audio.shape[0] / SR, 3)
        size_b = wav_path.stat().st_size
        meta = {
            "id": sfx_id,
            "file": wav_path.name,
            "description": desc,
            "model": "local-procedural-synth-v1",
            "is_placeholder_synth": True,
            "license": "MIT (project procedural synthesis)",
            "seed": seed,
            "sample_rate": SR,
            "channels": 2,
            "duration": dur,
            "file_size_bytes": size_b,
            "safety_checked": True,
        }
        wav_path.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
        manifest_items.append(meta)
        print(f"[sfx] {sfx_id:22s} | {dur:5.2f}s | {size_b / 1024:7.1f} KB")

    manifest = {
        "project": "MagicWish 2027",
        "model": "local-procedural-synth-v1",
        "is_placeholder_synth": True,
        "count": len(manifest_items),
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
        "sfx": manifest_items,
    }
    (out_dir / "sfx_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Done: synthesized {len(manifest_items)} SFX in {manifest['elapsed_sec']:.2f}s -> {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
