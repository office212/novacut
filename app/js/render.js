/********************************************************************
 * 7. REAL-TIME CANVAS VIDEO PREVIEW + TRANSFORM GIZMO + SAFE GRID
 ********************************************************************/
let chromaScale = 1;
let personOnly = false; // while the people are drawn again, over what stands behind them
let exportPictures = null; // clip id -> canvas: the decoded pictures of this frame, during a fast export

// How colors mix with what is under them.
const BLENDS = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', add: 'lighter', softLight: 'soft-light', hardLight: 'hard-light', difference: 'difference', color: 'color', luminosity: 'luminosity' };
const BLEND_IDS = Object.keys(BLENDS);
const sheets = []; // canvases as large as the frame, for what is drawn apart first. One inside another takes the next
let sheetsInUse = 0;

/** Draws on a canvas of its own, as large as the frame, and then lays that over the frame with finish(ctx, sheet). */
function onSheet(ctx, draw, finish) {
  const n = sheetsInUse++;
  const sheet = sheets[n] || (sheets[n] = document.createElement('canvas'));
  const { width, height } = ctx.canvas;
  if (sheet.width !== width || sheet.height !== height) { sheet.width = width; sheet.height = height; }
  const own = sheet.getContext('2d');
  own.setTransform(1, 0, 0, 1, 0, 0);
  own.clearRect(0, 0, width, height);
  own.setTransform(ctx.getTransform());
  try {
    own.save();
    draw(own);
    own.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    finish(ctx, sheet);
    ctx.restore();
  } finally {
    sheetsInUse = n;
  }
}

/** Draws something so that its colors mix with what is there. */
function blended(ctx, blend, draw) {
  if (!blend || blend === 'normal' || !Object.hasOwn(BLENDS, blend)) { draw(ctx); return; }
  onSheet(ctx, draw, (out, sheet) => { out.globalCompositeOperation = BLENDS[blend]; out.drawImage(sheet, 0, 0); });
}

