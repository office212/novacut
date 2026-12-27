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
  document.getElementById('ratioShape').style.setProperty('--ratio', `${p.outW} / ${p.outH}`);
  document.getElementById('previewInfoBadge').textContent = `${p.fps || 30} fps`;
  document.getElementById('btnTransportPlay').innerHTML = icon(state.playing ? 'pause' : 'play');
  document.getElementById('btnPreviewPlayOverlay').classList.toggle('hidden', state.playing);
  document.getElementById('tcCurrent').textContent = fmtTimeShort(state.timeMs);
  document.getElementById('tcTotal').textContent = fmtTimeShort(videoDurationMs(p));

  setOn(document.getElementById('btnGridToggle'), state.showSafeGrid);
  setOn(document.getElementById('btnSplitCompareToggle'), state.splitCompareMode);

  updateVuMeter(state.playing);
  renderPreviewFrame();
  renderTimeline();
  renderInspector();
}

function renderInspector() {
  // On phones the library is below this panel. While it is being used it must not jump when this panel
  // gets shorter or longer. Not every browser takes care of that, so css/editor.css turns it off and it is done here.
  const library = document.getElementById('shelfPanel');
  const before = library.getBoundingClientRect().top;
  keepFocus(document.querySelector('.area-inspector'), fillInspector);
  const moved = library.getBoundingClientRect().top - before;
  if (moved && before < window.innerHeight * 0.6) window.scrollBy(0, moved);
}

function fillInspector() {
  const body = document.getElementById('inspectorBody');
  const tabs = document.getElementById('inspectorTabs');
  const titleEl = document.getElementById('inspectorTitle');
  const badgeEl = document.getElementById('inspectorTargetBadge');
  const iconEl = document.getElementById('inspectorIcon');
  body.innerHTML = '';
  tabs.innerHTML = '';
  tabs.classList.toggle('hidden', state.selectedType !== 'clip');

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
    badgeEl.textContent = '';
    return;
  }

  if (state.selectedType === 'clip') {
    iconEl.innerHTML = icon('film');
    titleEl.textContent = sel.name || 'Clip';
    badgeEl.textContent = `${(sel.durationMs / 1000).toFixed(1)}s`;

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
      const on = state.activeClipTab === tb.id;
      const b = makeButton(on ? 'active' : '', `${icon(tb.icon)}<span>${tb.label}</span>`, () => {
        state.activeClipTab = tb.id;
        renderInspector();
        body.scrollTop = 0;
      });
      b.setAttribute('aria-current', String(on));
      tabs.appendChild(b);
    });

    renderClipInspectorTab(body, sel, p);
    // On phones the tabs scroll sideways: keep the open one in view. Only now that the panel is full again:
    // measuring makes the browser lay out the page, and an empty panel would lose its place.
    const open = tabs.querySelector('.active').getBoundingClientRect();
    const row = tabs.getBoundingClientRect();
    tabs.scrollLeft += (open.left + open.right - row.left - row.right) / 2;
  } else if (state.selectedType === 'text') {
    iconEl.innerHTML = icon('type');
    titleEl.textContent = t('shelfText');
    badgeEl.textContent = `${(sel.durationMs / 1000).toFixed(1)}s`;
    renderTextInspector(body, sel, p);
  } else if (state.selectedType === 'shape') {
    iconEl.innerHTML = icon('shapes');
    titleEl.textContent = t('shelfStickers');
    badgeEl.textContent = t('shape_' + sel.shape);
    renderShapeInspector(body, sel, p);
  } else if (state.selectedType === 'audio') {
    iconEl.innerHTML = icon('music');
    titleEl.textContent = sel.name || t('shelfAudio');
    badgeEl.textContent = `${Math.round(clipVolume(sel, 1) * 100)}%`;
    renderAudioInspector(body, sel, p);
  }
}

