/********************************************************************
 * 7. REAL-TIME CANVAS VIDEO PREVIEW + TRANSFORM GIZMO + SAFE GRID
 ********************************************************************/
let chromaScale = 1;
let exportPictures = null; // clip id -> canvas: the decoded pictures of this frame, during a fast export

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

function buildCssFilter(c, forceOriginal = false) {
  if (forceOriginal) return 'none';
  const parts = [];
  const b = 1 + (c.brightness || 0);
  const ct = c.contrast !== undefined ? c.contrast : 1;
  const sat = c.saturation !== undefined ? c.saturation : 1;
  // Leave out what changes nothing: filtering a large picture takes longer than drawing it.
  if (b !== 1) parts.push(`brightness(${Math.max(0, b)})`);
  if (ct !== 1) parts.push(`contrast(${Math.max(0, ct)})`);
  if (sat !== 1) parts.push(`saturate(${Math.max(0, sat)})`);

  if (c.filter === 'bw') parts.push('grayscale(100%)');
  else if (c.filter === 'sepia') parts.push('sepia(85%)');
  else if (c.filter === 'warm') parts.push('sepia(28%) saturate(135%)');
  else if (c.filter === 'cool') parts.push('hue-rotate(185deg) saturate(118%)');
  else if (c.filter === 'vivid') parts.push('saturate(170%) contrast(114%)');
  else if (c.filter === 'vhs') parts.push('contrast(125%) saturate(85%) hue-rotate(-12deg)');
  else if (c.filter === 'film8mm') parts.push('sepia(45%) contrast(92%) brightness(105%)');

  if (c.warmth && Math.abs(c.warmth) > 0.02) {
    parts.push(`hue-rotate(${Math.round(-c.warmth * 25)}deg)`);
  }
  return parts.join(' ') || 'none';
}

function drawClipVisual(ctx, c, sourceMs, W, H) {
  if (c.type === 'color') {
    ctx.fillStyle = c.src || '#6366F1';
    ctx.fillRect(0, 0, W, H);
  } else if (c.type === 'image' || c.type === 'video') {
    const isVideo = c.type === 'video';
    const media = isVideo ? (exportPictures ? exportPictures.get(c.id) : clipVideo(c, sourceMs)) : clipImage(c);
    if (media) {
      const mw = media.videoWidth || media.naturalWidth || media.width;
      const mh = media.videoHeight || media.naturalHeight || media.height;
      const scale = Math.max(W / mw, H / mh);
      ctx.drawImage(media, (W - mw * scale) / 2, (H - mh * scale) / 2, mw * scale, mh * scale);
    } else {
      drawMissingMedia(ctx, c, W, H);
    }
  } else {
    drawProceduralScene(ctx, c.scenePreset || 'neonCity', sourceMs, W, H);
  }
}

