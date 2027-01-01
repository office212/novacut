/********************************************************************
 * THE SCRIPT of a video, read from a teleprompter, and the takes that were recorded of it.
 * Every take is kept. Of the takes of one place, the one that is used is a sound on the timeline, and another can be chosen.
 ********************************************************************/
const SCRIPT_MAX = 30000;
const TAKES_MAX = 200;

/** The takes of a project: { id, slot, mediaKey, name, startMs, durationMs }. Takes with the same slot are of the same place. */
function cleanTakes(raw) {
  const key = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
  const time = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v) : 0);
  return (Array.isArray(raw) ? raw : []).filter(x => x && key(x.id) && key(x.mediaKey) && key(x.slot)).slice(0, TAKES_MAX)
    .map(x => ({ id: x.id, slot: x.slot, mediaKey: x.mediaKey, name: String(x.name || '').slice(0, 200), startMs: time(x.startMs), durationMs: Math.max(100, time(x.durationMs)) }));
}

const takesOf = (p) => p.takes || [];

/** The sounds on the timeline that come from a take of this place. */
function soundsOfSlot(p, slot) {
  const ids = new Set(takesOf(p).filter(x => x.slot === slot).map(x => x.id));
  return (p.audioTracks || []).filter(a => ids.has(a.take));
}

const isTakeUsed = (p, take) => soundsOfSlot(p, take.slot).some(a => a.take === take.id);

/** How many words a text has, in any language. */
const countWords = (text) => (String(text).match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’"״׳.-]*/gu) || []).length;

/** The direction most letters of a text have: a Hebrew paragraph can begin with an English word. Null if it has none. */
function mostly(text) {
  const letters = String(text).match(/\p{L}/gu) || [];
  const rtl = letters.filter(letter => RTL_LETTER.test(letter)).length;
  return letters.length ? (rtl * 2 >= letters.length ? 'rtl' : 'ltr') : null;
}

/********************************************************************
 * THE TELEPROMPTER
 ********************************************************************/
const PROMPTER = { wpm: 130, size: 44, mirror: false, along: true, count: true };
const PROMPTER_LIMITS = { wpm: [50, 300], size: [20, 96] };
let prompter = null; // while it is open: see openPrompter()

/** How this person likes to read. It is about them, not about the video, so it is not in the project. */
function prompterSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('novacut_prompter')) || {}; } catch (e) { /* the usual ones */ }
  const within = (k) => (typeof saved[k] === 'number' && isFinite(saved[k]) ? Math.max(PROMPTER_LIMITS[k][0], Math.min(PROMPTER_LIMITS[k][1], saved[k])) : PROMPTER[k]);
  const flag = (k) => (typeof saved[k] === 'boolean' ? saved[k] : PROMPTER[k]);
  return { wpm: within('wpm'), size: within('size'), mirror: flag('mirror'), along: flag('along'), count: flag('count') };
}

function keepPrompterSettings(change) {
  const all = { ...prompterSettings(), ...change };
  try { localStorage.setItem('novacut_prompter', JSON.stringify(all)); } catch (e) { /* only for this time */ }
  return all;
}

