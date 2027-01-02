// @ts-check
// The publishing queue and the results. The networks are stood in for: no test sends anything to a real one.
const { test, expect } = require('@playwright/test');

const DAY = 24 * 3600e3;

/** Opens the editor. posts: what is in the queue already, with a small file for each that waits. */
async function open(page, { lang = 'en', posts = [], slots = [], keys = {}, history = [] } = {}) {
  await page.addInitScript(([code, list, times, mine, old]) => {
    if (sessionStorage.started) return;
    localStorage.clear();
    localStorage.setItem('novacut_lang', code);
    localStorage.setItem('novacut_posts', JSON.stringify(list));
    localStorage.setItem('novacut_slots', JSON.stringify(times));
    localStorage.setItem('novacut_connections', JSON.stringify(mine));
    localStorage.setItem('novacut_results', JSON.stringify(old));
    sessionStorage.started = '1';
  }, /** @type {any} */ ([lang, posts, slots, keys, history]));
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(async () => { for (const x of readPosts()) if (x.status !== 'published') await MediaDB.put(POST_FILE + x.id, new Blob([new Uint8Array(300000)], { type: 'video/mp4' })); });
}
const post = (id, more = {}) => ({ id, network: 'youtube', createdAt: 1, projectName: 'שיעור יומי', title: 'איך לומדים ב-20 דקות ביום?', text: 'שיעור 5, with NovaCut. #לימוד', format: '9:16', place: 'short', fileName: 'NovaCut_9x16_1080p.mp4', sizeBytes: 300000, durationMs: 42000, status: 'waiting', ...more });
const KEY = { youtubeClient: '123-abc.apps.googleusercontent.com' };
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('novacut_posts') || '[]'));
const allow = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Location, Range' };

