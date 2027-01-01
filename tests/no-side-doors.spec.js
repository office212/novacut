// @ts-check
// People and agents edit in the same way: what the editor's controls do to a project, they do with operations.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test.beforeEach(({ isMobile }) => test.skip(isMobile, 'the controls are the same ones on a phone'));

test('only the operations write to a project', () => {
  const dir = path.join(__dirname, '../app/js');
  const filesWith = (pattern) => fs.readdirSync(dir).filter((f) => pattern.test(fs.readFileSync(path.join(dir, f), 'utf8'))).sort();
  // Making, copying, deleting and importing whole projects is done by home.js, modals.js and export.js.
  expect(filesWith(/\bsaveProjects\(/)).toEqual(['export.js', 'home.js', 'modals.js', 'operations.js', 'state.js']);
  expect(filesWith(/undoStack\.push\(/)).toEqual(['operations.js']);
  // magic.js does the work of the operation magicEdit.
  expect(filesWith(/\.(clips|textLayers|shapes|audioTracks)\.(push|splice|unshift|pop|shift|sort)\(/)).toEqual(['edit-ops.js', 'magic.js']);
  expect(filesWith(/\bperformEdit\(/)).toEqual(expect.arrayContaining(['operations.js']));
});

/** Opens a project with one of everything, and watches what the operations leave behind. */
async function open(page) {
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, type, durationMs, extra) => Object.assign(newMediaClip(type, { name: id }, { durationMs, transitionIn: 'none' }, {}), { id }, extra);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    Object.assign(p, {
      clips: [
        clip('scene', 'scene', 4000, { scenePreset: 'neonCity' }),
        clip('video', 'video', 6000, { mediaKey: 'film', srcStartMs: 2000, sourceDurationMs: 10000, keyframes: [{ t: 0, posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1 }] }),
        clip('photo', 'image', 2000, { imgKey: 'pic', imgData: canvas.toDataURL() }),
        clip('small', 'scene', 3000, { scenePreset: 'aurora', pip: true, startMs: 5000 })
      ],
      textLayers: [{ id: 'title', text: 'שלום Title 5', startMs: 500, durationMs: 3000, posX: 0.5, posY: 0.3, sizeSp: 30, color: '#FFFFFF' }, Object.assign(captionLayer(0, 1000, 'caption'), { id: 'cap' })],
      shapes: [{ id: 'circle', shape: 'circle', startMs: 500, durationMs: 2000, posX: 0.5, posY: 0.5, size: 0.3, color: '#FF0000' }],
      audioTracks: [
        { id: 'music', type: 'music', genre: 'lofi', name: 'Lo-fi', startMs: 0, durationMs: 9000, volume: 0.8 },
        { id: 'voice', type: 'file', mediaKey: 'speech', name: 'Voice', startMs: 1000, srcStartMs: 500, durationMs: 8000, sourceDurationMs: 9000, volume: 1 }
      ]
    });
    relayoutMainClips(p);
    const buffer = new AudioBuffer({ length: 9 * 8000, sampleRate: 8000 });
    buffer.getChannelData(0).fill(0.5, 2 * 8000, 7 * 8000);
    uploadedAudioBuffers.speech = buffer;
    state.brand = { ...state.brand, name: 'מותג', phone: '050-0000000', website: 'example.com' };
    state.timeMs = 1200;
    clearUndo();
    saveProjects();
    refreshEditorUI();

    const now = () => JSON.stringify(activeProject());
    let left = now(); // how the last operation, undo or redo left the project
    let edits = 0;
    editListeners.add(() => { left = now(); edits++; });
    /** Uses every control of a panel, one after another, and undoes what it did. `show` draws the panel again. */
    window.tryAll = (show, root, skip) => {
      const problems = [];
      let used = 0;
      let edited = 0;
      const list = () => [...document.querySelectorAll(`${root} button, ${root} input, ${root} textarea`)].filter((el) => !el.disabled && !(skip && el.matches(skip)));
      show();
      const count = list().length;
      for (let i = 0; i < count; i++) {
        show();
        const el = list()[i];
        const name = (el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 40);
        const before = now();
        const editsBefore = edits;
        if (el.matches('button')) {
          el.click();
        } else if (el.type === 'range') { // two steps of one turn, then let go
          [0.3, 0.7].forEach((k) => {
            el.value = String(Number(el.min) + (Number(el.max) - Number(el.min)) * k);
            el.dispatchEvent(new Event('input', { bubbles: true }));
          });
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          el.value = el.type === 'color' ? '#123456' : el.value + 'א';
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        used++;
        if (now() !== left) problems.push(`${name}: changed the project without an operation`);
        if (edits > editsBefore + 1) problems.push(`${name}: ${edits - editsBefore} undo steps`);
        if (localStorage.getItem('novacut_projects_v96') !== JSON.stringify(state.projects)) problems.push(`${name}: not saved`);
        if (edits > editsBefore) {
          edited++;
          undo();
          if (now() !== before) problems.push(`${name}: not undone exactly`);
        }
        if (!document.getElementById('modalBackdrop').classList.contains('hidden')) closeModal();
      }
      return { problems, used, edited };
    };
  });
}

for (const [type, ids] of Object.entries({ clip: ['scene', 'video', 'photo', 'small'], text: ['title', 'cap'], shape: ['circle'], audio: ['music', 'voice'] })) {
  test(`every control of the panel of a ${type} is an operation that can be undone`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    const found = await page.evaluate(([kind, list]) => {
      const tabs = kind === 'clip' ? ['filter', 'adjust', 'trim', 'transform', 'transition', 'speed', 'effects'] : [''];
      return list.flatMap((id) => tabs.map((tab) => ({
        id, tab, ...window.tryAll(() => {
          Object.assign(state, { selectedType: kind, selectedId: id, timeMs: 1200, ...(tab ? { activeClipTab: tab } : {}) });
          refreshEditorUI();
        }, '#inspectorBody')
      })));
    }, [type, ids]);
    found.forEach(({ id, tab, problems, edited }) => {
      expect(problems, `${id} ${tab}`).toEqual([]);
      expect(edited, `${id} ${tab}: something was changed`).toBeGreaterThan(1);
    });
  });
}

test('everything the library adds is an operation that can be undone', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  // Choosing files and recording start a dialog of the browser, and are covered by their own tests.
  await page.evaluate(() => edit('setTranscript', { mediaKey: 'speech', language: 'he', words: ['אז', 'אה', 'שלום'].map((text, i) => ({ text, startMs: 2000 + i * 500, endMs: 2400 + i * 500 })) }));
  const found = await page.evaluate(() => ['media', 'text', 'text/captions', 'text/speech', 'stickers', 'audio/music', 'audio/sfx', 'filters', 'brand'].map((shelf) => ({
    shelf, ...window.tryAll(() => {
      musicCat = 'all';
      sfxCat = 'all';
      captionList = null;
      leaveSpeechPanel();
      soundTab = shelf.split('/')[1] || 'music';
      Object.assign(state, { activeShelf: shelf.split('/')[0], selectedType: 'clip', selectedId: 'scene', timeMs: 1200 });
      refreshEditorUI();
      renderShelf();
      if (shelf === 'text/captions') openCaptionList();
      if (shelf === 'text/speech') { openSpeechPanel(); setMark(0, 1); }
    }, '#shelfBody', '#btnVoiceOver, [data-sound-play]')
  })));
  found.forEach(({ shelf, problems, edited }) => {
    expect(problems, shelf).toEqual([]);
    expect(edited, `${shelf}: something was changed`).toBeGreaterThan(0);
  });
});

