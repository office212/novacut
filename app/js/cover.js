/********************************************************************
 * THE COVER: a sharp picture of the video with its title, in one of several designs and in the colors of the brand.
 * What was chosen is kept in the post of the project (see post.js): coverAtMs, coverDesign, coverY, coverSize,
 * coverMain and coverInk. Everything else is worked out again whenever the cover is drawn.
 ********************************************************************/
const COVER_DESIGNS = ['shade', 'box', 'band', 'side', 'frame'];
const COVER_Y = { shade: 0.82, box: 0.76, band: 0.84, side: 0.5, frame: 0.5 }; // the middle of the title, until somebody moves it

/** The kit that a cover takes its colors, letters and logo from. */
const coverBrand = (p) => state.brands.find(x => x.id === (p.brand || {}).id) || (p.brand ? cleanBrand(p.brand) : state.brand);

/** Colors and letters of a cover, as they were chosen or as the brand has them. */
function coverLook(p, post) {
  const kit = coverBrand(p);
  const styled = p.brand || isBrandSet(kit);
  const main = post.coverMain || kit.main;
  return { kit, main, ink: post.coverInk || (styled ? kit.text : '#FFFFFF'), chosen: post.coverInk, back: kit.back, font: styled && kit.font !== 'sans' ? kit.font : 'display' };
}

/** The title as large as it can be in this width and height: { layer, box }. */
function coverTitle(ctx, p, title, font, { maxW, maxH, size }) {
  const { w: W, h: H } = previewSize(p);
  const layer = { text: title, startMs: 0, durationMs: 10000, posX: 0.5, posY: 0.5, color: '#FFFFFF', bgColor: 'transparent', font, sizeSp: Math.round(0.165 * Math.min(W, H) * 640 / H * size) };
  const fits = () => {
    const lines = breakLines(p, layer, title, 5, maxW / W);
    if (!lines) return false;
    const box = measureTextLayer(ctx, layer, H, lines);
    if (box.w > maxW || box.h > maxH) return false;
    layer.text = lines;
    return true;
  };
  while (!fits() && layer.sizeSp > 16) layer.sizeSp -= 2;
  return { layer, box: measureTextLayer(ctx, layer, H) };
}

