/********************************************************************
 * REVIEW: what an agent or an automatic tool did comes back as a list, to keep or to take back one by one.
 *
 * Undo goes back in time; this takes one thing out of the middle. For that the project is built again from how it
 * was before, with everything that was done since except that. Ids made by an operation come from its change
 * (see performEdit), so building again gives the same items.
 *
 * What waits is kept beside the project until it is looked at, also when the page closes.
 ********************************************************************/
const REVIEW_KEY = 'review_'; // in the store of the media files, and then the id of the project
const REVIEW_ENTRIES_MAX = 400;
// project id -> { base: the project before the first of them, entries: [{ id, work: { steps, seed }, takesOut, kept, undone }] }
const reviews = new Map();
const reviewSaves = new Map(); // project id -> timer

/** Notes what was done, if it has to be looked at or something before it has. */
function noteForReview(p, before, change, work, takesOut = null) {
  let review = reviews.get(p.id);
  if (!review) {
    if (change.source === 'user') return;
    review = { base: before, entries: [] };
    reviews.set(p.id, review);
  }
  if (p === activeProject()) review.entries = review.entries.filter(x => !x.undone); // redo is gone, and with it what it could bring back
  review.entries.push({ id: change.id, work, ...(takesOut ? { takesOut } : {}) });
  reviewChanged(p.id);
}

/** Undo and redo. `step` is the one that was taken back or done again. */
function noteUndone(p, step, undone) {
  const review = reviews.get(p.id);
  const entry = review && review.entries.find(x => x.id === step.change);
  if (entry) entry.undone = undone;
  else if (!undone && step.work) noteForReview(p, step.json, changesOf(p.id).find(c => c.id === step.change) || { id: step.change, source: 'user' }, step.work);
  reviewChanged(p.id);
}

/** What is taken out by changes that stand: 'change id' for all of it, 'change id/2' for one step. */
function takenOut(review) {
  return new Set(review.entries.filter(x => x.takesOut && !x.undone).flatMap(x => x.takesOut));
}

/** The changes that wait to be looked at, the last one first: [{ entry, change, steps: [the places of its steps that stand] }]. */
function pendingReview(p) {
  const review = p && reviews.get(p.id);
  if (!review) return [];
  const out = takenOut(review);
  const log = new Map(changesOf(p.id).map(c => [c.id, c]));
  return review.entries.filter(x => !x.kept && !x.undone && !x.takesOut && !out.has(x.id)).map((entry) => {
    const change = log.get(entry.id);
    const steps = entry.work.steps.map((_, i) => i).filter(i => !out.has(`${entry.id}/${i}`));
    return change && change.source !== 'user' && steps.length ? { entry, change, steps } : null;
  }).filter(Boolean).reverse();
}

function reviewChanged(projectId) {
  const review = reviews.get(projectId);
  const p = state.projects.find(x => x.id === projectId);
  if (review && p && !pendingReview(p).length && !review.entries.some(x => x.undone || (x.takesOut && state.undoStack.some(step => step.change === x.id)))) reviews.delete(projectId); // all of it was looked at, and Undo brings none of it back
  else if (review && review.entries.length > REVIEW_ENTRIES_MAX) shortenReview(p, review);
  clearTimeout(reviewSaves.get(projectId));
  reviewSaves.set(projectId, setTimeout(() => saveReview(projectId), 600));
  showReview();
}

/** A long day of edits: the base moves on to the first thing that still waits. */
function shortenReview(p, review) {
  const waiting = new Set(pendingReview(p).map(x => x.entry));
  const first = review.entries.findIndex(x => waiting.has(x));
  if (first < 1) return;
  const made = replay(review, { to: first });
  if (!made.project) return;
  const later = review.entries.slice(first);
  const ids = new Set(later.map(x => x.id));
  Object.assign(review, { base: JSON.stringify(made.project), entries: later.map(x => (x.takesOut ? { ...x, takesOut: x.takesOut.filter(key => ids.has(key.split('/')[0])) } : x)) });
}

/** The project as it is after the changes, without those in `without`. { project } or { stuck: the entry that can't be done then }. */
function replay(review, { from = 0, start = null, to = Infinity, without = null } = {}) {
  const p = JSON.parse(start || review.base);
  const out = without || takenOut(review);
  for (const entry of review.entries.slice(from, to)) {
    if (entry.undone || entry.takesOut || out.has(entry.id)) continue;
    try {
      withIds(entry.work.seed, (next) => entry.work.steps.forEach((step, i) => {
        if (out.has(`${entry.id}/${i}`)) return;
        next(i);
        runWhole(p, JSON.parse(JSON.stringify(step)), i, entry.work.steps.length);
      }));
    } catch (e) {
      if (!(e instanceof OperationError)) throw e;
      return { stuck: entry };
    }
  }
  return { project: p };
}