/** The dialog: the script, how it scrolls, and the takes there are. */
function openScriptModal() {
  const p = activeProject();
  if (!p) return;
  openModal(t('scriptTitle'), (body) => {
    hint(body, t('scriptSub'));
    const field = document.createElement('textarea');
    field.id = 'scriptText';
    field.className = 'input script-text';
    field.rows = 8;
    field.maxLength = SCRIPT_MAX;
    field.dir = 'auto';
    field.value = p.script || '';
    field.placeholder = t('scriptPlaceholder');
    field.setAttribute('aria-label', t('scriptTitle'));
    body.appendChild(field);
    const count = hint(body, '');
    count.id = 'scriptCount';
    const typing = {};
    const tell = () => {
      const words = countWords(field.value);
      count.textContent = words ? t('scriptCount').replace('{n}', words.toLocaleString(state.lang)).replace('{time}', `\u2066${fmtTimeShort(words / prompterSettings().wpm * 60000).replace(/\.\d+$/, '')}\u2069`) : '';
    };
    field.addEventListener('input', () => { edit('setScript', { text: field.value }, { gesture: typing, save: false }); tell(); });
    field.addEventListener('change', endGesture);
    modalClosed = endGesture;

    const how = prompterSettings();
    addSliderControl(body, t('prompterSpeed'), ...PROMPTER_LIMITS.wpm, 5, how.wpm, PROMPTER.wpm, '', (wpm) => { keepPrompterSettings({ wpm }); tell(); });
    addSliderControl(body, t('prompterSize'), ...PROMPTER_LIMITS.size, 2, how.size, PROMPTER.size, '', (size) => keepPrompterSettings({ size }));
    const option = (name, iconName, label) => {
      const row = makeSwitch(iconName, t(label), how[name], () => { how[name] = !how[name]; keepPrompterSettings({ [name]: how[name] }); setOn(row, how[name]); });
      row.dataset.prompter = name;
      body.appendChild(row);
    };
    if (p.clips.length) option('along', 'play', 'prompterAlong');
    option('count', 'rotate-ccw', 'prompterCount');
    option('mirror', 'flip-vertical-2', 'prompterMirror');

    if (canRecordVoice()) {
      const start = makeButton('btn primary block large', `${icon('mic')}${t('prompterStart')}`, () => {
        endGesture();
        if (!field.value.trim()) { field.focus(); showToast(t('scriptEmpty')); return; }
        openPrompter();
      });
      start.id = 'btnPrompterStart';
      body.appendChild(start);
    } else hint(body, t('noMicrophone'));
    const list = document.createElement('div');
    list.id = 'takesList';
    body.appendChild(list);
    drawTakes(list);
    tell();
  });
}

/** The takes, each with its buttons: hear it, use it, delete it, and read that place again. */
function drawTakes(list) {
  const p = activeProject();
  keepFocus(list, () => {
    list.innerHTML = '';
    const slots = [...new Set(takesOf(p).map(x => x.slot))];
    slots.forEach((slot) => {
      const takes = takesOf(p).filter(x => x.slot === slot);
      const on = soundsOfSlot(p, slot)[0];
      addSectionLabel(list, `${t('takesAt')} \u2066${fmtTimeShort(on ? on.startMs : takes[0].startMs)}\u2069`);
      takes.forEach((take, i) => {
        const used = isTakeUsed(p, take);
        const row = document.createElement('div');
        row.className = 'list-row take-row';
        row.dataset.take = take.id;
        const name = `${t('takeName')} ${i + 1}`;
        row.innerHTML = `<span class="list-text"><b>${esc(name)}</b><small>\u2066${fmtTimeShort(take.durationMs)}\u2069${used ? ` · ${esc(t('takeUsed'))}` : ''}</small></span>`;
        const button = (id, iconName, label, run) => {
          const b = makeButton('btn ghost icon-only', icon(iconName), run);
          b.dataset.does = id;
          b.id = `take-${id}-${take.id}`;
          b.title = label;
          b.setAttribute('aria-label', `${label}: ${name}`);
          row.appendChild(b);
          return b;
        };
        const hearing = takePlaying && takePlaying.id === take.id;
        button('hear', hearing ? 'pause' : 'play', t(hearing ? 'prompterPause' : 'takeHear'), () => hearTake(take, () => { if (list.isConnected) drawTakes(list); }));
        const use = button('use', 'check', t('takeUse'), () => { if (edit('useTake', { takeId: take.id })) drawTakes(list); });
        use.disabled = used;
        button('delete', 'trash-2', t('takeDelete'), () => { stopTake(); if (edit('deleteTake', { takeId: take.id })) { showToast(t('takeDeleted')); drawTakes(list); } });
        list.appendChild(row);
      });
      if (canRecordVoice()) {
        const again = makeButton('btn block', `${icon('mic')}${t('takeAgain')}`, () => {
          if (!(p.script || '').trim()) { document.getElementById('scriptText').focus(); showToast(t('scriptEmpty')); return; }
          openPrompter({ ofTake: takes[0].id });
        });
        again.id = `take-again-${slot}`;
        list.appendChild(again);
      }
    });
  });
}

let takePlaying = null; // { id, sound, done }

function stopTake() {
  const was = takePlaying;
  if (!was) return;
  takePlaying = null;
  was.sound.pause();
  was.done();
}

async function hearTake(take, done) {
  const again = takePlaying && takePlaying.id === take.id;
  stopTake();
  if (again) return;
  const url = await mediaUrl(take.mediaKey);
  if (!url) { showToast(t('mediaLoadFailed')); return; }
  const sound = new Audio(url);
  const mine = { id: take.id, sound, done };
  takePlaying = mine;
  const end = () => { if (takePlaying === mine) stopTake(); };
  sound.addEventListener('ended', end);
  const closed = modalClosed;
  modalClosed = () => { if (closed) closed(); end(); };
  done();
  sound.play().catch(end);
}

