/**
 * MagicWish 2027: Graceful Audio Manager.
 * Crossfades 7 scene music tracks and plays SFX with gentle Web Audio fallback chimes
 * so missing audio files never produce console errors or broken interactions.
 */

const SCENE_TRACKS = {
  cover_night: 'music/scene_01_prologue',
  light_transform: 'music/scene_02_snow_memories',
  rebirth_city: 'music/scene_03_lantern_path',
  festive_yard: 'music/scene_04_hearth_magic',
  holiday_table: 'music/scene_05_midnight_jazz',
  wish_sky: 'music/scene_06_wishes_harp',
  finale_2027: 'music/scene_07_new_year_2027',
};

const SFX_NAMES = [
  'holiday_chimes',
  'magic_sparkle',
  'ice_glint',
  'gift_open',
  'champagne_pop',
  'champagne_bubbles',
  'festive_firework',
  'ui_chime',
  'scene_transition',
  'snow_throw',
  'snow_hit',
  'salad_chop',
  'glass_clink',
  'fireplace_crackling',
  'dog_bark_soft',
  'winter_wind',
];

export class AudioManager {
  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
    this.unlocked = false;
    this.currentSceneId = null;
    this.musicVolume = 0.34;
    this.sfxVolume = 0.55;
    this.ctx = null;
    this.availableMusic = new Map(); // trackBase -> url or false
    this.availableSfx = new Map(); // sfxName -> url or false
    this.activeAudio = null;
    this.fadingAudio = null;
    this.fadeTimer = null;
    this.probed = false;
    this.onChange = null;
  }

  async probeAssets() {
    if (this.probed) return;
    this.probed = true;
    const probe = async (base) => {
      const testExts = ['mp3', 'ogg'];
      for (const ext of testExts) {
        const url = `assets/audio/${base}.${ext}`;
        try {
          const res = await fetch(url, { method: 'HEAD' });
          if (res.ok) return url;
        } catch {
          // silent fallback
        }
      }
      return false;
    };

    const musicEntries = Object.values(SCENE_TRACKS);
    await Promise.all([
      ...musicEntries.map(async (name) => {
        const found = await probe(name);
        this.availableMusic.set(name, found);
      }),
      ...SFX_NAMES.map(async (name) => {
        const found = await probe(`sfx/${name}`);
        this.availableSfx.set(name, found);
      }),
    ]);

    if (this.enabled && this.unlocked && this.currentSceneId) {
      this.playSceneMusic(this.currentSceneId);
    }
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && !this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Web Audio unavailable
    }
    this.probeAssets().catch(() => {});
    if (this.enabled && this.currentSceneId) {
      this.playSceneMusic(this.currentSceneId);
    }
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) {
      if (this.activeAudio) {
        this.activeAudio.pause();
      }
      if (this.fadingAudio) {
        this.fadingAudio.pause();
      }
    } else if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.currentSceneId) {
        this.playSceneMusic(this.currentSceneId);
      }
    }
    if (typeof this.onChange === 'function') this.onChange(this.enabled);
  }

  toggle() {
    this.unlock();
    this.setEnabled(!this.enabled);
    if (this.enabled) this.playSfx('ui_chime');
    return this.enabled;
  }

  playSceneMusic(sceneId) {
    if (this.currentSceneId === sceneId && this.activeAudio && !this.activeAudio.paused) return;
    this.currentSceneId = sceneId;
    if (!this.enabled || !this.unlocked) return;

    const base = SCENE_TRACKS[sceneId];
    if (!base) return;
    const url = this.availableMusic.get(base);
    if (!url) return; // gracefully silent until asset exists

    try {
      const next = new Audio(url);
      next.loop = true;
      next.volume = 0;
      next.preload = 'auto';
      const playPromise = next.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
      this.crossfadeTo(next);
    } catch {
      // ignore playback issues
    }
  }

  crossfadeTo(nextAudio) {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadingAudio) {
      try {
        this.fadingAudio.pause();
      } catch {
        // ignore
      }
    }
    const prev = this.activeAudio;
    this.fadingAudio = prev;
    this.activeAudio = nextAudio;

    const steps = 18;
    const durationMs = 1100;
    let step = 0;
    const startVol = prev ? prev.volume : 0;

    this.fadeTimer = setInterval(() => {
      step += 1;
      const t = Math.min(1, step / steps);
      if (this.activeAudio) {
        this.activeAudio.volume = Math.max(0, Math.min(1, t * this.musicVolume));
      }
      if (prev) {
        prev.volume = Math.max(0, Math.min(1, (1 - t) * startVol));
      }
      if (t >= 1) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        if (prev) {
          try {
            prev.pause();
            prev.src = '';
          } catch {
            // ignore
          }
        }
        this.fadingAudio = null;
      }
    }, Math.round(durationMs / steps));
  }

  playSfx(name) {
    if (!this.enabled) return;
    if (!this.unlocked) return;

    const url = this.availableSfx.get(name);
    if (url) {
      try {
        const audio = new Audio(url);
        audio.volume = this.sfxVolume;
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => this.playSynthFallback(name));
        }
        return;
      } catch {
        // fall through to gentle synth
      }
    }
    this.playSynthFallback(name);
  }

  async playVoiceGreeting(role = 'family') {
    this.unlock();
    const candidates = [`assets/audio/voice/voice_${role}.mp3`, `assets/audio/voice/voice_${role}.ogg`, 'assets/audio/voice/voice_intro.mp3'];
    for (const url of candidates) {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        if (res.ok) {
          const prevVol = this.activeAudio ? this.activeAudio.volume : 0;
          if (this.activeAudio) this.activeAudio.volume = Math.min(prevVol, 0.14);
          const v = new Audio(url);
          v.volume = 0.92;
          v.addEventListener('ended', () => {
            if (this.activeAudio && this.enabled) this.activeAudio.volume = this.musicVolume;
          }, { once: true });
          await v.play();
          return true;
        }
      } catch {
        // silent fallback
      }
    }
    return false;
  }

  playSynthFallback(name) {
    if (!this.ctx || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      const playTone = (freq, dur, type = 'sine', gainPeak = 0.06, delay = 0, freqEnd = null) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        if (freqEnd !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + delay + dur);
        }
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.03);
      };

      const playNoiseBurst = (dur, filterFreq = 1800, gainPeak = 0.05, delay = 0) => {
        const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
        const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < sampleCount; i++) {
          data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
        }
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = filterFreq;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(gainPeak, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now + delay);
      };

      switch (name) {
        case 'festive_firework':
          playNoiseBurst(0.28, 900, 0.07, 0);
          playNoiseBurst(0.55, 2800, 0.04, 0.06);
          playTone(140, 0.25, 'triangle', 0.06, 0, 48);
          break;
        case 'champagne_pop':
          playTone(220, 0.14, 'sine', 0.12, 0, 520);
          playNoiseBurst(0.18, 2200, 0.09, 0.03);
          playNoiseBurst(0.85, 4200, 0.025, 0.14);
          break;
        case 'glass_clink':
          playTone(2349, 0.65, 'sine', 0.055, 0);
          playTone(3520, 0.45, 'sine', 0.03, 0.01);
          break;
        case 'gift_open':
        case 'holiday_chimes':
          playTone(587.33, 0.35, 'triangle', 0.05, 0);
          playTone(739.99, 0.35, 'triangle', 0.045, 0.08);
          playTone(880, 0.42, 'triangle', 0.05, 0.16);
          playTone(1174.66, 0.65, 'sine', 0.045, 0.24);
          break;
        case 'magic_sparkle':
          [880, 1174, 1480, 1760].forEach((f, idx) => playTone(f, 0.32, 'sine', 0.032, idx * 0.055));
          break;
        case 'snow_throw':
          playNoiseBurst(0.22, 1100, 0.045, 0);
          break;
        case 'snow_hit':
          playNoiseBurst(0.16, 650, 0.07, 0);
          break;
        case 'salad_chop':
          playNoiseBurst(0.08, 1600, 0.055, 0);
          playTone(420, 0.07, 'triangle', 0.03, 0, 220);
          break;
        case 'dog_bark_soft':
          playTone(420, 0.11, 'triangle', 0.05, 0, 560);
          playTone(540, 0.13, 'triangle', 0.045, 0.13, 330);
          break;
        case 'ui_chime':
          playTone(880, 0.22, 'sine', 0.038, 0);
          break;
        case 'scene_transition':
          playTone(440, 0.35, 'sine', 0.025, 0, 587.33);
          break;
        default:
          playTone(660, 0.2, 'sine', 0.028, 0);
      }
    } catch {
      // ignore synth error
    }
  }
}
