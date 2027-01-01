/**
 * MagicWish 2027: Presets, safe query parsing, theme & template resolver.
 * Zero innerHTML interpolation of user input: all dynamic text stays plain strings.
 */

const MAX_TEXT_LEN = 120;
const MAX_MSG_LEN = 360;

export const ALLOWED_ROLES = ['family', 'grandparents', 'kids', 'dev', 'gamer', 'couples', 'love'];
export const ALLOWED_WISHES = ['peace', 'health', 'money', 'love', 'career', 'travel'];
export const ALLOWED_INTERACT = ['min', 'balanced', 'max'];
export const ALLOWED_THEMES = ['midnight-gold', 'emerald-frost', 'crimson-hearth', 'frost-day'];

export function sanitizeText(value, maxLen = MAX_TEXT_LEN) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function parseQueryParams(search = window.location.search) {
  const sp = new URLSearchParams(search);
  const rawRole = (sp.get('role') || 'family').toLowerCase();
  const role = ALLOWED_ROLES.includes(rawRole) ? rawRole : 'family';

  const rawInteract = (sp.get('interact') || '').toLowerCase();
  const interact = ALLOWED_INTERACT.includes(rawInteract) ? rawInteract : null;

  const rawTheme = (sp.get('theme') || '').toLowerCase();
  const theme = ALLOWED_THEMES.includes(rawTheme) ? rawTheme : null;

  const rawSound = (sp.get('sound') || 'on').toLowerCase();
  const sound = rawSound === 'off' ? 'off' : 'on';

  const rawAutoplay = (sp.get('autoplay') || 'off').toLowerCase();
  const autoplay = rawAutoplay === 'on' ? 'on' : 'off';

  const rawWishes = sp.get('wishes');
  const wishes = rawWishes
    ? rawWishes
        .split(',')
        .map((w) => w.trim().toLowerCase())
        .filter((w, i, arr) => ALLOWED_WISHES.includes(w) && arr.indexOf(w) === i)
    : null;

  const rawP = sp.get('p');
  let p = null;
  if (rawP !== null && rawP.trim() !== '') {
    const parsed = Number(rawP);
    if (Number.isFinite(parsed)) {
      p = Math.max(0, Math.min(1, parsed));
    }
  }

  return {
    to: sanitizeText(sp.get('to') || '', 60),
    from: sanitizeText(sp.get('from') || '', 60),
    partner: sanitizeText(sp.get('partner') || '', 60),
    role,
    wishes: wishes && wishes.length > 0 ? wishes : null,
    interact,
    sound,
    theme,
    msg: sanitizeText(sp.get('msg') || '', MAX_MSG_LEN),
    autoplay,
    p,
    screenshot: sp.get('screenshot') === '1',
    reducedMotion: sp.get('reducedMotion') === '1',
  };
}

export function resolveConfig(params, presetsData) {
  const preset = presetsData.presets[params.role] || presetsData.presets.family;
  const themeId = params.theme || preset.default_theme || 'midnight-gold';
  const theme = presetsData.themes[themeId] || presetsData.themes['midnight-gold'];
  const interact = params.interact || preset.interact || 'balanced';
  let wishes =
    params.wishes && params.wishes.length > 0
      ? params.wishes
      : [...(preset.default_wishes || ['peace', 'health', 'money', 'love'])];
  if (preset.id === 'kids' && !(params.wishes && params.wishes.length > 0)) {
    wishes = wishes.filter((w) => w !== 'love');
  }

  // Resolve active interactions based on preset + user interact level override
  const baseSet = new Set(preset.enabled_interactions || []);
  const allInteractions = [
    'launch_firework_tap',
    'transform_spark_click',
    'release_golden_dove',
    'light_up_window',
    'throw_snowball',
    'sled_ride',
    'pet_the_dog',
    'decorate_tree',
    'pop_gift_box',
    'mix_olivier_salad',
    'toast_champagne_glasses',
    'peel_tangerine',
    'light_table_candle',
    'release_wish_lantern',
    'record_local_voice_wish',
    'reveal_gift_card',
  ];

  const enabled = new Set();
  if (interact === 'max') {
    allInteractions.forEach((id) => {
      if (preset.id === 'kids' && id === 'toast_champagne_glasses') return;
      enabled.add(id);
    });
  } else if (interact === 'min') {
    ['light_table_candle', 'record_local_voice_wish', 'reveal_gift_card'].forEach((id) =>
      enabled.add(id)
    );
    if (preset.id !== 'kids' && baseSet.has('toast_champagne_glasses')) enabled.add('toast_champagne_glasses');
  } else {
    // balanced: honor role intent + gentle scene magic without breaking copy
    baseSet.forEach((id) => enabled.add(id));
    ['light_table_candle', 'reveal_gift_card', 'record_local_voice_wish', 'release_wish_lantern'].forEach((id) =>
      enabled.add(id)
    );
    if (preset.id === 'family' || baseSet.has('mix_olivier_salad')) enabled.add('peel_tangerine');
    if (preset.id !== 'kids' && baseSet.has('toast_champagne_glasses')) enabled.add('toast_champagne_glasses');
    if (preset.id === 'family' || preset.id === 'kids' || preset.id === 'gamer') {
      ['launch_firework_tap', 'release_golden_dove', 'light_up_window'].forEach((id) => enabled.add(id));
    }
  }

  return {
    ...params,
    role: preset.id,
    preset,
    themeId,
    theme,
    interact,
    wishes,
    largeFont: Boolean(preset.large_font),
    showNextSceneBtn: Boolean(preset.show_next_scene_btn) || params.autoplay === 'on',
    paceMultiplier: Number(preset.pace_multiplier) || 1,
    enabledInteractions: enabled,
  };
}

