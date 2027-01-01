// @ts-check
// A speech service of the person's own: nothing is sent before they chose it, and then only what the dialog says.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const said = require('./speech/said.json');

test.use({ serviceWorkers: 'block' });
const SERVICE = 'https://speech.example/v1';

async function open(page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('begun')) { localStorage.clear(); sessionStorage.setItem('begun', '1'); } localStorage.setItem('novacut_lang', 'en'); });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  const sound = fs.readFileSync(path.join(__dirname, 'speech/en.webm')).toString('base64');
  await page.evaluate(([base64, durationMs]) => {
    registerMedia('talk', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'audio/webm' }));
    const p = activeProject();
    p.textLayers = [];
    p.audioTracks = [{ id: 'voice', type: 'file', voice: true, mediaKey: 'talk', name: 'My secret talk', startMs: 0, srcStartMs: 0, durationMs, sourceDurationMs: durationMs, volume: 1 }];
    clearUndo();
    saveProjects();
    saveNames([{ name: 'Rabbi Nachman', heard: [] }]);
    openSpeechModal();
  }, /** @type {[string, number]} */ ([sound, said.en.durationMs]));
}
/** Pretends to be the service. Returns what it was asked. */
async function serve(page, answers) {
  const asked = [];
  await page.route('https://speech.example/**', async (route) => {
    const request = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push({ url: request.url(), headers: await request.allHeaders(), body: (request.postDataBuffer() || Buffer.alloc(0)).toString('latin1') });
    const { status = 200, headers = {}, ...answer } = answers[Math.min(asked.length, answers.length) - 1];
    return route.fulfill({ status, headers: { ...cors, ...headers }, contentType: 'application/json', body: JSON.stringify(answer) });
  });
  return asked;
}
async function fill(page, { address = SERVICE, model = 'whisper-1', key = 'my-own-key' } = {}) {
  const dialog = page.locator('#modalBody');
  await dialog.locator('#cloudAddress').fill(address);
  await dialog.locator('#cloudModel').fill(model);
  await dialog.locator('#cloudKey').fill(key);
  await dialog.locator('#cloudKey').blur();
  return dialog;
}
const ANSWER = { text: 'Hello, everyone. Today we begin.', words: ['Hello', 'everyone', 'Today', 'we', 'begin'].map((word, i) => ({ word, start: 1 + i * 0.6, end: 1.5 + i * 0.6 })) };

test('it is never chosen by itself, says where the sound goes, and sends only the sound', async ({ page }) => {
  const asked = await serve(page, [ANSWER]);
  await open(page);
  const dialog = page.locator('#modalBody');
  await expect(dialog.locator('[data-model="cloud"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.locator('#speechService')).toHaveCount(0);
  await dialog.locator('[data-model="cloud"]').click();
  await expect(dialog).toContainText('The sound leaves this device.');
  await expect(dialog).not.toContainText('does not leave');
  await fill(page);
  await expect(dialog.locator('#speechService .notice')).toContainText('speech.example');
  expect(asked).toEqual([]);
  await dialog.locator('#btnSpeechStart').click();
  await expect(page.locator('#toastBox')).toContainText('subtitles added');
  expect(asked.length).toBeGreaterThan(0);
  const [{ url, headers, body }] = asked;
  expect(url).toBe(SERVICE + '/audio/transcriptions');
  expect(headers.authorization).toBe('Bearer my-own-key');
  expect(headers.referer).toBeUndefined();
  expect(headers.cookie).toBeUndefined();
  expect([...body.matchAll(/; name="([^"]+)"/g)].map((m) => m[1])).toEqual(['file', 'model', 'language', 'response_format', 'timestamp_granularities[]', 'prompt']);
  expect(body).toContain('RIFF');
  expect(body).toContain('Rabbi Nachman');
  expect(body).not.toContain('secret');
  const project = await page.evaluate(() => ({ texts: captionsOf(activeProject()).map((tl) => tl.text), words: activeProject().transcripts.talk.words.slice(0, 2), all: JSON.stringify(state.projects) + JSON.stringify(Object.values(localStorage)) }));
  expect(project.texts.join(' ').replace(/\s+/g, ' ')).toContain('Hello, everyone.'); // with the signs, which the timed words lack
  expect(project.all).not.toContain('my-own-key'); // not in the project, and not kept unless asked for
  expect(project.all).toContain(SERVICE);
});

test('the key is kept only when that is asked for, and is gone when it is turned off', async ({ page }) => {
  await open(page);
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('novacut_speech_service') || '{}').key);
  await page.locator('[data-model="cloud"]').click();
  await fill(page);
  expect(await kept()).toBeUndefined();
  await page.locator('#btnCloudKeep').click();
  expect(await kept()).toBe('my-own-key');
  await page.reload();
  await page.evaluate(() => openSpeechModal());
  await page.locator('[data-model="cloud"]').click(); // it still has to be chosen
  await expect(page.locator('#cloudKey')).toHaveValue('my-own-key');
  await expect(page.locator('#cloudKey')).toHaveAttribute('type', 'password');
  await page.locator('#btnCloudKeep').click();
  expect(await kept()).toBeUndefined();
});

test('what is missing or wrong is said in words', async ({ page }) => {
  const asked = await serve(page, [{ status: 401 }, { text: 'Only text' }, { status: 503, headers: { 'retry-after': '0.05', 'access-control-expose-headers': 'retry-after' } }, ANSWER]);
  await open(page);
  const dialog = page.locator('#modalBody');
  await dialog.locator('[data-model="cloud"]').click();
  const start = dialog.locator('#btnSpeechStart');
  const alert = dialog.locator('[role="alert"]');
  for (const [wrong, words] of /** @type {[any, string][]} */ ([[{ address: 'http://speech.example/v1' }, 'https://'], [{ address: 'javascript:alert(1)' }, 'https://'], [{ model: '' }, 'name of the model'], [{ key: '' }, 'key']])) {
    await fill(page, wrong);
    await start.click();
    await expect(alert).toContainText(words);
  }
  expect(asked).toEqual([]);
  await fill(page);
  await start.click();
  await expect(alert).toContainText('did not accept the key');
  await start.click();
  await expect(alert).toContainText('word timestamps');
  await start.click(); // busy, and then it answers
  await expect(page.locator('#toastBox')).toContainText('subtitles added');
  expect(await page.evaluate(() => [serviceAddress('http://localhost:8000/v1/').href, serviceAddress('https://a.example/v1/audio/transcriptions?x=1').href])).toEqual(['http://localhost:8000/v1/audio/transcriptions', 'https://a.example/v1/audio/transcriptions']);
});
