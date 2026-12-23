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

function addSliderControl(parent, label, min, max, step, value, defaultVal, unit, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'space-y-1';
  wrap.innerHTML = `
    <div class="flex items-center justify-between text-xs">
      <span class="font-bold">${label}</span>
      <span class="mono font-bold text-accent" data-val>${value}${unit}</span>
    </div>
    <input type="range" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${value}" />
  `;
  const input = wrap.querySelector('input');
  const valSpan = wrap.querySelector('[data-val]');
  let undoArmed = true; // one undo step per slider gesture
  input.addEventListener('input', () => {
    if (undoArmed) { pushUndo(); undoArmed = false; }
    valSpan.textContent = `${input.value}${unit}`;
    onChange(parseFloat(input.value));
  });
  input.addEventListener('change', () => { undoArmed = true; });
  input.addEventListener('dblclick', () => {
    pushUndo();
    input.value = defaultVal;
    valSpan.textContent = `${defaultVal}${unit}`;
    onChange(parseFloat(defaultVal));
    undoArmed = true;
    showToast(t('resetDone'));
  });
  parent.appendChild(wrap);
}

function renderClipInspectorTab(body, c, p) {
  const tab = state.activeClipTab;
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
    const row = document.createElement('div');
    row.className = 'flex flex-wrap gap-1.5 pb-1';
    row.innerHTML = `
      <button data-rot class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold">${icon('rotate-cw')}${t('rotate90')}</button>
      <button data-fh class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${c.flipH ? 'active' : ''}">${icon('flip-horizontal-2')}${t('flipH')}</button>
      <button data-fv class="chip-btn flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${c.flipV ? 'active' : ''}">${icon('flip-vertical-2')}${t('flipV')}</button>
    `;
    row.querySelector('[data-rot]').addEventListener('click', () => {
      pushUndo();
      c.rotation = ((c.rotation || 0) + 90) % 360;
      saveProjects();
      refreshEditorUI();
    });
    row.querySelector('[data-fh]').addEventListener('click', () => {
      pushUndo();
      c.flipH = !c.flipH;
      saveProjects();
      refreshEditorUI();
    });
    row.querySelector('[data-fv]').addEventListener('click', () => {
      pushUndo();
      c.flipV = !c.flipV;
      saveProjects();
      refreshEditorUI();
    });
    body.appendChild(row);

    addSliderControl(body, t('zoomScale'), 50, 250, 5, Math.round((c.scale || 1) * 100), 100, '%', (v) => {
      c.scale = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    addSliderControl(body, t('clipVol'), 0, 150, 5, c.muted ? 0 : Math.round((c.volume !== undefined ? c.volume : 1) * 100), 100, '%', (v) => {
      c.volume = v / 100;
      c.muted = (v === 0);
      saveProjects();
    });
  } else if (tab === 'filter') {
    const filters = [
      { id: 'none', name: t('filter_none') },
      { id: 'vivid', name: t('filter_vivid') },
      { id: 'warm', name: t('filter_warm') },
      { id: 'cool', name: t('filter_cool') },
      { id: 'bw', name: t('filter_bw') },
      { id: 'sepia', name: t('filter_sepia') },
      { id: 'vignette', name: t('filter_vignette') },
      { id: 'vhs', name: t('filter_vhs') },
      { id: 'film8mm', name: t('filter_film8mm') }
    ];
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-3 gap-1.5';
    filters.forEach(f => {
      const b = document.createElement('button');
      b.className = `chip-btn py-2 px-2 rounded-xl text-[11px] font-extrabold ${(c.filter || 'none') === f.id ? 'active' : ''}`;
      b.textContent = f.name;
      b.addEventListener('click', () => {
        pushUndo();
        c.filter = f.id;
        saveProjects();
        refreshEditorUI();
      });
      grid.appendChild(b);
    });
    body.appendChild(grid);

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
    addSliderControl(body, t('brightness'), -100, 100, 2, Math.round((c.brightness || 0) * 100), 0, '', (v) => {
      c.brightness = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    addSliderControl(body, t('contrast'), 0, 200, 2, Math.round((c.contrast !== undefined ? c.contrast : 1) * 100), 100, '%', (v) => {
      c.contrast = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    addSliderControl(body, t('saturation'), 0, 200, 2, Math.round((c.saturation !== undefined ? c.saturation : 1) * 100), 100, '%', (v) => {
      c.saturation = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    addSliderControl(body, t('warmth'), -100, 100, 2, Math.round((c.warmth || 0) * 100), 0, '', (v) => {
      c.warmth = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    addSliderControl(body, t('opacity'), 10, 100, 2, Math.round((c.opacity !== undefined ? c.opacity : 1) * 100), 100, '%', (v) => {
      c.opacity = v / 100;
      saveProjects();
      renderPreviewFrame();
    });
    const rst = document.createElement('button');
    rst.className = 'chip-btn w-full py-1.5 rounded-xl text-xs font-extrabold';
    rst.textContent = t('reset');
    rst.addEventListener('click', () => {
      pushUndo();
      c.brightness = 0; c.contrast = 1; c.saturation = 1; c.warmth = 0; c.opacity = 1;
      saveProjects();
      refreshEditorUI();
    });
    body.appendChild(rst);
  } else if (tab === 'transition') {
    const trs = ['none', 'fade', 'slide', 'zoom', 'wipe', 'glitch'];
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-3 gap-1.5';
    trs.forEach(tr => {
      const b = document.createElement('button');
      b.className = `chip-btn py-2 rounded-xl text-xs font-extrabold ${(c.transitionIn || 'none') === tr ? 'active' : ''}`;
      b.textContent = t('choice_' + tr);
      b.addEventListener('click', () => {
        pushUndo();
        c.transitionIn = tr;
        saveProjects();
        refreshEditorUI();
      });
      grid.appendChild(b);
    });
    body.appendChild(grid);
    addSliderControl(body, t('transitionDur'), 200, 1800, 50, c.transitionMs || 600, 600, 'ms', (v) => {
      c.transitionMs = v;
      saveProjects();
    });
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
        if (c.type === 'video') {
          // Keep the same part of the file: twice the speed takes half the time.
          c.durationMs = Math.max(MIN_ITEM_MS, Math.min(Math.round(c.durationMs * (c.speed || 1) / sp), maxClipDurationMs(Object.assign({}, c, { speed: sp }))));
        }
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

    const spTitle = document.createElement('div');
    spTitle.className = 'text-xs font-bold pt-1';
    spTitle.textContent = t('splitScreen');
    body.appendChild(spTitle);

    const spRow = document.createElement('div');
    spRow.className = 'grid grid-cols-5 gap-1';
    ['none', 'left', 'right', 'top', 'bottom'].forEach(sm => {
      const b = document.createElement('button');
      b.className = `chip-btn py-1.5 rounded-lg text-[11px] font-bold ${(c.splitMode || 'none') === sm ? 'active' : ''}`;
      b.textContent = t('choice_' + sm);
      b.addEventListener('click', () => {
        pushUndo();
        c.splitMode = sm;
        if (sm !== 'none') c.pip = false;
        saveProjects();
        refreshEditorUI();
      });
      spRow.appendChild(b);
    });
    body.appendChild(spRow);
  }
}

function renderTextInspector(body, tl, p) {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = tl.text || '';
  input.placeholder = t('textContent');
  input.className = 'surface-input w-full px-3 py-2 rounded-xl text-xs font-bold outline-none';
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

  addSliderControl(body, t('textSize'), 14, 72, 1, tl.sizeSp || 32, 32, 'sp', (v) => {
    tl.sizeSp = v;
    saveProjects();
    renderPreviewFrame();
  });

  const colors = ['#FFFFFF', '#FFD60A', '#FF6B35', '#6366F1', '#10B981', '#EF4444'];
  const cRow = document.createElement('div');
  cRow.className = 'flex items-center justify-between pt-1';
  const swGroup = document.createElement('div');
  swGroup.className = 'flex items-center gap-1.5';
  colors.forEach(col => {
    const sw = document.createElement('button');
    sw.className = `swatch rounded-full border-2 ${tl.color === col ? 'border-orange-500 scale-110' : 'border-slate-500'}`;
    sw.style.backgroundColor = col;
      sw.setAttribute('aria-label', col);
    sw.addEventListener('click', () => {
      pushUndo();
      tl.color = col;
      saveProjects();
      refreshEditorUI();
    });
    swGroup.appendChild(sw);
  });
  cRow.appendChild(swGroup);

  const centerBtn = document.createElement('button');
  centerBtn.className = 'chip-btn px-2.5 py-1 rounded-lg text-[11px] font-bold';
  centerBtn.textContent = t('centerLayer');
  centerBtn.addEventListener('click', () => {
    pushUndo();
    tl.posX = 0.5;
    tl.posY = 0.5;
    saveProjects();
    renderPreviewFrame();
  });
  cRow.appendChild(centerBtn);
  body.appendChild(cRow);

  const anims = ['none', 'fade', 'slide-up', 'zoom', 'pop', 'typewriter'];
  const aGrid = document.createElement('div');
  aGrid.className = 'grid grid-cols-3 gap-1.5 pt-1';
  anims.forEach(an => {
    const b = document.createElement('button');
    b.className = `chip-btn py-1.5 rounded-lg text-[11px] font-bold ${(tl.animIn || 'none') === an ? 'active' : ''}`;
    b.textContent = t('choice_' + an);
    b.addEventListener('click', () => {
      pushUndo();
      tl.animIn = an;
      saveProjects();
      refreshEditorUI();
    });
    aGrid.appendChild(b);
  });
  body.appendChild(aGrid);
}

function renderShapeInspector(body, s, p) {
  const types = ['arrow', 'circle', 'rect', 'line'];
  const tRow = document.createElement('div');
  tRow.className = 'grid grid-cols-4 gap-1.5';
  types.forEach(tp => {
    const b = document.createElement('button');
    b.className = `chip-btn py-1.5 rounded-xl text-xs font-bold ${s.shape === tp ? 'active' : ''}`;
    b.textContent = t('shape_' + tp);
    b.addEventListener('click', () => {
      pushUndo();
      s.shape = tp;
      saveProjects();
      refreshEditorUI();
    });
    tRow.appendChild(b);
  });
  body.appendChild(tRow);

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

  const colors = ['#6366F1', '#FF6B35', '#EF4444', '#10B981', '#FFD60A', '#FFFFFF'];
  const cRow = document.createElement('div');
  cRow.className = 'flex items-center gap-2 pt-1';
  colors.forEach(col => {
    const sw = document.createElement('button');
    sw.className = `swatch rounded-full border-2 ${s.color === col ? 'border-orange-500 scale-110' : 'border-slate-500'}`;
    sw.style.backgroundColor = col;
      sw.setAttribute('aria-label', col);
    sw.addEventListener('click', () => {
      pushUndo();
      s.color = col;
      saveProjects();
      refreshEditorUI();
    });
    cRow.appendChild(sw);
  });
  body.appendChild(cRow);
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
  const muteBtn = document.createElement('button');
  muteBtn.className = `chip-btn w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${a.muted ? 'active' : ''}`;
  muteBtn.innerHTML = icon(a.muted ? 'volume-2' : 'volume-x') + t(a.muted ? 'unmute' : 'mute');
  muteBtn.addEventListener('click', () => {
    pushUndo();
    a.muted = !a.muted;
    saveProjects();
    refreshEditorUI();
  });
  body.appendChild(muteBtn);
}
