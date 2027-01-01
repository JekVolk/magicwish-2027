/**
 * MagicWish 2027: Main scroll-driven 2.5D parallax stage controller.
 * Pure reversible function of scroll progress p in [0, 1].
 * Supports ?p=, ?screenshot=1, ?reducedMotion=1, ?autoplay=on, keyboard & touch navigation.
 */

import {
  parseQueryParams,
  resolveConfig,
  applyTheme,
  getSceneCopy,
  formatTemplate,
  buildShareUrl,
  ALLOWED_ROLES,
  ALLOWED_THEMES,
  ALLOWED_INTERACT,
} from './presets.js';
import { loadPersonalPhoto } from './storage.js';
import { AudioManager } from './audio.js';
import { WinterVfxEngine } from './vfx-winter.js';
import { InteractiveController } from './games.js';
import { startCountdown } from './countdown.js';
import { GreetingBuilder } from './builder.js';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

class MagicWishApp {
  constructor() {
    this.params = parseQueryParams();
    this.reducedMotion =
      this.params.reducedMotion ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    this.isMobile = window.innerWidth <= 768;

    this.p = this.params.p !== null ? this.params.p : 0;
    this.lastP = this.p;
    this.pointerX = 0;
    this.pointerY = 0;
    this.smoothPointerX = 0;
    this.smoothPointerY = 0;
    this.activeSceneIndex = 0;
    this.rafId = null;
    this.autoplayTimer = null;
    this.autoplayActive = this.params.autoplay === 'on';
    this.programmaticTargetIdx = null;
    this.programmaticSettleTimer = null;

    this.storyboard = null;
    this.presetsData = null;
    this.config = null;
    this.sceneEls = [];
    this.imgEls = [];

    this.stageEl = document.getElementById('stage');
    this.headerEl = document.getElementById('site-header');
    this.loaderEl = document.getElementById('stage-loader');
    this.dockEl = document.getElementById('scene-dock');
    this.progressBarEl = document.getElementById('story-progress-fill');
    this.sceneNameEl = document.getElementById('scene-indicator-name');
    this.sceneCounterEl = document.getElementById('scene-counter');
    this.prevBtn = document.getElementById('btn-prev-scene');
    this.nextBtn = document.getElementById('btn-next-scene');
    this.soundBtn = document.getElementById('btn-sound-toggle');
    this.autoVoiceEnabled = true;
    this.playedAutoVoices = new Set();
    this.autoplayBtn = document.getElementById('btn-autoplay-toggle');
  }

  async init() {
    try {
      const [sbRes, prRes] = await Promise.all([
        fetch('data/storyboard.json'),
        fetch('data/presets.json'),
      ]);
      this.storyboard = await sbRes.json();
      this.presetsData = await prRes.json();
    } catch {
      this.hideLoader(true);
      return;
    }

    this.config = resolveConfig(this.params, this.presetsData);
    applyTheme(this.config.themeId, this.presetsData, this.config.largeFont);
    if (this.reducedMotion) {
      document.documentElement.classList.add('is-reduced-motion');
    }

    // Collect scene DOM references & swap mobile variants cleanly
    this.sceneEls = Array.from(document.querySelectorAll('.scene'));
    this.swapResponsivePlates();
    this.renderSceneCopy();

    // Audio & Winter VFX Canvas
    this.audio = new AudioManager(this.config.sound !== 'off');
    this.audio.onChange = (on) => this.syncSoundUi(on);
    this.audio.onVoiceStop = () => this.games?.resetVoiceButtons?.();
    this.syncSoundUi(this.audio.enabled);

    const vfxCanvas = document.getElementById('vfx-canvas');
    this.vfx = new WinterVfxEngine(vfxCanvas, { reducedMotion: this.reducedMotion });

    // Interactive widgets & builder
    this.builder = new GreetingBuilder({
      dialogEl: document.getElementById('builder-dialog'),
      presetsData: this.presetsData,
      initialConfig: this.config,
      audio: this.audio,
      onPreview: (newState) => this.applyLiveState(newState),
      onPhotoChange: (payload) => this.games.setPersonalPhoto(payload),
    });

    this.games = new InteractiveController({
      vfx: this.vfx,
      audio: this.audio,
      presetsData: this.presetsData,
      onOpenBuilder: () => this.builder.open(this.config),
      onReplay: () => this.jumpToScene(0),
    });
    this.games.applyConfig(this.config);

    // Restore optional saved personal photo
    loadPersonalPhoto().then((saved) => {
      if (saved && saved.dataUrl) this.games.setPersonalPhoto(saved);
    });

    this.initSettingsDialog();
    this.bindEvents();
    this.syncDockVisibility();

    // Gate loader strictly on Beat-0 visible images + short safety timeout
    await this.waitForBeatZero();

    if (this.params.p !== null) {
      this.scrollToProgress(this.params.p, true);
      this.p = this.params.p;
    }

    this.renderFrame(this.p);

    if (this.params.screenshot) {
      await this.prepareScreenshotMode();
    } else {
      this.hideLoader(false);
      this.vfx.start();
      this.startLoop();
      this.warmDecodeRemainingPlates();
      if (this.autoplayActive) this.startAutoplay();
    }
  }