export function applyTheme(themeId, presetsData, largeFont = false) {
  const safeId = ALLOWED_THEMES.includes(themeId) ? themeId : 'midnight-gold';
  const theme = presetsData.themes[safeId] || presetsData.themes['midnight-gold'];
  const root = document.documentElement;
  root.dataset.theme = safeId;
  root.style.setProperty('--bg-canvas', theme.bg_canvas);
  root.style.setProperty('--bg-surface', theme.bg_surface);
  root.style.setProperty('--text-primary', theme.text_primary);
  root.style.setProperty('--text-muted', theme.text_muted);
  root.style.setProperty('--accent-gold', theme.accent);
  root.style.setProperty('--accent-gold-ink', theme.accent_ink);
  root.style.setProperty('--accent-secondary', theme.secondary);
  root.style.setProperty('--accent-highlight', theme.highlight);

  // RGB triplets for feathered scrims and soft glows
  root.style.setProperty('--bg-canvas-rgb', hexToRgbString(theme.bg_canvas));
  root.style.setProperty('--bg-surface-rgb', hexToRgbString(theme.bg_surface));
  root.style.setProperty('--accent-rgb', hexToRgbString(theme.accent));
  root.style.setProperty('--highlight-rgb', hexToRgbString(theme.highlight));

  document.body.classList.toggle('is-large-font', Boolean(largeFont));

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme.bg_canvas);
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) metaScheme.setAttribute('content', safeId === 'frost-day' ? 'light' : 'dark');
}

function hexToRgbString(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '11, 18, 36';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return '11, 18, 36';
  return `${r}, ${g}, ${b}`;
}

function cleanTemplateResult(text) {
  return text
    .replace(/,\s*([!.;:?])/g, '$1')
    .replace(/\s+([,!.;:?)])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/,\s*$/, '')
    .trim();
}

export function formatTemplate(template, vars = {}, fallback = '') {
  let raw = typeof template === 'string' ? template : '';
  const to = typeof vars.to === 'string' ? vars.to : '';
  const from = typeof vars.from === 'string' ? vars.from : '';
  const partner = typeof vars.partner === 'string' ? vars.partner : '';

  if (raw.includes('{to}') && raw.includes('{partner}')) {
    if (!to && !partner) return fallback || cleanTemplateResult(raw.replace(/\{to\}|\{partner\}/g, ''));
    if (to && !partner) {
      raw = raw.replace(/\s+(?:і|та|й|and|&)\s*\{partner\}/gi, '');
    } else if (!to && partner) {
      raw = raw.replace(/\{to\}\s+(?:і|та|й|and|&)\s+/gi, '');
    }
  } else {
    if (raw.includes('{to}') && !to) return fallback || cleanTemplateResult(raw.replace(/\{to\}/g, ''));
    if (raw.includes('{partner}') && !partner) return fallback || cleanTemplateResult(raw.replace(/\{partner\}/g, ''));
  }

  const replaced = raw
    .replace(/\{to\}/g, () => to)
    .replace(/\{from\}/g, () => from)
    .replace(/\{partner\}/g, () => partner)
    .replace(/[\u2013\u2014]/g, '-');

  return cleanTemplateResult(replaced);
}

export function getSceneCopy(scene, config) {
  const override = config.preset?.scene_overrides?.[scene.scene_id] || {};
  const vars = {
    to: config.to,
    from: config.from,
    partner: config.partner,
  };
  const headline = override.headline
    ? formatTemplate(override.headline, vars, scene.headline)
    : scene.headline;
  const body = override.body
    ? formatTemplate(override.body, vars, scene.body)
    : scene.body;
  return {
    title: sanitizeText(scene.title, 80),
    headline: sanitizeText(headline, 120),
    body: sanitizeText(body, 280),
  };
}

export function buildShareUrl(state) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  const map = {
    to: sanitizeText(state.to || '', 60),
    from: sanitizeText(state.from || '', 60),
    partner: sanitizeText(state.partner || '', 60),
    role: ALLOWED_ROLES.includes(state.role) ? state.role : 'family',
    wishes: Array.isArray(state.wishes)
      ? state.wishes.filter((w) => ALLOWED_WISHES.includes(w)).join(',')
      : '',
    interact: ALLOWED_INTERACT.includes(state.interact) ? state.interact : '',
    sound: state.sound === 'off' ? 'off' : '',
    theme: ALLOWED_THEMES.includes(state.theme) ? state.theme : '',
    msg: sanitizeText(state.msg || '', MAX_MSG_LEN),
    autoplay: state.autoplay === 'on' ? 'on' : '',
  };
  Object.entries(map).forEach(([k, v]) => {
    if (v) url.searchParams.set(k, v);
  });
  return url.toString();
}
