/********************************************************************
 * WHERE A VIDEO GOES: the places it can be made for, each with the shape that it shows, and the part of the picture that
 * its app covers with buttons and text. Another shape is made from a copy, so the project itself never changes.
 ********************************************************************/
const PLACES = {
  youtube: { format: '16:9', icon: 'monitor', network: 'youtube' },
  short: { format: '9:16', icon: 'zap', network: 'youtube', maxMs: 180000 },
  reel: { format: '9:16', icon: 'smartphone', network: 'instagram' },
  tiktok: { format: '9:16', icon: 'music', network: 'tiktok' },
  facebook: { format: '9:16', icon: 'thumbs-up', network: 'facebook' },
  feed: { format: '4:5', icon: 'image', network: 'instagram' },
  square: { format: '1:1', icon: 'square', network: null }
};

/**
 * What an app covers over an upright video, in parts of the picture. The buttons at the right are only in its lower part. The
 * networks publish such numbers for advertisements and not for posts, and change their apps, so these are about right and no more.
 */
const SAFE_AREAS = {
  reel: { top: 0.13, bottom: 0.2, left: 0.05, right: 0.13 },
  tiktok: { top: 0.07, bottom: 0.2, left: 0.05, right: 0.13 },
  short: { top: 0.08, bottom: 0.21, left: 0.05, right: 0.16 },
  facebook: { top: 0.13, bottom: 0.2, left: 0.05, right: 0.13 }
};
const SAFE_SIDE_FROM = 0.42; // how far down the buttons at the right begin

/** The strictest of some places, or null if nothing is covered there. Without places: all of them. */
function safeAreaFor(p, places = Object.keys(SAFE_AREAS)) {
  const areas = ratioString(p.outW, p.outH) === '9:16' ? places.filter(id => Object.hasOwn(SAFE_AREAS, id)).map(id => SAFE_AREAS[id]) : [];
  return areas.length ? Object.fromEntries(['top', 'bottom', 'left', 'right'].map(side => [side, Math.max(...areas.map(a => a[side]))])) : null;
}

/** Shades what an app covers. */
function drawSafeArea(ctx, area, W, H) {
  ctx.save();
  ['rgba(0, 0, 0, 0.4)', 'rgba(255, 60, 60, 0.28)'].forEach((color) => { // dark first, so it is seen on a red picture too
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H * area.top);
    ctx.fillRect(0, H * (1 - area.bottom), W, H * area.bottom);
    ctx.fillRect(W * (1 - area.right), H * SAFE_SIDE_FROM, W * area.right, H * (1 - area.bottom - SAFE_SIDE_FROM));
  });
  ctx.strokeStyle = 'rgba(255, 122, 26, 0.85)';
  ctx.lineWidth = Math.max(1, W / 360);
  ctx.setLineDash([W / 90, W / 90]);
  ctx.beginPath();
  ctx.moveTo(0, H * area.top); ctx.lineTo(W, H * area.top);
  ctx.moveTo(0, H * (1 - area.bottom)); ctx.lineTo(W, H * (1 - area.bottom));
  ctx.stroke();
  ctx.restore();
}

/** The place a title takes, in parts of the picture: { left, right, top, bottom }. */
function textPlace(p, tl) {
  const { w: W, h: H } = previewSize(p);
  const box = measureTextLayer(document.getElementById('previewCanvas').getContext('2d'), tl, H);
  const [w, h] = [(box.w + (tl.bgColor && tl.bgColor !== 'transparent' ? 28 : 0)) / W, box.h / H];
  return { left: tl.posX - w / 2, right: tl.posX + w / 2, top: tl.posY - h / 2, bottom: tl.posY + h / 2 };
}

const isCovered = (area, b) => b.top < area.top - 0.005 || b.bottom > 1 - area.bottom + 0.005 || b.left < -0.005 || (b.right > 1 - area.right + 0.005 && b.bottom > SAFE_SIDE_FROM);
const canBeCovered = (tl) => !!(tl.text || '').trim() && !tl.keyframes && !tl.behind; // one that moves was put there on purpose

/** The titles and captions that an app would cover. */
const coveredTexts = (p, area) => (area ? p.textLayers.filter(tl => canBeCovered(tl) && isCovered(area, textPlace(p, tl))) : []);

