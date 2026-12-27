/********************************************************************
 * 9. INSPECTOR & ALL EDITING TOOLS (100% FUNCTIONAL + DBLCLICK RESET)
 ********************************************************************/
function getSelectedObject() {
  const p = activeProject();
  if (!p || !state.selectedId) return null;
  if (state.selectedType === 'clip') return (p.clips || []).find(x => x.id === state.selectedId);
  if (state.selectedType === 'text') return (p.textLayers || []).find(x => x.id === state.selectedId);
  if (state.selectedType === 'shape') return (p.shapes || []).find(x => x.id === state.selectedId);
  if (state.selectedType === 'audio') return (p.audioTracks || []).find(x => x.id === state.selectedId);
  return null;
}

function refreshEditorUI() {
  const p = activeProject();
  if (!p) return;
  const ratio = ratioString(p.outW, p.outH);
  document.getElementById('lblRatioBadge').textContent = ratio;
  document.getElementById('previewInfoBadge').textContent = `${ratio} • ${p.fps || 30}fps`;
  document.getElementById('btnTransportPlay').innerHTML = icon(state.playing ? 'pause' : 'play');
  document.getElementById('btnPreviewPlayOverlay').classList.toggle('hidden', state.playing);
  document.getElementById('tcCurrent').textContent = fmtTimeShort(state.timeMs);
  document.getElementById('tcTotal').textContent = fmtTimeShort(videoDurationMs(p));

  document.getElementById('btnGridToggle').classList.toggle('active', state.showSafeGrid);
  document.getElementById('btnSplitCompareToggle').classList.toggle('active', state.splitCompareMode);

  updateVuMeter(state.playing);
  renderPreviewFrame();
  renderTimeline();
  renderInspector();
}

function renderInspector() {
  const body = document.getElementById('inspectorBody');
  const tabs = document.getElementById('inspectorTabs');
  const titleEl = document.getElementById('inspectorTitle');
  const badgeEl = document.getElementById('inspectorTargetBadge');
  const iconEl = document.getElementById('inspectorIcon');
  body.innerHTML = '';
  tabs.innerHTML = '';

  const p = activeProject();
  let sel = getSelectedObject();
  if (!sel && p && p.clips && p.clips.length > 0) {
    state.selectedType = 'clip';
    state.selectedId = p.clips[0].id;
    sel = p.clips[0];
  }

  if (!sel) {
    iconEl.innerHTML = icon('sparkles');
    titleEl.textContent = t('shelfMedia');
    badgeEl.textContent = '-';
    return;
  }

  if (state.selectedType === 'clip') {
    iconEl.innerHTML = icon('film');
    titleEl.textContent = sel.name || 'Clip';
    badgeEl.textContent = `${(sel.durationMs / 1000).toFixed(1)}s`;
    tabs.classList.remove('hidden');

    const clipTabs = [
      { id: 'filter', icon: 'palette', label: t('tabFilter') },
      { id: 'adjust', icon: 'sliders-horizontal', label: t('tabAdjust') },
      { id: 'trim', icon: 'scissors', label: t('tabTrim') },
      { id: 'transform', icon: 'move', label: t('tabTransform') },
      { id: 'transition', icon: 'blend', label: t('tabTransition') },
      { id: 'speed', icon: 'gauge', label: t('tabSpeed') },
      { id: 'effects', icon: 'wand-sparkles', label: t('tabEffects') }
    ];

    clipTabs.forEach(tb => {
      const b = document.createElement('button');
      b.className = `chip-btn px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 flex items-center gap-1.5 ${state.activeClipTab === tb.id ? 'active' : ''}`;
      b.innerHTML = icon(tb.icon) + tb.label;
      b.addEventListener('click', () => {
        state.activeClipTab = tb.id;
        renderInspector();
      });
      tabs.appendChild(b);
    });

    renderClipInspectorTab(body, sel, p);
  } else if (state.selectedType === 'text') {
    iconEl.innerHTML = icon('type');
    titleEl.textContent = t('shelfText');
    badgeEl.textContent = `${(sel.durationMs / 1000).toFixed(1)}s`;
    tabs.classList.add('hidden');
    renderTextInspector(body, sel, p);
  } else if (state.selectedType === 'shape') {
    iconEl.innerHTML = icon('shapes');
    titleEl.textContent = t('shelfStickers');
    badgeEl.textContent = t('shape_' + sel.shape);
    tabs.classList.add('hidden');
    renderShapeInspector(body, sel, p);
  } else if (state.selectedType === 'audio') {
    iconEl.innerHTML = icon('music');
    titleEl.textContent = sel.name || t('shelfAudio');
    badgeEl.textContent = `${Math.round(clipVolume(sel, 1) * 100)}%`;
    tabs.classList.add('hidden');
    renderAudioInspector(body, sel, p);
  }
}

