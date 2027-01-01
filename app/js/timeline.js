/********************************************************************
 * TIMELINE: only the visible part is drawn, so projects of any length stay sharp and fast
 ********************************************************************/
const HEADER_W = 76;
const RULER_H = 26;
const TIMELINE_H = 208;
const MIN_ITEM_MS = 500;
const LANES = [
  { key: 'video', type: 'clip', list: 'clips', label: 'laneVideo', top: 32, h: 54 },
  { key: 'text', type: 'text', list: 'textLayers', label: 'shelfText', top: 92, h: 34 },
  { key: 'shape', type: 'shape', list: 'shapes', label: 'laneShapes', top: 130, h: 32 },
  { key: 'audio', type: 'audio', list: 'audioTracks', label: 'shelfAudio', top: 166, h: 34 }
];
// The colors of the blocks: the same in both themes, with white text on them at 4.5:1 or more.
const BLOCK_COLORS = { video: '#52525B', pip: '#6D28D9', text: '#2563EB', shape: '#7C3AED', audio: '#047857', sfx: '#B45309', off: '#5B6472' };
const TIMELINE_COLORS = {
  dark: {
    bg: '#08080A', ruler: '#111114', header: '#111114', lane: '#131317', laneOff: '#0C0C0F', line: '#26262C', text: '#F6F6F8', text2: '#A7A7B2',
    tick: '#3D3D47', playhead: '#FFFFFF', ghost: 'rgba(255,255,255,0.35)', off: '#FF8A8A'
  },
  light: {
    bg: '#EDEDF0', ruler: '#FBFBFC', header: '#FBFBFC', lane: '#E4E4E9', laneOff: '#D6D6DD', line: '#DCDCE2', text: '#131316', text2: '#565660',
    tick: '#BDBDC7', playhead: '#131316', ghost: 'rgba(19,19,22,0.35)', off: '#B91C1C'
  }
};
let tlDrag = null;

function timelineWrap() {
  return document.getElementById('timelineScrollWrap');
}

// Timeline positions are in "content" pixels: 0 is the left edge of the track names, before scrolling.
function timeToX(ms) {
  return HEADER_W + (ms / 1000) * state.pxPerSec;
}

function xToTime(x) {
  return Math.max(0, Math.round(((x - HEADER_W) / state.pxPerSec) * 1000));
}

function snapMs(rawMs, excludeId) {
  state.activeSnapMs = -1;
  if (!state.snapEnabled) return Math.max(0, rawMs);
  const p = activeProject();
  if (!p) return Math.max(0, rawMs);
  const thresholdMs = Math.max(45, Math.round((8 / state.pxPerSec) * 1000));
  let best = rawMs;
  let bestDist = thresholdMs + 1;

  const pts = [0, ...(p.markers || [])];
  if (excludeId) pts.push(state.timeMs); // the playhead can't snap to itself
  (p.clips || []).forEach(c => {
    if (c.id !== excludeId) pts.push(c.startMs, c.startMs + c.durationMs);
  });
  pts.forEach(pt => {
    const dist = Math.abs(rawMs - pt);
    if (dist < bestDist) {
      bestDist = dist;
      best = pt;
      state.activeSnapMs = pt;
    }
  });
  return Math.max(0, best);
}

const CLIP_ROW = { top: 33, h: 52 };
const OVER_H = 24; // of a picture in picture that lies over other clips

/** Where the clips are in their lane. A picture in picture, such as a logo for the whole video, leaves room for what is under it. */
function clipRows(p) {
  const over = (p.clips || []).filter(c => c.pip);
  const main = over.length ? p.clips.filter(c => !c.pip) : [];
  const together = (a, b) => a.startMs < b.startMs + b.durationMs && b.startMs < a.startMs + a.durationMs;
  return (c) => {
    if (!over.length || !(c.pip ? main : over).some(x => together(c, x))) return CLIP_ROW;
    return c.pip ? { top: CLIP_ROW.top, h: OVER_H } : { top: CLIP_ROW.top + OVER_H + 1, h: CLIP_ROW.h - OVER_H - 1 };
  };
}

