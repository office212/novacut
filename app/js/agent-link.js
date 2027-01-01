/********************************************************************
 * THE LINK TO AN AGENT: a program on this computer (mcp/novacut-mcp.mjs) that an AI agent runs, and that calls the tools
 * in agent-tools.js. This page asks it what to do and sends back the answers, over 127.0.0.1 only.
 *
 * The program gives a link that ends in #agent=PORT.KEY. Opening it, or pasting it in the settings, asks the person
 * first. What the agent reads goes to whoever runs it, so the dialog says that, and pictures need a permission of their own.
 ********************************************************************/
const AGENT_LINK_KEY = 'novacut_agent';         // { port, key, pictures, follow }: kept until the person disconnects
const AGENT_ACTIVE_KEY = 'novacut_agent_now';   // in this tab only: connect again after the page is loaded again
const AGENT_CODE = /^(?:.*#agent=)?(\d{4,5})\.([\w-]{20,64})$/;

let agentLink = null;  // { port, key, status: 'connecting' | 'on' | 'lost', name, doing, stop }

function agentSettings() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(AGENT_LINK_KEY)); } catch (e) {}
  const ok = saved && Number.isInteger(saved.port) && typeof saved.key === 'string' && AGENT_CODE.test(`${saved.port}.${saved.key}`);
  return { ...(ok ? { port: saved.port, key: saved.key } : {}), pictures: !!(saved && saved.pictures), follow: !(saved && saved.follow === false) };
}

function keepAgentSettings(changes) {
  try { localStorage.setItem(AGENT_LINK_KEY, JSON.stringify({ ...agentSettings(), ...changes })); } catch (e) {}
}

const agentMaySee = () => !!agentLink && agentSettings().pictures;

function readAgentCode(text) {
  const found = AGENT_CODE.exec(String(text || '').trim());
  return found && Number(found[1]) >= 1024 && Number(found[1]) <= 65535 ? { port: Number(found[1]), key: found[2] } : null;
}

const agentUrl = (link, path) => `http://127.0.0.1:${link.port}${path}`;

