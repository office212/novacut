// @ts-check
// Trust: a large edit needs a plan the person approved, and standing rules hold in everything that isn't done by hand.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });
async function open(page, lang = 'en') {
  await page.addInitScript((code) => { localStorage.clear(); localStorage.setItem('novacut_lang', code); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    const clip = (id, durationMs, extra) => Object.assign(newMediaClip('scene', { name: id }, { scenePreset: 'aurora', durationMs, transitionIn: 'none' }, {}), { id }, extra);
    const word = (text, startMs) => [startMs, startMs + 400, text];
    Object.assign(p, {
      clips: [clip('a', 30000), clip('b', 30000)], textLayers: [], shapes: [], markers: [],
      audioTracks: [{ id: 'voice', type: 'file', mediaKey: 'speech', name: 'Voice', startMs: 1000, srcStartMs: 0, durationMs: 8000, sourceDurationMs: 9000, volume: 1 }],
      transcripts: { speech: { language: 'he', words: [word('שלום', 0), word('לכולם', 500), word('היום', 1000)] } }
    });
    relayoutMainClips(p);
    clearUndo();
    saveProjects();
    refreshEditorUI();
  });
}
const call = (page, name, ...args) => page.evaluate(([fn, list]) => window.novacut[fn](...list), [name, args]);
const project = (page) => page.evaluate(() => JSON.stringify(activeProject()));
const PLAN = {
  title: 'לקצר את הפתיחה ולהוסיף כותרת', about: 'הסוף נשאר כמו שהוא',
  steps: [
    { text: 'להוריד 10 שניות מההתחלה', operations: [{ operation: 'cutRange', args: { fromMs: 10000, toMs: 20000 } }] },
    { text: 'להוסיף כותרת "שיעור 5"', operations: [{ operation: 'addText', args: { text: 'שיעור 5', startMs: 0 } }] },
    { text: 'לבחור מוזיקה שקטה' }
  ]
};

test('a large edit without a plan is refused, and so are many small ones', async ({ page }) => {
  await open(page);
  const before = await project(page);
  expect(await call(page, 'run', 'cutRange', { fromMs: 10000, toMs: 20000 })).toMatchObject({ ok: false, error: { code: 'needsPlan' } });
  expect(await call(page, 'run', 'magicEdit', { style: 'calm' })).toMatchObject({ ok: false, error: { code: 'needsPlan' } });
  expect(await project(page)).toBe(before);
  for (let i = 0; i < 2; i++) expect(await call(page, 'run', 'cutRange', { fromMs: 20000, toMs: 22500 })).toMatchObject({ ok: true });
  expect(await call(page, 'run', 'cutRange', { fromMs: 20000, toMs: 22500 })).toMatchObject({ ok: false, error: { code: 'needsPlan' } });
  await page.evaluate(() => edit('addMarker', { atMs: 100 })); // the person edits too, so they are looking
  expect(await call(page, 'run', 'cutRange', { fromMs: 20000, toMs: 22500 })).toMatchObject({ ok: true });
  // A plan that was never approved opens nothing.
  expect(await call(page, 'batch', [{ operation: 'cutRange', args: { fromMs: 0, toMs: 20000 } }], undefined, 'made-up')).toMatchObject({ ok: false, error: { code: 'noPlan' } });
  // What the person did last is not the agent's to undo.
  await page.evaluate(() => edit('addMarker', { atMs: 200 }));
  expect(await call(page, 'undo')).toMatchObject({ ok: false, error: { code: 'notYours' } });
});

test('the person sees the plan in plain words and approves a part of it, and only that is done', async ({ page }) => {
  await open(page, 'he');
  const before = await project(page);
  const plan = await call(page, 'proposePlan', PLAN);
  expect(plan).toMatchObject({ ok: true, status: 'waiting' });
  expect(await project(page)).toBe(before); // tried on a copy only
  await expect(page.locator('.plan-title')).toHaveText(PLAN.title);
  await expect(page.locator('.plan-steps li')).toHaveCount(3);
  await expect(page.locator('#modalBody')).toContainText('1:00');
  await expect(page.locator('#planNote')).toHaveCSS('direction', 'rtl'); // empty, with a question in Hebrew in it
  const answer = page.evaluate((id) => window.novacut.plan({ plan: id, waitMs: 20000 }), plan.plan);
  await page.locator('#planStep1').uncheck();
  await page.locator('#btnPlanYes').click();
  expect(await answer).toMatchObject({ ok: true, status: 'approved', steps: [{ approved: true, done: true }, { approved: false, done: false }, { approved: true }] });
  expect(await page.evaluate(() => [mainEndMs(activeProject()), activeProject().textLayers.length])).toEqual([50000, 0]);
  await expect(page.locator('#btnReview')).toContainText('1');
  // The step without operations is the agent's to do, with the plan given along, however large it is.
  expect(await call(page, 'batch', [{ operation: 'cutRange', args: { fromMs: 20000, toMs: 40000 } }], undefined, plan.plan)).toMatchObject({ ok: true, change: { plan: plan.plan } });
});