/** Breaks the lines of a title again where they are wider than `share` of the picture, with smaller letters if it takes more than three. */
function narrowText(p, tl, share) {
  const { w: W } = previewSize(p);
  const ctx = document.getElementById('previewCanvas').getContext('2d');
  const wide = () => measureTextLayer(ctx, tl, previewSize(p).h).w + (tl.bgColor && tl.bgColor !== 'transparent' ? 28 : 0) > W * share;
  if (!wide()) return;
  const words = wordsIn(tl.text).join(' ');
  const most = Math.max(3, tl.text.split('\n').length);
  for (;;) {
    const lines = breakLines(p, tl, words, most, share - 0.08);
    if (lines) tl.text = lines;
    if ((lines && !wide()) || tl.sizeSp <= 14) return;
    tl.sizeSp = Math.max(14, Math.round(tl.sizeSp * 0.92 * 10) / 10);
  }
}

/** After the picture got another shape: no title is wider than it. */
function refitTexts(p) {
  p.textLayers.filter(tl => canBeCovered(tl)).forEach(tl => narrowText(p, tl, 0.96));
}

const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** The titles that are seen at the same time as another title or a caption: [[a, b]]. */
function togetherPairs(p) {
  const all = p.textLayers.filter(canBeCovered);
  return all.filter(tl => !tl.caption).flatMap((a, i, titles) => all.filter(b => b !== a && !titles.slice(0, i).includes(b) && a.startMs < b.startMs + b.durationMs && b.startMs < a.startMs + a.durationMs).map(b => [a, b]));
}

/** Moves what an app would cover to where it is seen. Captions all stay on one line. Returns how many were moved. */
function clearOfButtons(p, area) {
  const covered = coveredTexts(p, area);
  const apart = togetherPairs(p).filter(([a, b]) => !overlap(textPlace(p, a), textPlace(p, b)));
  const captions = covered.some(tl => tl.caption) ? p.textLayers.filter(tl => tl.caption && canBeCovered(tl)) : [];
  const into = (group) => {
    const places = group.map(tl => textPlace(p, tl));
    const [top, bottom] = [Math.min(...places.map(b => b.top)), Math.max(...places.map(b => b.bottom))];
    const down = Math.max(0, area.top - top);
    const up = Math.max(0, bottom - (1 - area.bottom));
    return down ? down : -up;
  };
  const move = (group) => {
    group.forEach((tl) => {
      const low = textPlace(p, tl).bottom > SAFE_SIDE_FROM;
      const side = low ? Math.max(area.left, area.right) : 0.03;
      narrowText(p, tl, 1 - 2 * side);
      const b = textPlace(p, tl);
      if (low && b.right > 1 - area.right) tl.posX -= b.right - (1 - area.right);
      if (b.left < 0) tl.posX = Math.max(tl.posX, (b.right - b.left) / 2);
    });
    const by = into(group);
    if (by) group.forEach((tl) => { tl.posY = Math.round(Math.max(0, Math.min(1, tl.posY + by)) * 1000) / 1000; });
  };
  // Captions above each other, such as a translation, move together.
  if (captions.length) move(captions);
  covered.filter(tl => !captions.includes(tl)).forEach(tl => move([tl]));
  // What was moved may have come over something that was clear of it: that goes up then, as far as there is room.
  apart.forEach(([a, b]) => {
    const [one, two] = [textPlace(p, a), textPlace(p, b)];
    if (!overlap(one, two)) return;
    const [upper, its, lower] = a.caption || (!b.caption && one.top > two.top) ? [b, two, one] : [a, one, two];
    if (upper.caption) return;
    upper.posY = Math.round(Math.max((its.bottom - its.top) / 2 + area.top, upper.posY - (its.bottom - lower.top) - 0.015) * 1000) / 1000;
  });
  return covered.length;
}

/**
 * A copy of a project in another shape. how: 'fill', 'blur' or 'fit' for every clip of the main track. `steps` are done to it
 * too, such as those that follow the speaker. `places`: what their apps cover is kept clear.
 */
function projectInShape(p, format, { how = 'blur', steps = [], places = null } = {}) {
  const draft = draftEdit(p);
  if (ratioString(p.outW, p.outH) !== format) draft.do('setFormat', { format, fit: how === 'follow' ? 'fill' : how });
  steps.filter(x => x.operation !== 'setFormat').forEach(x => draft.do(x.operation, x.args));
  const copy = draft.project;
  const area = places && safeAreaFor(copy, places);
  if (area) clearOfButtons(copy, area);
  return copy;
}
