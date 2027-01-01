/********************************************************************
 * 6. ONE-CLICK CREATIVE STUDIO SHELF (NO MODAL FRICTION!)
 ********************************************************************/
let soundTab = 'music'; // what the audio shelf shows: 'music' or 'sfx'
let musicCat = 'all';
let sfxCat = 'all';

// What the library has: the name of its part, and of its button on phones.
const SHELVES = { media: 'Media', text: 'Text', stickers: 'Shapes', audio: 'Audio', filters: 'Filters', brand: 'Brand' };

const SCENES = [['neonCity', 'Neon City'], ['sunsetWaves', 'Sunset Waves'], ['aurora', 'Northern Aurora'], ['cyberGrid', 'Matrix Grid'],
  ['goldAbstract', 'Luxury Gold'], ['cosmicNebula', 'Cosmic Nebula']];

const SHAPE_ICONS = { arrow: 'move-right', circle: 'circle', rect: 'square', line: 'minus', pixelate: 'grid-3x3' };

/** Draws the library panel. A list that is open in it stays as it is and is only brought up to date, unless it is drawn `again`. */
function renderShelf(again = false) {
  Object.keys(SHELVES).forEach((k) => {
    [document.querySelector(`[data-shelf="${k}"]`), document.getElementById('dockBtn' + SHELVES[k])].forEach((b) => {
      b.classList.toggle('active', k === state.activeShelf);
      b.setAttribute('aria-current', String(k === state.activeShelf));
    });
  });
  document.getElementById('shelfTitle').textContent = document.querySelector(`[data-shelf="${state.activeShelf}"]`).textContent.trim();
  const body = document.getElementById('shelfBody');
  const p = activeProject();
  if (state.activeShelf !== 'text') captionList = null;
  else if (captionList && captionList.root && captionList.root.isConnected && body.dataset.lang === state.lang) { updateCaptionList(); return; }
  if (state.activeShelf !== 'text') leaveSpeechPanel();
  else if (again !== true && speechPanel && speechPanel.root && speechPanel.root.isConnected && body.dataset.lang === state.lang && speechPanel.root.dataset.tab === speechPanel.tab) { updateSpeechPanel(); return; }
  body.dataset.lang = state.lang;
  keepFocus(body, () => {
    body.innerHTML = '';
    if (p) fillShelf(body, p);
  });
}

/** Puts a new text or shape on the timeline at the playhead. */
function addLayer(operation, args, message) {
  if (edit(operation, { ...args, startMs: Math.round(state.timeMs) })) showToast(message);
}