  swapResponsivePlates() {
    const mobile = window.innerWidth <= 768;
    document.querySelectorAll('img[data-desktop-src]').forEach((img) => {
      const target = mobile && img.dataset.mobileSrc ? img.dataset.mobileSrc : img.dataset.desktopSrc;
      if (img.getAttribute('src') !== target) {
        img.setAttribute('src', target);
      }
    });
  }

  renderSceneCopy() {
    const scenes = this.storyboard.scenes;
    scenes.forEach((scene, idx) => {
      const el = this.sceneEls[idx];
      if (!el) return;
      const copy = getSceneCopy(scene, this.config);
      const h = el.querySelector('.scene-headline');
      const b = el.querySelector('.scene-body');
      if (h) h.textContent = copy.headline;
      if (b) b.textContent = copy.body;
    });

    // Cover optional personalized recipient greeting
    const coverGreeting = document.getElementById('cover-recipient');
    if (coverGreeting) {
      const preset = this.config.preset;
      if (this.config.to || this.config.partner) {
        const line = formatTemplate(
          preset.greeting_title,
          { to: this.config.to, partner: this.config.partner },
          preset.greeting_fallback
        );
        coverGreeting.textContent = line;
        coverGreeting.hidden = false;
      } else {
        coverGreeting.hidden = true;
      }
    }
  }

  applyLiveState(newState) {
    this.params = {
      ...this.params,
      ...newState,
      p: null,
      screenshot: false,
    };
    this.audio.stopVoice();
    this.audio.stopSpeech();
    this.playedAutoVoices.delete('finale_2027');
    this.config = resolveConfig(this.params, this.presetsData);
    applyTheme(this.config.themeId, this.presetsData, this.config.largeFont);
    this.audio.setEnabled(this.config.sound !== 'off');
    this.autoplayActive = this.config.autoplay === 'on';
    this.syncAutoplayUi();
    this.renderSceneCopy();
    this.games.applyConfig(this.config);
    this.syncDockVisibility();
    this.syncSettingsInputs();
    if (this.autoplayActive) this.startAutoplay();
    else this.stopAutoplay();
    this.jumpToScene(6);
  }