/**
 * The teleprompter, over everything: the script scrolls past a line at the height of the eyes, and the microphone is recorded.
 * ofTake: this is another take of that place, instead of a new one where the playhead is.
 */
async function openPrompter({ ofTake = null } = {}) {
  const p = activeProject();
  if (prompter || voiceRecording || !p) return;
  stopTake();
  pausePlayback();
  let how = prompterSettings();
  const along = how.along && p.clips.length > 0;
  const old = ofTake && takesOf(p).find(x => x.id === ofTake);
  if (old) {
    const on = soundsOfSlot(p, old.slot)[0];
    state.timeMs = Math.min(on ? on.startMs : old.startMs, Math.max(0, videoDurationMs(p) - 1));
  }
  closeModal();
  refreshEditorUI();

  const root = document.createElement('div');
  root.id = 'prompter';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', t('prompterTitle'));
  root.tabIndex = -1;
  root.innerHTML = `
    <div class="prompter-top">
      <span class="prompter-time" role="timer"><span class="rec-dot" hidden></span><span id="prompterClock" class="mono" dir="ltr">0:00</span></span>
      <span class="prompter-level" aria-hidden="true"><i></i></span>
      <span id="prompterSay" class="prompter-say" role="status"></span>
      <button class="btn ghost icon-only" id="btnPrompterCancel" aria-label="${esc(t('prompterDrop'))}" title="${esc(t('prompterDrop'))}">${icon('x')}</button>
    </div>
    <div class="prompter-page" tabindex="0" aria-label="${esc(t('scriptTitle'))}"><div class="prompter-text"></div></div>
    <div class="prompter-line" aria-hidden="true"></div>
    <div class="prompter-count" id="prompterCount" aria-hidden="true" hidden></div>
    <canvas class="prompter-view" aria-hidden="true" ${along ? '' : 'hidden'}></canvas>
    <div class="prompter-bar">
      <button class="btn" id="btnPrompterSlower" aria-label="${esc(t('prompterSlower'))}" title="${esc(t('prompterSlower'))}">${icon('minus')}</button>
      <span id="prompterWpm" class="mono"></span>
      <button class="btn" id="btnPrompterFaster" aria-label="${esc(t('prompterFaster'))}" title="${esc(t('prompterFaster'))}">${icon('plus')}</button>
      <button class="btn" id="btnPrompterPause"></button>
      <button class="btn recording" id="btnPrompterDone">${icon('check')}<span>${esc(t('prompterDone'))}</span></button>
    </div>`;
  const $ = (q) => root.querySelector(q);
  const page = $('.prompter-page');
  const text = $('.prompter-text');
  (p.script || '').split(/\n/).forEach((part) => { // each paragraph goes in the direction of its own language
    const line = document.createElement('p');
    line.dir = mostly(part) || mostly(p.script) || 'auto';
    line.textContent = part || '\u00a0';
    text.appendChild(line);
  });
  text.style.fontSize = `${how.size}px`;
  text.classList.toggle('mirror', how.mirror);
  document.body.appendChild(root);
  setPageInert(true);
  const back = document.activeElement;
  root.focus();

  const mine = { stage: 'wait', rec: null, at: 0, said: 0, quiet: 0 };
  prompter = mine;
  const words = Math.max(1, countWords(p.script));
  const say = (key) => { const el = $('#prompterSay'); const next = key ? t(key) : ''; if (el.textContent !== next) el.textContent = next; };
  const drawBar = () => {
    $('#prompterWpm').textContent = how.wpm;
    $('#btnPrompterPause').innerHTML = `${icon(mine.stage === 'paused' ? 'play' : 'pause')}<span>${esc(t(mine.stage === 'paused' ? 'prompterGoOn' : 'prompterPause'))}</span>`;
    $('#btnPrompterPause').disabled = !['read', 'paused'].includes(mine.stage);
    $('#btnPrompterDone').disabled = !['read', 'paused'].includes(mine.stage);
    $('.rec-dot').hidden = mine.stage !== 'read';
  };
  const faster = (by) => { how = keepPrompterSettings({ wpm: Math.max(PROMPTER_LIMITS.wpm[0], Math.min(PROMPTER_LIMITS.wpm[1], how.wpm + by)) }); drawBar(); };
  const close = () => {
    if (prompter !== mine) return;
    prompter = null;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    setPageInert(false);
    if (back && back.isConnected) back.focus();
  };
  const pause = () => {
    if (!mine.rec) return;
    if (mine.stage === 'read') {
      mine.stage = 'paused';
      mine.rec.recorder.pause();
      pausePlayback();
    } else if (mine.stage === 'paused') {
      mine.stage = 'read';
      mine.rec.recorder.resume();
      if (along && state.timeMs < videoDurationMs(p) - 1) { state.playing = true; state.lastFrameTs = performance.now(); }
    }
    drawBar();
  };
  /** Ends it. What was read is kept, unless it is said not to. */
  const end = async (keep) => {
    if (mine.stage === 'end') return;
    const { rec } = mine;
    mine.stage = 'end';
    drawBar();
    let done = null;
    if (rec) {
      rec.cancelled = !keep;
      if (keep) say('prompterKeeping');
      done = rec.finished;
      stopVoiceOver();
    }
    await done;
    close();
    openScriptModal();
  };
  mine.end = end;
  const onKey = (e) => {
    const does = { Escape: () => end(true), ' ': pause, ArrowUp: () => faster(5), ArrowDown: () => faster(-5) }[e.key];
    if (e.key === 'Tab') { // it stays in here
      const all = [...root.querySelectorAll('button:not(:disabled), [tabindex="0"]')];
      const i = all.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all.at(e.shiftKey ? -1 : 0).focus(); }
    } else if (does && !(e.key === ' ' && document.activeElement.tagName === 'BUTTON')) { e.preventDefault(); does(); }
    e.stopPropagation(); // the shortcuts of the editor are not for now
  };
  document.addEventListener('keydown', onKey, true);
  $('#btnPrompterSlower').addEventListener('click', () => faster(-5));
  $('#btnPrompterFaster').addEventListener('click', () => faster(5));
  $('#btnPrompterPause').addEventListener('click', pause);
  $('#btnPrompterDone').addEventListener('click', () => end(true));
  $('#btnPrompterCancel').addEventListener('click', () => end(false));
  // A person can always scroll it themselves. It goes on from there.
  ['wheel', 'touchmove', 'pointerup'].forEach(type => page.addEventListener(type, () => { mine.byHand = performance.now(); }, { passive: true }));
  drawBar();

  // What is scrolled, the time, and how loud it is heard.
  const view = $('.prompter-view');
  let last = performance.now();
  const draw = (now) => {
    if (prompter !== mine) return;
    const dt = Math.min(200, now - last);
    last = now;
    if (mine.byHand && now - mine.byHand < 600) mine.at = page.scrollTop;
    else if (mine.stage === 'read') {
      const whole = text.offsetHeight;
      mine.at = Math.min(mine.at + dt / 60000 * how.wpm / words * whole, page.scrollHeight - page.clientHeight);
      page.scrollTop = mine.at;
    }
    if (mine.stage === 'read') {
      mine.said += dt;
      $('#prompterClock').textContent = fmtTimeShort(mine.said).replace(/\.\d+$/, '');
      const loud = mine.rec.level();
      $('.prompter-level i').style.transform = `scaleX(${Math.min(1, loud * 3).toFixed(3)})`;
      mine.quiet = loud > 0.004 ? 0 : mine.quiet + dt;
      say(mine.quiet > 3000 ? 'prompterSilent' : null);
    }
    if (along) {
      const from = document.getElementById('previewCanvas');
      if (view.height !== 180) { view.height = 180; view.width = Math.round(180 * from.width / from.height); }
      view.getContext('2d').drawImage(from, 0, 0, view.width, view.height);
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  // The permission first, then the countdown, so the first word is not lost in a question of the browser.
  const stream = await askMicrophone();
  if (prompter !== mine || mine.stage === 'end') { if (stream) stream.getTracks().forEach(track => track.stop()); return; }
  if (!stream) { close(); openScriptModal(); return; }
  if (how.count) {
    const number = $('#prompterCount');
    number.hidden = false;
    for (let n = 3; n && mine.stage === 'wait'; n--) {
      number.textContent = n;
      await new Promise(r => setTimeout(r, 1000));
    }
    number.hidden = true;
    if (mine.stage !== 'wait') { stream.getTracks().forEach(track => track.stop()); return; }
  }
  mine.rec = startVoiceOver({ stream, ofTake: old ? old.id : null, along, reading: true });
  mine.stage = 'read';
  drawBar();
}
