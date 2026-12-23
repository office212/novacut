/********************************************************************
 * 6. ONE-CLICK CREATIVE STUDIO SHELF (NO MODAL FRICTION!)
 ********************************************************************/
function renderShelf() {
  const body = document.getElementById('shelfBody');
  if (!body) return;
  body.innerHTML = '';

  document.querySelectorAll('.shelf-tab').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-shelf') === state.activeShelf);
  });

  const docks = { media: 'Media', text: 'Text', stickers: 'Shapes', audio: 'Audio', filters: 'Filters', brand: 'Brand' };
  Object.keys(docks).forEach((k) => document.getElementById('dockBtn' + docks[k]).classList.toggle('active', k === state.activeShelf));

  const p = activeProject();
  if (!p) return;

  if (state.activeShelf === 'media') {
    const upBtn = document.createElement('button');
    upBtn.className = 'brand-grad w-full py-2.5 px-3 rounded-xl text-xs font-black shadow-md flex items-center justify-center gap-1.5';
    upBtn.innerHTML = `${icon('folder-open')}<span>${t('uploadDevice')}</span>`;
    upBtn.addEventListener('click', () => document.getElementById('fileInputMedia').click());
    body.appendChild(upBtn);

    const lbl = document.createElement('div');
    lbl.className = 'text-[11px] font-extrabold pt-1';
    lbl.style.color = 'var(--text-2)';
    lbl.textContent = t('builtInScenes');
    body.appendChild(lbl);

    const scenes = [
      { preset: 'neonCity', name: 'Neon City', badge: 'Cyberpunk', colors: 'from-indigo-600 to-fuchsia-700' },
      { preset: 'sunsetWaves', name: 'Sunset Waves', badge: 'Warm Gold', colors: 'from-orange-600 to-rose-800' },
      { preset: 'aurora', name: 'Northern Aurora', badge: 'Emerald Sky', colors: 'from-emerald-600 to-teal-900' },
      { preset: 'cyberGrid', name: 'Matrix Grid', badge: 'Synthwave', colors: 'from-blue-600 to-indigo-950' },
      { preset: 'goldAbstract', name: 'Luxury Gold', badge: 'Bokeh Studio', colors: 'from-amber-500 to-stone-900' },
      { preset: 'cosmicNebula', name: 'Cosmic Nebula', badge: 'Deep Space', colors: 'from-purple-600 to-slate-900' }
    ];

    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-2 gap-1.5';
    scenes.forEach(sc => {
      const card = document.createElement('button');
      card.className = `bg-gradient-to-br ${sc.colors} p-2.5 rounded-xl text-left text-white shadow-md hover:scale-[1.02] active:scale-95 transition flex flex-col justify-between h-16 border border-white/15`;
      card.innerHTML = `
        <div class="flex items-center justify-between w-full">
          <span class="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-black/35">${sc.badge}</span>
          <span class="text-xs font-black">+</span>
        </div>
        <div class="font-extrabold text-xs truncate">${sc.name}</div>
      `;
      card.addEventListener('click', () => {
        pushUndo();
        const c = {
          id: uid(), type: 'scene', scenePreset: sc.preset, name: sc.name,
          startMs: 0, durationMs: 3500, srcStartMs: 0, speed: 1.0, volume: 1.0, muted: false,
          scale: 1.0, rotation: 0, posX: 0, posY: 0, flipH: false, flipV: false,
          brightness: 0, contrast: 1.05, saturation: 1.1, warmth: 0, opacity: 1.0,
          filter: 'none', transitionIn: 'fade', transitionMs: 600,
          reversed: false, freezeFrame: false, chromaKey: false, pip: false, splitMode: 'none', pipCorner: 0
        };
        p.clips.push(c);
        relayoutMainClips(p);
        state.selectedType = 'clip';
        state.selectedId = c.id;
        saveProjects();
        refreshEditorUI();
        showToast(`${sc.name} +`);
      });
      grid.appendChild(card);
    });
    body.appendChild(grid);
  } else if (state.activeShelf === 'text') {
    const presets = [
      {
        label: t('addHeadline'),
        sub: t('choice_pop'),
        create: () => ({
          id: uid(), text: t('newHeadline'),
          startMs: state.timeMs, durationMs: 3200,
          posX: 0.5, posY: 0.28, sizeSp: 38, color: '#FFFFFF', bgColor: '#6366F1',
          font: 'sans', animIn: 'pop', animOut: 'fade'
        })
      },
      {
        label: t('addNeonBadge'),
        sub: t('choice_zoom'),
        create: () => ({
          id: uid(), text: t('newBadge'),
          startMs: state.timeMs, durationMs: 3000,
          posX: 0.5, posY: 0.45, sizeSp: 36, color: '#FFFFFF', bgColor: '#FF6B35',
          font: 'sans', animIn: 'zoom', animOut: 'fade'
        })
      },
      {
        label: t('addLowerThird'),
        sub: t('choice_slide-up'),
        create: () => ({
          id: uid(), text: `${state.brand.name} • ${state.brand.phone}`,
          startMs: state.timeMs, durationMs: 3800,
          posX: 0.5, posY: 0.82, sizeSp: 26, color: '#FFFFFF', bgColor: '#0F172A',
          font: 'sans', animIn: 'slide-up', animOut: 'fade'
        })
      },
      {
        label: t('addCaption'),
        sub: t('choice_typewriter'),
        create: () => ({
          id: uid(), text: t('newCaption'),
          startMs: state.timeMs, durationMs: 2600,
          posX: 0.5, posY: 0.88, sizeSp: 25, color: '#FFD60A', bgColor: '#000000',
          font: 'sans', animIn: 'typewriter', animOut: 'fade'
        })
      }
    ];

    presets.forEach(pr => {
      const b = document.createElement('button');
      b.className = 'chip-btn w-full p-2.5 rounded-xl text-start flex items-center justify-between';
      b.innerHTML = `
        <div>
          <div class="text-xs font-extrabold">${pr.label}</div>
          <div class="text-[10px]" style="color: var(--text-2);">${pr.sub}</div>
        </div>
        <span class="text-sm font-black text-accent">+</span>
      `;
      b.addEventListener('click', () => {
        pushUndo();
        const tl = pr.create();
        p.textLayers.push(tl);
        state.selectedType = 'text';
        state.selectedId = tl.id;
        saveProjects();
        refreshEditorUI();
        showToast(pr.label + ' ✓');
      });
      body.appendChild(b);
    });
  } else if (state.activeShelf === 'stickers') {
    const shapes = [
      { shape: 'circle', label: t('shape_circle'), col: '#FF6B35' },
      { shape: 'rect', label: t('shape_rect'), col: '#6366F1' },
      { shape: 'arrow', label: t('shape_arrow'), col: '#10B981' },
      { shape: 'line', label: t('shape_line'), col: '#FFD60A' }
    ];
    const sGrid = document.createElement('div');
    sGrid.className = 'grid grid-cols-2 gap-1.5';
    shapes.forEach(sh => {
      const b = document.createElement('button');
      b.className = 'chip-btn py-2 px-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2';
      b.innerHTML = `${icon({ circle: 'circle', rect: 'square', arrow: 'move-right', line: 'minus' }[sh.shape])}${sh.label}`;
      b.addEventListener('click', () => {
        pushUndo();
        const newS = {
          id: uid(), shape: sh.shape, startMs: state.timeMs, durationMs: 3200,
          posX: 0.5, posY: 0.5, size: 0.26, rotation: 0, color: sh.col, strokeWidth: 5, filled: false
        };
        p.shapes.push(newS);
        state.selectedType = 'shape';
        state.selectedId = newS.id;
        saveProjects();
        refreshEditorUI();
        showToast(sh.label + ' +');
      });
      sGrid.appendChild(b);
    });
    body.appendChild(sGrid);

    const emojis = ['🔥', '✨', '🚀', '💯', '🎯', '⭐', '💎', '🎉', '👑', '⚡', '❤️', '🎬'];
    const eGrid = document.createElement('div');
    eGrid.className = 'grid grid-cols-4 gap-1.5 pt-1';
    emojis.forEach(em => {
      const b = document.createElement('button');
      b.className = 'chip-btn py-2 rounded-xl text-lg hover:scale-110 transition';
      b.textContent = em;
      b.addEventListener('click', () => {
        pushUndo();
        const tl = {
          id: uid(), text: em, startMs: state.timeMs, durationMs: 3000,
          posX: 0.5, posY: 0.5, sizeSp: 56, color: '#FFFFFF', bgColor: 'transparent',
          font: 'sans', animIn: 'pop', animOut: 'fade'
        };
        p.textLayers.push(tl);
        state.selectedType = 'text';
        state.selectedId = tl.id;
        saveProjects();
        refreshEditorUI();
        showToast(em + ' +');
      });
      eGrid.appendChild(b);
    });
    body.appendChild(eGrid);
  } else if (state.activeShelf === 'audio') {
    const upAudioBtn = document.createElement('button');
    upAudioBtn.className = 'brand-grad w-full py-2.5 px-3 rounded-xl text-xs font-black shadow-md flex items-center justify-center gap-1.5';
    upAudioBtn.innerHTML = `${icon('folder-open')}<span>${t('uploadAudioBtn')}</span>`;
    upAudioBtn.addEventListener('click', () => document.getElementById('fileInputMedia').click());
    body.appendChild(upAudioBtn);

    const items = [
      { type: 'music', mood: 'upbeat', label: t('addMusicUpbeat'), dur: 10000 },
      { type: 'music', mood: 'calm', label: t('addMusicCalm'), dur: 10000 },
      { type: 'music', mood: 'dramatic', label: t('addMusicDramatic'), dur: 10000 },
      { type: 'sfx', mood: 'upbeat', label: t('addSfxPop'), dur: 1100 },
      { type: 'sfx', mood: 'calm', label: t('addSfxDing'), dur: 1300 },
      { type: 'sfx', mood: 'dramatic', label: t('addSfxWhoosh'), dur: 1100 }
    ];
    items.forEach(it => {
      const b = document.createElement('button');
      b.className = 'chip-btn w-full py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between';
      b.innerHTML = `<span>${it.label}</span><span class="text-accent font-black">+</span>`;
      b.addEventListener('click', () => {
        pushUndo();
        const a = {
          id: uid(), type: it.type, mood: it.mood,
          name: it.label,
          startMs: it.type === 'sfx' ? state.timeMs : 0,
          durationMs: it.dur, volume: 0.9, muted: false
        };
        p.audioTracks.push(a);
        state.selectedType = 'audio';
        state.selectedId = a.id;
        playSynthTone(it.type === 'sfx' ? 587.3 : 440, 0.22, 'sine', 0.08);
        saveProjects();
        refreshEditorUI();
        showToast(a.name + ' ✓');
      });
      body.appendChild(b);
    });

    const fitBtn = document.createElement('button');
    fitBtn.className = 'brand-grad w-full py-2.5 rounded-xl text-xs font-black mt-1';
    fitBtn.textContent = t('fitVideoToAudio');
    fitBtn.addEventListener('click', () => {
      if (!p.clips.length || !p.audioTracks.length) return;
      pushUndo();
      let maxA = 0;
      p.audioTracks.forEach(a => { maxA = Math.max(maxA, a.startMs + (a.durationMs || 4000)); });
      const curV = videoDurationMs(p);
      if (maxA > 1000 && curV > 0) {
        const factor = maxA / curV;
        p.clips.forEach(c => { c.durationMs = Math.max(500, Math.round(c.durationMs * factor)); });
        relayoutMainClips(p);
        saveProjects();
        refreshEditorUI();
        showToast(t('fitVideoToAudio') + ' ✓');
      }
    });
    body.appendChild(fitBtn);
  } else if (state.activeShelf === 'filters') {
    const filters = [
      { id: 'none', name: t('filter_none'), grad: 'from-slate-600 to-slate-800' },
      { id: 'vivid', name: t('filter_vivid'), grad: 'from-indigo-500 to-pink-500' },
      { id: 'warm', name: t('filter_warm'), grad: 'from-amber-500 to-orange-700' },
      { id: 'cool', name: t('filter_cool'), grad: 'from-cyan-500 to-blue-800' },
      { id: 'bw', name: t('filter_bw'), grad: 'from-zinc-400 to-zinc-900' },
      { id: 'sepia', name: t('filter_sepia'), grad: 'from-yellow-700 to-amber-950' },
      { id: 'vignette', name: t('filter_vignette'), grad: 'from-indigo-900 to-black' },
      { id: 'vhs', name: t('filter_vhs'), grad: 'from-fuchsia-600 to-cyan-600' },
      { id: 'film8mm', name: t('filter_film8mm'), grad: 'from-orange-700 to-stone-900' }
    ];
    const fGrid = document.createElement('div');
    fGrid.className = 'grid grid-cols-2 gap-1.5';
    filters.forEach(f => {
      const b = document.createElement('button');
      b.className = `bg-gradient-to-r ${f.grad} p-2.5 rounded-xl text-white text-xs font-extrabold text-start shadow hover:scale-[1.02] transition border border-white/15`;
      b.textContent = f.name;
      b.addEventListener('click', () => {
        const target = state.selectedType === 'clip' ? getSelectedObject() : (p.clips || [])[0];
        if (!target) return;
        pushUndo();
        target.filter = f.id;
        state.selectedType = 'clip';
        state.selectedId = target.id;
        saveProjects();
        refreshEditorUI();
        showToast(f.name);
      });
      fGrid.appendChild(b);
    });
    body.appendChild(fGrid);
  } else if (state.activeShelf === 'brand') {
    const wrap = document.createElement('div');
    wrap.className = 'space-y-2';
    wrap.innerHTML = `
      <label class="text-[11px] font-extrabold block">${t('businessName')}</label>
      <input id="brandNameIn" type="text" value="${esc(state.brand.name)}" class="surface-input w-full px-3 py-2 rounded-xl text-xs font-bold outline-none" />
      <label class="text-[11px] font-extrabold block">${t('phone')}</label>
      <input id="brandPhoneIn" type="text" value="${esc(state.brand.phone)}" class="surface-input w-full px-3 py-2 rounded-xl text-xs font-bold outline-none" />
      <label class="text-[11px] font-extrabold block">${t('website')}</label>
      <input id="brandWebIn" type="text" value="${esc(state.brand.website)}" class="surface-input w-full px-3 py-2 rounded-xl text-xs font-bold outline-none" />
      <button id="btnApplyBrandKit" class="brand-grad w-full py-2.5 rounded-xl text-xs font-black shadow-md mt-1">${t('saveApplyBrand')}</button>
    `;
    wrap.querySelector('#btnApplyBrandKit').addEventListener('click', () => {
      state.brand.name = wrap.querySelector('#brandNameIn').value.trim() || 'NovaCut Studio';
      state.brand.phone = wrap.querySelector('#brandPhoneIn').value.trim();
      state.brand.website = wrap.querySelector('#brandWebIn').value.trim();
      try { localStorage.setItem('novacut_brand', JSON.stringify(state.brand)); } catch (e) {}
      pushUndo();
      const tl = {
        id: uid(), text: `${state.brand.name} • ${state.brand.phone}`,
        startMs: state.timeMs, durationMs: 3500, posX: 0.5, posY: 0.85, sizeSp: 28,
        color: '#FFFFFF', bgColor: '#6366F1', font: 'sans', animIn: 'pop', animOut: 'fade'
      };
      p.textLayers.push(tl);
      state.selectedType = 'text';
      state.selectedId = tl.id;
      saveProjects();
      refreshEditorUI();
      showToast(t('brandingTitle') + ' ✓');
    });
    body.appendChild(wrap);
  }
}
