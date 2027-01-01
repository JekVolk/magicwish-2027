/**
 * MagicWish 2027: Local personal photo uploader, crop/zoom, mask & chroma remover.
 * Zero server uploads: processed strictly in-memory on Canvas 2D and saved in IndexedDB.
 */

import { savePersonalPhoto, loadPersonalPhoto, deletePersonalPhoto } from './storage.js';

export const PHOTO_FRAMES = [
  { id: 'bauble', label: 'Куля' },
  { id: 'wreath', label: 'Вінок' },
  { id: 'arch', label: 'Арка' },
  { id: 'circle', label: 'Коло' },
];

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export class PhotoEditor {
  constructor(rootEl, onChange) {
    this.root = rootEl;
    this.onChange = onChange;
    this.sourceImg = null;
    this.uploadGen = 0;
    this.offscreen = null;
    this.renderRaf = null;
    this.persistTimer = null;
    this.state = {
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      frame: 'bauble',
      chromaMode: 'none', // none | green | blue | white
      chromaTolerance: 55,
      dataUrl: '',
    };
    this.buildUi();
    this.restore();
  }

  buildUi() {
    this.root.textContent = '';

    const wrap = document.createElement('div');
    wrap.className = 'photo-editor';

    const previewCol = document.createElement('div');
    previewCol.className = 'photo-preview-col';

    this.canvas = document.createElement('canvas');
    this.canvas.width = 320;
    this.canvas.height = 320;
    this.canvas.className = 'photo-preview-canvas';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Попередній перегляд фото для листівки');
    previewCol.appendChild(this.canvas);

    this.statusEl = document.createElement('p');
    this.statusEl.className = 'field-hint';
    this.statusEl.textContent = 'Фото зберігається локально на цьому пристрої.';
    previewCol.appendChild(this.statusEl);

    const ctrlCol = document.createElement('div');
    ctrlCol.className = 'photo-ctrl-col';

    // File input
    const fileLabel = document.createElement('label');
    fileLabel.className = 'file-trigger-btn';
    fileLabel.textContent = 'Обрати фото';
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = 'image/jpeg,image/png,image/webp,image/gif';
    this.fileInput.className = 'sr-only';
    this.fileInput.addEventListener('change', (e) => this.handleFile(e));
    fileLabel.appendChild(this.fileInput);

    const btnRow = document.createElement('div');
    btnRow.className = 'photo-btn-row';
    btnRow.appendChild(fileLabel);

    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'btn-secondary btn-compact';
    this.clearBtn.textContent = 'Прибрати фото';
    this.clearBtn.hidden = true;
    this.clearBtn.addEventListener('click', () => this.clearPhoto());
    btnRow.appendChild(this.clearBtn);
    ctrlCol.appendChild(btnRow);

    // Progressive disclosure: hide frame/sliders until a photo is actually chosen
    this.tuneControls = document.createElement('div');
    this.tuneControls.className = 'photo-tune-controls';
    this.tuneControls.hidden = true;

    // Frame selector (segmented)
    const frameGroup = document.createElement('div');
    frameGroup.className = 'field-group';
    frameGroup.setAttribute('role', 'group');
    frameGroup.setAttribute('aria-labelledby', 'mw-frame-label');
    const frameLabel = document.createElement('span');
    frameLabel.id = 'mw-frame-label';
    frameLabel.className = 'field-label';
    frameLabel.textContent = 'Форма рамки';
    frameGroup.appendChild(frameLabel);
    const frameSelect = document.createElement('div');
    frameSelect.className = 'segmented-row';
    this.frameBtns = PHOTO_FRAMES.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn';
      b.textContent = f.label;
      b.dataset.frame = f.id;
      b.setAttribute('aria-pressed', f.id === this.state.frame ? 'true' : 'false');
      b.addEventListener('click', () => {
        this.state.frame = f.id;
        this.updateFrameButtons();
        this.render();
        this.persist();
      });
      frameSelect.appendChild(b);
      return b;
    });
    frameGroup.appendChild(frameSelect);
    this.tuneControls.appendChild(frameGroup);

    // Zoom slider
    this.zoomInput = this.createSlider(this.tuneControls, 'Масштаб', 1, 2.5, 0.05, 1, (v) => {
      this.state.zoom = v;
      this.updatePanBounds();
      this.render();
      this.persist();
    });

    // Horizontal & vertical pan sliders
    this.offsetXInput = this.createSlider(this.tuneControls, 'Зсув X', -80, 80, 2, 0, (v) => {
      this.state.offsetX = v;
      this.render();
      this.persist();
    });

    this.offsetYInput = this.createSlider(this.tuneControls, 'Зсув Y', -80, 80, 2, 0, (v) => {
      this.state.offsetY = v;
      this.render();
      this.persist();
    });

    // Chroma background removal
    const chromaGroup = document.createElement('div');
    chromaGroup.className = 'field-group';
    const chromaLbl = document.createElement('label');
    chromaLbl.htmlFor = 'mw-chroma-mode';
    chromaLbl.textContent = 'Прибрати однотонний фон';
    this.chromaSelect = document.createElement('select');
    this.chromaSelect.id = 'mw-chroma-mode';
    this.chromaSelect.className = 'text-input';
    [
      { value: 'none', label: 'Без змін' },
      { value: 'white', label: 'Світлий фон' },
      { value: 'green', label: 'Зелений фон' },
      { value: 'blue', label: 'Синій фон' },
    ].forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      this.chromaSelect.appendChild(o);
    });
    this.chromaSelect.addEventListener('change', () => {
      this.state.chromaMode = this.chromaSelect.value;
      this.render();
      this.persist();
    });
    chromaGroup.appendChild(chromaLbl);
    chromaGroup.appendChild(this.chromaSelect);
    this.tuneControls.appendChild(chromaGroup);

    this.toleranceInput = this.createSlider(this.tuneControls, 'Чутливість фону', 15, 110, 5, 55, (v) => {
      this.state.chromaTolerance = v;
      this.render();
      this.persist();
    });

    ctrlCol.appendChild(this.tuneControls);

    wrap.appendChild(previewCol);
    wrap.appendChild(ctrlCol);
    this.root.appendChild(wrap);
    this.renderPlaceholder();
  }

  createSlider(parent, labelText, min, max, step, value, onInput) {
    const g = document.createElement('div');
    g.className = 'field-group';
    const uid = `mw-slider-${Math.random().toString(36).slice(2, 8)}`;
    const lbl = document.createElement('label');
    lbl.htmlFor = uid;
    lbl.textContent = labelText;
    const input = document.createElement('input');
    input.id = uid;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.className = 'range-input';
    input.addEventListener('input', () => onInput(Number(input.value)));
    g.appendChild(lbl);
    g.appendChild(input);
    parent.appendChild(g);
    return input;
  }

  updateFrameButtons() {
    this.frameBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.frame === this.state.frame ? 'true' : 'false');
    });
  }

  updatePanBounds() {
    if (!this.sourceImg || !this.offsetXInput || !this.offsetYInput) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const img = this.sourceImg;
    const baseScale = Math.max(w / img.width, h / img.height) * this.state.zoom;
    const dw = img.width * baseScale;
    const dh = img.height * baseScale;
    const maxX = Math.max(0, Math.floor((dw - w) / 2));
    const maxY = Math.max(0, Math.floor((dh - h) / 2));

    this.offsetXInput.min = String(-maxX);
    this.offsetXInput.max = String(maxX);
    this.offsetXInput.disabled = maxX === 0;
    this.state.offsetX = Math.max(-maxX, Math.min(maxX, this.state.offsetX));
    this.offsetXInput.value = String(this.state.offsetX);

    this.offsetYInput.min = String(-maxY);
    this.offsetYInput.max = String(maxY);
    this.offsetYInput.disabled = maxY === 0;
    this.state.offsetY = Math.max(-maxY, Math.min(maxY, this.state.offsetY));
    this.offsetYInput.value = String(this.state.offsetY);
  }

  ensureOffscreen(w, h) {
    if (!this.offscreen) this.offscreen = document.createElement('canvas');
    if (this.offscreen.width !== w) this.offscreen.width = w;
    if (this.offscreen.height !== h) this.offscreen.height = h;
    return this.offscreen;
  }

  async restore() {
    const gen = this.uploadGen;
    const saved = await loadPersonalPhoto();
    if (gen !== this.uploadGen) return;
    if (!saved || !saved.rawDataUrl) return;
    this.state = {
      ...this.state,
      zoom: saved.zoom || 1,
      offsetX: saved.offsetX || 0,
      offsetY: saved.offsetY || 0,
      frame: saved.frame || 'bauble',
      chromaMode: saved.chromaMode || 'none',
      chromaTolerance: saved.chromaTolerance || 55,
      dataUrl: saved.dataUrl || '',
    };
    this.zoomInput.value = String(this.state.zoom);
    this.offsetXInput.value = String(this.state.offsetX);
    this.offsetYInput.value = String(this.state.offsetY);
    this.chromaSelect.value = this.state.chromaMode;
    this.toleranceInput.value = String(this.state.chromaTolerance);
    this.updateFrameButtons();

    const img = new Image();
    img.onload = () => {
      if (gen !== this.uploadGen) return;
      if (!(img.width > 0 && img.height > 0)) {
        this.statusEl.textContent = 'Не вдалося відновити збережене фото.';
        return;
      }
      this.sourceImg = img;
      this.rawDataUrl = saved.rawDataUrl;
      this.updatePanBounds();
      this.clearBtn.hidden = false;
      this.tuneControls.hidden = false;
      this.statusEl.textContent = 'Фото відновлено з локальної памʼяті браузера.';
      this.renderNow();
      if (typeof this.onChange === 'function') this.onChange({ ...this.state });
    };
    img.onerror = () => {
      if (gen !== this.uploadGen) return;
      this.statusEl.textContent = 'Не вдалося відновити збережене фото.';
    };
    img.src = saved.rawDataUrl;
  }

  handleFile(e) {
    const file = e.target.files?.[0];
    this.fileInput.value = '';
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      this.statusEl.textContent = 'Будь ласка, обери зображення у форматі JPEG, PNG, WebP або GIF.';
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      this.statusEl.textContent = 'Будь ласка, обери фото менше 6 МБ.';
      return;
    }
    const gen = (this.uploadGen = (this.uploadGen || 0) + 1);
    const reader = new FileReader();
    reader.onerror = () => {
      if (gen !== this.uploadGen) return;
      this.statusEl.textContent = 'Не вдалося прочитати файл зображення. Спробуй інше фото.';
    };
    reader.onload = () => {
      if (gen !== this.uploadGen) return;
      const url = String(reader.result || '');
      const img = new Image();
      img.onerror = () => {
        if (gen !== this.uploadGen) return;
        this.statusEl.textContent = 'Не вдалося завантажити зображення. Можливо, файл пошкоджений.';
      };
      img.onload = () => {
        if (gen !== this.uploadGen) return;
        if (!(img.width > 0 && img.height > 0)) {
          this.statusEl.textContent = 'Некоректний розмір зображення. Обери інше фото.';
          return;
        }
        // Resize max dimension to 720px so IndexedDB stays nimble
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const tw = Math.max(1, Math.round(img.width * scale));
        const th = Math.max(1, Math.round(img.height * scale));
        const tmp = this.ensureOffscreen(tw, th);
        const tctx = tmp.getContext('2d');
        if (!tctx) {
          this.statusEl.textContent = 'Не вдалося підготувати полотно для обробки фото.';
          return;
        }
        tctx.clearRect(0, 0, tw, th);
        tctx.drawImage(img, 0, 0, tw, th);

        let isOpaque = file.type === 'image/jpeg';
        if (!isOpaque) {
          try {
            const pixels = tctx.getImageData(0, 0, tw, th).data;
            isOpaque = true;
            for (let i = 3; i < pixels.length; i += 4) {
              if (pixels[i] < 250) {
                isOpaque = false;
                break;
              }
            }
          } catch {
            isOpaque = false;
          }
        }
        const encoded = isOpaque
          ? tmp.toDataURL('image/jpeg', 0.85)
          : tmp.toDataURL('image/png');

        const resized = new Image();
        resized.onerror = () => {
          if (gen !== this.uploadGen) return;
          this.statusEl.textContent = 'Не вдалося обробити зображення. Спробуй інше фото.';
        };
        resized.onload = () => {
          if (gen !== this.uploadGen) return;
          this.rawDataUrl = encoded;
          this.sourceImg = resized;
          this.state.zoom = 1;
          this.state.offsetX = 0;
          this.state.offsetY = 0;
          this.state.chromaMode = 'none';
          this.zoomInput.value = '1';
          this.chromaSelect.value = 'none';
          this.updatePanBounds();
          this.clearBtn.hidden = false;
          this.tuneControls.hidden = false;
          this.statusEl.textContent = 'Фото додано. Воно відображатиметься у фінальній листівці.';
          this.renderNow();
          this.persist();
        };
        resized.src = encoded;
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  }

  async clearPhoto() {
    this.uploadGen = (this.uploadGen || 0) + 1;
    if (this.renderRaf) {
      cancelAnimationFrame(this.renderRaf);
      this.renderRaf = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.sourceImg = null;
    this.rawDataUrl = '';
    this.state = {
      zoom: 1, offsetX: 0, offsetY: 0, frame: 'bauble',
      chromaMode: 'none', chromaTolerance: 55, dataUrl: '',
    };
    this.zoomInput.value = '1';
    this.offsetXInput.min = '-80';
    this.offsetXInput.max = '80';
    this.offsetXInput.disabled = false;
    this.offsetXInput.value = '0';
    this.offsetYInput.min = '-80';
    this.offsetYInput.max = '80';
    this.offsetYInput.disabled = false;
    this.offsetYInput.value = '0';
    this.chromaSelect.value = 'none';
    this.toleranceInput.value = '55';
    this.updateFrameButtons();
    this.fileInput.value = '';
    this.clearBtn.hidden = true;
    this.tuneControls.hidden = true;
    this.statusEl.textContent = 'Фото видалено з пристрою.';
    this.renderPlaceholder();
    await deletePersonalPhoto();
    if (typeof this.onChange === 'function') this.onChange(null);
  }

  renderPlaceholder() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#170f0a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(245, 184, 65, 0.45)';
    ctx.lineWidth = 2;
    this.traceFramePath(ctx, w, h, this.state.frame);
    ctx.stroke();
    ctx.fillStyle = '#ebd5b0';
    ctx.font = '600 20px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Обери фото', w / 2, h / 2 - 18);
    ctx.fillText('воно лишиться', w / 2, h / 2 + 10);
    ctx.fillText('лише на пристрої', w / 2, h / 2 + 38);
  }

  traceFramePath(ctx, w, h, frame) {
    ctx.beginPath();
    if (frame === 'arch') {
      const m = 28;
      const rw = w - m * 2;
      ctx.moveTo(m, h - m);
      ctx.lineTo(m, m + rw / 2);
      ctx.arc(w / 2, m + rw / 2, rw / 2, Math.PI, 0, false);
      ctx.lineTo(w - m, h - m);
      ctx.closePath();
    } else if (frame === 'bauble') {
      ctx.arc(w / 2, h / 2 + 12, w * 0.39, 0, Math.PI * 2);
    } else {
      ctx.arc(w / 2, h / 2, w * 0.41, 0, Math.PI * 2);
    }
  }

  applyChromaKey(ctx, w, h) {
    if (this.state.chromaMode === 'none') return;
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const tol = this.state.chromaTolerance;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      let match = false;
      if (this.state.chromaMode === 'white') {
        match = r > 255 - tol && g > 255 - tol && b > 255 - tol;
      } else if (this.state.chromaMode === 'green') {
        match = g > r + 24 && g > b + 24 && g > 220 - tol * 1.4;
      } else if (this.state.chromaMode === 'blue') {
        match = b > r + 24 && b > g + 16 && b > 220 - tol * 1.4;
      }
      if (match) {
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  render() {
    if (this.renderRaf) return;
    this.renderRaf = requestAnimationFrame(() => {
      this.renderRaf = null;
      this.renderNow();
    });
  }

  renderNow() {
    if (!this.sourceImg) {
      this.renderPlaceholder();
      return;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Draw background image into reused offscreen canvas so chroma key only affects photo pixels
    const off = this.ensureOffscreen(w, h);
    const octx = off.getContext('2d');
    if (!octx) return;
    octx.clearRect(0, 0, w, h);
    const img = this.sourceImg;
    const baseScale = Math.max(w / img.width, h / img.height) * this.state.zoom;
    const dw = img.width * baseScale;
    const dh = img.height * baseScale;
    const maxX = Math.max(0, Math.floor((dw - w) / 2));
    const maxY = Math.max(0, Math.floor((dh - h) / 2));
    const ox = Math.max(-maxX, Math.min(maxX, this.state.offsetX));
    const oy = Math.max(-maxY, Math.min(maxY, this.state.offsetY));
    this.state.offsetX = ox;
    this.state.offsetY = oy;
    const dx = (w - dw) / 2 + ox;
    const dy = (h - dh) / 2 + oy;
    octx.drawImage(img, dx, dy, dw, dh);
    this.applyChromaKey(octx, w, h);

    // Clip into frame
    ctx.save();
    this.traceFramePath(ctx, w, h, this.state.frame);
    ctx.clip();
    // Soft winter backdrop behind keyed photo
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.5, w * 0.55);
    bgGrad.addColorStop(0, '#203258');
    bgGrad.addColorStop(1, '#170f0a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(off, 0, 0);
    ctx.restore();

    // Frame decorative rim
    ctx.save();
    this.traceFramePath(ctx, w, h, this.state.frame);
    if (this.state.frame === 'wreath') {
      ctx.strokeStyle = '#1f5a40';
      ctx.lineWidth = 16;
      ctx.stroke();
      ctx.strokeStyle = '#f5b841';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 10]);
      ctx.stroke();
    } else if (this.state.frame === 'bauble') {
      ctx.strokeStyle = '#f5b841';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#d9a43b';
      ctx.fillRect(w / 2 - 20, 26, 40, 22);
      ctx.beginPath();
      ctx.arc(w / 2, 22, 10, 0, Math.PI * 2);
      ctx.strokeStyle = '#f5b841';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#f5b841';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
    ctx.restore();

    this.state.dataUrl = this.canvas.toDataURL('image/png');
  }

  persist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushPersist();
    }, 250);
  }

  async flushPersist() {
    if (!this.rawDataUrl) return;
    if (this.renderRaf) {
      cancelAnimationFrame(this.renderRaf);
      this.renderRaf = null;
      this.renderNow();
    }
    await savePersonalPhoto({
      ...this.state,
      rawDataUrl: this.rawDataUrl,
    });
    if (typeof this.onChange === 'function') this.onChange({ ...this.state });
  }
}