function drawSingleClipContent(ctx, c, localMs, W, H, forceOriginal = false) {
  ctx.save();
  ctx.filter = buildCssFilter(c, forceOriginal);
  // Multiply: a transition may already be fading this clip in.
  ctx.globalAlpha *= c.opacity !== undefined ? c.opacity : 1;

  const cx = W / 2 + (c.posX || 0) * (W / 2);
  const cy = H / 2 + (c.posY || 0) * (H / 2);
  ctx.translate(cx, cy);
  if (c.flipH || c.flipV) {
    ctx.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1);
  }
  if (c.rotation) {
    ctx.rotate((c.rotation * Math.PI) / 180);
  }
  const sc = c.scale || 1;
  ctx.scale(sc, sc);
  ctx.translate(-W / 2, -H / 2);

  const sourceMs = clipSourceMs(c, localMs);

  if (c.chromaKey && !forceOriginal) {
    const cw = Math.max(1, Math.round(W * chromaScale));
    const ch = Math.max(1, Math.round(H * chromaScale));
    if (!_chromaCanvas) {
      _chromaCanvas = document.createElement('canvas');
      _chromaCtx = _chromaCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (_chromaCanvas.width !== cw || _chromaCanvas.height !== ch) {
      _chromaCanvas.width = cw;
      _chromaCanvas.height = ch;
    }
    _chromaCtx.clearRect(0, 0, cw, ch);
    drawClipVisual(_chromaCtx, c, sourceMs, cw, ch);
    applyChromaKey(_chromaCanvas, cw, ch);
    ctx.drawImage(_chromaCanvas, 0, 0, W, H);
  } else {
    drawClipVisual(ctx, c, sourceMs, W, H);
  }
  ctx.restore();

  if (!forceOriginal && c.filter === 'vignette') {
    const rad = Math.max(W, H) * 0.65;
    const vg = ctx.createRadialGradient(W / 2, H / 2, rad * 0.25, W / 2, H / 2, rad);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.78)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawTransformGizmo(ctx, x, y, w, h) {
  ctx.save();
  ctx.strokeStyle = '#FF6B35';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  // 4 Corner Resize Handles
  const corners = [
    [x, y], [x + w, y],
    [x, y + h], [x + w, y + h]
  ];
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FF7A1A';
  ctx.lineWidth = 2;
  corners.forEach(([cx, cy]) => {
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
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
function renderPreviewFrame(opts) {
  opts = opts || {};
  const canvas = opts.canvas || document.getElementById('previewCanvas');
  if (!canvas) return;
  const clean = !!opts.clean;
  const p = activeProject();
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

  // 1. Main Video Track + Transitions
  if (!state.trackMuted.video) {
    const { active, prev } = mainTrackAt(p, timeMs);
    if (active) {
      const localMs = timeMs - active.startMs;
      const tr = active.transitionIn || 'none';
      const trMs = active.transitionMs || 600;
      if (prev) {
        // The outgoing clip goes on under the incoming one, so its movement doesn't stop at the cut.
        drawSingleClipContent(ctx, prev, timeMs - prev.startMs, W, H);
        const k = Math.max(0, Math.min(1, localMs / trMs));
        ctx.save();
        if (tr === 'fade') ctx.globalAlpha = k;
        else if (tr === 'slide') ctx.translate((1 - k) * W, 0);
        else if (tr === 'zoom') {
          const sc = 0.65 + 0.35 * k;
          ctx.translate(W / 2, H / 2);
          ctx.scale(sc, sc);
          ctx.translate(-W / 2, -H / 2);
          ctx.globalAlpha = k;
        } else if (tr === 'wipe') {
          ctx.beginPath();
          ctx.rect(0, 0, W * k, H);
          ctx.clip();
        } else if (tr === 'glitch') {
          ctx.translate((Math.sin(k * 30) * (1 - k)) * 22, 0);
        }
        drawSingleClipContent(ctx, active, localMs, W, H);
        ctx.restore();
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
        drawSingleClipContent(ctx, c, localMs, W, H);
        ctx.restore();
      } else if (c.pip) {
        const pw = W * 0.36;
        const ph = H * 0.36;
        const pad = 16;
        let dx = W - pw - pad, dy = H - ph - pad;
        if (c.pipCorner === 1) { dx = pad; dy = H - ph - pad; }
        else if (c.pipCorner === 2) { dx = W - pw - pad; dy = pad; }
        else if (c.pipCorner === 3) { dx = pad; dy = pad; }
        ctx.save();
        ctx.translate(dx, dy);
        ctx.beginPath();
        ctx.roundRect(0, 0, pw, ph, 10);
        ctx.clip();
        drawSingleClipContent(ctx, c, localMs, pw, ph);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(0, 0, pw, ph);
        ctx.restore();
      }
    });
  }

  // 3. Vector Shape Overlays
  if (!state.trackMuted.shape) {
    (p.shapes || []).forEach(s => {
      if (timeMs < s.startMs || timeMs >= s.startMs + s.durationMs) return;
      const cx = (s.posX || 0.5) * W;
      const cy = (s.posY || 0.5) * H;
      const sz = (s.size || 0.22) * Math.min(W, H);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(((s.rotation || 0) * Math.PI) / 180);
      ctx.strokeStyle = s.color || '#6366F1';
      ctx.fillStyle = s.color || '#6366F1';
      ctx.lineWidth = s.strokeWidth || 5;
      if (s.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, sz / 2, 0, Math.PI * 2);
        s.filled ? ctx.fill() : ctx.stroke();
      } else if (s.shape === 'rect') {
        ctx.beginPath();
        ctx.roundRect(-sz / 2, -sz / 2, sz, sz, 10);
        s.filled ? ctx.fill() : ctx.stroke();
      } else if (s.shape === 'line') {
        ctx.beginPath();
        ctx.moveTo(-sz / 2, 0);
        ctx.lineTo(sz / 2, 0);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(-sz / 2, 0);
        ctx.lineTo(sz / 2, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sz / 2, 0);
        ctx.lineTo(sz / 2 - sz * 0.28, -sz * 0.2);
        ctx.lineTo(sz / 2 - sz * 0.28, sz * 0.2);
        ctx.closePath();
        ctx.fill();
      }
      if (!clean && state.selectedType === 'shape' && state.selectedId === s.id) {
        drawTransformGizmo(ctx, -sz / 2 - 8, -sz / 2 - 8, sz + 16, sz + 16);
      }
      ctx.restore();
    });
  }

  // 4. Text Layers + Transform Gizmo
  if (!state.trackMuted.text) {
    (p.textLayers || []).forEach(tl => {
      if (!tl.text || timeMs < tl.startMs || timeMs >= tl.startMs + tl.durationMs) return;
      const localMs = timeMs - tl.startMs;
      let alpha = 1, dy = 0, scale = 1;
      let shownText = tl.text;
      const animDur = 400;
      if (tl.animIn && tl.animIn !== 'none' && localMs < animDur) {
        const k = Math.max(0, localMs / animDur);
        if (tl.animIn === 'fade') alpha = k;
        else if (tl.animIn === 'slide-up') { dy = (1 - k) * 45; alpha = k; }
        else if (tl.animIn === 'slide-down') { dy = -(1 - k) * 45; alpha = k; }
        else if (tl.animIn === 'zoom') { scale = 0.5 + 0.5 * k; alpha = k; }
        else if (tl.animIn === 'pop') { scale = k < 0.7 ? 0.3 + (k / 0.7) * 0.9 : 1.2 - ((k - 0.7) / 0.3) * 0.2; }
        else if (tl.animIn === 'typewriter') {
          shownText = tl.text.slice(0, Math.max(1, Math.floor(tl.text.length * k)));
        }
      }
      const fontPx = Math.max(12, Math.round((tl.sizeSp || 30) * (H / 640)));
      ctx.save();
      const tx = (tl.posX || 0.5) * W;
      const ty = (tl.posY || 0.5) * H + dy;
      ctx.translate(tx, ty);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontPx}px 'Heebo', 'Inter', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(shownText);
      const tw = metrics.width;
      const th = fontPx * 1.25;
      if (tl.bgColor && tl.bgColor !== 'transparent') {
        ctx.fillStyle = tl.bgColor;
        ctx.beginPath();
        ctx.roundRect(-tw / 2 - 14, -th / 2 - 4, tw + 28, th + 8, 10);
        ctx.fill();
      }
      ctx.fillStyle = tl.color || '#FFFFFF';
      ctx.fillText(shownText, 0, 0);

      if (!clean && state.selectedType === 'text' && state.selectedId === tl.id) {
        drawTransformGizmo(ctx, -tw / 2 - 18, -th / 2 - 8, tw + 36, th + 16);
      }
      ctx.restore();
    });
  }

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

    // Safe Margin Box
    ctx.strokeStyle = 'rgba(255, 122, 26, 0.75)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(W * 0.07, H * 0.08, W * 0.86, H * 0.78);
    ctx.restore();
  }
}