/** Shown instead of a file that is still loading, or that can't be found any more. */
function drawMissingMedia(ctx, c, W, H) {
  ctx.fillStyle = '#18181B';
  ctx.fillRect(0, 0, W, H);
  if (!missingMedia.has(mediaKeyOf(c))) return;
  ctx.strokeStyle = 'rgba(148,163,184,0.35)';
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 3;
  ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
  ctx.setLineDash([]);
  ctx.fillStyle = '#94A3B8';
  ctx.font = `800 ${Math.round(W * 0.05)}px Heebo, Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t('mediaMissing'), W / 2, H / 2);
}

function drawProceduralScene(ctx, preset, localMs, W, H) {
  const tSec = localMs / 1000;
  const grad = ctx.createLinearGradient(0, 0, W, H);
  if (preset === 'sunsetWaves') {
    grad.addColorStop(0, '#7C2D12');
    grad.addColorStop(0.5, '#EA580C');
    grad.addColorStop(1, '#311042');
  } else if (preset === 'cyberGrid') {
    grad.addColorStop(0, '#090D16');
    grad.addColorStop(0.5, '#1E1B4B');
    grad.addColorStop(1, '#0F766E');
  } else if (preset === 'aurora') {
    grad.addColorStop(0, '#022C22');
    grad.addColorStop(0.5, '#0D9488');
    grad.addColorStop(1, '#1E1B4B');
  } else if (preset === 'goldAbstract') {
    grad.addColorStop(0, '#1C1917');
    grad.addColorStop(0.5, '#B45309');
    grad.addColorStop(1, '#0F172A');
  } else if (preset === 'cosmicNebula') {
    grad.addColorStop(0, '#1E1B4B');
    grad.addColorStop(0.5, '#701A75');
    grad.addColorStop(1, '#090D16');
  } else {
    grad.addColorStop(0, '#0F172A');
    grad.addColorStop(0.5, '#3730A3');
    grad.addColorStop(1, '#701A75');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  for (let i = 0; i < 7; i++) {
    const angle = tSec * (0.75 + i * 0.18) + i * 1.05;
    const rx = W * (0.5 + 0.30 * Math.cos(angle));
    const ry = H * (0.5 + 0.27 * Math.sin(angle * 0.9));
    const rad = Math.min(W, H) * (0.10 + (i % 3) * 0.06);
    const g2 = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    g2.addColorStop(0, i % 2 === 0 ? 'rgba(99, 102, 241, 0.58)' : 'rgba(255, 107, 53, 0.52)');
    g2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.11)';
  ctx.lineWidth = 1.2;
  const step = H / 10;
  const offset = (tSec * 45) % step;
  for (let y = offset; y < H; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Every look, in the order the pickers show them. */
const LOOKS = {
  none: '',
  vivid: 'saturate(170%) contrast(114%)',
  cinema: 'contrast(118%) saturate(118%) sepia(22%) hue-rotate(-10deg) brightness(96%)',
  warm: 'sepia(28%) saturate(135%)',
  golden: 'sepia(38%) saturate(155%) brightness(106%) contrast(104%)',
  cool: 'hue-rotate(185deg) saturate(118%)',
  fade: 'contrast(84%) brightness(110%) saturate(78%)',
  bw: 'grayscale(100%)',
  noir: 'grayscale(100%) contrast(145%) brightness(90%)',
  sepia: 'sepia(85%)',
  neon: 'saturate(215%) contrast(120%) hue-rotate(18deg)',
  dream: 'brightness(110%) saturate(128%) contrast(92%)',
  vignette: '',
  vhs: 'contrast(125%) saturate(85%) hue-rotate(-12deg)',
  film8mm: 'sepia(45%) contrast(92%) brightness(105%)'
};
const LOOK_IDS = Object.keys(LOOKS);

/** The color filter of a clip. `px` is how many canvas pixels one unit of the picture takes: blur is measured in those. */
function buildCssFilter(c, forceOriginal = false, px = 1) {
  if (forceOriginal) return 'none';
  const parts = [];
  const b = 1 + (c.brightness || 0);
  const ct = c.contrast !== undefined ? c.contrast : 1;
  const sat = c.saturation !== undefined ? c.saturation : 1;
  // Leave out what changes nothing: filtering a large picture takes longer than drawing it.
  if (b !== 1) parts.push(`brightness(${Math.max(0, b)})`);
  if (ct !== 1) parts.push(`contrast(${Math.max(0, ct)})`);
  if (sat !== 1) parts.push(`saturate(${Math.max(0, sat)})`);

  if (LOOKS[c.filter]) parts.push(LOOKS[c.filter]);

  if (c.warmth && Math.abs(c.warmth) > 0.02) {
    parts.push(`hue-rotate(${Math.round(-c.warmth * 25)}deg)`);
  }
  if (c.hue) parts.push(`hue-rotate(${Math.round(c.hue)}deg)`);
  const blur = (c.blur || 0) + (c.filter === 'dream' ? 1.2 : 0);
  if (blur > 0) parts.push(`blur(${(blur * px).toFixed(2)}px)`);
  return parts.join(' ') || 'none';
}

const sizeOfMedia = (media) => [media.videoWidth || media.naturalWidth || media.width, media.videoHeight || media.naturalHeight || media.height];

/** The picture of a photo or a video at a moment of its file, with what is taken out of it already gone. Null while it loads. */
function clipPicture(c, sourceMs, W, H, forceOriginal) {
  const media = c.type === 'video' ? (exportPictures ? exportPictures.get(c.id) : clipVideo(c, sourceMs)) : clipImage(c);
  if (!media || forceOriginal) return media || null;
  if (!c.chromaKey) return personOnly || changesBack(c) ? withoutBack(c, sourceMs, media, W, H, personOnly) : media;
  const [mw, mh] = sizeOfMedia(media);
  const k = Math.min(1, Math.max(W / mw, H / mh) * chromaScale); // no larger than it is shown
  return keyedOut(Math.max(1, Math.round(mw * k)), Math.max(1, Math.round(mh * k)), (ctx, w, h) => ctx.drawImage(media, 0, 0, w, h));
}

/** Draws something on a canvas of this size and takes what is green out of it. */
function keyedOut(w, h, draw) {
  if (!_chromaCanvas) {
    _chromaCanvas = document.createElement('canvas');
    _chromaCtx = _chromaCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (_chromaCanvas.width !== w || _chromaCanvas.height !== h) { _chromaCanvas.width = w; _chromaCanvas.height = h; }
  _chromaCtx.clearRect(0, 0, w, h);
  draw(_chromaCtx, w, h);
  applyChromaKey(_chromaCanvas, w, h);
  return _chromaCanvas;
}

const BACKDROP_PX = 108; // the short side of the blurred copy
let backdropCanvas = null;
/**
 * A picture, large and out of focus, for behind the whole one. It is made small, always at the same size, and then
 * stretched: this is fast, and the same in the preview and in an export of any size.
 */
function backdropOf(media, W, H) {
  const k = BACKDROP_PX / Math.min(W, H);
  const [w, h] = [Math.round(W * k), Math.round(H * k)];
  backdropCanvas = backdropCanvas || document.createElement('canvas');
  if (backdropCanvas.width !== w || backdropCanvas.height !== h) { backdropCanvas.width = w; backdropCanvas.height = h; }
  const ctx = backdropCanvas.getContext('2d');
  const [mw, mh] = sizeOfMedia(media);
  const cover = Math.max(w / mw, h / mh) * 1.18;
  ctx.clearRect(0, 0, w, h);
  ['brightness(62%)', `blur(${(BACKDROP_PX * 0.045).toFixed(2)}px) brightness(62%)`].forEach((filter) => { // the first is for the edges, where a blur lets through
    ctx.filter = filter;
    ctx.drawImage(media, (w - mw * cover) / 2, (h - mh * cover) / 2, mw * cover, mh * cover);
  });
  ctx.filter = 'none';
  return backdropCanvas;
}

/** Whether a clip has that copy of itself behind it, as large as the frame wherever the picture itself is. */
const hasBackdrop = (c) => c.fit === 'blur' && (c.type === 'image' || c.type === 'video') && !isFreeOverlay(c) && !replacesBack(c);

/** Only the person of a clip, where they are in it, and nothing around them. */
function drawPersonOnly(ctx, c, localMs, W, H) {
  personOnly = true;
  try { drawSingleClipContent(ctx, c, localMs, W, H); } finally { personOnly = false; }
}

function drawClipVisual(ctx, c, sourceMs, W, H, forceOriginal = false) {
  if (c.type === 'color') {
    ctx.fillStyle = c.src || '#6366F1';
    ctx.fillRect(0, 0, W, H);
  } else if (c.type === 'image' || c.type === 'video') {
    const media = clipPicture(c, sourceMs, W, H, forceOriginal);
    if (!media) { if (!personOnly) drawMissingMedia(ctx, c, W, H); return; }
    const [mw, mh] = sizeOfMedia(media);
    const scale = (!c.fit || c.fit === 'fill' ? Math.max : Math.min)(W / mw, H / mh);
    if (c.fit === 'blur' && isFreeOverlay(c) && !personOnly) ctx.drawImage(backdropOf(media, W, H), 0, 0, W, H);
    ctx.drawImage(media, (W - mw * scale) / 2, (H - mh * scale) / 2, mw * scale, mh * scale);
  } else {
    drawProceduralScene(ctx, c.scenePreset || 'neonCity', sourceMs, W, H);
  }
}

function drawSingleClipContent(ctx, c, localMs, W, H, forceOriginal = false) {
  ctx.save();
  const m = ctx.getTransform();
  const pose = clipPose(c, localMs);
  const sourceMs = clipSourceMs(c, localMs);
  // Multiply: a transition may already be fading this clip in.
  ctx.globalAlpha *= pose.opacity;
  if (replacesBack(c) && !personOnly && !forceOriginal && !isFreeOverlay(c) && (c.chromaKey || isCutOutNow(c))) drawNewBack(ctx, c, W, H);
  ctx.filter = personOnly ? 'none' : buildCssFilter(c, forceOriginal, Math.hypot(m.a, m.b));
  if (hasBackdrop(c) && !personOnly) {
    const media = clipPicture(c, sourceMs, W, H, true);
    if (media) ctx.drawImage(backdropOf(media, W, H), 0, 0, W, H);
  }

  const cx = W / 2 + pose.posX * (W / 2);
  const cy = H / 2 + pose.posY * (H / 2);
  ctx.translate(cx, cy);
  if (c.flipH || c.flipV) {
    ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  }
  if (pose.rotation) {
    ctx.rotate((pose.rotation * Math.PI) / 180);
  }
  ctx.scale(pose.scale, pose.scale);
  ctx.translate(-W / 2, -H / 2);

  if (c.chromaKey && !forceOriginal && c.type !== 'image' && c.type !== 'video') {
    ctx.drawImage(keyedOut(Math.max(1, Math.round(W * chromaScale)), Math.max(1, Math.round(H * chromaScale)), (own, w, h) => drawClipVisual(own, c, sourceMs, w, h)), 0, 0, W, H);
  } else {
    drawClipVisual(ctx, c, sourceMs, W, H, forceOriginal);
  }
  ctx.restore();

  if (forceOriginal || personOnly || isFreeOverlay(c)) return; // those two would cover the whole frame, not only the clip
  const dark = Math.max(c.filter === 'vignette' || c.filter === 'noir' ? 0.78 : c.filter === 'cinema' ? 0.45 : 0, c.vignette || 0);
  if (dark > 0) {
    const rad = Math.max(W, H) * 0.65;
    const vg = ctx.createRadialGradient(W / 2, H / 2, rad * 0.25, W / 2, H / 2, rad);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${dark})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }
  const grain = Math.max(c.filter === 'film8mm' || c.filter === 'vhs' ? 0.35 : 0, c.grain || 0);
  if (grain > 0) drawGrain(ctx, grain, localMs, W, H);
}

let grainTile = null;
/** Film grain: the same speckled tile, moved to another place for every picture. */
function drawGrain(ctx, amount, localMs, W, H) {
  if (!grainTile) {
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 128;
    const g = grainTile.getContext('2d');
    const img = g.createImageData(128, 128);
    let seed = 20261221; // always the same speckles, so two exports of a project are the same
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = seed >>> 24;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  const frame = Math.floor(localMs / 40);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  ctx.globalAlpha *= Math.min(1, amount) * 0.42;
  ctx.globalCompositeOperation = 'overlay';
  ctx.translate(-((frame * 53) % 128), -((frame * 31) % 128));
  ctx.fillStyle = ctx.createPattern(grainTile, 'repeat');
  ctx.fillRect(0, 0, W + 128, H + 128);
  ctx.restore();
}

/** Every way one clip can follow another. */
const TRANSITIONS = ['none', 'fade', 'slide', 'slideUp', 'push', 'zoom', 'spin', 'wipe', 'iris', 'dip', 'flash', 'glitch'];

/** Draws the clip that comes in over the one that goes out, `k` of the way through (0 to 1). */
function drawTransition(ctx, tr, k, drawOut, drawIn, W, H) {
  if (tr === 'dip' || tr === 'flash') {
    // Through black or white: the old clip goes, then the new one comes.
    (k < 0.5 ? drawOut : drawIn)();
    ctx.save();
    ctx.globalAlpha = 1 - Math.abs(k - 0.5) * 2;
    ctx.fillStyle = tr === 'dip' ? '#000000' : '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    return;
  }
  const ease = 1 - Math.pow(1 - k, 3);
  ctx.save();
  if (tr === 'push') ctx.translate(-ease * W, 0);
  drawOut();
  ctx.restore();
  ctx.save();
  if (tr === 'fade') ctx.globalAlpha = k;
  else if (tr === 'slide' || tr === 'push') ctx.translate((1 - ease) * W, 0);
  else if (tr === 'slideUp') ctx.translate(0, (1 - ease) * H);
  else if (tr === 'zoom' || tr === 'spin') {
    const sc = 0.65 + 0.35 * k;
    ctx.translate(W / 2, H / 2);
    if (tr === 'spin') ctx.rotate((1 - ease) * -Math.PI / 2);
    ctx.scale(sc, sc);
    ctx.translate(-W / 2, -H / 2);
    ctx.globalAlpha = k;
  } else if (tr === 'wipe') {
    ctx.beginPath();
    ctx.rect(0, 0, W * k, H);
    ctx.clip();
  } else if (tr === 'iris') {
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, Math.max(0, Math.hypot(W, H) / 2 * ease), 0, Math.PI * 2);
    ctx.clip();
  } else if (tr === 'glitch') {
    ctx.translate((Math.sin(k * 30) * (1 - k)) * 22, 0);
  }
  drawIn();
  ctx.restore();
}

// All come with the editor, so a title is as wide on every device, and in the Android app.
const TEXT_FONTS = {
  sans: "'Heebo', 'Inter', sans-serif",
  serif: "'Frank Ruhl Libre', Georgia, 'Times New Roman', serif",
  mono: "'JetBrains Mono', 'Heebo', 'Courier New', monospace",
  display: "'Anton', 'Heebo', Impact, sans-serif"
};
const TEXT_ANIM_MS = 400;

function textFont(tl, fontPx) {
  return `${tl.font === 'serif' ? 700 : 800} ${fontPx}px ${TEXT_FONTS[tl.font] || TEXT_FONTS.sans}`;
}

/** Loads the fonts of a project's titles. A canvas doesn't wait for them: it would draw in another font. */
function loadTitleFonts(p) {
  return Promise.all((p.textLayers || []).map(tl => document.fonts.load(textFont(tl, 30), tl.text || ' ').catch(() => {})));
}

/** The lines of a title and the box they take, in the renderer's own units. */
function measureTextLayer(ctx, tl, H, text) {
  const fontPx = Math.max(12, Math.round((tl.sizeSp || 30) * (H / 640)));
  ctx.font = textFont(tl, fontPx);
  const lines = String(text !== undefined ? text : tl.text).split('\n').slice(0, 8);
  const lineH = fontPx * 1.25;
  return { fontPx, lines, lineH, w: Math.max(...lines.map(l => ctx.measureText(l).width)), h: lineH * lines.length };
}

const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/**
 * Whether a line is read from the right: its first letter decides, whatever the language of the page is. When the
 * language of the text is known, that decides, so a Hebrew caption can begin with an English name.
 */
function lineDirection(line, lang) {
  const sign = /^\s*([\u200E\u200F\u202A\u202B\u2066\u2067])/.exec(line); // someone says it outright, as subtitle files do
  if (sign) return '\u200F\u202B\u2067'.includes(sign[1]) ? 'rtl' : 'ltr';
  const first = /\p{L}/u.exec(line);
  if (lang && first) {
    const rtl = RTL_LANGUAGES.includes(lang);
    if ((line.match(/\p{L}/gu) || []).some(letter => RTL_LETTER.test(letter) === rtl)) return rtl ? 'rtl' : 'ltr';
  }
  return first && RTL_LETTER.test(first[0]) ? 'rtl' : 'ltr';
}

/**
 * The level of each letter of a line, as the Unicode rules for text in both directions have it: an odd one is read
 * from the right. The browser does the same when it draws the line, but doesn't say where each word went.
 */
function bidiLevels(letters, direction) {
  const base = direction === 'rtl' ? 'R' : 'L';
  const kinds = letters.map(c => (/\p{M}/u.test(c) ? 'same' : c === '\u200F' || (RTL_LETTER.test(c) && !/\p{Nd}/u.test(c)) ? 'R' : /\p{L}/u.test(c) ? 'L' : /\p{Nd}/u.test(c) ? 'N'
    : /[#$%°\u00A2-\u00A5\u20A0-\u20CF]/.test(c) ? 'unit' : /[+\-.,:/\u00A0]/.test(c) ? 'joint' : 'other'));
  kinds.forEach((kind, i) => { if (kind === 'same') kinds[i] = i ? kinds[i - 1] : 'other'; });
  // Signs that belong to a number: 1,000 and 3.5 and 50% and ₪20.
  kinds.forEach((kind, i) => { if (kind === 'joint' && kinds[i - 1] === 'N' && kinds[i + 1] === 'N') kinds[i] = 'N'; });
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] !== 'unit') continue;
    let end = i;
    while (kinds[end] === 'unit') end++;
    kinds.fill(kinds[i - 1] === 'N' || kinds[end] === 'N' ? 'N' : 'other', i, end);
    i = end - 1;
  }
  // A number after an English word is a part of it.
  let strong = base;
  kinds.forEach((kind, i) => { if (kind === 'L' || kind === 'R') strong = kind; else if (kind === 'N' && strong === 'L') kinds[i] = 'L'; else if (kind === 'joint') kinds[i] = 'other'; });
  const pull = (i) => (kinds[i] === 'N' ? 'R' : kinds[i]); // how it acts on the signs next to it
  // Brackets go together, and with the line if something inside does.
  const open = [];
  letters.forEach((c, i) => {
    if (kinds[i] !== 'other') return;
    const close = { '(': ')', '[': ']', '{': '}' }[c];
    if (close) { open.push([close, i]); return; }
    const at = open.map(([sign]) => sign).lastIndexOf(c);
    if (at < 0) return;
    const from = open[at][1];
    open.length = at;
    const inside = new Set(letters.slice(from + 1, i).map((_, j) => pull(from + 1 + j)));
    if (!inside.has('L') && !inside.has('R')) return;
    let way = base;
    if (!inside.has(base)) for (let j = from - 1; j >= 0; j--) if (pull(j) !== 'other') { way = pull(j); break; }
    kinds[from] = kinds[i] = way;
  });
  // Other signs and spaces go with both sides if they agree, or else with the line.
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] !== 'other') continue;
    let end = i;
    while (kinds[end] === 'other') end++;
    const before = i ? pull(i - 1) : base;
    const after = end < kinds.length ? pull(end) : base;
    kinds.fill(before === after ? before : base, i, end);
    i = end - 1;
  }
  return kinds.map(kind => (base === 'L' ? { L: 0, R: 1, N: 2 } : { R: 1, L: 2, N: 2 })[kind]);
}

/** Where each word of a line is drawn, from the left end of the line: for each word [{ x, w }], more than one if it is in pieces. */
function wordPlaces(ctx, line, direction) {
  const letters = [...line];
  const levels = bidiLevels(letters, direction);
  // Pieces that are drawn as one: letters next to each other, of one word and one level.
  let pieces = [];
  let word = -1;
  letters.forEach((c, i) => {
    const space = c === ' ';
    if (!space && (!i || letters[i - 1] === ' ')) word++;
    const last = pieces[pieces.length - 1];
    if (last && last.level === levels[i] && last.space === space) last.text += c;
    else pieces.push({ text: c, level: levels[i], space, word });
  });
  for (let level = 2; level > 0; level--) {
    for (let i = 0; i < pieces.length; i++) {
      let end = i;
      while (end < pieces.length && pieces[end].level >= level) end++;
      if (end > i) { pieces.splice(i, end - i, ...pieces.slice(i, end).reverse()); i = end; }
    }
  }
  const places = Array.from({ length: word + 1 }, () => []);
  let x = 0;
  pieces.forEach((piece) => {
    const w = ctx.measureText(piece.text).width;
    if (!piece.space) places[piece.word].push({ x, w });
    x += w;
  });
  return places;
}

// A card says whose question it is, and never a name.
const CARD_WORDS = {
  viewer: { he: 'שאלת צופה', en: 'Viewer question', es: 'Pregunta de un espectador', fr: 'Question d’un spectateur', de: 'Frage aus dem Publikum' },
  talk: { he: 'השאלה', en: 'The question', es: 'La pregunta', fr: 'La question', de: 'Die Frage' }
};

/** The card under a question: a white box with its label on top. The text itself is drawn over it. */
function drawQuestionCard(ctx, tl, box) {
  const words = CARD_WORDS[tl.card] || CARD_WORDS.talk;
  const rtl = lineDirection(tl.text, tl.lang) === 'rtl';
  const label = words[rtl ? 'he' : state.lang === 'he' ? 'en' : state.lang] || words.en;
  const font = ctx.font;
  const small = Math.max(10, box.fontPx * 0.58);
  const pad = box.fontPx * 0.75;
  ctx.font = `700 ${small}px 'Heebo', 'Inter', sans-serif`;
  const labelW = ctx.measureText(label).width + small * 1.5;
  const w = Math.max(box.w, labelW) + pad * 2;
  const top = -box.h / 2 - pad * 0.7 - small * 1.9;
  const h = box.h / 2 + pad * 0.9 - top;
  ctx.fillStyle = tl.bgColor && tl.bgColor !== 'transparent' ? tl.bgColor : '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = box.fontPx * 0.8;
  ctx.beginPath();
  ctx.roundRect(-w / 2, top, w, h, box.fontPx * 0.55);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  const accent = /^#[0-9a-f]{6}$/i.test(tl.accent || '') ? tl.accent : '#FF7A1A';
  ctx.fillStyle = accent;
  const x = rtl ? w / 2 - pad - labelW : -w / 2 + pad;
  ctx.beginPath();
  ctx.roundRect(x, top + pad * 0.6, labelW, small * 1.7, small * 0.85);
  ctx.fill();
  ctx.fillStyle = accent === '#FF7A1A' ? '#1A0E02' : inkOn(accent);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.fillText(label, x + labelW / 2, top + pad * 0.6 + small * 0.9);
  ctx.font = font;
}

/** One title, at a moment inside it: its place, its entrance, its exit, and its style. */
function drawTextLayer(ctx, tl, localMs, W, H) {
  let alpha = 1, dy = 0, scale = 1;
  let shownText = tl.text;
  const animIn = tl.animIn || 'none';
  if (animIn !== 'none' && animIn !== 'karaoke' && localMs < TEXT_ANIM_MS) {
    const k = Math.max(0, localMs / TEXT_ANIM_MS);
    if (animIn === 'fade') alpha = k;
    else if (animIn === 'slide-up') { dy = (1 - k) * 45; alpha = k; }
    else if (animIn === 'slide-down') { dy = -(1 - k) * 45; alpha = k; }
    else if (animIn === 'zoom') { scale = 0.5 + 0.5 * k; alpha = k; }
    else if (animIn === 'pop') { scale = k < 0.7 ? 0.3 + (k / 0.7) * 0.9 : 1.2 - ((k - 0.7) / 0.3) * 0.2; }
    else if (animIn === 'bounce') { dy = -Math.abs(Math.cos(k * Math.PI * 2.5)) * (1 - k) * 70; alpha = Math.min(1, k * 3); }
    else if (animIn === 'typewriter') {
      shownText = tl.text.slice(0, Math.max(1, Math.floor(tl.text.length * k)));
    }
  }
  const left = tl.durationMs - localMs;
  const animOut = tl.animOut || 'none';
  if (animOut !== 'none' && left < TEXT_ANIM_MS) {
    const k = Math.max(0, left / TEXT_ANIM_MS);
    alpha *= k;
    if (animOut === 'slide-down') dy += (1 - k) * 45;
    else if (animOut === 'zoom') scale *= 0.6 + 0.4 * k;
  }

  const box = measureTextLayer(ctx, tl, H, shownText);
  const { fontPx, lines, lineH } = box;
  const m = ctx.getTransform();
  const pose = clipPose(tl, localMs);
  const px = Math.hypot(m.a, m.b) * pose.scale; // shadows are measured in canvas pixels
  ctx.save();
  ctx.translate(pose.posX * W, pose.posY * H);
  if (pose.rotation) ctx.rotate((pose.rotation * Math.PI) / 180);
  ctx.translate(0, dy);
  ctx.scale(scale * pose.scale, scale * pose.scale);
  ctx.globalAlpha = alpha * pose.opacity;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  if (tl.card) drawQuestionCard(ctx, tl, box);
  else if (tl.bgColor && tl.bgColor !== 'transparent') {
    ctx.fillStyle = tl.bgColor;
    ctx.beginPath();
    ctx.roundRect(-box.w / 2 - 14, -box.h / 2 - 4, box.w + 28, box.h + 8, 10);
    ctx.fill();
  }
  const color = tl.color || '#FFFFFF';
  const drawLines = (fill) => {
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * lineH;
      ctx.direction = lineDirection(line, tl.lang);
      if (tl.stroke > 0) {
        ctx.strokeStyle = tl.strokeColor || '#000000';
        ctx.lineWidth = tl.stroke * (H / 640) * 2;
        ctx.strokeText(line, 0, y);
      }
      ctx.fillStyle = fill;
      ctx.fillText(line, 0, y);
    });
  };
  if (tl.fx === 'shadow') {
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = fontPx * 0.18 * px;
    ctx.shadowOffsetY = fontPx * 0.08 * px;
  } else if (tl.fx === 'glow') {
    ctx.shadowColor = color;
    ctx.shadowBlur = fontPx * 0.5 * px;
  }
  if (animIn === 'karaoke') {
    // Every word lights up in its turn; the ones still to come wait in white.
    const words = wordsIn(tl.text);
    const lit = isTimed(tl) ? tl.words.filter(([from]) => from <= localMs).length // when it is said
      : Math.min(words.length, Math.ceil((localMs + 1) / Math.max(1, tl.durationMs - TEXT_ANIM_MS) * words.length));
    drawLines(color === '#FFFFFF' ? 'rgba(255,255,255,0.55)' : '#FFFFFF');
    ctx.shadowColor = 'transparent';
    let n = 0;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * lineH;
      const direction = lineDirection(line, tl.lang);
      const left = -ctx.measureText(line).width / 2;
      const edge = fontPx * 0.08; // letters can reach a little over their own width
      ctx.save();
      ctx.beginPath();
      wordPlaces(ctx, line, direction).forEach((pieces) => { if (n++ < lit) pieces.forEach(({ x, w }) => ctx.rect(left + x - edge, y - lineH / 2, w + edge * 2, lineH)); });
      ctx.clip();
      ctx.fillStyle = color;
      ctx.direction = direction;
      ctx.fillText(line, 0, y);
      ctx.restore();
    });
  } else {
    drawLines(color);
  }
  ctx.restore();
}

/** The size the renderer works in; exports draw the same picture larger. */
function previewSize(p) {
  if (p.outW === 1920) return { w: 640, h: 360 };
  if (p.outW === 1080 && p.outH === 1080) return { w: 480, h: 480 };
  return p.outH === 1350 ? { w: 432, h: 540 } : { w: 360, h: 640 };
}

let previewRoom = null;    // CSS pixels the preview can take: { w, h }
let previewQuality = 1;    // goes down while playing on a device that can't draw every picture in time
let slowMs = 0;

/** Fits the preview into its stage. The canvas gets the pixels the screen really has, so it is sharp. */
function measurePreview() {
  const canvas = document.getElementById('previewCanvas');
  const stage = canvas.parentElement;
  const style = getComputedStyle(stage);
  const limit = getComputedStyle(canvas).maxHeight;
  const w = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const h = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  previewRoom = w > 0 && h > 0 ? { w, h: limit.endsWith('px') ? Math.min(h, parseFloat(limit)) : h } : null;
}

/** How much larger than the renderer's own size the preview is drawn. */
function previewScale(canvas, W, H) {
  if (!previewRoom) measurePreview();
  if (!previewRoom) return 1;
  const fit = Math.min(previewRoom.w / W, previewRoom.h / H);
  const w = Math.floor(W * fit);
  const css = [w + 'px', Math.floor(H * fit) + 'px'];
  if (canvas.style.width !== css[0] || canvas.style.height !== css[1]) [canvas.style.width, canvas.style.height] = css;
  const full = Math.min(3, w * (window.devicePixelRatio || 1) / W);
  return state.playing ? Math.max(Math.min(1, full), full * previewQuality) : full;
}

/** Called for every picture while playing, with the time since the one before. */
function tunePreview(dtMs) {
  if (dtMs >= 500) return; // not drawing: the tab was in the background
  slowMs = Math.max(0, slowMs + (dtMs > 28 ? dtMs : -dtMs));
  if (slowMs < 400 || previewQuality < 0.4) return;
  previewQuality *= dtMs > 60 ? 0.4 : 0.7;
  slowMs = 0;
}

/** The clip on the main track at a moment, and the one before it while a transition runs. */
function mainTrackAt(p, timeMs) {
  const mainClips = (p.clips || []).filter(c => !c.pip && (!c.splitMode || c.splitMode === 'none'));
  const i = mainClips.findIndex(c => timeMs >= c.startMs && timeMs < c.startMs + c.durationMs);
  if (i < 0) return { active: null, prev: null };
  const active = mainClips[i];
  const inTransition = (active.transitionIn || 'none') !== 'none' && timeMs - active.startMs < (active.transitionMs || 600);
  return { active, prev: inTransition && i > 0 ? mainClips[i - 1] : null };
}

/** Clips drawn on top of the main track at a moment. */
/** A small picture that is not in a corner: the logo. It has the whole frame, and its own size and place decide where it is. */
function isFreeOverlay(c) {
  return !!c.pip && c.pipCorner === 4;
}

function overlayClipsAt(p, timeMs) {
  return (p.clips || []).filter(c => (c.pip || (c.splitMode && c.splitMode !== 'none')) && timeMs >= c.startMs && timeMs < c.startMs + c.durationMs);
}

/** Everything the renderer will draw at a moment, with the time inside each clip. */
function visibleClips(p, timeMs) {
  if (state.trackMuted.video) return [];
  const { active, prev } = mainTrackAt(p, timeMs);
  const out = [...(active ? [active] : []), ...overlayClipsAt(p, timeMs)].map(c => ({ c, localMs: timeMs - c.startMs }));
  if (prev) out.push({ c: prev, localMs: timeMs - prev.startMs });
  return out;
}

// Draws one frame. With no options it draws the editor preview (with guides and selection).
// opts.canvas + opts.scale render the same frame at a higher resolution; opts.clean hides editor overlays.
const MOSAIC_BLOCKS = 8;
const mosaicSteps = []; // canvases of 8, 16, 32 … pixels

/** Hides what is under a square: it becomes 8 by 8 blocks, each in the average color of what it covers. */
function drawMosaic(ctx, cx, cy, size) {
  const { a: k } = ctx.getTransform();
  const px = size * k;
  if (!(px >= 1)) return;
  const x = cx * k - px / 2;
  const y = cy * k - px / 2;
  const draw = (step, ...picture) => {
    const w = MOSAIC_BLOCKS * 2 ** step;
    if (!mosaicSteps[step]) {
      mosaicSteps[step] = document.createElement('canvas');
      mosaicSteps[step].width = mosaicSteps[step].height = w;
    }
    const c2 = mosaicSteps[step].getContext('2d');
    c2.clearRect(0, 0, w, w);
    c2.drawImage(...picture, 0, 0, w, w);
  };
  // Halving a picture gives exact averages: start near its size and halve until 8 are left.
  let step = Math.max(0, Math.min(7, Math.round(Math.log2(px / MOSAIC_BLOCKS))));
  draw(step, ctx.canvas, x, y, px, px);
  for (; step > 0; step--) draw(step - 1, mosaicSteps[step]);
  const small = mosaicSteps[0];
  if (x < 0 || y < 0 || x + px > ctx.canvas.width || y + px > ctx.canvas.height) {
    // Blocks at the edge are partly outside the frame. They show the average of the part inside it.
    const c2 = small.getContext('2d');
    const blocks = c2.getImageData(0, 0, MOSAIC_BLOCKS, MOSAIC_BLOCKS);
    for (let i = 3; i < blocks.data.length; i += 4) if (blocks.data[i]) blocks.data[i] = 255;
    c2.putImageData(blocks, 0, 0);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
}

/** One shape, at a moment inside it. */
function drawShape(ctx, s, localMs, W, H) {
  const pose = clipPose(s, localMs);
  const cx = pose.posX * W;
  const cy = pose.posY * H;
  const sz = (s.size || 0.22) * Math.min(W, H) * pose.scale;
  if (s.shape === 'pixelate') { drawMosaic(ctx, cx, cy, sz); return; } // it is made of the picture under it, and always upright
  ctx.save();
  ctx.globalAlpha *= pose.opacity;
  ctx.translate(cx, cy);
  ctx.rotate((pose.rotation * Math.PI) / 180);
  ctx.strokeStyle = s.color || '#6366F1';
  ctx.fillStyle = s.color || '#6366F1';
  ctx.lineWidth = (s.strokeWidth || 5) * pose.scale;
  ctx.beginPath();
  if (s.shape === 'circle' || s.shape === 'rect') {
    if (s.shape === 'circle') ctx.arc(0, 0, sz / 2, 0, Math.PI * 2);
    else ctx.roundRect(-sz / 2, -sz / 2, sz, sz, 10 * pose.scale);
    s.filled ? ctx.fill() : ctx.stroke();
  } else {
    ctx.moveTo(-sz / 2, 0);
    ctx.lineTo(sz / 2, 0);
    ctx.stroke();
    if (s.shape !== 'line') {
      ctx.beginPath();
      ctx.moveTo(sz / 2, 0);
      ctx.lineTo(sz / 2 - sz * 0.28, -sz * 0.2);
      ctx.lineTo(sz / 2 - sz * 0.28, sz * 0.2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

const PIP_PART = 0.36; // of the frame, that a small picture takes
const PIP_PAD = 16;

/** The middle of a small picture in its corner, from the middle of the frame, as a pose has it. */
function cornerPlace(corner, W, H) {
  const x = 1 - PIP_PART - (2 * PIP_PAD) / W;
  const y = 1 - PIP_PART - (2 * PIP_PAD) / H;
  return { posX: corner === 1 || corner === 3 ? -x : x, posY: corner === 2 || corner === 3 ? -y : y };
}

/** Whether a small picture is a window with a place of its own: its pose moves the window, and not what is in it. */
const isWindow = (c) => !!c.pip && c.pipCorner === 5;

/** A small picture in a window with a white edge, in a corner or wherever it was put. */
function drawWindow(ctx, c, localMs, W, H) {
  const pose = isWindow(c) ? clipPose(c, localMs) : { ...cornerPlace(c.pipCorner || 0, W, H), scale: 1, rotation: 0, opacity: 1 };
  const pw = W * PIP_PART;
  const ph = H * PIP_PART;
  ctx.save();
  ctx.translate(W / 2 + pose.posX * (W / 2), H / 2 + pose.posY * (H / 2));
  if (pose.rotation) ctx.rotate((pose.rotation * Math.PI) / 180);
  ctx.scale(pose.scale, pose.scale);
  ctx.translate(-pw / 2, -ph / 2);
  ctx.globalAlpha *= pose.opacity;
  const edge = () => { ctx.beginPath(); ctx.roundRect(0, 0, pw, ph, 10); };
  ctx.save();
  edge();
  ctx.clip();
  drawSingleClipContent(ctx, isWindow(c) ? Object.assign({}, c, { keyframes: undefined, posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1 }) : c, localMs, pw, ph);
  ctx.restore();
  if ((!c.blend || c.blend === 'normal') && !(c.back === 'none' && isCutOutNow(c))) {
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    edge();
    ctx.stroke();
  }
  ctx.restore();
}

/** The texts that are seen at a moment. One that is being typed on the picture is not drawn under it. */
const textsAt = (p, timeMs, clean) => (p.textLayers || []).filter(tl => tl.text && timeMs >= tl.startMs && timeMs < tl.startMs + tl.durationMs && (clean || tl.id !== state.typingOn));

function renderPreviewFrame(opts) {
  opts = opts || {};
  const canvas = opts.canvas || document.getElementById('previewCanvas');
  if (!canvas) return;
  const clean = !!opts.clean;
  const p = opts.project || activeProject();
  if (!p) return;

  const { w: targetW, h: targetH } = previewSize(p);
  const k = opts.scale || (opts.canvas ? 1 : previewScale(canvas, targetW, targetH));
  // Green screen is worked out pixel by pixel: in full where there is time for it.
  chromaScale = exportPictures || (clean && !exportInProgress) ? k : Math.min(k, 1.5);
  const pxW = Math.round(targetW * k);
  const pxH = Math.round(targetH * k);
  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const W = targetW;
  const H = targetH;
  ctx.fillStyle = '#05070B';
  ctx.fillRect(0, 0, W, H);

  const timeMs = opts.timeMs !== undefined ? opts.timeMs : state.timeMs;

  let behindDrawn = false;

  // 1. Main Video Track + Transitions
  if (!state.trackMuted.video) {
    const { active, prev } = mainTrackAt(p, timeMs);
    if (active) {
      const localMs = timeMs - active.startMs;
      const tr = active.transitionIn || 'none';
      const trMs = active.transitionMs || 600;
      if (prev) {
        // The outgoing clip goes on under the incoming one, so its movement doesn't stop at the cut.
        drawTransition(ctx, tr, Math.max(0, Math.min(1, localMs / trMs)),
          () => drawSingleClipContent(ctx, prev, timeMs - prev.startMs, W, H),
          () => drawSingleClipContent(ctx, active, localMs, W, H), W, H);
      } else {
        drawSingleClipContent(ctx, active, localMs, W, H);
      }

      // Live A/B Split-Screen Before/After Color Grading Curtain
      if (state.splitCompareMode && !clean) {
        const splitX = W * state.splitCompareRatio;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitX, H);
        ctx.clip();
        drawSingleClipContent(ctx, active, localMs, W, H, true);
        ctx.restore();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(splitX, 0);
        ctx.lineTo(splitX, H);
        ctx.stroke();

        ctx.fillStyle = '#FF7A1A';
        ctx.beginPath();
        ctx.arc(splitX, H / 2, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('↔', splitX, H / 2 + 3.5);
      }
    }

    // Titles behind the speaker.
    const behind = state.trackMuted.text || !active ? [] : textsAt(p, timeMs, clean).filter(tl => tl.behind);
    if (behind.length) behindDrawn = drawBehindPeople(ctx, { active, prev }, timeMs, W, H, own => behind.forEach(tl => blended(own, tl.blend, c2 => drawTextLayer(c2, tl, timeMs - tl.startMs, W, H))));

    // 2. PIP & Split-Screen Overlays
    overlayClipsAt(p, timeMs).forEach(c => {
      const localMs = timeMs - c.startMs;
      if (c.splitMode && c.splitMode !== 'none') {
        ctx.save();
        ctx.beginPath();
        if (c.splitMode === 'left') ctx.rect(0, 0, W / 2, H);
        else if (c.splitMode === 'right') ctx.rect(W / 2, 0, W / 2, H);
        else if (c.splitMode === 'top') ctx.rect(0, 0, W, H / 2);
        else if (c.splitMode === 'bottom') ctx.rect(0, H / 2, W, H / 2);
        ctx.clip();
        blended(ctx, c.blend, c2 => drawSingleClipContent(c2, c, localMs, W, H));
        ctx.restore();
      } else if (c.pip) {
        blended(ctx, c.blend, c2 => (isFreeOverlay(c) ? drawSingleClipContent(c2, c, localMs, W, H) : drawWindow(c2, c, localMs, W, H)));
      }
    });
  }

  // 3. Vector Shape Overlays
  if (!state.trackMuted.shape) {
    (p.shapes || []).forEach((s) => {
      if (timeMs >= s.startMs && timeMs < s.startMs + s.durationMs) blended(ctx, s.shape === 'pixelate' ? 'normal' : s.blend, c2 => drawShape(c2, s, timeMs - s.startMs, W, H));
    });
  }

  // 4. Texts
  if (!state.trackMuted.text) {
    textsAt(p, timeMs, clean).forEach((tl) => {
      if (tl.behind && behindDrawn) return;
      blended(ctx, tl.blend, c2 => drawTextLayer(c2, tl, timeMs - tl.startMs, W, H));
    });
  }
  if (!clean) drawStageBox(ctx, p, timeMs, W, H);

  // 5. Smart Magnetic Center Alignment Guides (Cyan/Coral Crosshairs)
  if (!clean && (state.snapGuideX || state.snapGuideY)) {
    ctx.save();
    ctx.strokeStyle = '#06B6D4';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    if (state.snapGuideX) {
      ctx.beginPath();
      ctx.moveTo(W / 2, 0);
      ctx.lineTo(W / 2, H);
      ctx.stroke();
    }
    if (state.snapGuideY) {
      ctx.beginPath();
      ctx.moveTo(0, H / 2);
      ctx.lineTo(W, H / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (!clean && !state.playing) drawNotes(ctx, p, timeMs, W, H);

  // 6. Rule-of-Thirds & Social Safe Zone Grid Overlay
  if (!clean && state.showSafeGrid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H);
    ctx.moveTo((2 * W) / 3, 0); ctx.lineTo((2 * W) / 3, H);
    ctx.moveTo(0, H / 3); ctx.lineTo(W, H / 3);
    ctx.moveTo(0, (2 * H) / 3); ctx.lineTo(W, (2 * H) / 3);
    ctx.stroke();

    const area = safeAreaFor(p);
    if (area) drawSafeArea(ctx, area, W, H); // what the apps cover
    else {
      ctx.strokeStyle = 'rgba(255, 122, 26, 0.75)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
    }
    ctx.restore();
  }
}