/** A stand-in for Google: its sign-in window, and YouTube, which says what it got. cut: the connection is lost after so many bytes, once. */
async function google(page, { cut = 0, location = true, refuse = false } = {}) {
  const got = { begun: [], sent: [], multipart: [], signIns: 0 };
  await page.context().route('https://accounts.google.com/**', async (route) => {
    const url = new URL(route.request().url());
    got.signIns++;
    got.signIn = Object.fromEntries(url.searchParams);
    const back = `${url.searchParams.get('redirect_uri')}#${refuse ? 'error=access_denied' : 'access_token=token-1&expires_in=3599&scope=' + encodeURIComponent(url.searchParams.get('scope') || '')}&state=${url.searchParams.get('state')}`;
    await route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
  });
  await page.route('https://www.googleapis.com/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: allow }); return; }
    const url = new URL(r.url());
    const range = r.headers()['content-range'] || '';
    if (url.searchParams.get('uploadType') === 'resumable' && !url.searchParams.get('session')) {
      got.begun.push({ about: r.postDataJSON(), auth: r.headers().authorization });
      await route.fulfill({ status: 200, headers: { ...allow, ...(location ? { Location: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&session=1' } : {}) } });
    } else if (url.searchParams.get('uploadType') === 'multipart') {
      got.multipart.push((r.postDataBuffer() || Buffer.alloc(0)).length);
      await route.fulfill({ status: 200, headers: allow, json: { id: 'abc123XYZ_-' } });
    } else if (range.startsWith('bytes */')) {
      got.sent.push('asked');
      await route.fulfill({ status: 308, headers: { ...allow, Range: `bytes=0-${cut - 1}` } });
    } else {
      got.sent.push([range, (r.postDataBuffer() || Buffer.alloc(0)).length]);
      if (cut && got.sent.length === 1) await route.abort('connectionreset');
      else await route.fulfill({ status: 201, headers: allow, json: { id: 'abc123XYZ_-' } });
    }
  });
  return got;
}

test.use({ serviceWorkers: 'block' });

test('nothing is sent before it is approved, and then exactly what was approved goes to YouTube', async ({ page }) => {
  await open(page, { posts: [post('a')], keys: KEY });
  const got = await google(page);
  const asked = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost') && !/^(blob|data):/.test(r.url())) asked.push(r.url()); });
  await page.evaluate(() => openPublishModal('waiting'));
  const card = page.locator('[data-post="a"]');
  await expect(card).toContainText('short', { ignoreCase: true });
  await expect(card.locator('video')).toBeVisible();
  await card.locator('textarea').fill('טקסט חדש, 100% שלי');
  await expect(card.locator('[data-approve]')).toContainText('Approve and publish now');
  expect(asked).toEqual([]);
  await card.locator('[data-approve]').click(); // what is still being written counts
  await expect.poll(async () => (await saved(page))[0].status).toBe('published');
  expect(got.begun).toEqual([{ auth: 'Bearer token-1', about: { snippet: { title: 'איך לומדים ב-20 דקות ביום?', description: 'טקסט חדש, 100% שלי' }, status: { selfDeclaredMadeForKids: false, privacyStatus: 'public' } } }]);
  expect(got.sent).toEqual([['', 300000]]);
  expect(got.signIn).toMatchObject({ client_id: KEY.youtubeClient, response_type: 'token', redirect_uri: 'http://localhost:4173/app/connected.html' });
  expect((await saved(page))[0]).toMatchObject({ remoteId: 'abc123XYZ_-', url: 'https://www.youtube.com/watch?v=abc123XYZ_-' });
  // The sign-in is kept nowhere, and the file is gone from the queue.
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('token-1');
  expect(await page.evaluate(() => postFile('a'))).toBe(null);
});

test('an upload that is cut off goes on from where it was, and one whose address the browser hides goes all at once', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page, { posts: [post('a')], keys: KEY });
  const got = await google(page, { cut: 200000 });
  await page.evaluate(() => { retryWaits.fill(10); openPublishModal('waiting'); });
  await page.locator('[data-post="a"] [data-approve]').click();
  await expect.poll(async () => (await saved(page))[0].status).toBe('published');
  expect(got.sent[1]).toBe('asked');
  expect(got.sent[2]).toEqual(['bytes 200000-299999/300000', 100000]);
  await page.unrouteAll();
  await page.context().unrouteAll();
  const all = await google(page, { location: false });
  await page.evaluate(async () => { await addPost({ video: new Blob([new Uint8Array(5000)], { type: 'video/mp4' }), fileName: 'b.mp4', format: '16:9', projectName: 'b', durationMs: 1000, network: 'youtube', title: 'b' }); });
  await page.locator('[data-approve]').click();
  await expect.poll(async () => (await saved(page)).every((x) => x.status === 'published')).toBe(true);
  expect(all.multipart[0]).toBeGreaterThan(5000);
});

test('a weekly time is given by the network itself, and two videos never get the same one', async ({ page }) => {
  // Every day at 19:00.
  await open(page, { posts: [post('a'), post('b')], keys: KEY, slots: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, time: '19:00' })) });
  const got = await google(page);
  await page.evaluate(() => openPublishModal('waiting'));
  const card = page.locator('[data-post="a"]');
  await card.locator('[data-value="slot"]').click();
  await expect(card.locator('[data-approve]')).toContainText('Approve,');
  const first = await page.evaluate(() => nextSlot('youtube'));
  await card.locator('[data-approve]').click();
  await expect.poll(async () => (await saved(page)).find((x) => x.id === 'a').status).toBe('published');
  expect(got.begun[0].about.status).toEqual({ selfDeclaredMadeForKids: false, privacyStatus: 'private', publishAt: new Date(first).toISOString() });
  const d = new Date(first);
  expect(await page.evaluate((ms) => [new Date(ms).getHours(), new Date(ms).getMinutes()], first)).toEqual([19, 0]);
  const second = await page.evaluate(() => nextSlot('youtube'));
  expect(Math.round((second - d.getTime()) / DAY)).toBe(1);
  expect(await page.evaluate(() => nextSlot('tiktok'))).toBe(first); // another network
});

test('what changed after it was seen is not sent, a refusal is told in words, and a mistake can be tried again', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page, { lang: 'he', posts: [post('a'), post('b', { title: 'א < ב' })], keys: KEY });
  const got = await google(page, { refuse: true });
  await page.evaluate(() => openPublishModal('waiting'));
  await page.evaluate(() => { changePost('a', { title: 'הוחלף בלשונית אחרת' }); });
  const sent = await page.evaluate(() => publishPost({ ...readPosts()[0], title: 'מה שראיתי' }, null).catch((e) => e.key));
  expect(sent).toBe('postChanged');
  await page.locator('[data-post="b"] [data-approve]').click();
  await expect(page.locator('#modalBody [role="alert"]').first()).toContainText('לא מקבל את הסימנים');
  expect(got.signIns).toBe(0);
  await page.locator('[data-post="a"] [data-approve]').click();
  await expect(page.locator('[data-post="a"] [role="alert"]')).toContainText('הכניסה ל־Google לא הושלמה');
  expect((await saved(page))[0].status).toBe('failed');
  expect(got.begun).toEqual([]);
  // Another answer with a made up state is not believed.
  await page.evaluate(() => { const c = new BroadcastChannel('novacut-connected'); c.postMessage({ state: 'guess', token: 'bad', scope: GOOGLE_SCOPES.join(' ') }); });
  expect(await page.evaluate(() => googleToken.value)).toBe('');
});