/** A slider. `opts.live` gives the value to show again when the playhead has moved (keyframed values). */
function addSliderControl(parent, label, min, max, step, value, defaultVal, unit, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'slider-row';
  wrap.innerHTML = `
    <div class="flex items-center justify-between text-xs">
      <span class="font-bold">${label}</span>
      <span class="mono font-bold text-accent" data-val>${value}${unit}</span>
    </div>
    <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${value}" />
  `;
  const input = wrap.querySelector('input');
  const valSpan = wrap.querySelector('[data-val]');
  const paint = () => input.style.setProperty('--fill', `${((input.value - min) / (max - min)) * 100}%`);
  paint();
  let undoArmed = true; // one undo step per slider gesture
  input.addEventListener('input', () => {
    if (undoArmed) { pushUndo(); undoArmed = false; }
    valSpan.textContent = `${input.value}${unit}`;
    paint();
    onChange(parseFloat(input.value));
  });
  input.addEventListener('change', () => { undoArmed = true; });
  input.addEventListener('dblclick', () => {
    pushUndo();
    input.value = defaultVal;
    valSpan.textContent = `${defaultVal}${unit}`;
    paint();
    onChange(parseFloat(defaultVal));
    undoArmed = true;
    showToast(t('resetDone'));
  });
  parent.appendChild(wrap);
  return wrap;
}

function addSectionLabel(parent, text) {
  const el = document.createElement('div');
  el.className = 'sec-label';
  el.textContent = text;
  parent.appendChild(el);
  return el;
}

/** A row of choices of which one is on. `choices` are [value, label] pairs. */
function addSegmented(parent, choices, current, onPick) {
  const row = document.createElement('div');
  row.className = 'seg';
  row.style.gridTemplateColumns = `repeat(${choices.length}, minmax(0, 1fr))`;
  choices.forEach(([value, label]) => {
    const b = document.createElement('button');
    b.className = value === current ? 'active' : '';
    b.textContent = label;
    b.addEventListener('click', () => onPick(value));
    row.appendChild(b);
  });
  parent.appendChild(row);
  return row;
}

/** Applies a change as one undo step, saves, and draws everything again. */
function commitEdit(change) {
  pushUndo();
  change();
  saveProjects();
  refreshEditorUI();
}

let lookThumbTimer = 0;
/**
 * Tiles that show the clip under the playhead in every look. They are drawn a moment after the panel,
 * so dragging the playhead stays smooth.
 */
