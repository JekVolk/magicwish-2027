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
    this.activeAudioSceneId = null;
    this.fadingAudio = null;
    this.activeVoice = null;
    this._voiceCleanup = null;
    this.voiceGen = 0;
    this.speechGen = 0;
    this.activeSfx = new Set();
    this._pausedByHidden = false;
    this._pausedVoiceByHidden = false;
    this.isDucked = false;
    this.cachedUkVoice = null;
    this.fadeTimer = null;
    this.probed = false;
    this.onChange = null;
    this.onVoiceStop = null;
    this._initSpeechVoices();
  }

  _initSpeechVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.cachedUkVoice =
        voices.find((v) => /^uk/i.test(v.lang)) ||
        voices.find((v) => /ukrain/i.test(v.name)) ||
        null;
    };
    pick();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', pick);
    } catch {
      // ignore older browsers
    }
  }

  getTargetMusicVol() {
    return this.isDucked ? Math.min(this.musicVolume, 0.12) : this.musicVolume;
  }

  applyDucking(ducked) {
    this.isDucked = Boolean(ducked);
    const target = this.getTargetMusicVol();
    if (this.activeAudio && !this.fadeTimer && this.enabled) {
      this.activeAudio.volume = target;
    }
    if (this.fadingAudio && this.isDucked) {
      this.fadingAudio.volume = Math.min(this.fadingAudio.volume, target);
    }
  }

  async probeAssets() {
    if (this.probed) return;
    this.probed = true;
    // Read prebuilt audio manifest once instead of 23+ parallel HEAD requests!
    try {
      const res = await fetch('assets/audio/manifest.json');
      if (res.ok) {
        const manifest = await res.json();
        const musicItems = manifest.music || [];
        musicItems.forEach((m) => {
          const rawPath = typeof m.mp3 === 'string' ? m.mp3 : m.mp3?.path;
          const url = rawPath
            ? `assets/audio/${rawPath.replace(/^assets\/audio\//, '')}`
            : `assets/audio/music/${m.id}.mp3`;
          this.availableMusic.set(`music/${m.id}`, url);
        });
        const sfxItems = manifest.sfx || [];
        sfxItems.forEach((s) => {
          const rawPath = typeof s.mp3 === 'string' ? s.mp3 : s.mp3?.path;
          const url = rawPath
            ? `assets/audio/${rawPath.replace(/^assets\/audio\//, '')}`
            : `assets/audio/sfx/${s.id}.mp3`;
          this.availableSfx.set(s.id, url);
        });
        if (this.enabled && this.unlocked && this.currentSceneId) {
          this.playSceneMusic(this.currentSceneId);
        }
        return;
      }
    } catch {
      // Fallback gracefully if manifest unavailable
    }
    // Minimal deterministic map without firing HEAD storm
    Object.values(SCENE_TRACKS).forEach((name) => this.availableMusic.set(name, `assets/audio/${name}.mp3`));
    SFX_NAMES.forEach((name) => this.availableSfx.set(name, `assets/audio/sfx/${name}.mp3`));
  }

  _clearFadeTimer() {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  _stopAllSfx() {
    const list = Array.from(this.activeSfx);
    this.activeSfx.clear();
    for (const sfx of list) {
      try {
        sfx.pause();
        sfx.currentTime = 0;
        sfx.removeAttribute('src');
        sfx.load();
      } catch {
        // ignore
      }
    }
  }

  pauseForHidden() {
    this._clearFadeTimer();
    if (this.fadingAudio) {
      try {
        this.fadingAudio.pause();
        this.fadingAudio.removeAttribute('src');
        this.fadingAudio.load();
      } catch {
        // ignore
      }
      this.fadingAudio = null;
    }
    if (this.activeAudio && !this.activeAudio.paused) {
      this._pausedByHidden = true;
      this.activeAudio.pause();
    }
    if (this.activeVoice && !this.activeVoice.paused) {
      this._pausedVoiceByHidden = true;
      this.activeVoice.pause();
    }
    this._stopAllSfx();
    this.stopSpeech();
  }

  resumeFromHidden() {
    if (this._pausedByHidden && this.enabled && this.activeAudio) {
      this._pausedByHidden = false;
      this.activeAudio.play().catch(() => {});
    }
    if (this._pausedVoiceByHidden && this.enabled && this.activeVoice) {
      this._pausedVoiceByHidden = false;
      this.activeVoice.play().catch(() => {});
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
      this._clearFadeTimer();
      this._pausedByHidden = false;
      if (this.activeAudio) {
        this.activeAudio.pause();
      }
      if (this.fadingAudio) {
        try {
          this.fadingAudio.pause();
          this.fadingAudio.removeAttribute('src');
          this.fadingAudio.load();
        } catch {
          // ignore
        }
        this.fadingAudio = null;
      }
      this._stopAllSfx();
      this.stopVoice();
      this.stopSpeech();
    } else if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.activeAudio && this.activeAudioSceneId === this.currentSceneId) {
        this.activeAudio.volume = this.getTargetMusicVol();
        const p = this.activeAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else if (this.currentSceneId) {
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
      this.crossfadeTo(next, sceneId);
    } catch {
      // ignore playback issues
    }
  }

  crossfadeTo(nextAudio, sceneId = this.currentSceneId) {
    this._clearFadeTimer();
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
    this.activeAudioSceneId = sceneId;

    const steps = 18;
    const durationMs = 1100;
    let step = 0;
    const startVol = prev ? prev.volume : 0;

    this.fadeTimer = setInterval(() => {
      step += 1;
      const t = Math.min(1, step / steps);
      const targetVol = this.getTargetMusicVol();
      if (this.activeAudio) {
        this.activeAudio.volume = Math.max(0, Math.min(1, t * targetVol));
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
            prev.removeAttribute('src');
            prev.load();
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
        this.activeSfx.add(audio);
        const cleanupSfx = () => {
          this.activeSfx.delete(audio);
          audio.removeEventListener('ended', cleanupSfx);
          audio.removeEventListener('error', cleanupSfx);
        };
        audio.addEventListener('ended', cleanupSfx);
        audio.addEventListener('error', cleanupSfx);
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            const wasTracked = this.activeSfx.has(audio);
            cleanupSfx();
            if (wasTracked && this.enabled) this.playSynthFallback(name);
          });
        }
        return;
      } catch {
        // fall through to gentle synth
      }
    }
    this.playSynthFallback(name);
  }

  stopVoice() {
    this.voiceGen = (this.voiceGen || 0) + 1;
    this._pausedVoiceByHidden = false;
    if (typeof this._voiceCleanup === 'function') {
      const cleanup = this._voiceCleanup;
      this._voiceCleanup = null;
      cleanup();
    }
    if (this.activeVoice) {
      try {
        this.activeVoice.pause();
        this.activeVoice.currentTime = 0;
        this.activeVoice.removeAttribute('src');
        this.activeVoice.load();
      } catch {
        // ignore
      }
      this.activeVoice = null;
    }
    this.applyDucking(false);
    if (typeof this.onVoiceStop === 'function') this.onVoiceStop();
  }

  async playVoiceClip(clipId, { forcePlay = false, fallbackText = '' } = {}) {
    if (!this.enabled && !forcePlay) return false;
    this.unlock();
    const knownClips = new Set([
      'intro', 'family', 'grandparents', 'kids', 'dev',
      'gamer', 'couples', 'love',
      'surprise_1', 'surprise_2', 'surprise_3', 'surprise_4', 'surprise_5',
      'toast', 'candle_off', 'candle_on', 'olivier',
      'help_s1', 'help_s2', 'help_s3', 'help_s4', 'help_s5', 'help_s6', 'help_s7',
    ]);
    if (!knownClips.has(clipId)) {
      if (fallbackText) return this.speakText(fallbackText, { forcePlay });
      return false;
    }
    const url = `assets/audio/voice/voice_${clipId}.mp3`;
    this.stopSpeech();
    this.stopVoice();
    const myGen = (this.voiceGen = (this.voiceGen || 0) + 1);
    const v = new Audio(url);
    v.volume = 0.96;
    v.preload = 'auto';
    this.activeVoice = v;
    const onDone = () => {
      cleanup();
      if (this.activeVoice === v) {
        this.activeVoice = null;
        this.applyDucking(false);
        if (typeof this.onVoiceStop === 'function') this.onVoiceStop();
      }
    };
    const onError = () => {
      onDone();
      if (fallbackText && this.voiceGen === myGen) {
        this.speakText(fallbackText, { forcePlay });
      }
    };
    const cleanup = () => {
      v.removeEventListener('ended', onDone);
      v.removeEventListener('error', onError);
      if (this._voiceCleanup === cleanup) this._voiceCleanup = null;
    };
    this._voiceCleanup = cleanup;
    v.addEventListener('ended', onDone, { once: true });
    v.addEventListener('error', onError, { once: true });
    try {
      await v.play();
      if (this.voiceGen !== myGen) {
        cleanup();
        v.pause();
        return false;
      }
      this.applyDucking(true);
      return true;
    } catch {
      onDone();
      if (fallbackText && this.voiceGen === myGen) {
        return this.speakText(fallbackText, { forcePlay });
      }
      return false;
    }
  }

  async playVoiceGreeting(role = 'family', { forcePlay = false } = {}) {
    const knownVoices = new Set([
      'intro', 'family', 'grandparents', 'kids', 'dev',
      'gamer', 'couples', 'love',
    ]);
    const chosen = knownVoices.has(role) ? role : 'intro';
    return this.playVoiceClip(chosen, { forcePlay });
  }

  stopSpeech() {
    this.speechGen = (this.speechGen || 0) + 1;
    try {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    if (!this.activeVoice) this.applyDucking(false);
  }

  speakText(text, { forcePlay = false } = {}) {
    if ((!this.enabled && !forcePlay) || !this.unlocked || !text || !('speechSynthesis' in window)) return false;
    if (this.activeVoice && !this.activeVoice.paused) return false;
    try {
      this.stopSpeech();
      const mySpeechGen = this.speechGen;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'uk-UA';
      utter.rate = 0.98;
      utter.pitch = 1.02;
      utter.volume = 0.92;
      if (!this.cachedUkVoice) {
        const voices = window.speechSynthesis.getVoices() || [];
        this.cachedUkVoice =
          voices.find((v) => /^uk/i.test(v.lang)) ||
          voices.find((v) => /ukrain/i.test(v.name)) ||
          null;
      }
      // Avoid garbled non-Ukrainian TTS when the device has no Ukrainian voice installed
      if (!this.cachedUkVoice) return false;
      utter.voice = this.cachedUkVoice;
      this.applyDucking(true);
      utter.onend = () => {
        if (this.speechGen !== mySpeechGen) return;
        if (!this.activeVoice) this.applyDucking(false);
      };
      utter.onerror = utter.onend;
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      if (!this.activeVoice) this.applyDucking(false);
      return false;
    }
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
