/********************************************************************
 * BRAND KITS: one for each client or channel. Who it is, the logo and its corner, colors, letters, captions, and the
 * slide that ends every video. They are kept on this device. A project gets a kit with the operation applyBrand and
 * keeps its colors and letters (as `brand` and `captionLook`), so what is added later follows them.
 ********************************************************************/
const BRANDS_KEY = 'novacut_brands';
const BRANDS_MAX = 40;
const LOGO_CORNERS = ['none', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const BRAND_CAPTIONS = ['outline', 'words', 'box', 'glow'];
const BRAND_TEXTS = { name: 60, speaker: 60, role: 80, phone: 40, website: 80, social: 80, ending: 120 };
const BRAND_COLORS = { main: '#FF7A1A', text: '#FFFFFF', back: '#0A0A0A' };

/** A kit with everything in place, whatever was saved. */
function cleanBrand(raw) {
  const from = raw && typeof raw === 'object' ? raw : {};
  const number = (v, fallback, min, max) => (typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);
  const kit = { id: typeof from.id === 'string' && /^[\w-]{1,64}$/.test(from.id) ? from.id : uid() };
  Object.entries(BRAND_TEXTS).forEach(([key, most]) => { kit[key] = (typeof from[key] === 'string' ? from[key] : '').slice(0, most); });
  Object.entries(BRAND_COLORS).forEach(([key, usual]) => { kit[key] = /^#[0-9a-f]{6}$/i.test(from[key]) ? from[key].toUpperCase() : usual; });
  // Earlier versions began with these, which are nobody's.
  if (kit.name === 'NovaCut Studio') kit.name = '';
  if (kit.phone === '050-1234567') kit.phone = '';
  if (kit.website === 'www.novacut.pro') kit.website = '';
  return Object.assign(kit, {
    logoKey: typeof from.logoKey === 'string' ? from.logoKey : '', logoShape: number(from.logoShape, 0, 0.02, 50), // width / height. 0: not measured yet
    logoCorner: LOGO_CORNERS.includes(from.logoCorner) ? from.logoCorner : 'topRight', logoSize: number(from.logoSize, 0.16, 0.06, 0.4),
    font: Object.hasOwn(TEXT_FONTS, from.font) ? from.font : 'sans', captions: BRAND_CAPTIONS.includes(from.captions) ? from.captions : 'outline'
  });
}

/** The kits as they were saved last, by this tab or by another one. Fills state.brands, and state.brand with the one in use. */
function readBrands() {
  const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
  const saved = read(BRANDS_KEY);
  const old = read('novacut_brand'); // the only one there was, before there were several
  const list = (saved && Array.isArray(saved.list) ? saved.list : []).slice(0, BRANDS_MAX).map(cleanBrand);
  state.brands = list.length ? list : [cleanBrand(old)];
  state.brand = state.brands.find(x => x.id === (saved && saved.active)) || state.brands[0];
}

function saveBrand() {
  try {
    localStorage.setItem(BRANDS_KEY, JSON.stringify({ active: state.brand.id, list: state.brands }));
    return true;
  } catch (e) { showToast(t('storageFull')); return false; }
}

const brandName = (kit) => kit.name || t('brandUnnamed');
const brandLine = (kit) => [kit.name, kit.phone].filter(Boolean).join(' • ');

/** Black or white: what can be read on a color. */
function inkOn(color) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#131316' : '#FFFFFF';
}

/** How far apart two colors are to the eye, from 1 to 21. */
function contrastOf(a, b) {
  const [x, y] = [a, b].map(color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)))
    .map(([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl).sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** A color on another one, or what can be read there if that one can't. */
const readable = (color, on) => (contrastOf(color, on) >= 3 ? color : inkOn(on));

/** How the captions of a kit look. Their place and size are left to the video. */
function brandCaptionLook(kit) {
  const plain = { color: kit.text, bgColor: 'transparent', font: kit.font, stroke: 2.5, strokeColor: inkOn(kit.text), fx: 'shadow', animIn: 'none' };
  return Object.assign(plain, {
    outline: {}, words: { color: kit.main, strokeColor: inkOn(kit.main), animIn: 'karaoke' },
    box: { color: inkOn(kit.main), bgColor: kit.main, stroke: 0, fx: 'none' }, glow: { color: kit.main, stroke: 0, fx: 'glow' }
  }[kit.captions]);
}

/** The fields of a title in the colors and letters of a project's brand: a box gets the main color, and so does what stood out. */
function inBrand(brand, { color = '#FFFFFF', bgColor = 'transparent' }) {
  const box = bgColor && bgColor !== 'transparent';
  const gray = (c) => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) < 40; };
  const stoodOut = /^#[0-9a-f]{6}$/i.test(color) && !gray(color);
  return { font: brand.font, ...(box ? { bgColor: brand.main, color: inkOn(brand.main) } : { color: stoodOut ? brand.main : brand.text }) };
}

/** The brand that a saved project has in it. */
function cleanProjectBrand(raw) {
  const { id, main, text, back, font } = cleanBrand(raw);
  return { id, main, text, back, font };
}

/** The look that new captions of a project get, or nothing if it isn't one. */
function cleanCaptionLook(raw) {
  if (!raw || typeof raw !== 'object') return null;
  try { checkFields(allOptional(TEXT_LOOK_FIELDS), raw); return { ...raw }; } catch (e) { return null; }
}

/** The logo as a clip over the whole video, in its corner. */
function cornerLogo(p, kit) {
  const { w: W, h: H } = previewSize(p);
  const S = Math.min(W, H);
  const width = Math.min(W * 0.45, kit.logoSize * S * Math.sqrt(kit.logoShape));
  const height = width / kit.logoShape;
  const fitted = Math.min(W, H * kit.logoShape); // its width at the scale of 1
  const edge = (size, pad) => Math.round((1 - 2 * pad / size) * 1000) / 1000;
  const x = edge(W, width / 2 + S * 0.045);
  const y = edge(H, height / 2 + (H > W ? H * 0.05 : S * 0.045)); // on a phone, the bars of the app are above and below it
  return newMediaClip('image', { name: t('logo') }, {
    imgKey: kit.logoKey, pip: true, pipCorner: 4, fit: 'fit', startMs: 0, durationMs: mainEndMs(p), transitionIn: 'none', part: 'brandLogo', whole: true,
    scale: Math.max(0.05, Math.round(width / fitted * 1000) / 1000), posX: /Left$/.test(kit.logoCorner) ? -x : x, posY: /^top/.test(kit.logoCorner) ? -y : y
  });
}

/** What a kit put into a video and is not there by itself: taken out before it is put in again. */
const isBrandPart = (x) => typeof x.part === 'string' && x.part.startsWith('brand');

/**
 * Called after every operation. What is on the end slide goes with it, wherever it gets to, and out with it.
 * The logo in the corner lasts as long as the video before that slide.
 */
function keepBrandTogether(p) {
  const over = [...p.textLayers, ...p.clips.filter(c => c.pip)].filter(x => 'afterMs' in x || x.whole);
  if (!over.length) return;
  const card = p.clips.find(c => !c.pip && c.part === 'brandEnd');
  const end = card ? card.startMs : mainEndMs(p);
  const gone = new Set();
  over.forEach((x) => {
    if (x.whole) { x.durationMs = Math.max(MIN_PART_MS, end - x.startMs); return; }
    if (!card) { gone.add(x); return; }
    x.startMs = card.startMs + x.afterMs;
    x.durationMs = Math.max(MIN_PART_MS, card.durationMs - x.afterMs);
  });
  if (!gone.size) return;
  p.textLayers = p.textLayers.filter(x => !gone.has(x));
  p.clips = p.clips.filter(x => !gone.has(x));
}

/** An item that the person places by themself is theirs from then on. */
function leaveBrand(item) {
  if (!('afterMs' in item) && !item.whole) return;
  delete item.afterMs;
  delete item.whole;
  delete item.part;
}

/** Does something with a kit once the shape of its logo is known. Earlier versions didn't keep it. */
function withLogo(kit, go) {
  if (!brandLogo() || kit.logoShape) go(); else measureLogo(kit).then(go);
}

async function measureLogo(kit) {
  const url = await mediaUrl(kit.logoKey);
  const picture = url && await loadElement(new Image(), 'load', url).catch(() => null);
  if (!picture) return;
  kit.logoShape = Math.max(0.02, Math.min(50, picture.naturalWidth / picture.naturalHeight || 1));
  saveBrand();
}

/** Gives the open video the kit in use, as one step. */
function applyBrandNow() {
  const kit = state.brand;
  withLogo(kit, () => {
    const done = edit('applyBrand', { brandId: kit.id });
    if (done) showToast(t(done.changed ? 'brandApplied' : 'brandSame').replace('{name}', `\u2068${brandName(kit)}\u2069`));
  });
}

/** The panel of the library where the kits are made and changed. */
function fillBrandShelf(body, p) {
  const kit = state.brand;
  const keep = (fields, again) => { Object.assign(kit, fields); saveBrand(); if (again) renderShelf(); };
  const choose = (next) => { state.brand = next; saveBrand(); renderShelf(); };

  addSelect(body, 'brandPick', t('brandPick'), state.brands.map(x => [x.id, brandName(x)]), kit.id, id => choose(state.brands.find(x => x.id === id)));
  const row = document.createElement('div');
  row.className = 'btn-row';
  const add = makeButton('btn', `${icon('plus')}${t('brandAdd')}`, () => {
    const made = cleanBrand({});
    state.brands.push(made);
    choose(made);
    document.getElementById('brandNameIn').focus();
  });
  add.id = 'btnBrandAdd';
  add.disabled = state.brands.length >= BRANDS_MAX;
  const remove = makeButton('btn danger', `${icon('trash-2')}${t('delete')}`, () => {
    if (!confirm(t('brandDelete').replace('{name}', brandName(kit)))) return;
    state.brands = state.brands.filter(x => x !== kit);
    choose(state.brands[0]);
    deleteUnusedMediaKey(kit.logoKey);
  });
  remove.id = 'btnBrandDelete';
  remove.disabled = state.brands.length < 2;
  row.append(add, remove);
  body.appendChild(row);

  const field = (id, label, key) => {
    const input = addField(body, id, t(label), kit[key]);
    Object.assign(input, { maxLength: BRAND_TEXTS[key], dir: 'auto' });
    input.addEventListener('change', () => {
      keep({ [key]: input.value.trim() });
      if (key === 'name') document.querySelector('#brandPick').selectedOptions[0].textContent = brandName(kit);
    });
    return input;
  };
  const inputs = [field('brandNameIn', 'businessName', 'name'), field('brandSpeakerIn', 'brandSpeaker', 'speaker'), field('brandRoleIn', 'brandRole', 'role')];

  const logoBtn = makeButton('list-row', `
    <span class="list-icon">${icon('image')}</span>
    <span class="list-text"><b>${t('logo')}</b><small>${t(brandLogo() ? 'logoChange' : 'logoChoose')}</small></span>
  `, () => pickFiles('image/*', false, ([file]) => setBrandLogo(file).then(renderShelf)));
  logoBtn.id = 'btnBrandLogo';
  if (brandLogo()) mediaUrl(brandLogo()).then((url) => {
    if (!url) { renderShelf(); return; } // its file is gone
    logoBtn.firstElementChild.innerHTML = '<img alt="" />';
    logoBtn.querySelector('img').src = url;
  });
  body.appendChild(logoBtn);
  if (brandLogo()) {
    addSectionLabel(body, t('brandCorner'));
    const corners = document.createElement('div');
    corners.className = 'btn-row';
    LOGO_CORNERS.forEach((corner) => {
      const b = setOn(makeButton('btn', t('corner_' + corner), () => keep({ logoCorner: corner }, true)), kit.logoCorner === corner);
      b.dataset.corner = corner;
      corners.appendChild(b);
    });
    body.appendChild(corners);
    if (kit.logoCorner !== 'none') addSliderControl(body, t('brandLogoSize'), 6, 40, 1, Math.round(kit.logoSize * 100), 16, '%', v => keep({ logoSize: v / 100 }));
  }

  [['main', 'brandMain', ['#FF7A1A', '#6366F1', '#10B981', '#EF4444', '#FFD60A', '#0EA5E9']], ['text', 'brandText', ['#FFFFFF', '#FFF7E6', '#131316']], ['back', 'brandBack', ['#0A0A0A', '#0F172A', '#FFFFFF', '#FFF7E6']]].forEach(([key, label, colors]) => {
    const group = addGroup(body, t(label));
    group.dataset.brandColor = key;
    addColorRow(group, colors, kit[key], color => keep({ [key]: color }, true));
  });
  addSectionLabel(body, t('brandFont'));
  addSegmented(body, ['sans', 'serif', 'mono', 'display'].map(f => [f, t('font_' + f)]), kit.font, font => keep({ font }, true));
  addSectionLabel(body, t('captionLook'));
  addSegmented(body, BRAND_CAPTIONS.map(x => [x, t('captionLook_' + x)]), kit.captions, captions => keep({ captions }, true)).id = 'brandCaptions';

  addSectionLabel(body, t('brandEnding'));
  inputs.push(field('brandEndingIn', 'brandEndingText', 'ending'), field('brandPhoneIn', 'phone', 'phone'), field('brandWebIn', 'website', 'website'), field('brandSocialIn', 'brandSocial', 'social'));
  const save = () => inputs.forEach(input => input.dispatchEvent(new Event('change')));

  const applyBtn = makeButton('btn primary block', `${icon('badge-check')}${t('brandApply')}`, () => { save(); applyBrandNow(); });
  applyBtn.id = 'btnApplyBrandKit';
  body.appendChild(applyBtn);
  hint(body, t(p.brand && p.brand.id === kit.id ? 'brandOn' : 'brandApplyHint'));
  const cardsBtn = makeButton('btn block', `${icon('plus')}${t('addBrandCards')}`, () => { save(); addOpeningAndEnding(); });
  cardsBtn.id = 'btnBrandCards';
  const stylesBtn = makeButton('list-row', `<span class="list-icon">${icon('palette')}</span><span class="list-text"><b>${t('stylesTitle')}</b><small>${t('stylesRow')}</small></span>`, openStylesModal);
  stylesBtn.id = 'btnStyles';
  body.append(cardsBtn, stylesBtn);
}
