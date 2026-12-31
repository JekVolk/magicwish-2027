#!/usr/bin/env python3
"""MagicWish 2027 — Local Procedural 7-Track Instrumental Music Bed Synthesizer.

Produces a genuinely warm, cohesive, musical 7-track instrumental ambient/orchestral
preview/fallback soundtrack totaling 160s (2m40s), progressing from hopeful B-minor
into radiant triumphant D-major, with a shared melodic leitmotif.

All outputs are explicitly labeled "model": "local-procedural-synth-v1" and
"is_placeholder_synth": true so nothing is ever misrepresented as AI-generated.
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


def midi_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def pan_mono(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.column_stack([mono * math.cos(angle), mono * math.sin(angle)])


def add_clip(buf: np.ndarray, clip: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    idx = int(round(start_s * SR))
    if idx < 0:
        clip = clip[-idx:]
        idx = 0
    if idx >= buf.shape[0] or clip.shape[0] == 0:
        return
    end = min(buf.shape[0], idx + clip.shape[0])
    buf[idx:end] += clip[: end - idx] * gain


def stereo_reverb(x: np.ndarray, rt60: float = 2.8, wet: float = 0.34, cutoff: float = 3800.0, seed: int = 2027) -> np.ndarray:
    rng = np.random.default_rng(seed)
    ir_len = int(SR * min(rt60, 4.0))
    t = np.arange(ir_len, dtype=np.float64) / SR
    pre = int(SR * 0.018)
    onset = np.clip((np.arange(ir_len) - pre) / (SR * 0.035), 0.0, 1.0)
    env = np.exp(-6.91 * t / max(rt60, 0.3)) * onset
    b, a = signal.butter(2, cutoff / (SR / 2), btype="low")
    out = np.zeros_like(x, dtype=np.float64)
    for ch in range(2):
        ir = signal.lfilter(b, a, rng.standard_normal(ir_len) * env)
        ir /= (np.sqrt(np.sum(ir**2)) + 1e-12)
        rev = signal.fftconvolve(x[:, ch], ir, mode="full")[: x.shape[0]]
        out[:, ch] = (1.0 - wet) * x[:, ch] + wet * rev
    return out


# ---------------------------------------------------------------------------
# Musical Instrument Synthesizers
# ---------------------------------------------------------------------------

def felt_piano(midi: float, dur: float, vel: float = 0.7) -> np.ndarray:
    """Warm felt-piano voice with subtle unison detune & natural harmonic decay."""
    f = midi_hz(midi)
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    attack = np.clip(t / 0.012, 0.0, 1.0)
    release = np.clip((dur - t) / min(0.35, dur * 0.25), 0.0, 1.0)
    sig = np.zeros(n, dtype=np.float64)
    # Slight piano unison richness
    for det in (-0.0018, 0.0018):
        fd = f * (1.0 + det)
        for h, amp, dec in [(1, 1.0, 0.9), (2, 0.44 * vel, 1.8), (3, 0.20 * vel, 2.8), (4, 0.09 * vel, 4.2), (5, 0.04 * vel, 5.5)]:
            if fd * h < SR * 0.42:
                sig += amp * np.sin(2.0 * math.pi * fd * h * t) * np.exp(-dec * t)
    # Soft felt hammer warmth
    hammer = np.sin(2.0 * math.pi * f * 2.0 * t) * np.exp(-42.0 * t) * 0.08 * vel
    sig = (sig * 0.5 + hammer) * attack * release * vel
    b, a = signal.butter(2, min(4200.0, f * 7.5 + 900.0) / (SR / 2), btype="low")
    return signal.lfilter(b, a, sig)


def celesta_bell(midi: float, dur: float, vel: float = 0.6) -> np.ndarray:
    f = midi_hz(midi)
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    attack = np.clip(t / 0.005, 0.0, 1.0)
    sig = (
        1.0 * np.sin(2.0 * math.pi * f * t) * np.exp(-1.9 * t)
        + 0.28 * np.sin(2.0 * math.pi * f * 2.0 * t) * np.exp(-3.4 * t)
        + 0.16 * np.sin(2.0 * math.pi * f * 4.0 * t) * np.exp(-5.5 * t)
        + 0.08 * np.sin(2.0 * math.pi * f * 6.0 * t) * np.exp(-8.0 * t)
    )
    return sig * attack * vel


def harp_pluck(midi: float, dur: float, vel: float = 0.65) -> np.ndarray:
    """Rich glowing concert harp pluck with natural bright-to-warm harmonic decay."""
    f = midi_hz(midi)
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    attack = np.clip(t / 0.004, 0.0, 1.0)
    release = np.clip((dur - t) / min(0.25, dur * 0.2), 0.0, 1.0)
    sig = np.zeros(n, dtype=np.float64)
    for h in range(1, 7):
        if f * h < SR * 0.43:
            amp = (1.0 / (h ** 1.38)) * (0.9 + 0.1 * (h % 2))
            dec = 1.05 + 0.85 * h
            sig += amp * np.sin(2.0 * math.pi * f * h * t) * np.exp(-dec * t)
    return sig * attack * release * vel


def rhodes_ep(midi: float, dur: float, vel: float = 0.65) -> np.ndarray:
    """Warm cozy Rhodes electric piano with subtle bell tine and gentle shimmer."""
    f = midi_hz(midi)
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    attack = np.clip(t / 0.009, 0.0, 1.0)
    release = np.clip((dur - t) / min(0.32, dur * 0.2), 0.0, 1.0)
    body = (
        1.0 * np.sin(2.0 * math.pi * f * t) * np.exp(-0.85 * t)
        + 0.24 * np.sin(2.0 * math.pi * 2.0 * f * t) * np.exp(-2.1 * t)
    )
    tine = 0.22 * vel * np.sin(2.0 * math.pi * f * 7.0 * t) * np.exp(-16.0 * t)
    trem = 0.90 + 0.10 * np.sin(2.0 * math.pi * 3.8 * t)
    return (body + tine) * trem * attack * release * vel


def upright_bass(midi: float, dur: float, vel: float = 0.7) -> np.ndarray:
    f = midi_hz(midi)
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    attack = np.clip(t / 0.010, 0.0, 1.0)
    release = np.clip((dur - t) / 0.12, 0.0, 1.0)
    sig = (
        1.0 * np.sin(2.0 * math.pi * f * t) * np.exp(-2.2 * t)
        + 0.45 * np.sin(2.0 * math.pi * 2.0 * f * t) * np.exp(-4.5 * t)
        + 0.18 * np.sin(2.0 * math.pi * 3.0 * f * t) * np.exp(-7.5 * t)
    )
    b, a = signal.butter(2, 650.0 / (SR / 2), btype="low")
    return signal.lfilter(b, a, sig) * attack * release * vel


def warm_pad_chord(midis: list[float], dur: float, cutoff: float = 1150.0, vel: float = 0.32, attack_s: float = 0.9, release_s: float = 1.2) -> np.ndarray:
    """Lush stereo chorused string/orchestral pad."""
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float64) / SR
    att = np.clip(t / max(attack_s, 0.05), 0.0, 1.0) ** 1.2
    rel = np.clip((dur - t) / max(release_s, 0.08), 0.0, 1.0) ** 1.3
    env = att * rel
    out = np.zeros((n, 2), dtype=np.float64)

    for idx, m in enumerate(midis):
        f = midi_hz(m)
        # 3 detuned lush oscillators spread in stereo
        for det, pan in [(-0.0045, -0.55), (0.0, 0.0), (0.0045, 0.55)]:
            fd = f * (1.0 + det)
            # Soft band-limited saw-like harmonic sum
            voice = np.zeros(n, dtype=np.float64)
            phase0 = (idx * 0.7 + det * 100.0)
            for h in range(1, 7):
                if fd * h < min(cutoff * 2.2, SR * 0.4):
                    voice += (1.0 / (h ** 1.25)) * np.sin(2.0 * math.pi * fd * h * t + phase0)
            # Gentle vibrato swell
            vib = 1.0 + 0.08 * np.sin(2.0 * math.pi * (0.28 + 0.04 * idx) * t + idx)
            out += pan_mono(voice * vib, pan) * (vel / max(len(midis), 1))

    b, a = signal.butter(2, cutoff / (SR / 2), btype="low")
    out[:, 0] = signal.lfilter(b, a, out[:, 0]) * env
    out[:, 1] = signal.lfilter(b, a, out[:, 1]) * env
    return out


def soft_brush_hit(rng: np.random.Generator, dur: float = 0.14, vel: float = 0.14) -> np.ndarray:
    n = int(SR * dur)
    t = np.arange(n) / SR
    b, a = signal.butter(2, [2800.0 / (SR / 2), 9500.0 / (SR / 2)], btype="band")
    noise = signal.lfilter(b, a, rng.standard_normal(n))
    env = np.sin(np.clip(t / dur, 0.0, 1.0) * math.pi) ** 1.5
    return pan_mono(noise * env * vel, rng.uniform(-0.2, 0.2))


def soft_bell_pad_swell(midis: list[float], dur: float, vel: float = 0.28) -> np.ndarray:
    """Radiant warm French-horn-like brass/string swell for the finale."""
    return warm_pad_chord(midis, dur, cutoff=1950.0, vel=vel, attack_s=0.65, release_s=1.4)


def finalize_track(buf: np.ndarray, dur: float, fade_in: float = 0.6, fade_out: float = 1.4, peak_db: float = -1.5) -> np.ndarray:
    target_n = int(round(SR * dur))
    if buf.shape[0] > target_n:
        buf = buf[:target_n]
    elif buf.shape[0] < target_n:
        buf = np.pad(buf, ((0, target_n - buf.shape[0]), (0, 0)))

    fi = min(int(SR * fade_in), target_n // 4)
    fo = min(int(SR * fade_out), target_n // 4)
    if fi > 1:
        buf[:fi] *= (np.linspace(0.0, 1.0, fi) ** 1.3)[:, None]
    if fo > 1:
        buf[-fo:] *= (np.linspace(1.0, 0.0, fo) ** 1.6)[:, None]

    buf = buf - np.mean(buf, axis=0, keepdims=True)
    peak = float(np.max(np.abs(buf))) if buf.size else 1.0
    target = 10.0 ** (peak_db / 20.0)
    if peak > 1e-8:
        buf = buf * (target / peak)
    return buf.astype(np.float32)


# ---------------------------------------------------------------------------
# 7 Cohesive Scene Soundtracks (Bm -> D Major, Total = 160s)
# ---------------------------------------------------------------------------

def track_01_prologue() -> tuple[np.ndarray, dict]:
    dur, bpm = 22.0, 72
    beat = 60.0 / bpm
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)
    rng = np.random.default_rng(701)

    # Gentle starry air whisper
    t = np.arange(buf.shape[0]) / SR
    b_air, a_air = signal.butter(2, [600.0 / (SR / 2), 2400.0 / (SR / 2)], btype="band")
    air = signal.lfilter(b_air, a_air, rng.standard_normal(buf.shape[0])) * (0.012 + 0.008 * np.sin(2.0 * math.pi * 0.2 * t))
    buf[:, 0] += air
    buf[:, 1] += np.roll(air, 180)

    # Chord progression: Bm | G | D | A (slow, nostalgic, hopeful)
    chords = [
        ([47, 54, 59, 62], 0.0, 6.2),
        ([43, 50, 55, 62], 5.4, 6.2),
        ([50, 57, 62, 66], 10.8, 6.0),
        ([45, 52, 57, 61], 16.0, 6.0),
    ]
    for c, s, d in chords:
        add_clip(buf, warm_pad_chord(c, d, cutoff=900.0, vel=0.34, attack_s=1.2, release_s=1.4), s)

    # Shared leitmotif on celesta (B-D-F#-E-D-A-B)
    motif = [(71, 2.0), (74, 3.3), (78, 4.7), (76, 6.7), (74, 8.2), (69, 10.8), (71, 12.6), (74, 15.0), (78, 17.1), (81, 19.0)]
    for m, t0 in motif:
        add_clip(buf, pan_mono(celesta_bell(m, 2.8, vel=0.34), rng.uniform(-0.35, 0.35)), t0)

    # Sparse felt piano bass echoes
    for m, t0 in [(47, 0.4), (54, 2.8), (43, 5.8), (50, 8.5), (50, 11.2), (57, 13.6), (45, 16.3), (52, 18.8)]:
        add_clip(buf, pan_mono(felt_piano(m, 3.2, vel=0.38), -0.18), t0)

    buf = stereo_reverb(buf, rt60=3.1, wet=0.38, cutoff=3600.0, seed=701)
    return finalize_track(buf, dur, fade_in=1.1, fade_out=1.8), {
        "scene_id": "scene_01_prologue",
        "title": "Winter Twilight Prologue",
        "bpm": bpm,
        "key": "Bm",
        "duration": dur,
    }


def track_02_snow_memories() -> tuple[np.ndarray, dict]:
    dur, bpm = 22.0, 78
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)

    prog = [
        ([47, 54, 59, 62, 66], [59, 62, 66, 71, 66, 62, 59, 54]),  # Bm
        ([43, 50, 55, 59, 62], [55, 59, 62, 67, 62, 59, 55, 50]),  # G
        ([45, 52, 57, 61, 64], [57, 61, 64, 69, 64, 61, 57, 52]),  # A
        ([50, 57, 62, 66, 69], [57, 62, 66, 74, 69, 66, 62, 57]),  # D
    ]
    for i in range(7):
        pad_c, arp = prog[i % len(prog)]
        t0 = i * bar
        add_clip(buf, warm_pad_chord(pad_c[:4], bar + 0.8, cutoff=1080.0, vel=0.30, attack_s=0.7, release_s=1.0), t0)
        for j, m in enumerate(arp):
            add_clip(buf, pan_mono(felt_piano(m, 1.9, vel=0.34 + 0.08 * (j % 4 == 0)), -0.3 + 0.08 * j), t0 + j * (beat * 0.5))
        # Tender music-box melody accent
        if i % 2 == 1:
            add_clip(buf, pan_mono(celesta_bell(arp[3] + 12, 2.2, vel=0.22), 0.25), t0 + beat * 1.5)
            add_clip(buf, pan_mono(celesta_bell(arp[4] + 12, 2.2, vel=0.18), -0.15), t0 + beat * 3.0)

    buf = stereo_reverb(buf, rt60=2.8, wet=0.34, cutoff=3900.0, seed=702)
    return finalize_track(buf, dur, fade_in=0.7, fade_out=1.6), {
        "scene_id": "scene_02_snow_memories",
        "title": "Snowfall & Quiet Wishes",
        "bpm": bpm,
        "key": "Bm -> G",
        "duration": dur,
    }


def track_03_lantern_path() -> tuple[np.ndarray, dict]:
    dur, bpm = 22.0, 84
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)

    prog = [
        ([43, 50, 55, 59], [55, 62, 67, 71]),  # G
        ([50, 57, 62, 66], [57, 62, 66, 74]),  # D
        ([47, 54, 59, 62], [59, 62, 66, 71]),  # Bm
        ([45, 52, 57, 61], [57, 64, 69, 73]),  # A
    ]
    melody = [71, 74, 78, 76, 74, 71, 74, 73]
    for i in range(8):
        pad_c, plucks = prog[i % len(prog)]
        t0 = i * bar
        add_clip(buf, warm_pad_chord(pad_c, bar + 0.6, cutoff=1280.0, vel=0.32, attack_s=0.6, release_s=0.9), t0)
        # Warm pizzicato-like harp pulse
        for j in range(4):
            add_clip(buf, pan_mono(harp_pluck(plucks[j], 1.3, vel=0.36), -0.35 + 0.22 * j), t0 + j * beat)
            if j % 2 == 1:
                add_clip(buf, pan_mono(harp_pluck(plucks[(j + 2) % 4] + 12, 1.1, vel=0.20), 0.3), t0 + j * beat + beat * 0.5)
        # Rising hopeful melody
        add_clip(buf, pan_mono(celesta_bell(melody[i % len(melody)], 2.0, vel=0.26), 0.12), t0 + beat * 0.5)
        add_clip(buf, pan_mono(felt_piano(melody[(i + 1) % len(melody)], 2.2, vel=0.32), -0.10), t0 + beat * 2.5)

    buf = stereo_reverb(buf, rt60=2.6, wet=0.32, cutoff=4000.0, seed=703)
    return finalize_track(buf, dur, fade_in=0.6, fade_out=1.5), {
        "scene_id": "scene_03_lantern_path",
        "title": "Path of Warm Lanterns",
        "bpm": bpm,
        "key": "G -> Bm",
        "duration": dur,
    }


def track_04_hearth_magic() -> tuple[np.ndarray, dict]:
    dur, bpm = 22.0, 88
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)

    prog = [
        ([50, 57, 62, 66], 38),  # D
        ([47, 54, 59, 62], 47),  # Bm
        ([43, 50, 55, 59], 43),  # G
        ([45, 52, 57, 64], 45),  # Asus2/A
    ]
    for i in range(8):
        chord, bass = prog[i % len(prog)]
        t0 = i * bar
        add_clip(buf, warm_pad_chord(chord, bar + 0.5, cutoff=1220.0, vel=0.28, attack_s=0.65, release_s=0.9), t0)
        add_clip(buf, pan_mono(upright_bass(bass, beat * 2.2, vel=0.45), -0.05), t0)
        add_clip(buf, pan_mono(upright_bass(bass + 7, beat * 1.4, vel=0.32), -0.05), t0 + beat * 2.0)
        # Cozy Rhodes chord pulses
        for j in (0.0, 1.5, 3.0):
            for idx, m in enumerate(chord[1:]):
                add_clip(buf, pan_mono(rhodes_ep(m + 12, 1.8, vel=0.28), -0.25 + idx * 0.25), t0 + j * beat + idx * 0.025)
        # Prologue motif returning gently in D major!
        for j, m in enumerate([74, 78, 81, 78]):
            if (i + j) % 2 == 0:
                add_clip(buf, pan_mono(celesta_bell(m, 1.8, vel=0.22), 0.22 * (-1 if j % 2 else 1)), t0 + j * beat + 0.1)

    buf = stereo_reverb(buf, rt60=2.3, wet=0.30, cutoff=3900.0, seed=704)
    return finalize_track(buf, dur, fade_in=0.6, fade_out=1.5), {
        "scene_id": "scene_04_hearth_magic",
        "title": "Cozy Hearth & Gift Magic",
        "bpm": bpm,
        "key": "D",
        "duration": dur,
    }


def track_05_midnight_jazz() -> tuple[np.ndarray, dict]:
    """Gentle cozy holiday jazz chords (Em9 -> A13 -> Dmaj9 -> Gmaj9) + upright bass + brushed rhythm."""
    dur, bpm = 24.0, 96
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)
    rng = np.random.default_rng(705)

    # Lush holiday jazz voicings
    jazz_bars = [
        ([55, 59, 62, 66], [40, 43, 47, 45]),  # Em9
        ([55, 61, 64, 66], [45, 48, 49, 43]),  # A13
        ([54, 57, 61, 64], [38, 42, 45, 47]),  # Dmaj9
        ([54, 59, 62, 64], [43, 47, 50, 42]),  # Gmaj9
    ]
    vibe_lines = [
        [(74, 0.5), (76, 1.5), (78, 2.75)],
        [(76, 0.0), (73, 1.5), (71, 3.0)],
        [(73, 0.5), (76, 1.5), (81, 2.5)],
        [(78, 0.5), (74, 2.0), (71, 3.25)],
    ]
    num_bars = int(dur / bar) + 1
    for i in range(num_bars):
        voicing, walk = jazz_bars[i % len(jazz_bars)]
        t0 = i * bar
        if t0 >= dur:
            break
        # Warm mellow pad underneath
        add_clip(buf, warm_pad_chord([voicing[0] - 12] + voicing[:3], bar + 0.3, cutoff=980.0, vel=0.18, attack_s=0.4, release_s=0.6), t0)
        # Comping jazz Rhodes chords (swung soft placements)
        for comp_b, c_dur, c_vel in [(0.0, 1.8, 0.30), (1.66, 1.4, 0.23), (3.0, 1.0, 0.20)]:
            for k, m in enumerate(voicing):
                add_clip(buf, pan_mono(rhodes_ep(m, c_dur, vel=c_vel), -0.35 + k * 0.23), t0 + comp_b * beat + k * 0.018)
        # Walking warm upright bass
        for j, bm in enumerate(walk):
            add_clip(buf, pan_mono(upright_bass(bm, beat * 0.95, vel=0.52), -0.06), t0 + j * beat)
        # Soft brushed shaker swing groove
        for j in range(4):
            add_clip(buf, soft_brush_hit(rng, 0.13, 0.14 if j % 2 == 1 else 0.08), t0 + j * beat)
            add_clip(buf, soft_brush_hit(rng, 0.09, 0.07), t0 + (j + 0.66) * beat)
        # Soft vibraphone holiday melody
        for vm, vb in vibe_lines[i % len(vibe_lines)]:
            add_clip(buf, pan_mono(celesta_bell(vm, 1.6, vel=0.22), rng.uniform(-0.3, 0.3)), t0 + vb * beat)

    buf = stereo_reverb(buf, rt60=1.8, wet=0.24, cutoff=4200.0, seed=705)
    return finalize_track(buf, dur, fade_in=0.5, fade_out=1.5), {
        "scene_id": "scene_05_midnight_jazz",
        "title": "Festive Table & Midnight Jazz",
        "bpm": bpm,
        "key": "Em9 -> Dmaj9",
        "duration": dur,
    }


def track_06_wishes_harp() -> tuple[np.ndarray, dict]:
    """Flowing shimmering harp arpeggios ascending F#m -> A -> G -> D."""
    dur, bpm = 22.0, 82
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)

    prog = [
        ([42, 49, 54, 57], [54, 57, 61, 66, 69, 73, 69, 66]),  # F#m
        ([45, 52, 57, 61], [57, 61, 64, 69, 73, 76, 73, 69]),  # A
        ([43, 50, 55, 59], [55, 59, 62, 67, 71, 74, 71, 67]),  # G
        ([50, 57, 62, 66], [57, 62, 66, 69, 74, 78, 81, 86]),  # D radiant resolve
    ]
    num_bars = int(dur / bar) + 1
    for i in range(num_bars):
        pad_c, arp = prog[i % len(prog)]
        t0 = i * bar
        if t0 >= dur:
            break
        add_clip(buf, warm_pad_chord(pad_c, bar + 0.9, cutoff=1350.0, vel=0.30, attack_s=0.8, release_s=1.1), t0)
        for j, m in enumerate(arp):
            pan = -0.65 + 1.3 * (j / max(len(arp) - 1, 1))
            add_clip(buf, pan_mono(harp_pluck(m, 2.2, vel=0.38 + 0.06 * (j == 0)), pan), t0 + j * (beat * 0.5))
        # Glimmering star chimes on alternating bars
        if i % 2 == 0:
            add_clip(buf, pan_mono(celesta_bell(arp[4] + 12, 2.5, vel=0.22), 0.35), t0 + beat * 2.0)
            add_clip(buf, pan_mono(celesta_bell(arp[5] + 12, 2.5, vel=0.18), -0.35), t0 + beat * 3.0)

    buf = stereo_reverb(buf, rt60=3.1, wet=0.40, cutoff=4400.0, seed=706)
    return finalize_track(buf, dur, fade_in=0.7, fade_out=1.6), {
        "scene_id": "scene_06_wishes_harp",
        "title": "Starlit Wishes & Golden Harp",
        "bpm": bpm,
        "key": "F#m -> A -> D",
        "duration": dur,
    }


