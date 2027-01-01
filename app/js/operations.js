/********************************************************************
 * OPERATIONS: the only way to change a project.
 *
 * Every edit is an operation with a name, arguments that are checked, and a summary people can read.
 * The buttons, sliders and drags of the editor call them, and so does an agent (see agent-api.js), so
 * both can do the same things and both are undone the same way. What each operation does is in edit-ops.js.
 *
 * Operations run in steps. One call is one undo step, however many operations it has, and either all
 * of them happen or none does.
 ********************************************************************/
const OPERATIONS = new Map();      // name -> { name, about, args, run }
const UNDO_STEPS = 40;
const UNDO_MAX_CHARS = 60e6; // of all steps together
const CHANGES_KEPT = 200;          // changes remembered for each project
const CHANGES_MAX_CHARS = 200000;  // and how much of the browser's storage they may take
const CHANGES_KEY = 'novacut_changes_';
const EDIT_SOURCES = ['user', 'agent', 'automatic'];
const ITEM_LISTS = ['clips', 'textLayers', 'shapes', 'audioTracks'];
const editListeners = new Set();   // called with { projectId, change } after every change, undo and redo
const changeLogs = new Map();      // project id -> its changes, oldest first

/** Why an operation could not be done. `reason` is for people: { en, he }. The message also names the operation. */
class OperationError extends Error {
  constructor(code, en, he, argument) {
    super(en);
    this.name = 'OperationError';
    this.code = code;
    this.reason = { en, he };
    this.argument = argument || null;
    this.operation = null;
    this.step = null; // its place among the operations that were sent together, from 0
  }

  /** Says where it happened, once. */
  at(operation, step, count) {
    if (this.operation) return this;
    this.operation = operation;
    this.step = step;
    this.message = `${count > 1 ? `Step ${step + 1} of ${count}, ` : ''}${operation}: ${this.reason.en}`;
    return this;
  }
}

function fail(code, en, he, argument) {
  throw new OperationError(code, en, he, argument);
}

/**
 * Adds an operation.
 * about: what it does, for an agent that has to choose one.
 * args: { name: schema }, in JSON Schema. Those without `optional` are needed.
 * run(p, args, call): changes the project and returns { say: [English, Hebrew], result, select, seekMs }.
 *   call(name, args) runs another operation as a part of this one and returns its result.
 * byPerson: only the person does it, and no agent.
 */
function defineOperation(name, { about, args = {}, byPerson = false, run }) {
  OPERATIONS.set(name, { name, about, args, byPerson, run });
}

/********************************************************************
 * CHECKING ARGUMENTS
 ********************************************************************/
const ARGUMENT_TYPES = {
  string: [(v) => typeof v === 'string', 'text', 'טקסט'],
  number: [(v) => typeof v === 'number' && isFinite(v), 'a number', 'מספר'],
  integer: [(v) => Number.isSafeInteger(v), 'a whole number', 'מספר שלם'],
  boolean: [(v) => typeof v === 'boolean', 'true or false', 'true או false'],
  array: [Array.isArray, 'a list', 'רשימה'],
  object: [(v) => !!v && typeof v === 'object' && !Array.isArray(v), 'an object', 'אובייקט']
};

function checkValue(schema, value, path) {
  const bad = (en, he) => fail('badArgument', `"${path}" ${en}`, `"${path}" ${he}`, path);
  const [fits, en, he] = ARGUMENT_TYPES[schema.type];
  if (!fits(value)) bad(`must be ${en}`, `צריך להיות ${he}`);
  if (schema.enum && !schema.enum.includes(value)) bad(`must be one of: ${schema.enum.join(', ')}`, `צריך להיות אחד מאלה: ${schema.enum.join(', ')}`);
  if (value < schema.minimum || value > schema.maximum) {
    bad(`must be from ${schema.minimum} to ${schema.maximum}, not ${value}`, `צריך להיות בין ${schema.minimum} ל־${schema.maximum}, ולא ${value}`);
  }
  if (value.length < schema.minLength) bad('must not be empty', 'לא יכול להיות ריק');
  if (value.length > schema.maxLength) bad(`can have up to ${schema.maxLength} characters`, `יכול להכיל עד ${schema.maxLength} תווים`);
  if (schema.pattern && !new RegExp(schema.pattern, 'i').test(value)) bad(`must be ${schema.title}`, `צריך להיות ${schema.titleHe}`);
  if (schema.type === 'array') {
    if (value.length < schema.minItems || value.length > schema.maxItems) {
      bad(`must have from ${schema.minItems} to ${schema.maxItems} items`, `צריך לכלול בין ${schema.minItems} ל־${schema.maxItems} פריטים`);
    }
    value.forEach((v, i) => checkValue(schema.items, v, `${path}[${i}]`));
  }
  if (schema.type === 'object' && !schema.anything) checkFields(schema.properties, value, path + '.');
}