function renderTimeline() {
  const canvas = document.getElementById('timelineCanvas');
  const wrap = timelineWrap();
  const p = activeProject();
  if (!canvas || !wrap || !p) return;

  const W = wrap.clientWidth || 680;
  const H = TIMELINE_H;
  const contentW = Math.max(W, Math.round(timeToX(projectDurationMs(p)) + 180));
  const spacer = document.getElementById('timelineSpacer');
  if (spacer.style.width !== contentW + 'px') spacer.style.width = contentW + 'px';
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
  }

  const scrollX = wrap.scrollLeft;
  const col = TIMELINE_COLORS[state.theme] || TIMELINE_COLORS.dark;
  const ctx = canvas.getContext('2d');
  const visible = (x, w) => x + w > scrollX + HEADER_W - 20 && x < scrollX + W + 20;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = col.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = col.ruler;
  ctx.fillRect(0, 0, W, RULER_H);
  LANES.forEach((ln) => {
    ctx.fillStyle = state.trackMuted[ln.key] ? col.laneOff : col.lane;
    ctx.beginPath();
    ctx.rect(HEADER_W, ln.top - 1, W - HEADER_W, ln.h + 2);
    ctx.fill();
  });

  // Everything that scrolls
  ctx.save();
  ctx.beginPath();
  ctx.rect(HEADER_W, 0, W - HEADER_W, H);
  ctx.clip();
  ctx.translate(-scrollX, 0);

  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const stepSec = steps.find(s => s * state.pxPerSec >= 56) || 600;
  const tickSec = stepSec >= 5 ? stepSec / 5 : 1;
  ctx.font = `500 12px 'JetBrains Mono', monospace`;
  ctx.textAlign = 'left';
  const firstTick = Math.max(0, Math.floor(xToTime(scrollX + HEADER_W) / 1000 / stepSec) * stepSec - stepSec);
  for (let s = firstTick; timeToX(s * 1000) < scrollX + W; s += tickSec) {
    const x = timeToX(s * 1000);
    const major = s % stepSec === 0;
    ctx.strokeStyle = col.tick;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, major ? 8 : 19);
    ctx.lineTo(x, RULER_H);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = col.text2;
      ctx.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, x + 4, 16);
    }
  }

  (p.markers || []).forEach(m => {
    const mx = timeToX(m);
    ctx.fillStyle = '#FF7A1A';
    ctx.beginPath();
    ctx.moveTo(mx, 4);
    ctx.lineTo(mx + 5, 11);
    ctx.lineTo(mx, 18);
    ctx.lineTo(mx - 5, 11);
    ctx.closePath();
    ctx.fill();
  });

  // A block with its label clipped inside it
  const drawItem = (item, type, top, h, fill, label, details) => {
    const x = timeToX(item.startMs);
    const w = Math.max(16, ((item.durationMs || 4000) / 1000) * state.pxPerSec);
    if (!visible(x, w)) return;
    ctx.save();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x + 1, top, w - 2, h, 6);
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (type === 'audio') {
      drawWaveform(ctx, item, x, w, top, h, scrollX, scrollX + W);
      drawFades(ctx, item, x, w, top, h);
    } else if (type === 'clip') {
      drawClipStrip(ctx, item, x, w, top, h, scrollX + HEADER_W, scrollX + W);
    }
    // Keep the name readable when the start of a long clip is scrolled away.
    const tx = Math.min(Math.max(x + 10, scrollX + HEADER_W + 8), x + w - 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = `600 12px 'Heebo', 'Inter', sans-serif`;
    const name = [...label.slice(0, 80)].slice(0, 40).join('');
    const nameY = details ? top + 21 : top + h / 2 + 4;
    const nameX = Math.max(x + 8, tx);
    ctx.direction = lineDirection(name); // Hebrew with English or numbers in it keeps its order
    if (ctx.direction === 'rtl' && nameX + ctx.measureText(name).width > x + w - 8) { // too long: its first words are on the right
      ctx.textAlign = 'right';
      ctx.fillText(name, x + w - 8, nameY);
      ctx.textAlign = 'left';
    } else {
      ctx.fillText(name, nameX, nameY);
    }
    ctx.direction = 'ltr';
    if (details) {
      ctx.font = `500 12px 'JetBrains Mono', monospace`;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(details, Math.max(x + 8, tx), top + 39);
    }
    ctx.restore();
    if (state.selectedType === type && state.selectedId === item.id) {
      ctx.strokeStyle = '#FF7A1A';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(x + 1, top, w - 2, h, 6);
      ctx.stroke();
      ctx.fillStyle = '#FF7A1A';
      ctx.beginPath();
      ctx.roundRect(x - 2, top + h * 0.16, 7, h * 0.68, 3);
      ctx.roundRect(x + w - 5, top + h * 0.16, 7, h * 0.68, 3);
      ctx.fill();
    }
    if (touched && touched.ids.has(item.id)) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#38BDF8';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.roundRect(x + 2, top + 1, Math.max(4, w - 4), h - 2, 6);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Keyframes: a small diamond at each one.
  const drawKeys = (item, y) => (item.keyframes || []).forEach((k) => {
    const kx = timeToX(item.startMs + Math.min(k.t, item.durationMs));
    if (!visible(kx, 1)) return;
    ctx.save();
    ctx.translate(Math.max(timeToX(item.startMs) + 6, Math.min(timeToX(item.startMs + item.durationMs) - 6, kx)), y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#FF7A1A';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-3, -3, 6, 6);
    ctx.strokeRect(-3, -3, 6, 6);
    ctx.restore();
  });
  const rowOf = clipRows(p);
  (p.clips || []).forEach((c) => {
    const filter = c.filter && c.filter !== 'none' ? ` • ${t('filter_' + c.filter)}` : '';
    const { top, h } = rowOf(c);
    drawItem(c, 'clip', top, h, c.pip ? BLOCK_COLORS.pip : BLOCK_COLORS.video, (c.pip ? 'PIP · ' : '') + (c.name || 'Clip'),
      h < CLIP_ROW.h ? '' : `${(c.durationMs / 1000).toFixed(1)}s • ${c.speed || 1}x${filter}`);
    drawKeys(c, top + h - 8);
  });
  (p.clips || []).forEach((c) => {
    if (c.pip || !c.transitionIn || c.transitionIn === 'none' || !(c.startMs > 0)) return;
    const x = timeToX(c.startMs);
    if (!visible(x, 1)) return;
    ctx.fillStyle = '#FF7A1A';
    ctx.beginPath();
    ctx.moveTo(x, 50);
    ctx.lineTo(x + 9, 59);
    ctx.lineTo(x, 68);
    ctx.lineTo(x - 9, 59);
    ctx.closePath();
    ctx.fill();
  });
  (p.textLayers || []).forEach(tl => {
    if (tl.under) return;
    drawItem(tl, 'text', 93, 32, BLOCK_COLORS.text, tl.text || t('shelfText'));
    drawKeys(tl, 93 + 32 - 7);
  });
  (p.shapes || []).forEach(s => {
    drawItem(s, 'shape', 131, 30, BLOCK_COLORS.shape, t('shape_' + s.shape));
    drawKeys(s, 131 + 30 - 7);
  });
  (p.audioTracks || []).forEach(a => drawItem(a, 'audio', 167, 32, BLOCK_COLORS[a.muted ? 'off' : a.type === 'sfx' ? 'sfx' : 'audio'], a.name || a.type || ''));

  // What is proposed, before it is done: cuts in red, zooms in orange.
  if (proposal) joinRanges(proposal.items.filter(x => x.on)).forEach(({ fromMs, toMs }) => {
    const x = timeToX(fromMs);
    const w = Math.max(2, timeToX(toMs) - x);
    if (!visible(x, w)) return;
    ctx.fillStyle = proposal.kind === 'zooms' ? 'rgba(255,122,26,0.35)' : 'rgba(220,38,38,0.45)';
    ctx.fillRect(x, RULER_H, w, H - RULER_H);
    ctx.fillStyle = proposal.kind === 'zooms' ? '#FF7A1A' : '#DC2626';
    ctx.fillRect(x, RULER_H, w, 3);
  });

  const line = (x, color, width, from, dash) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    ctx.moveTo(x, from);
    ctx.lineTo(x, H);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (state.activeSnapMs >= 0) line(timeToX(state.activeSnapMs), '#FF7A1A', 1.8, RULER_H);
  if (state.hoverTimelineMs >= 0 && !tlDrag) line(timeToX(state.hoverTimelineMs), col.ghost, 1, 0, [3, 3]);

  const px = timeToX(state.timeMs);
  line(px, col.playhead, 2.2, 0);
  ctx.fillStyle = '#FF7A1A';
  ctx.beginPath();
  ctx.moveTo(px - 7, 0);
  ctx.lineTo(px + 7, 0);
  ctx.lineTo(px + 7, 10);
  ctx.lineTo(px, 16);
  ctx.lineTo(px - 7, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Track names stay in place, each with the color of its blocks. Clicking one hides or mutes the track.
  ctx.fillStyle = col.header;
  ctx.fillRect(0, 0, HEADER_W, H);
  ctx.fillStyle = col.line;
  ctx.fillRect(HEADER_W - 1, 0, 1, H);
  ctx.fillRect(0, RULER_H, W, 1);
  LANES.forEach((ln) => {
    const off = state.trackMuted[ln.key];
    ctx.fillStyle = off ? col.tick : ln.key === 'video' ? '#FF7A1A' : BLOCK_COLORS[ln.key];
    ctx.beginPath();
    ctx.roundRect(8, ln.top + 7, 3, ln.h - 14, 1.5);
    ctx.fill();
    ctx.font = `600 12px 'Heebo', 'Inter', sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = off ? col.off : col.text;
    const label = t(ln.label);
    const y = ln.top + ln.h / 2 + 4;
    const room = HEADER_W - 26;
    ctx.fillText(label, 18, y, room);
    if (off) ctx.fillRect(18, y - 4, Math.min(room, ctx.measureText(label).width), 1.5);
  });
}

/** The slopes of a sound that fades in or out. */
function drawFades(ctx, a, x, w, top, h) {
  const px = (ms) => Math.min(w, (ms / 1000) * state.pxPerSec);
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  if (a.fadeInMs > 0) {
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + px(a.fadeInMs), top);
    ctx.lineTo(x, top + h);
    ctx.fill();
  }
  if (a.fadeOutMs > 0) {
    ctx.beginPath();
    ctx.moveTo(x + w, top);
    ctx.lineTo(x + w - px(a.fadeOutMs), top);
    ctx.lineTo(x + w, top + h);
    ctx.fill();
  }
}

/********************************************************************
 * FILMSTRIP: small pictures of every clip along the video lane
 ********************************************************************/
const THUMB_H = 96;
const clipThumbs = new Map();   // key -> canvas
const thumbJobs = [];           // video pictures still to make: { key, sec, id, h }
const thumbVideos = new Map();  // media key -> a player used only for these pictures
let thumbBusy = false;
let thumbRedraw = 0;

function thumbCanvas(w, h, paint) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  paint(cv.getContext('2d'), cv.width, cv.height);
  return cv;
}

function redrawTimelineSoon() {
  if (state.view === 'home') paintProjectCovers();
  if (thumbRedraw || state.view !== 'editor') return;
  thumbRedraw = requestAnimationFrame(() => { thumbRedraw = 0; renderTimeline(); });
}

async function makeVideoThumbs() {
  if (thumbBusy) return;
  thumbBusy = true;
  while (thumbJobs.length) {
    const job = thumbJobs.shift();
    try {
      let v = thumbVideos.get(job.key);
      if (!v) {
        const url = await mediaUrl(job.key);
        if (!url) continue;
        v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        await loadElement(v, 'loadeddata', url);
        thumbVideos.set(job.key, v);
        if (thumbVideos.size > 3) {
          const [oldKey, old] = thumbVideos.entries().next().value;
          thumbVideos.delete(oldKey);
          old.removeAttribute('src');
          old.load();
        }
      }
      if (Math.abs(v.currentTime - job.sec) > 0.01) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 1500);
          v.onseeked = () => { clearTimeout(timer); resolve(); };
          v.currentTime = job.sec;
        });
      }
      if (!v.videoWidth) continue;
      clipThumbs.set(job.id, thumbCanvas(job.h * v.videoWidth / v.videoHeight, job.h, (ctx, w, h) => ctx.drawImage(v, 0, 0, w, h)));
      redrawTimelineSoon();
    } catch (e) {
      // A file that can't be opened simply has no pictures.
    }
  }
  thumbBusy = false;
}

function wantVideoThumb(key, sec, id, h) {
  if (!key || missingMedia.has(key) || exportInProgress || thumbJobs.some(j => j.id === id)) return;
  thumbJobs.push({ key, sec, id, h });
  makeVideoThumbs();
}

/** A larger picture of a clip, for the cover of its project, or null while it is being made. */
function clipCover(c, w, h) {
  if (c.type === 'image') return clipImage(c) || null;
  if (c.type === 'video') {
    const key = mediaKeyOf(c);
    const sec = ((c.srcStartMs || 0) + Math.min(1000, c.durationMs / 2)) / 1000;
    const id = `cover:${key}:${sec}`;
    if (!clipThumbs.has(id)) wantVideoThumb(key, sec, id, h);
    return clipThumbs.get(id) || null;
  }
  return thumbCanvas(w, h, (ctx) => {
    if (c.type !== 'color') return drawProceduralScene(ctx, c.scenePreset || 'neonCity', 1200, w, h);
    ctx.fillStyle = c.src || '#6366F1';
    ctx.fillRect(0, 0, w, h);
  });
}

/** A small picture of a clip at a moment of its source, or null while it is being made. */
function clipThumb(c, sourceMs) {
  if (clipThumbs.size > 600) clipThumbs.clear();
  if (c.type === 'image') {
    const id = 'img:' + c.imgKey;
    if (!clipThumbs.has(id)) {
      const img = clipImage(c);
      if (!img) return null;
      clipThumbs.set(id, thumbCanvas(THUMB_H * img.naturalWidth / img.naturalHeight, THUMB_H, (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h)));
    }
    return clipThumbs.get(id);
  }
  if (c.type === 'video') {
    const key = mediaKeyOf(c);
    // At most 120 pictures of a file, however long it is.
    const step = Math.max(1, Math.ceil(sourceLengthMs(c) / 1000 / 120));
    const sec = Math.floor(sourceMs / 1000 / step) * step;
    const id = `vid:${key}:${sec}`;
    if (clipThumbs.has(id)) return clipThumbs.get(id);
    wantVideoThumb(key, sec + 0.05, id, THUMB_H);
    return clipThumbs.get(`vid:${key}:0`) || null;
  }
  if (c.type === 'color') return null;
  const preset = c.scenePreset || 'neonCity';
  const id = `scene:${preset}:${Math.floor(sourceMs / 700)}`;
  if (!clipThumbs.has(id)) {
    clipThumbs.set(id, thumbCanvas(THUMB_H * 0.75, THUMB_H, (ctx, w, h) => drawProceduralScene(ctx, preset, Math.floor(sourceMs / 700) * 700, w, h)));
  }
  return clipThumbs.get(id);
}

/** Fills a clip on the timeline with its pictures, darker at the top where its name goes. */
function drawClipStrip(ctx, c, x, w, top, h, fromX, toX) {
  if (c.type === 'color') {
    ctx.fillStyle = c.src || '#6366F1';
    ctx.fillRect(x, top, w, h);
  } else {
    const p = activeProject();
    const tileW = Math.max(26, Math.round(h * p.outW / p.outH));
    for (let i = Math.max(0, Math.floor((fromX - x) / tileW)); x + i * tileW < Math.min(x + w, toX); i++) {
      const localMs = Math.min(c.durationMs, ((i + 0.5) * tileW / state.pxPerSec) * 1000);
      const thumb = clipThumb(c, clipSourceMs(c, localMs));
      if (!thumb) continue;
      // Cut the middle out of the picture, in the shape of the tile.
      const k = Math.max(tileW / thumb.width, h / thumb.height);
      const sw = tileW / k;
      const sh = h / k;
      ctx.drawImage(thumb, (thumb.width - sw) / 2, (thumb.height - sh) / 2, sw, sh, x + i * tileW, top, tileW, h);
    }
  }
  const shade = ctx.createLinearGradient(0, top, 0, top + h);
  shade.addColorStop(0, 'rgba(0,0,0,0.72)');
  shade.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = shade;
  ctx.fillRect(x, top, w, h);
}

/** The real waveform for imported sounds; the built-in ones show their beat. */
function drawWaveform(ctx, a, x, w, top, h, fromX, toX) {
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  const key = soundKeyOf(a);
  const peaks = key ? (soundBuffer(a) ? peaksOf(key) : null) : null;
  if (key && !peaks) return;
  const first = Math.max(0, Math.floor((fromX - x) / 4));
  for (let i = first; x + i * 4 < Math.min(x + w, toX); i++) {
    const ms = (i * 4 / state.pxPerSec) * 1000;
    const level = peaks
      ? peaks[Math.floor(((a.srcStartMs || 0) + ms) / 50) % Math.max(1, peaks.length)] || 0
      : Math.max(0.08, 0.7 * (1 - ((a.startMs + ms) % 480) / 320));
    const bh = Math.max(2, level * (h - 6));
    ctx.fillRect(x + i * 4, top + (h - bh) / 2, 2.2, bh);
  }
}

/** x and y are content pixels; viewX is measured from the visible left edge. */
function hitTestTimeline(x, y, viewX) {
  const p = activeProject();
  if (!p) return null;
  const lane = LANES.find(ln => y >= ln.top && y <= ln.top + ln.h);
  if (!lane) return null;
  if (viewX < HEADER_W) return { mode: 'toggle-track', track: lane.key };

  const rowOf = lane.type === 'clip' ? clipRows(p) : null;
  const hits = (p[lane.list] || []).map((item) => {
    if (rowOf && (y < rowOf(item).top - 1 || y > rowOf(item).top + rowOf(item).h)) return null;
    if (item.under) return null; // a translation goes with its caption
    const x1 = timeToX(item.startMs);
    const x2 = timeToX(item.startMs + (item.durationMs || 4000));
    if (x < x1 - 8 || x > x2 + 8) return null;
    // The middle of a short block still moves it.
    const edge = Math.min(12, Math.max(4, (x2 - x1) / 4));
    const mode = x - x1 <= edge ? 'trim-l' : x2 - x <= edge ? 'trim-r' : 'move';
    const selected = state.selectedType === lane.type && state.selectedId === item.id;
    return { type: lane.type, item, mode, selected, inside: x >= x1 && x <= x2 };
  }).filter(Boolean);
  // The selected block first, then the one really under the pointer, then the one on top.
  return hits.find(h => h.selected) || hits.filter(h => h.inside).pop() || hits.pop() || null;
}

let touched = null; // { ids, until }: what an agent just did, lit up for a moment

/** Shows where an agent is at work: the playhead goes there, and what it touched is lit up. */
function followAgent({ ids, atMs }) {
  touched = { ids, until: performance.now() + 1800 };
  setTimeout(() => { if (touched && performance.now() >= touched.until) { touched = null; if (state.view === 'editor') renderTimeline(); } }, 1900);
  if (atMs === undefined || state.playing || !agentSettings().follow || typingIn('body')) return;
  state.timeMs = Math.max(0, Math.min(videoDurationMs(activeProject()) - 1, atMs));
  followPlayhead();
}

/** Keeps the playhead on screen. */
function followPlayhead() {
  const wrap = timelineWrap();
  const x = timeToX(state.timeMs) - wrap.scrollLeft;
  if (x < HEADER_W || x > wrap.clientWidth - 24) wrap.scrollLeft = Math.max(0, timeToX(state.timeMs) - HEADER_W - 40);
}

function setZoom(pxPerSec) {
  const wrap = timelineWrap();
  // Zoom around the playhead.
  const viewX = Math.max(HEADER_W, Math.min(wrap.clientWidth - 24, timeToX(state.timeMs) - wrap.scrollLeft));
  state.pxPerSec = Math.max(2, Math.min(200, pxPerSec));
  renderTimeline();
  wrap.scrollLeft = Math.max(0, timeToX(state.timeMs) - viewX);
  renderTimeline();
}

/** Moves the dragged block, or the edge of it that is held, by `deltaMs` from where the drag began. */
function dragItem(drag, deltaMs) {
  const { type, orig, mode } = drag;
  const how = { gesture: drag, save: false };
  const isMain = type === 'clip' && !orig.pip;
  if (mode === 'move') { // clips of the main track follow one another: they can't be put anywhere
    if (!isMain) edit('moveItem', { itemId: orig.id, startMs: Math.max(0, Math.round(snapMs(Math.max(0, orig.startMs + deltaMs), orig.id))) }, how);
    return;
  }
  const edge = mode === 'trim-l' ? 'start' : 'end';
  const was = orig.durationMs || 4000;
  const endMs = orig.startMs + was;
  const room = Math.min(roomToGrow(orig, type, edge), edge === 'start' && !isMain ? orig.startMs : Infinity);
  // Main clips sit side by side, so only their length changes and there may be nothing to the left to snap to.
  const wanted = edge === 'end' ? snapMs(endMs + deltaMs, orig.id) - orig.startMs
    : endMs - (isMain && deltaMs < 0 ? orig.startMs + deltaMs : snapMs(orig.startMs + deltaMs, orig.id));
  const durationMs = Math.round(Math.max(Math.min(MIN_ITEM_MS, was), Math.min(Math.floor(was + room), wanted)));
  edit('trimItem', { itemId: orig.id, edge, durationMs }, how);
}

function initTimeline() {
  const canvas = document.getElementById('timelineCanvas');
  const wrap = timelineWrap();
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    const viewX = e.clientX - r.left;
    return { viewX, x: viewX + wrap.scrollLeft, y: e.clientY - r.top };
  };
  const seekTo = (x) => {
    const p = activeProject();
    if (state.playing) pausePlayback();
    state.timeMs = snapMs(Math.min(projectDurationMs(p), xToTime(Math.max(HEADER_W, x))), null);
    refreshEditorUI();
  };

  wrap.addEventListener('scroll', () => renderTimeline());
  window.addEventListener('resize', () => { if (state.view === 'editor') renderTimeline(); });

  canvas.addEventListener('pointerdown', (e) => {
    const p = activeProject();
    if (!p || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const { x, y, viewX } = point(e);
    const hit = y > RULER_H + 4 ? hitTestTimeline(x, y, viewX) : null;
    if (hit && hit.mode === 'toggle-track') {
      state.trackMuted[hit.track] = !state.trackMuted[hit.track];
      refreshEditorUI();
      return;
    }
    if (viewX < HEADER_W) return;
    if (hit) {
      state.selectedType = hit.type;
      state.selectedId = hit.item.id;
    }
    // A finger on the lanes scrolls, except when it moves or trims the block that is selected.
    const movable = hit && (hit.mode !== 'move' || hit.type !== 'clip' || hit.item.pip);
    if (y > RULER_H + 4 && e.pointerType !== 'mouse' && !(movable && hit.selected)) {
      tlDrag = { mode: 'pan', startX: e.clientX, startScroll: wrap.scrollLeft, seekOnTap: !hit, tapX: x };
    } else if (hit) {
      tlDrag = { moved: false, mode: hit.mode, type: hit.type, startX: x, orig: Object.assign({}, hit.item) };
    } else {
      tlDrag = { mode: 'scrub' };
      seekTo(x);
      return;
    }
    refreshEditorUI();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (tlDrag || e.pointerType !== 'mouse') return;
    const { x, y, viewX } = point(e);
    state.hoverTimelineMs = viewX >= HEADER_W ? xToTime(x) : -1;
    const hit = hitTestTimeline(x, y, viewX);
    canvas.style.cursor = !hit || hit.mode === 'toggle-track' ? 'pointer' : hit.mode === 'move' ? 'grab' : 'ew-resize';
    renderTimeline();
  });

  canvas.addEventListener('pointerleave', () => {
    state.hoverTimelineMs = -1;
    renderTimeline();
  });

  window.addEventListener('pointermove', (e) => {
    const p = activeProject();
    if (!tlDrag || !p) return;
    const { x } = point(e);
    if (tlDrag.mode === 'pan') {
      if (Math.abs(e.clientX - tlDrag.startX) > 6) tlDrag.seekOnTap = false;
      wrap.scrollLeft = tlDrag.startScroll - (e.clientX - tlDrag.startX);
      return;
    }
    if (tlDrag.mode === 'scrub') {
      seekTo(x);
      return;
    }
    if (!tlDrag.moved && Math.abs(x - tlDrag.startX) < 3) return; // a click
    tlDrag.moved = true;
    dragItem(tlDrag, Math.round(((x - tlDrag.startX) / state.pxPerSec) * 1000));
  });

  const endDrag = (e) => {
    if (!tlDrag) return;
    const drag = tlDrag;
    tlDrag = null;
    state.activeSnapMs = -1;
    if (drag.seekOnTap && e.type === 'pointerup') seekTo(drag.tapX);
    if (drag.moved) endGesture();
    refreshEditorUI();
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  document.getElementById('btnZoomOut').addEventListener('click', () => setZoom(state.pxPerSec * 0.78));
  document.getElementById('btnZoomIn').addEventListener('click', () => setZoom(state.pxPerSec * 1.28));
  document.getElementById('btnZoomFit').addEventListener('click', () => {
    const avail = Math.max(120, wrap.clientWidth - HEADER_W - 60);
    setZoom(Math.min(180, avail / (projectDurationMs(activeProject()) / 1000)));
    wrap.scrollLeft = 0;
  });
}
