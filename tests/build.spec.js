// @ts-check
// The generated files must match the project, and installed copies must update.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { test, expect } = require('@playwright/test');

const root = path.join(__dirname, '..');

test('the editor shows the version from package.json', async ({ page }) => {
  await page.goto('/app/');
  expect(await page.evaluate(() => APP_VERSION)).toBe(require('../package.json').version);
});

test('a returning visitor gets the new files after an update', async ({ page }) => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'novacut-sw-'));
  fs.cpSync(path.join(root, 'app'), site, { recursive: true });
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json' };
  const server = http.createServer((req, res) => {
    const file = path.join(site, req.url === '/' ? 'index.html' : new URL(req.url || '/', 'http://x').pathname);
    if (!file.startsWith(site) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    // Like GitHub Pages, let the browser keep files for ten minutes.
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
  try {
    const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`;
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    fs.appendFileSync(path.join(site, 'css/editor.css'), '\n#topTitle { letter-spacing: 7px; }\n');
    const sw = path.join(site, 'sw.js');
    fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/CACHE_VERSION = '[^']+'/, "CACHE_VERSION = 'novacut-next'"));
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).join())).toBe('novacut-next');
    await page.goto(url);
    await expect(page.locator('#topTitle')).toHaveCSS('letter-spacing', '7px');
  } finally {
    server.close();
    fs.rmSync(site, { recursive: true, force: true });
  }
});