test('a video that not everyone may see gets no time, because YouTube would show it to everyone then', async ({ page }) => {
  await open(page, { posts: [post('a', { privacy: 'private' })], keys: KEY, slots: [{ day: 3, time: '10:00' }] });
  const got = await google(page);
  await page.evaluate(() => openPublishModal('waiting'));
  const card = page.locator('[data-post="a"]');
  await card.locator('[data-value="slot"]').click();
  await card.locator('[data-approve]').click();
  await expect(page.locator('#modalBody [role="alert"]').first()).toContainText('becomes public at that time');
  expect([got.signIns, got.begun]).toEqual([0, []]);
  await card.locator('[data-approve]').click(); // now, and only for them
  await expect.poll(async () => (await saved(page))[0].status).toBe('published');
  expect(got.begun[0].about.status).toEqual({ selfDeclaredMadeForKids: false, privacyStatus: 'private' });
});

test.describe('the installed editor', () => {
  test.use({ serviceWorkers: 'allow' });
  test('gets the answer of a sign-in, although it is isolated from the window of it', async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'the same code');
    await page.goto('/app/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.reload();
    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.channel = new BroadcastChannel('novacut-connected'); w.channel.onmessage = (/** @type {MessageEvent} */ e) => { w.answer = e.data; }; });
    const back = await context.newPage();
    await back.goto('/app/connected.html#access_token=t1&state=s1&expires_in=10&scope=x').catch(() => {}); // it closes by itself
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).answer)).toMatchObject({ token: 't1', state: 's1', scope: 'x' });
  });
});

test('a Facebook page gets its video with its own key, which is kept only if that is asked for', async ({ page }) => {
  await open(page, { posts: [post('a', { network: 'facebook', place: 'facebook' })] });
  let body = '';
  await page.route('https://graph-video.facebook.com/**', async (route) => { body = (route.request().postDataBuffer() || Buffer.alloc(0)).toString('latin1').slice(0, 3000); await route.fulfill({ status: 200, headers: allow, json: { id: '9988776655' } }); });
  await page.evaluate(() => openPublishModal('keys'));
  await page.locator('#facebookPage').fill('1234567');
  await page.locator('#facebookKey').fill('page-key');
  await page.locator('#publishTabs [data-value="waiting"]').click();
  await page.locator('[data-post="a"] [data-approve]').click();
  await expect.poll(async () => (await saved(page))[0].status).toBe('published');
  expect(body).toContain('page-key');
  expect(body).toContain(Buffer.from('איך לומדים ב-20 דקות ביום?').toString('latin1'));
  expect((await saved(page))[0].url).toBe('https://www.facebook.com/1234567/videos/9988776655');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('page-key');
});

test('Instagram and TikTok take nothing from a web page: after the approval the person posts it, and a change asks for approval again', async ({ page }) => {
  await open(page, { posts: [post('a', { network: 'tiktok', place: 'tiktok' })] });
  await page.evaluate(() => openPublishModal('waiting'));
  const card = page.locator('[data-post="a"]');
  await expect(card.locator('[data-did]')).toHaveCount(0);
  await card.locator('[data-approve]').click();
  await expect(card).toContainText('Now you post it yourself');
  await expect(card.locator('a')).toHaveAttribute('href', 'https://www.tiktok.com/upload');
  await card.locator('textarea').fill('משהו אחר');
  await card.locator('textarea').blur();
  expect((await saved(page))[0].status).toBe('waiting');
  await page.evaluate(() => openPublishModal('waiting'));
  await card.locator('[data-approve]').click();
  await card.locator('input[type="url"]').fill('javascript:alert(1)');
  await card.locator('[data-did]').click();
  expect((await saved(page))[0]).toMatchObject({ status: 'published', url: 'javascript:alert(1)' });
  expect(await page.evaluate(() => readPosts()[0].url)).toBe(''); // only the address of a page is ever shown
});