function fillShelf(body, p) {
  if (state.activeShelf === 'media') {
    body.appendChild(makeButton('btn block', `${icon('folder-open')}${t('uploadDevice')}`, () => document.getElementById('fileInputMedia').click()));
    const row = (id, iconName, title, sub, onClick) => { const b = makeButton('list-row', `<span class="list-icon">${icon(iconName)}</span><span class="list-text"><b>${t(title)}</b><small>${t(sub)}</small></span>`, onClick); b.id = id; return b; };
    const magicBtn = makeButton('list-row', `
      <span class="list-icon">${icon('wand-sparkles')}</span>
      <span class="list-text"><b>${t('magicEdit')}</b><small>${t('magicEditSub')}</small></span>
    `, openMagicModal);
    magicBtn.id = 'btnMagicEdit';
    const pairBtn = makeButton('list-row', `
      <span class="list-icon">${icon('contrast')}</span>
      <span class="list-text"><b>${t('beforeAfter')}</b><small>${t('beforeAfterSub')}</small></span>
    `, openBeforeAfterModal);
    pairBtn.id = 'btnBeforeAfter';
    const tools = document.createElement('div');
    tools.className = 'stack';
    const stockBtn = makeButton('list-row', `
      <span class="list-icon">${icon('image')}</span>
      <span class="list-text"><b>${t('stockTitle')}</b><small>${t('stockSub')}</small></span>
    `, () => openStockModal());
    stockBtn.id = 'btnStock';
    tools.append(row('btnAutoEdit', 'sparkles', 'autoTitle', 'autoRow', () => openAutoModal()), row('btnMoments', 'scissors', 'momentsTitle', 'momentsRow', openMomentsModal), magicBtn, pairBtn, stockBtn, row('btnPost', 'image', 'postTitle', 'postRow', () => openPostModal()));
    const owed = creditsOf(p).length;
    if (owed) {
      const credits = makeButton('list-row', `
        <span class="list-icon">${icon('badge-check')}</span>
        <span class="list-text"><b>${t('creditsTitle')}</b><small><bdi>${owed}</bdi></small></span>
      `, openCreditsModal);
      credits.id = 'btnCredits';
      tools.append(credits);
    }
    body.appendChild(tools);

    addSectionLabel(body, t('builtInScenes'));
    const grid = document.createElement('div');
    grid.className = 'tile-grid wide';
    SCENES.forEach(([preset, name]) => {
      const tile = makeButton('tile', `<canvas width="192" height="108"></canvas><span dir="ltr">${name}</span>`, () => {
        if (!edit('addClip', { type: 'scene', scene: preset, name, contrast: 1.05, saturation: 1.1 })) return;
        showToast(`${name} +`);
      });
      drawProceduralScene(tile.firstChild.getContext('2d'), preset, 1200, 192, 108);
      grid.appendChild(tile);
    });
    body.appendChild(grid);
  } else if (state.activeShelf === 'text') {
    if (captionList) { renderCaptionList(body); return; }
    if (speechPanel) { renderSpeechPanel(body); return; }
    const presets = [
      {
        label: t('addHeadline'),
        sub: t('choice_pop'),
        create: () => ({
          text: t('newHeadline'), durationMs: 3200,
          posX: 0.5, posY: 0.28, sizeSp: 38, color: '#FFFFFF', bgColor: '#6366F1',
          font: 'sans', animIn: 'pop', animOut: 'fade'
        })
      },
      {
        label: t('addNeonBadge'),
        sub: t('choice_zoom'),
        create: () => ({
          text: t('newBadge'), durationMs: 3000,
          posX: 0.5, posY: 0.45, sizeSp: 36, color: '#FFFFFF', bgColor: '#FF6B35',
          font: 'sans', animIn: 'zoom', animOut: 'fade'
        })
      },
      {
        label: t('addLowerThird'),
        sub: t('choice_slide-up'),
        create: () => ({
          text: `${state.brand.name} • ${state.brand.phone}`, durationMs: 3800,
          posX: 0.5, posY: 0.82, sizeSp: 26, color: '#FFFFFF', bgColor: '#0F172A',
          font: 'sans', animIn: 'slide-up', animOut: 'fade'
        })
      },
      {
        label: t('addCaption'),
        sub: t('choice_typewriter'),
        create: () => ({
          text: t('newCaption'), durationMs: 2600,
          posX: 0.5, posY: 0.88, sizeSp: 25, color: '#FFD60A', bgColor: '#000000',
          font: 'sans', animIn: 'typewriter', animOut: 'fade'
        })
      },
      {
        label: t('addSubtitle'),
        sub: t('outline'),
        caption: true,
        create: () => captionLayer(0, 2600, t('newCaption'))
      },
      {
        label: t('addKaraoke'),
        sub: t('choice_karaoke'),
        create: () => ({
          text: t('newKaraoke'), durationMs: 3200,
          posX: 0.5, posY: 0.8, sizeSp: 30, color: '#FFD60A', bgColor: 'transparent',
          font: 'display', stroke: 2.5, fx: 'shadow', animIn: 'karaoke', animOut: 'fade'
        })
      },
      {
        label: t('addGlow'),
        sub: t('fx_glow'),
        create: () => ({
          text: t('newBadge'), durationMs: 3000,
          posX: 0.5, posY: 0.5, sizeSp: 44, color: '#22D3EE', bgColor: 'transparent',
          font: 'sans', fx: 'glow', animIn: 'bounce', animOut: 'zoom'
        })
      }
    ];

    const list = document.createElement('div');
    list.className = 'stack';
    presets.forEach(pr => {
      const look = pr.create();
      const outline = look.stroke ? '-webkit-text-stroke: 1px #000; paint-order: stroke fill;' : '';
      const glow = look.fx === 'glow' ? `text-shadow: 0 0 10px ${look.color};` : look.fx === 'shadow' ? 'text-shadow: 0 2px 4px rgba(0,0,0,.8);' : '';
      list.appendChild(makeButton('list-row', `
        <span class="text-sample" aria-hidden="true" style="color: ${look.color}; background: ${look.bgColor === 'transparent' ? '#3F3F46' : look.bgColor}; font-family: ${TEXT_FONTS[look.font] || TEXT_FONTS.sans}; ${outline} ${glow}">Aa</span>
        <span class="list-text"><b>${pr.label}</b><small>${pr.sub}</small></span>
        ${icon('plus')}
      `, () => {
        if (!pr.caption) addLayer('addText', look, pr.label + ' ✓');
        else if (edit('addCaptions', { captions: [{ text: look.text, startMs: Math.round(state.timeMs), durationMs: look.durationMs }] })) showToast(pr.label + ' ✓');
      }));
    });
    const question = makeButton('list-row', `<span class="list-icon">${icon('message-circle')}</span><span class="list-text"><b>${t('questionTitle')}</b><small>${t('questionRow')}</small></span>`, openQuestionModal);
    question.id = 'btnQuestion';
    list.appendChild(question);
    body.appendChild(list);

    const speechBtn = makeButton('list-row', `
      <span class="list-icon">${icon('captions')}</span>
      <span class="list-text"><b>${t('speechTitle')}</b><small>${t('speechTitleSub')}</small></span>
    `, () => openSpeechModal());
    speechBtn.id = 'btnSpeech';
    const listBtn = makeButton('list-row', `
      <span class="list-icon">${icon('pencil')}</span>
      <span class="list-text"><b>${t('captionsEdit')}</b><small>${t('captionsEditSub')}</small></span>
    `, openCaptionList);
    listBtn.id = 'btnEditCaptions';
    const captionTools = document.createElement('div');
    captionTools.className = 'stack';
    const translateBtn = makeButton('list-row', `
      <span class="list-icon">${icon('languages')}</span>
      <span class="list-text"><b>${t('translateTitle')}</b><small>${t('translateTitleSub')}</small></span>
    `, () => openTranslateModal());
    translateBtn.id = 'btnTranslate';
    const textBtn = makeButton('list-row', `
      <span class="list-icon">${icon('text-cursor')}</span>
      <span class="list-text"><b>${t('editByText')}</b><small>${t('editByTextSub')}</small></span>
    `, () => openSpeechPanel());
    textBtn.id = 'btnEditByText';
    captionTools.append(textBtn, speechBtn, listBtn, translateBtn);
    body.prepend(captionTools);
    const srtBtn = makeButton('btn block', `${icon('captions')}${t('importCaptions')}`, () => document.getElementById('fileInputCaptions').click());
    srtBtn.id = 'btnImportCaptions';
    const typeBtn = makeButton('btn block', `${icon('pencil')}${t('typeCaptions')}`, openCaptionsModal);
    typeBtn.id = 'btnTypeCaptions';
    const tools = document.createElement('div');
    tools.className = 'stack';
    tools.append(typeBtn, srtBtn);
    body.appendChild(tools);
  } else if (state.activeShelf === 'stickers') {
    const shapes = [
      { shape: 'circle', label: t('shape_circle'), col: '#FF6B35' },
      { shape: 'rect', label: t('shape_rect'), col: '#6366F1' },
      { shape: 'arrow', label: t('shape_arrow'), col: '#10B981' },
      { shape: 'line', label: t('shape_line'), col: '#FFD60A' },
      { shape: 'pixelate', label: t('shape_pixelate'), col: '#FFFFFF' }
    ];
    addSectionLabel(body, t('laneShapes'));
    const sGrid = document.createElement('div');
    sGrid.className = 'btn-row fill stacked';
    shapes.forEach(sh => sGrid.appendChild(makeButton('btn', icon(SHAPE_ICONS[sh.shape]) + sh.label, () => addLayer('addShape', { shape: sh.shape, durationMs: 3200, color: sh.col }, sh.label + ' +'))));
    body.appendChild(sGrid);

    addSectionLabel(body, t('shelfStickers'));
    const emojis = ['🔥', '✨', '🚀', '💯', '🎯', '⭐', '💎', '🎉', '👑', '⚡', '❤️', '🎬', '😂', '😍', '👏', '👍', '🙏', '💪', '🎵', '📍', '✅', '❌', '➡️', '💬'];
    const eGrid = document.createElement('div');
    eGrid.className = 'emoji-grid';
    emojis.forEach(em => eGrid.appendChild(makeButton('btn', em, () => addLayer('addText', { text: em, sizeSp: 56, animIn: 'pop', animOut: 'fade' }, em + ' +'))));
    body.appendChild(eGrid);
  } else if (state.activeShelf === 'audio') {
    body.appendChild(makeButton('btn block', `${icon('folder-open')}${t('uploadAudioBtn')}`, () => document.getElementById('fileInputMedia').click()));
    if (canRecordVoice()) {
      const recBtn = makeButton(`btn block ${voiceRecording ? 'recording' : ''}`,
        `${voiceRecording ? '<span class="rec-dot"></span>' : icon('mic')}<span>${t(voiceRecording ? 'stopRecording' : 'recordVoice')}</span>`,
        () => (voiceRecording ? stopVoiceOver() : startVoiceOver()));
      recBtn.id = 'btnVoiceOver';
      body.appendChild(recBtn);
    }
    const voiceBtn = makeButton('list-row', `
      <span class="list-icon">${icon('audio-waveform')}</span>
      <span class="list-text"><b>${t('voiceTitle')}</b><small>${t('voiceSub')}</small></span>
    `, () => openVoiceModal());
    voiceBtn.id = 'btnCleanVoice';
    body.appendChild(voiceBtn);
    body.appendChild(makeButton('btn block', `${icon('move-horizontal')}${t('fitVideoToAudio')}`, () => {
      if (!p.clips.length || !p.audioTracks.length) return;
      if (edit('fitClipsToSound')) showToast(t('fitVideoToAudio') + ' ✓');
    }));

    // The library: tracks and effects that NovaCut makes itself, so they are free to use anywhere.
    const tabs = addSegmented(body, [['music', `${icon('music')}${t('libMusic')}`], ['sfx', `${icon('audio-lines')}${t('libEffects')}`]], soundTab,
      (tab) => { soundTab = tab; renderShelf(); });
    tabs.querySelectorAll('button').forEach((b) => { b.dataset.soundTab = b.dataset.value; });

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
        <span class="list-text"><b>${esc(title)}</b><small>${esc(sub)}</small></span>
        <button class="btn ghost icon-only" data-sound-add aria-label="${esc(t('addToTimeline'))} ${esc(title)}" title="${esc(t('addToTimeline'))}">${icon('plus')}</button>
      `;
      row.querySelector('[data-sound-play]').addEventListener('click', () => {
        const started = toggleSoundPreview(key);
        renderShelf();
        started.then(() => { if (state.activeShelf === 'audio') renderShelf(); });
      });
      row.querySelector('[data-sound-add]').addEventListener('click', onAdd);
      return row;
    };
    const addSound = (args, name) => {
      stopSoundPreview();
      const done = edit('addSound', args);
      if (!done) return;
      soundBuffer(getSelectedObject()); // starts making it, so it is ready when Play is pressed
      renderShelf();
      showToast(name + ' ✓');
    };

    if (soundTab === 'music') {
      const cats = document.createElement('div');
      cats.className = 'cat-row';
      cats.innerHTML = MUSIC_CATEGORIES.map(c => `<button data-music-cat="${c}" ${onAttrs('btn', musicCat === c)}>${t('musicCat_' + c)}</button>`).join('');
      cats.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { musicCat = b.dataset.musicCat; renderShelf(); }));
      body.appendChild(cats);
      const list = document.createElement('div');
      list.className = 'track-list';
      MUSIC_TRACKS.filter(tr => musicCat === 'all' || tr.cat === musicCat).forEach((tr) => {
        list.appendChild(soundRow(`${BUILT_IN}music:${tr.id}`, tr.name, `${t('musicCat_' + tr.cat)} · \u2066${tr.bpm} BPM\u2069`, tr.colors, () => {
          addSound({ type: 'music', track: tr.id }, tr.name);
        }));
      });
      body.appendChild(list);
    } else {
      const cats = document.createElement('div');
      cats.className = 'cat-row';
      SFX_CATEGORIES.forEach((cat) => {
        const b = setOn(makeButton('btn', t('sfxCat_' + cat), () => { sfxCat = cat; renderShelf(); }), sfxCat === cat);
        b.dataset.sfxCat = cat;
        cats.appendChild(b);
      });
      body.appendChild(cats);
      const list = document.createElement('div');
      list.className = 'track-list';
      SFX_LIST.filter(fx => sfxCat === 'all' || fx.cat === sfxCat).forEach((fx) => {
        list.appendChild(soundRow(`${BUILT_IN}sfx:${fx.id}`, t('sfx_' + fx.id), (fx.ms / 1000).toFixed(1) + ' ' + t('secondsShort'), ['#3F3F46', '#18181B'], () => {
          addSound({ type: 'sfx', effect: fx.id, startMs: Math.round(state.timeMs) }, t('sfx_' + fx.id));
        }));
      });
      body.appendChild(list);
    }
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = t('libLicense');
    body.appendChild(note);
  } else if (state.activeShelf === 'filters') {
    const target = (state.selectedType === 'clip' && getSelectedObject()) || (p.clips || [])[0];
    if (target) {
      addLookTiles(body, target, (id) => {
        state.selectedType = 'clip';
        state.selectedId = target.id;
        edit('updateClip', { clipId: target.id, filter: id });
        renderShelf();
        showToast(t('filter_' + id));
      });
    }
  } else if (state.activeShelf === 'brand') {
    const name = addField(body, 'brandNameIn', t('businessName'), state.brand.name);
    const phone = addField(body, 'brandPhoneIn', t('phone'), state.brand.phone);
    const website = addField(body, 'brandWebIn', t('website'), state.brand.website);
    const save = () => {
      state.brand.name = name.value.trim() || 'NovaCut Studio';
      state.brand.phone = phone.value.trim();
      state.brand.website = website.value.trim();
      saveBrand();
    };
    const applyBtn = makeButton('btn tonal block', t('saveApplyBrand'), () => {
      save();
      addLayer('addText', {
        text: `${state.brand.name} • ${state.brand.phone}`, durationMs: 3500, posY: 0.85, sizeSp: 28, bgColor: '#6366F1', animIn: 'pop', animOut: 'fade'
      }, t('brandingTitle') + ' ✓');
    });
    applyBtn.id = 'btnApplyBrandKit';
    body.appendChild(applyBtn);

    const logo = brandLogo();
    const logoBtn = makeButton('list-row', `
      <span class="list-icon">${icon('image')}</span>
      <span class="list-text"><b>${t('logo')}</b><small>${t(logo ? 'logoChange' : 'logoChoose')}</small></span>
    `, () => {
      save();
      pickFiles('image/*', false, ([file]) => setBrandLogo(file).then(renderShelf));
    });
    logoBtn.id = 'btnBrandLogo';
    if (logo) {
      mediaUrl(logo).then((url) => {
        if (!url) { renderShelf(); return; } // its file is gone
        logoBtn.firstElementChild.innerHTML = '<img alt="" />';
        logoBtn.querySelector('img').src = url;
      });
    }
    const cardsBtn = makeButton('btn block', `${icon('badge-check')}${t('addBrandCards')}`, () => { save(); addOpeningAndEnding(); });
    cardsBtn.id = 'btnBrandCards';
    const more = document.createElement('div');
    more.className = 'stack';
    const stylesBtn = makeButton('list-row', `<span class="list-icon">${icon('palette')}</span><span class="list-text"><b>${t('stylesTitle')}</b><small>${t('stylesRow')}</small></span>`, openStylesModal);
    stylesBtn.id = 'btnStyles';
    more.append(logoBtn, cardsBtn, stylesBtn);
    body.appendChild(more);
  }
}
