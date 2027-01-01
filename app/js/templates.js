/********************************************************************
 * TEMPLATES: a canvas, how pictures fit in it, and where the title and the captions go, for each place that a video is
 * made for. The operation useTemplate gives one to a project, with the brand kit in use. Captions and clips that come
 * later follow it: the project keeps its id as `template`, and the look of its captions as `captionLook`.
 *
 * On a phone, the buttons of the app cover the bottom fifth of an upright video: captions stay above it.
 ********************************************************************/
const TITLE_BOX = { color: '#131316', bgColor: '#FFFFFF' };
const TITLE_PLAIN = { color: '#FFFFFF', bgColor: 'transparent', fx: 'shadow', stroke: 2.5 };
const TEMPLATES = {
  youtube: {
    format: '16:9', fit: 'blur', maxWords: 30, icon: 'monitor', captions: { look: 'outline', sizeSp: 22, posY: 0.86 },
    title: { ...TITLE_PLAIN, sizeSp: 46, posY: 0.42, animIn: 'zoom', animOut: 'fade', font: 'display' }, titleMs: 3500
  },
  reel: {
    format: '9:16', fit: 'fill', maxWords: 4, icon: 'smartphone', captions: { look: 'words', sizeSp: 30, posY: 0.7 },
    title: { ...TITLE_PLAIN, sizeSp: 42, posY: 0.24, animIn: 'pop', animOut: 'fade', font: 'display' }, titleMs: 3000
  },
  short: {
    format: '9:16', fit: 'fill', maxWords: 3, icon: 'zap', captions: { look: 'words', sizeSp: 34, posY: 0.66 },
    title: { ...TITLE_BOX, sizeSp: 26, posY: 0.15, animIn: 'slide-down', animOut: 'none', font: 'sans' }, titleMs: 0
  },
  tiktok: {
    format: '9:16', fit: 'fill', maxWords: 5, icon: 'music', captions: { look: 'box', sizeSp: 26, posY: 0.68 },
    title: { ...TITLE_BOX, sizeSp: 32, posY: 0.26, animIn: 'bounce', animOut: 'zoom', font: 'sans' }, titleMs: 3500
  },
  podcast: {
    format: '1:1', fit: 'blur', maxWords: 5, icon: 'mic', captions: { look: 'words', sizeSp: 30, posY: 0.84 },
    title: { ...TITLE_BOX, sizeSp: 22, posY: 0.1, animIn: 'fade', animOut: 'none', font: 'sans' }, titleMs: 0
  },
  tutorial: {
    format: '16:9', fit: 'blur', maxWords: 30, icon: 'list-checks', captions: { look: 'box', sizeSp: 20, posY: 0.89 },
    title: { ...TITLE_BOX, sizeSp: 28, posY: 0.14, animIn: 'slide-down', animOut: 'fade', font: 'sans' }, titleMs: 5000
  },
  feed: {
    format: '4:5', fit: 'fill', maxWords: 30, icon: 'image', captions: { look: 'outline', sizeSp: 26, posY: 0.84 },
    title: { ...TITLE_PLAIN, sizeSp: 38, posY: 0.16, animIn: 'fade', animOut: 'fade', font: 'serif' }, titleMs: 4000
  }
};
const templateOf = (p) => (Object.hasOwn(TEMPLATES, p.template || '') ? TEMPLATES[p.template] : null);

/** Whether somebody filled a kit in: one that is as it came has nothing to say about a video. */
const isBrandSet = (kit) => !!(kit.logoKey || Object.keys(BRAND_TEXTS).some(key => kit[key])) || Object.entries(BRAND_COLORS).some(([key, usual]) => kit[key] !== usual) || kit.font !== 'sans' || kit.captions !== 'outline';

/** The title as large as the template has it, or smaller until it takes three lines. */
function fitTitle(p, look, text) {
  const style = { ...look };
  let lines = breakLines(p, style, text, 3);
  while (!lines && style.sizeSp > 16) {
    style.sizeSp -= 2;
    lines = breakLines(p, style, text, 3);
  }
  return { ...style, text: lines || text };
}

