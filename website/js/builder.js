/**
 * MagicWish 2027: Greeting Builder dialog controller.
 * Generates live personalized links with Copy / Preview / Telegram / SMS share actions.
 */

import {
  ALLOWED_ROLES,
  ALLOWED_WISHES,
  ALLOWED_INTERACT,
  ALLOWED_THEMES,
  buildShareUrl,
  formatTemplate,
  sanitizeText,
} from './presets.js';

const ROLE_HINTS = {
  family: 'Тепло і затишок',
  grandparents: 'Великий шрифт',
  kids: 'Макс. ігор',
  dev: 'Без нарад',
  gamer: '240 FPS і лут',
  couples: 'Для двох',
  love: 'Зустріч року',
};

const WISH_SHORT = {
  peace: 'Мир',
  health: 'Здоровʼя',
  money: 'Достаток',
  love: 'Кохання',
  career: 'Успіх',
  travel: 'Подорожі',
};
import { saveDraft } from './storage.js';
import { PhotoEditor } from './photo-editor.js';

export class GreetingBuilder {
  constructor({ dialogEl, presetsData, initialConfig, onPreview, onPhotoChange, audio }) {
    this.dialog = dialogEl;
    this.presetsData = presetsData;
    this.onPreview = onPreview;
    this.onPhotoChange = onPhotoChange;
    this.audio = audio;

    this.state = {
      to: initialConfig.to || '',
      from: initialConfig.from || '',
      partner: initialConfig.partner || '',
      role: initialConfig.role || 'family',
      wishes: [...(initialConfig.wishes || ['peace', 'health', 'money', 'love'])],
      interact: initialConfig.interact || 'balanced',
      sound: initialConfig.sound || 'on',
      theme: initialConfig.themeId || 'midnight-gold',
      msg: initialConfig.msg || '',
      autoplay: initialConfig.autoplay || 'off',
    };

    this.draftTimer = null;
    this.copyTimer = null;
    this.wishHintTimer = null;
    this.bindElements();
    this.syncToInputs();
    this.updateLink({ save: false });
  }

