// Finds the Hindi or Marathi text for an English string shown in the app.
//
// Dictionary keys are the English text, in any letter case. A key may contain:
//   {0} {1}            parts filled in while the app runs (names, counts, amounts)
//   (floor|floors)     either word, usually singular and plural
//   worker(s)          an optional "s"
// Text with no entry is shown in English.
//
// What fills a {0} is usually typed by a person (a project, a shop), so it is
// left exactly as it is, apart from dates and counts like "12 bags". Where it
// is one of the app's own labels, the translation says so with a star: {0*}.
//
// No React Native imports here, so `npm test` can run it directly.

export type Language = 'en' | 'hi' | 'mr';
type TranslatedLanguage = Exclude<Language, 'en'>;

/** English text → [Hindi, Marathi] */
export type StringTable = Record<string, readonly [string, string]>;

type Template = { regex: RegExp; slots: number[]; out: readonly [string, string]; weight: number; word: string };

const COLUMN: Record<TranslatedLanguage, 0 | 1> = { hi: 0, mr: 1 };
const CACHE_LIMIT = 4000;
const MAX_DEPTH = 3;

// <Text> elements nested inside a sentence travel through translation as one
// private-use character each, so the sentence can still be matched as a whole.
export const SLOT_BASE = 0xe000;
const LETTER = 'A-Za-z\\uE000-\\uE0FF';

/** One spelling for quotes, dashes of dots and spacing, so keys match however the text was typed. */
const tidy = (s: string) =>
  s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...').replace(/\s+/g, ' ').trim();

