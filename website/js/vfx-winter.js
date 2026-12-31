/**
 * MagicWish 2027: Winter Atmosphere, Multi-Depth Snow & Fireworks Engine (Canvas 2D).
 * Follows winter-game-realism lighting budgets: cool-indigo shadow tint, warm amber-gold
 * highlights, capped snow brightness (#dce8f7, never pure white), automatic mobile/reduced-motion scaling.
 */

const SNOW_COLORS = ['#edf3fc', '#d1e3f8', '#b8d4f4', '#fff0cf'];
const FIREWORK_PALETTES = [
  ['#ffbe2e', '#ffe99e', '#ff6b4a', '#edf3fc'],
  ['#ff4d6d', '#ffb703', '#ffd166', '#edf3fc'],
  ['#2ceaa3', '#9bf6ff', '#ffbe2e', '#edf3fc'],
  ['#4ea8ff', '#a0c4ff', '#ffbe2e', '#fff0be'],
];
const CONFETTI_COLORS = ['#ffbe2e', '#ff4d6d', '#2ceaa3', '#4ea8ff', '#ffd166', '#f28482', '#edf3fc'];

export class WinterVfxEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.reducedMotion = Boolean(options.reducedMotion);
    this.isMobile = window.innerWidth <= 768;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2);

    this.sceneId = 'cover_night';
    this.scrollVelocity = 0;
    this.windBias = 0;
    this.lastTime = 0;
    this.rafId = null;
    this.running = false;
    this.autoFireworkTimer = 2.6;
    this.autoSalvoCount = 0;

    this.snowflakes = [];
    this.fireworks = [];
    this.sparks = [];
    this.ribbons = [];
    this.doves = [];
    this.floatingHearts = [];
    this.confetti = [];
    this.transformSilhouettes = [];
    this.silhouetteTimer = 0.6;
    this.santa = { active: false, x: -160, y: 90, timer: 4.5 };
    this.skyGlow = 0;
    this.skyGlowColor = '245, 184, 65';
    this.skyGlowX = 0.7;
    this.skyGlowY = 0.25;

    this.resize();
    this.initSnow();
    this.initRibbons();
    window.addEventListener('resize', () => this.resize());
  }

  setReducedMotion(flag) {
    this.reducedMotion = Boolean(flag);
    this.initSnow();
  }

  setScene(sceneId) {
    if (this.sceneId === sceneId) return;
    this.sceneId = sceneId;
    if (sceneId === 'light_transform' && !this.reducedMotion) {
      this.transformSilhouettes = [];
      this.silhouetteTimer = 0.4;
      this.spawnSilhouette('drone');
      this.spawnSilhouette('rocket');
      this.spawnDove(0.58, 0.56);
    }
    if (sceneId === 'finale_2027' && !this.reducedMotion) {
      this.launchSalvo(3);
    }
  }

  spawnSilhouette(kind = 'drone') {
    if (this.transformSilhouettes.length > 6) return;
    const isRocket = kind === 'rocket';
    this.transformSilhouettes.push({
      kind,
      x: isRocket ? this.width * (0.08 + Math.random() * 0.14) : -40,
      y: isRocket ? this.height * (0.72 + Math.random() * 0.16) : this.height * (0.24 + Math.random() * 0.34),
      vx: isRocket ? 145 + Math.random() * 55 : 118 + Math.random() * 48,
      vy: isRocket ? -(92 + Math.random() * 45) : (Math.random() - 0.5) * 18,
      transformX: this.width * (0.50 + Math.random() * 0.14),
      scale: 0.85 + Math.random() * 0.35,
      angle: isRocket ? -0.58 : 0.04,
    });
  }

  transformAllSilhouettes() {
    let count = 0;
    while (this.transformSilhouettes.length > 0) {
      const sh = this.transformSilhouettes.pop();
      this.burstIntoPeace(sh.x, sh.y);
      count += 1;
    }
    if (count === 0) {
      this.burstIntoPeace(this.width * 0.56, this.height * 0.38);
      this.burstIntoPeace(this.width * 0.72, this.height * 0.28);
    }
  }

  burstIntoPeace(px, py) {
    this.burstAt(px, py, ['#ffbe2e', '#ffe99e', '#4ea8ff', '#edf3fc'], this.isMobile ? 28 : 44);
    this.spawnConfetti(px, py, 24);
    this.spawnSnowSpray(px, py, 20);
    this.spawnDove(px / Math.max(1, this.width), py / Math.max(1, this.height));
  }

  setScrollVelocity(vel) {
    this.scrollVelocity = Math.max(-25, Math.min(25, vel));
  }

  resize() {
    this.isMobile = window.innerWidth <= 768;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2);
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  initSnow() {
    const baseCount = this.reducedMotion ? 22 : this.isMobile ? 52 : 105;
    this.snowflakes = [];
    for (let i = 0; i < baseCount; i++) {
      // 3 physical depth planes: 0 = far mist, 1 = mid crisp, 2 = near bokeh
      const roll = Math.random();
      const depth = roll < 0.52 ? 0 : roll < 0.86 ? 1 : 2;
      this.snowflakes.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        depth,
        r: depth === 0 ? 0.9 + Math.random() * 1.1 : depth === 1 ? 1.8 + Math.random() * 1.5 : 4.2 + Math.random() * 4.5,
        vy: depth === 0 ? 12 + Math.random() * 16 : depth === 1 ? 26 + Math.random() * 28 : 48 + Math.random() * 40,
        vx: (Math.random() - 0.5) * (depth === 0 ? 10 : depth === 1 ? 18 : 26),
        phase: Math.random() * Math.PI * 2,
        wobble: 0.4 + Math.random() * 1.1,
        alpha: depth === 0 ? 0.25 + Math.random() * 0.25 : depth === 1 ? 0.45 + Math.random() * 0.3 : 0.14 + Math.random() * 0.14,
        color: SNOW_COLORS[Math.floor(Math.random() * SNOW_COLORS.length)],
      });
    }
  }

  initRibbons() {
    this.ribbons = Array.from({ length: 5 }, (_, i) => ({
      phase: i * 1.25,
      speed: 0.45 + i * 0.08,
      amp: 28 + i * 14,
      yOffset: 0.88 - i * 0.12,
      width: 1.4 + (i % 2) * 0.9,
      alpha: 0.18 + (i % 3) * 0.08,
    }));
  }

  launchFirework(normX = null, normY = null) {
    if (this.fireworks.length > 8) return;
    const x = normX !== null ? normX * this.width : this.width * (0.14 + Math.random() * 0.72);
    const targetY = normY !== null ? normY * this.height : this.height * (0.1 + Math.random() * 0.3);
    const startY = this.height * (0.76 + Math.random() * 0.18);
    const palette = FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
    const dist = Math.max(80, startY - targetY);
    const flightTime = 0.55 + Math.random() * 0.3;

    this.fireworks.push({
      x,
      y: startY,
      vx: (Math.random() - 0.5) * 40,
      vy: -dist / flightTime,
      targetY,
      life: 0,
      maxLife: flightTime,
      palette,
      trail: [],
    });
  }

  burstAt(px, py, palette = null, count = null) {
    const pal = palette || FIREWORK_PALETTES[Math.floor(Math.random() * FIREWORK_PALETTES.length)];
    const n = count || (this.isMobile ? 36 : 58);
    const speedBase = this.isMobile ? 120 : 170;

    // Gentle sky illumination glow
    this.skyGlow = Math.min(0.32, this.skyGlow + 0.16);
    this.skyGlowX = px / Math.max(1, this.width);
    this.skyGlowY = py / Math.max(1, this.height);
    this.skyGlowColor = pal[0] === '#7fd8be' ? '127, 216, 190' : '245, 184, 65';

    for (let i = 0; i < n; i++) {
      const angle = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.22;
      const ring = Math.random() < 0.32 ? 0.58 : 1;
      const speed = (speedBase * ring) * (0.65 + Math.random() * 0.55);
      this.sparks.push({
        x: px,
        y: py,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: pal[Math.floor(Math.random() * pal.length)],
        life: 0,
        maxLife: 0.95 + Math.random() * 0.75,
        r: 1.5 + Math.random() * 2.1,
        gravity: 95 + Math.random() * 45,
        drag: 0.968,
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  }

  launchSalvo(count = 4) {
    const positions = [0.18, 0.78, 0.32, 0.68, 0.5, 0.24, 0.74];
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        if (!this.running) return;
        const px = positions[i % positions.length] + (Math.random() - 0.5) * 0.08;
        const py = 0.14 + Math.random() * 0.22;
        this.launchFirework(Math.max(0.1, Math.min(0.9, px)), py);
      }, i * 240);
    }
  }

  spawnSparkBurst(px, py, color = '#f5b841', count = 22) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 55 + Math.random() * 165;
      this.sparks.push({
        x: px,
        y: py,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 45,
        color: i % 3 === 0 ? '#ffe6a3' : color,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.55,
        r: 1.6 + Math.random() * 2.2,
        gravity: 130,
        drag: 0.955,
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  }

  spawnSnowSpray(px, py, count = 28) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * (0.1 + Math.random() * 0.8);
      const sp = 40 + Math.random() * 145;
      this.sparks.push({
        x: px + (Math.random() - 0.5) * 32,
        y: py,
        vx: Math.cos(a) * sp - 35,
        vy: Math.sin(a) * sp - 20,
        color: i % 2 === 0 ? '#dce8f7' : '#b8cee8',
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        r: 2 + Math.random() * 3,
        gravity: 220,
        drag: 0.96,
        twinkle: 0,
      });
    }
  }

  spawnBubbles(px, py, count = 34) {
    for (let i = 0; i < count; i++) {
      this.sparks.push({
        x: px + (Math.random() - 0.5) * 36,
        y: py + Math.random() * 12,
        vx: (Math.random() - 0.5) * 65,
        vy: -(85 + Math.random() * 165),
        color: i % 3 === 0 ? '#eef3fa' : '#f5cf73',
        life: 0,
        maxLife: 0.85 + Math.random() * 0.8,
        r: 1.8 + Math.random() * 2.6,
        gravity: -40,
        drag: 0.985,
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  }

  spawnDove(normX = 0.25, normY = 0.78) {
    this.doves.push({
      x: normX * this.width,
      y: normY * this.height,
      vx: 72 + Math.random() * 54,
      vy: -(52 + Math.random() * 44),
      wingPhase: Math.random() * Math.PI * 2,
      scale: 0.7 + Math.random() * 0.45,
      life: 0,
      maxLife: 7.5,
      trail: [],
    });
  }

  spawnConfetti(px, py, count = 42) {
    if (this.reducedMotion) return;
    const cap = this.isMobile ? Math.min(count, 26) : count;
    for (let i = 0; i < cap; i++) {
      const a = -Math.PI * (0.15 + Math.random() * 0.7);
      const sp = 140 + Math.random() * 240;
      this.confetti.push({
        x: px,
        y: py,
        vx: Math.cos(a) * sp + (Math.random() - 0.5) * 90,
        vy: Math.sin(a) * sp - 40,
        w: 6 + Math.random() * 5,
        h: 4 + Math.random() * 3,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 14,
        tilt: Math.random() * Math.PI,
        tiltSpeed: 4 + Math.random() * 6,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
        life: 0,
        maxLife: 1.8 + Math.random() * 1.1,
      });
    }
  }

  spawnTrailSpark(px, py) {
    if (this.reducedMotion || this.sparks.length > 260) return;
    this.sparks.push({
      x: px + (Math.random() - 0.5) * 6,
      y: py + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 28,
      vy: 18 + Math.random() * 26,
      color: Math.random() < 0.7 ? '#ffcf5c' : '#edf3fc',
      life: 0,
      maxLife: 0.42 + Math.random() * 0.25,
      r: 1.4 + Math.random() * 1.5,
      gravity: 40,
      drag: 0.94,
      twinkle: Math.random() * Math.PI * 2,
    });
  }

  spawnSantaFlyby() {
    if (this.reducedMotion || this.santa.active) return;
    this.santa = {
      active: true,
      x: -170,
      y: this.height * (0.14 + Math.random() * 0.12),
      timer: 20 + Math.random() * 14,
    };
  }

  spawnHearts(px, py, count = 7) {
    for (let i = 0; i < count; i++) {
      this.floatingHearts.push({
        x: px + (Math.random() - 0.5) * 44,
        y: py - Math.random() * 18,
        vx: (Math.random() - 0.5) * 32,
        vy: -(52 + Math.random() * 40),
        life: 0,
        maxLife: 1.2 + Math.random() * 0.65,
        size: 8 + Math.random() * 6,
        color: i % 2 === 0 ? '#f5b841' : '#e0665d',
      });
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const tick = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.update(dt, now / 1000);
      this.render(now / 1000);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderStaticFrame() {
    this.render(0.5);
  }

  update(dt, t) {
    this.windBias += (this.scrollVelocity * 1.4 - this.windBias) * 0.08;
    this.scrollVelocity *= 0.9;

    // Gentle sky glow decay
    this.skyGlow = Math.max(0, this.skyGlow - dt * 0.28);

    // Ambient snow
    if (!this.reducedMotion) {
      for (const s of this.snowflakes) {
        const breeze = Math.sin(t * s.wobble + s.phase) * (s.depth === 0 ? 12 : s.depth === 1 ? 24 : 36);
        const depthFactor = s.depth === 0 ? 0.5 : s.depth === 1 ? 1 : 1.55;
        s.x += (s.vx + breeze + this.windBias * depthFactor * 2.2) * dt;
        s.y += (s.vy + Math.abs(this.scrollVelocity) * depthFactor * 1.6) * dt;

        if (s.y > this.height + 16) {
          s.y = -14;
          s.x = Math.random() * this.width;
        }
        if (s.x > this.width + 20) s.x = -16;
        if (s.x < -20) s.x = this.width + 16;
      }
    }

    // Automatic celebratory fireworks cadence
    if (!this.reducedMotion) {
      const interval =
        this.sceneId === 'finale_2027' ? 1.85 :
        this.sceneId === 'cover_night' || this.sceneId === 'rebirth_city' ? 3.8 :
        this.sceneId === 'wish_sky' ? 6.2 : 4.8;
      this.autoFireworkTimer -= dt;
      if (this.autoFireworkTimer <= 0) {
        this.autoFireworkTimer = interval * (0.8 + Math.random() * 0.45);
        this.autoSalvoCount += 1;
        if (this.sceneId === 'cover_night') {
          this.launchFirework(0.66 + Math.random() * 0.26, 0.14 + Math.random() * 0.22);
        } else if (this.sceneId === 'rebirth_city') {
          this.launchFirework(0.56 + Math.random() * 0.26, 0.15 + Math.random() * 0.22);
        } else if (this.sceneId === 'finale_2027') {
          const side = this.autoSalvoCount % 2 === 0 ? 0.14 + Math.random() * 0.18 : 0.72 + Math.random() * 0.2;
          this.launchFirework(side, 0.1 + Math.random() * 0.24);
        } else if (this.sceneId === 'light_transform') {
          this.launchFirework(0.58 + Math.random() * 0.34, 0.12 + Math.random() * 0.28);
        }
      }
    }

    // Update rising firework shells
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i];
      fw.life += dt;
      fw.trail.push({ x: fw.x, y: fw.y });
      if (fw.trail.length > 9) fw.trail.shift();
      fw.x += fw.vx * dt;
      fw.y += fw.vy * dt;
      fw.vy += 45 * dt;
      if (fw.life >= fw.maxLife || fw.y <= fw.targetY) {
        this.burstAt(fw.x, fw.y, fw.palette);
        this.fireworks.splice(i, 1);
      }
    }

    // Update sparks / bubbles / snow spray
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Update glowing transformation doves
    for (let i = this.doves.length - 1; i >= 0; i--) {
      const d = this.doves[i];
      d.life += dt;
      d.wingPhase += dt * 11;
      d.x += d.vx * dt + Math.sin(d.life * 2.2) * 18 * dt;
      d.y += d.vy * dt + Math.cos(d.life * 1.8) * 10 * dt;
      d.trail.push({ x: d.x, y: d.y, alpha: 0.55 });
      if (d.trail.length > 16) d.trail.shift();
      if (d.life >= d.maxLife || d.x > this.width + 60 || d.y < -60) {
        this.doves.splice(i, 1);
      }
    }

    // Update floating golden hearts
    for (let i = this.floatingHearts.length - 1; i >= 0; i--) {
      const h = this.floatingHearts[i];
      h.life += dt;
      h.x += (h.vx + Math.sin(h.life * 5) * 12) * dt;
      h.y += h.vy * dt;
      if (h.life >= h.maxLife) this.floatingHearts.splice(i, 1);
    }

    // Update tumbling celebratory confetti
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.confetti.splice(i, 1);
        continue;
      }
      c.vx *= Math.pow(0.975, dt * 60);
      c.vy += 280 * dt;
      c.x += (c.vx + Math.sin(c.tilt) * 28) * dt;
      c.y += c.vy * dt;
      c.rot += c.rotSpeed * dt;
      c.tilt += c.tiltSpeed * dt;
    }

    // Scene 2: Symbolic drones & rockets transforming peacefully into fireworks, snowflakes & doves!
    if (!this.reducedMotion && this.sceneId === 'light_transform') {
      this.silhouetteTimer -= dt;
      if (this.silhouetteTimer <= 0) {
        this.silhouetteTimer = 2.1 + Math.random() * 1.1;
        this.spawnSilhouette(Math.random() < 0.55 ? 'drone' : 'rocket');
      }
      for (let i = this.transformSilhouettes.length - 1; i >= 0; i--) {
        const sh = this.transformSilhouettes[i];
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        if (sh.x >= sh.transformX || sh.y < this.height * 0.14) {
          this.burstIntoPeace(sh.x, sh.y);
          this.transformSilhouettes.splice(i, 1);
        }
      }
    }

    // Periodic Santa / St. Nicholas sleigh flyby across midnight sky
    if (!this.reducedMotion && (this.sceneId === 'cover_night' || this.sceneId === 'festive_yard' || this.sceneId === 'finale_2027')) {
      if (this.santa.active) {
        this.santa.x += (this.isMobile ? 96 : 138) * dt;
        if (Math.random() < 0.65) {
          this.spawnTrailSpark(this.santa.x - 16, this.santa.y + 8 + Math.sin(t * 5) * 4);
        }
        if (this.santa.x > this.width + 200) {
          this.santa.active = false;
        }
      } else {
        this.santa.timer -= dt;
        if (this.santa.timer <= 0) this.spawnSantaFlyby();
      }
    }
  }

  render(t) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // Volumetric atmospheric light beams & warm window SSS haze (winter-game-realism stage 4)
    if (!this.reducedMotion && (this.sceneId === 'cover_night' || this.sceneId === 'festive_yard' || this.sceneId === 'finale_2027' || this.sceneId === 'rebirth_city')) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamCount = this.isMobile ? 2 : 3;
      for (let b = 0; b < beamCount; b++) {
        const bx = this.width * (0.22 + b * 0.28) + Math.sin(t * 0.32 + b * 2.1) * 44;
        const bw = this.width * 0.16;
        const bg = ctx.createLinearGradient(bx, 0, bx - bw * 0.65, this.height * 0.86);
        bg.addColorStop(0, 'rgba(255, 204, 92, 0.055)');
        bg.addColorStop(0.5, 'rgba(255, 190, 68, 0.024)');
        bg.addColorStop(1, 'rgba(255, 190, 68, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(bx - bw * 0.25, 0);
        ctx.lineTo(bx + bw * 0.35, 0);
        ctx.lineTo(bx - bw * 0.1, this.height * 0.88);
        ctx.lineTo(bx - bw * 1.15, this.height * 0.88);
        ctx.closePath();
        ctx.fill();
      }
      // Subtle warm golden snow-edge subsurface glow near bottom horizon
      const sss = ctx.createLinearGradient(0, this.height * 0.78, 0, this.height);
      sss.addColorStop(0, 'rgba(255, 190, 68, 0)');
      sss.addColorStop(1, 'rgba(255, 178, 62, 0.09)');
      ctx.fillStyle = sss;
      ctx.fillRect(0, this.height * 0.78, this.width, this.height * 0.22);
      ctx.restore();
    }

    // Subtle cool-blue outer vignette & warm sky glow bloom
    if (this.skyGlow > 0.005) {
      const gx = this.skyGlowX * this.width;
      const gy = this.skyGlowY * this.height;
      const rad = Math.max(this.width, this.height) * 0.42;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      g.addColorStop(0, `rgba(${this.skyGlowColor}, ${this.skyGlow.toFixed(3)})`);
      g.addColorStop(1, `rgba(${this.skyGlowColor}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // Scene 2 golden light transformation shield & transforming silhouettes
    if (this.sceneId === 'light_transform' && !this.reducedMotion) {
      const shieldX = this.width * 0.55;
      ctx.save();
      const sGrad = ctx.createLinearGradient(shieldX - 42, 0, shieldX + 42, 0);
      sGrad.addColorStop(0, 'rgba(255, 190, 46, 0)');
      sGrad.addColorStop(0.5, 'rgba(255, 224, 138, 0.16)');
      sGrad.addColorStop(1, 'rgba(255, 190, 46, 0)');
      ctx.fillStyle = sGrad;
      ctx.fillRect(shieldX - 42, 0, 84, this.height);
      ctx.restore();

      for (const sh of this.transformSilhouettes) {
        ctx.save();
        ctx.translate(sh.x, sh.y);
        ctx.rotate(sh.angle);
        ctx.scale(sh.scale, sh.scale);
        const proximity = Math.max(0, Math.min(1, 1 - (sh.transformX - sh.x) / 140));
        // Transition smoothly from cool muted silhouette into warm luminous gold right before bursting!
        ctx.fillStyle = proximity > 0.55 ? '#ffd466' : '#586d94';
        ctx.strokeStyle = proximity > 0.45 ? '#ffeaa3' : 'rgba(173, 194, 226, 0.5)';
        ctx.lineWidth = 1.4;
        if (sh.kind === 'drone') {
          // Minimalist delta-wing silhouette turning luminous
          ctx.beginPath();
          ctx.moveTo(20, 0);
          ctx.lineTo(-18, -14);
          ctx.lineTo(-10, 0);
          ctx.lineTo(-18, 14);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Slim rocket silhouette turning into golden firework shell
          ctx.beginPath();
          ctx.moveTo(22, 0);
          ctx.lineTo(10, -4.5);
          ctx.lineTo(-16, -4.5);
          ctx.lineTo(-22, -9);
          ctx.lineTo(-18, 0);
          ctx.lineTo(-22, 9);
          ctx.lineTo(-16, 4.5);
          ctx.lineTo(10, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Scene 2 golden light transformation ribbons
    if (this.sceneId === 'light_transform' && !this.reducedMotion) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const r of this.ribbons) {
        ctx.beginPath();
        const startX = this.width * 0.34;
        const endX = this.width * 0.98;
        for (let step = 0; step <= 26; step++) {
          const u = step / 26;
          const x = startX + (endX - startX) * u;
          const y =
            this.height * (0.94 - u * 0.78) +
            Math.sin(u * 5.2 - t * r.speed + r.phase) * r.amp * (0.4 + u * 0.6);
          if (step === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(startX, this.height, endX, this.height * 0.1);
        grad.addColorStop(0, 'rgba(245, 184, 65, 0)');
        grad.addColorStop(0.5, `rgba(245, 184, 65, ${r.alpha})`);
        grad.addColorStop(1, 'rgba(255, 228, 150, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = r.width;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Multi-depth snow particles (mix of crisp 6-point crystalline flakes & soft bokeh)
    for (const s of this.snowflakes) {
      ctx.globalAlpha = s.alpha;
      if (s.depth === 1 && s.r >= 2.2) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(t * 0.55 + s.phase);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.05;
        const arm = s.r * 2.05;
        for (let k = 0; k < 3; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath();
          ctx.moveTo(-arm, 0);
          ctx.lineTo(arm, 0);
          ctx.stroke();
        }
        ctx.restore();
      } else {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Firework trails
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const fw of this.fireworks) {
      if (fw.trail.length > 1) {
        ctx.beginPath();
        fw.trail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = 'rgba(245, 200, 100, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.fillStyle = '#ffe6a3';
      ctx.beginPath();
      ctx.arc(fw.x, fw.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sparks / bubbles / snow spray
    for (const p of this.sparks) {
      const k = 1 - p.life / p.maxLife;
      const shimmer = p.twinkle ? 0.7 + 0.3 * Math.sin(t * 24 + p.twinkle) : 1;
      ctx.globalAlpha = Math.max(0, k * k * shimmer);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * k), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Glowing golden-white doves
    for (const d of this.doves) {
      const fadeIn = Math.min(1, d.life * 2);
      const fadeOut = Math.min(1, (d.maxLife - d.life) * 1.2);
      const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      // Golden stardust trail
      d.trail.forEach((pt, idx) => {
        const u = idx / d.trail.length;
        ctx.globalAlpha = alpha * u * 0.45;
        ctx.fillStyle = '#f5cf73';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.5 + u * 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Stylized radiant dove silhouette
      ctx.translate(d.x, d.y);
      ctx.rotate(-0.42);
      ctx.scale(d.scale, d.scale);
      ctx.globalAlpha = alpha * 0.92;
      const wing = Math.sin(d.wingPhase) * 13;
      ctx.fillStyle = '#f2e7d2';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-2, -1);
      ctx.quadraticCurveTo(-8, -16 - wing * 0.6, -20, -10 - wing);
      ctx.quadraticCurveTo(-6, -4, 4, -1);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.quadraticCurveTo(-4, 15 + wing * 0.5, -16, 12 + wing * 0.7);
      ctx.quadraticCurveTo(-3, 4, 6, 1);
      ctx.fill();
      ctx.restore();
    }

    // Floating golden hearts (dog pet interaction)
    for (const h of this.floatingHearts) {
      const k = 1 - h.life / h.maxLife;
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = h.color;
      const s = h.size;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.35);
      ctx.bezierCurveTo(-s, -s * 0.35, -s * 0.6, -s, 0, -s * 0.35);
      ctx.bezierCurveTo(s * 0.6, -s, s, -s * 0.35, 0, s * 0.35);
      ctx.fill();
      ctx.restore();
    }

    // Colorful celebratory foil confetti
    for (const c of this.confetti) {
      const k = 1 - c.life / c.maxLife;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.4));
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.max(0.25, Math.abs(Math.cos(c.tilt))));
      ctx.restore();
    }

    // Flying Santa sleigh silhouette with glowing reindeer star nose
    if (this.santa.active) {
      const sx = this.santa.x;
      const sy = this.santa.y + Math.sin(t * 3.2) * 7;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = '#ffdf8e';
      // Sleigh runner & body
      ctx.beginPath();
      ctx.roundRect(-34, 2, 26, 12, 4);
      ctx.fill();
      ctx.strokeStyle = '#ffbe2e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-38, 17);
      ctx.lineTo(-4, 17);
      ctx.quadraticCurveTo(3, 17, 5, 11);
      ctx.stroke();
      // Reins + two stylized reindeer silhouettes
      ctx.strokeStyle = 'rgba(255, 223, 142, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-8, 6);
      ctx.lineTo(36, 4);
      ctx.stroke();
      [18, 40].forEach((rx, idx) => {
        const bob = Math.sin(t * 10 + idx * 1.8) * 2.5;
        ctx.fillStyle = '#ffdf8e';
        ctx.beginPath();
        ctx.ellipse(rx, 4 + bob, 8, 3.6, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx + 8, -1 + bob, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
      // Glowing red Rudolph nose spark!
      ctx.fillStyle = '#ff5468';
      ctx.beginPath();
      ctx.arc(51, -1 + Math.sin(t * 10 + 1.8) * 2.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
