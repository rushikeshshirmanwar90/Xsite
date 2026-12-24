// Finding registered staff by name or phone while typing. No imports, so Node's
// test runner can run staffSearch.test.mjs on it.

export const MIN_LETTERS = 2;

/** Digits of a phone number being typed, without the country code; null when it's a name */
export const phoneDigits = (q: string): string | null => {
  if (!/^[+\d][\d\s()-]*$/.test(q)) return null;
  const digits = q.replace(/\D/g, '');
  if (q.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) return digits.slice(2);
  return digits.startsWith('0') ? digits.slice(1) : digits;
};

/** Ready to search every registered person, or what is still missing */
export const readiness = (q: string): { ready: boolean; hint: string } => {
  const digits = phoneDigits(q);
  if (digits === null) {
    const ready = q.replace(/\s/g, '').length >= MIN_LETTERS;
    return { ready, hint: ready || !q ? '' : 'Keep typing the name' };
  }
  if (digits.length === 10) return { ready: true, hint: '' };
  if (digits.length > 10) return { ready: false, hint: 'A contact number has 10 digits' };
  const left = 10 - digits.length;
  return { ready: false, hint: left === 1 ? '1 more digit' : `${left} more digits` };
};

export const initialsOf = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** How many first letters of a word the search matched, for showing them in bold */
export const matchedLetters = (word: string, query: string): number =>
  Math.max(0, ...query.toLowerCase().split(/\s+/).filter((w) => w && word.toLowerCase().startsWith(w)).map((w) => w.length));

/** Team members for what was typed: every word starts a part of the name, or the digits are in the number */
export const filterTeam = <T extends { name: string; phone: string }>(team: T[], query: string): T[] => {
  const q = query.trim();
  if (!q) return team;
  const digits = phoneDigits(q);
  if (digits !== null) return team.filter((p) => p.phone.replace(/\D/g, '').includes(digits));
  const words = q.toLowerCase().split(/\s+/);
  return team.filter((p) => {
    const parts = p.name.toLowerCase().split(/\s+/);
    return words.every((w) => parts.some((part) => part.startsWith(w)));
  });
};