  initSettingsDialog() {
    this.settingsDialog = document.getElementById('settings-dialog');
    if (!this.settingsDialog) return;

    this.sRole = document.getElementById('s-role');
    this.sTheme = document.getElementById('s-theme');
    this.sInteract = document.getElementById('s-interact');
    this.sSound = document.getElementById('s-sound');
    this.sAutoplay = document.getElementById('s-autoplay');
    this.sLargeFont = document.getElementById('s-large-font');

    if (this.sLargeFont) {
      this.sLargeFont.checked =
        document.body.classList.contains('is-large-font') || Boolean(this.config.largeFont);
      this.sLargeFont.addEventListener('change', () => {
        const checked = this.sLargeFont.checked;
        document.body.classList.toggle('is-large-font', checked);
        this.config.largeFont = checked;
      });
    }

    this.sRole.textContent = '';
    ALLOWED_ROLES.forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = this.presetsData.presets[id]?.label || id;
      this.sRole.appendChild(opt);
    });

    this.sTheme.textContent = '';
    ALLOWED_THEMES.forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = this.presetsData.themes[id]?.label || id;
      this.sTheme.appendChild(opt);
    });

    this.sInteract.textContent = '';
    ALLOWED_INTERACT.forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = this.presetsData.ui_labels.interact_options[id] || id;
      this.sInteract.appendChild(opt);
    });

    this.syncSettingsInputs();

    const applySettings = (ev) => {
      const nextRole = this.sRole.value;
      const roleChanged = ev && ev.target === this.sRole;
      this.params.role = nextRole;
      if (roleChanged && this.presetsData.presets[nextRole]) {
        const preset = this.presetsData.presets[nextRole];
        this.params.theme = preset.default_theme || this.sTheme.value;
        this.params.interact = preset.interact || this.sInteract.value;
      } else {
        this.params.theme = this.sTheme.value;
        this.params.interact = this.sInteract.value;
      }
      this.params.sound = this.sSound.checked ? 'on' : 'off';
      this.params.autoplay = this.sAutoplay.checked ? 'on' : 'off';
      this.audio.stopVoice();
      this.audio.stopSpeech();
      this.playedAutoVoices.delete('finale_2027');
      this.config = resolveConfig(this.params, this.presetsData);
      if (this.sLargeFont) this.config.largeFont = this.sLargeFont.checked;
      applyTheme(this.config.themeId, this.presetsData, this.config.largeFont);
      this.audio.setEnabled(this.config.sound !== 'off');
      this.autoplayActive = this.config.autoplay === 'on';
      this.syncAutoplayUi();
      this.syncSettingsInputs();
      this.renderSceneCopy();
      this.games.applyConfig(this.config);
      this.syncDockVisibility();
      if (this.builder) {
        this.builder.state = {
          ...this.builder.state,
          role: this.config.role,
          theme: this.config.themeId,
          interact: this.config.interact,
          sound: this.params.sound,
          autoplay: this.params.autoplay,
          wishes: [...(this.config.wishes || ['peace', 'health', 'money', 'love'])],
        };
        this.builder.syncToInputs();
        this.builder.updateLink();
      }
      try {
        window.history.replaceState({}, '', buildShareUrl({
          to: this.config.to,
          from: this.config.from,
          partner: this.config.partner,
          role: this.config.role,
          wishes: this.config.wishes,
          interact: this.config.interact,
          sound: this.params.sound,
          theme: this.config.themeId,
          msg: this.config.msg,
          autoplay: this.params.autoplay,
        }));
      } catch { /* ignore */ }
      if (this.autoplayActive) this.startAutoplay();
      else this.stopAutoplay();
    };

    [this.sRole, this.sTheme, this.sInteract, this.sSound, this.sAutoplay].forEach((el) => {
      el.addEventListener('change', applySettings);
    });

    const openBuilderFromSettings = document.getElementById('s-open-builder');
    if (openBuilderFromSettings) {
      openBuilderFromSettings.addEventListener('click', () => {
        this.settingsDialog.close();
        this.builder.open(this.config);
      });
    }

    this.settingsDialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => this.settingsDialog.close());
    });
  }

  syncSettingsInputs() {
    if (!this.sRole) return;
    this.sRole.value = this.config.role;
    this.sTheme.value = this.config.themeId;
    this.sInteract.value = this.config.interact;
    this.sSound.checked = this.audio.enabled;
    this.sAutoplay.checked = this.autoplayActive;
    if (this.sLargeFont) {
      this.sLargeFont.checked = document.body.classList.contains('is-large-font');
    }
  }

  syncSoundUi(on) {
    if (this.soundBtn) {
      this.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      this.soundBtn.setAttribute('aria-label', 'Звук');
      this.soundBtn.textContent = 'Звук';
      this.soundBtn.dataset.muted = on ? 'false' : 'true';
    }
    if (this.sSound) this.sSound.checked = on;
  }

  syncAutoplayUi() {
    if (this.autoplayBtn) {
      this.autoplayBtn.setAttribute('aria-pressed', this.autoplayActive ? 'true' : 'false');
      this.autoplayBtn.textContent = this.autoplayActive ? 'Пауза' : 'Автопоказ';
    }
    if (this.sAutoplay) this.sAutoplay.checked = this.autoplayActive;
  }

  syncDockVisibility() {
    if (this.dockEl) {
      this.dockEl.classList.toggle('is-prominent', Boolean(this.config.showNextSceneBtn));
    }
    if (this.autoplayBtn) {
      this.autoplayBtn.hidden = !(this.config.showNextSceneBtn || this.autoplayActive);
    }
  }

  bindEvents() {
    // Unlock audio cleanly on first gesture
    const firstUnlock = () => {
      this.audio.unlock();
      window.removeEventListener('pointerdown', firstUnlock);
      window.removeEventListener('keydown', firstUnlock);
    };
    window.addEventListener('pointerdown', firstUnlock, { passive: true });
    window.addEventListener('keydown', firstUnlock, { passive: true });

    // Cover Start CTA: unlocks audio, auto-reads intro greeting, steps to Scene 2
    const coverStartBtn = document.getElementById('btn-cover-start');
    if (coverStartBtn) {
      coverStartBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('holiday_chimes');
        if (this.autoVoiceEnabled && !this.playedAutoVoices.has('cover_night')) {
          this.playedAutoVoices.add('cover_night');
          this.audio.playVoiceGreeting('intro');
        }
        this.jumpToScene(1);
      });
    }

    // Auto-voice setting checkbox
    const autoVoiceCb = document.getElementById('s-autovoice');
    if (autoVoiceCb) {
      autoVoiceCb.checked = this.autoVoiceEnabled;
      autoVoiceCb.addEventListener('change', () => {
        this.autoVoiceEnabled = autoVoiceCb.checked;
        if (!this.autoVoiceEnabled) {
          this.audio.stopVoice();
          this.audio.stopSpeech();
        }
      });
    }

    // Click outside native <dialog> backdrop to close
    document.querySelectorAll('dialog.mw-dialog').forEach((dlg) => {
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
    });

    // Pause audio, autoplay & VFX loop when tab/phone is backgrounded
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.audio.pauseForHidden();
        this.vfx.stop();
        if (this.autoplayTimer) {
          clearTimeout(this.autoplayTimer);
          this.autoplayTimer = null;
        }
      } else {
        this.audio.resumeFromHidden();
        if (!this.params.screenshot) this.vfx.start();
        if (this.autoplayActive && !this.autoplayTimer && !this.params.screenshot) {
          this.startAutoplay();
        }
      }
    });

    // Top wordmark returns to top
    const wordmark = document.getElementById('wordmark-btn');
    if (wordmark) {
      wordmark.addEventListener('click', () => {
        this.audio.playSfx('ui_chime');
        this.jumpToScene(0);
      });
    }

    // Header buttons — minimal contextual help for current scene with auto-voicing
    const SCENE_HELP = [
      {
        voiceId: 'help_s1',
        title: 'Обкладинка 2027',
        text: 'Натисни «Відкрити привітання», щоб почати історію. Унизу можеш увімкнути звук або послухати живу озвучку. На телефоні гортай вгору, як у TikTok.',
      },
      {
        voiceId: 'help_s2',
        title: 'Перетворення світла',
        text: 'Натисни «Перетворити на салют» або торкнися неба, щоб запустити світлові іскри й голубів миру.',
      },
      {
        voiceId: 'help_s3',
        title: 'Світле місто',
        text: 'Торкайся темних віконець унизу, щоб запалити всі шість вогників і освітити святкове місто.',
      },
      {
        voiceId: 'help_s4',
        title: 'Святковий двір',
        text: 'Кидай сніжки в золоті мішені, гладь песика, запускай санчата, прикрашай ялинку й натискай «Відкрити сюрприз» або подарунки під ялинкою.',
      },
      {
        voiceId: 'help_s5',
        title: 'Святковий стіл',
        text: 'Відкрий шампанське й цокнися келихами, приглуши або запали свічки, почисть мандаринки та збери олівʼє з усіх семи інгредієнтів.',
      },
      {
        voiceId: 'help_s6',
        title: 'Небо бажань',
        text: 'Запусти ліхтарик мрій і відкрий «Капсулу часу 2027», щоб записати своє бажання голосом або текстом прямо у браузері.',
      },
      {
        voiceId: 'help_s7',
        title: 'Фінал 2027',
        text: 'Відкрий персональну листівку, послухай живе привітання, збережи PNG-картку або поділися нею у Telegram, Viber, WhatsApp чи SMS.',
      },
    ];
    const helpDialog = document.getElementById('help-dialog');
    const hdrHelp = document.getElementById('hdr-help-btn');
    const helpBadge = document.getElementById('help-current-badge');
    const helpTitle = document.getElementById('help-current-title');
    const helpText = document.getElementById('help-current-text');
    const listenHelpBtn = document.getElementById('btn-listen-help');
    let currentHelp = SCENE_HELP[0];

    const speakCurrentHelp = async (forcePlay = false) => {
      if (!currentHelp) return false;
      return this.audio.playVoiceClip(currentHelp.voiceId, {
        forcePlay,
        fallbackText: `${currentHelp.title}. ${currentHelp.text}`,
      });
    };

    if (hdrHelp && helpDialog) {
      hdrHelp.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('ui_chime');
        const idx = Math.max(0, Math.min(SCENE_HELP.length - 1, this.activeSceneIndex || 0));
        currentHelp = SCENE_HELP[idx];
        if (helpBadge) helpBadge.textContent = String(idx + 1);
        if (helpTitle) helpTitle.textContent = currentHelp.title;
        if (helpText) helpText.textContent = currentHelp.text;
        const more = helpDialog.querySelector('details.help-more');
        if (more) more.open = false;
        helpDialog.showModal();
        speakCurrentHelp(false);
      });
      helpDialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => helpDialog.close());
      });
      helpDialog.addEventListener('close', () => {
        this.audio.stopVoice();
        this.audio.stopSpeech();
      });
      if (listenHelpBtn) {
        listenHelpBtn.addEventListener('click', async () => {
          this.audio.unlock();
          const ok = await speakCurrentHelp(true);
          if (!ok) {
            this.games?.showToast?.('У цьому браузері немає українського голосу TTS. Живе привітання доступне кнопкою «Озвучка» знизу.');
          }
        });
      }
      const helpBuilderBtn = document.getElementById('help-open-builder');
      if (helpBuilderBtn) {
        helpBuilderBtn.addEventListener('click', () => {
          helpDialog.close();
          this.audio.playSfx('ui_chime');
          this.builder.open(this.config);
        });
      }
    }
    const hdrBuilder = document.getElementById('hdr-builder-btn');
    if (hdrBuilder) {
      hdrBuilder.addEventListener('click', () => {
        this.audio.playSfx('ui_chime');
        this.builder.open(this.config);
      });
    }
    const hdrSettings = document.getElementById('hdr-settings-btn');
    if (hdrSettings) {
      hdrSettings.addEventListener('click', () => {
        this.audio.playSfx('ui_chime');
        this.syncSettingsInputs();
        this.settingsDialog.showModal();
      });
    }

    // Dock controls
    if (this.prevBtn) {
      this.prevBtn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('scene_transition');
        this.stopAutoplay();
        this.jumpToScene(Math.max(0, this.activeSceneIndex - 1));
      });
    }
    if (this.nextBtn) {
      this.nextBtn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('scene_transition');
        this.stopAutoplay();
        this.jumpToScene(Math.min(this.storyboard.scenes.length - 1, this.activeSceneIndex + 1));
      });
    }
    if (this.soundBtn) {
      this.soundBtn.addEventListener('click', () => {
        this.audio.toggle();
        const soundVal = this.audio.enabled ? 'on' : 'off';
        this.params.sound = soundVal;
        if (this.config) this.config.sound = soundVal;
        if (this.builder) {
          this.builder.state.sound = soundVal;
          this.builder.syncToInputs();
          this.builder.updateLink();
        }
      });
    }
    if (this.autoplayBtn) {
      this.autoplayBtn.addEventListener('click', () => {
        this.audio.unlock();
        this.autoplayActive = !this.autoplayActive;
        const autoVal = this.autoplayActive ? 'on' : 'off';
        this.params.autoplay = autoVal;
        if (this.config) this.config.autoplay = autoVal;
        if (this.builder) {
          this.builder.state.autoplay = autoVal;
          this.builder.syncToInputs();
          this.builder.updateLink();
        }
        this.syncAutoplayUi();
        if (this.autoplayActive) this.startAutoplay();
        else this.stopAutoplay();
      });
    }

    // Fine pointer parallax
    if (!this.isCoarsePointer && !this.reducedMotion) {
      window.addEventListener(
        'pointermove',
        (e) => {
          this.pointerX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
          this.pointerY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
          if (Math.random() < 0.48) {
            this.vfx.spawnTrailSpark(e.clientX, e.clientY);
          }
        },
        { passive: true }
      );
    }

    // Click open sky to launch fireworks (and doves in Scene 2!)
    this.stageEl.addEventListener('click', (e) => {
      if (e.target.closest('button, a, dialog, input, select, textarea, .interactive-widget, .finale-card')) {
        return;
      }
      if (!this.config.enabledInteractions.has('launch_firework_tap')) return;
      this.audio.unlock();
      const nx = e.clientX / Math.max(1, window.innerWidth);
      const ny = e.clientY / Math.max(1, window.innerHeight);
      if (this.activeSceneIndex === 1) {
        this.audio.playSfx('magic_sparkle');
        this.vfx.spawnDove(nx * 0.7, Math.min(0.85, ny + 0.12));
        this.vfx.burstAt(e.clientX, e.clientY, ['#f5b841', '#ffe6a3', '#dce8f7'], 34);
      } else if (ny < 0.72) {
        this.audio.playSfx('festive_firework');
        this.vfx.burstAt(e.clientX, e.clientY);
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select', 'button', 'a', 'summary'].includes(tag)) return;
      if (e.target && e.target.closest && e.target.closest('button, a, summary, [role="button"]')) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.stopAutoplay();
        this.jumpToScene(Math.min(this.storyboard.scenes.length - 1, this.activeSceneIndex + 1));
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        this.stopAutoplay();
        this.jumpToScene(Math.max(0, this.activeSceneIndex - 1));
      }
    });

    // Scroll pause cancels autoplay on manual scroll
    window.addEventListener('wheel', () => {
      if (this.autoplayActive) this.stopAutoplay();
      if (this.programmaticTargetIdx !== null) {
        this.programmaticTargetIdx = null;
        if (this.programmaticSettleTimer) {
          clearTimeout(this.programmaticSettleTimer);
          this.programmaticSettleTimer = null;
        }
      }
    }, { passive: true });
    window.addEventListener('touchstart', (e) => {
      if (e.target && e.target.closest && e.target.closest('#btn-autoplay-toggle')) return;
      if (this.autoplayActive) this.stopAutoplay();
    }, { passive: true });

    // TikTok/Reels-style crisp vertical swipe navigation on touch devices + subtle reel dots
    this.initReelNavigation();

    // Responsive swap on resize
    window.addEventListener('resize', () => {
      const nextMobile = window.innerWidth <= 768;
      if (nextMobile !== this.isMobile) {
        this.isMobile = nextMobile;
        this.swapResponsivePlates();
      }
    });
  }

  initReelNavigation() {
    const dotsWrap = document.getElementById('reel-dots');
    this.reelDots = [];
    if (dotsWrap && this.storyboard?.scenes) {
      dotsWrap.textContent = '';
      this.storyboard.scenes.forEach((sc, idx) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'reel-dot' + (idx === 0 ? ' is-active' : '');
        dot.setAttribute('aria-label', `${idx + 1}. ${sc.title}`);
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          this.audio.unlock();
          this.stopAutoplay();
          this.jumpToScene(idx);
        });
        dotsWrap.appendChild(dot);
        this.reelDots.push(dot);
      });
    }

    const swipeHint = document.getElementById('swipe-hint');
    let touchStartY = null;
    let touchStartX = null;
    let startSceneIdx = null;
    let swipeLocked = false;

    const resetTouch = () => {
      touchStartY = null;
      touchStartX = null;
      startSceneIdx = null;
    };

    window.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) {
        resetTouch();
        return;
      }
      if (document.querySelector('dialog[open]') || document.body.classList.contains('has-finale-card')) {
        resetTouch();
        return;
      }
      if (e.target.closest('button, a, input, textarea, select, .olivier-widget, .windows-strip')) {
        resetTouch();
        return;
      }
      touchStartY = e.touches[0].clientY;
      touchStartX = e.touches[0].clientX;
      startSceneIdx = this.activeSceneIndex;
    }, { passive: true });

    window.addEventListener('touchcancel', resetTouch, { passive: true });

    window.addEventListener('touchend', (e) => {
      if (touchStartY === null || swipeLocked || !e.changedTouches || !e.changedTouches.length) {
        resetTouch();
        return;
      }
      const endY = e.changedTouches[0].clientY;
      const endX = e.changedTouches[0].clientX;
      const dy = touchStartY - endY;
      const dx = Math.abs(touchStartX - endX);
      const baseIdx = startSceneIdx !== null ? startSceneIdx : this.activeSceneIndex;
      resetTouch();
      if (Math.abs(dy) < 42 || Math.abs(dy) < dx * 1.2) return;
      const total = this.storyboard.scenes.length;
      const nextIdx = dy > 0 ? Math.min(total - 1, baseIdx + 1) : Math.max(0, baseIdx - 1);
      if (nextIdx === baseIdx) return;
      swipeLocked = true;
      setTimeout(() => { swipeLocked = false; }, 380);
      if (swipeHint) swipeHint.classList.add('is-dismissed');
      this.audio.unlock();
      this.stopAutoplay();
      this.jumpToScene(nextIdx, { instant: true });
    }, { passive: true });
  }

  getScrollProgress() {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return clamp01(window.scrollY / maxScroll);
  }

  scrollToProgress(p, instant = false) {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = clamp01(p) * maxScroll;
    const isInstant = instant || this.reducedMotion;
    try {
      window.scrollTo({ top: targetY, behavior: isInstant ? 'instant' : 'smooth' });
    } catch {
      window.scrollTo({ top: targetY, behavior: isInstant ? 'auto' : 'smooth' });
    }
  }

  jumpToScene(idx, { instant = false } = {}) {
    const scenes = this.storyboard.scenes;
    const clampedIdx = Math.max(0, Math.min(scenes.length - 1, idx));
    const sc = scenes[clampedIdx];
    const targetP =
      clampedIdx === 0
        ? 0
        : clampedIdx === scenes.length - 1
          ? 0.96
          : sc.scroll_range.start + (sc.scroll_range.end - sc.scroll_range.start) * 0.42;
    this.programmaticTargetIdx = clampedIdx;
    if (this.programmaticSettleTimer) clearTimeout(this.programmaticSettleTimer);
    this.programmaticSettleTimer = setTimeout(() => {
      this.programmaticTargetIdx = null;
      this.programmaticSettleTimer = null;
    }, 950);
    this.scrollToProgress(targetP, instant);
  }

  startAutoplay() {
    this.stopAutoplay();
    this.autoplayActive = true;
    this.syncAutoplayUi();
    const step = (currentIdx) => {
      if (!this.autoplayActive) return;
      const nextIdx = currentIdx + 1;
      if (nextIdx >= this.storyboard.scenes.length) {
        this.stopAutoplay();
        return;
      }
      const curScene = this.storyboard.scenes[currentIdx];
      const holdMs = Math.round(Math.min(12000, Math.max(4500, (curScene.duration_s || 12) * 320 * this.config.paceMultiplier)));
      this.autoplayTimer = setTimeout(() => {
        if (!this.autoplayActive) return;
        this.jumpToScene(nextIdx);
        step(nextIdx);
      }, holdMs);
    };
    step(this.activeSceneIndex);
  }

  stopAutoplay() {
    this.autoplayActive = false;
    if (this.autoplayTimer) {
      clearTimeout(this.autoplayTimer);
      this.autoplayTimer = null;
    }
    this.syncAutoplayUi();
  }

  startLoop() {
    const tick = () => {
      const targetP = this.getScrollProgress();
      if (this.reducedMotion) {
        this.p = targetP;
      } else {
        this.p += (targetP - this.p) * 0.14;
        if (Math.abs(targetP - this.p) < 0.0002) this.p = targetP;
      }

      const vel = (this.p - this.lastP) * 900;
      this.lastP = this.p;
      this.vfx.setScrollVelocity(vel);

      this.smoothPointerX += (this.pointerX - this.smoothPointerX) * 0.09;
      this.smoothPointerY += (this.pointerY - this.smoothPointerY) * 0.09;

      this.renderFrame(this.p);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /**
   * Pure deterministic scene composition & parallax driven strictly by p in [0, 1].
   * Guarantees ZERO pre-wipe flashes before each transition window starts.
   */
  renderFrame(p) {
    const scenes = this.storyboard.scenes;
    const count = scenes.length;

    // Header hidden strictly at p = 0 (opacity 0, visibility hidden, pointer-events none, inert)
    const showHeader = p > 0.04;
    if (this.headerEl) {
      this.headerEl.classList.toggle('is-revealed', showHeader);
      if (showHeader) this.headerEl.removeAttribute('inert');
      else this.headerEl.setAttribute('inert', '');
    }

    if (this.progressBarEl) {
      this.progressBarEl.style.transform = `scaleX(${clamp01(p).toFixed(4)})`;
    }

    // Determine primary active scene
    let activeIdx = 0;
    for (let i = 0; i < count; i++) {
      const start = i === 0 ? 0 : scenes[i - 1].transition_window.start;
      if (p >= start) activeIdx = i;
    }

    // Find wipe state cleanly between scenes
    let transitionIdx = -1;
    let wipeT = 0;
    for (let i = 0; i < count - 1; i++) {
      const tw = scenes[i].transition_window;
      if (p >= tw.start && p <= tw.end) {
        transitionIdx = i;
        wipeT = clamp01((p - tw.start) / Math.max(0.0001, tw.end - tw.start));
        break;
      }
    }

    const px = this.reducedMotion || this.isCoarsePointer ? 0 : this.smoothPointerX;
    const py = this.reducedMotion || this.isCoarsePointer ? 0 : this.smoothPointerY;

    scenes.forEach((sc, i) => {
      const el = this.sceneEls[i];
      if (!el) return;
      const plates = el.querySelectorAll('.scene-plate');
      const liveVideo = el.querySelector('.scene-live-video');
      const copy = el.querySelector('.scene-copy');
      const near = el.querySelector('.scene-near');
      const coverTitle = el.querySelector('.cover-title-layer');

      const sr = sc.scroll_range;
      const prevTw = i > 0 ? scenes[i - 1].transition_window : null;
      const myTw = i < count - 1 ? sc.transition_window : null;

      const isIncoming = transitionIdx !== -1 && i === transitionIdx + 1;
      const isOutgoing = transitionIdx !== -1 && i === transitionIdx;
      const isResting =
        transitionIdx === -1 &&
        (i === 0 ? p < myTw.start : i === count - 1 ? p > prevTw.end : p > prevTw.end && p < myTw.start);

      const visible = isIncoming || isOutgoing || isResting;
      if (!visible) {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
        el.style.clipPath = 'none';
        el.style.pointerEvents = 'none';
        el.setAttribute('inert', '');
        el.classList.remove('is-active');
        plates.forEach((pl) => { pl.style.willChange = 'auto'; });
        if (liveVideo && !liveVideo.paused) liveVideo.pause();
        return;
      }
      el.removeAttribute('inert');

      if (liveVideo && liveVideo.paused && !this.reducedMotion && liveVideo.dataset.videoFailed !== '1') {
        liveVideo.play().catch((err) => {
          if (err && err.name === 'AbortError') return;
          liveVideo.dataset.videoFailed = '1';
        });
      }

      el.style.visibility = 'visible';
      el.style.opacity = '1';
      el.style.zIndex = isIncoming ? String(10 + i) : String(5 + i);

      // Compute normalized within-scene progress
      const spanStart = prevTw ? prevTw.start : 0;
      const spanEnd = myTw ? myTw.end : 1;
      const localP = clamp01((p - spanStart) / Math.max(0.001, spanEnd - spanStart));

      // Apply strict one-way clip-path only during wipe window
      if (isIncoming) {
        const t = easeInOutCubic(wipeT);
        el.style.clipPath = this.getWipeClipPath(i, t);
        el.style.pointerEvents = t > 0.65 ? 'auto' : 'none';
      } else {
        el.style.clipPath = 'none';
        el.style.pointerEvents = isResting ? 'auto' : 'none';
      }
      el.classList.toggle('is-active', isResting || (isIncoming && wipeT > 0.6));

      // Base plate (img + live Veo video) gentle Ken-Burns + pointer parallax inside overscan headroom
      plates.forEach((pl) => {
        if (this.reducedMotion) {
          pl.style.transform = 'scale(1.04)';
        } else {
          const scale = 1.07 + localP * 0.055;
          const driftX = (i % 2 === 0 ? -1 : 1) * (localP - 0.5) * 1.6 - px * 1.25;
          const driftY = (localP - 0.5) * -1.4 - py * 0.85;
          pl.style.transform = `translate3d(${driftX.toFixed(3)}%, ${driftY.toFixed(3)}%, 0) scale(${scale.toFixed(4)})`;
          pl.style.willChange = 'transform';
        }
      });

      // Near-lens foreground pine boughs (z-near) moving faster & opposing pointer parallax
      if (near) {
        if (this.reducedMotion) {
          near.style.transform = 'scale(1.02)';
        } else {
          const nScale = 1.02 + localP * 0.22;
          const nX = px * 2.8;
          const nY = localP * 6 + py * 1.9;
          near.style.transform = `translate3d(${nX.toFixed(3)}%, ${nY.toFixed(3)}%, 0) scale(${nScale.toFixed(4)})`;
        }
      }

      // Monumental Z-sandwiched Cover Title (2027)
      if (coverTitle) {
        if (this.reducedMotion) {
          coverTitle.style.transform = 'none';
          coverTitle.style.opacity = '1';
        } else {
          const exitT = clamp01(p / 0.1);
          const ty = -exitT * 12;
          const op = 1 - easeOutCubic(clamp01((p - 0.055) / 0.05));
          coverTitle.style.transform = `translate3d(${(-px * 0.5).toFixed(3)}%, ${ty.toFixed(3)}%, 0)`;
          coverTitle.style.opacity = op.toFixed(3);
        }
      }

      // Scene copy gentle entrance & clean readability (skip when finale card is open)
      if (copy && !el.classList.contains('is-card-open')) {
        if (this.reducedMotion) {
          copy.style.opacity = '1';
          copy.style.transform = 'none';
        } else if (isIncoming) {
          const ct = easeOutCubic(clamp01((wipeT - 0.35) / 0.65));
          copy.style.opacity = ct.toFixed(3);
          copy.style.transform = `translate3d(0, ${((1 - ct) * 18).toFixed(1)}px, 0)`;
        } else if (isOutgoing) {
          const ct = 1 - easeOutCubic(clamp01(wipeT / 0.45));
          copy.style.opacity = ct.toFixed(3);
          copy.style.transform = `translate3d(0, ${(-wipeT * 14).toFixed(1)}px, 0)`;
        } else {
          copy.style.opacity = '1';
          copy.style.transform = 'translate3d(0, 0, 0)';
        }
      }
    });

    // Update active scene index & audio/vfx cues + auto-reading across ALL 7 scenes
    const currentIdx = transitionIdx !== -1 && wipeT > 0.5 ? transitionIdx + 1 : activeIdx;
    const isSweepingPast =
      this.programmaticTargetIdx !== null && currentIdx !== this.programmaticTargetIdx;
    if (this.programmaticTargetIdx !== null && currentIdx === this.programmaticTargetIdx) {
      this.programmaticTargetIdx = null;
      if (this.programmaticSettleTimer) {
        clearTimeout(this.programmaticSettleTimer);
        this.programmaticSettleTimer = null;
      }
    }
    if (currentIdx !== this.activeSceneIndex && !isSweepingPast) {
      this.activeSceneIndex = currentIdx;
      const sc = scenes[currentIdx];
      this.vfx.setScene(sc.scene_id);
      this.audio.playSceneMusic(sc.scene_id);
      if (this.autoVoiceEnabled && this.audio.unlocked && !this.playedAutoVoices.has(sc.scene_id)) {
        this.playedAutoVoices.add(sc.scene_id);
        if (sc.scene_id === 'cover_night') {
          this.audio.playVoiceGreeting('intro');
        } else if (sc.scene_id === 'finale_2027') {
          this.audio.playVoiceGreeting(this.config.role || 'family');
        } else if (!this.audio.activeVoice) {
          const resolved = getSceneCopy(sc, this.config);
          const speakLine = `${resolved.headline || ''}. ${resolved.body || ''}`.trim();
          this.audio.speakText(speakLine);
        }
      }
    }

    if (this.sceneNameEl && scenes[currentIdx]) {
      this.sceneNameEl.textContent = scenes[currentIdx].title;
    }
    if (this.sceneCounterEl) {
      this.sceneCounterEl.textContent = `${currentIdx + 1} / ${count}`;
    }
    if (this.reelDots && this.reelDots.length > 0) {
      this.reelDots.forEach((d, idx) => d.classList.toggle('is-active', idx === currentIdx));
    }
    if (this.prevBtn) this.prevBtn.disabled = currentIdx === 0;
    if (this.nextBtn) this.nextBtn.disabled = currentIdx === count - 1;
  }

  getWipeClipPath(incomingIndex, t) {
    const pct = (t * 100).toFixed(3);
    const inv = ((1 - t) * 100).toFixed(3);
    switch (incomingIndex) {
      case 1:
        // Vertical bottom-to-top spark transformation reveal
        return `inset(${inv}% 0% 0% 0%)`;
      case 2:
        // Smooth radial bloom from rising doves toward glowing city
        return `circle(${(t * 150).toFixed(2)}% at 64% 48%)`;
      case 3:
        // Lateral right-to-left track past illuminated bridge into courtyard
        return `inset(0% 0% 0% ${inv}%)`;
      case 4:
        // Step forward through frosted window arch onto holiday table
        return `circle(${(t * 150).toFixed(2)}% at 50% 48%)`;
      case 5:
        // Lift overhead into starry cosmic wish sky
        return `inset(0% 0% ${inv}% 0%)`;
      case 6:
        // Parting symmetrical shutters onto luminous 2027 finale plaza
        return `inset(0% ${((1 - t) * 50).toFixed(3)}% 0% ${((1 - t) * 50).toFixed(3)}%)`;
      default:
        return `inset(0% ${inv}% 0% 0%)`;
    }
  }

  waitForBeatZero() {
    const beat0Imgs = Array.from(this.sceneEls[0]?.querySelectorAll('img') || []);
    const waits = beat0Imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    });
    const timeout = new Promise((resolve) => setTimeout(resolve, 4500));
    return Promise.race([Promise.all(waits), timeout]);
  }

  warmDecodeRemainingPlates() {
    const rest = Array.from(document.querySelectorAll('.scene:not([data-scene="cover_night"]) img'));
    rest.forEach((img, idx) => {
      setTimeout(() => {
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {});
        }
      }, 220 + idx * 140);
    });
  }

  hideLoader(instant) {
    if (!this.loaderEl) return;
    if (instant) {
      this.loaderEl.style.display = 'none';
      return;
    }
    this.loaderEl.classList.add('is-hidden');
    setTimeout(() => {
      this.loaderEl.style.display = 'none';
    }, 360);
  }

  async prepareScreenshotMode() {
    this.hideLoader(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
      }
    } catch {
      // ignore
    }
    // Wait until currently visible scene images are decoded
    const visImgs = Array.from(document.querySelectorAll('.scene img')).filter((img) => {
      const sc = img.closest('.scene');
      return sc && getComputedStyle(sc).visibility !== 'hidden';
    });
    await Promise.race([
      Promise.all(
        visImgs.map((img) => {
          if (img.complete && img.naturalWidth > 0) return Promise.resolve();
          return new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          });
        })
      ),
      new Promise((r) => setTimeout(r, 3000)),
    ]);

    this.vfx.renderStaticFrame();
    this.populateQaTextBoxes();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    document.body.id = 'screenshot-ready';
  }

  populateQaTextBoxes() {
    const boxes = [];
    const candidates = document.querySelectorAll(
      '#site-header.is-revealed button, #site-header.is-revealed a, .scene .cover-numerals, .scene .cover-subtitle, .scene .cover-recipient, .scene .scene-headline, .scene .scene-body, .scene .btn-primary, .scene .btn-secondary'
    );
    candidates.forEach((el) => {
      if (el.hidden) return;
      const sc = el.closest('.scene');
      if (sc && getComputedStyle(sc).visibility === 'hidden') return;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.2 || style.display === 'none') return;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) {
        return;
      }
      boxes.push({
        label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 48),
        color: style.color,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        x0: Math.max(0, Math.round(r.left)),
        y0: Math.max(0, Math.round(r.top)),
        x1: Math.min(window.innerWidth, Math.round(r.right)),
        y1: Math.min(window.innerHeight, Math.round(r.bottom)),
      });
    });
    window.__QA_TEXT_BOXES__ = boxes;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const app = new MagicWishApp();
  window.__MAGICWISH_APP__ = app;
  await app.init();
  const cdEl = document.getElementById('cover-countdown');
  startCountdown(cdEl, () => {
    if (app.vfx && typeof app.vfx.launchSalvo === 'function' && app.vfx.running) {
      app.vfx.launchSalvo(7);
    }
    if (app.audio) app.audio.playSfx('festive_firework');
  });
  // Register offline-capable Service Worker cleanly (no console noise on file://)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