function checkFields(fields, values, prefix = '') {
  Object.keys(values).forEach((key) => {
    if (!Object.hasOwn(fields, key)) fail('unknownArgument', `there is no argument "${prefix}${key}"`, `אין ארגומנט בשם "${prefix}${key}"`, prefix + key);
  });
  Object.keys(fields).forEach((key) => {
    if (values[key] !== undefined) checkValue(fields[key], values[key], prefix + key);
    else if (!fields[key].optional) fail('missingArgument', `"${prefix}${key}" is missing`, `חסר "${prefix}${key}"`, prefix + key);
  });
}

/** The arguments of an operation as one JSON Schema, which is how agents are told about tools. */
function inputSchema(op) {
  const clean = ({ optional, title, titleHe, anything, ...schema }) => {
    if (anything) return { type: 'object', description: schema.description };
    if (schema.items) schema.items = clean(schema.items);
    if (schema.properties) Object.assign(schema, objectSchema(schema.properties));
    return schema;
  };
  const objectSchema = (fields) => ({
    type: 'object',
    properties: Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, clean(schema)])),
    required: Object.keys(fields).filter(key => !fields[key].optional),
    additionalProperties: false
  });
  return objectSchema(op.args);
}

/********************************************************************
 * DOING THEM
 ********************************************************************/
/**
 * Ids that are made inside come from `seed`, and for each step from its number: doing the same again gives the same ids.
 * run(next) calls next(i) before step i.
 */
function withIds(seed, run) {
  const outer = idMaker;
  try {
    return run((i) => { let n = 0; idMaker = () => `id_${seed}_${i}_${n++}`; });
  } finally {
    idMaker = outer;
  }
}

/** Runs one operation on a project, and lets the captions follow what it did to what is said (see caption-words.js). */
function runWhole(p, step, i, count) {
  const before = beforeStep(p);
  const done = runStep(p, step, i, count);
  afterStep(p, before);
  keepBrandTogether(p);
  return done;
}

/** Runs one operation on a project, without undo or saving. */
function runStep(p, { operation, args = {} }, step, count) {
  const op = OPERATIONS.get(operation);
  try {
    if (!op) fail('unknownOperation', 'there is no operation with this name', 'אין פעולה בשם הזה');
    if (!ARGUMENT_TYPES.object[0](args)) fail('badArgument', 'the arguments must be an object', 'הארגומנטים צריכים להיות אובייקט');
    checkFields(op.args, args);
    return op.run(p, args, (name, more) => runStep(p, { operation: name, args: more }, step, count).result);
  } catch (e) {
    if (e instanceof OperationError) throw e.at(operation, step, count);
    console.error('NovaCut: operation failed', operation, e);
    throw new OperationError('internal', 'something went wrong, nothing was changed', 'משהו השתבש, ושום דבר לא השתנה').at(operation, step, count);
  }
}

/**
 * Puts a project back as it was in `before`. Objects that are still there stay the same objects, so a
 * panel or a drag that holds one goes on with it.
 */
function restoreProject(p, before) {
  const put = (live, was) => {
    Object.keys(live).forEach((key) => { if (!(key in was)) delete live[key]; });
    return Object.assign(live, was);
  };
  ITEM_LISTS.forEach((list) => {
    const live = new Map((p[list] || []).map(item => [item.id, item]));
    before[list] = (before[list] || []).map((was) => {
      const item = live.get(was.id);
      live.delete(was.id);
      return item ? put(item, was) : was;
    });
  });
  put(p, before);
}

/**
 * A drag or a turn of a slider: the same operation many times, which is one undo step and one change in
 * the log. Each time it starts from how the project was when the drag began, so nothing adds up on the way.
 */
let gesture = null; // { token, project, before, work, change, saved }

/** Ends the drag or slider that is going on, if there is one. */
function endGesture() {
  if (!gesture) return;
  const { project, before, change, saved } = gesture;
  gesture = null;
  const last = state.undoStack[state.undoStack.length - 1];
  if (last && last.change === change.id && JSON.stringify(project) === before) { // it went back to where it began
    state.undoStack.pop();
    changeLogs.set(project.id, changesOf(project.id).filter(c => c !== change));
    const review = reviews.get(project.id);
    if (review) review.entries = review.entries.filter(x => x.id !== change.id);
    showUndo();
  }
  if (!saved) saveProjects();
  saveChanges(project.id);
  editListeners.forEach(tell => tell({ projectId: project.id, change }));
}