/** A slider with its value beside its name. Once changed, the value is also the button that resets it. */
function addSliderControl(parent, label, min, max, step, value, defaultVal, unit, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'slider-row';
  wrap.innerHTML = `
    <div class="slider-head">
      <span>${label}</span>
      <button class="slider-val mono" aria-label="${t('resetValue')}: ${label}" title="${t('resetValue')}">${icon('rotate-ccw')}<span data-val dir="ltr"></span></button>
    </div>
    <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${value}" />
  `;
  const input = wrap.querySelector('input');
  const resetBtn = wrap.querySelector('button');
  // Values that rest in the middle are filled from there, so a glance tells which way they were moved.
  const rest = min < 0 || defaultVal === (min + max) / 2 ? defaultVal : min;
  const percent = (v) => ((v - min) / (max - min)) * 100;
  const paint = () => {
    const now = parseFloat(input.value);
    const text = `${now}${unit}`;
    wrap.querySelector('[data-val]').textContent = text;
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--from', `${percent(Math.min(now, rest))}%`);
    input.style.setProperty('--to', `${percent(Math.max(now, rest))}%`);
    resetBtn.disabled = now === Number(defaultVal);
  };
  paint();
  let undoArmed = true; // one undo step per slider gesture
  input.addEventListener('input', () => {
    if (undoArmed) { pushUndo(); undoArmed = false; }
    paint();
    onChange(parseFloat(input.value));
  });
  input.addEventListener('change', () => { undoArmed = true; });
  const reset = () => {
    pushUndo();
    input.value = defaultVal;
    undoArmed = true;
    onChange(parseFloat(defaultVal));
    input.focus(); // the button is about to be switched off
    paint();
    showToast(t('resetDone'));
  };
  input.addEventListener('dblclick', reset);
  resetBtn.addEventListener('click', reset);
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

/** A row of choices of which one is on. `choices` are [value, label] pairs; a label can have an icon in it. */
function addSegmented(parent, choices, current, onPick) {
  const row = document.createElement('div');
  row.className = 'seg';
  choices.forEach(([value, label]) => {
    const b = setOn(makeButton('', label, () => onPick(value)), value === current);
    b.dataset.value = value;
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
    const b = setOn(makeButton('tile', `<canvas width="112" height="112"></canvas><span>${t('filter_' + id)}</span>`, () => onPick(id)), (c.filter || 'none') === id);
    b.dataset.look = id;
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
    const b = setOn(makeButton('tile', `<canvas width="96" height="64"></canvas><span>${t('choice_' + tr)}</span>`, () => { cancelAnimationFrame(raf); onPick(tr); }), current === tr);
    b.dataset.transition = tr;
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
    btnRow.className = 'btn-row';
    btnRow.append(
      makeButton('btn', icon('scissors') + t('splitAtPlayhead'), splitSelectedClip),
      makeButton('btn', icon('copy') + t('duplicate'), duplicateSelectedItem)
    );
    body.appendChild(btnRow);
  } else if (tab === 'transform') {
    if (c.type === 'image' || c.type === 'video') {
      addSectionLabel(body, t('fitLabel'));
      addSegmented(body, [['fill', t('fit_fill')], ['blur', t('fit_blur')], ['fit', t('fit_fit')]], c.fit || 'fill',
        (v) => commitEdit(() => { c.fit = v; }));
    }
    const row = document.createElement('div');
    // Lucide names these icons after the line they flip over, not after the direction of the flip.
    row.className = 'btn-row three stacked';
    row.append(
      makeButton('btn', icon('rotate-cw') + t('rotate90'), () => commitEdit(() => {
        const turn = (o) => { o.rotation = ((o.rotation || 0) + 90) % 360; };
        turn(c);
        (c.keyframes || []).forEach(turn);
      })),
      setOn(makeButton('btn', icon('flip-vertical-2') + t('flipH'), () => commitEdit(() => { c.flipH = !c.flipH; })), c.flipH),
      setOn(makeButton('btn', icon('flip-horizontal-2') + t('flipV'), () => commitEdit(() => { c.flipV = !c.flipV; })), c.flipV)
    );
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
    keyRow.className = 'btn-row';
    const keyBtn = makeButton(`btn ${here ? 'active' : ''}`, icon('diamond') + t(here ? 'removeKeyframe' : 'addKeyframe'), () => commitEdit(() => {
      if (here) removeKeyframe(c, here); else addKeyframe(c);
    }));
    keyBtn.dataset.key = '';
    const easeBtn = setOn(makeButton('btn', icon('spline') + t('smoothMotion'), () => commitEdit(() => { c.keyEase = c.keyEase === 'smooth' ? 'linear' : 'smooth'; })), c.keyEase === 'smooth');
    easeBtn.dataset.ease = '';
    easeBtn.disabled = !count;
    keyRow.append(keyBtn, easeBtn);
    body.appendChild(keyRow);
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = count ? t('keyframeCount').replace('{n}', count) : t('keyframeHint');
    body.appendChild(hint);

    const presets = document.createElement('div');
    presets.className = 'btn-row three stacked';
    [['zoomIn', 'zoom-in'], ['zoomOut', 'zoom-out'], ['panLeft', 'arrow-left'], ['panRight', 'arrow-right'], ['panUp', 'arrow-up'], ['none', 'ban']].forEach(([name, ic]) => {
      const b = makeButton('btn', icon(ic) + t('motion_' + name), () => commitEdit(() => applyMotionPreset(c, name)));
      b.dataset.motion = name;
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

    body.appendChild(makeButton('btn block', t('applyAll'), () => {
      pushUndo();
      (p.clips || []).forEach(cl => { cl.filter = c.filter; });
      saveProjects();
      renderTimeline();
      showToast(t('applyAll') + ' ✓');
    }));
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
    body.appendChild(makeButton('btn block', icon('rotate-ccw') + t('reset'), () => commitEdit(() => {
      Object.assign(c, { brightness: 0, contrast: 1, saturation: 1, warmth: 0, hue: 0, blur: 0, vignette: 0, grain: 0, opacity: 1 });
      (c.keyframes || []).forEach((k) => { k.opacity = 1; });
    })));
  } else if (tab === 'transition') {
    addTransitionTiles(body, c.transitionIn || 'none', (tr) => commitEdit(() => { c.transitionIn = tr; }));
    addSliderControl(body, t('transitionDur'), 200, 1800, 50, c.transitionMs || 600, 600, 'ms', (v) => {
      c.transitionMs = v;
      saveProjects();
    });
    body.appendChild(makeButton('btn block', t('applyTransitionAll'), () => {
      commitEdit(() => (p.clips || []).forEach((cl) => {
        if (cl.pip || !(cl.startMs > 0)) return;
        cl.transitionIn = c.transitionIn || 'none';
        cl.transitionMs = c.transitionMs || 600;
      }));
      showToast(t('applyTransitionAll') + ' ✓');
    }));
  } else if (tab === 'speed') {
    const speeds = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 4.0];
    const grid = document.createElement('div');
    grid.className = 'btn-row four';
    grid.dir = 'ltr';
    speeds.forEach(sp => {
      const b = makeButton('btn', sp + 'x', () => {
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
      grid.appendChild(setOn(b, Math.abs((c.speed || 1) - sp) < 0.02));
    });
    body.appendChild(grid);
  } else if (tab === 'effects') {
    const fxRow = document.createElement('div');
    fxRow.className = 'stack';
    const toggles = [
      { key: 'reversed', icon: 'rewind', label: t('reverse') },
      { key: 'freezeFrame', icon: 'snowflake', label: t('freeze') },
      { key: 'pip', icon: 'picture-in-picture-2', label: t('pip') },
      { key: 'chromaKey', icon: 'pipette', label: t('chroma') }
    ];
    toggles.forEach(tg => {
      fxRow.appendChild(makeSwitch(tg.icon, tg.label, c[tg.key], () => commitEdit(() => {
        c[tg.key] = !c[tg.key];
        relayoutMainClips(p);
      })));
    });
    body.appendChild(fxRow);

    if (c.pip) {
      addSectionLabel(body, t('pipCornerLabel'));
      const corners = document.createElement('div');
      corners.className = 'corner-pick';
      [3, 2, 1, 0].forEach((corner) => {
        const b = setOn(makeButton('', '', () => commitEdit(() => { c.pipCorner = corner; })), (c.pipCorner || 0) === corner);
        b.setAttribute('aria-label', `${t('pipCornerLabel')} ${4 - corner}`);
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
  row.className = 'swatches';
  if (none) {
    const b = setOn(makeButton('swatch swatch-none', '', () => onPick('transparent')), current === 'transparent' || !current);
    b.setAttribute('aria-label', t('choice_none'));
    row.appendChild(b);
  }
  colors.forEach((col) => {
    const sw = setOn(makeButton('swatch', '', () => onPick(col)), current === col);
    sw.style.backgroundColor = col;
    sw.setAttribute('aria-label', col);
    row.appendChild(sw);
  });
  const any = document.createElement('label');
  any.className = `swatch swatch-any ${current && current !== 'transparent' && !colors.includes(current) ? 'active' : ''}`;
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
  input.className = 'input';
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
  aGrid.className = 'btn-row fit';
  ['none', 'fade', 'slide-up', 'zoom', 'pop', 'bounce', 'typewriter', 'karaoke'].forEach(an => {
    const b = setOn(makeButton('btn', t('choice_' + an), () => commitEdit(() => { tl.animIn = an; })), (tl.animIn || 'none') === an);
    b.dataset.anim = an;
    aGrid.appendChild(b);
  });
  body.appendChild(aGrid);
  addSectionLabel(body, t('animOutLabel'));
  addSegmented(body, ['none', 'fade', 'slide-down', 'zoom'].map(an => [an, t('choice_' + an)]), tl.animOut || 'none', (an) => commitEdit(() => { tl.animOut = an; }));

  body.appendChild(makeButton('btn block', icon('crosshair') + t('centerLayer'), () => commitEdit(() => { tl.posX = 0.5; tl.posY = 0.5; })));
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

  const duck = makeSwitch('audio-lines', t('duck'), a.duck, () => commitEdit(() => { a.duck = !a.duck; }));
  duck.dataset.duck = '';
  duck.title = t('duckHint');
  const mute = makeSwitch('volume-x', t('mute'), a.muted, () => commitEdit(() => { a.muted = !a.muted; }));
  mute.dataset.mute = '';
  const beats = makeButton('btn block', icon('activity') + t('markBeats'), () => {
    if (!beatsOfTrack(a)) { showToast(t('stillLoading')); return; }
    let added = 0;
    commitEdit(() => { added = markBeats(p, a); });
    showToast(t('beatsMarked').replace('{n}', added));
  });
  beats.dataset.beats = '';
  const row = document.createElement('div');
  row.className = 'stack';
  row.append(duck, mute, beats);
  body.appendChild(row);
}
