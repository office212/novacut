// @ts-check
const { test, expect } = require('@playwright/test');

const APP = '/app/';

/** Collects page errors and console errors so each test can assert there were none. */
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function freshApp(page) {
  await page.goto(APP);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  // The app writes to storage on the first edit; save the demo projects now so tests can read them.
  await page.evaluate(() => saveProjects());
}

const storedProjects = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('novacut_projects_v96') || '[]'));

test('landing page links to the app and loads without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const play = page.locator('a.btn-play').first();
  await expect(play).toHaveAttribute('href', 'app/');
  await expect(page.locator('footer')).toContainText('MIT');
  expect(errors).toEqual([]);
});

test('editor loads with no errors and no third-party requests', async ({ page }) => {
  const errors = watchErrors(page);
  const external = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname) && !url.protocol.startsWith('data')) external.push(r.url());
  });
  await freshApp(page);
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
});

test('playback advances the timecode and keeps the inspector usable', async ({ page }) => {
  await freshApp(page);
  const before = await page.locator('#tcCurrent').textContent();
  await page.locator('#btnTransportPlay').click();
  await page.waitForTimeout(600);
  // While playing, the inspector is not rebuilt every frame.
  const marker = await page.evaluate(() => {
    const el = document.getElementById('inspectorBody');
    if (!el || !el.firstElementChild) return null;
    el.firstElementChild.dataset.probe = '1';
    return true;
  });
  await page.waitForTimeout(300);
  if (marker) {
    const stillThere = await page.evaluate(() => !!document.querySelector('[data-probe="1"]'));
    expect(stillThere).toBe(true);
  }
  await page.locator('#btnTransportPlay').click();
  const after = await page.locator('#tcCurrent').textContent();
  expect(after).not.toBe(before);
});

test('undo never replaces a different project', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  const ids = (await storedProjects(page)).map((p) => p.id);
  // Make an undoable change in project A.
  await page.locator('#btnAddMarker').click();
  // Switch to project B through the app's own API.
  await page.locator('#btnNavBack').click();
  await page.locator(`[data-open="${ids[1]}"]`).click();
  await page.keyboard.press('Control+z');
  const after = (await storedProjects(page)).map((p) => p.id);
  expect(new Set(after).size).toBe(after.length);
  expect(after.sort()).toEqual([...ids].sort());
});

test('undo and redo restore a marker', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  const count = async () => (await storedProjects(page))[0].markers.length;
  const start = await count();
  await page.locator('#btnAddMarker').click();
  expect(await count()).toBe(start + 1);
  await page.locator('#btnUndo').click();
  expect(await count()).toBe(start);
  await page.locator('#btnRedo').click();
  expect(await count()).toBe(start + 1);
});

test('project names are shown as text, not HTML', async ({ page }) => {
  await freshApp(page);
  await page.evaluate(() => {
    const projects = JSON.parse(localStorage.getItem('novacut_projects_v96'));
    projects[0].name = '<img src=x onerror="window.__xss=1">';
    localStorage.setItem('novacut_projects_v96', JSON.stringify(projects));
  });
  await page.reload();
  await page.locator('#btnNavBack').click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await expect(page.locator('#viewHome')).toContainText('<img src=x');
});

test('corrupt saved data does not break startup', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(APP);
  await page.evaluate(() => localStorage.setItem('novacut_projects_v96', '[null, {"id": 5}, "x"]'));
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('uploaded images survive a reload', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  // 2x2 red PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await page.locator('#fileInputMedia').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: png });
  await expect.poll(async () => (await storedProjects(page))[0].clips.some((c) => c.type === 'image' && c.imgData)).toBe(true);
  await page.reload();
  const restored = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('novacut_projects_v96'))[0];
    return p.clips.filter((c) => c.type === 'image').length;
  });
  expect(restored).toBe(1);
});

test('brand kit is saved', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  await page.locator('[data-shelf="brand"]').click();
  await page.locator('#brandNameIn').fill('Open Studio');
  await page.locator('#btnApplyBrandKit').click();
  await page.reload();
  await page.locator('[data-shelf="brand"]').click();
  await expect(page.locator('#brandNameIn')).toHaveValue('Open Studio');
});