/**
 * Does one or more operations as one undo step: all of them, or none if one can't be done. Then it throws
 * an OperationError that says which one and why.
 * steps: [{ operation, args }]
 * opts: { source: 'user' (the default), 'agent' or 'automatic'; label: [English, Hebrew], a name for several
 *   steps; gesture: an object that is the same for all of a drag; save: false to save only when it ends;
 *   projectId: a project that isn't open; plan: the plan of an agent that this belongs to, see plans.js; note: the note it is done for, see notes.js; seed: for the ids }
 * Returns { changed, change, results, saved }. `saved` is false when the browser has no room left for it.
 */
function performEdit(steps, { source = 'user', label = null, gesture: token = null, save = true, projectId = null, plan = null, note = null, seed = null } = {}) {
  const p = projectId ? state.projects.find(x => x.id === projectId) : activeProject();
  if (!p) fail('noProject', 'there is no such project', 'אין פרויקט כזה');
  if (!Array.isArray(steps) || !steps.length) fail('noSteps', 'there is nothing to do', 'אין מה לעשות');
  if (!EDIT_SOURCES.includes(source)) fail('badSource', `the source must be one of: ${EDIT_SOURCES.join(', ')}`, 'מקור לא מוכר');
  // An export reads the project while it runs: a change now would show from the middle of the video on.
  if (exportInProgress) fail('exporting', 'a video is being exported. Try again when it is done', 'מתבצע ייצוא של וידאו. נסו שוב כשיסתיים');

  if (source === 'agent') steps.forEach((step) => { if (step && OPERATIONS.has(step.operation) && OPERATIONS.get(step.operation).byPerson) fail('byPerson', `"${step.operation}" is for the person to do`, 'את זה עושה רק האדם'); });

  const goesOn = !!(gesture && token && gesture.token === token && gesture.project === p);
  if (!goesOn) endGesture();
  const before = goesOn ? gesture.before : JSON.stringify(p);
  if (goesOn) restoreProject(p, JSON.parse(before));
  const work = goesOn ? gesture.work : { steps: [], seed: seed || uid().slice(3) };
  const perform = (list) => withIds(work.seed, (next) => list.map((step, i) => { next(i); return runWhole(p, step || {}, i, list.length); }));
  let done;
  let small = null;
  try {
    done = perform(steps);
    if (source !== 'user') {
      const was = JSON.parse(before);
      checkRules(was, p);
      if (source === 'agent') small = checkSize(was, p, steps, plan);
      if (note) checkNote(was, p, note);
    }
  } catch (e) {
    restoreProject(p, JSON.parse(before));
    if (goesOn) perform(work.steps); // back to where the drag was
    throw e;
  }
  const results = done.map(d => d.result || {});
  if (!token && JSON.stringify(p) === before) return { changed: false, change: null, results, saved: true };

  let lookAt = null; // what an agent just touched
  const change = goesOn ? gesture.change : { id: uid(), at: Date.now(), source, ...(plan ? { plan } : {}) };
  if (small) small();
  if (note) change.note = note;
  if (source === 'user') personSpoke();
  change.steps = steps.map((step, i) => ({ operation: step.operation, summary: { en: done[i].say[0], he: done[i].say[1] } }));
  change.summary = label ? { en: label[0], he: label[1] } : summarizeSteps(change.steps);
  work.steps = JSON.parse(JSON.stringify(steps.map(({ operation, args = {} }) => ({ operation, args }))));
  if (source !== 'user') {
    const { items, atMs } = touchedItems(JSON.parse(before), p);
    if (atMs !== undefined) change.atMs = atMs;
    if (source === 'agent' && p === activeProject()) lookAt = { ids: new Set(items.map(x => x.id)), atMs };
  }
  if (!goesOn) {
    changesOf(p.id).push(change);
    // Undo belongs to the project that is open.
    if (p === activeProject()) {
      state.undoStack.push({ json: before, change: change.id, work });
      state.redoStack = [];
      trimUndo();
      showUndo();
    }
    noteForReview(p, before, change, work);
  }
  if (token) gesture = { token, project: p, before, work, change, saved: save };
  const saved = !save || saveProjects();
  if (!token) saveChanges(p.id);

  if (p === activeProject()) {
    // An agent doesn't take the panel away from someone who is typing in it.
    if (source !== 'agent' || !typingIn('.area-inspector')) done.forEach(({ select, seekMs }) => {
      if (select) [state.selectedType, state.selectedId] = select;
      if (seekMs !== undefined) state.timeMs = seekMs;
    });
    if (lookAt) followAgent(lookAt);
    showEdit(source, !!token);
  }
  if (!token) editListeners.forEach(tell => tell({ projectId: p.id, change }));
  return { changed: true, change, results, saved };
}

