/** How a company writes the addresses of its people. The name of the format, never an address, is what is remembered. */
export const FORMATS = {
  'prenom.nom': (first, last) => `${first}.${last}`,
  pnom: (first, last) => `${first[0]}${last}`,
  'p.nom': (first, last) => `${first[0]}.${last}`,
  prenom: (first) => first,
  'nom.prenom': (first, last) => `${last}.${first}`,
  prenomnom: (first, last) => `${first}${last}`,
  'prenom-nom': (first, last) => `${first}-${last}`,
  nom: (_first, last) => last,
  prenom_nom: (first, last) => `${first}_${last}`,
  nomp: (first, last) => `${last}${first[0]}`,
  'prenom.n': (first, last) => `${first}.${last[0]}`,
} satisfies Record<string, (first: string, last: string) => string>;
export type Format = keyof typeof FORMATS;
export const isFormat = (text: string): text is Format => Object.hasOwn(FORMATS, text);

const LETTERS: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
const PARTICLES = new Set('de du des d la le les l van von der den da di do dos el al ben ter'.split(' '));
const TITLES = /^(?:m|mr|mme|mlle|monsieur|madame|mademoiselle|dr|docteur|me|maitre|pr|prof)\.?\s+/u;

/** The words of a name as an address writes them: « Jean-François D’Été » gives « jean », « francois », « d », « ete ». */
function wordsOf(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[œæßøłđðþı]/gu, (letter) => LETTERS[letter]!)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(TITLES, '')
    .split(/[^a-z0-9]+/u)
    .filter(Boolean);
}

/**
 * The ways a name may be written, the most usual first. A first name: « jean-francois », « jeanfrancois », « jean ». A last
 * name: « dupont-martin », « dupontmartin », « dupont » ; with particles, « delatour » before « latour ».
 */
function spellings(words: string[], last: boolean): string[] {
  if (!words.length) return [];
  const main = words.filter((word) => !PARTICLES.has(word));
  const particles = last && main.length < words.length;
  const all = particles ? [words.join(''), main.join(''), words.join('-')] : [words.join('-'), words.join(''), (main[0] ?? words[0])!];
  return [...new Set(all.filter(Boolean))];
}

export interface Guess {
  local: string;
  format: Format;
}
/** Each one is a question to somebody's server: the most likely only. */
const GUESSES_MAX = 12;

/**
 * The local parts a person of that name may have, the most likely first. With the format known for the domain, only the
 * addresses of that format: the others are known to be wrong there.
 */
export function guesses(firstName: string | undefined, lastName: string | undefined, known: Format | null = null): Guess[] {
  const firsts = spellings(wordsOf(firstName ?? ''), false);
  const lasts = spellings(wordsOf(lastName ?? ''), true);
  const found = new Map<string, Format>();
  const add = (format: Format, first: string | undefined, last: string | undefined) => {
    const needsFirst = format !== 'nom';
    const needsLast = format !== 'prenom';
    if ((needsFirst && !first) || (needsLast && !last)) return;
    const local = FORMATS[format](first ?? '', last ?? '');
    // Two letters name nobody.
    if (local.length >= 3 && local.length <= 64 && !found.has(local)) found.set(local, format);
  };
  const formats = known ? [known] : (Object.keys(FORMATS) as Format[]);
  const usual = formats.slice(0, 5);
  for (const format of usual) add(format, firsts[0], lasts[0]);
  // A compound name is written in several ways: in the two usual formats, or in the one of the domain, before the rare formats.
  for (const format of known ? [known] : (['prenom.nom', 'pnom'] as const)) for (const first of firsts) for (const last of lasts) add(format, first, last);
  for (const format of formats.slice(usual.length)) add(format, firsts[0], lasts[0]);
  return [...found].slice(0, GUESSES_MAX).map(([local, format]) => ({ local, format }));
}
