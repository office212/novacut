/********************************************************************
 * HOUSE STYLE: the look of a video that came out well, kept under a name and given to others.
 *
 * It is how things look and never what they say: colors and light of the clips, the transition, the style of the
 * captions and of the titles, and the music. One of them can be the house style, which automatic edits use.
 ********************************************************************/
const STYLES_KEY = 'novacut_styles';
const STYLES_MAX = 30;
const STYLE_CLIP = { filter: 'none', fit: 'fill', brightness: 0, contrast: 1, saturation: 1, warmth: 0, hue: 0, vignette: 0, grain: 0 };
const STYLE_TEXT = { font: 'sans', color: '#FFFFFF', bgColor: 'transparent', fx: 'none', stroke: 0, strokeColor: '#000000', animIn: 'none', animOut: 'none', sizeSp: 30 };

/** { list: [{ id, name, look }], house: the id of the house style, or null } */
function readStyles() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STYLES_KEY)); } catch (e) {}
  const list = (Array.isArray(saved && saved.list) ? saved.list : []).filter(x => x && typeof x.id === 'string' && typeof x.name === 'string' && x.look && typeof x.look === 'object').slice(0, STYLES_MAX);
  return { list, house: list.some(x => x.id === (saved && saved.house)) ? saved.house : null };
}

function saveStyles(styles) {
  try { localStorage.setItem(STYLES_KEY, JSON.stringify(styles)); return true; } catch (e) { showToast(t('storageFull')); return false; }
}

/** What most of a list has: its fields together, weighed by `weight`. */
function mostCommon(items, describe, weight = () => 1) {
  const count = new Map();
  items.forEach((x) => { const key = JSON.stringify(describe(x)); count.set(key, (count.get(key) || 0) + weight(x)); });
  const [best] = [...count].sort((a, b) => b[1] - a[1]);
  return best ? JSON.parse(best[0]) : null;
}

const fieldsOf = (usual) => (item) => Object.fromEntries(Object.entries(usual).map(([key, v]) => [key, item[key] === undefined ? v : item[key]]));

/** The look of a project: { clips, transition, captions, titles, music }, each only if it has one. */
function learnLook(p) {
  const main = mainClips(p).filter(c => !c.starter);
  const texts = (p.textLayers || []).filter(tl => tl.text && !tl.under && !tl.card);
  const captions = mostCommon(texts.filter(tl => tl.caption), tl => ({ ...fieldsOf(STYLE_TEXT)(tl), posX: tl.posX ?? 0.5, posY: tl.posY ?? 0.8 }));
  const titles = mostCommon(texts.filter(tl => !tl.caption), fieldsOf(STYLE_TEXT), tl => tl.durationMs);
  const joins = main.slice(1).filter((c, i) => joinsOthers(main[i], c));
  const transition = mostCommon(joins, c => ({ transitionIn: c.transitionIn || 'none', transitionMs: c.transitionMs || 600 }));
  const music = (p.audioTracks || []).filter(a => a.type === 'music' && !a.muted).sort((a, b) => b.durationMs - a.durationMs)[0];
  return {
    ...(main.length ? { clips: mostCommon(main, fieldsOf(STYLE_CLIP), c => c.durationMs) } : {}), ...(transition ? { transition } : {}), ...(captions ? { captions } : {}), ...(titles ? { titles } : {}),
    ...(music ? { music: { track: music.genre, volume: music.volume ?? 0.85, duck: !!music.duck } } : {})
  };
}

/** Whether two clips that follow each other are of different things. A cut inside one recording takes no transition. */
const joinsOthers = (a, b) => !mediaKeyOf(a) || mediaKeyOf(a) !== mediaKeyOf(b);