test('an export goes to the queue, one post for each network, and an agent can add but not approve', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  test.setTimeout(60_000);
  await open(page);
  await page.evaluate(() => { const p = activeProject(); Object.assign(p, { name: 'x', textLayers: [], shapes: [], audioTracks: [], clips: [newMediaClip('color', { name: 'red', color: '#C02020' }, { durationMs: 1000, transitionIn: 'none', color: '#C02020' }, {})] }); relayoutMainClips(p); edit('setPost', { title: 'כותרת', text: 'טקסט' }); });
  await page.locator('#btnExportOpen').click();
  for (const id of ['short', 'reel']) await page.locator(`[data-place="${id}"]`).click();
  await page.locator('.q-btn[data-q="720p"]').click();
  await page.locator('#btnRunExport').click();
  await page.locator('#btnQueueExport').click({ timeout: 40_000 });
  await expect(page.locator('.post-card')).toHaveCount(2);
  expect((await saved(page)).map((x) => [x.network, x.place, x.title, x.status, x.by])).toEqual([['instagram', 'reel', 'כותרת', 'waiting', 'user'], ['youtube', 'short', 'כותרת', 'waiting', 'user']]);
  await page.evaluate(() => closeModal());
  const names = await page.evaluate(() => agentTools().map((x) => x.name));
  expect(names).toContain('queuePost');
  expect(names.filter((x) => /approve|publish/i.test(x))).toEqual([]);
  expect(await page.evaluate(() => callAgentTool('queuePost', { network: 'youtube', title: 'x' }))).toMatchObject({ ok: false, error: { code: 'noExport' } });
  await page.evaluate(() => callAgentTool('exportVideo', { quality: '720p' }));
  expect(await page.evaluate(() => callAgentTool('exportStatus', {}))).toMatchObject({ status: 'done' });
  expect(await page.evaluate(() => callAgentTool('queuePost', { network: 'youtube', title: 'מהסוכן', text: '#x' }))).toMatchObject({ ok: true, status: 'waiting' });
  expect((await saved(page))[0]).toMatchObject({ by: 'agent', title: 'מהסוכן', status: 'waiting' });
  // The files of posts that wait survive the cleaning at the next start.
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => collectUnusedMedia && new Promise((r) => setTimeout(r, 500)));
  expect(await page.evaluate(async () => (await Promise.all(readPosts().map((x) => postFile(x.id)))).every(Boolean))).toBe(true);
});

/** A published video: so many days old, counted today. */
const out = (id, days, views, more = {}) => ({ ...post(id), status: 'published', remoteId: id, publishedAt: Date.now() - days * DAY, counts: views === null ? [] : [{ at: Date.now() - 1000, views, likes: 1, comments: 0 }], ...more });

test('a video is compared with the usual of this person: the median of the others of its kind, and only when there are enough', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  const five = [100, 200, 300, 400, 90000].map((views, i) => out(`v${i}`, 20 + i, views));
  await open(page, { posts: [out('mine', 10, 600), out('young', 2, 5000), out('none', 30, null), ...five, out('long', 30, 7, { durationMs: 3600e3 }), out('other', 30, 8, { network: 'tiktok' })] });
  const did = (id) => page.evaluate((x) => { const all = publishedVideos(); return howItDid(all.find((v) => v.id === x), all); }, id);
  // One video that went far does not change what is usual.
  expect(await did('mine')).toMatchObject({ state: 'compared', usual: 300, times: 2, others: 5, views: 600 });
  expect(await did('young')).toMatchObject({ state: 'early', views: 5000, days: 1 });
  expect(await did('none')).toMatchObject({ state: 'uncounted' });
  expect(await did('long')).toMatchObject({ state: 'few', have: 0 }); // a long one isn't measured against short ones
  await page.evaluate(() => openPublishModal('results'));
  await expect(page.locator('[data-result="mine"]')).toContainText('600 views. 2 times your usual. Usual: 300 views, from 5 videos.');
  await expect(page.locator('[data-result="young"]')).toContainText('too early to compare');
  await expect(page.locator('[data-result="other"]')).toContainText('Not enough data: it takes 5 other videos');
  // The same age is the fairest, where somebody counted after a week.
  const week = (v) => ({ ...v, counts: [{ at: v.publishedAt + 7 * DAY, views: v.counts[0].views / 10, likes: 0, comments: 0 }, ...v.counts] });
  await page.evaluate((list) => localStorage.setItem('novacut_posts', JSON.stringify(list)), [out('mine', 10, 600), ...five].map(week));
  expect(await did('mine')).toMatchObject({ atWeek: true, usual: 30, times: 2 });
});