function addLookTiles(parent, c, onPick) {
  const grid = document.createElement('div');
  grid.className = 'tile-grid';
  const p = activeProject();
  const { w: W, h: H } = previewSize(p);
  const tiles = LOOK_IDS.map((id) => {
    const b = document.createElement('button');
    b.className = `tile ${(c.filter || 'none') === id ? 'active' : ''}`;
    b.dataset.look = id;
    b.innerHTML = `<canvas width="112" height="112"></canvas><span>${t('filter_' + id)}</span>`;
    b.addEventListener('click', () => onPick(id));
    grid.appendChild(b);
    return { id, canvas: b.firstChild };
  });
  parent.appendChild(grid);
  const draw = (again) => {
    if (!grid.isConnected) return;
    // The picture of a recording may not be there on the first try, for example when the playhead
    // is on another clip: draw twice more, shortly after.
    if (c.type === 'video' && !again) [250, 900].forEach(ms => setTimeout(() => draw(true), ms));
    const localMs = clipLocalMs(c);
    videoLookOnly = true; // the thumbnails must not move the player that the preview uses
    try {
    tiles.forEach(({ id, canvas }) => {
      const ctx = canvas.getContext('2d');
      const k = canvas.width / Math.min(W, H);
      ctx.setTransform(k, 0, 0, k, (canvas.width - W * k) / 2, (canvas.height - H * k) / 2);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      drawSingleClipContent(ctx, Object.assign({}, c, { filter: id, keyframes: undefined, posX: 0, posY: 0, scale: 1, opacity: 1, chromaKey: false }), localMs, W, H);
    });
    } finally {
      videoLookOnly = false;
    }
  };
  clearTimeout(lookThumbTimer);
  lookThumbTimer = setTimeout(draw, state.playing ? 400 : 60);
  return grid;
}

