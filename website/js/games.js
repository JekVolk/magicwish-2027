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
import { formatTemplate, buildShareUrl, sanitizeText } from './presets.js';

const SURPRISE_GIFTS = [
  {
    voiceId: 'surprise_1',
    title: 'Щирий сміх і подарунки',
    text: 'Нехай у 2027 році буде багато приводів для щирого сміху, легких сюрпризів і теплих обіймів.',
    img: 'assets/layers/prop-gifts-sled.webp',
    alt: 'Санчата зі святковими подарунками',
    kind: 'cutout',
  },
  {
    voiceId: 'surprise_2',
    title: 'Вірний настрій і тепло',
    text: 'Бажаємо теплої зустрічі, яку ти запамʼятаєш надовго, і добрих друзів поруч щодня.',
    img: 'assets/layers/prop-happy-dog.webp',
    alt: 'Веселий песик у святковому шарфику',
    kind: 'cutout',
  },
  {
    voiceId: 'surprise_3',
    title: 'Світлий дім і мандарини',
    text: 'Хай оселя наповнюється світлом, спокоєм, щирим сміхом і ароматом зимових мандаринів.',
    img: 'assets/layers/s5-scene.webp',
    alt: 'Затишний новорічний стіл біля вікна з феєрверками',
    kind: 'banner',
  },
  {
    voiceId: 'surprise_4',
    title: 'Щедрий достаток',
    text: 'Нового року з легкими рішеннями, сміливими мріями та щедрим достатком.',
    img: 'assets/layers/prop-champagne.webp',
    alt: 'Святкове шампанське і два келихи',
    kind: 'cutout',
    adultOnly: true,
  },
  {
    voiceId: 'surprise_5',
    title: 'Мирне небо над Україною',
    text: 'Мирного неба, добрих новин, світлих ранків і яскравого 2027 року.',
    img: 'assets/layers/s3-scene.webp',
    alt: 'Світле українське місто під святковими феєрверками',
    kind: 'banner',
  },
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
    this.recStream = null;
    this.recAnalyser = null;
    this.recRaf = null;
    this.recStartAt = 0;
    this.recAudioUrl = null;
    this.playingAudio = null;

    // Voice button UI state tracker
    this.activeVoiceUi = null;
    this.voiceUiGen = 0;
    this._startingVoice = false;
    if (this.audio && typeof this.audio.stopVoice === 'function' && !this.audio.__mwVoiceResetHooked) {
      const origStopVoice = this.audio.stopVoice.bind(this.audio);
      this.audio.stopVoice = (...args) => {
        const res = origStopVoice(...args);
        if (!this._startingVoice) this.resetVoiceButtons();
        return res;
      };
      this.audio.__mwVoiceResetHooked = true;
    }

    this.toastEl = document.getElementById('game-toast');
    this.initStaticBindings();
    this.restoreVoiceWish();
    this.refreshAchievements();
  }

  resetVoiceButtons() {
    this.voiceUiGen = (this.voiceUiGen || 0) + 1;
    const active = this.activeVoiceUi;
    this.activeVoiceUi = null;
    if (!active) return;
    if (active.timer) {
      clearTimeout(active.timer);
      active.timer = null;
    }
    if (active.btn) active.btn.disabled = false;
    if (active.lbl && active.origText !== undefined) {
      active.lbl.textContent = active.origText;
    }
  }

  async downloadPostcardPng() {
    const W = 1200;
    const H = 630;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
      }
    } catch { /* ignore */ }

    const hexToRgb = (hex, fallback) => {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
      if (!m) return fallback;
      return `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}`;
    };

    const themeId = (this.config && this.config.themeId) || 'midnight-gold';
    const isLight = themeId === 'frost-day';
    const theme = (this.config && this.config.theme) || {
      bg_canvas: '#07162b', bg_surface: '#0e2442', secondary: '#154370',
      text_primary: '#f6ebda', text_muted: '#c4dcf2', accent: '#f2b95c', highlight: '#ef5b67',
    };
    const preset = (this.config && this.config.preset) || { label: 'Сімейний' };
    const accentColor = isLight ? '#9e4f12' : (theme.accent || '#f5cb6e');
    const inkColor = isLight ? '#162e45' : (theme.text_primary || '#fff8ec');
    const mutedColor = isLight ? '#2c4964' : (theme.text_muted || '#e8d8be');
    const canvasRgb = hexToRgb(theme.bg_canvas, '7, 22, 43');
    const surfaceRgb = hexToRgb(theme.bg_surface, '14, 36, 66');
    const accentRgb = hexToRgb(accentColor, '242, 185, 92');

    const loadImg = (src) => new Promise((resolve) => {
      if (!src) return resolve(null);
      const im = new Image();
      if (/^https?:/i.test(src)) im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });

    const [bgImg, photoImg] = await Promise.all([
      loadImg('assets/layers/s7-scene.webp'),
      loadImg(this.personalPhoto && this.personalPhoto.dataUrl),
    ]);

    // 1. Rich background photo (cover-fit) or theme gradient fallback
    if (bgImg) {
      const ratio = Math.max(W / bgImg.width, H / bgImg.height);
      const dw = bgImg.width * ratio;
      const dh = bgImg.height * ratio;
      ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
      const scrim = ctx.createLinearGradient(0, 0, W, H);
      if (isLight) {
        scrim.addColorStop(0, 'rgba(219, 234, 245, 0.72)');
        scrim.addColorStop(0.55, 'rgba(244, 248, 252, 0.80)');
        scrim.addColorStop(1, 'rgba(245, 235, 217, 0.82)');
      } else {
        scrim.addColorStop(0, `rgba(${canvasRgb}, 0.68)`);
        scrim.addColorStop(0.55, `rgba(${surfaceRgb}, 0.78)`);
        scrim.addColorStop(1, `rgba(${canvasRgb}, 0.74)`);
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);
    } else {
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, theme.bg_canvas);
      bg.addColorStop(1, theme.secondary || theme.bg_surface);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    }

    // Helper: rounded rect
    const roundRect = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    // 2. Frosted editorial glass panel inside card
    roundRect(42, 42, W - 84, H - 84, 28);
    ctx.fillStyle = isLight ? 'rgba(255, 252, 246, 0.72)' : `rgba(${surfaceRgb}, 0.62)`;
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(158, 79, 18, 0.52)' : `rgba(${accentRgb}, 0.64)`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    roundRect(54, 54, W - 108, H - 108, 22);
    ctx.strokeStyle = isLight ? 'rgba(158, 79, 18, 0.25)' : `rgba(${accentRgb}, 0.28)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 3. Corner star medallions
    const drawStar = (cx, cy, rOuter, rInner) => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i - Math.PI / 2;
        const r = i % 2 === 0 ? rOuter : rInner;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = accentColor;
      ctx.fill();
    };
    drawStar(78, 78, 10, 3.5);
    drawStar(W - 78, 78, 10, 3.5);
    drawStar(78, H - 78, 10, 3.5);
    drawStar(W - 78, H - 78, 10, 3.5);

    // Layout: 2-column if photo exists, else centered
    const hasPhoto = Boolean(photoImg);
    const tx = hasPhoto ? 740 : W / 2;
    const maxTextW = hasPhoto ? 660 : 940;

    if (hasPhoto) {
      const cx = 236;
      const cy = H / 2;
      const rad = 144;
      const isArch = this.personalPhoto && this.personalPhoto.frame === 'arch';
      const drawArchPath = (ax, ay, aw, ah) => {
        const r = aw / 2;
        ctx.beginPath();
        ctx.moveTo(ax, ay + ah);
        ctx.lineTo(ax, ay + r);
        ctx.arc(ax + r, ay + r, r, Math.PI, 0, false);
        ctx.lineTo(ax + aw, ay + ah);
        ctx.closePath();
      };

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24;
      if (isArch) {
        const outer = (rad + 8) * 2;
        drawArchPath(cx - rad - 8, cy - rad - 8, outer, outer);
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, rad + 8, 0, Math.PI * 2);
      }
      ctx.fillStyle = accentColor;
      ctx.fill();
      ctx.restore();

      ctx.save();
      if (isArch) {
        const inner = rad * 2;
        drawArchPath(cx - rad, cy - rad, inner, inner);
        ctx.clip();
        ctx.fillStyle = `rgb(${canvasRgb})`;
        ctx.fillRect(cx - rad, cy - rad, inner, inner);
        // Baked arch in photo-editor.js sits inside 28px margins of 320x320 (inner ratio 0.825)
        const scale = inner / (0.825 * Math.min(photoImg.width, photoImg.height));
        const pw = photoImg.width * scale;
        const ph = photoImg.height * scale;
        ctx.drawImage(photoImg, cx - pw / 2, cy - ph / 2, pw, ph);
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.clip();
        const pr = Math.max((rad * 2) / photoImg.width, (rad * 2) / photoImg.height);
        const pw = photoImg.width * pr;
        const ph = photoImg.height * pr;
        ctx.drawImage(photoImg, cx - pw / 2, cy - ph / 2, pw, ph);
      }
      ctx.restore();
    }

    // 4. Preset pill badge
    ctx.textAlign = 'center';
    const badgeLabel = preset.label || 'Сімейний';
    ctx.font = '700 17px Nunito, sans-serif';
    const bw = Math.min(maxTextW, Math.max(120, ctx.measureText(badgeLabel).width + 36));
    const badgeY = 66;
    roundRect(tx - bw / 2, badgeY, bw, 30, 15);
    ctx.fillStyle = isLight ? 'rgba(158, 79, 18, 0.14)' : `rgba(${accentRgb}, 0.16)`;
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = accentColor;
    ctx.fillText(badgeLabel, tx, badgeY + 21, bw - 16);

    // 5. Monumental glowing 2027
    const yearY = 158;
    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(158, 79, 18, 0.25)' : `rgba(${accentRgb}, 0.42)`;
    ctx.shadowBlur = 18;
    ctx.fillStyle = accentColor;
    ctx.font = '700 68px "Yeseva One", Georgia, serif';
    ctx.fillText('2027', tx, yearY, maxTextW);
    ctx.restore();

    const wrapLines = (text, maxWidth, font, maxLines = 4) => {
      ctx.font = font;
      const words = String(text || '').split(/\s+/).filter(Boolean);
      const out = [];
      let line = '';
      const pushWord = (word) => {
        if (ctx.measureText(word).width <= maxWidth) {
          line = word;
          return;
        }
        let chunk = '';
        for (const ch of Array.from(word)) {
          const nextChunk = chunk + ch;
          if (ctx.measureText(nextChunk).width > maxWidth && chunk) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        line = chunk;
      };
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (ctx.measureText(test).width > maxWidth) {
          if (line) out.push(line);
          pushWord(w);
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
      if (out.length > maxLines) {
        out.length = maxLines;
        let last = out[maxLines - 1].replace(/\.*$/, '');
        while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
          last = Array.from(last).slice(0, -1).join('');
        }
        out[maxLines - 1] = `${last}…`;
      }
      return out;
    };

    const titleEl = document.getElementById('card-title');
    const bodyEl = document.getElementById('card-body');
    const msgEl = document.getElementById('card-custom-msg');
    const fromEl = document.getElementById('card-from');

    const titleTxt = (titleEl && titleEl.textContent) || 'З Новим 2027 роком!';
    const bodyTxt = (bodyEl && bodyEl.textContent) || '';
    const customMsg = (msgEl && !msgEl.hidden && msgEl.textContent) || '';
    const fromTxt = (fromEl && !fromEl.hidden && fromEl.textContent) || '';

    // 6. Wrapped title (sequential dynamic Y inside safe box y <= 576)
    const titleFont = '700 34px "Yeseva One", Georgia, serif';
    const titleLH = 39;
    const titleY = 202;
    ctx.fillStyle = inkColor;
    ctx.font = titleFont;
    const tLines = wrapLines(titleTxt, maxTextW, titleFont, 2);
    tLines.forEach((ln, i) => ctx.fillText(ln, tx, titleY + i * titleLH, maxTextW));
    let bottomY = titleY + Math.max(0, tLines.length - 1) * titleLH + 10;

    // 7. Body copy (+ optional personal message)
    const bodyFont = '600 19px Nunito, sans-serif';
    const bodyLH = 25;
    const bodyY = bottomY + 28;
    ctx.fillStyle = mutedColor;
    ctx.font = bodyFont;
    const bLines = wrapLines(bodyTxt, maxTextW, bodyFont, 3);
    bLines.forEach((ln, i) => ctx.fillText(ln, tx, bodyY + i * bodyLH, maxTextW));
    if (bLines.length > 0) {
      bottomY = bodyY + (bLines.length - 1) * bodyLH + 8;
    }

    if (customMsg) {
      const msgFont = 'italic 600 18px Georgia, serif';
      const msgLH = 23;
      const msgInnerW = maxTextW - 40;
      const mLines = wrapLines(`«${customMsg}»`, msgInnerW, msgFont, 2);
      const boxTop = bottomY + 10;
      const qh = mLines.length * msgLH + 16;
      const msgY = boxTop + 23;
      roundRect(tx - (maxTextW - 20) / 2, boxTop, maxTextW - 20, qh, 12);
      ctx.fillStyle = isLight ? 'rgba(22, 46, 69, 0.06)' : `rgba(${canvasRgb}, 0.36)`;
      ctx.fill();
      ctx.fillStyle = inkColor;
      ctx.font = msgFont;
      mLines.forEach((ln, i) => ctx.fillText(ln, tx, msgY + i * msgLH, msgInnerW));
      bottomY = boxTop + qh;
    }

    // 8. Wish pills (wrap onto 2 rows if wider than maxTextW, monochrome glyphs)
    const SHORT_WISH = {
      peace: '✦ Мир',
      health: '◇ Здоровʼя',
      money: '◈ Достаток',
      love: '♡ Кохання',
      career: '★ Успіх',
      travel: '◎ Подорожі',
    };
    const chosen = ((this.config && this.config.wishes) || ['peace', 'health', 'money', 'love']).slice(0, 4);
    ctx.font = '700 16px Nunito, sans-serif';
    const gap = 10;
    const rowGap = 8;
    const pillH = 30;
    const pills = chosen.map((id) => {
      const label = SHORT_WISH[id] || id;
      const pw = Math.min(maxTextW, ctx.measureText(label).width + 26);
      return { label, pw };
    });
    const pillRows = [];
    let curRow = [];
    let curRowW = 0;
    for (const pill of pills) {
      const nextW = curRow.length === 0 ? pill.pw : curRowW + gap + pill.pw;
      if (curRow.length > 0 && nextW > maxTextW) {
        pillRows.push({ items: curRow, width: curRowW });
        curRow = [pill];
        curRowW = pill.pw;
      } else {
        curRow.push(pill);
        curRowW = nextW;
      }
    }
    if (curRow.length > 0) pillRows.push({ items: curRow, width: curRowW });

    const pillsY = bottomY + 12;
    pillRows.forEach((row, rIdx) => {
      let px = tx - row.width / 2;
      const py = pillsY + rIdx * (pillH + rowGap);
      row.items.forEach((pill) => {
        roundRect(px, py, pill.pw, pillH, 15);
        ctx.fillStyle = isLight ? 'rgba(158, 79, 18, 0.11)' : `rgba(${accentRgb}, 0.14)`;
        ctx.fill();
        ctx.strokeStyle = isLight ? 'rgba(158, 79, 18, 0.42)' : `rgba(${accentRgb}, 0.44)`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = inkColor;
        ctx.fillText(pill.label, px + pill.pw / 2, py + 21, pill.pw - 14);
        px += pill.pw + gap;
      });
    });
    bottomY = pillRows.length > 0
      ? pillsY + pillRows.length * pillH + (pillRows.length - 1) * rowGap
      : pillsY;

    // 9. Sender signature & live site watermark (strictly inside y <= 576)
    const watermarkY = Math.min(560, Math.max(bottomY + 26, 550));
    if (fromTxt) {
      const fromY = Math.min(watermarkY - 26, bottomY + 34);
      ctx.fillStyle = accentColor;
      ctx.font = 'italic 700 24px Georgia, serif';
      ctx.fillText(fromTxt, tx, fromY, maxTextW);
    }
    ctx.fillStyle = mutedColor;
    ctx.font = '600 15px Nunito, sans-serif';
    const liveHost = (window.location.host && !/127\.0\.0\.1|localhost/.test(window.location.host))
      ? `${window.location.host}${window.location.pathname.replace(/\/$/, '')}`
      : 'jekvolk.github.io/magicwish-2027';
    ctx.fillText(`MagicWish 2027 · ${liveHost}`, tx, watermarkY, maxTextW);

    c.toBlob((blob) => {
      if (!blob) {
        this.showToast('Не вдалося створити PNG-листівку.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `MagicWish-2027-${themeId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      this.audio.playSfx('ui_chime');
      this.showToast('Святкову листівку MagicWish-2027 збережено!');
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
          if (r2.width === 0 || r2.height === 0) return;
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

    // Scene 4: Pop gift box button AND painted gifts pile under the Christmas tree
    const giftBtn = document.getElementById('btn-pop-gift');
    const giftPileBtn = document.getElementById('prop-gifts-btn');
    const surpriseDlg = document.getElementById('surprise-dialog');
    const surpriseCounter = document.getElementById('surprise-counter');
    const surpriseImg = document.getElementById('surprise-img');
    const surpriseStage = document.getElementById('surprise-stage');
    const surpriseTitle = document.getElementById('surprise-title');
    const surpriseText = document.getElementById('surprise-text');
    const nextSurpriseBtn = document.getElementById('btn-next-surprise');
    const listenSurpriseBtn = document.getElementById('btn-listen-surprise');
    let currentSurpriseGift = SURPRISE_GIFTS[0];

    const showSurpriseCard = (srcEl) => {
      const total = SURPRISE_GIFTS.length;
      const idx = this.giftIndex % total;
      const gift = SURPRISE_GIFTS[idx];
      currentSurpriseGift = gift;
      this.giftIndex += 1;

      const isKids = this.config?.role === 'kids';
      const imgSrc = gift.adultOnly && isKids ? 'assets/layers/prop-gifts-sled.webp' : gift.img;
      const imgAlt = gift.adultOnly && isKids ? 'Санчата зі святковими подарунками' : gift.alt;

      if (surpriseCounter) surpriseCounter.textContent = `Сюрприз ${idx + 1} з ${total}`;
      if (surpriseTitle) surpriseTitle.textContent = gift.title;
      if (surpriseText) surpriseText.textContent = gift.text;
      if (surpriseImg) {
        surpriseImg.src = imgSrc;
        surpriseImg.alt = imgAlt;
        surpriseImg.classList.toggle('is-cutout', gift.kind === 'cutout');
        surpriseImg.classList.toggle('is-banner', gift.kind === 'banner');
      }
      if (surpriseStage) {
        surpriseStage.classList.remove('is-popping');
        void surpriseStage.offsetWidth;
        surpriseStage.classList.add('is-popping');
      }

      if (srcEl) {
        const rect = srcEl.getBoundingClientRect();
        this.vfx.spawnSparkBurst(rect.left + rect.width / 2, rect.top + rect.height * 0.35, '#ffbe2e', 30);
        this.vfx.spawnConfetti(rect.left + rect.width / 2, rect.top + rect.height * 0.3, 48);
      }
      this.vfx.spawnSparkBurst(window.innerWidth * 0.5, window.innerHeight * 0.44, '#ffe194', 36);
      this.vfx.spawnConfetti(window.innerWidth * 0.5, window.innerHeight * 0.42, 64);
      if (giftPileBtn && srcEl !== giftPileBtn) {
        const pr = giftPileBtn.getBoundingClientRect();
        this.vfx.spawnSparkBurst(pr.left + pr.width / 2, pr.top + pr.height * 0.4, '#ffe194', 24);
      }

      if (surpriseDlg) {
        if (!surpriseDlg.open) surpriseDlg.showModal();
      } else {
        this.showToast(gift.text);
      }
      this.audio.playVoiceClip(gift.voiceId, { fallbackText: `${gift.title}. ${gift.text}` });
    };

    const triggerGift = (srcEl) => (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.playSfx('gift_open');
      showSurpriseCard(srcEl);
    };
    if (giftBtn) giftBtn.addEventListener('click', triggerGift(giftBtn));
    if (giftPileBtn) giftPileBtn.addEventListener('click', triggerGift(giftPileBtn));
    if (surpriseDlg) {
      surpriseDlg.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => surpriseDlg.close());
      });
      surpriseDlg.addEventListener('close', () => {
        this.audio.stopVoice();
        this.audio.stopSpeech();
        this.resetVoiceButtons();
      });
    }
    if (listenSurpriseBtn) {
      listenSurpriseBtn.addEventListener('click', async () => {
        this.audio.unlock();
        const g = currentSurpriseGift || SURPRISE_GIFTS[0];
        const ok = await this.audio.playVoiceClip(g.voiceId, { forcePlay: true, fallbackText: `${g.title}. ${g.text}` });
        if (!ok) {
          this.showToast('У цьому браузері немає українського голосу TTS. Живе привітання доступне кнопкою «Озвучка» знизу.');
        }
      });
    }
    if (nextSurpriseBtn) {
      nextSurpriseBtn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('gift_open');
        showSurpriseCard(nextSurpriseBtn);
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
        const isKeyboard = e.detail === 0;
        const xPct = isKeyboard
          ? 14 + Math.random() * 72
          : Math.max(8, Math.min(92, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
        const yPct = isKeyboard
          ? 14 + Math.random() * 72
          : Math.max(8, Math.min(92, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
        const dot = document.createElement('span');
        dot.className = 'tree-bauble';
        dot.style.left = `${xPct}%`;
        dot.style.top = `${yPct}%`;
        dot.style.backgroundColor = ornamentColors[this.treeOrnaments % ornamentColors.length];
        ornamentLayer.appendChild(dot);
        if (ornamentLayer.children.length > 18) ornamentLayer.removeChild(ornamentLayer.firstChild);
        this.treeOrnaments += 1;
        const burstX = isKeyboard ? rect.left + (rect.width * xPct) / 100 : e.clientX;
        const burstY = isKeyboard ? rect.top + (rect.height * yPct) / 100 : e.clientY;
        this.vfx.spawnSparkBurst(burstX, burstY, '#f5b841', 16);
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
            this.awardAchievement('snow_sniper', 'Снайпер сніжок');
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
        this.audio.playVoiceClip('toast', { fallbackText: toastLine });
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
          // Sparkle burst right over the real painted crystal Olivier bowl!
          this.vfx.spawnSparkBurst(
            window.innerWidth * (window.innerWidth <= 768 ? 0.34 : 0.40),
            window.innerHeight * (window.innerWidth <= 768 ? 0.66 : 0.71),
            ing.color,
            16
          );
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
                : 'Олівʼє готове. Смачного Нового року.';
          }
          if (left === 0) {
            this.audio.playSfx('holiday_chimes');
            this.vfx.spawnConfetti(window.innerWidth * 0.40, window.innerHeight * 0.68, 42);
            this.showToast('Сімейне олівʼє готове до столу.');
            this.awardAchievement('chef_olivier', 'Майстер олівʼє');
            this.audio.playVoiceClip('olivier', { fallbackText: 'Олівʼє готове! Смачного Нового року!' });
          }
        });
        olivierWrap.appendChild(b);
      });
    }

    // Scene 5: Candle glow toggle + visible warm evening dim veil + voice feedback
    const candleBtn = document.getElementById('btn-toggle-candles');
    const candleHalos = document.querySelectorAll('.candle-halo');
    const tableScene = document.querySelector('section[data-scene="holiday_table"]');
    if (candleBtn) {
      candleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.candlesLit = !this.candlesLit;
        candleBtn.setAttribute('aria-pressed', this.candlesLit ? 'true' : 'false');
        candleBtn.textContent = this.candlesLit ? 'Приглушити свічки' : 'Запалити свічки';
        candleHalos.forEach((h) => h.classList.toggle('is-dimmed', !this.candlesLit));
        if (tableScene) tableScene.classList.toggle('is-candlelight-dimmed', !this.candlesLit);
        if (this.candlesLit) {
          candleHalos.forEach((h) => {
            const r = h.getBoundingClientRect();
            this.vfx.spawnSparkBurst(r.left + r.width / 2, r.top + r.height / 2, '#ffe08a', 18);
          });
          this.showToast('Свічки знову яскраво сяють!');
          this.audio.playSfx('magic_sparkle');
          this.audio.playVoiceClip('candle_on', { fallbackText: 'Свічки знову яскраво сяють!' });
        } else {
          this.showToast('Свічки приглушено. Час для затишного тосту.');
          this.audio.playSfx('ui_chime');
          this.audio.playVoiceClip('candle_off', { fallbackText: 'Свічки приглушено. Час для затишного тосту.' });
        }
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
        this.audio.stopSpeech();
        this.audio.stopVoice();
        voiceDialog.showModal();
      });
      voiceDialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => voiceDialog.close());
      });
      voiceDialog.addEventListener('close', () => {
        this.stopRecording();
        this.resetVoiceButtons();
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
        revealBtn.setAttribute('aria-expanded', 'true');
        if (finaleScene) finaleScene.classList.add('is-card-open');
        document.body.classList.add('has-finale-card');
        this.vfx.launchSalvo(4);
        if (closeCardBtn) {
          closeCardBtn.focus();
        } else {
          const titleEl = document.getElementById('card-title');
          if (titleEl) {
            titleEl.setAttribute('tabindex', '-1');
            titleEl.focus();
          }
        }
      });
    }
    if (closeCardBtn && cardWrap && coverWrap) {
      closeCardBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        cardWrap.hidden = true;
        coverWrap.hidden = false;
        if (revealBtn) {
          revealBtn.setAttribute('aria-expanded', 'false');
          revealBtn.focus();
        }
        if (finaleScene) finaleScene.classList.remove('is-card-open');
        document.body.classList.remove('has-finale-card');
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !cardWrap.hidden && !document.querySelector('dialog[open]')) {
          closeCardBtn.click();
        }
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

    // Always-available Studio Ukrainian Voice button in bottom dock + Scene 7 cover + card
    const voicePlayBtn = document.getElementById('btn-finale-voice');
    const coverVoiceBtn = document.getElementById('btn-cover-voice-listen');
    const dockVoiceBtn = document.getElementById('btn-dock-voice');
    const triggerVoice = async (btn, forceRole = null) => {
      if (!btn) return;
      const role = forceRole || (this.config && this.config.role) || 'family';
      const lbl = btn.querySelector('span') || btn;
      const origText = lbl.dataset.origLabel || lbl.textContent;
      lbl.dataset.origLabel = origText;
      this.resetVoiceButtons();
      const myGen = this.voiceUiGen;
      const uiState = { btn, lbl, origText, timer: null };
      this.activeVoiceUi = uiState;
      btn.disabled = true;
      lbl.textContent = 'Грає...';
      this._startingVoice = true;
      let ok = false;
      try {
        const playPromise = this.audio.playVoiceGreeting(role, { forcePlay: true });
        this._startingVoice = false;
        ok = await playPromise;
      } catch {
        this._startingVoice = false;
        ok = false;
      }
      if (this.voiceUiGen !== myGen || this.activeVoiceUi !== uiState) return;
      const restore = () => {
        if (this.voiceUiGen === myGen && this.activeVoiceUi === uiState) {
          this.resetVoiceButtons();
        }
      };
      if (!ok) {
        this.showToast('Не вдалося відтворити голосове привітання. Спробуй ще раз.');
        restore();
        return;
      }
      if (this.audio.activeVoice) {
        this.audio.activeVoice.addEventListener('ended', restore, { once: true });
        this.audio.activeVoice.addEventListener('error', restore, { once: true });
        uiState.timer = setTimeout(restore, 24000);
      } else {
        uiState.timer = setTimeout(restore, 2000);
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
    if (dockVoiceBtn) {
      dockVoiceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const curScene = window.__MAGICWISH_APP__?.activeSceneIndex ?? 0;
        triggerVoice(dockVoiceBtn, curScene === 0 ? 'intro' : null);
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
      const cleanNote = sanitizeText(meta.note || '', 320);
      if (cleanNote) {
        this.capsuleNotePreview.textContent = `«${cleanNote}»`;
        this.capsuleNotePreview.hidden = false;
      } else {
        this.capsuleNotePreview.hidden = true;
      }
    }
    if (this.capsuleFulfillBtn) {
      this.capsuleFulfillBtn.textContent = fulfilled ? 'Повернути в очікування' : 'Збулося у 2027!';
    }
    if (this.delBtn) {
      this.delBtn.disabled = false;
    }
  }

  async saveCapsuleNote() {
    const myGen = (this.capsuleGen || 0);
    const note = sanitizeText(this.capsuleNoteInput?.value || '', 320);
    const existing = this.capsuleMeta || (await loadCapsuleMeta()) || {};
    if (myGen !== (this.capsuleGen || 0)) return;
    if (!note && !existing.hasAudio && !this.recBlob) {
      if (this.voiceStatus) this.voiceStatus.textContent = 'Напиши кілька слів або запиши голос для капсули.';
      return;
    }
    const nextMeta = {
      ...existing,
      note,
      hasAudio: Boolean(existing.hasAudio || this.recBlob),
      savedAt: existing.savedAt || Date.now(),
    };
    this.capsuleMeta = nextMeta;
    await saveCapsuleMeta(nextMeta);
    if (myGen !== (this.capsuleGen || 0)) return;
    if (this.capsuleNoteInput) this.capsuleNoteInput.value = note;
    this.renderCapsuleCard(this.capsuleMeta);
    if (this.delBtn) this.delBtn.disabled = false;
    if (this.voiceStatus) this.voiceStatus.textContent = 'Капсулу часу 2027 збережено у цьому браузері!';
    this.audio.playSfx('magic_sparkle');
  }

  async toggleCapsuleFulfilled() {
    const myGen = (this.capsuleGen || 0);
    const existing = this.capsuleMeta || (await loadCapsuleMeta()) || { savedAt: Date.now() };
    if (myGen !== (this.capsuleGen || 0)) return;
    const next = !existing.fulfilled;
    const nextMeta = {
      ...existing,
      fulfilled: next,
      fulfilledAt: next ? Date.now() : null,
    };
    this.capsuleMeta = nextMeta;
    await saveCapsuleMeta(nextMeta);
    if (myGen !== (this.capsuleGen || 0)) return;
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
    const t = this.recBlob.type || '';
    const ext = t.includes('mp4') ? 'm4a' : t.includes('ogg') ? 'ogg' : 'webm';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(this.recBlob);
    a.download = `MagicWish_2027_capsule.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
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
    if (this.startingRec) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.voiceStatus.textContent = 'Цей браузер не підтримує мікрофон, але ти можеш зберегти нотатку в капсулу нижче!';
      return;
    }
    this.startingRec = true;
    this.recBtn.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const dlg = document.getElementById('voice-dialog');
      if (dlg && !dlg.open) {
        stream.getTracks().forEach((tr) => tr.stop());
        this.startingRec = false;
        this.recBtn.disabled = false;
        return;
      }
      this.recStream = stream;
      const chunks = [];
      const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'];
      const pickedMime = (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported)
        ? candidates.find((m) => MediaRecorder.isTypeSupported(m))
        : '';
      const mr = pickedMime ? new MediaRecorder(this.recStream, { mimeType: pickedMime }) : new MediaRecorder(this.recStream);
      this.mediaRecorder = mr;
      const myCapsuleGen = (this.capsuleGen = this.capsuleGen || 0);
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onerror = () => {
        if (this.maxRecTimer) {
          clearTimeout(this.maxRecTimer);
          this.maxRecTimer = null;
        }
        this.stopStream();
        this.recBtn.disabled = false;
        this.stopBtn.disabled = true;
        this.voiceStatus.textContent = 'Сталася помилка запису. Спробуй ще раз.';
      };
      mr.onstop = async () => {
        const mime = mr.mimeType || pickedMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mime });
        const dur = Math.max(1, Math.round((Date.now() - this.recStartAt) / 1000));
        this.stopStream();
        this.drawIdleWave();
        if ((this.capsuleGen || 0) !== myCapsuleGen) return;
        const saved = await saveVoiceWish(blob, dur);
        if ((this.capsuleGen || 0) !== myCapsuleGen) return;
        this.recBlob = blob;
        if (this.recAudioUrl) URL.revokeObjectURL(this.recAudioUrl);
        this.recAudioUrl = URL.createObjectURL(blob);
        this.playBtn.disabled = false;
        if (this.dlBtn) this.dlBtn.disabled = false;
        this.delBtn.disabled = false;
        if (saved === true) {
          const note = sanitizeText(this.capsuleNoteInput?.value || '', 320);
          this.capsuleMeta = {
            ...(this.capsuleMeta || {}),
            hasAudio: true,
            durationSec: dur,
            note: note || sanitizeText(this.capsuleMeta?.note || '', 320),
            savedAt: Date.now(),
            fulfilled: false,
            fulfilledAt: null,
          };
          await saveCapsuleMeta(this.capsuleMeta);
          if ((this.capsuleGen || 0) !== myCapsuleGen) return;
          this.renderCapsuleCard(this.capsuleMeta);
          this.voiceStatus.textContent = `Капсулу часу 2027 збережено (${dur} с)! Відкриєш наступного року.`;
        } else {
          this.voiceStatus.textContent = 'Запис не вдалося зберегти у браузері. Натисни «Завантажити», щоб зберегти файл на пристрій.';
        }
      };
      this.recStartAt = Date.now();
      mr.start();
      this.stopBtn.disabled = false;
      this.voiceStatus.textContent = 'Йде запис... Говори своє бажання на 2027 рік.';
      this.startVisualizer();
      if (this.maxRecTimer) clearTimeout(this.maxRecTimer);
      this.maxRecTimer = setTimeout(() => this.stopRecording(), 120000);
    } catch {
      this.stopStream();
      this.recBtn.disabled = false;
      this.voiceStatus.textContent = 'Не вдалося отримати доступ до мікрофона. Перевір дозвіл або напиши нотатку нижче.';
    } finally {
      this.startingRec = false;
    }
  }

  startVisualizer() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !this.recStream) return;
    if (this.recAudioCtx) {
      this.recAudioCtx.close().catch(() => {});
      this.recAudioCtx = null;
    }
    const ac = new AudioCtx();
    this.recAudioCtx = ac;
    const src = ac.createMediaStreamSource(this.recStream);
    this.recAnalyser = ac.createAnalyser();
    this.recAnalyser.fftSize = 128;
    src.connect(this.recAnalyser);
    const data = new Uint8Array(this.recAnalyser.frequencyBinCount);
    const draw = () => {
      if (!this.recAnalyser) return;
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
    if (this.maxRecTimer) {
      clearTimeout(this.maxRecTimer);
      this.maxRecTimer = null;
    }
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
    if (this.recAudioCtx) {
      this.recAudioCtx.close().catch(() => {});
      this.recAudioCtx = null;
    }
    if (this.recStream) {
      this.recStream.getTracks().forEach((tr) => tr.stop());
      this.recStream = null;
    }
  }

  async restoreVoiceWish() {
    const myGen = (this.capsuleGen || 0);
    const [saved, meta] = await Promise.all([loadVoiceWish(), loadCapsuleMeta()]);
    if (myGen !== (this.capsuleGen || 0)) return;
    const hasValidBlob = saved && saved.blob instanceof Blob;
    if (hasValidBlob) {
      this.recBlob = saved.blob;
      if (this.recAudioUrl) URL.revokeObjectURL(this.recAudioUrl);
      this.recAudioUrl = URL.createObjectURL(saved.blob);
      if (this.playBtn) this.playBtn.disabled = false;
      if (this.dlBtn) this.dlBtn.disabled = false;
      if (this.delBtn) this.delBtn.disabled = false;
    }
    this.capsuleMeta = meta || (hasValidBlob ? { hasAudio: true, durationSec: saved.durationSec || 1, savedAt: saved.savedAt || Date.now() } : null);
    const cleanNote = sanitizeText(this.capsuleMeta?.note || '', 320);
    if (this.capsuleMeta && this.capsuleMeta.note !== cleanNote) {
      this.capsuleMeta = { ...this.capsuleMeta, note: cleanNote };
    }
    if (cleanNote && this.capsuleNoteInput && !this.capsuleNoteInput.value) {
      this.capsuleNoteInput.value = cleanNote;
    }
    if ((hasValidBlob || cleanNote) && this.delBtn) {
      this.delBtn.disabled = false;
    }
    this.renderCapsuleCard(this.capsuleMeta);
    if (this.voiceStatus && this.capsuleMeta) {
      this.voiceStatus.textContent = this.capsuleMeta.fulfilled
        ? 'Твоє бажання з капсули 2027 вже позначено як здійснене!'
        : hasValidBlob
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
    const audio = new Audio(this.recAudioUrl);
    this.playingAudio = audio;
    audio.onended = () => {
      if (this.playingAudio === audio) this.playingAudio = null;
      this.voiceStatus.textContent = 'Капсула часу збережена у цьому браузері.';
    };
    audio.onerror = () => {
      if (this.playingAudio === audio) this.playingAudio = null;
      this.voiceStatus.textContent = 'Не вдалося відтворити запис.';
    };
    audio.play().then(() => {
      this.voiceStatus.textContent = 'Відтворюється твоя капсула часу 2027.';
    }).catch(() => {
      this.voiceStatus.textContent = 'Не вдалося відтворити запис.';
    });
  }

  async removeRecording() {
    this.stopRecording();
    if (this.playingAudio) {
      this.playingAudio.pause();
      this.playingAudio = null;
    }
    this.capsuleGen = (this.capsuleGen || 0) + 1;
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
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      smsLink.href = `sms:${isIos ? '?&' : '?'}body=${encodeURIComponent(`${shareText}: ${shareUrl}`)}`;
    }
  }
}