test('what to post next comes from counted numbers, and says plainly when there are too few', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  // On one day of the week and at one hour, so only the titles differ.
  const at = (i) => 10 + 7 * i;
  const mixed = [[900, 'למה?'], [800, 'איך לומדים?'], [1000, 'מה זה?'], [700, 'מתי?'], [300, 'שיעור'], [200, 'הלכה'], [250, 'מוסר']].map(([views, title], i) => out(`v${i}`, at(i), /** @type {number} */ (views), { title }));
  await open(page, { lang: 'he', posts: mixed });
  await page.evaluate(() => openPublishModal('results'));
  await expect(page.locator('#whatNext')).toContainText('אין מספיק נתונים');
  await expect(page.locator('#whatNext')).toContainText('צריך 8 סרטונים');
  await expect(page.locator('#whatNext')).toContainText('יש 7');
  expect(await page.evaluate(() => whatWorked())).toMatchObject({ enough: false, have: 7, ideas: [] });
  await page.evaluate((more) => { localStorage.setItem('novacut_posts', JSON.stringify([...JSON.parse(localStorage.getItem('novacut_posts') || '[]'), more])); openPublishModal('results'); }, out('v7', at(7), 280, { title: 'סיפור' }));
  expect(await page.evaluate(() => whatWorked())).toMatchObject({ enough: true, have: 8, ideas: [{ trait: 'question', views: 850, count: 4, others: 265, otherCount: 4 }] });
  await expect(page.locator('#whatNext li')).toHaveText('עוד כותרות עם שאלה: חציון של 850 צפיות ב־4 סרטונים, לעומת 265 ב־4 האחרים.');
  // No difference: no advice.
  await page.evaluate((list) => localStorage.setItem('novacut_posts', JSON.stringify(list)), mixed.concat(out('v7', at(7), 1)).map((x) => ({ ...x, counts: [{ ...x.counts[0], views: 500 }] })));
  await page.evaluate(() => openPublishModal('results'));
  await expect(page.locator('#whatNext')).toContainText('אין הבדל ברור');
  expect(await page.evaluate(() => callAgentTool('posts', {}))).toMatchObject({ ok: true, ideas: { enough: true, ideas: [] } });
});

test('with a key the views are counted on YouTube, earlier videos too, and only public ones', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same code');
  await open(page, { posts: [out('abc12', 9, null)], keys: KEY });
  await google(page);
  const video = (id, views, privacy = 'public') => ({ id, snippet: { title: `T ${id}`, publishedAt: new Date(Date.now() - 20 * DAY).toISOString() }, statistics: { viewCount: String(views), likeCount: '3' }, contentDetails: { duration: 'PT1M5S' }, status: { privacyStatus: privacy } });
  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: allow }); return; }
    const what = new URL(route.request().url()).pathname.split('/').pop();
    await route.fulfill({ status: 200, headers: allow, json: { channels: { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }, playlistItems: { items: ['old1a', 'old2b', 'hid3c'].map((videoId) => ({ contentDetails: { videoId } })) }, videos: { items: [video('abc12', 77), video('old1a', 500), video('old2b', 900), video('hid3c', 1, 'private')] } }[/** @type {'videos'} */ (what)] });
  });
  await page.evaluate(() => openPublishModal('results'));
  await page.locator('#btnCountYouTube').click();
  await expect(page.locator('#modalBody [role="alert"]')).toContainText('3 public videos were counted');
  await expect(page.locator('.result-row')).toHaveCount(3);
  await expect(page.locator('[data-result="abc12"]')).toContainText('77 views');
  expect(await page.evaluate(() => readHistory().map((x) => [x.remoteId, x.durationMs, x.counts.length]))).toEqual([['old1a', 65000, 1], ['old2b', 65000, 1]]);
});