/** Puts a project that was built again without some changes (`takesOut`) in the place of the one there is. It is a change like any other. */
function rebuildProject(p, made, change, takesOut) {
  const before = JSON.stringify(p);
  restoreProject(p, made);
  if (p === activeProject()) {
    state.undoStack.push({ json: before, change: change.id });
    state.redoStack = [];
    trimUndo();
  }
  changesOf(p.id).push(change);
  noteForReview(p, before, change, { steps: [], seed: change.id }, takesOut);
  saveProjects();
  saveChanges(p.id);
  if (p === activeProject()) { showEdit('user', false); renderShelf(); }
  editListeners.forEach(tell => tell({ projectId: p.id, change }));
}

/**
 * What is different between two states of a project: { items: [{ id, list, what: 'added' | 'changed' | 'removed', startMs, endMs }], removedMs, atMs }.
 * Something that only moved in time isn't counted, because a cut moves everything after it.
 */
function touchedItems(before, after) {
  const items = [];
  const rest = ({ startMs, ...x }) => JSON.stringify(x);
  const place = (x) => ({ startMs: x.startMs || 0, endMs: (x.startMs || 0) + (x.durationMs || 0) });
  ITEM_LISTS.forEach((list) => {
    const was = new Map((before[list] || []).map(x => [x.id, x]));
    (after[list] || []).forEach((x) => {
      const old = was.get(x.id);
      was.delete(x.id);
      if (!old) items.push({ id: x.id, list, what: 'added', ...place(x) });
      else if (rest(old) !== rest(x)) items.push({ id: x.id, list, what: 'changed', ...place(x) });
    });
    was.forEach(x => items.push({ id: x.id, list, what: 'removed', ...place(x) }));
  });
  const starts = items.map(x => x.startMs);
  return { items, removedMs: Math.max(0, mainEndMs(before) - mainEndMs(after)), atMs: starts.length ? starts.reduce((a, b) => Math.min(a, b)) : undefined };
}

/** The text field inside `root` that someone is typing in, or null. */
function typingIn(root) {
  const el = document.activeElement;
  return el && el.matches(`${root} textarea, ${root} input[type="text"]`) ? el : null;
}

function summarizeSteps(steps) {
  const [first] = steps;
  const more = steps.length - 1;
  if (!more) return first.summary;
  return {
    en: `${first.summary.en}, and ${more} more ${more === 1 ? 'change' : 'changes'}`,
    he: `${first.summary.he}, ועוד ${more === 1 ? 'שינוי אחד' : `${more} שינויים`}`
  };
}

/** Draws the editor again after an edit. */
function showEdit(source, midGesture) {
  if (state.view !== 'editor') {
    if (source === 'agent') renderHomeProjects();
  } else if (midGesture) { // the panel stays as it is: building it again would take the slider away
    renderPreviewFrame();
    renderTimeline();
  } else {
    refreshEditorUI();
    if (source === 'agent') renderShelf();
  }
}

/** One edit from the editor's own controls. If it can't be done, a message says why, and the result is null. */
function edit(operation, args, opts) {
  return editTogether([{ operation, args }], opts);
}

/** The same for several operations that are one edit. */
function editTogether(steps, opts) {
  try {
    return performEdit(steps, opts);
  } catch (e) {
    if (!(e instanceof OperationError)) throw e;
    showToast(e.reason[state.lang === 'he' ? 'he' : 'en']);
    return null;
  }
}

/********************************************************************
 * UNDO AND REDO
 ********************************************************************/
/** Undo and redo are dim while there is nothing to bring back. */
function showUndo() {
  document.getElementById('btnUndo').setAttribute('aria-disabled', String(!state.undoStack.length));
  document.getElementById('btnRedo').setAttribute('aria-disabled', String(!state.redoStack.length));
}

/** A project with hours of transcript is big: fewer steps back are kept then, so that they don't fill the memory. */
function trimUndo() {
  let size = state.undoStack.reduce((sum, step) => sum + step.json.length, 0);
  while (state.undoStack.length > UNDO_STEPS || (size > UNDO_MAX_CHARS && state.undoStack.length > 5)) size -= state.undoStack.shift().json.length;
}