/** Text that is the same for two projects that are, in whatever order their fields were written, also when one was read from the disk. */
function sameText(p) {
  return JSON.stringify(normalizeProject(JSON.parse(JSON.stringify(p))), (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));
}

/**
 * Takes one change back, or some steps of it, and leaves everything else. Returns { change }, or { needs: [changes] }
 * when later changes stand on it: with `also`, those go too. Throws an OperationError if it can't be singled out.
 */
function takeBack(projectId, changeId, { step = null, also = [] } = {}) {
  endGesture();
  const p = state.projects.find(x => x.id === projectId);
  const review = p && reviews.get(projectId);
  const entry = review && review.entries.find(x => x.id === changeId && !x.undone);
  if (!entry) fail('notWaiting', 'there is no such change in the review', 'אין שינוי כזה ברשימת הבדיקה');
  if (exportInProgress) fail('exporting', 'a video is being exported. Try again when it is done', 'מתבצע ייצוא של וידאו. נסו שוב כשיסתיים');
  const log = changesOf(projectId);
  // The newest place from which it can be built again: an undo step, or the base.
  const at = review.entries.indexOf(entry);
  const back = p === activeProject() && !review.entries.slice(at + 1).some(x => x.takesOut) && state.undoStack.find(x => x.change === changeId);
  const place = back ? { from: at, start: back.json } : {};
  const now = replay(review, place);
  if (!now.project || sameText(now.project) !== sameText(p)) {
    fail('cannotSingleOut', 'this change can no longer be told apart from the others. Undo still goes back to before it', 'כבר אי אפשר להפריד את השינוי הזה מהאחרים. "בטל" עדיין חוזר אל לפניו');
  }
  const keys = [step === null ? changeId : `${changeId}/${step}`, ...also];
  const needs = [];
  let made;
  for (;;) {
    made = replay(review, { ...place, without: new Set([...takenOut(review), ...keys, ...needs]) });
    if (made.project) break;
    if (needs.includes(made.stuck.id)) fail('cannotSingleOut', 'this change can no longer be told apart from the others', 'כבר אי אפשר להפריד את השינוי הזה מהאחרים');
    needs.push(made.stuck.id);
  }
  if (needs.length) return { needs: needs.map(id => log.find(c => c.id === id)).filter(Boolean), also: needs };
  const before = JSON.stringify(p);
  const was = log.find(c => c.id === changeId);
  const what = step === null ? was.summary : was.steps[step].summary;
  const change = { id: uid(), at: Date.now(), source: 'user', summary: { en: `Took back: ${what.en}`, he: `הוחזר: ${what.he}` }, steps: [] };
  change.steps = [{ operation: 'takeBack', summary: change.summary }];
  restoreProject(p, made.project);
  if (p === activeProject()) {
    state.undoStack.push({ json: before, change: change.id });
    state.redoStack = [];
    trimUndo();
    showUndo();
  }
  log.push(change);
  noteForReview(p, before, change, { steps: [], seed: change.id }, keys);
  saveProjects();
  saveChanges(projectId);
  if (p === activeProject()) { showEdit('user', false); renderShelf(); }
  editListeners.forEach(tell => tell({ projectId, change }));
  return { change };
}

function keepChange(projectId, changeId) {
  const review = reviews.get(projectId);
  const entry = review && review.entries.find(x => x.id === changeId);
  if (entry) entry.kept = true;
  reviewChanged(projectId);
}

/********************************************************************
 * KEEPING THE LIST
 ********************************************************************/
async function saveReview(projectId) {
  reviewSaves.delete(projectId);
  const review = reviews.get(projectId);
  if (!review) { await MediaDB.del(REVIEW_KEY + projectId); return; }
  await MediaDB.put(REVIEW_KEY + projectId, new Blob([JSON.stringify(review)], { type: 'application/json' }));
}

/** Brings back what waited when the page was closed. */
async function loadReviews() {
  const keys = (await MediaDB.keys()).filter(k => String(k).startsWith(REVIEW_KEY));
  for (const key of keys) {
    const id = key.slice(REVIEW_KEY.length);
    const p = state.projects.find(x => x.id === id);
    try {
      const saved = JSON.parse(await (await MediaDB.get(key)).text());
      const fits = p && typeof saved.base === 'string' && Array.isArray(saved.entries) && saved.entries.every(x => x && typeof x.id === 'string' && x.work && Array.isArray(x.work.steps));
      if (!fits) { MediaDB.del(key); continue; }
      const since = reviews.get(id); // something was done before this arrived
      // What was undone can't be done again after the page was closed.
      reviews.set(id, { base: saved.base, entries: saved.entries.filter(x => !x.undone).concat(since ? since.entries : []) });
    } catch (e) { MediaDB.del(key); }
  }
  showReview();
}

function forgetReview(projectId) {
  reviews.delete(projectId);
  clearTimeout(reviewSaves.get(projectId));
  MediaDB.del(REVIEW_KEY + projectId);
  showReview();
}