/** Splits text into [before, core, after], where the core starts and ends with a letter or a {slot}. */
const LETTER_EDGES = new RegExp(`^([^${LETTER}{]*)([\\s\\S]*?)([^${LETTER}}]*)$`);
/** The same, but only emoji, bullets, "1. " and end punctuation count as outside: "3 workers", "(3)" and "₹50" stay whole. */
const PUNCTUATION_EDGES = new RegExp(
  `^([^${LETTER}0-9₹{("'\\u0900-\\u097F-]*(?:\\d+\\.\\s+)?)([\\s\\S]*?)([\\s?!.:,;*→←-]*)$`,
);
const split3 = (pattern: RegExp, s: string): [string, string, string] => {
  const m = pattern.exec(s);
  return m ? [m[1], m[2], m[3]] : ['', s, ''];
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const TOKENS = /\{(\d+)\}|\(([^()|]*(?:\|[^()|]*)+)\)|\(s\)/g;
const isTemplate = (key: string) => key.search(TOKENS) !== -1;

function compile(key: string, out: readonly [string, string]): Template {
  let pattern = '';
  let weight = 0;
  let at = 0;
  let word = '';
  const slots: number[] = [];
  const literal = (s: string, isLast = false) => {
    pattern += escapeRegex(s);
    weight += s.length;
    // Whole words only: one touching a slot could be part of a longer word
    for (const m of `${at === 0 ? ' ' : ''}${s}${isLast ? ' ' : ''}`.matchAll(/(?<= )[A-Za-z]+(?= )/g)) if (m[0].length > word.length) word = m[0];
  };
  for (const m of key.matchAll(TOKENS)) {
    literal(key.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) {
      slots.push(Number(m[1]));
      pattern += '([\\s\\S]*?)';
    } else if (m[2] !== undefined) {
      pattern += `(?:${m[2].split('|').map(escapeRegex).join('|')})`;
      weight += 2;
    } else {
      pattern += '(?:s|\\(s\\))?';
    }
  }
  literal(key.slice(at), true);
  // "{0} of {1}" alone would match almost any sentence, so it is for numbers only
  const letters = key.replace(/\{\d+\}/g, '').replace(/[^A-Za-z]/g, '').length;
  const guard = letters <= 2 && key.startsWith('{') ? '(?=[₹\\d])' : '';
  return { regex: new RegExp(`^${guard}${pattern}$`, 'i'), slots, out, weight, word: word.toLowerCase() };
}

const DATE_WORDS: Record<string, readonly [string, string]> = {
  jan: ['जन', 'जाने'], january: ['जनवरी', 'जानेवारी'],
  feb: ['फ़र', 'फेब्रु'], february: ['फ़रवरी', 'फेब्रुवारी'],
  mar: ['मार्च', 'मार्च'], march: ['मार्च', 'मार्च'],
  apr: ['अप्रैल', 'एप्रिल'], april: ['अप्रैल', 'एप्रिल'],
  may: ['मई', 'मे'],
  jun: ['जून', 'जून'], june: ['जून', 'जून'],
  jul: ['जुल', 'जुलै'], july: ['जुलाई', 'जुलै'],
  aug: ['अग', 'ऑग'], august: ['अगस्त', 'ऑगस्ट'],
  sep: ['सित', 'सप्टें'], sept: ['सित', 'सप्टें'], september: ['सितंबर', 'सप्टेंबर'],
  oct: ['अक्टू', 'ऑक्टो'], october: ['अक्टूबर', 'ऑक्टोबर'],
  nov: ['नव', 'नोव्हें'], november: ['नवंबर', 'नोव्हेंबर'],
  dec: ['दिस', 'डिसें'], december: ['दिसंबर', 'डिसेंबर'],
  mon: ['सोम', 'सोम'], monday: ['सोमवार', 'सोमवार'],
  tue: ['मंगल', 'मंगळ'], tuesday: ['मंगलवार', 'मंगळवार'],
  wed: ['बुध', 'बुध'], wednesday: ['बुधवार', 'बुधवार'],
  thu: ['गुरु', 'गुरु'], thursday: ['गुरुवार', 'गुरुवार'],
  fri: ['शुक्र', 'शुक्र'], friday: ['शुक्रवार', 'शुक्रवार'],
  sat: ['शनि', 'शनि'], saturday: ['शनिवार', 'शनिवार'],
  sun: ['रवि', 'रवि'], sunday: ['रविवार', 'रविवार'],
  today: ['आज', 'आज'], yesterday: ['कल', 'काल'],
  at: ['', ''], to: ['से', 'ते'],
};
const CLOCK = /^(am|pm)$/i;

/** "24 Dec 2026, 4:30 pm" and similar: every word must be a month, a weekday or am/pm. */
function translateDate(text: string, col: 0 | 1): string | null {
  const words = text.match(/[A-Za-z]+/g);
  if (!words || words.length > 8 || (!/\d/.test(text) && words.length > 1)) return null;
  if (!words.every((w) => CLOCK.test(w) || w.toLowerCase() in DATE_WORDS)) return null;
  if (words.every((w) => CLOCK.test(w) || /^(at|to)$/i.test(w))) return null;
  return text.replace(/[A-Za-z]+/g, (w) => DATE_WORDS[w.toLowerCase()]?.[col] ?? w).replace(/ {2,}/g, ' ');
}

/** Separators between independent pieces of one line: "3 workers · Paid". */
const SEPARATORS = /(\s*[·•|\n]\s*|\s+[–—-]\s+)/;

export function createTranslator(table: StringTable, unitWords: readonly string[] = []) {
  const units = new Set(unitWords);
  const exact = new Map<string, readonly [string, string]>();
  // Templates filed under their longest word, so only a few are tried per text
  const byWord = new Map<string, Template[]>();
  for (const [key, out] of Object.entries(table)) {
    const clean = tidy(key);
    if (isTemplate(clean)) {
      const template = compile(split3(PUNCTUATION_EDGES, clean)[1], out);
      const list = byWord.get(template.word);
      if (list) list.push(template);
      else byWord.set(template.word, [template]);
    } else if (!exact.has(clean.toLowerCase())) {
      exact.set(clean.toLowerCase(), out);
    }
  }

  const cache: Record<TranslatedLanguage, Map<string, string>> = { hi: new Map(), mr: new Map() };

  /** "bags" or "12 bags" */
  function countOrUnit(text: string, col: 0 | 1): string | null {
    const [, count, unit] = /^((?:[₹\d][\d,.]*\s+)?)([A-Za-z]+)$/.exec(text) ?? [];
    const out = unit && units.has(unit.toLowerCase()) ? exact.get(unit.toLowerCase()) : undefined;
    return out ? count + out[col] : null;
  }

  function fillSlot(value: string, isLabel: boolean, lang: TranslatedLanguage, depth: number): string {
    if (isLabel) return translate(value, lang, depth + 1);
    const col = COLUMN[lang];
    return countOrUnit(value, col) ?? ((/\d/.test(value) && translateDate(value, col)) || value);
  }

  function matchTemplate(text: string, lang: TranslatedLanguage, depth: number): string | null {
    const words = new Set(text.toLowerCase().match(/[a-z]+/g));
    const candidates = [...(byWord.get('') ?? [])];
    words.forEach((w) => candidates.push(...(byWord.get(w) ?? [])));
    // The most specific wording wins
    candidates.sort((a, b) => b.weight - a.weight);
    for (const t of candidates) {
      const m = t.regex.exec(text);
      if (!m) continue;
      return t.out[COLUMN[lang]].replace(/\{(\d+)(\*?)\}/g, (_, slot, star) => {
        const i = t.slots.indexOf(Number(slot));
        return i === -1 ? '' : fillSlot(m[i + 1], star === '*', lang, depth);
      });
    }
    return null;
  }

  /** Puts the outer punctuation back, with a Hindi full stop after a Hindi sentence. */
  const close = (text: string, after: string, lang: TranslatedLanguage) =>
    text + (lang === 'hi' && after === '.' && /[\u0900-\u097F]$/.test(text) ? '।' : after);

  function find(text: string, lang: TranslatedLanguage, depth: number): string {
    const col = COLUMN[lang];
    const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) as RegExpExecArray;
    const clean = tidy(body);

    for (const pattern of [null, PUNCTUATION_EDGES, LETTER_EDGES]) {
      const [before, core, after] = pattern ? split3(pattern, clean) : ['', clean, ''];
      const whole = exact.get(core.toLowerCase());
      if (whole) return lead + before + close(whole[col], after, lang) + trail;
      if (pattern === PUNCTUATION_EDGES && depth < MAX_DEPTH) {
        const matched = matchTemplate(core, lang, depth);
        if (matched !== null) return lead + before + close(matched, after, lang) + trail;
      }
    }

    const date = countOrUnit(clean, col) ?? translateDate(clean, col);
    if (date) return lead + date + trail;

    // Each line or "·" piece on its own
    if (depth < MAX_DEPTH) {
      const parts = body.split(SEPARATORS);
      if (parts.length > 1) return lead + parts.map((p, i) => (i % 2 ? p : translate(p, lang, depth + 1))).join('') + trail;
    }
    return text;
  }

  function translate(text: string, lang: Language, depth = 0): string {
    if (lang === 'en' || !/[A-Za-z]/.test(text)) return text;
    const store = cache[lang];
    const hit = depth === 0 ? store.get(text) : undefined;
    if (hit !== undefined) return hit;
    const result = find(text, lang, depth);
    if (depth === 0) {
      if (store.size >= CACHE_LIMIT) store.clear();
      store.set(text, result);
    }
    return result;
  }

  return (text: string, lang: Language) => translate(text, lang);
}
