/********************************************************************
 * NAMES AND TERMS: a list of how the person spells rabbis, places and words of their field, and the proofreading
 * that finds where the captions have them wrong.
 *
 * The list belongs to the person and not to one project, and stays in this browser. The speech model is told the
 * names before it listens; what it still gets wrong is found here by how it sounds. A name is
 * looked for in text of its own alphabet: a Hebrew caption doesn't get an English name. Nothing is changed until the person, or an agent, has chosen from what was found.
 ********************************************************************/
const NAMES_KEY = 'novacut_names';
const NAMES_MAX = 500;
const SURE = 0.86; // from here on a find is ticked beforehand

/** The list: [{ name, heard: [other ways it was written] }], the newest first. */
function readNames() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(NAMES_KEY)); } catch (e) {}
  return (Array.isArray(saved) ? saved : []).filter(x => x && typeof x.name === 'string' && x.name.trim())
    .slice(0, NAMES_MAX).map(x => ({ name: x.name.trim().slice(0, 80), heard: (Array.isArray(x.heard) ? x.heard : []).filter(h => typeof h === 'string' && h.trim()).slice(0, 20).map(h => h.trim().slice(0, 80)) }));
}

function saveNames(names) {
  try { localStorage.setItem(NAMES_KEY, JSON.stringify(names.slice(0, NAMES_MAX))); return true; } catch (e) { showToast(t('storageFull')); return false; }
}

/** What the speech model is told before it listens. It only remembers a little, so the newest names come first. */
function namesForListening() {
  const out = [];
  let size = 0;
  for (const { name } of readNames()) {
    if ((size += name.length + 2) > 300) break;
    out.push(name);
  }
  return out;
}

const FINALS = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
/** A word or a phrase as it is compared: no points, no signs, no capitals. */
function plainLetters(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ךםןףץ]/g, c => FINALS[c]).replace(/[^\p{L}\p{N}]/gu, '');
}

// Which letters sound alike, for both alphabets. Vowels are left out: they are what is misheard most.
const SOUNDS = [
  [/sch|sh|tz|ts|[szשסצז]/g, 'S'], [/c(?=[eiy])/g, 'S'], [/ch|kh|ck|[ckqכקח]/g, 'K'], [/x/g, 'KS'], [/th|[tטת]/g, 'T'], [/ph|[pfפ]/g, 'P'],
  [/[bvwב]/g, 'B'], [/[dד]/g, 'D'], [/[gjג]/g, 'G'], [/[lל]/g, 'L'], [/[mמ]/g, 'M'], [/[nנ]/g, 'N'], [/[rר]/g, 'R']
];
function soundsLike(letters) {
  let out = letters.replace(/וו/g, 'v');
  SOUNDS.forEach(([from, to]) => { out = out.replace(from, to); });
  return out.replace(/[^A-Z0-9]/g, '').replace(/([A-Z])\1+/g, '$1');
}

/** How alike two strings are: 1 is the same, 0 nothing in common. */
function likeness(a, b) {
  const longest = Math.max(a.length, b.length);
  if (!longest) return 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let corner = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j];
      row[j] = Math.min(up + 1, row[j - 1] + 1, corner + (a[i - 1] === b[j - 1] ? 0 : 1));
      corner = up;
    }
  }
  return 1 - row[b.length] / longest;
}

const isHebrew = (text) => /[\u05D0-\u05EA]/.test(text);

