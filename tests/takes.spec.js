// @ts-check
// The script, the teleprompter, and the takes that are recorded with it.
const { test, expect } = require('@playwright/test');

const SCRIPT = 'שלום לכולם, היום נלמד איך לערוך סרטון עם NovaCut ב־5 דקות.\nNovaCut הוא עורך וידאו.\nThis part is in English, עם קצת עברית.\n' + 'מי שלומד קצת בכל יום זוכר הרבה יותר. '.repeat(30);

async function open(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.started) { localStorage.clear(); localStorage.setItem('novacut_lang', 'he'); localStorage.setItem('novacut_prompter', JSON.stringify({ count: false })); sessionStorage.started = '1'; }
    // A microphone that hums, so the test needs no real one.
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.noMic) throw new DOMException('no', 'NotAllowedError');
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = window.silent ? 0 : 0.5;
      const out = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(out);
      osc.start();
      window.micStream = out.stream;
      return out.stream;
    };
  });
  await page.goto('/app/');
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => { Object.assign(activeProject(), { audioTracks: [], textLayers: [] }); state.activeShelf = 'audio'; state.timeMs = 1000; clearUndo(); saveProjects(); refreshEditorUI(); renderShelf(); });
}
const project = (page) => page.evaluate(() => JSON.parse(JSON.stringify(activeProject())));

/** Reads for a while and keeps it. */
async function read(page, start) {
  await start.click();
  await expect(page.locator('#prompter')).toBeVisible();
  await expect(page.locator('#btnPrompterDone')).toBeEnabled();
  await page.waitForTimeout(900);
  await page.locator('#btnPrompterDone').click();
  await expect(page.locator('#prompter')).toHaveCount(0);
  await expect(page.locator('#takesList .take-row').first()).toBeVisible();
}

test('the script scrolls while it is read, each paragraph in its own direction, and the pace can be changed', async ({ page }) => {
  await open(page);
  await page.locator('#btnScript').click();
  await page.locator('#btnPrompterStart').click(); // nothing is written yet
  await expect(page.locator('#prompter')).toHaveCount(0);
  await page.locator('#scriptText').fill(SCRIPT);
  await expect(page.locator('#scriptCount')).toContainText('264');
  await page.locator('#btnPrompterStart').click();
  await expect(page.locator('#btnPrompterPause')).toBeEnabled();
  expect(await page.evaluate(() => [...document.querySelectorAll('.prompter-text p')].slice(0, 3).map((el) => getComputedStyle(el).direction))).toEqual(['rtl', 'rtl', 'ltr']);
  const at = () => page.locator('.prompter-page').evaluate((el) => el.scrollTop);
  await expect.poll(at).toBeGreaterThan(3);
  await expect(page.locator('.prompter-level i')).not.toHaveCSS('transform', 'matrix(0, 0, 0, 1, 0, 0)'); // it is heard
  // Space stops both the text and the recording, and the arrows change the pace.
  await page.keyboard.press(' ');
  expect(await page.evaluate(() => [voiceRecording.recorder.state, state.playing])).toEqual(['paused', false]);
  const still = await at();
  await page.waitForTimeout(300);
  expect(await at()).toBe(still);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#prompterWpm')).toHaveText('135');
  await page.keyboard.press(' ');
  expect(await page.evaluate(() => voiceRecording.recorder.state)).toBe('recording');
  await expect.poll(at).toBeGreaterThan(still);
  await page.keyboard.press('Escape'); // never loses what was read
  await expect(page.locator('#takesList .take-row')).toHaveCount(1);
  const p = await project(page);
  expect(p.script).toBe(SCRIPT);
  expect(p.audioTracks).toHaveLength(1);
  expect(p.audioTracks[0]).toMatchObject({ startMs: 1000, voice: true, take: p.takes[0].id });
  expect(await page.evaluate(() => micStream.getTracks().every((x) => x.readyState === 'ended'))).toBe(true); // the microphone is off
});