  bindElements() {
    this.form = this.dialog.querySelector('#builder-form');
    this.toInput = this.dialog.querySelector('#b-to');
    this.fromInput = this.dialog.querySelector('#b-from');
    this.partnerInput = this.dialog.querySelector('#b-partner');
    this.partnerWrap = this.dialog.querySelector('#b-partner-wrap');
    this.roleSelect = this.dialog.querySelector('#b-role');
    this.roleCardsWrap = this.dialog.querySelector('#b-role-cards');
    this.themeSelect = this.dialog.querySelector('#b-theme');
    this.themeSwatchesWrap = this.dialog.querySelector('#b-theme-swatches');
    this.livePreview = this.dialog.querySelector('#b-live-preview');
    this.lpBadge = this.dialog.querySelector('#blp-badge');
    this.lpThemeName = this.dialog.querySelector('#blp-theme-name');
    this.lpTitle = this.dialog.querySelector('#blp-title');
    this.lpDesc = this.dialog.querySelector('#blp-desc');
    this.lpWishes = this.dialog.querySelector('#blp-wishes');
    this.interactSelect = this.dialog.querySelector('#b-interact');
    this.soundCheckbox = this.dialog.querySelector('#b-sound');
    this.autoplayCheckbox = this.dialog.querySelector('#b-autoplay');
    this.msgInput = this.dialog.querySelector('#b-msg');
    this.wishesWrap = this.dialog.querySelector('#b-wishes');
    this.urlPreview = this.dialog.querySelector('#b-share-url');
    this.copyBtn = this.dialog.querySelector('#b-copy-btn');
    this.copyStatus = this.dialog.querySelector('#b-copy-status');
    this.previewBtn = this.dialog.querySelector('#b-preview-btn');
    this.tgBtn = this.dialog.querySelector('#b-tg-share');
    this.smsBtn = this.dialog.querySelector('#b-sms-share');
    this.photoMount = this.dialog.querySelector('#b-photo-editor');

    // Populate visual Role Preview Cards + hidden select for sync
    this.roleSelect.textContent = '';
    this.roleCardBtns = new Map();
    if (this.roleCardsWrap) this.roleCardsWrap.textContent = '';
    ALLOWED_ROLES.forEach((id) => {
      const p = this.presetsData.presets[id];
      if (!p) return;
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = p.label;
      this.roleSelect.appendChild(opt);

      if (this.roleCardsWrap) {
        const th = this.presetsData.themes[p.default_theme] || this.presetsData.themes['midnight-gold'];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'role-card';
        btn.dataset.role = id;
        btn.setAttribute('aria-pressed', id === this.state.role ? 'true' : 'false');
        const dot = document.createElement('span');
        dot.className = 'role-card-dot';
        dot.style.background = `linear-gradient(90deg, ${th?.accent || '#f2b95c'}, ${th?.highlight || '#e0913a'})`;
        const title = document.createElement('span');
        title.className = 'role-card-title';
        title.textContent = p.label;
        const hint = document.createElement('span');
        hint.className = 'role-card-hint';
        hint.textContent = ROLE_HINTS[id] || '';
        btn.appendChild(dot);
        btn.appendChild(title);
        btn.appendChild(hint);
        btn.addEventListener('click', () => {
          this.roleSelect.value = id;
          this.roleSelect.dispatchEvent(new Event('change'));
        });
        this.roleCardsWrap.appendChild(btn);
        this.roleCardBtns.set(id, btn);
      }
    });

    // Populate visual Theme Swatch Pills + hidden select for sync
    this.themeSelect.textContent = '';
    this.themeSwatchBtns = new Map();
    if (this.themeSwatchesWrap) this.themeSwatchesWrap.textContent = '';
    ALLOWED_THEMES.forEach((id) => {
      const t = this.presetsData.themes[id];
      if (!t) return;
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = t.label;
      this.themeSelect.appendChild(opt);

      if (this.themeSwatchesWrap) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'theme-swatch';
        btn.dataset.theme = id;
        btn.setAttribute('aria-pressed', id === this.state.theme ? 'true' : 'false');
        const dot = document.createElement('span');
        dot.className = 'theme-swatch-dot';
        dot.style.background = `linear-gradient(135deg, ${t.bg_canvas} 35%, ${t.accent} 100%)`;
        const lbl = document.createElement('span');
        lbl.textContent = t.label;
        btn.appendChild(dot);
        btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          this.themeSelect.value = id;
          this.themeSelect.dispatchEvent(new Event('change'));
        });
        this.themeSwatchesWrap.appendChild(btn);
        this.themeSwatchBtns.set(id, btn);
      }
    });

    this.interactSelect.textContent = '';
    ALLOWED_INTERACT.forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = this.presetsData.ui_labels.interact_options[id] || id;
      this.interactSelect.appendChild(opt);
    });

    // Wish checkboxes
    this.wishesWrap.textContent = '';
    this.wishBoxes = new Map();
    ALLOWED_WISHES.forEach((id) => {
      const wb = this.presetsData.wish_blocks[id];
      if (!wb) return;
      const label = document.createElement('label');
      label.className = 'check-option';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = id;
      cb.addEventListener('change', () => {
        this.readFromInputs();
        this.updateLink();
      });
      const span = document.createElement('span');
      span.textContent = wb.title;
      label.appendChild(cb);
      label.appendChild(span);
      this.wishesWrap.appendChild(label);
      this.wishBoxes.set(id, cb);
    });
    if (this.wishesWrap.parentNode) {
      this.wishHint = document.createElement('p');
      this.wishHint.className = 'field-hint';
      this.wishHint.setAttribute('role', 'status');
      this.wishHint.setAttribute('aria-live', 'polite');
      this.wishHint.hidden = true;
      this.wishesWrap.parentNode.insertBefore(this.wishHint, this.wishesWrap.nextSibling);
    }

    // Input listeners
    [
      this.toInput,
      this.fromInput,
      this.partnerInput,
      this.msgInput,
    ].forEach((el) => {
      el.addEventListener('input', () => {
        this.readFromInputs();
        this.updateLink();
      });
    });

    this.roleSelect.addEventListener('change', () => {
      const nextRole = this.roleSelect.value;
      const preset = this.presetsData.presets[nextRole];
      this.readFromInputs();
      if (preset) {
        this.state.theme = preset.default_theme || this.state.theme;
        this.state.interact = preset.interact || this.state.interact;
        this.state.wishes = [...(preset.default_wishes || this.state.wishes)];
        this.syncToInputs();
      }
      this.updateLink();
    });

    [this.themeSelect, this.interactSelect, this.soundCheckbox, this.autoplayCheckbox].forEach((el) => {
      el.addEventListener('change', () => {
        this.readFromInputs();
        this.updateLink();
      });
    });

    this.copyBtn.addEventListener('click', () => this.copyLink());
    this.previewBtn.addEventListener('click', () => {
      this.readFromInputs();
      if (this.draftTimer) {
        clearTimeout(this.draftTimer);
        this.draftTimer = null;
      }
      saveDraft(this.state);
      if (this.audio) this.audio.playSfx('ui_chime');
      const nextUrl = buildShareUrl(this.state);
      try {
        window.history.replaceState({}, '', nextUrl);
      } catch { /* ignore */ }
      this.dialog.close();
      if (typeof this.onPreview === 'function') this.onPreview(this.state);
    });

    // Close button inside dialog
    this.dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => this.dialog.close());
    });

    // Local photo editor
    if (this.photoMount) {
      this.photoEditor = new PhotoEditor(this.photoMount, (payload) => {
        if (typeof this.onPhotoChange === 'function') this.onPhotoChange(payload);
      });
    }
  }

  syncToInputs() {
    this.toInput.value = this.state.to;
    this.fromInput.value = this.state.from;
    this.partnerInput.value = this.state.partner;
    this.roleSelect.value = this.state.role;
    this.themeSelect.value = this.state.theme;
    this.interactSelect.value = this.state.interact;
    this.soundCheckbox.checked = this.state.sound !== 'off';
    this.autoplayCheckbox.checked = this.state.autoplay === 'on';
    this.msgInput.value = this.state.msg;
    this.partnerWrap.hidden = this.state.role !== 'couples';
    this.wishBoxes.forEach((cb, id) => {
      cb.checked = this.state.wishes.includes(id);
    });
    this.roleCardBtns?.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', id === this.state.role ? 'true' : 'false');
    });
    this.themeSwatchBtns?.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', id === this.state.theme ? 'true' : 'false');
    });
  }

  readFromInputs() {
    this.state.to = sanitizeText(this.toInput.value, 60);
    this.state.from = sanitizeText(this.fromInput.value, 60);
    this.state.partner = sanitizeText(this.partnerInput.value, 60);
    this.state.role = ALLOWED_ROLES.includes(this.roleSelect.value) ? this.roleSelect.value : 'family';
    this.state.theme = ALLOWED_THEMES.includes(this.themeSelect.value) ? this.themeSelect.value : 'midnight-gold';
    this.state.interact = ALLOWED_INTERACT.includes(this.interactSelect.value) ? this.interactSelect.value : 'balanced';
    this.state.sound = this.soundCheckbox.checked ? 'on' : 'off';
    this.state.autoplay = this.autoplayCheckbox.checked ? 'on' : 'off';
    this.state.msg = sanitizeText(this.msgInput.value, 360);
    const chosen = [];
    this.wishBoxes.forEach((cb, id) => {
      if (cb.checked) chosen.push(id);
    });
    this.state.wishes = chosen.length > 0 ? chosen : ['peace'];
    if (chosen.length === 0) {
      if (this.wishBoxes.get('peace')) this.wishBoxes.get('peace').checked = true;
      if (this.wishHint) {
        this.wishHint.textContent = 'Потрібно залишити хоча б одне побажання — обрано «Мир».';
        this.wishHint.hidden = false;
        if (this.wishHintTimer) clearTimeout(this.wishHintTimer);
        this.wishHintTimer = setTimeout(() => {
          this.wishHintTimer = null;
          if (this.wishHint) {
            this.wishHint.hidden = true;
            this.wishHint.textContent = '';
          }
        }, 3000);
      }
    } else if (this.wishHint && !this.wishHint.hidden) {
      if (this.wishHintTimer) {
        clearTimeout(this.wishHintTimer);
        this.wishHintTimer = null;
      }
      this.wishHint.hidden = true;
      this.wishHint.textContent = '';
    }
    if (this.state.role !== 'couples') {
      this.state.partner = '';
      if (this.partnerInput) this.partnerInput.value = '';
    }
    this.partnerWrap.hidden = this.state.role !== 'couples';
    this.roleCardBtns?.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', id === this.state.role ? 'true' : 'false');
    });
    this.themeSwatchBtns?.forEach((btn, id) => {
      btn.setAttribute('aria-pressed', id === this.state.theme ? 'true' : 'false');
    });
  }

  updateLivePreview() {
    if (!this.livePreview) return;
    const preset = this.presetsData.presets[this.state.role] || this.presetsData.presets.family;
    const theme = this.presetsData.themes[this.state.theme] || this.presetsData.themes['midnight-gold'];
    const isLight = this.state.theme === 'frost-day';

    this.livePreview.style.background = isLight
      ? `linear-gradient(135deg, ${theme.bg_surface} 0%, ${theme.secondary} 100%)`
      : `linear-gradient(135deg, ${theme.bg_canvas} 0%, ${theme.secondary} 100%)`;
    this.livePreview.style.borderColor = theme.accent;
    this.livePreview.style.color = isLight ? '#162e45' : '#f6ebda';

    if (this.lpBadge) {
      this.lpBadge.textContent = preset.label;
      this.lpBadge.style.color = isLight ? '#8a4a10' : '#ffe3a3';
      this.lpBadge.style.borderColor = theme.accent;
      this.lpBadge.style.background = isLight ? 'rgba(212, 130, 42, 0.16)' : 'rgba(255, 220, 148, 0.18)';
    }
    if (this.lpThemeName) this.lpThemeName.textContent = theme.label;
    if (this.lpTitle) {
      this.lpTitle.textContent = formatTemplate(
        preset.greeting_title,
        { to: this.state.to, partner: this.state.partner },
        preset.greeting_fallback
      );
    }
    if (this.lpDesc) {
      this.lpDesc.textContent = this.state.msg || preset.greeting_body || '';
    }
    if (this.lpWishes) {
      this.lpWishes.textContent = '';
      (this.state.wishes || []).slice(0, 4).forEach((wid) => {
        const wb = this.presetsData.wish_blocks[wid];
        if (!wb) return;
        const chip = document.createElement('span');
        chip.className = 'blp-wish-pill';
        chip.textContent = WISH_SHORT[wid] || wb.title;
        if (isLight) {
          chip.style.background = 'rgba(22, 46, 69, 0.08)';
          chip.style.borderColor = 'rgba(22, 46, 69, 0.18)';
        }
        this.lpWishes.appendChild(chip);
      });
    }
  }

  scheduleSaveDraft() {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      saveDraft(this.state);
    }, 300);
  }

  updateLink({ save = true } = {}) {
    this.updateLivePreview();
    const url = buildShareUrl(this.state);
    this.urlPreview.value = url;
    const greetingText = this.state.to
      ? `Світле новорічне привітання 2027 для ${this.state.to}`
      : 'Світле новорічне привітання MagicWish 2027';
    if (this.tgBtn) {
      this.tgBtn.href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(greetingText)}`;
    }
    if (this.smsBtn) {
      const isIos = /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
      const sep = isIos ? '?&body=' : '?body=';
      this.smsBtn.href = `sms:${sep}${encodeURIComponent(`${greetingText}: ${url}`)}`;
    }
    if (save) this.scheduleSaveDraft();
  }

  async copyLink() {
    const url = this.urlPreview.value;
    try {
      await navigator.clipboard.writeText(url);
      this.copyStatus.textContent = this.presetsData.ui_labels.builder_copied_msg || 'Посилання скопійовано.';
    } catch {
      const parentDetails = this.urlPreview.closest('details');
      if (parentDetails) parentDetails.open = true;
      this.urlPreview.select();
      this.copyStatus.textContent = 'Виділено посилання. Скопіюй його вручну.';
    }
    if (this.audio) this.audio.playSfx('holiday_chimes');
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => {
      this.copyTimer = null;
      if (this.copyStatus) this.copyStatus.textContent = '';
    }, 3200);
  }

  open(currentConfig = null) {
    if (currentConfig) {
      this.state = {
        ...this.state,
        to: currentConfig.to || '',
        from: currentConfig.from || '',
        partner: currentConfig.partner || '',
        role: currentConfig.role || 'family',
        theme: currentConfig.themeId || this.state.theme,
        interact: currentConfig.interact || this.state.interact,
        sound: currentConfig.sound || 'on',
        autoplay: currentConfig.autoplay || 'off',
        wishes: [...(currentConfig.wishes || this.state.wishes)],
        msg: currentConfig.msg || '',
      };
      this.syncToInputs();
      this.updateLink({ save: false });
    }
    if (typeof this.dialog.showModal === 'function') {
      this.dialog.showModal();
    } else {
      this.dialog.setAttribute('open', '');
    }
  }
}
