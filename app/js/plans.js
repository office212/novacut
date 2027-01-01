/********************************************************************
 * PLANS: before an agent does something large, it says what in plain words, and the person approves it, asks for
 * something else, or says no. Small things it may do at once; everything ends up in the review (review.js).
 ********************************************************************/
const PLAN_STEPS_MAX = 60;
const SMALL_EDIT = { steps: 8, items: 12, removedShare: 0.1, removedMs: 30000 }; // together, since the person last had a say
const PLANNED_ALWAYS = new Set(['magicEdit', 'removeAsset', 'removeTranscript']);
const plans = new Map(); // plan id -> { id, projectId, title, about, steps: [{ text, operations, on, done, error, results }], status, note }
let openPlanId = null;   // the one that waits for the person
let unplanned = null;    // { projectId, steps, items, removedMs }: what an agent did without a plan
const planWaiters = new Set();

const planDecided = (plan) => plan.status !== 'waiting' && plan.status !== 'working';

/** Throws if an agent does more than a little without an approved plan. */
function checkSize(before, after, steps, planId) {
  if (planId) {
    const plan = plans.get(planId);
    if (!plan || plan.projectId !== after.id) fail('noPlan', 'there is no such plan for this project', 'אין תוכנית כזאת לפרויקט הזה', 'plan');
    if (plan.status !== 'approved' && plan.status !== 'working') fail('notApproved', 'this plan is not approved', 'התוכנית הזאת לא אושרה', 'plan');
    return;
  }
  const now = touchedItems(before, after);
  const was = unplanned && unplanned.projectId === after.id ? unplanned : { steps: 0, items: 0, removedMs: 0 };
  // A caption is one of many, and a transcript isn't seen: they count less than what stands alone.
  const items = now.items.filter(x => x.list !== 'textLayers').length + now.items.filter(x => x.list === 'textLayers').length / 3;
  const sum = { projectId: after.id, steps: was.steps + steps.length, items: was.items + items, removedMs: was.removedMs + now.removedMs };
  const most = Math.min(SMALL_EDIT.removedMs, Math.max(3000, mainEndMs(before) * SMALL_EDIT.removedShare));
  const always = steps.find(s => PLANNED_ALWAYS.has(s.operation));
  if (always || sum.steps > SMALL_EDIT.steps || sum.items > SMALL_EDIT.items || sum.removedMs > most) {
    fail('needsPlan', `this is a large edit${was.steps ? ', together with what was done just before' : ''}: say in a plan what you want to do (proposePlan), and wait until the person approves it`,
      'זו עריכה גדולה: צריך קודם להציע תוכנית, ולחכות שתאושר');
  }
  return () => { unplanned = sum; };
}

/** The person had a say: an agent may do small things again. */
function personSpoke() {
  unplanned = null;
}

/** Takes a plan from an agent and shows it. Steps with operations are tried on a copy first, so that what is approved can be done. */
function proposePlan(p, { title, about = '', steps }) {
  if (openPlanId) fail('planWaits', 'another plan still waits for the person', 'תוכנית אחרת עדיין מחכה לאישור');
  const plan = { id: uid(), projectId: p.id, title, about, status: 'waiting', note: '', at: Date.now(), beforeMs: mainEndMs(p), steps: steps.map(({ text, operations = [] }) => ({ text, operations, on: true, done: false })) };
  if (plan.steps.some(s => s.operations.length)) {
    const copy = JSON.parse(JSON.stringify(p));
    plan.steps.forEach((s, n) => {
      const was = mainEndMs(copy);
      const before = JSON.parse(JSON.stringify(copy));
      try {
        withIds(plan.id + n, (next) => s.operations.forEach((step, i) => { next(i); runWhole(copy, JSON.parse(JSON.stringify(step)), i, s.operations.length); }));
        checkRules(before, copy);
      } catch (e) {
        if (e instanceof OperationError) { e.message = `Step ${n + 1} of the plan, ${e.message}`; e.step = n; }
        throw e;
      }
      s.changesMs = mainEndMs(copy) - was;
    });
    plan.afterMs = mainEndMs(copy);
  }
  plans.set(plan.id, plan);
  openPlanId = plan.id;
  showPlan();
  return plan;
}

/** What an agent may know of a plan. */
function planForAgent(plan) {
  return {
    plan: plan.id, status: plan.status, ...(plan.note ? { note: plan.note } : {}),
    steps: plan.steps.map(({ text, on, done, error, results, operations }) => ({ text, approved: plan.status === 'rejected' || plan.status === 'changes' ? false : on, ...(operations.length ? { done } : {}), ...(error ? { error } : {}), ...(results ? { results } : {}) })),
    next: {
      waiting: 'The person has not answered yet.', working: 'The editor is doing the steps now.',
      approved: 'Approved. Steps with operations are done. For the others, do what the step says, with this plan given along. Leave out steps that are not approved.',
      rejected: 'The person said no. Do not do any of it.', changes: 'The person wants something else: read the note and propose another plan.'
    }[plan.status]
  };
}