/** A small drawing of a template: its shape, its title and its captions. */
function templateDrawing({ format, captions, title, titleMs }) {
  const [w, h] = FORMATS.find(([a, b]) => ratioString(a, b) === format);
  const height = Math.min(4.75, 3.75 * Math.sqrt(h / w));
  const bar = (kind, posY, sizeSp) => `<span class="${kind}" style="top: ${posY * 100}%; height: ${Math.round(sizeSp / 6.4)}%"></span>`;
  return `<span class="ratio-shape template-shape" style="--ratio: ${w} / ${h}; --h: ${height.toFixed(2)}rem">${bar(titleMs ? 'bar-title' : 'bar-title solid', title.posY, title.sizeSp)}${bar('bar-captions', captions.posY, captions.sizeSp)}</span>`;
}

const templateChoice = { title: '', brandId: null };

/** Chooses a template: for the open project, or with `fresh` for a new one, with or without files. */
function openTemplatesModal({ fresh = false, chosen = 'reel' } = {}) {
  pausePlayback();
  const p = fresh ? null : activeProject();
  if (p && templateOf(p)) chosen = p.template;
  Object.assign(templateChoice, { title: (p && ((p.textLayers.find(tl => tl.part === 'title') || {}).text || '').replace(/\n/g, ' ')) || '', brandId: isBrandSet(state.brand) ? state.brand.id : '' });
  openModal(t('templatesTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const list = document.createElement('div');
      list.className = 'template-list';
      Object.entries(TEMPLATES).forEach(([id, template]) => {
        const b = setOn(makeButton('format-card', `<span class="format-frame">${templateDrawing(template)}</span><span class="format-text"><b>${t('template_' + id)}</b><small class="mono" dir="ltr">${template.format}</small></span>`, () => { chosen = id; draw(); }), id === chosen);
        b.dataset.template = id;
        list.appendChild(b);
      });
      body.appendChild(list);
      hint(body, t('templateSub_' + chosen));
      const title = addField(body, 'templateTitle', t('templateTitleField'), templateChoice.title);
      Object.assign(title, { maxLength: 100, dir: 'auto' });
      title.addEventListener('input', () => { templateChoice.title = title.value; });
      const kits = state.brands.filter(isBrandSet);
      if (kits.length) addSelect(body, 'templateBrand', t('brandPick'), [...kits.map(x => [x.id, brandName(x)]), ['', t('templateNoBrand')]], templateChoice.brandId, (id) => { templateChoice.brandId = id; });
      const kit = () => state.brands.find(x => x.id === templateChoice.brandId);
      const give = () => {
        const words = templateChoice.title.trim();
        return edit('useTemplate', { template: chosen, ...(words ? { title: words } : {}), ...(kit() ? { brandId: kit().id } : { brand: false }) });
      };
      const go = (then) => { if (kit()) withLogo(kit(), then); else then(); };
      if (p) {
        const use = makeButton('btn primary block large', `${icon('check')}${t('templateUse')}`, () => go(() => { if (give()) { closeModal(); showToast(t('template_' + chosen) + ' ✓'); } }));
        use.id = 'btnTemplateUse';
        body.appendChild(use);
        hint(body, t('templateUndo'));
        return;
      }
      const start = (files) => go(async () => {
        const [w, h] = FORMATS.find(([a, b]) => ratioString(a, b) === TEMPLATES[chosen].format);
        closeModal();
        createNewProjectWithRatio(w, h, templateChoice.title.trim());
        if (files) await importMediaFiles(files);
        give();
      });
      const pick = makeButton('btn primary block large', `${icon('folder-open')}${t('chooseMedia')}`, () => pickFiles('image/*,video/*', true, start));
      pick.id = 'btnTemplateFiles';
      const empty = makeButton('btn block', `${icon('plus')}${t('templateEmpty')}`, () => start());
      empty.id = 'btnTemplateEmpty';
      body.append(pick, empty);
    });
    draw();
  });
}