def track_07_new_year_2027() -> tuple[np.ndarray, dict]:
    """Uplifting triumphant D-major orchestral-ambient finale echoing Scene 1 motif."""
    dur, bpm = 26.0, 102
    beat = 60.0 / bpm
    bar = beat * 4
    buf = np.zeros((int(SR * dur), 2), dtype=np.float64)

    prog = [
        ([38, 50, 57, 62, 66], 38),  # D major
        ([45, 52, 57, 61, 64], 45),  # A
        ([47, 54, 59, 62, 66], 47),  # Bm (hopeful nod)
        ([43, 50, 55, 59, 62], 43),  # G
        ([50, 57, 62, 66, 69], 38),  # D triumphant
        ([43, 50, 55, 59, 62], 43),  # G
        ([45, 52, 57, 61, 69], 45),  # A
        ([38, 50, 57, 62, 66, 74], 38),  # Radiant D resolution
    ]
    fanfare = [74, 78, 81, 79, 78, 76, 74, 78, 81, 86, 85, 86]

    for i, (chord, bass) in enumerate(prog):
        t0 = i * bar
        if t0 >= dur - 0.5:
            break
        swell_vel = 0.34 if i < 4 else 0.44
        add_clip(buf, soft_bell_pad_swell(chord, bar + 1.4, vel=swell_vel), t0)
        add_clip(buf, pan_mono(upright_bass(bass, bar * 0.92, vel=0.50), 0.0), t0)
        # Grand golden harp sweep each bar
        for k, m in enumerate(chord[1:] + [chord[-1] + 12]):
            add_clip(buf, pan_mono(harp_pluck(m, 2.4, vel=0.34), -0.6 + 0.24 * k), t0 + k * 0.08)
        # Joyful piano chord hits on beat 1 and 3
        for hit_b, hv in [(0.0, 0.40), (2.0, 0.30)]:
            for m in chord[1:4]:
                add_clip(buf, pan_mono(felt_piano(m, 1.9, vel=hv), -0.15), t0 + hit_b * beat)
        # Radiant bell fanfare motif (major transformation of Scene 1!)
        m1 = fanfare[(i * 2) % len(fanfare)]
        m2 = fanfare[(i * 2 + 1) % len(fanfare)]
        add_clip(buf, pan_mono(celesta_bell(m1, 2.4, vel=0.32), 0.18), t0 + beat * 0.5)
        add_clip(buf, pan_mono(celesta_bell(m2, 2.6, vel=0.30), -0.18), t0 + beat * 2.5)

    # Final golden sparkle arpeggio tail resolving on radiant D major
    final_t = min(dur - 5.2, 20.4)
    for idx, m in enumerate([62, 66, 69, 74, 78, 81, 86, 90, 93, 98]):
        add_clip(buf, pan_mono(celesta_bell(m, 4.2, vel=0.28), -0.7 + idx * 0.155), final_t + idx * 0.14)
    add_clip(buf, soft_bell_pad_swell([38, 50, 54, 57, 62, 66, 74], 5.6, vel=0.40), final_t)

    buf = stereo_reverb(buf, rt60=3.4, wet=0.38, cutoff=4600.0, seed=707)
    return finalize_track(buf, dur, fade_in=0.6, fade_out=2.6), {
        "scene_id": "scene_07_new_year_2027",
        "title": "Radiant New Year 2027 Finale",
        "bpm": bpm,
        "key": "D",
        "duration": dur,
    }