/** Tiles that show each transition half way through, and play it under the pointer. */
function addTransitionTiles(parent, current, onPick) {
  const grid = document.createElement('div');
  grid.className = 'tile-grid small';
  TRANSITIONS.forEach((tr) => {
    const b = document.createElement('button');
    b.className = `tile ${current === tr ? 'active' : ''}`;
    b.dataset.transition = tr;
    b.innerHTML = `<canvas width="96" height="64"></canvas><span>${t('choice_' + tr)}</span>`;
    const canvas = b.firstChild;
    const ctx = canvas.getContext('2d');
    const draw = (k) => {
      const W = 96, H = 64;
      const fill = (a, b2) => () => {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, a);
        g.addColorStop(1, b2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (tr === 'none') { fill('#FF9A4A', '#FF5A1A')(); return; }
      drawTransition(ctx, tr, k, fill('#3F3F46', '#27272A'), fill('#FF9A4A', '#FF5A1A'), W, H);
    };
    draw(0.5);
    let raf = 0;
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || tr === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const start = performance.now();
      const step = (now) => {
        draw(Math.min(1, ((now - start) % 1300) / 900));
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    b.addEventListener('pointerleave', () => { cancelAnimationFrame(raf); draw(0.5); });
    b.addEventListener('click', () => { cancelAnimationFrame(raf); onPick(tr); });
    grid.appendChild(b);
  });
  parent.appendChild(grid);
}

function renderClipInspectorTab(body, c, p) {
  const tab = state.activeClipTab;
  const redraw = () => { saveProjects(); renderPreviewFrame(); };
  if (tab === 'trim') {
    const longest = maxClipDurationMs(c) / 1000;
    const max = isFinite(longest) ? Math.max(0.5, Math.floor(longest * 10) / 10) : Math.max(15, Math.ceil(c.durationMs / 1000));
    addSliderControl(body, t('length'), 0.5, max, 0.1, (c.durationMs / 1000).toFixed(1), Math.min(max, c.type === 'video' ? max : 3.5), 's', (v) => {
      const ms = Math.round(v * 1000);
      trimSource(c, 'end', c.durationMs - ms);
      c.durationMs = ms;
      relayoutMainClips(p);
      saveProjects();
      renderPreviewFrame();
      renderTimeline();
    });
    const btnRow = document.createElement('div');
    btnRow.className = 'grid grid-cols-2 gap-2 pt-2';
    btnRow.innerHTML = `
      <button data-act="split" class="chip-btn py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5">${icon('scissors')}${t('splitAtPlayhead')}</button>
      <button data-act="dup" class="chip-btn py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5">${icon('copy')}${t('duplicate')}</button>
    `;
    btnRow.querySelector('[data-act="split"]').addEventListener('click', splitSelectedClip);
    btnRow.querySelector('[data-act="dup"]').addEventListener('click', duplicateSelectedItem);
    body.appendChild(btnRow);
  } else if (tab === 'transform') {
    if (c.type === 'image' || c.type === 'video') {
      addSectionLabel(body, t('fitLabel'));
      addSegmented(body, [['fill', t('fit_fill')], ['blur', t('fit_blur')], ['fit', t('fit_fit')]], c.fit || 'fill',
        (v) => commitEdit(() => { c.fit = v; }));
    }
    const row = document.createElement('div');
    row.className = 'flex flex-wrap gap-1.5 pb-1';
    row.innerHTML = `
      <button data-rot class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold">${icon('rotate-cw')}${t('rotate90')}</button>
      <button data-fh class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${c.flipH ? 'active' : ''}">${icon('flip-horizontal-2')}${t('flipH')}</button>
      <button data-fv class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${c.flipV ? 'active' : ''}">${icon('flip-vertical-2')}${t('flipV')}</button>
    `;
    row.querySelector('[data-rot]').addEventListener('click', () => commitEdit(() => {
      const turn = (o) => { o.rotation = ((o.rotation || 0) + 90) % 360; };
      turn(c);
      (c.keyframes || []).forEach(turn);
    }));
    row.querySelector('[data-fh]').addEventListener('click', () => commitEdit(() => { c.flipH = !c.flipH; }));
    row.querySelector('[data-fv]').addEventListener('click', () => commitEdit(() => { c.flipV = !c.flipV; }));
    body.appendChild(row);

    const pose = clipPose(c, clipLocalMs(c));
    const moved = () => { redraw(); renderTimeline(); };
    addSliderControl(body, t('zoomScale'), 50, 250, 5, Math.round(pose.scale * 100), 100, '%', (v) => { setPoseValue(c, 'scale', v / 100); moved(); });
    addSliderControl(body, t('posX'), -100, 100, 1, Math.round(pose.posX * 100), 0, '', (v) => { setPoseValue(c, 'posX', v / 100); moved(); });
    addSliderControl(body, t('posY'), -100, 100, 1, Math.round(pose.posY * 100), 0, '', (v) => { setPoseValue(c, 'posY', v / 100); moved(); });
    addSliderControl(body, t('rotation'), -180, 180, 1, Math.round(pose.rotation > 180 ? pose.rotation - 360 : pose.rotation), 0, '°', (v) => { setPoseValue(c, 'rotation', v); moved(); });

    // Keyframes
    addSectionLabel(body, t('motionLabel'));
    const here = keyframeNear(c, clipLocalMs(c));
    const count = (c.keyframes || []).length;
    const keyRow = document.createElement('div');
    keyRow.className = 'grid grid-cols-2 gap-1.5';
    keyRow.innerHTML = `
      <button data-key class="chip-btn key-btn ${here ? 'active' : ''} py-2 px-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5">${icon('diamond')}${t(here ? 'removeKeyframe' : 'addKeyframe')}</button>
      <button data-ease class="chip-btn ${c.keyEase === 'smooth' ? 'active' : ''} py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5" ${count ? '' : 'disabled'}>${icon('spline')}${t('smoothMotion')}</button>
    `;
    keyRow.querySelector('[data-key]').addEventListener('click', () => commitEdit(() => {
      if (here) removeKeyframe(c, here); else addKeyframe(c);
    }));
    keyRow.querySelector('[data-ease]').addEventListener('click', () => commitEdit(() => { c.keyEase = c.keyEase === 'smooth' ? 'linear' : 'smooth'; }));
    body.appendChild(keyRow);
    const hint = document.createElement('p');
    hint.className = 'text-[11px] muted leading-snug';
    hint.textContent = count ? t('keyframeCount').replace('{n}', count) : t('keyframeHint');
    body.appendChild(hint);

    const presets = document.createElement('div');
    presets.className = 'grid grid-cols-3 gap-1.5';
    [['zoomIn', 'zoom-in'], ['zoomOut', 'zoom-out'], ['panLeft', 'arrow-left'], ['panRight', 'arrow-right'], ['panUp', 'arrow-up'], ['none', 'ban']].forEach(([name, ic]) => {
      const b = document.createElement('button');
      b.className = 'chip-btn py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1';
      b.dataset.motion = name;
      b.innerHTML = icon(ic) + `<span class="truncate">${t('motion_' + name)}</span>`;
      b.addEventListener('click', () => commitEdit(() => applyMotionPreset(c, name)));
      presets.appendChild(b);
    });
    body.appendChild(presets);

    addSectionLabel(body, t('soundLabel'));
    addSliderControl(body, t('clipVol'), 0, 150, 5, c.muted ? 0 : Math.round((c.volume !== undefined ? c.volume : 1) * 100), 100, '%', (v) => {
      c.volume = v / 100;
      c.muted = (v === 0);
      saveProjects();
    });
  } else if (tab === 'filter') {
    addLookTiles(body, c, (id) => commitEdit(() => { c.filter = id; }));

    const applyAllBtn = document.createElement('button');
    applyAllBtn.className = 'chip-btn w-full py-2 rounded-xl text-xs font-extrabold mt-2';
    applyAllBtn.textContent = t('applyAll');
    applyAllBtn.addEventListener('click', () => {
      pushUndo();
      (p.clips || []).forEach(cl => { cl.filter = c.filter; });
      saveProjects();
      renderTimeline();
      showToast(t('applyAll') + ' ✓');
    });
    body.appendChild(applyAllBtn);
  } else if (tab === 'adjust') {
    const slider = (label, key, min, max, scale, fallback, unit) =>
      addSliderControl(body, t(label), min, max, key === 'blur' ? 0.5 : 2, Math.round((c[key] !== undefined ? c[key] : fallback) * scale * 10) / 10, fallback * scale, unit, (v) => {
        c[key] = v / scale;
        redraw();
      });
    addSectionLabel(body, t('lightLabel'));
    slider('brightness', 'brightness', -100, 100, 100, 0, '');
    slider('contrast', 'contrast', 0, 200, 100, 1, '%');
    addSectionLabel(body, t('colorLabel'));
    slider('saturation', 'saturation', 0, 200, 100, 1, '%');
    slider('warmth', 'warmth', -100, 100, 100, 0, '');
    slider('hue', 'hue', -180, 180, 1, 0, '°');
    addSectionLabel(body, t('finishLabel'));
    slider('blurAmount', 'blur', 0, 12, 1, 0, '');
    slider('vignetteAmount', 'vignette', 0, 100, 100, 0, '%');
    slider('grainAmount', 'grain', 0, 100, 100, 0, '%');
    const pose = clipPose(c, clipLocalMs(c));
    addSliderControl(body, t('opacity'), 0, 100, 2, Math.round(pose.opacity * 100), 100, '%', (v) => {
      setPoseValue(c, 'opacity', v / 100);
      redraw();
      renderTimeline();
    });
    const rst = document.createElement('button');
    rst.className = 'chip-btn w-full py-1.5 rounded-xl text-xs font-extrabold';
    rst.textContent = t('reset');
    rst.addEventListener('click', () => commitEdit(() => {
      Object.assign(c, { brightness: 0, contrast: 1, saturation: 1, warmth: 0, hue: 0, blur: 0, vignette: 0, grain: 0, opacity: 1 });
      (c.keyframes || []).forEach((k) => { k.opacity = 1; });
    }));
    body.appendChild(rst);
  } else if (tab === 'transition') {
    addTransitionTiles(body, c.transitionIn || 'none', (tr) => commitEdit(() => { c.transitionIn = tr; }));
    addSliderControl(body, t('transitionDur'), 200, 1800, 50, c.transitionMs || 600, 600, 'ms', (v) => {
      c.transitionMs = v;
      saveProjects();
    });
    const allBtn = document.createElement('button');
    allBtn.className = 'chip-btn w-full py-2 rounded-xl text-xs font-extrabold';
    allBtn.textContent = t('applyTransitionAll');
    allBtn.addEventListener('click', () => {
      commitEdit(() => (p.clips || []).forEach((cl) => {
        if (cl.pip || !(cl.startMs > 0)) return;
        cl.transitionIn = c.transitionIn || 'none';
        cl.transitionMs = c.transitionMs || 600;
      }));
      showToast(t('applyTransitionAll') + ' ✓');
    });
    body.appendChild(allBtn);
  } else if (tab === 'speed') {
    const speeds = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 4.0];
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-4 gap-1.5';
    speeds.forEach(sp => {
      const b = document.createElement('button');
      b.className = `chip-btn py-2 rounded-xl text-xs font-extrabold ${Math.abs((c.speed || 1) - sp) < 0.02 ? 'active' : ''}`;
      b.textContent = sp + 'x';
      b.addEventListener('click', () => {
        pushUndo();
        const before = c.durationMs;
        if (c.type === 'video') {
          // Keep the same part of the file: twice the speed takes half the time.
          c.durationMs = Math.max(MIN_ITEM_MS, Math.min(Math.round(c.durationMs * (c.speed || 1) / sp), maxClipDurationMs(Object.assign({}, c, { speed: sp }))));
        }
        (c.keyframes || []).forEach((k) => { k.t = Math.round(k.t * c.durationMs / before); });
        c.speed = sp;
        relayoutMainClips(p);
        saveProjects();
        refreshEditorUI();
      });
      grid.appendChild(b);
    });
    body.appendChild(grid);
  } else if (tab === 'effects') {
    const fxRow = document.createElement('div');
    fxRow.className = 'grid grid-cols-2 gap-1.5';
    const toggles = [
      { key: 'reversed', icon: 'rewind', label: t('reverse') },
      { key: 'freezeFrame', icon: 'snowflake', label: t('freeze') },
      { key: 'pip', icon: 'picture-in-picture-2', label: t('pip') },
      { key: 'chromaKey', icon: 'pipette', label: t('chroma') }
    ];
    toggles.forEach(tg => {
      const b = document.createElement('button');
      b.className = `chip-btn py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${c[tg.key] ? 'active' : ''}`;
      b.innerHTML = icon(tg.icon) + tg.label;
      b.addEventListener('click', () => {
        pushUndo();
        c[tg.key] = !c[tg.key];
        relayoutMainClips(p);
        saveProjects();
        refreshEditorUI();
      });
      fxRow.appendChild(b);
    });
    body.appendChild(fxRow);

    if (c.pip) {
      addSectionLabel(body, t('pipCornerLabel'));
      const corners = document.createElement('div');
      corners.className = 'corner-pick';
      [3, 2, 1, 0].forEach((corner) => {
        const b = document.createElement('button');
        b.className = (c.pipCorner || 0) === corner ? 'active' : '';
        b.setAttribute('aria-label', `${t('pipCornerLabel')} ${4 - corner}`);
        b.addEventListener('click', () => commitEdit(() => { c.pipCorner = corner; }));
        corners.appendChild(b);
      });
      body.appendChild(corners);
    }

    addSectionLabel(body, t('splitScreen'));
    addSegmented(body, ['none', 'left', 'right', 'top', 'bottom'].map(sm => [sm, t('choice_' + sm)]), c.splitMode || 'none', (sm) => commitEdit(() => {
      c.splitMode = sm;
      if (sm !== 'none') c.pip = false;
    }));
  }
}

/** Swatches of ready colors and one for any color. `none` adds a swatch for no color at all. */
function addColorRow(parent, colors, current, onPick, none) {
  const row = document.createElement('div');
  row.className = 'flex items-center flex-wrap gap-1.5';
  if (none) {
    const b = document.createElement('button');
    b.className = `swatch swatch-none rounded-full ${current === 'transparent' || !current ? 'active' : ''}`;
    b.setAttribute('aria-label', t('choice_none'));
    b.addEventListener('click', () => onPick('transparent'));
    row.appendChild(b);
  }
  colors.forEach((col) => {
    const sw = document.createElement('button');
    sw.className = `swatch rounded-full ${current === col ? 'active' : ''}`;
    sw.style.backgroundColor = col;
    sw.setAttribute('aria-label', col);
    sw.addEventListener('click', () => onPick(col));
    row.appendChild(sw);
  });
  const any = document.createElement('label');
  any.className = `swatch swatch-any rounded-full ${current && current !== 'transparent' && !colors.includes(current) ? 'active' : ''}`;
  any.innerHTML = `<input type="color" value="${/^#[0-9a-f]{6}$/i.test(current || '') ? current : '#ff7a1a'}" aria-label="${t('customColor')}" />`;
  any.title = t('customColor');
  any.firstChild.addEventListener('change', (e) => onPick(e.target.value.toUpperCase()));
  row.appendChild(any);
  parent.appendChild(row);
}

function renderTextInspector(body, tl, p) {
  const input = document.createElement('textarea');
  input.rows = 2;
  input.value = tl.text || '';
  input.placeholder = t('textContent');
  input.setAttribute('aria-label', t('textContent'));
  input.className = 'surface-input w-full px-3 py-2 rounded-xl text-xs font-bold outline-none resize-none';
  let undoSaved = false; // one undo step per edit, not per letter
  input.addEventListener('focus', () => { undoSaved = false; });
  input.addEventListener('input', () => {
    if (!undoSaved) { pushUndo(); undoSaved = true; }
    tl.text = input.value;
    saveProjects();
    renderPreviewFrame();
    renderTimeline();
  });
  body.appendChild(input);

  addSegmented(body, ['sans', 'serif', 'mono', 'display'].map(f => [f, t('font_' + f)]), tl.font || 'sans', (f) => commitEdit(() => { tl.font = f; }));

  addSliderControl(body, t('textSize'), 14, 96, 1, tl.sizeSp || 32, 32, 'sp', (v) => {
    tl.sizeSp = v;
    saveProjects();
    renderPreviewFrame();
  });

  addSectionLabel(body, t('textColorLabel'));
  addColorRow(body, ['#FFFFFF', '#FFD60A', '#FF6B35', '#6366F1', '#10B981', '#EF4444', '#000000'], tl.color || '#FFFFFF', (col) => commitEdit(() => { tl.color = col; }));
  addSectionLabel(body, t('textBgLabel'));
  addColorRow(body, ['#000000', '#FFFFFF', '#6366F1', '#FF6B35', '#0F172A'], tl.bgColor || 'transparent', (col) => commitEdit(() => { tl.bgColor = col; }), true);

  addSectionLabel(body, t('textStyleLabel'));
  addSegmented(body, ['none', 'shadow', 'glow'].map(f => [f, t('fx_' + f)]), tl.fx || 'none', (f) => commitEdit(() => { tl.fx = f; }));
  addSliderControl(body, t('outline'), 0, 6, 0.5, tl.stroke || 0, 0, '', (v) => {
    tl.stroke = v;
    saveProjects();
    renderPreviewFrame();
  });

  addSectionLabel(body, t('animInLabel'));
  const aGrid = document.createElement('div');
  aGrid.className = 'grid grid-cols-4 gap-1.5';
  ['none', 'fade', 'slide-up', 'zoom', 'pop', 'bounce', 'typewriter', 'karaoke'].forEach(an => {
    const b = document.createElement('button');
    b.className = `chip-btn py-1.5 px-1 rounded-lg text-[11px] font-bold truncate ${(tl.animIn || 'none') === an ? 'active' : ''}`;
    b.dataset.anim = an;
    b.textContent = t('choice_' + an);
    b.addEventListener('click', () => commitEdit(() => { tl.animIn = an; }));
    aGrid.appendChild(b);
  });
  body.appendChild(aGrid);
  addSectionLabel(body, t('animOutLabel'));
  addSegmented(body, ['none', 'fade', 'slide-down', 'zoom'].map(an => [an, t('choice_' + an)]), tl.animOut || 'none', (an) => commitEdit(() => { tl.animOut = an; }));

  const centerBtn = document.createElement('button');
  centerBtn.className = 'chip-btn w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5';
  centerBtn.innerHTML = icon('crosshair') + t('centerLayer');
  centerBtn.addEventListener('click', () => commitEdit(() => { tl.posX = 0.5; tl.posY = 0.5; }));
  body.appendChild(centerBtn);
}

function renderShapeInspector(body, s, p) {
  addSegmented(body, ['arrow', 'circle', 'rect', 'line'].map(tp => [tp, t('shape_' + tp)]), s.shape, (tp) => commitEdit(() => { s.shape = tp; }));

  addSliderControl(body, t('shapeSize'), 10, 65, 1, Math.round((s.size || 0.25) * 100), 25, '%', (v) => {
    s.size = v / 100;
    saveProjects();
    renderPreviewFrame();
  });

  addSliderControl(body, t('rotation'), 0, 360, 5, Math.round(s.rotation || 0), 0, '°', (v) => {
    s.rotation = v;
    saveProjects();
    renderPreviewFrame();
  });
  addSliderControl(body, t('strokeWidth'), 1, 16, 1, s.strokeWidth || 5, 5, '', (v) => {
    s.strokeWidth = v;
    saveProjects();
    renderPreviewFrame();
  });
  if (s.shape === 'circle' || s.shape === 'rect') {
    addSegmented(body, [['no', t('shapeOutline')], ['yes', t('shapeFilled')]], s.filled ? 'yes' : 'no', (v) => commitEdit(() => { s.filled = v === 'yes'; }));
  }

  addColorRow(body, ['#6366F1', '#FF6B35', '#EF4444', '#10B981', '#FFD60A', '#FFFFFF'], s.color, (col) => commitEdit(() => { s.color = col; }));
}

function renderAudioInspector(body, a, p) {
  addSliderControl(body, t('clipVol'), 0, 150, 5, a.muted ? 0 : Math.round((a.volume !== undefined ? a.volume : 0.9) * 100), 90, '%', (v) => {
    a.volume = v / 100;
    a.muted = (v === 0);
    saveProjects();
    renderTimeline();
  });
  addSliderControl(body, t('length'), 0.5, Math.max(20, Math.ceil((a.sourceDurationMs || a.durationMs || 0) / 1000)), 0.5, ((a.durationMs || 4000) / 1000).toFixed(1), 5.0, 's', (v) => {
    a.durationMs = Math.round(v * 1000);
    saveProjects();
    renderTimeline();
  });
  addSectionLabel(body, t('fadesLabel'));
  const fade = (label, key) => addSliderControl(body, t(label), 0, 5, 0.1, ((a[key] || 0) / 1000).toFixed(1), 0, 's', (v) => {
    a[key] = Math.round(v * 1000);
    saveProjects();
    renderTimeline();
  });
  fade('fadeIn', 'fadeInMs');
  fade('fadeOut', 'fadeOutMs');

  const row = document.createElement('div');
  row.className = 'grid grid-cols-2 gap-1.5 pt-1';
  row.innerHTML = `
    <button data-duck class="chip-btn py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${a.duck ? 'active' : ''}" title="${t('duckHint')}">${icon('audio-lines')}<span class="truncate">${t('duck')}</span></button>
    <button data-beats class="chip-btn py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">${icon('activity')}<span class="truncate">${t('markBeats')}</span></button>
    <button data-mute class="chip-btn col-span-2 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${a.muted ? 'active' : ''}">${icon(a.muted ? 'volume-2' : 'volume-x')}${t(a.muted ? 'unmute' : 'mute')}</button>
  `;
  row.querySelector('[data-duck]').addEventListener('click', () => commitEdit(() => { a.duck = !a.duck; }));
  row.querySelector('[data-beats]').addEventListener('click', () => {
    if (!beatsOfTrack(a)) { showToast(t('stillLoading')); return; }
    let added = 0;
    commitEdit(() => { added = markBeats(p, a); });
    showToast(t('beatsMarked').replace('{n}', added));
  });
  row.querySelector('[data-mute]').addEventListener('click', () => commitEdit(() => { a.muted = !a.muted; }));
  body.appendChild(row);
}