test('every take is kept: another one takes its place, the first can be chosen again, and it is all there after a reload', async ({ page }) => {
  await open(page);
  await page.evaluate((text) => { edit('setScript', { text }); openScriptModal(); }, SCRIPT);
  await read(page, page.locator('#btnPrompterStart'));
  await page.evaluate(() => edit('updateSound', { soundId: activeProject().audioTracks[0].id, volume: 0.5 }));
  await page.evaluate(() => { state.timeMs = 6000; });
  const again = page.locator('[id^="take-again-"]');
  await again.click();
  await expect(page.locator('#btnPrompterDone')).toBeEnabled();
  // It starts where the first did, and the first is not heard meanwhile.
  expect(await page.evaluate(() => [voiceRecording.startMs, activeAudioSources.size])).toEqual([1000, 0]);
  await page.waitForTimeout(700);
  await page.locator('#btnPrompterDone').click();
  await expect(page.locator('#takesList .take-row')).toHaveCount(2);
  let p = await project(page);
  expect(p.audioTracks).toHaveLength(1);
  expect(p.audioTracks[0]).toMatchObject({ take: p.takes[1].id, mediaKey: p.takes[1].mediaKey, startMs: 1000, volume: 0.5 });
  await page.reload();
  await expect(page.locator('#viewEditor')).toBeVisible();
  await page.evaluate(() => openScriptModal());
  await expect(page.locator('#scriptText')).toHaveValue(SCRIPT);
  const first = page.locator('#takesList .take-row').first();
  await first.locator('[data-does="hear"]').click();
  await expect.poll(() => page.evaluate(() => Boolean(takePlaying && takePlaying.sound.src.startsWith('blob:')))).toBe(true);
  await first.locator('[data-does="use"]').click();
  p = await project(page);
  expect(p.audioTracks[0]).toMatchObject({ take: p.takes[0].id, mediaKey: p.takes[0].mediaKey, durationMs: p.takes[0].durationMs, volume: 0.5 });
  // Deleting it takes it off the timeline, and Undo brings it back.
  await first.locator('[data-does="delete"]').click();
  await expect(page.locator('#takesList .take-row')).toHaveCount(1);
  expect((await project(page)).audioTracks).toEqual([]);
  await page.evaluate(() => undo());
  expect(await project(page)).toEqual(p);
  // An agent sees the script and which take is used.
  const seen = await page.evaluate(() => callAgentTool('script', {}));
  expect(seen.takes.map((x) => x.used)).toEqual([true, false]);
});

test('closing without keeping leaves the project as it was, and so does a microphone that is not allowed', async ({ page }) => {
  await open(page);
  await page.evaluate((text) => { edit('setScript', { text }); openScriptModal(); }, SCRIPT);
  const before = await project(page);
  await page.locator('#btnPrompterStart').click();
  await expect(page.locator('#btnPrompterDone')).toBeEnabled();
  await page.locator('#btnPrompterCancel').click();
  await expect(page.locator('#prompter')).toHaveCount(0);
  expect(await project(page)).toEqual(before);
  await page.evaluate(() => { window.noMic = true; });
  await page.locator('#btnPrompterStart').click();
  await expect(page.locator('#prompter')).toHaveCount(0);
  await expect(page.locator('#scriptText')).toBeVisible();
  expect(await project(page)).toEqual(before);
  expect(await page.evaluate(() => document.querySelector('body > main').inert)).toBe(true); // the dialog is open, and the page behind it still waits
});

test('a silent microphone is noticed, and reading goes on after the video has ended', async ({ page }) => {
  await open(page);
  await page.evaluate((text) => { edit('setScript', { text }); window.silent = true; state.timeMs = videoDurationMs(activeProject()) - 900; openPrompter(); }, SCRIPT);
  await expect(page.locator('#btnPrompterDone')).toBeEnabled();
  await expect(page.locator('#prompterSay')).toHaveText('לא שומעים אתכם. המיקרופון מחובר?', { timeout: 8000 });
  expect(await page.evaluate(() => [state.playing, voiceRecording.recorder.state])).toEqual([false, 'recording']);
  await page.locator('#btnPrompterDone').click();
  await expect(page.locator('#takesList .take-row')).toHaveCount(1);
});
