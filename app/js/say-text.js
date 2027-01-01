/********************************************************************
 * TEXT AS IT IS SAID: what has to happen to a written text before a voice can read it aloud.
 *
 * In Hebrew a number has a gender, and it is that of what is counted: חמש דקות, but חמישה ימים. Signs, dates, hours, sums
 * of money and short forms are written out as people say them. English numbers are left to the engine, which reads them.
 ********************************************************************/
const SAY_ONES = {
  f: ['אפס', 'אחת', 'שתיים', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר'],
  m: ['אפס', 'אחד', 'שניים', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה', 'עשרה']
};
const SAY_TENS = ['', '', 'עשרים', 'שלושים', 'ארבעים', 'חמישים', 'שישים', 'שבעים', 'שמונים', 'תשעים'];
const SAY_THOUSANDS = ['', 'אלף', 'אלפיים', 'שלושת אלפים', 'ארבעת אלפים', 'חמשת אלפים', 'ששת אלפים', 'שבעת אלפים', 'שמונת אלפים', 'תשעת אלפים', 'עשרת אלפים'];
const SAY_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
// Most words that end in ים are masculine and most that end in ות are feminine. These are not, or end in neither.
const SAY_FEMININE = new Set('שנים נשים מילים ערים דרכים פעמים ביצים אבנים נמלים דבורים עיניים ידיים רגליים אוזניים שיניים נעליים שנה דקה שנייה שעה פעם מילה'.split(' '));
const SAY_MASCULINE = new Set('שבועות מקומות שולחנות לילות רחובות חלונות שמות אבות קולות חשבונות רעיונות עקרונות יתרונות חסרונות זיכרונות פתרונות ניסיונות ארונות אורות כיסאות דורות סודות עולמות פירות שקל אחוז יום חודש שבוע דולר אירו מטר קילומטר קילו ק"ג גרם איש אלף מיליון אגורות'.split(' ').filter(w => w !== 'אגורות'));
const SAY_LETTERS = { א: 'ʔˈalef', ב: 'bˈet', ג: 'ɡˈimel', ד: 'dˈalet', ה: 'hˈe', ו: 'vˈav', ז: 'zˈain', ח: 'χˈet', ט: 'tˈet', י: 'jˈud', כ: 'kˈaf', ל: 'lˈamed', מ: 'mˈem', נ: 'nˈun', ס: 'sˈameχ', ע: 'ʔˈain', פ: 'pˈe', צ: 'tsˈadi', ק: 'kˈuf', ר: 'ʁˈeʃ', ש: 'ʃˈin', ת: 'tˈav' }; // in sounds: as words, some of them read otherwise
const inSounds = (sounds) => `\uE000${sounds}\uE001`; // what the engine takes as it is
const SAY_SHORT = {
  'ש"ח': 'שקלים', 'ק"מ': 'קילומטר', 'ק"ג': 'קילוגרם', 'ס"מ': 'סנטימטר', 'מ"מ': 'מילימטר', 'מ"ר': 'מטר רבוע', 'קמ"ש': 'קילומטר לשעה', 'ד"ר': 'דוקטור', 'עו"ד': 'עורך דין', 'רו"ח': 'רואה חשבון',
  'ארה"ב': 'ארצות הברית', 'ת"א': 'תל אביב', 'ע"י': 'על ידי', 'עפ"י': 'על פי', 'ע"פ': 'על פי', 'אחה"צ': 'אחרי הצהריים', 'לפנה"צ': 'לפני הצהריים', 'בע"מ': 'בערבון מוגבל', 'ז"ל': 'זיכרונו לברכה', 'זצ"ל': 'זכר צדיק לברכה',
  'שליט"א': 'שליטא', 'ב"ה': 'ברוך השם', 'בע"ה': 'בעזרת השם', 'בעז"ה': 'בעזרת השם', 'אי"ה': 'אם ירצה השם', 'סה"כ': 'סך הכול', 'בד"כ': 'בדרך כלל', 'בס"ד': 'בסייעתא דשמיא', 'הנ"ל': 'הנזכר לעיל', 'חו"ל': 'חוץ לארץ', 'יו"ר': 'יושב ראש',
  "וכו'": 'וכולי', "וגו'": 'וגומר', "רח'": 'רחוב', "מס'": 'מספר', "עמ'": 'עמוד', "פרופ'": 'פרופסור', "גב'": 'גברת', "דק'": 'דקות', "ר'": 'רבי', "טל'": 'טלפון', "שד'": 'שדרות', "ס'": 'סעיף'
};
const SAY_MOST = 999999999;

/** A whole number in words, in the gender of what it counts. `before`: the noun comes right after it, as in שני ימים. */
function hebrewNumber(n, masculine = false, before = false) {
  const ones = SAY_ONES[masculine ? 'm' : 'f'];
  if (n === 0) return ones[0];
  if (n === 2 && before) return masculine ? 'שני' : 'שתי';
  const parts = [];
  const millions = Math.floor(n / 1e6);
  const thousands = Math.floor(n / 1000) % 1000;
  const hundreds = Math.floor(n / 100) % 10;
  const rest = n % 100;
  if (millions) parts.push(millions === 1 ? 'מיליון' : `${hebrewNumber(millions, true, true)} מיליון`);
  if (thousands) parts.push(SAY_THOUSANDS[thousands] || `${hebrewNumber(thousands, true)} אלף`);
  if (hundreds) parts.push(hundreds === 1 ? 'מאה' : hundreds === 2 ? 'מאתיים' : `${SAY_ONES.f[hundreds]} מאות`);
  if (rest > 10 && rest < 20) {
    const unit = rest === 12 ? (masculine ? 'שנים' : 'שתים') : ones[rest - 10];
    parts.push(`${unit} ${masculine ? 'עשר' : 'עשרה'}`);
  } else {
    if (rest >= 20) parts.push(SAY_TENS[Math.floor(rest / 10)]);
    const unit = rest >= 20 ? rest % 10 : rest;
    if (unit) parts.push(ones[unit]);
  }
  return parts.map((part, i) => (i && i === parts.length - 1 && !part.includes(' ו') ? `ו${part}` : part)).join(' ');
}

/** Whether a word is masculine, going by its ending and by the lists above. Null if it can't be told. */
function isMasculine(word) {
  if (SAY_FEMININE.has(word)) return false;
  if (SAY_MASCULINE.has(word) || /ים$/.test(word)) return true;
  return /ות$|ה$|ת$/.test(word) ? false : null;
}

const digitsSaid = (digits) => [...digits].map(d => SAY_ONES.f[+d]).join(' ');
const numberOf = (digits) => +digits.replace(/,/g, '');

/** A number as it is written, with a point or without, in words. */
function saidNumber(digits, masculine, before) {
  const [whole, part] = digits.split('.');
  const n = numberOf(whole);
  if (n > SAY_MOST) return digitsSaid(digits.replace(/\D/g, ''));
  if (!part) return hebrewNumber(n, masculine, before);
  if (/^50?$/.test(part) && masculine !== null) return n ? `${hebrewNumber(n, masculine)} וחצי` : 'חצי';
  return `${hebrewNumber(n)} נקודה ${part[0] === '0' || part.length > 2 ? digitsSaid(part) : hebrewNumber(+part)}`;
}

/** So much money: 19.90 is said with its small coins. */
function saidMoney(digits, sign) {
  const [one, many, small] = { '₪': ['שקל אחד', 'שקלים', 'אגורות'], $: ['דולר אחד', 'דולר', 'סנט'], '€': ['אירו אחד', 'אירו', 'סנט'], '£': ['פאונד אחד', 'פאונד', 'פני'] }[sign];
  const [whole, part] = digits.split('.');
  const n = numberOf(whole);
  if (n > SAY_MOST) return `${saidNumber(digits, true)} ${many}`;
  const coins = part ? +part.padEnd(2, '0').slice(0, 2) : 0;
  return (n === 1 ? one : `${hebrewNumber(n, true, true)} ${many}`) + (coins ? ` ו${hebrewNumber(coins, small !== 'אגורות', true)} ${small}` : '');
}

/** One sentence that has Hebrew in it, with everything in it written as it is said. */
function hebrewAsSaid(text) {
  const N = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
  const START = '(?<![\\p{L}\\d.,:/])((?:[ולבמכהש]{1,3}[-\u05be]?)?)'; // the small words that are written together with what is after them
  const DONE = '\u0001'; // before what was written out already, so it isn't taken for the noun of the number before it
  const join = (small, said) => DONE + small.replace(/[-\u05be]$/, '') + said;
  const re = (pattern, flags = 'gu') => new RegExp(pattern, flags);
  let s = text.replace(/[״“”„]/g, '"').replace(/[׳’‘`´]/g, "'").replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[–—]/g, '-').replace(/…/g, '.');
  // Short forms, with or without a small word before them.
  Object.entries(SAY_SHORT).forEach(([short, said]) => { s = s.replace(re(`(?<![\\p{L}'"])([ולבמכהש]{0,2})${short}(?![\\p{L}"])`), (all, small) => small + said); });
  // A letter by itself is called by its name. After a word such as פרק it is a number, and elsewhere ה' is a name.
  s = s.replace(re("(?<![\\p{L}'\"])([ולבמכהש]{0,2}(?:דף|פרק|פסוק|סימן|סעיף|כיתה|יום|חלק|אות|שלב|קבוצה|עמוד|משנה|הלכה)) ([א-ת])'?(?![\\p{L}'\"])"), (all, word, letter) => `${word} ${inSounds(SAY_LETTERS[letter])}`);
  s = s.replace(re("(?<![\\p{L}'\"\\d])([ולבמכש]?)ה'(?![\\p{L}'\"])"), (all, small) => `${small}השם`);
  s = s.replace(re("(?<![\\p{L}'\"\\d\u05be-])([א-ת])'?(?![\\p{L}'\"\\d\u05be-])"), (all, letter) => inSounds(SAY_LETTERS[letter]));
  // Dates with a year, hours, and numbers of a telephone.
  s = s.replace(re(`${START}(\\d{1,2})[./](\\d{1,2})[./](\\d{4}|\\d{2})(?!\\d)`), (all, small, d, m, y) => (+d >= 1 && +d <= 31 && +m >= 1 && +m <= 12 ? `${join(small, hebrewNumber(+d, true))} ב${SAY_MONTHS[m - 1]} ${hebrewNumber(y.length === 2 ? 2000 + +y : +y)}` : all));
  s = s.replace(re(`${START}(\\d{1,2}):(\\d{2})(?![\\d:])`), (all, small, h, m) => (+h < 25 && +m < 60 ? join(small, hebrewNumber(+h)) + (+m ? ` ו${hebrewNumber(+m)}${+m < 10 ? (+m === 1 ? ' דקה' : ' דקות') : ''}` : '') : all));
  s = s.replace(/(?<![\p{L}\d])(\*\d{3,5}|0\d{1,2}[- ]?\d{3}[- ]?\d{4}|1[- ]?[78]00[- ]?\d{3}[- ]?\d{3})(?!\d)/gu, (all) => (all[0] === '*' ? 'כוכבית ' : '') + all.replace('*', '').split(/[- ]/).map(digitsSaid).join(', '));
  // Money, parts of a hundred, and from one number to another.
  s = s.replace(re(`${START}([₪$€£])\\s?(${N})`), (all, small, sign, n) => join(small, saidMoney(n, sign)));
  s = s.replace(re(`${START}(${N})\\s?([₪$€£])`), (all, small, n, sign) => join(small, saidMoney(n, sign)));
  s = s.replace(re(`${START}(${N})\\s?%`), (all, small, n) => join(small, n === '1' ? 'אחוז אחד' : `${saidNumber(n, true, true)} אחוז`));
  s = s.replace(re(`${START}(\\d+)\\s?-\\s?(\\d+)(?![\\d.,:/-]*\\d)(?:( +)([א-ת]+))?`), (all, small, a, b, gap, noun) => { const m = noun ? isMasculine(noun) : false; return `${join(small, hebrewNumber(+a, m))} עד ${hebrewNumber(+b, m, !!noun && m !== null)}${noun ? ` ${noun}` : ''}`; });
  // A half, and every other number, in the gender of the word after it.
  s = s.replace(/(?<![\d/])1\/2(?![\d/])/g, 'חצי').replace(/(?<![\d/])1\/4(?![\d/])/g, 'רבע').replace(/(?<![\d/])3\/4(?![\d/])/g, 'שלושה רבעים');
  s = s.replace(re(`${START}(${N})(?![\\p{L}\\d])(?:( +)([א-ת]+(?:"[א-ת])?))?`), (all, small, n, gap, noun) => {
    const m = noun ? SAY_MONTHS.includes(noun.slice(1)) ? true : isMasculine(noun) : null;
    const counts = m !== null && !/\./.test(n) && !SAY_MONTHS.includes(noun.slice(1));
    if (n === '1' && counts) return `${join(small, noun)} ${m ? 'אחד' : 'אחת'}`;
    return join(small, saidNumber(n, !!m, counts)) + (noun ? ` ${noun}` : '');
  });
  s = s.replace(/\s*&\s*/g, ' ו').replace(/\s*\+\s*/g, ' פלוס ').replace(/\s*=\s*/g, ' שווה ').replace(/#(?=[\p{L}])/gu, '').replace(/_/g, ' ');
  // Quotation marks are not said, except in a word such as צה"ל, and two words with a line between them are two words.
  s = s.replace(/(?<![א-ת])"|"(?![א-ת])/g, '').replace(/([א-ת])[-\u05be](?=[\p{L}])/gu, '$1 ').replace(/\s-\s/g, ', ').replace(/[()[\]{}]/g, ', ');
  return s.replaceAll(DONE, '').replace(/\s+([.,;:!?])/g, '$1').replace(/,\s*(?=[.,;:!?])/g, '').replace(/^[\s,;:]+/, '').replace(/\s+/g, ' ').trim();
}

const SAY_REST = { sentence: 260, paragraph: 620 }; // the silence after each, in ms
const SAY_LONGEST = 240; // letters that are read in one breath: a longer sentence is read in parts

/**
 * A text in the parts it is read in: [{ text, restMs, source }], each as it is said, with the silence after it. source is
 * the sentence as it was written; of a sentence that is read in several parts, the others have null.
 */
function partsToSay(text) {
  const parts = [];
  String(text).split(/\n+/).map(line => line.trim()).filter(line => /[\p{L}\p{N}]/u.test(line)).forEach((line) => {
    const safe = line.replace(/\b(Mr|Mrs|Ms|Dr|St|vs|Prof|No)\.(?=\s)/g, '$1');
    (safe.match(/[^.!?…]+(?:[.!?…]+(?!\s|$|["'”״)\]])[^.!?…]*)*(?:[.!?…]+["'”״)\]]*|$)/g) || [safe]).forEach((sentence) => {
      let rest = (/[\u05d0-\u05ea]/.test(sentence) ? hebrewAsSaid(sentence) : sentence.replace(/[“”"]/g, '').replace(/\s+/g, ' ')).trim();
      if (!/[\p{L}\p{N}]/u.test(rest)) return;
      let source = sentence.trim();
      while (rest.length > SAY_LONGEST) { // at a comma if there is one, or else between two words
        const near = rest.slice(0, SAY_LONGEST);
        const at = Math.max(near.lastIndexOf(', ') + 1, near.lastIndexOf('; ') + 1, near.lastIndexOf(': ') + 1);
        const cut = at > SAY_LONGEST / 4 ? at : near.lastIndexOf(' ') > 0 ? near.lastIndexOf(' ') : SAY_LONGEST;
        parts.push({ text: rest.slice(0, cut).trim(), restMs: 90, source });
        source = null;
        rest = rest.slice(cut).trim();
      }
      if (rest) parts.push({ text: /[.!?,;:]$/.test(rest) ? rest : `${rest}.`, restMs: SAY_REST.sentence, source });
    });
    if (parts.length) parts.at(-1).restMs = SAY_REST.paragraph;
  });
  if (parts.length) parts.at(-1).restMs = 0;
  return parts;
}
