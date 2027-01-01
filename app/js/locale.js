/********************************************************************
 * 4. THEME & LANGUAGE ENGINE (100% DARK/LIGHT + 100% RTL/LTR I18N)
 ********************************************************************/
function applyThemeAndLocale() {
  const root = document.documentElement;
  root.setAttribute('data-theme', state.theme);
  const dict = I18N[state.lang] || I18N.he;
  root.setAttribute('lang', state.lang);
  root.setAttribute('dir', dict.dir);

  try {
    localStorage.setItem('novacut_theme', state.theme);
    localStorage.setItem('novacut_lang', state.lang);
  } catch (e) {}

  document.getElementById('themeIcon').innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
  document.querySelector('meta[name="theme-color"]').content = state.theme === 'dark' ? '#111114' : '#FBFBFC';
  document.getElementById('langBadge').textContent = dict.code;
  document.getElementById('navBackArrow').innerHTML = icon(dict.dir === 'rtl' ? 'arrow-right' : 'arrow-left');
  
  document.getElementById('lblExportTop').textContent = t('export');

  // Home labels
  document.getElementById('lblHeroTitle').textContent = t('heroTitle');
  document.getElementById('lblHeroSub').textContent = t('heroSub');
  document.getElementById('lblNewProjectBtn').textContent = t('newProject');
  document.getElementById('lblTemplates').textContent = t('templatesHome');
  renderTemplateCards();
  document.getElementById('lblRecentProjects').textContent = t('recentProjects');
  document.getElementById('inputSearchProjects').placeholder = t('searchPlaceholder');
  document.getElementById('lblPublishing').textContent = t('publishTitle');
  showPostCount();
  document.getElementById('lblImportProject').textContent = t('importProject');
  document.getElementById('lblChooseProjects').textContent = t('selectBtn');
  document.getElementById('lblDeleteChosen').textContent = t('delete');

  // Editor labels
  document.getElementById('lblGridBtn').textContent = t('gridBtn');
  document.getElementById('lblCompareBtn').textContent = t('compareBtn');
  document.getElementById('onCanvasTip').textContent = t('canvasTip');

  document.getElementById('lblShelfMedia').textContent = t('shelfMedia');
  document.getElementById('lblShelfText').textContent = t('shelfText');
  document.getElementById('lblShelfStickers').textContent = t('shelfStickers');
  document.getElementById('lblShelfAudio').textContent = t('shelfAudio');
  document.getElementById('lblShelfFilters').textContent = t('shelfFilters');
  document.getElementById('lblShelfBrand').textContent = t('shelfBrand');

  [['lblDockMedia', 'dockMedia'], ['lblDockAudio', 'dockAudio'], ['lblDockText', 'dockText'], ['lblDockShapes', 'shelfStickers'],
   ['lblDockFilters', 'shelfFilters'], ['lblDockBrand', 'dockBrand']].forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = t(key);
  });

  document.getElementById('lblQuickSplit').textContent = t('split');
  document.getElementById('lblQuickDup').textContent = t('duplicate');
  document.getElementById('lblQuickDel').textContent = t('delete');
  document.getElementById('lblMarker').textContent = t('marker');
  document.getElementById('lblSnap').textContent = t('snap');
  document.getElementById('lblZoomFit').textContent = t('fit');

  // Names of the icon-only buttons, for tooltips and screen readers
  Object.entries({
    btnNavBack: 'projectsBtn', btnRatioTop: 'ratioBtn', btnUndo: 'undoBtn', btnRedo: 'redoBtn', btnThemeToggle: 'themeBtn', btnLangOpen: 'language',
    btnSettingsOpen: 'settingsBtn', btnExportOpen: 'export', btnGridToggle: 'gridBtn', btnSplitCompareToggle: 'compareBtn', btnSnapshot: 'snapshotBtn',
    btnPreviewPlayOverlay: 'playPause', btnTransportPlay: 'playPause', btnStepStart: 'toStart', btnStepBack: 'stepBack', btnStepFwd: 'stepFwd',
    btnLoopToggle: 'loopBtn', btnQuickSplit: 'split', btnQuickDuplicate: 'duplicate', btnQuickDelete: 'delete', btnAddMarker: 'marker',
    btnSnapToggle: 'snap', btnZoomIn: 'zoomIn', btnZoomOut: 'zoomOut', btnZoomFit: 'fit', btnModalClose: 'closeBtn', btnChooseClose: 'closeBtn', vuMeter: 'meterLabel'
  }).forEach(([id, key]) => {
    const el = document.getElementById(id);
    el.title = t(key);
    el.setAttribute('aria-label', t(key));
  });

  // Names of the regions and fields, for screen readers only
  Object.entries({
    shelfRail: 'libraryLabel', dock: 'libraryLabel', inspectorTabs: 'clipToolsLabel', previewCanvas: 'previewLabel', timelineCanvas: 'timelineLabel',
    inputSearchProjects: 'searchPlaceholder'
  }).forEach(([id, key]) => document.getElementById(id).setAttribute('aria-label', t(key)));

  document.getElementById('stageKeys').textContent = t('stageKeys');

  if (state.view === 'home') {
    document.getElementById('topTitle').textContent = 'NovaCut Pro';
    document.getElementById('topSubtitle').textContent = t('appSub');
    renderHomeProjects();
  } else {
    const p = activeProject();
    document.getElementById('topTitle').textContent = p ? p.name : 'NovaCut Pro';
    document.getElementById('topSubtitle').textContent = t('appSub');
    renderShelf();
    refreshEditorUI();
  }
}