test('a project saved by an earlier version, with parts of a millisecond in it, can be edited', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const p = activeProject();
    p.clips.filter((c) => !c.pip).forEach((c) => { c.durationMs += 0.4; });
    relayoutMainClips(p);
    p.clips.find((c) => c.id === 'video').srcStartMs = 2000.7;
    [...p.textLayers, ...p.shapes, ...p.audioTracks].forEach((x) => { x.startMs += 0.45; x.durationMs += 0.3; });
    p.markers = [1000.5];
    sessionStorage.old = JSON.stringify(state.projects);
  });
  // open() clears the storage when a page starts, so the old project is put there after that.
  await page.addInitScript(() => localStorage.setItem('novacut_projects_v96', sessionStorage.old));
  await page.reload();
  const result = await page.evaluate(() => {
    const p = activeProject();
    const main = mainClips(p);
    const touch = main.every((c, i) => c.startMs === (i ? main[i - 1].startMs + main[i - 1].durationMs : 0));
    const parts = (JSON.stringify(p).match(/"(startMs|durationMs|srcStartMs|markers)":\[?\d+\.\d/g) || []);
    Object.assign(state, { selectedType: 'clip', selectedId: 'photo', timeMs: 1e6, activeClipTab: 'transform' });
    refreshEditorUI();
    document.querySelector('#inspectorBody [data-key]').click(); // a keyframe at the end of the clip
    state.brand.name = 'Brand';
    return { touch, parts, keyframes: (getSelectedObject().keyframes || []).length, cards: !!edit('addBrandCards', {}), split: !!edit('splitItem', { itemId: 'video', atMs: 6000 }) };
  });
  expect(result).toEqual({ touch: true, parts: [], keyframes: 1, cards: true, split: true });
});