/** The cover as a canvas. */
async function coverPicture(p, post, shortSide = 1080) {
  const { title, coverAtMs = 0, coverDesign = 'shade' } = post;
  const canvas = await pictureAt(withoutWords(p), Math.min(coverAtMs, Math.max(0, videoDurationMs(p) - 1)), shortSide);
  const { w: W, h: H } = previewSize(p);
  const S = Math.min(W, H);
  const { kit, main, ink, chosen, back, font } = coverLook(p, post);
  const ctx = canvas.getContext('2d');
  const k = canvas.width / W;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  await document.fonts.load(textFont({ font }, 30), 'אa').catch(() => {});
  const rtl = lineDirection(title || brandName(kit)) === 'rtl';
  const upright = H > W * 1.05;
  const size = post.coverSize || 1;
  let y = (post.coverY === undefined ? COVER_Y[coverDesign] : post.coverY) * H;
  /** Keeps a part of this height in the picture. */
  const within = (height, edge = S * 0.04) => { y = Math.max(height / 2 + edge, Math.min(H - height / 2 - edge, y)); };
  const write = ({ layer }, x, color, fx) => { drawTextLayer(ctx, { ...layer, color, fx, posX: x / W, posY: y / H }, 5000, W, H); };

  if (coverDesign === 'side') {
    // The picture moves aside, so what is in its middle stays in sight.
    const whole = document.createElement('canvas');
    Object.assign(whole, { width: canvas.width, height: canvas.height });
    whole.getContext('2d').drawImage(canvas, 0, 0);
    const wide = upright ? W : W * 0.46;
    const high = upright ? H * 0.36 : H;
    const x = upright || !rtl ? 0 : W - wide;
    ctx.drawImage(whole, upright ? 0 : (rtl ? -1 : 1) * W * 0.2, upright ? H * 0.16 : 0, W, H);
    ctx.fillStyle = back;
    ctx.fillRect(x, 0, wide, high);
    ctx.fillStyle = main;
    if (upright) ctx.fillRect(0, high, W, S * 0.018); else ctx.fillRect(rtl ? x - S * 0.018 : wide, 0, S * 0.018, H);
    if (title) {
      const words = coverTitle(ctx, p, title, font, { maxW: wide * 0.84, maxH: high * (upright ? 0.66 : 0.62), size });
      y = upright ? high * (post.coverY === undefined ? 0.55 : Math.max(0.35, Math.min(0.66, post.coverY))) : y;
      within(words.box.h, S * 0.12);
      write(words, x + wide / 2, readable(ink, back), 'none');
    }
    await coverLogo(ctx, kit, { W, S, x: x + wide / 2, y: S * 0.09, center: true });
    return canvas;
  }
  if (coverDesign === 'frame') {
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = main;
    ctx.lineWidth = S * 0.03;
    ctx.strokeRect(S * 0.05, S * 0.05, W - S * 0.1, H - S * 0.1);
  }
  if (title) {
    const words = coverTitle(ctx, p, title, font, { maxW: W * (coverDesign === 'frame' ? 0.76 : 0.86), maxH: H * (upright ? 0.34 : 0.46), size });
    const { w, h } = words.box;
    if (coverDesign === 'box') {
      const pad = S * 0.035;
      within(h + pad * 2);
      ctx.fillStyle = main;
      ctx.beginPath();
      ctx.roundRect((W - w) / 2 - pad * 1.4, y - h / 2 - pad, w + pad * 2.8, h + pad * 2, S * 0.03);
      ctx.fill();
      write(words, W / 2, readable(chosen || inkOn(main), main), 'none');
    } else if (coverDesign === 'band') {
      const high = h + S * 0.12;
      within(high, S * 0.05);
      ctx.fillStyle = main;
      ctx.fillRect(0, y - high / 2, W, high);
      ctx.fillStyle = back;
      ctx.fillRect(0, y - high / 2 - S * 0.014, W, S * 0.014);
      write(words, W / 2, readable(chosen || inkOn(main), main), 'none');
    } else if (coverDesign === 'frame') {
      within(h, S * 0.12);
      write(words, W / 2, ink, 'shadow');
      ctx.fillStyle = main;
      ctx.fillRect(W / 2 - S * 0.09, y + h / 2 + S * 0.03, S * 0.18, S * 0.014);
    } else {
      within(h);
      const far = H * 0.16;
      const [top, bottom] = [y - h / 2 - far, y + h / 2 + far];
      const shade = ctx.createLinearGradient(0, top, 0, bottom);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(0.4, 'rgba(0,0,0,0.66)');
      shade.addColorStop(bottom >= H ? 1 : 0.6, bottom >= H ? 'rgba(0,0,0,0.84)' : 'rgba(0,0,0,0.66)');
      if (bottom < H) shade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, top, W, bottom - top);
      write(words, W / 2, ink, 'shadow');
    }
  }
  const low = y > H * 0.5; // the logo goes where the title isn't
  const edge = S * (coverDesign === 'frame' ? 0.13 : 0.09);
  await coverLogo(ctx, kit, { W, S, x: rtl ? W - edge : edge, y: low || coverDesign === 'frame' ? edge : H - edge, rtl });
  return canvas;
}

/** The logo of the kit in a corner of the cover, or in the middle of a panel. */
async function coverLogo(ctx, kit, { W, S, x, y, rtl, center }) {
  const url = kit.logoKey && !missingMedia.has(kit.logoKey) && await mediaUrl(kit.logoKey);
  const picture = url && await loadElement(new Image(), 'load', url).catch(() => null);
  if (!picture || !picture.naturalWidth) return;
  const shape = picture.naturalWidth / picture.naturalHeight;
  const w = Math.min(W * 0.4, S * 0.13 * Math.sqrt(shape));
  const h = w / shape;
  ctx.drawImage(picture, center ? x - w / 2 : rtl ? x - w : x, y - h / 2, w, h);
}

/** Titles from what is said in a video: its own title first, then its strongest sentences. */
function coverTitles(p) {
  const shown = p.textLayers.find(tl => tl.part === 'title') || p.textLayers.find(tl => tl.text && !tl.caption && !isBrandPart(tl));
  const words = spokenWords(p).filter(w => !w.hesitation);
  let spoken = words.length ? findMoments(p, { length: videoDurationMs(p) < 60000 ? 'short' : 'usual', count: 6, words }).map(x => x.title) : [];
  if (words.length && !spoken.length) spoken = spokenThoughts(words).filter(s => s.words.length > 3).slice(0, 6).map(s => asTitle(thoughtText(s))); // too short to choose from
  const first = mainCaptions(p).find(tl => wordsIn(tl.text).length > 2);
  return [...new Set([shown && shown.text, ...spoken, !spoken.length && first && asTitle(first.text), p.name].filter(Boolean).map(x => x.replace(/\s+/g, ' ').trim().slice(0, 100)))];
}