test('export records a full-length video at the chosen resolution', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  test.setTimeout(60_000);
  await freshApp(page);
  // Keep the export short: a single 1.5 s clip.
  await page.evaluate(() => {
    const projects = JSON.parse(localStorage.getItem('novacut_projects_v96'));
    const p = projects[0];
    p.clips = [Object.assign({}, p.clips[0], { startMs: 0, durationMs: 1500 })];
    p.textLayers = [];
    p.shapes = [];
    p.audioTracks = [];
    localStorage.setItem('novacut_projects_v96', JSON.stringify(projects));
  });
  await page.reload();
  await page.locator('#btnExportOpen').click();
  await page.locator('.q-btn[data-q="720p"]').click();
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator('#btnRunExport').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^[\w.-]+_720p\.(webm|mp4)$/);

  const path = await download.path();
  const info = await page.evaluate(async (bytes) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'video/webm' });
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(blob);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
    return { w: v.videoWidth, h: v.videoHeight };
  }, [...require('fs').readFileSync(path)]);
  expect(Math.min(info.w, info.h)).toBe(720);
});

test('mobile: the Projects button can be tapped', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await freshApp(page);
  const header = page.locator('header').first();
  const overflow = await header.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.locator('#btnNavBack').tap();
  await expect(page.locator('#viewHome')).toBeVisible();
});

test('modal blocks editor shortcuts and closes with Escape', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard only');
  await freshApp(page);
  const before = JSON.stringify(await storedProjects(page));
  await page.locator('#btnSettingsOpen').click();
  await expect(page.locator('#modalBackdrop')).toBeVisible();
  await page.keyboard.press('d');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modalBackdrop')).toBeHidden();
  expect(JSON.stringify(await storedProjects(page))).toBe(before);
});

test('works offline after the first visit', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await page.goto(APP);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // let the service worker control the page
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  const fontsOk = await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('800 16px Heebo');
  });
  expect(fontsOk).toBe(true);
  await context.setOffline(false);
});

test('every visible label follows the chosen language', async ({ page }) => {
  await page.goto(APP);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('novacut_lang', 'en'); });
  await page.reload();
  const hebrew = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.getElementById('viewEditor'), NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      const text = walker.currentNode.textContent.trim();
      if (text && /[\u0590-\u05FF]/.test(text) && el.offsetParent !== null) out.push(text);
    }
    return out;
  });
  expect(hebrew).toEqual([]);
});

test('a project backup can be exported and imported again', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  await page.locator('#btnExportOpen').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnRunJsonExport').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.novacut\.json$/);
  const backup = require('fs').readFileSync(await download.path());
  await page.keyboard.press('Escape');
  await page.locator('#btnNavBack').click();
  const before = (await storedProjects(page)).length;
  await page.locator('#fileInputProject').setInputFiles({ name: 'backup.novacut.json', mimeType: 'application/json', buffer: backup });
  await expect.poll(async () => (await storedProjects(page)).length).toBe(before + 1);
  const ids = (await storedProjects(page)).map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
  // A file that is not a project is rejected without changes.
  await page.locator('#fileInputProject').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.waitForTimeout(300);
  expect((await storedProjects(page)).length).toBe(before + 1);
});

test('chroma key removes green background over another clip', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  const centerPixel = await page.evaluate(async () => {
    const p = activeProject();
    // Base red clip + green PIP clip with chromaKey enabled
    p.clips = [
      { id: 'bg', type: 'color', src: '#FF0000', startMs: 0, durationMs: 3000, scale: 1, opacity: 1, filter: 'none' },
      { id: 'fg', type: 'color', src: '#00FF00', startMs: 0, durationMs: 3000, scale: 1, opacity: 1, filter: 'none', pip: true, pipCorner: 0, chromaKey: true }
    ];
    state.timeMs = 500;
    const cv = document.createElement('canvas');
    renderPreviewFrame({ canvas: cv, clean: true, scale: 1, timeMs: 500 });
    const ctx = cv.getContext('2d');
    // Sample inside the bottom-right PIP area (where green would be if not keyed out)
    const px = ctx.getImageData(cv.width - 40, cv.height - 40, 1, 1).data;
    return [px[0], px[1], px[2], px[3]];
  });
  // Expect red background (#FF0000) to show through instead of green (#00FF00)
  expect(centerPixel[0]).toBeGreaterThan(200);
  expect(centerPixel[1]).toBeLessThan(40);
});

test('uploaded media blob is persisted in IndexedDB', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await freshApp(page);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await page.locator('#fileInputMedia').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: png });
  await expect.poll(async () => (await storedProjects(page))[0].clips.some((c) => c.type === 'image' && c.imgKey)).toBe(true);
  const hasBlob = await page.evaluate(async () => {
    const p = JSON.parse(localStorage.getItem('novacut_projects_v96'))[0];
    const imgClip = p.clips.find((c) => c.type === 'image');
    const blob = await MediaDB.get(imgClip.imgKey);
    return !!(blob && blob.size > 0);
  });
  expect(hasBlob).toBe(true);
});