/** Forgets what could be undone: another project is opened, or this one is gone. */
function clearUndo() {
  endGesture();
  state.undoStack = [];
  state.redoStack = [];
}

/** Takes the last step from one stack, and puts how the project is now on the other. Returns its change, or null. */
function stepBack(from, to, undone) {
  endGesture();
  if (exportInProgress || !from.length) return null;
  const p = activeProject();
  const step = from.pop();
  const was = JSON.parse(step.json);
  if (!p || was.id !== p.id) {
    clearUndo();
    return null;
  }
  to.push({ json: JSON.stringify(p), change: step.change, work: step.work });
  restoreProject(p, was);
  saveProjects();
  const change = changesOf(p.id).find(c => c.id === step.change) || { id: step.change };
  change.undone = undone;
  saveChanges(p.id);
  noteUndone(p, undone ? step : { ...step, json: to[to.length - 1].json }, undone);
  if (state.view === 'editor') {
    refreshEditorUI();
    renderShelf();
  }
  editListeners.forEach(tell => tell({ projectId: p.id, change }));
  return change;
}

function undo() {
  const change = stepBack(state.undoStack, state.redoStack, true);
  showToast(t(change ? 'undone' : 'nothingToUndo'));
  return change;
}

function redo() {
  const change = stepBack(state.redoStack, state.undoStack, false);
  showToast(t(change ? 'redone' : 'nothingToRedo'));
  return change;
}

/********************************************************************
 * THE CHANGE LOG: what was done to a project, when, and by whom
 ********************************************************************/
/**
 * The changes of a project, oldest first: { id, at, source, summary, steps, undone }. They are kept beside
 * the project and not in it, so undo doesn't undo the log, and a backup holds only the work itself.
 */
function changesOf(projectId) {
  if (!changeLogs.has(projectId)) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CHANGES_KEY + projectId)); } catch (e) {}
    const text = (s) => !!s && typeof s.en === 'string' && typeof s.he === 'string';
    changeLogs.set(projectId, (Array.isArray(saved) ? saved : []).filter(c => c && typeof c.id === 'string' && isFinite(c.at)
      && EDIT_SOURCES.includes(c.source) && text(c.summary) && Array.isArray(c.steps) && c.steps.every(s => s && text(s.summary))));
  }
  return changeLogs.get(projectId);
}

function saveChanges(projectId) {
  const log = changesOf(projectId);
  log.splice(0, log.length - CHANGES_KEPT);
  let json = JSON.stringify(log);
  while (json.length > CHANGES_MAX_CHARS && log.length > 1) {
    log.splice(0, Math.ceil(log.length / 4));
    json = JSON.stringify(log);
  }
  // When the storage is full, the projects matter more than the list of what was done to them.
  try { localStorage.setItem(CHANGES_KEY + projectId, json); } catch (e) { console.warn('NovaCut: the change log was not saved', e); }
}

function forgetChanges(projectId) {
  forgetReview(projectId);
  changeLogs.delete(projectId);
  try { localStorage.removeItem(CHANGES_KEY + projectId); } catch (e) {}
}

/**
 * Several steps of which each depends on the one before: they are tried on a copy, and then done for real as one change.
 * do() answers whether a step could be done: what a standing rule forbids is left out, and listed in `skipped`.
 */
function draftEdit(p) {
  const seed = uid().slice(3);
  const steps = [];
  const skipped = [];
  let now = JSON.parse(JSON.stringify(p));
  return {
    get project() { return now; },
    steps, skipped,
    do(operation, args) {
      const next = JSON.parse(JSON.stringify(now));
      const step = { operation, args: JSON.parse(JSON.stringify(args)) };
      try {
        withIds(seed, (begin) => { begin(steps.length); runWhole(next, JSON.parse(JSON.stringify(step)), steps.length, steps.length + 1); });
        checkRules(now, next);
      } catch (e) {
        if (!(e instanceof OperationError)) throw e;
        skipped.push({ operation, code: e.code, reason: e.reason });
        return false;
      }
      now = next;
      steps.push(step);
      return true;
    },
    /** Does all of it in the project, and returns the change. Null if there is nothing to do, or it can't be done. */
    commit(label) {
      const done = steps.length ? editTogether(steps, { source: 'automatic', projectId: p.id, seed, label }) : null;
      return done && done.change;
    }
  };
}

/** Puts a new project in the list. Returns it, or null when there is no room for it. */
function addProject(raw) {
  const p = normalizeProject(raw);
  state.projects.unshift(p);
  if (saveProjects()) return p;
  state.projects.splice(state.projects.indexOf(p), 1);
  saveProjects();
  return null;
}
