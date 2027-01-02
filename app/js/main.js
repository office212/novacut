/********************************************************************
 * 12. EVENT LISTENERS, KEYBOARD SHORTCUTS & ANIMATION LOOP
 ********************************************************************/
window.addEventListener('DOMContentLoaded', () => {
  hydrateIcons(document);
  loadState();
  loadReviews().then(collectUnusedMedia);
  recoverPosts();
  applyThemeAndLocale();
  if (state.projects && state.projects.length > 0) {
    openProjectInEditor(state.projects[0].id);
  }

  // Shelf Category Tabs
  document.querySelectorAll('.shelf-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      captionList = null;
      leaveSpeechPanel();
      state.activeShelf = btn.getAttribute('data-shelf');
      renderShelf();
    });
  });

  const activateShelf = (name) => {
    captionList = null;
    leaveSpeechPanel();
    state.activeShelf = name;
    renderShelf();
    document.getElementById('shelfPanel').scrollIntoView({ block: 'start', behavior: glide() });
  };
  document.getElementById('dockBtnMedia').addEventListener('click', () => activateShelf('media'));
  document.getElementById('dockBtnAudio').addEventListener('click', () => activateShelf('audio'));
  document.getElementById('dockBtnText').addEventListener('click', () => activateShelf('text'));
  document.getElementById('dockBtnShapes').addEventListener('click', () => activateShelf('stickers'));
  document.getElementById('dockBtnFilters').addEventListener('click', () => activateShelf('filters'));
  document.getElementById('dockBtnBrand').addEventListener('click', () => activateShelf('brand'));

  document.getElementById('btnNavBack').addEventListener('click', returnToHome);
  document.getElementById('btnThemeToggle').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyThemeAndLocale();
  });
  document.getElementById('btnLangOpen').addEventListener('click', openLanguageModal);
  document.getElementById('btnListening').addEventListener('click', showLongWork);
  document.getElementById('btnSettingsOpen').addEventListener('click', openSettingsModal);
  document.getElementById('btnExportOpen').addEventListener('click', () => openExportModal());
  document.getElementById('btnModalClose').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  // Monitor Overlay Buttons
  document.getElementById('btnGridToggle').addEventListener('click', () => {
    state.showSafeGrid = !state.showSafeGrid;
    refreshEditorUI();
  });
  document.getElementById('btnSplitCompareToggle').addEventListener('click', () => {
    state.splitCompareMode = !state.splitCompareMode;
    refreshEditorUI();
    showToast(t(state.splitCompareMode ? 'compareOn' : 'compareOff'));
  });
  document.getElementById('btnSnapshot').addEventListener('click', () => {
    const p = activeProject();
    const canvas = document.createElement('canvas');
    renderPreviewFrame({ canvas, clean: true, scale: exportScale(p, 1080) });
    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, `${safeFileName(p.name)}_${Math.round(state.timeMs)}ms.png`);
      showToast(t('frameSaved'));
    }, 'image/png');
  });

  document.getElementById('btnPublishing').addEventListener('click', () => openPublishModal());
  document.getElementById('btnHeroNewProject').addEventListener('click', () => createNewProjectWithRatio(1080, 1920));
  renderFormatCards();
  document.getElementById('inputSearchProjects').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderHomeProjects();
  });

  document.getElementById('btnUndo').addEventListener('click', undo);
  document.getElementById('btnReview').addEventListener('click', openReviewModal);
  document.getElementById('btnNote').addEventListener('click', () => {
    if (marking || !notesOf(activeProject()).length) startMarking(mark => openNoteModal({ mark })); else openNotesModal();
  });
  document.getElementById('btnAgent').addEventListener('click', () => openAgentModal());
  document.getElementById('btnPlan').addEventListener('click', openPlanModal);
  document.getElementById('btnRedo').addEventListener('click', redo);
  document.getElementById('btnRatioTop').addEventListener('click', openRatioModal);

  const togglePlay = () => {
    const p = activeProject();
    if (!p) return;
    const dur = videoDurationMs(p);
    if (!state.playing && state.timeMs >= dur) state.timeMs = 0;
    if (voiceRecording) { if (!voiceRecording.reading) stopVoiceOver(); return; }
    if (state.playing) pausePlayback();
    else state.playing = true;
    state.lastFrameTs = performance.now();
    ensureAudioCtx();
    refreshEditorUI();
  };
  document.getElementById('btnTransportPlay').addEventListener('click', togglePlay);
  document.getElementById('btnPreviewPlayOverlay').addEventListener('click', togglePlay);
  const loopBtn = setOn(document.getElementById('btnLoopToggle'), state.loopPlayback);
  loopBtn.addEventListener('click', () => {
    state.loopPlayback = !state.loopPlayback;
    setOn(loopBtn, state.loopPlayback);
  });
  document.getElementById('btnStepStart').addEventListener('click', () => {
    pausePlayback();
    state.timeMs = 0;
    refreshEditorUI();
  });
  document.getElementById('btnStepBack').addEventListener('click', () => {
    pausePlayback();
    state.timeMs = Math.max(0, state.timeMs - 200);
    refreshEditorUI();
  });
  document.getElementById('btnStepFwd').addEventListener('click', () => {
    const p = activeProject();
    pausePlayback();
    state.timeMs = Math.min(videoDurationMs(p), state.timeMs + 200);
    refreshEditorUI();
  });
  document.getElementById('btnQuickSplit').addEventListener('click', splitSelectedClip);
  document.getElementById('btnQuickDuplicate').addEventListener('click', duplicateSelectedItem);
  document.getElementById('btnQuickDelete').addEventListener('click', deleteSelectedItem);
  document.getElementById('btnAddMarker').addEventListener('click', () => {
    if (edit('addMarker', { atMs: Math.round(state.timeMs) })) showToast(t('marker') + ' ✓');
  });
  const snapBtn = setOn(document.getElementById('btnSnapToggle'), state.snapEnabled);
  snapBtn.addEventListener('click', () => {
    state.snapEnabled = !state.snapEnabled;
    setOn(snapBtn, state.snapEnabled);
  });
  initTimeline();

  document.getElementById('btnChooseProjects').addEventListener('click', () => chooseProjects(true));
  document.getElementById('btnChooseClose').addEventListener('click', () => chooseProjects(false));
  document.getElementById('btnDeleteChosen').addEventListener('click', deleteChosenProjects);

  // Import a project from a .novacut.json backup (made with Export, project backup).
  document.getElementById('btnImportProject').addEventListener('click', () => document.getElementById('fileInputProject').click());
  document.getElementById('fileInputProject').addEventListener('change', async (e) => {
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (!file) return;
    try {
      await importBackup(file);
      renderHomeProjects();
      showToast(t('projectImported'));
    } catch (err) {
      showToast(t('notAProject'));
    }
  });

  document.getElementById('fileInputMedia').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    importMediaFiles(files);
  });

  document.getElementById('fileInputPick').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length && onFilesPicked) onFilesPicked(files);
  });

  document.getElementById('fileInputCaptions').addEventListener('change', async (e) => {
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (file) await importCaptionFile(file).catch(() => showToast(t('notCaptions')));
  });

  initStage(togglePlay);

  // Global Pro Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const backdrop = document.getElementById('modalBackdrop');
    if (backdrop && !backdrop.classList.contains('hidden')) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (state.view === 'home' && chosenProjects && e.key === 'Escape') chooseProjects(false);
    if (state.view !== 'editor') return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;
    if (e.altKey) return;
    const plainKey = !e.ctrlKey && !e.metaKey;

    if (e.code === 'Space' && plainKey) {
      e.preventDefault();
      togglePlay();
    } else if (plainKey && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      splitSelectedClip();
    } else if (plainKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      duplicateSelectedItem();
    } else if (plainKey && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deleteSelectedItem();
    } else if (plainKey && (e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      document.getElementById('btnAddMarker').click();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      redo();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      pausePlayback();
      state.timeMs = Math.max(0, state.timeMs - 100);
      refreshEditorUI();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const p = activeProject();
      pausePlayback();
      state.timeMs = Math.min(videoDurationMs(p), state.timeMs + 100);
      refreshEditorUI();
    }
  });

  new ResizeObserver(() => {
    measurePreview();
    if (state.view === 'editor' && !state.playing) renderPreviewFrame();
  }).observe(document.querySelector('.stage'));
  startAgentLink();
  window.addEventListener('pagehide', endGesture);
  window.addEventListener('storage', (e) => {
    if (e.key === 'novacut_projects_v96' && e.newValue) adoptProjects(e.newValue);
    if (e.key && e.key.startsWith(CHANGES_KEY)) changeLogs.delete(e.key.slice(CHANGES_KEY.length)); // read again when it is needed
    if (e.key !== BRANDS_KEY || !e.newValue) return;
    readBrands();
    if (state.view === 'editor' && state.activeShelf === 'brand') renderShelf();
  });

  function tick(now) {
    if (state.view === 'editor' && state.playing) {
      const p = activeProject();
      const dt = Math.max(0, Math.min(1000, now - state.lastFrameTs)); // a hidden tab doesn't jump ahead when it comes back
      state.lastFrameTs = now;
      const dur = videoDurationMs(p);
      state.timeMs += dt;
      skipProposed();
      tunePreview(dt);
      triggerPlaybackAudioTick(p, state.timeMs);
      if (state.playUntilMs !== null && state.timeMs >= state.playUntilMs) { // only one caption was asked for
        state.timeMs = Math.max(0, state.playUntilMs - 1);
        pausePlayback();
      } else if (state.timeMs >= dur) {
        stopActiveAudioSources();
        if (voiceRecording) {
          state.timeMs = dur;
          if (voiceRecording.reading) state.playing = false; // the one who reads says when it is over
          else stopVoiceOver();
        } else if (state.loopPlayback) {
          state.timeMs = 0;
          lastBeepBeat = -1;
        } else {
          state.timeMs = dur;
          state.playing = false;
          state.skip = null;
          zoomTrial = null;
        }
      }
      if (state.playing) {
        // Light per-frame update: rebuilding the inspector every frame would steal focus from its inputs.
        updateVuMeter(true);
        renderPreviewFrame();
        followPlayhead();
        renderTimeline();
        document.getElementById('tcCurrent').textContent = fmtTimeShort(state.timeMs);
        markCurrentCaption();
        followSpokenWord();
      } else {
        refreshEditorUI();
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Android hardware Back: close a dialog, then leave the editor, then exit.
  if (isNativeApp()) {
    const AppPlugin = capPlugin('App');
    AppPlugin.addListener('backButton', () => {
      const backdrop = document.getElementById('modalBackdrop');
      if (backdrop && !backdrop.classList.contains('hidden')) closeModal();
      else if (chosenProjects) chooseProjects(false);
      else if (state.view === 'editor') returnToHome();
      else AppPlugin.exitApp();
    });
  }

  // Redraw once the self-hosted fonts are ready so canvas text uses them. A title's font is loaded when it is first used.
  if (document.fonts && document.fonts.ready) {
    document.fonts.load(textFont({}, 30), 'אa').catch(() => {}); // the lines of captions are measured in it, so it can't wait until one is shown
    document.fonts.ready.then(() => { if (state.view === 'editor') refreshEditorUI(); });
    document.fonts.addEventListener('loadingdone', redrawWhenIdle);
  }

  // Offline support and "Install app" (needs http(s); skipped when opened from disk).
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !isNativeApp()) {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('NovaCut: service worker not registered', err));
  }
});
