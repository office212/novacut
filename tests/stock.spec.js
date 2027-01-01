// @ts-check
// Free pictures and films: what is offered, what is sent, where they go and whom to thank. The site itself is played by this test.
const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const page1 = (id, title, mime, license, extra = {}) => ({
  pageid: id, title: `File:${title}`, index: id,
  videoinfo: [{
    size: 900, width: 2600, height: 1400, ...(mime.startsWith('video') ? { duration: 2.5 } : {}), mime,
    url: `https://upload.wikimedia.org/${id}`, thumburl: `https://thumb.wikimedia.org/${id}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${id}`,
    derivatives: mime.startsWith('video') ? [{ src: `https://upload.wikimedia.org/${id}/240`, type: 'video/webm', width: 426, height: 240 }, { src: `https://upload.wikimedia.org/${id}/1080`, type: 'video/webm', width: 1920, height: 1080 }] : [],
    extmetadata: { License: { value: license }, LicenseShortName: { value: license.toUpperCase() }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0' }, Artist: { value: '<a href="x" onclick="alert(1)">דנה <b>כהן</b></a><img src=x onerror="window.hacked = 1">' } },
    ...extra
  }]
});

async function open(page, { clip = null } = {}) {
  const asked = [];
  await page.route(/wikimedia\.org/, (route) => {
    const url = new URL(route.request().url());
    asked.push({ url: url.href, referer: route.request().headers().referer, cookie: route.request().headers().cookie });
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname === '/w/api.php') {
      const all = [page1(1, 'Free.jpg', 'image/jpeg', 'cc0'), page1(2, 'With credit.jpg', 'image/png', 'cc-by-4.0'), page1(3, 'Alike.jpg', 'image/jpeg', 'cc-by-sa-4.0'), page1(4, 'Not commercial.jpg', 'image/jpeg', 'cc-by-nc-4.0'),
        page1(5, 'Unknown.jpg', 'image/jpeg', 'gfdl'), page1(6, 'Drawing.svg', 'image/svg+xml', 'cc0'), page1(7, 'Film.webm', 'video/webm', 'cc-by-3.0'), page1(8, 'Elsewhere.jpg', 'image/jpeg', 'cc0', { url: 'https://example.com/x.jpg', thumburl: 'https://example.com/x.jpg' })];
      const id = url.searchParams.get('pageids');
      if ((url.searchParams.get('gsrsearch') || '').includes('busy')) return route.fulfill({ status: 429, headers, body: '' });
      if ((url.searchParams.get('gsrsearch') || '').includes('crowded')) return route.fulfill({ headers, json: { error: { code: 'cirrussearch-too-busy-error' } } });
      return route.fulfill({ headers, json: { query: { pages: id ? all.filter((x) => String(x.pageid) === id) : all } } });
    }
    return url.pathname.startsWith('/7/') && clip ? route.fulfill({ headers, contentType: 'video/webm', body: clip }) : route.fulfill({ headers, contentType: 'image/png', body: PNG });
  });
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => {
    const p = activeProject();
    p.clips = [Object.assign(newMediaClip('color', { name: 'Talk' }, { src: '#123456', durationMs: 20000, transitionIn: 'none' }, {}), { id: 'talk' })];
    p.textLayers = [];
    clearUndo();
    state.timeMs = 3000;
    refreshEditorUI();
  });
  return asked;
}

