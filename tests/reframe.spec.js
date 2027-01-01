// @ts-check
// Following the speaker, with the real model on a video of a drawn person: they walk across the picture, and then the
// camera is changed.
const { test, expect } = require('@playwright/test');
const { drawnPerson } = require('./drawn-person');

async function open(page, lang = 'he') {
  await page.addInitScript((l) => { localStorage.clear(); localStorage.setItem('novacut_lang', l); }, lang);
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(drawnPerson);
}

/** Where the drawn person is in that video. */
const walk = `(s) => (s < 3 ? 0.2 : s < 4 ? 0.2 + (s - 3) * 0.55 : s < 6 ? 0.75 : 0.35)`;
const talk = (page) => page.evaluate(async (path) => {
  const where = eval(path);
  const file = await window.drawnVideo(640, 360, 8, 10, (ctx, s) => {
    ctx.fillStyle = s < 6 ? '#8890A0' : '#20402A';
    ctx.fillRect(0, 0, 640, 360);
    window.drawPerson(ctx, where(s) * 640, 140, 46);
    if (s >= 6) window.drawPerson(ctx, 0.85 * 640, 120, 24);
  });
  const p = activeProject();
  Object.assign(p, { clips: [], textLayers: [], shapes: [], audioTracks: [], markers: [], outW: 1920, outH: 1080 });
  await importMediaFiles([file]);
  clearUndo();
}, walk);

test('the frame follows the speaker: still, gliding, and jumping with the camera, and one undo takes it back', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await open(page);
  await talk(page);
  const before = await page.evaluate(() => JSON.stringify(activeProject()));
  if (isMobile) await page.locator('#dockBtnMedia').click();
  await page.locator('#btnReframe').click();
  await page.locator('#reframeFormats [data-value="9:16"]').click();
  await page.locator('#btnReframeStart').click();
  await expect.poll(() => page.evaluate(() => (activeProject().clips[0].keyframes || []).length), { timeout: 60_000 }).toBeGreaterThan(2);
  const clip = await page.evaluate(() => JSON.parse(JSON.stringify({ size: [activeProject().outW, activeProject().outH], ...activeProject().clips[0] })));
  expect(clip.size).toEqual([1080, 1920]);
  expect(clip.keyframes.length).toBeLessThan(9); // few enough to work on by hand
  // Where the face is in the frame, from -1 to 1, all along.
  const places = await page.evaluate((path) => {
    const where = eval(path);
    const c = activeProject().clips[0];
    const width = (640 / 360) / (1080 / 1920);
    return Array.from({ length: 79 }, (_, i) => i / 10).map((s) => { const pose = clipPose(c, s * 1000); return { s, at: pose.posX + (where(s) - 0.5) * 2 * width * pose.scale, left: pose.posX - width * pose.scale, right: pose.posX + width * pose.scale }; });
  }, walk);
  places.forEach(({ s, at, left, right }) => {
    expect(Math.abs(at), `in the frame at ${s}`).toBeLessThan(s > 3 && s < 5 ? 0.95 : 0.35);
    expect(left, `no edge at ${s}`).toBeLessThanOrEqual(-0.999);
    expect(right, `no edge at ${s}`).toBeGreaterThanOrEqual(0.999);
  });
  // It doesn't move while the speaker stands, and jumps exactly where the camera was changed.
  const still = await page.evaluate(() => [0, 1000, 2500].map((ms) => clipPose(activeProject().clips[0], ms).posX));
  expect(new Set(still).size).toBe(1);
  const jump = clip.keyframes.find((k, i) => i && clip.keyframes[i - 1].ease === 'hold');
  expect(Math.abs(jump.t - 6000)).toBeLessThanOrEqual(110);
  // By hand it can be moved as far as the picture goes, and no farther.
  const reach = await page.evaluate(() => { const p = activeProject(); return clipReach(p, p.clips[0], 1).x; });
  expect(reach).toBeCloseTo((640 / 360) / (1080 / 1920) - 1, 1);
  await page.evaluate(() => undo());
  expect(await page.evaluate(() => JSON.stringify(activeProject()))).toBe(before);
});

test('an agent can have a cut talk followed, and the person on the right', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(90_000);
  await open(page, 'en');
  await talk(page);
  const result = await page.evaluate(async () => {
    const cut = activeProject().clips[0].id;
    edit('cutRange', { fromMs: 1000, toMs: 5000 });
    edit('setClipSpeed', { clipId: activeProject().clips[1].id, speed: 2 });
    const main = await callAgentTool('followSpeaker', { format: '4:5' });
    const clips = JSON.parse(JSON.stringify(activeProject().clips));
    const right = await callAgentTool('followSpeaker', { follow: 'right', zoom: 1.25 });
    return { cut, main, clips, right, after: JSON.parse(JSON.stringify(activeProject().clips)), undo: await callAgentTool('undo') };
  });
  expect(result.main).toMatchObject({ ok: true, changed: true, clips: 2, clipsWithoutAFace: 0 });
  const [first, second] = result.clips;
  expect(first.keyframes).toBeUndefined(); // the speaker stands there: one place is enough
  expect(first.posX).toBeGreaterThan(0.5);
  expect(second.keyframes.map((k) => Math.sign(Math.round(k.posX * 10)))).toEqual([-1, 1]); // on the right, and after the change of the camera on the left
  expect(Math.abs(second.keyframes[1].t - 500)).toBeLessThanOrEqual(60); // it plays twice as fast
  const [, other] = result.after;
  expect(other.keyframes.at(-1).posX).toBeLessThan(-0.8);
  expect(other.keyframes.at(-1).scale).toBe(1.25);
  expect(result.undo).toMatchObject({ ok: true });
});