/** Which sounds there are in a word, as the bits of a number: most names are ruled out by it without a closer look. */
function soundBits(sound) {
  let bits = 0;
  for (let i = 0; i < sound.length; i++) bits |= 1 << (sound.charCodeAt(i) - 48) % 31;
  return bits;
}
/** How many bits are on, all counted at once. */
function bitsOn(bits) {
  bits -= (bits >>> 1) & 0x55555555;
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** A word or phrase, ready to be compared. */
const asHeard = (letters, sound = soundsLike(letters)) => ({ letters, sound, bits: soundBits(sound), hebrew: isHebrew(letters) });

/** How sure it is that what was heard is the name, from 0 to 1. */
function soundsLikeName(heard, name) {
  if (heard.letters === name.letters) return 1;
  if (heard.hebrew !== name.hebrew || name.sound.length < 3 || heard.sound.length < 2) return 0; // too short to tell
  const changes = Math.floor(0.34 * Math.max(heard.sound.length, name.sound.length)); // more than these, and it is another word
  if (Math.abs(heard.sound.length - name.sound.length) > changes || bitsOn(name.bits & ~heard.bits) > changes || bitsOn(heard.bits & ~name.bits) > changes) return 0;
  const bySound = likeness(heard.sound, name.sound);
  if (bySound < 0.66) return 0;
  const byLetter = likeness(heard.letters, name.letters);
  if (bySound === 1) return name.sound.length > 3 ? Math.max(0.8, 0.5 + byLetter / 2) : byLetter >= 0.6 ? 0.5 + byLetter / 2 : 0;
  return name.sound.length < 5 ? (byLetter >= 0.8 ? 0.55 * bySound + 0.45 * byLetter : 0) : 0.55 * bySound + 0.45 * byLetter;
}

// Hebrew letters that stand before a name in the same word: לרבי נחמן, שבברסלב.
const PREFIXES = /^(?:[ושכ]?[בלמהשכ]|ו)(?=\p{L}{3})/u;
const LEAST = 0.75;

/** Where names of the list are written otherwise in the captions: [{ captionId, fromWord, toWord, was, text, name, sure }]. */
function proofreadCaptions(captions, names) {
  const byCount = new Map(); // number of words -> the names that so many words can be
  const told = new Map();    // what the person said a name is heard as -> the name
  names.forEach(({ name, heard }) => {
    const letters = plainLetters(name);
    if (!letters) return;
    const entry = { name, ...asHeard(letters) };
    heard.map(plainLetters).filter(Boolean).forEach(h => told.set(h, entry));
    const count = wordsIn(name).length;
    new Set([count - 1, count, count + 1, count + 2, ...heard.map(h => wordsIn(h).length)]).forEach((n) => {
      if (n > 0) byCount.set(n, (byCount.get(n) || []).concat(entry));
    });
  });
  const out = [];
  captions.forEach((tl) => {
    const words = wordsIn(tl.text);
    const bare = words.map(w => bareWord(w));
    const letters = bare.map(plainLetters);
    // A name doesn't go on over the end of a sentence.
    const ends = words.map(w => /[.?!:;]["'”»)]*$/.test(w) && !/^\p{L}{1,3}\.$/u.test(w));
    const sounds = letters.map(soundsLike);
    const mostlyHebrew = letters.filter(isHebrew).length * 2 > letters.filter(Boolean).length;
    // A Hebrew word can begin with letters that are not a part of the name: each way to read it.
    const starts = letters.map((word, i) => [['', word, sounds[i]], ...(isHebrew(word) ? (PREFIXES.exec(word) || []).map(prefix => [prefix, word.slice(prefix.length), soundsLike(word.slice(prefix.length))]) : [])]);
    const finds = [];
    byCount.forEach((known, count) => {
      for (let i = 0; i + count <= words.length; i++) {
        if (!letters[i] || !letters[i + count - 1] || ends.slice(i, i + count - 1).some(Boolean)) continue;
        const before = bare.slice(i, i + count).join(' ');
        const own = /['’]s$/i.exec(before);
        const rest = letters.slice(i, i + count);
        const sounding = sounds.slice(i, i + count);
        if (own) { rest[count - 1] = rest[count - 1].slice(0, -1); sounding[count - 1] = soundsLike(rest[count - 1]); }
        starts[i].forEach(([prefix, start, startSound]) => {
          if (own && count === 1) [start, startSound] = [rest[0], sounding[0]];
          const heard = asHeard(start + rest.slice(1).join(''), (startSound + sounding.slice(1).join('')).replace(/([A-Z])\1+/g, '$1'));
          if (!heard.letters) return;
          const look = (name, sure) => {
            if (sure < LEAST) return;
            const text = prefix + (prefix && !name.hebrew ? '־' : '') + name.name + (own ? own[0] : '');
            finds.push({ from: i, to: i + count - 1, text, name: name.name, sure, right: before === text });
          };
          // "Shabbos, heard as שבת" is for an English sentence: in a Hebrew one it is no mistake.
          const name = told.get(heard.letters);
          if (name && (name.hebrew === heard.hebrew || name.hebrew === mostlyHebrew)) look(name, 1);
          for (const other of known) look(other, soundsLikeName(heard, other) - (prefix ? 0.03 : 0));
        });
      }
    });
    // The best comes first, and where the name is right already nothing else is looked for.
    finds.sort((a, b) => b.right - a.right || b.sure - a.sure || (a.to - a.from) - (b.to - b.from));
    const taken = new Set();
    const chosen = finds.filter((f) => {
      const places = Array.from({ length: f.to - f.from + 1 }, (_, i) => f.from + i);
      if (places.some(i => taken.has(i))) return false;
      places.forEach(i => taken.add(i));
      return !f.right;
    });
    chosen.sort((a, b) => a.from - b.from).forEach((f) => {
      const first = words[f.from];
      const last = words[f.to];
      const lead = first.slice(0, first.indexOf(bare[f.from]));
      let trail = last.slice(last.lastIndexOf(bare[f.to]) + bare[f.to].length);
      if (trail && f.text.endsWith(trail[0])) trail = trail.slice(1); // ר' has its sign already
      if (lead + f.text + trail === words.slice(f.from, f.to + 1).join(' ')) return;
      out.push({ captionId: tl.id, fromWord: f.from, toWord: f.to, was: words.slice(f.from, f.to + 1).join(' '), text: lead + f.text + trail, name: f.name, sure: Math.round(f.sure * 100) / 100 });
    });
  });
  return out;
}

/********************************************************************
 * THE DIALOGS
 ********************************************************************/
/** The list, and a way to add to it. `back` is what opens when it is closed with the button, if it came from a dialog. */
function openNamesModal(back) {
  pausePlayback();
  openModal(t('namesTitle'), (body) => {
    const intro = document.createElement('p');
    intro.className = 'hint';
    intro.textContent = t('namesIntro');
    const form = document.createElement('form');
    form.className = 'grid gap-4';
    const name = addField(form, 'nameSpelled', t('nameSpelled'), '');
    const heard = addField(form, 'nameHeard', t('nameHeard'), '');
    name.maxLength = 80;
    heard.maxLength = 400;
    name.dir = heard.dir = 'auto';
    name.autocomplete = heard.autocomplete = 'off';
    name.dataset.first = '';
    const add = makeButton('btn block', icon('plus') + t('nameAdd'), () => {});
    add.id = 'btnNameAdd';
    form.appendChild(add);
    const list = document.createElement('ul');
    list.className = 'name-list';
    list.setAttribute('aria-label', t('namesTitle'));
    const draw = () => {
      list.innerHTML = '';
      readNames().forEach((entry) => {
        const row = document.createElement('li');
        row.className = 'name-row';
        const edit = makeButton('list-text', `<b dir="auto">${esc(entry.name)}</b>${entry.heard.length ? `<small dir="auto">${esc(entry.heard.join(', '))}</small>` : ''}`, () => {
          name.value = entry.name;
          heard.value = entry.heard.join(', ');
          name.focus();
        });
        edit.title = t('nameEdit');
        const gone = makeButton('btn ghost icon-only', icon('trash-2'), () => {
          saveNames(readNames().filter(x => x.name !== entry.name));
          draw();
          name.focus();
        });
        gone.setAttribute('aria-label', `${t('nameForget')}: ${entry.name}`);
        row.append(edit, gone);
        list.appendChild(row);
      });
      check.disabled = !list.children.length || !captionsOf(activeProject()).length;
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const entry = { name: name.value.trim(), heard: heard.value.split(/[,،;\n]/).map(x => x.trim()).filter(Boolean) };
      if (!entry.name) { name.focus(); return; }
      if (!saveNames([entry, ...readNames().filter(x => plainLetters(x.name) !== plainLetters(entry.name))])) return;
      name.value = heard.value = '';
      name.focus();
      draw();
    });
    const check = makeButton('btn primary block large', icon('badge-check') + t('proofread'), () => openProofreadModal());
    check.id = 'btnProofread';
    body.append(intro, form, list, check);
    if (back) {
      const button = makeButton('btn block', t('captionsBack'), back);
      button.id = 'btnNamesBack';
      body.appendChild(button);
    }
    draw();
  });
}

/** What was found, each with its caption, to choose from. Nothing is changed before the button is pressed. */
function openProofreadModal() {
  const captions = captionsOf(activeProject());
  const found = proofreadCaptions(captions, readNames());
  const words = new Map(captions.map(tl => [tl.id, wordsIn(tl.text)]));
  openModal(t('proofread'), (body) => {
    const say = document.createElement('p');
    say.className = 'hint';
    say.textContent = found.length ? t('proofreadFound').replace('{n}', found.length) : t('proofreadNothing');
    body.appendChild(say);
    const back = makeButton('btn block', t('namesTitle'), () => openNamesModal());
    if (!found.length) { body.appendChild(back); return; }
    const list = document.createElement('ul');
    list.className = 'finding-list';
    const picked = new Set(found.filter(f => f.sure >= SURE));
    const apply = makeButton('btn primary block large', '', () => {
      const corrections = found.filter(f => picked.has(f)).map(({ captionId, fromWord, toWord, text }) => ({ captionId, fromWord, toWord, text }));
      const done = edit('correctCaptions', { corrections }, { source: 'automatic' });
      if (!done) return;
      closeModal();
      showToast(t('captionsCorrected').replace('{n}', corrections.length));
    });
    apply.id = 'btnApplyCorrections';
    const count = () => {
      apply.innerHTML = t('proofreadApply').replace('{n}', picked.size);
      apply.disabled = !picked.size;
    };
    found.forEach((f, i) => {
      const all = words.get(f.captionId);
      const tl = captions.find(x => x.id === f.captionId);
      const part = (from, to) => esc(all.slice(Math.max(0, from), to).join(' '));
      const row = document.createElement('li');
      row.innerHTML = `<label class="finding"><input type="checkbox" id="finding${i}" ${picked.has(f) ? 'checked' : ''} /><span class="mono" dir="ltr">${fmtTimeShort(tl.startMs)}</span>
        <span class="finding-text" dir="${lineDirection(tl.text, tl.lang)}">${part(f.fromWord - 3, f.fromWord)} <del>${esc(f.was)}</del> <ins>${esc(f.text)}</ins> ${part(f.toWord + 1, f.toWord + 4)}</span></label>`;
      row.querySelector('input').addEventListener('change', (e) => { picked[e.target.checked ? 'add' : 'delete'](f); count(); });
      list.appendChild(row);
    });
    count();
    body.append(list, apply, back);
  });
}