test('only files that may be used for anything are offered, nothing is asked before Search, and the credit is kept', async ({ page, isMobile }) => {
  const asked = await open(page);
  const openDialog = async () => { if (isMobile) await page.locator('#dockBtnMedia').click(); else await page.locator('[data-shelf="media"]').click(); };
  await openDialog();
  await page.locator('#btnStock').click();
  await page.locator('#stockKind [data-value="image"]').click();
  await page.locator('#stockWords').fill('שוק מחנה יהודה');
  expect(asked).toEqual([]);
  await page.locator('#btnStockSearch').click();
  await expect(page.locator('.stock-card')).toHaveCount(2); // no share-alike, no non-commercial, nothing unknown, nothing from elsewhere
  expect(new URL(asked[0].url).searchParams.get('gsrsearch')).toBe('שוק מחנה יהודה filetype:bitmap');
  asked.forEach((x) => expect([x.referer, x.cookie]).toEqual([undefined, undefined]));
  await expect(page.locator('.stock-by').nth(1)).toContainText('דנה כהן · CC-BY-4.0');
  await page.locator('#btnStockAlike').click();
  await expect(page.locator('.stock-card')).toHaveCount(3);
  await page.locator('.stock-card .tile').nth(1).click();
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  expect(await page.evaluate(() => {
    const p = activeProject();
    const c = p.clips[1];
    return { clip: [c.type, c.name, c.pip, c.pipCorner, c.startMs, c.durationMs], credit: p.credits[mediaKeyOf(c)], undo: state.undoStack.length, hacked: !!(/** @type {any} */ (window).hacked), length: videoDurationMs(p) };
  })).toEqual({
    clip: ['image', 'With credit', true, 4, 3000, 4000], undo: 1, hacked: false, length: 20000,
    credit: { title: 'With credit', author: 'דנה כהן', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0', page: 'https://commons.wikimedia.org/wiki/File:2' }
  });
  await openDialog();
  await page.locator('#btnCredits').click();
  await expect(page.locator('#creditLines')).toHaveValue('"With credit", דנה כהן, CC-BY-4.0, https://commons.wikimedia.org/wiki/File:2');
  await page.locator('#btnCopyCredits').click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => undo());
  expect(await page.evaluate(() => [activeProject().clips.length, creditsOf(activeProject()).length])).toEqual([1, 0]);
  // When the site asks to wait, that is what is said.
  await openDialog();
  await page.locator('#btnStock').click();
  for (const words of ['busy', 'crowded']) {
    await page.locator('#stockWords').fill(words);
    await page.locator('#btnStockSearch').click();
    await expect(page.locator('#modalBody [role="status"]')).toHaveCount(0);
    await expect(page.locator('#modalBody [role="alert"]')).toContainText('wait');
  }
});

test('an agent waits until someone has searched, then lays a film over the talk without its sound', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on a phone');

  await open(page, { clip: Buffer.from(await makeFilm(page), 'base64') });
  const ask = (call, args) => page.evaluate(([name, x]) => /** @type {any} */ (window).novacut[/** @type {string} */ (name)](x), [call, args]);
  expect(await ask('findStock', { words: 'market' })).toMatchObject({ ok: false, error: { code: 'notAllowed' } });
  await page.evaluate(() => localStorage.setItem('novacut_stock_allowed', '1'));
  const found = await ask('findStock', { words: 'market' });
  expect(found.files.map((f) => [f.id, f.kind, f.durationMs])).toEqual([['7', 'video', 2500]]);
  const got = await ask('getStock', { id: '7', startMs: 5000, durationMs: 1500 });
  expect(got).toMatchObject({ ok: true, kind: 'video', credit: { title: 'Film', license: 'CC-BY-3.0' } });
  expect(await page.evaluate(() => activeProject().clips.length)).toBe(1);
  expect(await ask('batch', got.steps)).toMatchObject({ ok: true, changed: true });
  expect(await page.evaluate(() => { const c = activeProject().clips[1]; return [c.type, c.muted, c.pip, c.pipCorner, c.startMs, c.durationMs]; })).toEqual(['video', true, true, 4, 5000, 1500]);
  expect(await ask('summary')).toMatchObject({ summary: { credits: [{ title: 'Film' }] } });
});

/** A short film, made by the browser. */
async function makeFilm(page) {
  await page.goto('/app/');
  return page.evaluate(async () => {
    const ME = await loadMediaEngine();
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
    canvas.getContext('2d').fillRect(0, 0, 320, 180);
    const output = new ME.Output({ format: new ME.WebMOutputFormat(), target: new ME.BufferTarget() });
    const track = new ME.CanvasSource(canvas, { codec: 'vp8', bitrate: 2e5 });
    output.addVideoTrack(track, { frameRate: 10 });
    await output.start();
    for (let i = 0; i < 25; i++) await track.add(i / 10, 0.1);
    await output.finalize();
    return btoa(String.fromCharCode(...new Uint8Array(output.target.buffer)));
  });
}
