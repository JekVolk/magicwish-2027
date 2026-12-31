/**
 * MagicWish 2027: Joyful, tactile interactive scene widgets & mini-games.
 * Strictly obeys `config.enabledInteractions`, uses textContent for all dynamic copy,
 * zero em-dashes/en-dashes, and zero server calls.
 */

import {
  saveVoiceWish,
  loadVoiceWish,
  deleteVoiceWish,
  saveCapsuleMeta,
  loadCapsuleMeta,
  deleteCapsuleMeta,
  unlockAchievement,
  loadAchievements,
} from './storage.js';
import { formatTemplate, buildShareUrl } from './presets.js';

const MINI_WISHES = [
  'Нехай у 2027 році буде багато приводів для щирого сміху.',
  'Бажаємо теплої зустрічі, яку ти запамʼятаєш надовго.',
  'Хай дім наповнюється світлом, спокоєм і ароматом мандаринів.',
  'Нового року з легкими рішеннями та щедрим достатком.',
  'Мирного неба й яскравих ранків щодня.',
];

const OLIVIER_INGREDIENTS = [
  { id: 'potato', label: 'Картопля', color: '#e5d4a1' },
  { id: 'carrot', label: 'Морква', color: '#e0843b' },
  { id: 'peas', label: 'Горошок', color: '#6cb367' },
  { id: 'cucumber', label: 'Огірок', color: '#4d8750' },
  { id: 'egg', label: 'Яйце', color: '#f0e7cf' },
  { id: 'herbs', label: 'Зелень', color: '#3b7546' },
  { id: 'mayo', label: 'Майонез', color: '#ebe6da' },
];

export class InteractiveController {
  constructor({ vfx, audio, presetsData, onOpenBuilder, onReplay }) {
    this.vfx = vfx;
    this.audio = audio;
    this.presetsData = presetsData;
    this.onOpenBuilder = onOpenBuilder;
    this.onReplay = onReplay;

    this.config = null;
    this.toastTimer = null;
    this.snowScore = 0;
    this.litWindows = new Set();
    this.treeOrnaments = 0;
    this.giftIndex = 0;
    this.olivierAdded = new Set();
    this.candlesLit = true;
    this.champagnePopped = false;
    this.tangerineClicks = 0;
    this.personalPhoto = null;
    this.achievements = {};

    // Voice recorder state
    this.mediaRecorder = null;
    this.mediaChunks = [];
    this.recStream = null;
    this.recAnalyser = null;
    this.recRaf = null;
    this.recStartAt = 0;
    this.recAudioUrl = null;
    this.playingAudio = null;

    this.toastEl = document.getElementById('game-toast');
    this.initStaticBindings();
    this.restoreVoiceWish();
    this.refreshAchievements();
  }