/** Asks the program at that port to prove that it has the key, before the key is sent to it. */
async function provesItself(link, signal) {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const { proof } = await (await fetch(agentUrl(link, `/hello?nonce=${nonce}`), { signal, cache: 'no-store' })).json();
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(link.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const wanted = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(nonce)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return proof === wanted;
}

async function askAgent(link, path, body, signal) {
  const answer = await fetch(agentUrl(link, path), { method: 'POST', cache: 'no-store', signal, headers: { Authorization: `Bearer ${link.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!answer.ok) throw Object.assign(new Error(`agent: ${answer.status}`), { status: answer.status });
  return answer.json();
}

/** Puts a finished video in the folder of the program, if the agent may see pictures. Answers with its place, or null. */
async function saveForAgent(blob, fileName) {
  if (!agentMaySee() || agentLink.status !== 'on') return null;
  const answer = await fetch(agentUrl(agentLink, `/page/file?name=${encodeURIComponent(fileName)}`), { method: 'POST', headers: { Authorization: `Bearer ${agentLink.key}`, 'Content-Type': 'application/octet-stream' }, body: blob });
  return answer.ok ? (await answer.json()).path : null;
}

async function doForAgent(link, call, signal) {
  if (agentLink !== link) return;
  link.tasks++;
  link.doing = AGENT_TOOLS[call.tool] && AGENT_TOOLS[call.tool].reads ? 'reads' : 'edits';
  showAgentLink();
  const result = await callAgentTool(call.tool, call.args);
  await askAgent(link, '/page/answer', { id: call.id, result }, signal).catch(() => {});
  setTimeout(() => { if (--link.tasks || agentLink !== link) return; link.doing = ''; showAgentLink(); }, 1200);
}

/** Connects, and stays connected until disconnectAgent(): asks for the next calls, does them one after the other, and answers. */
async function connectAgent(port, key) {
  if (agentLink) disconnectAgent();
  const stop = new AbortController();
  const link = { port, key, status: 'connecting', name: '', doing: '', stop: () => stop.abort(), tab: uid(), work: Promise.resolve(), tasks: 0 };
  agentLink = link;
  keepAgentSettings({ port, key });
  try { sessionStorage.setItem(AGENT_ACTIVE_KEY, '1'); } catch (e) {}
  showAgentLink();
  let trusted = false;
  let misses = 0;
  while (agentLink === link) {
    try {
      if (!trusted) {
        trusted = await provesItself(link, stop.signal);
        if (!trusted) { endAgentLink(link, 'agentWrongKey'); return; }
      }
      const { calls = [], name = '', taken } = await askAgent(link, '/page/next', { tab: link.tab }, stop.signal);
      if (agentLink !== link) return;
      if (taken) { endAgentLink(link, 'agentOtherTab'); return; }
      misses = 0;
      if (link.status !== 'on' || link.name !== name) { link.status = 'on'; link.name = name; showAgentLink(); }
      // They are done one after the other, while the next question is already open: that is how the program knows that we are here.
      calls.forEach((call) => {
        if (['planStatus', 'exportStatus', 'notes'].includes(call.tool)) doForAgent(link, call, stop.signal); // these wait for the person
        else link.work = link.work.then(() => doForAgent(link, call, stop.signal));
      });
    } catch (e) {
      if (agentLink !== link) return;
      if (e.status === 401) { endAgentLink(link, 'agentWrongKey'); return; }
      trusted = false; // another program may have the port by now
      misses++;
      if (link.status !== 'lost') { link.status = 'lost'; showAgentLink(); }
      await new Promise(resolve => setTimeout(resolve, Math.min(15000, 1000 * misses)));
    }
  }
}

function endAgentLink(link, why) {
  if (agentLink !== link) return;
  disconnectAgent();
  showToast(t(why));
}

function disconnectAgent() {
  const link = agentLink;
  if (!link) return;
  agentLink = null;
  link.stop();
  try { sessionStorage.removeItem(AGENT_ACTIVE_KEY); } catch (e) {}
  showAgentLink();
}

/** At the start of the page: a link of the program in the address, or a page that was connected and is loaded again. */
function startAgentLink() {
  const follow = () => {
    const code = location.hash.startsWith('#agent=') && readAgentCode(location.hash);
    if (!code) return false;
    history.replaceState(null, '', location.pathname + location.search); // the key doesn't stay in the address and the history
    openAgentModal(code);
    return true;
  };
  window.addEventListener('hashchange', follow);
  if (follow()) return;
  const { port, key } = agentSettings();
  let active = false;
  try { active = sessionStorage.getItem(AGENT_ACTIVE_KEY) === '1'; } catch (e) {}
  if (active && port) connectAgent(port, key);
}

/********************************************************************
 * WHAT THE PERSON SEES
 ********************************************************************/
function showAgentLink() {
  const button = document.getElementById('btnAgent');
  button.classList.toggle('hidden', !agentLink);
  if (agentLink) {
    const says = t({ connecting: 'agentConnecting', lost: 'agentLost', on: { reads: 'agentReads', edits: 'agentEdits' }[agentLink.doing] || 'agentOn' }[agentLink.status]);
    button.dataset.status = agentLink.status;
    button.classList.toggle('busy', !!agentLink.doing);
    button.innerHTML = `${icon('bot')}<span class="btn-label wide-only">${says}</span><i class="dot"></i>`;
    button.title = says;
    button.setAttribute('aria-label', says);
  }
  if (agentModalDraw) agentModalDraw();
}

let agentModalDraw = null; // while the dialog is open

/** The connection: asks before the first one (`code`, from a link), and shows how it stands after that. */
function openAgentModal(code = null) {
  openModal(t('agentTitle'), (body) => {
    modalClosed = () => { agentModalDraw = null; };
    const switches = (box) => {
      const { pictures, follow } = agentSettings();
      const see = makeSwitch('image', t('agentPictures'), pictures, () => { keepAgentSettings({ pictures: !pictures }); draw(); });
      see.id = 'agentPictures';
      const go = makeSwitch('eye', t('agentFollow'), follow, () => { keepAgentSettings({ follow: !follow }); draw(); });
      go.id = 'agentFollow';
      box.append(see, go);
    };
    const draw = () => keepFocus(body, () => {
      body.innerHTML = '';
      if (agentLink) {
        const status = document.createElement('p');
        status.className = 'agent-status';
        status.setAttribute('role', 'status');
        status.innerHTML = `${icon('bot')}<span>${t({ connecting: 'agentConnecting', lost: 'agentLost', on: 'agentOn' }[agentLink.status])}${agentLink.name ? ` · <bdi>${esc(agentLink.name)}</bdi>` : ''}</span>`;
        body.appendChild(status);
        hint(body, t(agentLink.status === 'lost' ? 'agentLostHint' : 'agentOnHint'));
        switches(body);
        const end = makeButton('btn danger block', t('agentDisconnect'), () => { disconnectAgent(); });
        end.id = 'btnAgentOff';
        body.appendChild(end);
        return;
      }
      if (code) {
        hint(body, t('agentAsk'));
        hint(body, t('agentPrivacy'));
        switches(body);
        const yes = makeButton('btn primary block large', t('agentConnect'), () => { const { port, key } = code; code = null; connectAgent(port, key); });
        yes.id = 'btnAgentOn';
        body.append(yes, makeButton('btn block', t('agentNo'), closeModal));
        return;
      }
      hint(body, t('agentIntro'));
      const how = document.createElement('p');
      how.innerHTML = `<a class="text-accent underline" href="https://github.com/office212/novacut#work-with-an-ai-agent-mcp" target="_blank" rel="noopener">${t('agentHow')}</a>`;
      body.appendChild(how);
      const form = document.createElement('form');
      form.className = 'grid gap-4';
      const saved = agentSettings();
      const field = addField(form, 'agentCode', t('agentCode'), saved.port ? `${saved.port}.${saved.key}` : '');
      field.dir = 'ltr';
      field.autocomplete = 'off';
      field.spellcheck = false;
      const next = makeButton('btn primary block', t('agentNext'), () => {});
      next.id = 'btnAgentCode';
      next.type = 'submit';
      form.appendChild(next);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        code = readAgentCode(field.value);
        if (code) draw(); else showToast(t('agentBadCode'));
      });
      body.appendChild(form);
    });
    agentModalDraw = draw;
    draw();
  });
}