/** The operations that give a project a look. What it has no place for is left out, and so is music where there is some. */
function styleSteps(p, look, { music = true } = {}) {
  const steps = [];
  const fits = (fields, args) => { try { checkFields(fields, args); return true; } catch (e) { return false; } }; // from another version, or changed by hand
  const add = (operation, args) => { if (fits(OPERATIONS.get(operation).args, args)) steps.push({ operation, args }); };
  const differs = (items, fields) => items.some(x => Object.entries(fields).some(([key, v]) => (x[key] === undefined ? { ...STYLE_CLIP, ...STYLE_TEXT }[key] : x[key]) !== v));
  const main = mainClips(p);
  if (main.length && (look.clips || look.transition)) {
    const args = { ...look.clips, ...look.transition };
    if (differs(main, look.clips || {}) || (look.transition && main.some((c, i) => i && joinsOthers(main[i - 1], c) && c.transitionIn !== look.transition.transitionIn))) add('styleClips', args);
  }
  const captions = captionsOf(p).filter(tl => !tl.under);
  if (look.captions && captions.length && differs(captions, look.captions)) add('setCaptionStyle', look.captions);
  if (look.titles) p.textLayers.filter(tl => tl.text && !tl.caption && !tl.card && differs([tl], look.titles)).forEach(tl => add('updateText', { textId: tl.id, ...look.titles }));
  if (music && look.music && !p.audioTracks.some(a => a.type === 'music' || (a.type === 'file' && !a.voice && !(p.transcripts || {})[a.mediaKey]))) add('addSound', { type: 'music', ...look.music });
  return steps;
}

function houseLook() {
  const { list, house } = readStyles();
  return house ? list.find(x => x.id === house).look : null;
}

/** Gives the open project a saved look, as one change. What a standing rule forbids is left out. */
function applyStyle({ name, look }) {
  const draft = draftEdit(activeProject());
  styleSteps(draft.project, look).forEach(x => draft.do(x.operation, x.args));
  if (!draft.steps.length) { showToast(t(draft.skipped.length ? 'styleForbidden' : 'styleSame')); return; }
  if (draft.commit([`The look “${name}”`, `הסגנון "${name}"`])) showToast(t('styleDone'));
}

/** In words: what a look holds. */
function lookWords(look) {
  return [look.clips && t('styleHas_clips'), look.transition && look.transition.transitionIn !== 'none' && t('tabTransition'), look.captions && t('styleHas_captions'), look.titles && t('styleHas_titles'), look.music && esc(musicTrack(look.music.track).name)].filter(Boolean).join(' · ');
}

function openStylesModal() {
  pausePlayback();
  openModal(t('stylesTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      const p = activeProject();
      const styles = readStyles();
      body.innerHTML = '';
      hint(body, t('stylesIntro'));
      const form = document.createElement('form');
      form.className = 'grid gap-2';
      const name = addField(form, 'styleName', t('styleName'), p.name);
      name.maxLength = 80;
      name.dir = 'auto';
      const look = learnLook(p);
      hint(form, `${t('styleHas')} ${lookWords(look) || '—'}`);
      const save = makeButton('btn primary block', `${icon('save')}${t('styleSave')}`, () => {});
      save.id = 'btnStyleSave';
      save.type = 'submit';
      save.disabled = styles.list.length >= STYLES_MAX || !Object.keys(look).length;
      form.appendChild(save);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const called = name.value.trim();
        if (!called) { name.focus(); return; }
        const same = styles.list.find(x => x.name === called);
        if (same) same.look = look; else styles.list.unshift({ id: uid(), name: called, look });
        if (saveStyles(styles)) showToast(t('styleSaved'));
        draw();
      });
      body.appendChild(form);
      if (!styles.list.length) return;
      const list = document.createElement('ul');
      list.className = 'review-list';
      styles.list.forEach((x) => {
        const row = document.createElement('li');
        row.dataset.style = x.id;
        row.innerHTML = `<b dir="auto">${esc(x.name)}</b><small>${lookWords(x.look)}</small>`;
        const house = makeSwitch('star', t('styleHouse'), styles.house === x.id, () => { styles.house = styles.house === x.id ? null : x.id; saveStyles(styles); draw(); });
        house.dataset.house = '';
        const buttons = document.createElement('div');
        buttons.className = 'btn-row';
        const use = makeButton('btn', `${icon('palette')}${t('styleUse')}`, () => { closeModal(); applyStyle(x); });
        use.dataset.use = '';
        buttons.append(use, makeButton('btn danger', `${icon('trash-2')}${t('delete')}`, () => { styles.list = styles.list.filter(y => y !== x); saveStyles(styles); draw(); }));
        row.append(house, buttons);
        list.appendChild(row);
      });
      body.appendChild(list);
    });
    draw();
  });
}
