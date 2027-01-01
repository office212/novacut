/********************************************************************
 * STANDING RULES: what holds in every edit by an agent or an automatic tool.
 *
 * Some the editor can check itself: an edit that breaks one is not done, and the answer says which. Others are
 * written in one's own words: an agent gets them with the project, and reads them. They don't bind the person.
 ********************************************************************/
const RULES_KEY = 'novacut_rules';
const OWN_RULES_MAX = 50;

/** Each: broken(before, after) is true when the edit breaks it. What was so before the edit isn't its fault. */
const CHECKED_RULES = {
  sfxOnce: {
    en: 'The same sound effect never comes twice', broken(before, after) {
      const count = (p) => (p.audioTracks || []).filter(a => a.type === 'sfx').reduce((m, a) => m.set(a.sfx, (m.get(a.sfx) || 0) + 1), new Map());
      const was = count(before);
      return [...count(after)].some(([sfx, n]) => n > Math.max(1, was.get(sfx) || 0));
    }
  },
  noMusicUnderSpeech: { en: 'No music while someone speaks', broken: (before, after) => musicUnderSpeechMs(after) > musicUnderSpeechMs(before) + 100 },
  hebrewCaptions: {
    en: 'Captions are always in Hebrew too', broken(before, after) {
      const without = (p) => captionsOf(p).length > 0 && !captionLanguages(p).some(x => x.language === 'he');
      return without(after) && !without(before);
    }
  },
  keepWords: {
    en: 'No word is cut out, only pauses and hesitations', broken(before, after) {
      const words = spokenWords(before);
      const fillers = new Set();
      findFillers(before, { words }).filter(f => f.sure).forEach((f) => { for (let i = f.from; i <= f.to; i++) fillers.add(i); });
      const left = new Set(spokenWords(after).map(w => `${w.mediaKey}/${w.index}`));
      return words.some((w, i) => !w.hesitation && !fillers.has(i) && !left.has(`${w.mediaKey}/${w.index}`));
    }
  },
  noZooms: {
    en: 'No zooms', broken(before, after) {
      const zooms = (p) => p.clips.reduce((n, c) => n + (c.keyframes || []).filter((k, i, all) => i && Math.abs(k.scale - all[i - 1].scale) > 0.005).length, 0);
      return zooms(after) > zooms(before);
    }
  }
};

/** When someone speaks, as far as it is known: words of a transcript, and recordings that are marked as a voice. */
function speechSpans(p) {
  const spans = spokenWords(p).map(w => [w.startMs, w.endMs + 400]).concat((p.audioTracks || []).filter(a => a.voice && !a.muted).map(a => [a.startMs, a.startMs + a.durationMs]));
  spans.sort((a, b) => a[0] - b[0]);
  return spans.reduce((out, [from, to]) => {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else out.push([from, to]);
    return out;
  }, []);
}

function musicUnderSpeechMs(p) {
  const music = (p.audioTracks || []).filter(a => !a.muted && a.volume !== 0 && (a.type === 'music' || (a.type === 'file' && !a.voice && !(p.transcripts || {})[a.mediaKey])));
  if (!music.length) return 0;
  const spans = speechSpans(p);
  return music.reduce((sum, a) => sum + spans.reduce((s, [from, to]) => s + Math.max(0, Math.min(to, a.startMs + a.durationMs) - Math.max(from, a.startMs)), 0), 0);
}

/** { checked: [the ids that are on], own: [texts] } */
function readRules() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RULES_KEY)); } catch (e) {}
  const list = (x) => (Array.isArray(x) ? x : []);
  return {
    checked: list(saved && saved.checked).filter(id => Object.hasOwn(CHECKED_RULES, id)),
    own: list(saved && saved.own).filter(x => typeof x === 'string' && x.trim()).slice(0, OWN_RULES_MAX).map(x => x.slice(0, 300))
  };
}

function saveRules(rules) {
  try { localStorage.setItem(RULES_KEY, JSON.stringify(rules)); return true; } catch (e) { showToast(t('storageFull')); return false; }
}

const ruleHolds = (id) => readRules().checked.includes(id);

/** The rules as an agent reads them. */
function rulesForAgent() {
  const { checked, own } = readRules();
  return checked.map(id => ({ rule: CHECKED_RULES[id].en, checked: true })).concat(own.map(rule => ({ rule, checked: false })));
}

/** Throws if an edit that wasn't made by the person breaks a rule. */
function checkRules(before, after) {
  const { checked } = readRules();
  const id = checked.find(x => CHECKED_RULES[x].broken(before, after));
  if (id) fail('brokenRule', `this breaks a standing rule of the person: "${CHECKED_RULES[id].en}"`, `זה נגד כלל קבוע שלך: "${I18N.he['rule_' + id]}"`);
}

function openRulesModal() {
  openModal(t('rulesTitle'), (body) => {
    const draw = () => keepFocus(body, () => {
      const rules = readRules();
      body.innerHTML = '';
      hint(body, t('rulesIntro'));
      const checked = addGroup(body, t('rulesChecked'));
      checked.classList.add('stack');
      Object.keys(CHECKED_RULES).forEach((id) => {
        const on = rules.checked.includes(id);
        const b = makeSwitch('shield-check', t('rule_' + id), on, () => { saveRules({ ...rules, checked: on ? rules.checked.filter(x => x !== id) : rules.checked.concat(id) }); draw(); });
        b.dataset.rule = id;
        checked.appendChild(b);
      });
      const own = addGroup(body, t('rulesOwn'));
      hint(own, t('rulesOwnHint'));
      const list = document.createElement('ul');
      list.className = 'own-rules';
      rules.own.forEach((text, i) => {
        const row = document.createElement('li');
        const input = document.createElement('input');
        Object.assign(input, { type: 'text', className: 'input', value: text, maxLength: 300, dir: 'auto', id: `ownRule${i}` });
        input.setAttribute('aria-label', t('rulesOwn'));
        input.addEventListener('change', () => { const own = rules.own.slice(); if (input.value.trim()) own[i] = input.value.trim(); else own.splice(i, 1); saveRules({ ...rules, own }); draw(); });
        const remove = makeButton('btn ghost icon-only', icon('trash-2'), () => { saveRules({ ...rules, own: rules.own.filter((_, n) => n !== i) }); draw(); });
        remove.setAttribute('aria-label', `${t('delete')}: ${text}`);
        row.append(input, remove);
        list.appendChild(row);
      });
      own.appendChild(list);
      if (rules.own.length >= OWN_RULES_MAX) return;
      const form = document.createElement('form');
      form.className = 'stock-search';
      const fresh = document.createElement('input');
      Object.assign(fresh, { type: 'text', id: 'newRule', className: 'input', maxLength: 300, dir: 'auto', placeholder: t('rulesExample'), autocomplete: 'off' });
      fresh.setAttribute('aria-label', t('rulesAdd'));
      const add = makeButton('btn', `${icon('plus')}${t('rulesAdd')}`, () => {});
      add.type = 'submit';
      add.id = 'btnAddRule';
      form.append(fresh, add);
      form.addEventListener('submit', (e) => { e.preventDefault(); if (!fresh.value.trim()) return; saveRules({ ...rules, own: rules.own.concat(fresh.value.trim()) }); draw(); document.getElementById('newRule').focus(); });
      own.appendChild(form);
    });
    draw();
  });
}
