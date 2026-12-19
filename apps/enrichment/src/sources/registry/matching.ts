import type { Establishment, Unit } from './client';

/**
 * Trading forms and small words: « la société Exemple SAS » and « EXEMPLE » are the same name. « SCI » is not among them: the
 * « SCI Exemple » that owns the walls is another company than « Exemple », often at the same address.
 */
export const SILENT: ReadonlySet<string> = new Set(
  'SA SAS SASU SARL EURL SNC SCOP SCA SE SELARL SELAS SELAFA SELCA SEM GIE EARL GAEC EI EIRL ETS ETABLISSEMENTS ETABLISSEMENT STE SOCIETE CIE COMPAGNIE ET DE DU DES LA LE LES L D AU AUX EN'.split(
    ' ',
  ),
);

/** The words of a name, without accents, in capitals. */
export function plain(text: string): string[] {
  return (
    text
      .replace(/œ/giu, 'oe')
      .replace(/æ/giu, 'ae')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toUpperCase()
      // « S.A.S. » is SAS, « E.D.F » is EDF.
      .replace(/\b(?:[A-Z]\.){2,}(?:[A-Z]\b)?/gu, (letters) => letters.replaceAll('.', ''))
      .replace(/[^A-Z0-9]+/gu, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
  );
}
/** The words that count; every word when none does (« Société de la Cie »). */
function words(text: string): string[] {
  const all = plain(text);
  const kept = all.filter((word) => !SILENT.has(word));
  return kept.length ? kept : all;
}

function pairs(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (let index = 0; index < text.length - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    found.set(pair, (found.get(pair) ?? 0) + 1);
  }
  return found;
}

/** 0 to 1, whatever the order of the words, the accents, the case and the legal form (Dice, on pairs of letters). */
export function nameSimilarity(a: string, b: string): number {
  // Glued together in their order first: « Mon Exemple » and « MONEXEMPLE » are one name.
  if (words(a).join('') === words(b).join('')) return words(a).length ? 1 : 0;
  const left = words(a).toSorted().join(' ');
  const right = words(b).toSorted().join(' ');
  if (!left || !right) return 0;
  if (left === right) return 1;
  const one = pairs(left);
  const two = pairs(right);
  let shared = 0;
  for (const [pair, count] of one) shared += Math.min(count, two.get(pair) ?? 0);
  // Never 1 for two names that differ, even by the place of a letter.
  return Math.min(0.99, (2 * shared) / (left.length + right.length - 2 || 1));
}

/** A sign is shared: many franchised shops carry the name of a company they are not. */
const SIGN = 0.9;

/**
 * How close a name is to those a company is known by in the register: its own and its acronym, then, for a little less, the
 * signs of the establishments answered.
 */
export function similarityTo(unit: Unit, name: string): number {
  const best = (known: readonly (string | null | undefined)[]) => Math.max(0, ...known.map((item) => (item ? nameSimilarity(item, name) : 0)));
  // « POSTE IMMO (LA POSTE IMMOBILIER) »: the usual name stands in brackets, after the legal one.
  const usual = /^(.*?)\s*\((.*)\)$/u.exec(unit.nom_complet ?? '');
  const places = [unit.siege, ...(unit.matching_etablissements ?? [])];
  return Math.max(
    best([unit.nom_raison_sociale, usual ? usual[1] : unit.nom_complet, unit.sigle]),
    SIGN * best([usual?.[2], ...places.flatMap((place) => [place?.nom_commercial, ...(place?.liste_enseignes ?? [])])]),
  );
}

/** « PARIS 15 », « Paris 15e », « PARIS CEDEX 08 »: Paris. */
const town = (text: string) =>
  plain(text)
    .filter((word) => !/^\d/u.test(word) && word !== 'CEDEX')
    .join(' ')
    .replace(/\bSTE\b/gu, 'SAINTE')
    .replace(/\bST\b/gu, 'SAINT');

export interface Place {
  postalCode?: string;
  city?: string;
}
/** Whether the company has an establishment where the caller says, among those answered; null when nothing is said. */
function isThere(unit: Unit, { postalCode, city }: Place): boolean | null {
  if (!postalCode && !city) return null;
  // An address withheld says nothing, neither here nor elsewhere.
  const places = [unit.siege, ...(unit.matching_etablissements ?? [])].filter((place): place is Establishment =>
    Boolean(postalCode ? place?.code_postal : place?.libelle_commune),
  );
  if (!places.length) return null;
  return places.some((place) => (postalCode ? place.code_postal === postalCode.replace(/\s/gu, '') : town(place.libelle_commune ?? '') === town(city ?? '')));
}

export interface Match {
  unit: Unit;
  similarity: number;
  confidence: number;
  /** Strong enough to be chosen; otherwise it is only shown among the candidates. */
  eligible: boolean;
}

/**
 * How likely each company is the one that is named (table in the README, « Barème du registre »). Nothing is guessed: a name
 * alone, even exact, stays probable; an address that contradicts, or a name that only looks alike, makes a candidate.
 */
export function rank(units: readonly Unit[], name: string, place: Place): Match[] {
  return units
    .flatMap((unit): Match[] => {
      const similarity = similarityTo(unit, name);
      const there = isThere(unit, place);
      if (similarity < 0.6) return [];
      const exact = similarity === 1;
      const close = similarity >= 0.85;
      const [confidence, eligible] =
        there === true
          ? exact
            ? [0.92, true]
            : close
              ? [0.75, true]
              : [0.55, false]
          : there === null
            ? exact
              ? [0.75, true]
              : close
                ? [0.55, true]
                : [0.4, false]
            : exact
              ? [0.5, false]
              : close
                ? [0.4, false]
                : [0, false];
      if (confidence === 0) return [];
      // A company that has ceased gives way to a living one of the same name.
      const ceased = unit.etat_administratif === 'C';
      return [{ unit, similarity, confidence: ceased ? confidence - 0.2 : confidence, eligible: eligible && (!ceased || confidence >= 0.7) }];
    })
    .toSorted((a, b) => Number(b.eligible) - Number(a.eligible) || b.confidence - a.confidence || b.similarity - a.similarity);
}

/** Closer than this, two companies are not told apart. */
const MARGIN = 0.15;
/** The company that stands out, or null when none does. */
export function pick(matches: readonly Match[]): Match | null {
  const [first, second] = matches;
  if (!first?.eligible) return null;
  return second?.eligible && first.confidence - second.confidence < MARGIN ? null : first;
}