  downloadPostcardPng() {
    const W = 1200;
    const H = 630;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const isLight = this.config && this.config.themeId === 'frost-day';

    // Festive gradient background matching active theme
    const bg = ctx.createLinearGradient(0, 0, W, H);
    if (isLight) {
      bg.addColorStop(0, '#b8d3e8');
      bg.addColorStop(0.55, '#dbeaf5');
      bg.addColorStop(1, '#f5ebd9');
    } else {
      bg.addColorStop(0, '#07162b');
      bg.addColorStop(0.58, '#0f284b');
      bg.addColorStop(1, '#1a3554');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative filigree double border
    ctx.strokeStyle = isLight ? 'rgba(212, 130, 42, 0.72)' : 'rgba(242, 206, 128, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.lineWidth = 1;
    ctx.strokeRect(34, 34, W - 68, H - 68);

    // Sparkles
    for (let i = 0; i < 42; i++) {
      const sx = 60 + ((i * 197) % (W - 120));
      const sy = 56 + ((i * 131) % (H - 112));
      ctx.fillStyle = i % 2 === 0 ? (isLight ? 'rgba(212,130,42,0.4)' : 'rgba(255,220,135,0.45)') : 'rgba(130,206,255,0.42)';
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) + 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const ink = isLight ? '#162e45' : '#f0f6ff';
    const accent = isLight ? '#d4822a' : '#7dd3fc';
    const muted = isLight ? '#4b6782' : '#c4dcf2';

    const titleEl = document.getElementById('card-title');
    const bodyEl = document.getElementById('card-body');
    const msgEl = document.getElementById('card-custom-msg');
    const fromEl = document.getElementById('card-from');

    const titleTxt = (titleEl && titleEl.textContent) || 'З Новим 2027 роком!';
    const bodyTxt = ((msgEl && !msgEl.hidden && msgEl.textContent) || (bodyEl && bodyEl.textContent) || '').trim();
    const fromTxt = (fromEl && !fromEl.hidden && fromEl.textContent) || '';

    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = '700 84px "Yeseva One", Georgia, serif';
    ctx.fillText('2027', W / 2, 148);

    ctx.fillStyle = ink;
    ctx.font = '700 42px "Yeseva One", Georgia, serif';
    ctx.fillText(titleTxt.slice(0, 42), W / 2, 224);

    // Wrap body lines nicely
    ctx.fillStyle = muted;
    ctx.font = '600 26px Nunito, sans-serif';
    const words = bodyTxt.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > 940 && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    lines.slice(0, 4).forEach((ln, idx) => {
      ctx.fillText(ln, W / 2, 298 + idx * 42);
    });

    if (fromTxt) {
      ctx.fillStyle = accent;
      ctx.font = 'italic 700 30px Georgia, serif';
      ctx.fillText(fromTxt, W / 2, 514);
    }
    ctx.fillStyle = muted;
    ctx.font = '600 18px Nunito, sans-serif';
    ctx.fillText('MagicWish 2027 · jekvolk.github.io/magicwish-2027', W / 2, 568);

    c.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'MagicWish-2027.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.audio.playSfx('ui_chime');
      this.showToast('Листівку MagicWish-2027.png збережено!');
    }, 'image/png');
  }

  async refreshAchievements() {
    this.achievements = await loadAchievements();
    this.renderFinaleCard();
  }

  applyConfig(config) {
    this.config = config;
    const enabled = config.enabledInteractions;
    document.querySelectorAll('[data-interaction]').forEach((el) => {
      const id = el.dataset.interaction;
      const shouldShow = enabled.has(id);
      el.hidden = !shouldShow;
    });
    this.renderFinaleCard();
  }

  setPersonalPhoto(photoPayload) {
    this.personalPhoto = photoPayload && photoPayload.dataUrl ? photoPayload : null;
    this.renderFinaleCard();
  }

  showToast(message) {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
    }, 3200);
  }

  async awardAchievement(id, label) {
    const res = await unlockAchievement(id, label);
    this.achievements = res.all;
    if (res.unlocked) {
      this.showToast(`Досягнення відкрито: ${label}`);
      this.audio.playSfx('holiday_chimes');
      this.renderFinaleCard();
    }
  }

  initStaticBindings() {
    // Scene 2: Transform dark silhouettes into golden fireworks, snowflakes & doves of peace!
    const doveBtn = document.getElementById('btn-release-dove');
    if (doveBtn) {
      doveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('magic_sparkle');
        if (typeof this.vfx.transformAllSilhouettes === 'function') {
          this.vfx.transformAllSilhouettes();
        } else {
          this.vfx.spawnDove(0.32 + Math.random() * 0.2, 0.72 + Math.random() * 0.14);
        }
        this.showToast('Усе темне перетворюється на салюти, сніжинки і мир у 2027!');
      });
    }

    // Scene 3: Light up windows strip
    const windowBtns = document.querySelectorAll('.window-light-btn');
    const windowCountEl = document.getElementById('window-count');
    windowBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        const wid = btn.dataset.win;
        if (!this.litWindows.has(wid)) {
          this.litWindows.add(wid);
          btn.classList.add('is-lit');
          btn.setAttribute('aria-pressed', 'true');
          this.audio.playSfx('ui_chime');
          const rect = btn.getBoundingClientRect();
          this.vfx.spawnSparkBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, '#f5cf73', 14);
          if (windowCountEl) {
            windowCountEl.textContent = `Запалено вікон: ${this.litWindows.size} з ${windowBtns.length}`;
          }
          if (this.litWindows.size === windowBtns.length) {
            this.vfx.launchSalvo(4);
            this.vfx.spawnConfetti(window.innerWidth * 0.5, window.innerHeight * 0.36, 56);
            this.vfx.spawnSantaFlyby();
            this.showToast('Ура! Усе місто сяє теплим світлом!');
            this.awardAchievement('city_light', 'Хранитель вогнів');
          }
        }
      });
    });

    // Scene 4: Sled ride (prop-gifts-sled.webp)
    const sledBtn = document.getElementById('prop-sled-btn');
    if (sledBtn) {
      sledBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (sledBtn.classList.contains('is-gliding')) return;
        this.audio.playSfx('snow_throw');
        sledBtn.classList.add('is-gliding');
        const rect = sledBtn.getBoundingClientRect();
        this.vfx.spawnSnowSpray(rect.left + rect.width * 0.6, rect.bottom - 14, 34);
        this.showToast('Санчата помчали засніженим двором.');
        setTimeout(() => {
          const r2 = sledBtn.getBoundingClientRect();
          this.vfx.spawnSnowSpray(r2.left + r2.width * 0.4, r2.bottom - 10, 26);
        }, 520);
        setTimeout(() => {
          sledBtn.classList.remove('is-gliding');
        }, 1700);
      });
    }

    // Scene 4: Pet the happy dog (3 pets unlock secret festive spin + achievement!)
    const dogBtn = document.getElementById('prop-dog-btn');
    if (dogBtn) {
      this.dogPets = 0;
      dogBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('dog_bark_soft');
        dogBtn.classList.remove('is-happy');
        void dogBtn.offsetWidth;
        dogBtn.classList.add('is-happy');
        const rect = dogBtn.getBoundingClientRect();
        this.vfx.spawnHearts(rect.left + rect.width / 2, rect.top + 30, 8);
        this.dogPets += 1;
        if (this.dogPets === 3) {
          this.vfx.spawnConfetti(rect.left + rect.width / 2, rect.top + 20, 44);
          this.awardAchievement('best_friend', 'Кращий друг свята');
          this.showToast('Цуценя радісно підстрибнуло! У тебе новий бонус щастя!');
        } else {
          this.showToast('Веселий песик махає хвостом і бажає тепла.');
        }
      });
    }

    // Scene 4: Pop gift box button
    const giftBtn = document.getElementById('btn-pop-gift');
    if (giftBtn) {
      giftBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('gift_open');
        const wish = MINI_WISHES[this.giftIndex % MINI_WISHES.length];
        this.giftIndex += 1;
        const rect = giftBtn.getBoundingClientRect();
        this.vfx.spawnSparkBurst(rect.left + rect.width / 2, rect.top, '#ffbe2e', 28);
        this.vfx.spawnConfetti(rect.left + rect.width / 2, rect.top, 46);
        this.showToast(wish);
      });
    }

    // Scene 4: Cheerful Snowman wave + confetti puff
    const snowmanBtn = document.getElementById('prop-snowman-btn');
    if (snowmanBtn) {
      snowmanBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('holiday_chimes');
        snowmanBtn.classList.remove('is-waving');
        void snowmanBtn.offsetWidth;
        snowmanBtn.classList.add('is-waving');
        const rect = snowmanBtn.getBoundingClientRect();
        this.vfx.spawnSnowSpray(rect.left + rect.width / 2, rect.top + 36, 28);
        this.vfx.spawnConfetti(rect.left + rect.width / 2, rect.top + 26, 36);
        this.showToast('Сніговик махає тобі ручкою й бажає радості у 2027!');
      });
    }

    // Scene 4: Decorate Christmas tree
    const treeZone = document.getElementById('tree-decorate-zone');
    const ornamentLayer = document.getElementById('tree-ornaments');
    if (treeZone && ornamentLayer) {
      const ornamentColors = ['#f5b841', '#c94038', '#7fd8be', '#dce8f7', '#ffcb6b'];
      treeZone.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('magic_sparkle');
        const rect = treeZone.getBoundingClientRect();
        const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
        const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
        const dot = document.createElement('span');
        dot.className = 'tree-bauble';
        dot.style.left = `${Math.max(8, Math.min(92, xPct))}%`;
        dot.style.top = `${Math.max(8, Math.min(92, yPct))}%`;
        dot.style.backgroundColor = ornamentColors[this.treeOrnaments % ornamentColors.length];
        ornamentLayer.appendChild(dot);
        if (ornamentLayer.children.length > 18) ornamentLayer.removeChild(ornamentLayer.firstChild);
        this.treeOrnaments += 1;
        this.vfx.spawnSparkBurst(e.clientX, e.clientY, '#f5b841', 16);
        if (this.treeOrnaments === 5) {
          this.showToast('Ялинка сяє ще яскравіше.');
          this.awardAchievement('tree_master', 'Майстер ялинки');
        }
      });
    }

    // Scene 4: Snowball targets
    const targetBtns = document.querySelectorAll('.snow-target');
    const scoreEl = document.getElementById('snow-score');
    targetBtns.forEach((tBtn) => {
      tBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('snow_throw');
        const rect = tBtn.getBoundingClientRect();
        const tx = rect.left + rect.width / 2;
        const ty = rect.top + rect.height / 2;
        this.animateSnowball(tx, ty, () => {
          this.audio.playSfx('snow_hit');
          this.snowScore += 1;
          if (scoreEl) scoreEl.textContent = `Влучань: ${this.snowScore}`;
          this.vfx.spawnSnowSpray(tx, ty, 24);
          tBtn.classList.remove('is-hit');
          void tBtn.offsetWidth;
          tBtn.classList.add('is-hit');
          if (this.snowScore === 5) {
            this.vfx.launchFirework(0.7, 0.2);
            this.awardAchievement('snow_sniper', 'Снайпер сніжків');
          }
        });
      });
    });

    // Scene 5: Champagne pop & flute clink
    const champagneBtn = document.getElementById('champagne-stage');
    const champagneToastBtn = document.getElementById('btn-toast-champagne');
    const handleToast = (e) => {
      if (e) e.stopPropagation();
      this.audio.unlock();
      if (!champagneBtn) return;
      const rect = champagneBtn.getBoundingClientRect();
      if (!this.champagnePopped) {
        this.champagnePopped = true;
        champagneBtn.classList.add('is-popped');
        this.audio.playSfx('champagne_pop');
        const neckX = rect.left + rect.width * 0.21;
        const neckY = rect.top + rect.height * 0.04;
        this.vfx.spawnBubbles(neckX, neckY, 44);
        this.vfx.spawnSparkBurst(neckX, neckY, '#ffe6a2', 18);
        if (champagneToastBtn) champagneToastBtn.textContent = 'Цокнутися келихами';
        this.showToast('Корок злетів у повітря! Натисни ще раз, щоб цокнутися келихами.');
      } else {
        champagneBtn.classList.remove('is-clinking');
        void champagneBtn.offsetWidth;
        champagneBtn.classList.add('is-clinking');
        this.audio.playSfx('glass_clink');
        const rimX = rect.left + rect.width * 0.72;
        const rimY = rect.top + rect.height * 0.38;
        this.vfx.spawnSparkBurst(rimX, rimY, '#ffe49c', 28);
        this.vfx.spawnBubbles(rimX, rimY, 26);
        const toastLine =
          this.config?.role === 'couples' && this.config.to && this.config.partner
            ? `За тепло і кохання ${this.config.to} та ${this.config.partner} у 2027 році.`
            : 'За мирний, світлий і щасливий 2027 рік!';
        this.showToast(toastLine);
        this.awardAchievement('toast_2027', 'Святковий тост');
      }
    };
    if (champagneBtn) champagneBtn.addEventListener('click', handleToast);
    if (champagneToastBtn) champagneToastBtn.addEventListener('click', handleToast);

    // Scene 5: Olivier salad bowl
    const olivierWrap = document.getElementById('olivier-ingredients');
    const olivierLayers = document.getElementById('olivier-bowl-layers');
    const olivierSpoon = document.getElementById('olivier-spoon');
    const olivierStatus = document.getElementById('olivier-status');
    if (olivierWrap && olivierLayers) {
      olivierWrap.textContent = '';
      OLIVIER_INGREDIENTS.forEach((ing) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ing-btn';
        b.textContent = ing.label;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.audio.unlock();
          this.audio.playSfx('salad_chop');
          if (!this.olivierAdded.has(ing.id)) {
            this.olivierAdded.add(ing.id);
            b.classList.add('is-added');
            b.setAttribute('aria-pressed', 'true');
            for (let i = 0; i < 6; i++) {
              const cube = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
              cube.setAttribute('x', String(36 + Math.random() * 88));
              cube.setAttribute('y', String(42 + Math.random() * 24));
              cube.setAttribute('width', ing.id === 'peas' ? '7' : '10');
              cube.setAttribute('height', ing.id === 'peas' ? '7' : '9');
              cube.setAttribute('rx', ing.id === 'peas' ? '4' : '2');
              cube.setAttribute('fill', ing.color);
              olivierLayers.appendChild(cube);
            }
          }
          if (olivierSpoon) {
            olivierSpoon.classList.remove('is-stirring');
            void olivierSpoon.offsetWidth;
            olivierSpoon.classList.add('is-stirring');
          }
          const left = OLIVIER_INGREDIENTS.length - this.olivierAdded.size;
          if (olivierStatus) {
            olivierStatus.textContent =
              left > 0
                ? `Додано ${this.olivierAdded.size} з ${OLIVIER_INGREDIENTS.length}`
                : 'Олівʼє готове. Смачного нового року.';
          }
          if (left === 0) {
            this.audio.playSfx('holiday_chimes');
            this.showToast('Сімейне олівʼє готове до столу.');
            this.awardAchievement('chef_olivier', 'Майстер олівʼє');
          }
        });
        olivierWrap.appendChild(b);
      });
    }

    // Scene 5: Candle glow toggle
    const candleBtn = document.getElementById('btn-toggle-candles');
    const candleHalos = document.querySelectorAll('.candle-halo');
    if (candleBtn) {
      candleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.candlesLit = !this.candlesLit;
        candleBtn.setAttribute('aria-pressed', this.candlesLit ? 'true' : 'false');
        candleBtn.textContent = this.candlesLit ? 'Приглушити свічки' : 'Запалити свічки';
        candleHalos.forEach((h) => h.classList.toggle('is-dimmed', !this.candlesLit));
        this.audio.playSfx('ui_chime');
      });
    }

    // Scene 5: Peel tangerine hotspots
    document.querySelectorAll('.tangerine-hotspot').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('magic_sparkle');
        this.tangerineClicks += 1;
        const rect = btn.getBoundingClientRect();
        this.vfx.spawnSparkBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, '#f2994a', 18);
        this.showToast('Пахне мандаринами і справжнім святом.');
      });
    });

    // Scene 6: Release sky lantern
    const lanternBtn = document.getElementById('btn-release-lantern');
    const lanternEl = document.getElementById('wish-lantern');
    if (lanternBtn && lanternEl) {
      lanternBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('magic_sparkle');
        lanternEl.classList.remove('is-soaring');
        void lanternEl.offsetWidth;
        lanternEl.classList.add('is-soaring');
        const rect = lanternEl.getBoundingClientRect();
        this.vfx.spawnBubbles(rect.left + rect.width / 2, rect.top + rect.height / 2, 26);
        this.showToast('Твій ліхтарик поніс бажання до зірок.');
      });
    }

    // Scene 6: Voice wish dialog opener & recorder controls
    const voiceOpenBtn = document.getElementById('btn-open-voice-wish');
    const voiceDialog = document.getElementById('voice-dialog');
    if (voiceOpenBtn && voiceDialog) {
      voiceOpenBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        voiceDialog.showModal();
      });
      voiceDialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.stopRecording();
          voiceDialog.close();
        });
      });
      voiceDialog.addEventListener('close', () => {
        this.stopRecording();
        if (this.playingAudio) {
          this.playingAudio.pause();
          this.playingAudio = null;
        }
      });
    }
    this.initVoiceRecorder();

    // Scene 7: Finale buttons
    const revealBtn = document.getElementById('btn-reveal-card');
    const closeCardBtn = document.getElementById('btn-finale-close');
    const finaleScene = document.querySelector('section[data-scene="finale_2027"]');
    const cardWrap = document.getElementById('finale-card');
    const coverWrap = document.getElementById('gift-cover-wrap');
    if (revealBtn && cardWrap && coverWrap) {
      revealBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('gift_open');
        coverWrap.hidden = true;
        cardWrap.hidden = false;
        if (finaleScene) finaleScene.classList.add('is-card-open');
        document.body.classList.add('has-finale-card');
        this.vfx.launchSalvo(4);
      });
    }
    if (closeCardBtn && cardWrap && coverWrap) {
      closeCardBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        cardWrap.hidden = true;
        coverWrap.hidden = false;
        if (finaleScene) finaleScene.classList.remove('is-card-open');
        document.body.classList.remove('has-finale-card');
      });
    }

    // Scene 7: Downloadable personalized 1200x630 PNG postcard
    const dlBtn = document.getElementById('btn-finale-download');
    if (dlBtn) {
      dlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.downloadPostcardPng();
      });
    }

    // Scene 7: Real Ukrainian voice greeting button (works even if muted, preserves SVG icon, no stuck timer!)
    const voicePlayBtn = document.getElementById('btn-finale-voice');
    const coverVoiceBtn = document.getElementById('btn-cover-voice-listen');
    const triggerVoice = async (btn) => {
      if (!btn) return;
      const role = (this.config && this.config.role) || 'family';
      const lbl = btn.querySelector('span') || btn;
      const origText = lbl.dataset.origLabel || lbl.textContent;
      lbl.dataset.origLabel = origText;
      if (this.voiceRestoreTimer) {
        clearTimeout(this.voiceRestoreTimer);
        this.voiceRestoreTimer = null;
      }
      btn.disabled = true;
      lbl.textContent = 'Грає...';
      const ok = await this.audio.playVoiceGreeting(role, { forcePlay: true });
      const restore = () => {
        if (this.voiceRestoreTimer) {
          clearTimeout(this.voiceRestoreTimer);
          this.voiceRestoreTimer = null;
        }
        btn.disabled = false;
        lbl.textContent = origText;
      };
      if (!ok) {
        this.showToast('Не вдалося відтворити голосове привітання. Спробуй ще раз.');
        restore();
        return;
      }
      if (this.audio.activeVoice) {
        this.audio.activeVoice.addEventListener('ended', restore, { once: true });
        this.audio.activeVoice.addEventListener('error', restore, { once: true });
        this.voiceRestoreTimer = setTimeout(restore, 24000);
      } else {
        this.voiceRestoreTimer = setTimeout(restore, 2000);
      }
    };
    if (voicePlayBtn) {
      voicePlayBtn.hidden = false;
      voicePlayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerVoice(voicePlayBtn);
      });
    }
    if (coverVoiceBtn) {
      coverVoiceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerVoice(coverVoiceBtn);
      });
    }

    const finaleFireworksBtn = document.getElementById('btn-finale-fireworks');
    if (finaleFireworksBtn) {
      finaleFireworksBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('festive_firework');
        this.vfx.launchSalvo(5);
      });
    }

    const finaleBuilderBtn = document.getElementById('btn-finale-builder');
    if (finaleBuilderBtn) {
      finaleBuilderBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (typeof this.onOpenBuilder === 'function') this.onOpenBuilder();
      });
    }

    const finaleCopyBtn = document.getElementById('btn-finale-copy');
    if (finaleCopyBtn) {
      finaleCopyBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        this.audio.unlock();
        const url = this.getCurrentShareUrl();
        try {
          await navigator.clipboard.writeText(url);
          this.showToast('Посилання скопійовано. Можна надсилати близьким.');
        } catch {
          this.showToast('Скопіюй посилання з адресного рядка браузера.');
        }
        this.audio.playSfx('ui_chime');
      });
    }

    const replayBtn = document.getElementById('btn-finale-replay');
    if (replayBtn) {
      replayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (typeof this.onReplay === 'function') this.onReplay();
      });
    }
  }

  getCurrentShareUrl() {
    if (!this.config) return window.location.href;
    return buildShareUrl({
      to: this.config.to,
      from: this.config.from,
      partner: this.config.partner,
      role: this.config.role,
      wishes: this.config.wishes,
      interact: this.config.interact,
      sound: this.config.sound,
      theme: this.config.themeId,
      msg: this.config.msg,
      autoplay: this.config.autoplay,
    });
  }

  animateSnowball(tx, ty, onHit) {
    const ball = document.createElement('span');
    ball.className = 'flying-snowball';
    const sx = window.innerWidth * 0.25;
    const sy = window.innerHeight * 0.92;
    ball.style.left = `${sx}px`;
    ball.style.top = `${sy}px`;
    document.body.appendChild(ball);
    const anim = ball.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${(tx - sx) * 0.5}px, ${(ty - sy) * 0.5 - 110}px) scale(0.8)`, opacity: 1 },
        { transform: `translate(${tx - sx}px, ${ty - sy}px) scale(0.42)`, opacity: 0.9 },
      ],
      { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    anim.onfinish = () => {
      ball.remove();
      if (typeof onHit === 'function') onHit();
    };
  }

  initVoiceRecorder() {
    this.recBtn = document.getElementById('voice-record-btn');
    this.stopBtn = document.getElementById('voice-stop-btn');
    this.playBtn = document.getElementById('voice-play-btn');
    this.dlBtn = document.getElementById('voice-download-btn');
    this.delBtn = document.getElementById('voice-delete-btn');
    this.voiceStatus = document.getElementById('voice-status');
    this.waveCanvas = document.getElementById('voice-waveform');
    this.capsuleNoteInput = document.getElementById('capsule-note');
    this.capsuleSaveNoteBtn = document.getElementById('capsule-save-note-btn');
    this.capsuleCard = document.getElementById('capsule-card');
    this.capsuleDate = document.getElementById('capsule-date');
    this.capsuleBadge = document.getElementById('capsule-badge');
    this.capsuleNotePreview = document.getElementById('capsule-note-preview');
    this.capsuleFulfillBtn = document.getElementById('capsule-fulfill-btn');
    this.capsuleMeta = null;
    this.recBlob = null;

    if (!this.recBtn || !this.waveCanvas) return;

    this.recBtn.addEventListener('click', () => this.startRecording());
    this.stopBtn.addEventListener('click', () => this.stopRecording());
    this.playBtn.addEventListener('click', () => this.playRecording());
    if (this.dlBtn) this.dlBtn.addEventListener('click', () => this.downloadRecording());
    this.delBtn.addEventListener('click', () => this.removeRecording());
    if (this.capsuleSaveNoteBtn) {
      this.capsuleSaveNoteBtn.addEventListener('click', () => this.saveCapsuleNote());
    }
    if (this.capsuleFulfillBtn) {
      this.capsuleFulfillBtn.addEventListener('click', () => this.toggleCapsuleFulfilled());
    }
    this.drawIdleWave();
  }

  renderCapsuleCard(meta) {
    if (!this.capsuleCard) return;
    if (!meta || (!meta.hasAudio && !meta.note)) {
      this.capsuleCard.hidden = true;
      return;
    }
    this.capsuleCard.hidden = false;
    const savedDate = meta.savedAt
      ? new Date(meta.savedAt).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' })
      : '31 грудня 2026';
    if (this.capsuleDate) {
      this.capsuleDate.textContent = `Закладено: ${savedDate}`;
    }
    const fulfilled = Boolean(meta.fulfilled);
    if (this.capsuleBadge) {
      this.capsuleBadge.textContent = fulfilled ? 'Збулося!' : 'Чекає на здійснення';
      this.capsuleBadge.classList.toggle('is-fulfilled', fulfilled);
    }
    if (this.capsuleNotePreview) {
      if (meta.note) {
        this.capsuleNotePreview.textContent = `«${meta.note}»`;
        this.capsuleNotePreview.hidden = false;
      } else {
        this.capsuleNotePreview.hidden = true;
      }
    }
    if (this.capsuleFulfillBtn) {
      this.capsuleFulfillBtn.textContent = fulfilled ? 'Повернути у очікування' : 'Збулося у 2027!';
    }
  }

  async saveCapsuleNote() {
    const note = (this.capsuleNoteInput?.value || '').trim();
    const existing = this.capsuleMeta || (await loadCapsuleMeta()) || {};
    if (!note && !existing.hasAudio && !this.recBlob) {
      if (this.voiceStatus) this.voiceStatus.textContent = 'Напиши кілька слів або запиши голос для капсули.';
      return;
    }
    this.capsuleMeta = {
      ...existing,
      note,
      hasAudio: Boolean(existing.hasAudio || this.recBlob),
      savedAt: existing.savedAt || Date.now(),
    };
    await saveCapsuleMeta(this.capsuleMeta);
    this.renderCapsuleCard(this.capsuleMeta);
    if (this.voiceStatus) this.voiceStatus.textContent = 'Капсулу часу 2027 збережено у цьому браузері!';
    this.audio.playSfx('magic_sparkle');
  }

  async toggleCapsuleFulfilled() {
    const existing = this.capsuleMeta || (await loadCapsuleMeta()) || { savedAt: Date.now() };
    const next = !existing.fulfilled;
    this.capsuleMeta = {
      ...existing,
      fulfilled: next,
      fulfilledAt: next ? Date.now() : null,
    };
    await saveCapsuleMeta(this.capsuleMeta);
    this.renderCapsuleCard(this.capsuleMeta);
    if (next) {
      this.audio.playSfx('holiday_chimes');
      if (this.vfx) {
        this.vfx.launchFirework(0.32, 0.28);
        this.vfx.launchFirework(0.68, 0.26);
        this.vfx.spawnConfetti(window.innerWidth * 0.5, window.innerHeight * 0.35, 36);
      }
      if (this.voiceStatus) this.voiceStatus.textContent = 'Ура! Твоя мрія 2027 збулася!';
    } else if (this.voiceStatus) {
      this.voiceStatus.textContent = 'Капсула знову чекає на своє здійснення.';
    }
  }

  downloadRecording() {
    if (!this.recBlob) return;
    const ext = (this.recBlob.type || '').includes('mp4') ? 'm4a' : 'webm';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(this.recBlob);
    a.download = `MagicWish_2027_capsule.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    if (this.voiceStatus) this.voiceStatus.textContent = 'Аудіо-капсулу збережено на твій пристрій!';
  }

  drawIdleWave() {
    if (!this.waveCanvas) return;
    const ctx = this.waveCanvas.getContext('2d');
    const w = this.waveCanvas.width;
    const h = this.waveCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#170f0a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(242, 185, 92, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  }

  async startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.voiceStatus.textContent = 'Цей браузер не підтримує мікрофон, але ти можеш зберегти нотатку в капсулу нижче!';
      return;
    }
    try {
      this.recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaChunks = [];
      this.mediaRecorder = new MediaRecorder(this.recStream);
      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.mediaChunks.push(ev.data);
      };
      this.mediaRecorder.onstop = async () => {
        const blob = new Blob(this.mediaChunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
        const dur = Math.max(1, Math.round((Date.now() - this.recStartAt) / 1000));
        await saveVoiceWish(blob, dur);
        this.recBlob = blob;
        if (this.recAudioUrl) URL.revokeObjectURL(this.recAudioUrl);
        this.recAudioUrl = URL.createObjectURL(blob);
        this.playBtn.disabled = false;
        if (this.dlBtn) this.dlBtn.disabled = false;
        this.delBtn.disabled = false;
        const note = (this.capsuleNoteInput?.value || '').trim();
        this.capsuleMeta = {
          ...(this.capsuleMeta || {}),
          hasAudio: true,
          durationSec: dur,
          note: note || this.capsuleMeta?.note || '',
          savedAt: Date.now(),
        };
        await saveCapsuleMeta(this.capsuleMeta);
        this.renderCapsuleCard(this.capsuleMeta);
        this.voiceStatus.textContent = `Капсулу часу 2027 збережено (${dur} с)! Відкриєш наступного року.`;
        this.stopStream();
        this.drawIdleWave();
      };
      this.recStartAt = Date.now();
      this.mediaRecorder.start();
      this.recBtn.disabled = true;
      this.stopBtn.disabled = false;
      this.voiceStatus.textContent = 'Йде запис... Говори своє бажання на 2027 рік.';
      this.startVisualizer();
    } catch {
      this.voiceStatus.textContent = 'Не вдалося отримати доступ до мікрофона. Перевір дозвіл або напиши нотатку нижче.';
    }
  }

  startVisualizer() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !this.recStream) return;
    const ac = new AudioCtx();
    const src = ac.createMediaStreamSource(this.recStream);
    this.recAnalyser = ac.createAnalyser();
    this.recAnalyser.fftSize = 128;
    src.connect(this.recAnalyser);
    const data = new Uint8Array(this.recAnalyser.frequencyBinCount);
    const draw = () => {
      if (!this.recAnalyser) {
        ac.close().catch(() => {});
        return;
      }
      const ctx = this.waveCanvas.getContext('2d');
      const w = this.waveCanvas.width;
      const h = this.waveCanvas.height;
      this.recAnalyser.getByteFrequencyData(data);
      ctx.fillStyle = '#170f0a';
      ctx.fillRect(0, 0, w, h);
      const barW = w / data.length;
      for (let i = 0; i < data.length; i++) {
        const bh = Math.max(4, (data[i] / 255) * (h - 14));
        ctx.fillStyle = i % 2 === 0 ? '#f2b95c' : '#ffe4b0';
        ctx.fillRect(i * barW + 1, (h - bh) / 2, Math.max(2, barW - 2), bh);
      }
      this.recRaf = requestAnimationFrame(draw);
    };
    draw();
  }

  stopRecording() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.recBtn.disabled = false;
    this.stopBtn.disabled = true;
  }

  stopStream() {
    if (this.recRaf) {
      cancelAnimationFrame(this.recRaf);
      this.recRaf = null;
    }
    this.recAnalyser = null;
    if (this.recStream) {
      this.recStream.getTracks().forEach((tr) => tr.stop());
      this.recStream = null;
    }
  }

  async restoreVoiceWish() {
    const [saved, meta] = await Promise.all([loadVoiceWish(), loadCapsuleMeta()]);
    if (saved && saved.blob) {
      this.recBlob = saved.blob;
      if (this.recAudioUrl) URL.revokeObjectURL(this.recAudioUrl);
      this.recAudioUrl = URL.createObjectURL(saved.blob);
      if (this.playBtn) this.playBtn.disabled = false;
      if (this.dlBtn) this.dlBtn.disabled = false;
      if (this.delBtn) this.delBtn.disabled = false;
    }
    this.capsuleMeta = meta || (saved?.blob ? { hasAudio: true, durationSec: saved.durationSec || 1, savedAt: saved.savedAt || Date.now() } : null);
    if (this.capsuleMeta?.note && this.capsuleNoteInput && !this.capsuleNoteInput.value) {
      this.capsuleNoteInput.value = this.capsuleMeta.note;
    }
    this.renderCapsuleCard(this.capsuleMeta);
    if (this.voiceStatus && this.capsuleMeta) {
      this.voiceStatus.textContent = this.capsuleMeta.fulfilled
        ? 'Твоє бажання з капсули 2027 вже позначено як здійснене!'
        : saved?.blob
          ? `У твоїй капсулі часу є запис (${saved.durationSec || 1} с).`
          : 'У твоїй капсулі часу збережено нотатку на 2027 рік.';
    }
  }

  playRecording() {
    if (!this.recAudioUrl) return;
    if (this.playingAudio) {
      this.playingAudio.pause();
      this.playingAudio = null;
    }
    this.playingAudio = new Audio(this.recAudioUrl);
    this.playingAudio.play().catch(() => {});
    this.voiceStatus.textContent = 'Відтворюється твоя капсула часу 2027.';
    this.playingAudio.onended = () => {
      this.voiceStatus.textContent = 'Капсула часу збережена у цьому браузері.';
    };
  }

  async removeRecording() {
    await Promise.all([deleteVoiceWish(), deleteCapsuleMeta()]);
    this.recBlob = null;
    this.capsuleMeta = null;
    if (this.recAudioUrl) {
      URL.revokeObjectURL(this.recAudioUrl);
      this.recAudioUrl = null;
    }
    if (this.capsuleNoteInput) this.capsuleNoteInput.value = '';
    if (this.playBtn) this.playBtn.disabled = true;
    if (this.dlBtn) this.dlBtn.disabled = true;
    if (this.delBtn) this.delBtn.disabled = true;
    this.renderCapsuleCard(null);
    if (this.voiceStatus) this.voiceStatus.textContent = 'Капсулу часу очищено з цього пристрою.';
    this.drawIdleWave();
  }

  renderFinaleCard() {
    if (!this.config) return;
    const titleEl = document.getElementById('card-title');
    const bodyEl = document.getElementById('card-body');
    const customMsgEl = document.getElementById('card-custom-msg');
    const fromEl = document.getElementById('card-from');
    const wishesEl = document.getElementById('card-wishes');
    const photoWrap = document.getElementById('card-photo-wrap');
    const photoImg = document.getElementById('card-photo-img');
    const achWrap = document.getElementById('card-achievements');
    const tgLink = document.getElementById('btn-finale-tg');
    const viberLink = document.getElementById('btn-finale-viber');
    const waLink = document.getElementById('btn-finale-wa');
    const smsLink = document.getElementById('btn-finale-sms');

    const preset = this.config.preset;
    const title = formatTemplate(
      preset.greeting_title,
      { to: this.config.to, partner: this.config.partner },
      preset.greeting_fallback
    );
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = preset.greeting_body || '';

    if (customMsgEl) {
      if (this.config.msg) {
        customMsgEl.textContent = this.config.msg;
        customMsgEl.hidden = false;
      } else {
        customMsgEl.hidden = true;
      }
    }

    if (fromEl) {
      if (this.config.from) {
        const prefix = this.presetsData.ui_labels.gift_from_prefix || 'З теплом від';
        fromEl.textContent = `${prefix} ${this.config.from}`;
        fromEl.hidden = false;
      } else {
        fromEl.hidden = true;
      }
    }

    if (wishesEl) {
      const WISH_ICONS = {
        peace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 5.3L20 9.1l-4 3.9.9 5.5L12 15.9l-4.9 2.6.9-5.5-4-3.9 5.4-.8L12 3z"/></svg>',
        health: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>',
        money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 10.2c0-1 1.1-1.7 2.5-1.7s2.5.7 2.5 1.7-1.1 1.6-2.5 1.8-2.5.8-2.5 1.8 1.1 1.7 2.5 1.7 2.5-.7 2.5-1.7"/></svg>',
        love: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5s-7.5-4.7-7.5-10.3a4.2 4.2 0 0 1 7.5-2.6 4.2 4.2 0 0 1 7.5 2.6c0 5.6-7.5 10.3-7.5 10.3z"/></svg>',
        career: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3 7h7l-5.5 4.2L18.5 21 12 16.5 5.5 21l2-7.8L2 9h7z"/></svg>',
        travel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.8 12h16.4M12 3.5a12.5 12.5 0 0 1 0 17M12 3.5a12.5 12.5 0 0 0 0 17"/></svg>',
      };
      wishesEl.textContent = '';
      (this.config.wishes || []).slice(0, 4).forEach((id) => {
        const wb = this.presetsData.wish_blocks[id];
        if (!wb) return;
        const item = document.createElement('div');
        item.className = 'wish-item';
        const iconWrap = document.createElement('span');
        iconWrap.className = 'wish-icon';
        iconWrap.setAttribute('aria-hidden', 'true');
        iconWrap.innerHTML = WISH_ICONS[id] || WISH_ICONS.peace;
        const copyWrap = document.createElement('div');
        copyWrap.className = 'wish-copy';
        const h = document.createElement('strong');
        h.textContent = wb.title;
        const p = document.createElement('span');
        p.textContent = wb.message;
        copyWrap.appendChild(h);
        copyWrap.appendChild(p);
        item.appendChild(iconWrap);
        item.appendChild(copyWrap);
        wishesEl.appendChild(item);
      });
    }

    if (photoWrap && photoImg) {
      if (this.personalPhoto && this.personalPhoto.dataUrl) {
        photoImg.src = this.personalPhoto.dataUrl;
        photoWrap.hidden = false;
      } else {
        photoImg.removeAttribute('src');
        photoWrap.hidden = true;
      }
    }

    if (achWrap) {
      const list = Object.values(this.achievements || {});
      if (list.length > 0 && (this.config.role === 'gamer' || this.config.role === 'kids' || list.length >= 2)) {
        achWrap.textContent = `Відкриті відзнаки: ${list.map((a) => a.label).join(', ')}`;
        achWrap.hidden = false;
      } else {
        achWrap.hidden = true;
      }
    }

    const shareUrl = this.getCurrentShareUrl();
    const shareText = this.config.to
      ? `Новорічне привітання 2027 для ${this.config.to}`
      : 'Світле новорічне привітання MagicWish 2027';
    if (tgLink) {
      tgLink.href = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
    }
    if (viberLink) {
      viberLink.href = `viber://forward?text=${encodeURIComponent(`${shareText}: ${shareUrl}`)}`;
    }
    if (waLink) {
      waLink.href = `https://wa.me/?text=${encodeURIComponent(`${shareText}: ${shareUrl}`)}`;
    }
    if (smsLink) {
      smsLink.href = `sms:?&body=${encodeURIComponent(`${shareText}: ${shareUrl}`)}`;
    }
  }
}