/** Answers when the person has decided, or after waitMs with how it stands. */
function waitForPlan(plan, waitMs) {
  if (planDecided(plan) || !waitMs) return Promise.resolve(plan);
  return new Promise((resolve) => {
    const done = () => { planWaiters.delete(look); clearTimeout(timer); resolve(plan); };
    const look = () => { if (planDecided(plan)) done(); };
    const timer = setTimeout(done, waitMs);
    planWaiters.add(look);
  });
}

function decidePlan(plan, status, note = '') {
  plan.status = status;
  plan.note = note;
  if (openPlanId === plan.id) openPlanId = null;
  personSpoke();
  showPlanButton();
  planWaiters.forEach(look => look());
}

/** Does the approved steps that came with operations, each as a change of its own, slowly enough to be seen. */
async function carryOut(plan) {
  plan.status = 'working';
  const steps = plan.steps.filter(x => x.on && x.operations.length);
  for (const s of steps) {
    if (s !== steps[0]) await new Promise(resolve => setTimeout(resolve, 450));
    try {
      const done = performEdit(s.operations, { source: 'agent', projectId: plan.projectId, label: [s.text, s.text], plan: plan.id, seed: plan.id + plan.steps.indexOf(s) });
      s.done = true;
      s.results = done.results;
    } catch (e) {
      if (!(e instanceof OperationError)) throw e;
      s.error = e.message;
      s.reason = e.reason;
    }
  }
  decidePlan(plan, 'approved');
  return plan.steps.filter(s => s.error);
}

/********************************************************************
 * WHAT THE PERSON SEES
 ********************************************************************/
function showPlanButton() {
  const button = document.getElementById('btnPlan');
  const plan = openPlanId && plans.get(openPlanId);
  const here = plan && state.view === 'editor' && activeProject() && activeProject().id === plan.projectId;
  button.classList.toggle('hidden', !here);
  if (!here) return;
  button.innerHTML = `${icon('clipboard-list')}<span class="btn-label wide-only">${t('planBtn')}</span>`;
  button.setAttribute('aria-label', `${t('planBtn')}: ${plan.title}`);
  button.title = plan.title;
}

/** Opens the plan, unless the person is in the middle of something. Then a button waits in the top bar. */
function showPlan() {
  showPlanButton();
  const busy = exportInProgress || !document.getElementById('modalBackdrop').classList.contains('hidden') || state.playing || voiceRecording || !!typingIn('body');
  if (busy) { if (!exportInProgress) showToast(t('planCame')); return; }
  openPlanModal();
}

function openPlanModal() {
  const plan = openPlanId && plans.get(openPlanId);
  if (!plan) return;
  openModal(t('planTitle'), (body) => {
    let note = '';
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      const title = document.createElement('h3');
      title.className = 'plan-title';
      title.dir = 'auto';
      title.textContent = plan.title;
      body.appendChild(title);
      if (plan.about) hint(body, '').textContent = plan.about;
      const list = document.createElement('ol');
      list.className = 'plan-steps';
      plan.steps.forEach((s, i) => {
        const row = document.createElement('li');
        const seconds = s.changesMs ? ` <bdi dir="ltr" class="mono">${s.changesMs < 0 ? '−' : '+'}${fmtTimeShort(Math.abs(s.changesMs))}</bdi>` : '';
        row.innerHTML = `<label><input type="checkbox" id="planStep${i}" ${s.on ? 'checked' : ''} /><span dir="auto">${esc(s.text)}</span>${seconds}</label>`;
        row.querySelector('input').addEventListener('change', (e) => { s.on = e.target.checked; draw(); });
        list.appendChild(row);
      });
      body.appendChild(list);
      if (plan.afterMs !== undefined && plan.steps.every(s => s.on)) hint(body, t('beatTotal').replace('{was}', `\u2066${fmtTimeShort(plan.beforeMs)}\u2069`).replace('{now}', `\u2066${fmtTimeShort(plan.afterMs)}\u2069`));
      hint(body, t(plan.steps.every(s => s.operations.length) ? 'planHint' : 'planHintLater'));
      const some = plan.steps.some(s => s.on);
      const yes = makeButton('btn primary block large', `${icon('check')}<span>${t(plan.steps.every(s => s.on) ? 'planYes' : 'planYesSome')}</span>`, async () => {
        openPlanId = null;
        closeModal();
        const problems = await carryOut(plan);
        if (problems.length) showToast(problems[0].reason[state.lang === 'he' ? 'he' : 'en']); else showToast(t('planApproved'));
      });
      yes.id = 'btnPlanYes';
      yes.disabled = !some;
      const field = document.createElement('textarea');
      Object.assign(field, { id: 'planNote', className: 'input', rows: 2, maxLength: 2000, value: note, placeholder: t('planNote'), dir: 'auto' });
      field.setAttribute('aria-label', t('planNote'));
      field.addEventListener('input', () => { note = field.value; other.disabled = !note.trim(); });
      const other = makeButton('btn', t('planOther'), () => { decidePlan(plan, 'changes', note.trim()); closeModal(); });
      other.id = 'btnPlanOther';
      other.disabled = !note.trim();
      const no = makeButton('btn danger', t('planNo'), () => { decidePlan(plan, 'rejected'); closeModal(); });
      no.id = 'btnPlanNo';
      const row = document.createElement('div');
      row.className = 'btn-row';
      row.append(other, no);
      body.append(yes, field, row);
    });
    draw();
  });
}
