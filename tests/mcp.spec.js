// @ts-check
// A real agent connection: the program of mcp/ runs as an agent would run it, and the editor connects to it.
const { test, expect } = require('@playwright/test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

test.use({ serviceWorkers: 'block', permissions: [] });
const ROOT = path.join(__dirname, '..');
const META = 'io.modelcontextprotocol/';
let started = [];

/** Starts the server with a home of its own, and talks to it in JSON-RPC over its stdin and stdout. */
function agent(test_, { home, port } = {}) {
  const at = home || fs.mkdtempSync(path.join(os.tmpdir(), 'novacut-mcp-'));
  const usePort = port || 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [path.join(ROOT, 'mcp/novacut-mcp.mjs')], { env: { ...process.env, NOVACUT_HOME: at, NOVACUT_FOLDER: path.join(at, 'videos'), NOVACUT_PORT: String(usePort), NOVACUT_APP: 'http://localhost:4173/app/' } });
  started.push(child);
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  const waiting = new Map();
  const all = [];
  readline.createInterface({ input: child.stdout }).on('line', (line) => { const m = JSON.parse(line); all.push(m); if (waiting.has(m.id)) waiting.get(m.id)(m); });
  let id = 0;
  const ask = (method, params = {}) => new Promise((resolve) => { const mine = ++id; waiting.set(mine, resolve); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`); });
  return {
    home: at, port: usePort, child, ask, all, write: (text) => child.stdin.write(text),
    /** Calls a tool and answers with what an agent reads. */
    async tool(name, args = {}) {
      const { result } = await ask('tools/call', { name, arguments: args });
      const text = JSON.parse(result.content.at(-1).text);
      return result.isError ? { error: text } : { ...text, image: result.content.find((c) => c.type === 'image') };
    },
    link: async () => { await expect.poll(() => /(http\S+#agent=\S+)/.exec(log)?.[1]).toBeTruthy(); return /(http\S+#agent=\S+)/.exec(log)[1]; }
  };
}
test.afterEach(() => { started.forEach((child) => child.kill()); started = []; });

async function connect(page, link, lang = 'en') {
  await page.addInitScript((code) => { if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', code); sessionStorage.started = '1'; } }, lang);
  await page.goto(link);
  await page.locator('#btnAgentOn').click();
  await expect(page.locator('#btnAgent')).toHaveAttribute('data-status', 'on');
  await page.keyboard.press('Escape');
}

test('the list of tools for programs is the one of the editor', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await page.goto('/app/');
  const tools = await page.evaluate(() => agentTools());
  expect(JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp/tools.json'), 'utf8')), 'run npm run build:mcp').toEqual(tools);
  expect(new Set(tools.map((x) => x.name)).size).toBe(tools.length);
  for (const { name, description, inputSchema } of tools) {
    expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(description.length, name).toBeGreaterThan(20);
    expect(inputSchema, name).toMatchObject({ type: 'object', additionalProperties: false });
  }
});

test('the protocol: old clients begin with initialize, new ones say their version each time', async ({ isMobile }) => {
  test.skip(isMobile, 'no page');
  const a = agent();
  expect(await a.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } })).toMatchObject({ result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'novacut' } } });
  expect((await a.ask('initialize', { protocolVersion: '2031-01-01' })).result.protocolVersion).toBe('2025-11-25');
  const _meta = { [`${META}protocolVersion`]: '2026-07-28', [`${META}clientInfo`]: { name: 'new', version: '1' }, [`${META}clientCapabilities`]: {} };
  expect(await a.ask('server/discover', { _meta })).toMatchObject({ result: { resultType: 'complete', supportedVersions: expect.arrayContaining(['2026-07-28']), instructions: expect.stringContaining('proposePlan'), ttlMs: expect.any(Number), cacheScope: 'public' } });
  const list = await a.ask('tools/list', { _meta });
  expect(list.result).toMatchObject({ resultType: 'complete', cacheScope: 'public' });
  expect(list.result.tools.length).toBeGreaterThan(60);
  expect(await a.ask('tools/list', { _meta: { [`${META}protocolVersion`]: '1900-01-01' } })).toMatchObject({ error: { code: -32022, data: { supported: expect.arrayContaining(['2026-07-28']), requested: '1900-01-01' } } });
  expect(await a.ask('tools/call', { name: 'formatDisk' })).toMatchObject({ error: { code: -32602 } });
  expect(await a.ask('resources/list')).toMatchObject({ error: { code: -32601 } });
  a.write('not json\n');
  await expect.poll(() => a.all.at(-1)).toMatchObject({ id: null, error: { code: -32700 } });
  expect(await a.ask('ping')).toMatchObject({ result: {} });
  // Nobody is connected: the agent gets the link for the person. A cancelled call gets no answer.
  expect(await a.tool('summary')).toMatchObject({ error: { code: 'notConnected', message: expect.stringContaining('#agent=') } });
  const before = a.all.length;
  a.write(`${JSON.stringify({ jsonrpc: '2.0', id: 'x1', method: 'tools/call', params: { name: 'summary' } })}\n${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'x1' } })}\n`);
  await new Promise((r) => setTimeout(r, 3200));
  expect(a.all.length).toBe(before);
  const gone = new Promise((resolve) => a.child.on('exit', resolve));
  a.child.stdin.end();
  expect(await gone).toBe(0);
});

test('an agent edits in the open editor: it is seen, needs a plan for a large edit, and can be taken back', async ({ page }) => {
  const a = agent();
  await a.ask('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'claude-test', title: 'Studio Agent', version: '1' } });
  await connect(page, await a.link(), 'he');
  expect(page.url()).not.toContain('agent='); // the key is not left in the address
  const { summary } = await a.tool('summary');
  expect(summary.project.name).toBeTruthy();
  const done = await a.tool('addText', { text: 'שלום, this is 5!', startMs: 3000 });
  expect(done).toMatchObject({ changed: true, result: {} });
  await expect(page.locator('#toastBox')).toContainText('סוכן AI');
  await expect(page.locator('#btnReview')).toContainText('1');
  expect(await page.evaluate(() => [activeProject().textLayers.at(-1).text, state.timeMs, touched.ids.size])).toEqual(['שלום, this is 5!', 3000, 1]); // the playhead went there
  expect(await a.tool('splitItem', { itemId: 'none', atMs: 4 })).toMatchObject({ error: { code: 'notFound' } });
  expect(await a.tool('magicEdit', { style: 'calm' })).toMatchObject({ error: { code: 'needsPlan' } });
  const plan = await a.tool('proposePlan', { title: 'עריכה רגועה', steps: [{ text: 'לערוך מחדש בסגנון רגוע', operations: [{ operation: 'magicEdit', args: { style: 'calm' } }] }] });
  const waiting = a.tool('planStatus', { plan: plan.plan });
  await expect(page.locator('.plan-title')).toHaveText('עריכה רגועה');
  await page.locator('#btnPlanYes').click();
  expect(await waiting).toMatchObject({ status: 'approved', steps: [{ done: true }] });
  const { changes } = await a.tool('changes');
  expect(await a.tool('takeBack', { change: changes[1].id })).toMatchObject({ change: { source: 'user' } });
  expect(await page.evaluate(() => activeProject().textLayers.some((x) => x.text === 'שלום, this is 5!'))).toBe(false);
  await page.locator('#btnAgent').click();
  await expect(page.locator('.agent-status')).toContainText('Studio Agent');
  await page.locator('#btnAgentOff').click();
  await page.keyboard.press('Escape');
  expect(await a.tool('summary')).toMatchObject({ error: { code: 'notConnected' } });
});

test('pictures need a permission of their own, and an export lands in the folder of the agent', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  test.setTimeout(90_000);
  const a = agent();
  await connect(page, await a.link());
  await page.evaluate(() => { const p = activeProject(); p.clips = [Object.assign(newMediaClip('color', { name: 'red', color: '#FF0000' }, { durationMs: 600, transitionIn: 'none', color: '#FF0000' }, {}))]; p.textLayers = []; p.shapes = []; p.audioTracks = []; relayoutMainClips(p); p.name = '../סרט: "שלום"'; saveProjects(); refreshEditorUI(); });
  expect(await a.tool('picture', { atMs: 100 })).toMatchObject({ error: { code: 'notAllowed' } });
  await page.locator('#btnAgent').click();
  await page.locator('#agentPictures').click();
  await page.keyboard.press('Escape');
  const seen = await a.tool('picture', { atMs: 100, size: 200 });
  expect(seen).toMatchObject({ width: 200, image: { mimeType: 'image/jpeg' } });
  expect(Buffer.from(seen.image.data, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8');
  expect(await a.tool('exportVideo', { quality: '720p', mp4: false })).toMatchObject({ status: 'working' });
  const end = await a.tool('exportStatus');
  expect(end).toMatchObject({ status: 'done', percent: 100 });
  expect(path.dirname(end.path)).toBe(path.join(a.home, 'videos'));
  expect(fs.statSync(end.path).size).toBe(end.sizeBytes);
});

test('the key is needed, two agents share one editor, and the editor comes back after either side restarts', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  const a = agent();
  const link = await a.link();
  const base = `http://127.0.0.1:${a.port}`;
  const code = (url, options) => fetch(url, options).then((r) => r.status);
  expect(await code(`${base}/page/next`, { method: 'POST', body: '{}' })).toBe(401);
  expect(await code(`${base}/page/next`, { method: 'POST', body: '{}', headers: { Authorization: 'Bearer nope' } })).toBe(401);
  expect(await code(`${base}/hello?nonce=abc`)).toBe(400);
  // A name that leads to this address is not enough.
  expect(await new Promise((resolve) => { require('node:http').get({ host: '127.0.0.1', port: a.port, path: '/hello?nonce=' + '0'.repeat(32), headers: { Host: `evil.example:${a.port}` } }, (r) => resolve(r.statusCode)); })).toBe(403);
  if (process.platform !== 'win32') expect(fs.statSync(path.join(a.home, 'agent-key')).mode & 0o077).toBe(0);

  await connect(page, link);
  const b = agent(null, { home: a.home, port: a.port });
  expect(await b.tool('summary')).toMatchObject({ summary: { project: {} } });
  await page.reload();
  await expect(page.locator('#btnAgent')).toHaveAttribute('data-status', 'on');
  expect(await a.tool('summary')).toMatchObject({ summary: {} });
  // The first one ends, and the second takes its place.
  const gone = new Promise((resolve) => a.child.on('exit', resolve));
  a.child.kill();
  await gone;
  await expect(page.locator('#btnAgent')).toHaveAttribute('data-status', 'lost');
  await expect.poll(async () => !!(await b.tool('summary')).summary, { timeout: 20000 }).toBe(true);
  await expect(page.locator('#btnAgent')).toHaveAttribute('data-status', 'on');
});

