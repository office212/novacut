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
const TIMELINE_COLORS = {
  dark: {
    bg: '#0B0B0D', ruler: '#121214', header: '#121214', lane: '#18181B', laneOff: '#101012', pill: '#242428', text: '#FFFFFF', text2: '#A0A0A8',
    tick: '#3F3F46', playhead: '#FFFFFF', ghost: 'rgba(255,255,255,0.28)', clip: ['#3F3F46', '#52525B'], pip: '#6D28D9'
  },
  light: {
    bg: '#FFFFFF', ruler: '#F3F3F5', header: '#F3F3F5', lane: '#ECECEF', laneOff: '#DCDCE1', pill: '#E3E3E8', text: '#111114', text2: '#5B5B64',
    tick: '#B4B4BC', playhead: '#111114', ghost: 'rgba(17,17,20,0.3)', clip: ['#52525B', '#6B6B74'], pip: '#6D28D9'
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
    ctx.roundRect(HEADER_W + 3, ln.top, W - HEADER_W - 6, ln.h, 7);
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
  ctx.font = `600 10px 'JetBrains Mono', monospace`;
  ctx.textAlign = 'left';
  const firstTick = Math.max(0, Math.floor(xToTime(scrollX + HEADER_W) / 1000 / stepSec) * stepSec - stepSec);
  for (let s = firstTick; timeToX(s * 1000) < scrollX + W; s += tickSec) {
    const x = timeToX(s * 1000);
    const major = s % stepSec === 0;
    ctx.strokeStyle = col.tick;
    ctx.lineWidth = major ? 1.3 : 0.75;
    ctx.beginPath();
    ctx.moveTo(x, major ? 6 : 15);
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
    ctx.roundRect(x + 1, top, w - 2, h, 7);
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (type === 'audio') drawWaveform(ctx, item, x, w, top, h, scrollX, scrollX + W);
    // Keep the name readable when the start of a long clip is scrolled away.
    const tx = Math.min(Math.max(x + 10, scrollX + HEADER_W + 8), x + w - 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = `700 11px 'Heebo', 'Inter', sans-serif`;
    ctx.fillText(label.slice(0, 40), Math.max(x + 8, tx), details ? top + 21 : top + h / 2 + 4);
    if (details) {
      ctx.font = `500 10px 'JetBrains Mono', monospace`;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(details, Math.max(x + 8, tx), top + 39);
    }
    ctx.restore();
    if (state.selectedType === type && state.selectedId === item.id) {
      ctx.strokeStyle = '#FF7A1A';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(x + 1, top, w - 2, h, 7);
      ctx.stroke();
      ctx.fillStyle = '#FF7A1A';
      ctx.beginPath();
      ctx.roundRect(x - 2, top + h * 0.16, 7, h * 0.68, 3);
      ctx.roundRect(x + w - 5, top + h * 0.16, 7, h * 0.68, 3);
      ctx.fill();
    }
    ctx.restore();
  };

  (p.clips || []).forEach((c, idx) => {
    const filter = c.filter && c.filter !== 'none' ? ` • ${t('filter_' + c.filter)}` : '';
    drawItem(c, 'clip', 33, 52, c.pip ? col.pip : col.clip[idx % 2], (c.pip ? 'PIP · ' : '') + (c.name || 'Clip'),
      `${(c.durationMs / 1000).toFixed(1)}s • ${c.speed || 1}x${filter}`);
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
  (p.textLayers || []).forEach(tl => drawItem(tl, 'text', 93, 32, '#0F766E', tl.text || t('shelfText')));
  (p.shapes || []).forEach(s => drawItem(s, 'shape', 131, 30, '#7C3AED', t('shape_' + s.shape)));
  (p.audioTracks || []).forEach(a => drawItem(a, 'audio', 167, 32, a.muted ? '#64748B' : (a.type === 'sfx' ? '#B45309' : '#047857'), a.name || a.type || ''));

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

  // Track names stay in place. Clicking one hides or mutes the track.
  ctx.fillStyle = col.header;
  ctx.fillRect(0, 0, HEADER_W, H);
  LANES.forEach((ln) => {
    const off = state.trackMuted[ln.key];
    ctx.fillStyle = col.pill;
    ctx.beginPath();
    ctx.roundRect(4, ln.top + 2, HEADER_W - 8, ln.h - 4, 6);
    ctx.fill();
    ctx.font = `700 11px 'Heebo', 'Inter', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = off ? '#EF4444' : col.text;
    const label = t(ln.label);
    const y = ln.top + ln.h / 2 + 4;
    ctx.fillText(label, HEADER_W / 2, y, HEADER_W - 14);
    if (off) {
      const half = Math.min(HEADER_W - 14, ctx.measureText(label).width) / 2;
      ctx.fillRect(HEADER_W / 2 - half, y - 4, half * 2, 1.5);
    }
  });
}

/** The real waveform for imported sounds; the built-in ones show their beat. */
function drawWaveform(ctx, a, x, w, top, h, fromX, toX) {
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  const peaks = a.type === 'file' ? peaksOf(a.mediaKey) : null;
  if (a.type === 'file' && !peaks) return;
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

  const hits = (p[lane.list] || []).map((item) => {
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

function trimItem(p, drag, deltaMs) {
  const item = drag.target;
  const orig = drag.orig;
  const isMainClip = drag.targetType === 'clip' && !orig.pip;
  Object.assign(item, { startMs: orig.startMs, srcStartMs: orig.srcStartMs || 0, durationMs: orig.durationMs || 4000 });
  const longest = drag.targetType === 'clip' ? maxClipDurationMs(Object.assign({}, orig, { srcStartMs: 0 })) : Infinity;
  const speed = orig.speed || 1;
  const usesSource = drag.targetType === 'clip' ? orig.type === 'video' && !orig.freezeFrame : orig.type === 'file';
  const srcStart = item.srcStartMs / speed; // timeline time available before the clip starts in its file
  const srcEnd = usesSource && drag.targetType === 'clip' ? Math.max(0, longest - srcStart - item.durationMs) : Infinity;

  if (drag.mode === 'trim-r') {
    const room = orig.reversed ? (usesSource ? srcStart : Infinity) : srcEnd;
    const end = snapMs(orig.startMs + item.durationMs + deltaMs, item.id);
    const newDur = Math.max(MIN_ITEM_MS, Math.min(item.durationMs + room, end - orig.startMs));
    if (usesSource) trimSource(item, 'end', item.durationMs - newDur);
    item.durationMs = Math.round(newDur);
  } else {
    const room = orig.reversed ? srcEnd : (usesSource ? srcStart : Infinity);
    let start = snapMs(orig.startMs + deltaMs, item.id);
    // Main clips sit side by side, so only their length changes and there may be nothing to the left.
    if (isMainClip && deltaMs < 0) start = orig.startMs + deltaMs;
    let cut = Math.min(item.durationMs - MIN_ITEM_MS, start - orig.startMs);
    cut = Math.max(cut, -room, isMainClip ? -Infinity : -orig.startMs);
    if (usesSource) trimSource(item, 'start', cut);
    item.startMs = Math.round(orig.startMs + cut);
    item.durationMs = Math.round(item.durationMs - cut);
  }
  if (isMainClip) relayoutMainClips(p);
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
      tlDrag = { undoPushed: false, mode: hit.mode, targetType: hit.type, target: hit.item, startX: x, orig: Object.assign({}, hit.item) };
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
    if (!tlDrag.undoPushed) {
      if (Math.abs(x - tlDrag.startX) < 3) return;
      // Nothing has moved yet: save an undo step now, so a plain click doesn't add one.
      pushUndo();
      tlDrag.undoPushed = true;
    }
    const deltaMs = Math.round(((x - tlDrag.startX) / state.pxPerSec) * 1000);
    if (tlDrag.mode !== 'move') {
      trimItem(p, tlDrag, deltaMs);
    } else if (tlDrag.targetType !== 'clip' || tlDrag.target.pip) {
      tlDrag.target.startMs = snapMs(Math.max(0, tlDrag.orig.startMs + deltaMs), tlDrag.target.id);
    }
    renderPreviewFrame();
    renderTimeline();
  });

  const endDrag = (e) => {
    if (!tlDrag) return;
    const drag = tlDrag;
    tlDrag = null;
    state.activeSnapMs = -1;
    if (drag.seekOnTap && e.type === 'pointerup') seekTo(drag.tapX);
    if (drag.undoPushed) saveProjects();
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