/** Whether a file is needed to take something back. */
function reviewNeeds(mediaKey) {
  return [...reviews.values()].some(r => r.base.includes(`"${mediaKey}"`) || JSON.stringify(r.entries).includes(`"${mediaKey}"`));
}

/********************************************************************
 * THE LIST
 ********************************************************************/
/** The button in the top bar, while something waits. */
function showReview() {
  const button = document.getElementById('btnReview');
  if (!button) return;
  const count = state.view === 'editor' ? pendingReview(activeProject()).length : 0;
  button.classList.toggle('hidden', !count);
  if (!count) return;
  button.innerHTML = `${icon('list-checks')}<span class="btn-label wide-only">${t('reviewBtn')}</span><bdi class="count">${count}</bdi>`;
  button.title = t('reviewBtn');
  button.setAttribute('aria-label', `${t('reviewBtn')}: ${count}`);
}

function openReviewModal() {
  endGesture();
  const lang = state.lang === 'he' ? 'he' : 'en';
  const words = (tag, summary) => `<${tag} lang="${lang}" dir="auto">${esc(summary[lang])}</${tag}>`;
  const p = activeProject();
  openModal(t('reviewTitle'), (body) => {
    let asking = null; // { changeId, step, needs, also }
    const back = (changeId, step, also) => {
      try {
        const done = takeBack(p.id, changeId, { step, also });
        asking = done.needs ? { changeId, step, ...done } : null;
        if (done.change) showToast(t('reviewTaken'));
      } catch (e) {
        if (!(e instanceof OperationError)) throw e;
        showToast(e.reason[lang]);
      }
      draw();
    };
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const waiting = pendingReview(p);
      hint(body, t(waiting.length ? 'reviewIntro' : 'reviewEmpty'));
      if (!waiting.length) return;
      if (asking) {
        const box = document.createElement('div');
        box.className = 'notice stack';
        box.setAttribute('role', 'alert');
        box.innerHTML = `<p>${t('reviewNeeds')}</p><ul>${asking.needs.map(c => words('li', c.summary)).join('')}</ul>`;
        const row = document.createElement('div');
        row.className = 'btn-row';
        const { changeId, step, also } = asking;
        const all = makeButton('btn danger', t('reviewAlso'), () => back(changeId, step, also));
        all.id = 'btnReviewAlso';
        row.append(all, makeButton('btn', t('reviewNo'), () => { asking = null; draw(); }));
        box.appendChild(row);
        body.appendChild(box);
      }
      const list = document.createElement('ol');
      list.className = 'review-list';
      waiting.slice(0, 100).forEach(({ change, steps }) => {
        const row = document.createElement('li');
        row.dataset.change = change.id;
        row.innerHTML = `${words('b', change.summary)}<small>${t('by_' + change.source)}${change.plan ? ` · ${t('planWord')}` : ''}</small>`;
        const buttons = document.createElement('div');
        buttons.className = 'btn-row';
        const keep = makeButton('btn', `${icon('check')}${t('reviewKeep')}`, () => { keepChange(p.id, change.id); draw(); });
        keep.dataset.keep = '';
        const revert = makeButton('btn', `${icon('undo-2')}${t('reviewBack')}`, () => back(change.id, null, []));
        revert.dataset.back = '';
        buttons.append(keep, revert);
        if (change.atMs !== undefined) {
          const show = makeButton('btn', `${icon('play')}${t('reviewShow')}`, () => { closeModal(); playWithout([], Math.max(0, change.atMs - 1000), change.atMs + 4000); });
          show.dataset.show = '';
          buttons.appendChild(show);
        }
        row.appendChild(buttons);
        if (change.steps.length > 1) {
          const more = document.createElement('details');
          more.innerHTML = `<summary>${t('reviewSteps').replace('{n}', steps.length)}</summary>`;
          const inner = document.createElement('ul');
          steps.slice(0, 100).forEach((i) => {
            const item = document.createElement('li');
            item.innerHTML = words('span', change.steps[i].summary);
            const one = makeButton('btn ghost icon-only', icon('undo-2'), () => back(change.id, i, []));
            one.title = t('reviewBack');
            one.setAttribute('aria-label', `${t('reviewBack')}: ${change.steps[i].summary[lang]}`);
            item.appendChild(one);
            inner.appendChild(item);
          });
          more.appendChild(inner);
          more.open = openSteps.has(change.id);
          more.addEventListener('toggle', () => { if (more.open) openSteps.add(change.id); else openSteps.delete(change.id); });
          row.appendChild(more);
        }
        list.appendChild(row);
      });
      const all = makeButton('btn primary block', t('reviewKeepAll'), () => { waiting.forEach(({ change }) => keepChange(p.id, change.id)); draw(); });
      all.id = 'btnReviewAll';
      body.append(list, all);
    });
    const openSteps = new Set();
    draw();
  });
}