TRACKS: list[Callable[[], tuple[np.ndarray, dict]]] = [
    track_01_prologue,
    track_02_snow_memories,
    track_03_lantern_path,
    track_04_hearth_magic,
    track_05_midnight_jazz,
    track_06_wishes_harp,
    track_07_new_year_2027,
]


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize cohesive 7-track instrumental music bed for MagicWish 2027")
    parser.add_argument(
        "--output-dir",
        default=r"C:\project\new-year\assets\audio_raw\music",
        help="Destination folder for raw 48 kHz WAV music tracks",
    )
    args = parser.parse_args()
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t_start = time.perf_counter()
    items = []
    total_sec = 0.0

    for fn in TRACKS:
        audio, info = fn()
        wav_path = out_dir / f"{info['scene_id']}.wav"
        sf.write(str(wav_path), audio, SR, subtype="PCM_16")
        actual_dur = round(audio.shape[0] / SR, 3)
        total_sec += actual_dur
        size_b = wav_path.stat().st_size
        meta = {
            **info,
            "file": wav_path.name,
            "model": "local-procedural-synth-v1",
            "is_placeholder_synth": True,
            "license": "MIT (project procedural synthesis)",
            "instrumental": True,
            "sample_rate": SR,
            "channels": 2,
            "actual_duration": actual_dur,
            "file_size_bytes": size_b,
        }
        wav_path.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
        items.append(meta)
        print(f"[music] {info['scene_id']:24s} | {actual_dur:5.2f}s | {info['bpm']:3d} BPM | {info['key']:14s} | {size_b / (1024*1024):.2f} MB")

    manifest = {
        "project": "MagicWish 2027",
        "model": "local-procedural-synth-v1",
        "is_placeholder_synth": True,
        "count": len(items),
        "total_duration_sec": round(total_sec, 2),
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
        "tracks": items,
    }
    (out_dir / "music_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Done: synthesized {len(items)} tracks ({total_sec:.1f}s total) in {manifest['elapsed_sec']:.2f}s -> {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