test('a plan can be turned down or sent back with a note, and then nothing of it can be done', async ({ page }) => {
  await open(page);
  const before = await project(page);
  const first = await call(page, 'proposePlan', PLAN);
  expect(await call(page, 'proposePlan', PLAN)).toMatchObject({ ok: false, error: { code: 'planWaits' } });
  await page.keyboard.press('Escape'); // closing isn't an answer: it still waits
  expect(await call(page, 'plan', { plan: first.plan })).toMatchObject({ status: 'waiting' });
  await page.locator('#btnPlan').click();
  await page.locator('#planNote').fill('בלי כותרת, please');
  await page.locator('#btnPlanOther').click();
  expect(await call(page, 'plan', { plan: first.plan })).toMatchObject({ status: 'changes', note: 'בלי כותרת, please', steps: [{ approved: false }, { approved: false }, { approved: false }] });
  const second = await call(page, 'proposePlan', { title: 'x', steps: [PLAN.steps[0]] });
  await page.locator('#btnPlanNo').click();
  expect(await call(page, 'plan', { plan: second.plan })).toMatchObject({ status: 'rejected' });
  expect(await call(page, 'batch', [{ operation: 'addMarker', args: { atMs: 5 } }], undefined, second.plan)).toMatchObject({ ok: false, error: { code: 'notApproved' } });
  expect(await project(page)).toBe(before);
  // A plan that can't be done is told to the agent, not shown to the person.
  expect(await call(page, 'proposePlan', { title: 'x', steps: [{ text: 'y', operations: [{ operation: 'splitItem', args: { itemId: 'none', atMs: 5 } }] }] })).toMatchObject({ ok: false, error: { code: 'notFound' } });
  await expect(page.locator('#modalBackdrop')).toBeHidden();
});

test('rules that the editor checks stop an edit that breaks them, but not the person', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { saveRules({ checked: Object.keys(CHECKED_RULES), own: ['Always open with a question'] }); });
  expect((await call(page, 'rules')).rules).toHaveLength(6);
  expect((await call(page, 'summary')).summary.rules.at(-1)).toEqual({ rule: 'Always open with a question', checked: false });
  const sfx = await page.evaluate(() => SFX_LIST[0].id);
  const broken = { ok: false, error: { code: 'brokenRule' } };
  expect(await call(page, 'run', 'addSound', { type: 'sfx', effect: sfx, startMs: 20000 })).toMatchObject({ ok: true });
  expect(await call(page, 'run', 'addSound', { type: 'sfx', effect: sfx, startMs: 25000 })).toMatchObject(broken);
  const music = await page.evaluate(() => MUSIC_TRACKS[0].id);
  expect(await call(page, 'run', 'addSound', { type: 'music', track: music })).toMatchObject(broken);
  expect(await call(page, 'run', 'addCaptions', { captions: [{ text: 'hello there', startMs: 0, durationMs: 900 }] })).toMatchObject(broken);
  expect(await call(page, 'run', 'addCaptions', { captions: [{ text: 'שלום לכולם', startMs: 0, durationMs: 900 }] })).toMatchObject({ ok: true });
  expect(await call(page, 'run', 'cutRange', { fromMs: 1400, toMs: 2000 })).toMatchObject(broken);
  expect(await call(page, 'run', 'addZoom', { clipId: 'a', fromMs: 1000, toMs: 3000, scale: 1.3, easeMs: 300 })).toMatchObject(broken);
  expect(await page.evaluate((id) => !!edit('addSound', { type: 'sfx', effect: id, startMs: 25000 }), sfx)).toBe(true);
});

test('rules are set in the settings and stay', async ({ page }) => {
  await open(page, 'he');
  await page.locator('#btnSettingsOpen').click();
  await page.locator('#btnRules').click();
  await page.locator('[data-rule="noMusicUnderSpeech"]').click();
  await page.locator('#newRule').fill('שם הרב תמיד "הרב כהן"');
  await page.locator('#btnAddRule').click();
  await expect(page.locator('#ownRule0')).toHaveValue('שם הרב תמיד "הרב כהן"');
  await expect(page.locator('#newRule')).toBeFocused();
  expect(await page.evaluate(() => readRules())).toEqual({ checked: ['noMusicUnderSpeech'], own: ['שם הרב תמיד "הרב כהן"'] });
  await page.locator('.own-rules button').click();
  expect(await page.evaluate(() => readRules().own)).toEqual([]);
});
