/********************************************************************
 * 6. ONE-CLICK CREATIVE STUDIO SHELF (NO MODAL FRICTION!)
 ********************************************************************/
let soundTab = 'music'; // what the audio shelf shows: 'music' or 'sfx'
let musicCat = 'all';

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

    const magicBtn = document.createElement('button');
    magicBtn.id = 'btnMagicEdit';
    magicBtn.className = 'magic-btn w-full py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5';
    magicBtn.innerHTML = `${icon('wand-sparkles')}<span>${t('magicEdit')}</span>`;
    magicBtn.addEventListener('click', openMagicModal);
    body.appendChild(magicBtn);

    const lbl = document.createElement('div');
    lbl.className = 'sec-label';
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
      },
      {
        label: t('addSubtitle'),
        sub: t('outline'),
        create: () => captionLayer(state.timeMs, 2600, t('newCaption'))
      },
      {
        label: t('addKaraoke'),
        sub: t('choice_karaoke'),
        create: () => ({
          id: uid(), text: t('newKaraoke'),
          startMs: state.timeMs, durationMs: 3200,
          posX: 0.5, posY: 0.8, sizeSp: 30, color: '#FFD60A', bgColor: 'transparent',
          font: 'display', stroke: 2.5, fx: 'shadow', animIn: 'karaoke', animOut: 'fade'
        })
      },
      {
        label: t('addGlow'),
        sub: t('fx_glow'),
        create: () => ({
          id: uid(), text: t('newBadge'),
          startMs: state.timeMs, durationMs: 3000,
          posX: 0.5, posY: 0.5, sizeSp: 44, color: '#22D3EE', bgColor: 'transparent',
          font: 'sans', fx: 'glow', animIn: 'bounce', animOut: 'zoom'
        })
      }
    ];

    presets.forEach(pr => {
      const b = document.createElement('button');
      b.className = 'chip-btn w-full p-2.5 rounded-xl text-start flex items-center justify-between';
      const look = pr.create();
      const outline = look.stroke ? '-webkit-text-stroke: 1px #000; paint-order: stroke fill;' : '';
      const glow = look.fx === 'glow' ? `text-shadow: 0 0 10px ${look.color};` : look.fx === 'shadow' ? 'text-shadow: 0 2px 4px rgba(0,0,0,.8);' : '';
      b.innerHTML = `
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="text-chip" style="color: ${look.color}; background: ${look.bgColor === 'transparent' ? '#3F3F46' : look.bgColor}; font-family: ${TEXT_FONTS[look.font] || TEXT_FONTS.sans}; ${outline} ${glow}">Aa</span>
          <div class="min-w-0">
            <div class="text-xs font-extrabold truncate">${pr.label}</div>
            <div class="text-[10px] truncate" style="color: var(--text-2);">${pr.sub}</div>
          </div>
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

    const srtBtn = document.createElement('button');
    srtBtn.id = 'btnImportCaptions';
    srtBtn.className = 'chip-btn w-full py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5';
    srtBtn.innerHTML = `${icon('captions')}<span>${t('importCaptions')}</span>`;
    srtBtn.addEventListener('click', () => document.getElementById('fileInputCaptions').click());
    body.appendChild(srtBtn);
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

    const emojis = ['🔥', '✨', '🚀', '💯', '🎯', '⭐', '💎', '🎉', '👑', '⚡', '❤️', '🎬', '😂', '😍', '👏', '👍', '🙏', '💪', '🎵', '📍', '✅', '❌', '➡️', '💬'];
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

    if (canRecordVoice()) {
      const recBtn = document.createElement('button');
      recBtn.id = 'btnVoiceOver';
      recBtn.className = `${voiceRecording ? 'rec-btn recording' : 'chip-btn'} w-full py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5`;
      recBtn.innerHTML = `${voiceRecording ? '<span class="rec-dot"></span>' : icon('mic')}<span>${t(voiceRecording ? 'stopRecording' : 'recordVoice')}</span>`;
      recBtn.addEventListener('click', () => (voiceRecording ? stopVoiceOver() : startVoiceOver()));
      body.appendChild(recBtn);
    }

    // The library: tracks and effects that NovaCut makes itself, so they are free to use anywhere.
    const tabs = document.createElement('div');
    tabs.className = 'seg';
    tabs.innerHTML = ['music', 'sfx'].map(k => `<button data-sound-tab="${k}" class="${soundTab === k ? 'active' : ''}">${icon(k === 'music' ? 'music' : 'audio-lines')}<span>${t(k === 'music' ? 'libMusic' : 'libEffects')}</span></button>`).join('');
    tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { soundTab = b.dataset.soundTab; renderShelf(); }));
    body.appendChild(tabs);

    const soundRow = (key, title, sub, colors, onAdd) => {
      const on = soundPreview && soundPreview.key === key;
      const row = document.createElement('div');
      row.className = 'track-row' + (on ? ' playing' : '');
      row.dataset.sound = key;
      row.style.setProperty('--a', colors[0]);
      row.style.setProperty('--b', colors[1]);
      row.innerHTML = `
        <button class="track-cover" data-sound-play aria-label="${esc(t(on ? 'stopListening' : 'listen'))} ${esc(title)}">
          ${on && !soundPreview.src ? `<span class="spin">${icon('loader-circle')}</span>` : icon(on ? 'pause' : 'play')}
          ${on && soundPreview.src ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}
        </button>
        <span class="track-text"><b>${esc(title)}</b><small>${esc(sub)}</small></span>
        <button class="track-add" data-sound-add aria-label="${esc(t('addToTimeline'))} ${esc(title)}" title="${esc(t('addToTimeline'))}">${icon('plus')}</button>
      `;
      row.querySelector('[data-sound-play]').addEventListener('click', () => {
        const started = toggleSoundPreview(key);
        renderShelf();
        started.then(() => { if (state.activeShelf === 'audio') renderShelf(); });
      });
      row.querySelector('[data-sound-add]').addEventListener('click', onAdd);
      return row;
    };
    const addSound = (a) => {
      pushUndo();
      stopSoundPreview();
      p.audioTracks.push(a);
      state.selectedType = 'audio';
      state.selectedId = a.id;
      soundBuffer(a); // starts making it, so it is ready when Play is pressed
      saveProjects();
      refreshEditorUI();
      renderShelf();
      showToast(a.name + ' ✓');
    };

    if (soundTab === 'music') {
      const cats = document.createElement('div');
      cats.className = 'cat-row';
      cats.innerHTML = MUSIC_CATEGORIES.map(c => `<button data-music-cat="${c}" class="${musicCat === c ? 'active' : ''}">${t('musicCat_' + c)}</button>`).join('');
      cats.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { musicCat = b.dataset.musicCat; renderShelf(); }));
      body.appendChild(cats);
      const list = document.createElement('div');
      list.className = 'track-list';
      MUSIC_TRACKS.filter(tr => musicCat === 'all' || tr.cat === musicCat).forEach((tr) => {
        list.appendChild(soundRow(`${BUILT_IN}music:${tr.id}`, tr.name, `${t('musicCat_' + tr.cat)} · \u2066${tr.bpm} BPM\u2069`, tr.colors, () => {
          const hasVideo = (p.clips || []).length > 0;
          addSound({
            id: uid(), type: 'music', genre: tr.id, name: tr.name, startMs: 0,
            durationMs: hasVideo ? videoDurationMs(p) : Math.round(MUSIC_BARS * 4 * 60000 / tr.bpm),
            volume: 0.85, muted: false, fadeInMs: 0, fadeOutMs: 800
          });
        }));
      });
      body.appendChild(list);
    } else {
      const list = document.createElement('div');
      list.className = 'track-list';
      SFX_LIST.forEach((fx) => {
        list.appendChild(soundRow(`${BUILT_IN}sfx:${fx.id}`, t('sfx_' + fx.id), (fx.ms / 1000).toFixed(1) + ' ' + t('secondsShort'), ['#3F3F46', '#18181B'], () => {
          addSound({ id: uid(), type: 'sfx', sfx: fx.id, name: t('sfx_' + fx.id), startMs: Math.round(state.timeMs), durationMs: fx.ms, volume: 0.9, muted: false });
        }));
      });
      body.appendChild(list);
    }
    const note = document.createElement('p');
    note.className = 'text-[10px] muted leading-relaxed';
    note.textContent = t('libLicense');
    body.appendChild(note);

    const fitBtn = document.createElement('button');
    fitBtn.className = 'chip-btn w-full py-2.5 rounded-xl text-xs font-extrabold mt-1';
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
    const target = (state.selectedType === 'clip' && getSelectedObject()) || (p.clips || [])[0];
    if (target) {
      addLookTiles(body, target, (id) => {
        pushUndo();
        target.filter = id;
        state.selectedType = 'clip';
        state.selectedId = target.id;
        saveProjects();
        refreshEditorUI();
        renderShelf();
        showToast(t('filter_' + id));
      }).classList.add('cols-2');
    }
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