test('the published editor, which is on https, reaches the program on this computer', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await context.grantPermissions(['local-network-access']); // the browser asks the person for this once
  const a = agent();
  const code = (await a.link()).split('#')[1];
  // The address of the published editor, with the files of this copy.
  await page.route('https://office212.github.io/novacut/app/**', async (route) => {
    const file = path.join(ROOT, 'app', decodeURIComponent(new URL(route.request().url()).pathname.replace('/novacut/app/', '')) || 'index.html');
    if (fs.existsSync(file)) await route.fulfill({ path: file }); else await route.fulfill({ status: 404 });
  });
  await connect(page, `https://office212.github.io/novacut/app/#${code}`);
  expect(await a.tool('addMarker', { atMs: 500 })).toMatchObject({ changed: true });
});

test('a wrong link does not connect', async ({ page }) => {
  const a = agent();
  const link = await a.link();
  await page.goto('/app/');
  await page.locator('#btnSettingsOpen').click();
  await page.locator('#btnAgentSettings').click();
  await page.locator('#agentCode').fill('hello');
  await page.locator('#btnAgentCode').click();
  await expect(page.locator('#agentCode')).toBeVisible();
  await page.locator('#agentCode').fill(`${/agent=(\d+)/.exec(link)[1]}.${'x'.repeat(32)}`);
  await page.locator('#btnAgentCode').click();
  await page.locator('#btnAgentOn').click();
  await expect(page.locator('#btnAgent')).toBeHidden();
  await expect(page.locator('#agentCode')).toBeVisible();
});