test('zooms stay when a clip follows somebody, and a new zoom stays on them', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const made = await page.evaluate(() => {
    const p = activeProject();
    Object.assign(p, { textLayers: [], audioTracks: [], outW: 1080, outH: 1920 });
    registerMedia('v', new Blob([new Uint8Array(8)], { type: 'video/mp4' }), { kind: 'video', name: 'v.mp4', durationMs: 10000 });
    p.clips = [Object.assign(newMediaClip('video', { name: 'v' }, { mediaKey: 'v', durationMs: 10000, sourceDurationMs: 10000 }), { id: 'v' })];
    saveProjects();
    edit('addZoom', { clipId: 'v', fromMs: 1000, toMs: 3000, scale: 1.5 });
    edit('followFace', { clipId: 'v', shape: 16 / 9, points: [{ offsetMs: 0, x: 0.3, y: 0.4 }, { offsetMs: 5000, x: 0.7, y: 0.4 }] });
    edit('addZoom', { clipId: 'v', fromMs: 7000, toMs: 9000, scale: 1.5 });
    const at = (ms) => { const k = clipPose(activeProject().clips[0], ms); return { scale: k.scale, face: k.posX + ((ms < 5000 ? 0.3 : 0.7) - 0.5) * 2 * k.scale * (16 / 9) / (9 / 16) }; };
    const wrong = draftEdit(p);
    return { out: [at(0), at(2000), at(4000), at(6500), at(8000)], bad: wrong.do('followFace', { clipId: 'v', shape: 1, points: [{ offsetMs: 20000, x: 0, y: 0 }] }) };
  });
  expect(made.out.map((x) => x.scale)).toEqual([1, 1.5, 1, 1, 1.5]);
  made.out.forEach((x) => expect(Math.abs(x.face)).toBeLessThan(0.01));
  expect(made.bad).toBeFalsy();
});

test('which face is followed, and when the frame moves', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  await open(page);
  const paths = await page.evaluate(() => {
    const face = (x, w = 0.1) => ({ x, y: 0.4, w, h: w * 1.8, sure: 0.9 });
    const every = (n, of) => Array.from({ length: n }, (_, i) => ({ ms: i * 500, faces: of(i) }));
    const path = (samples, follow = 'main', cuts = []) => steadyPath({ samples, cuts }, follow, { x: 0.05, y: 0.2 }).map((pt) => [pt.ms, Math.round(pt.x * 100) / 100]);
    return {
      nods: path(every(20, (i) => [face(0.5 + (i % 2) * 0.03)])),
      glance: path(every(20, (i) => [face(i === 9 ? 0.58 : 0.5)])),
      away: path(every(20, (i) => (i > 7 && i < 11 ? [] : [face(0.5)]))),
      two: ['main', 'left', 'right'].map((who) => path(every(20, () => [face(0.3, 0.08), face(0.7, 0.14)]), who)),
      passer: path(every(20, (i) => [face(0.5, 0.12), ...(i > 5 && i < 9 ? [face(0.1 * i, 0.15)] : [])])),
      nobody: path(every(5, () => [])),
      cut: path(every(20, (i) => [face(i < 10 ? 0.2 : 0.8)]), 'main', [5000])
    };
  });
  expect(paths.nods).toHaveLength(1);
  expect(paths.glance).toHaveLength(1);
  expect(paths.away).toEqual([[0, 0.5]]);
  expect(paths.two.map((x) => x[0][1])).toEqual([0.7, 0.3, 0.7]);
  expect(paths.passer).toEqual([[0, 0.5]]);
  expect(paths.nobody).toEqual([[0, 0.5]]);
  expect(paths.cut).toEqual([[0, 0.2], [5000, 0.8]]);
});

test('a clip from a talk keeps the speaker in its narrow frame, as a change of its own', async ({ page, isMobile }) => {
  test.skip(isMobile, 'there is no screen in this');
  test.setTimeout(90_000);
  await open(page);
  await talk(page);
  const made = await page.evaluate(async () => {
    const p = activeProject();
    const words = 'למה כדאי ללמוד כל יום? כי מי שלומד קצת בכל יום זוכר הרבה יותר.'.split(' ');
    edit('setTranscript', { mediaKey: p.clips[0].mediaKey, language: 'he', words: words.map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 380 })) });
    const clip = await makeClip(p, { fromMs: 0, toMs: 5800, title: 'למה ללמוד כל יום' });
    state.activeProjectId = clip.id;
    return { size: [clip.outW, clip.outH], posX: clip.clips[0].keyframes ? clip.clips[0].keyframes[0].posX : clip.clips[0].posX, old: p.clips[0].posX };
  });
  expect(made.size).toEqual([1080, 1920]);
  expect(made.posX).toBeGreaterThan(1.5); // they stand at the left
  expect(made.old || 0).toBe(0); // the talk itself is as it was
});
