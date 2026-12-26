import {
  importsLetters,
  LETTER_IMPORT_FIRST_DAY,
  LETTER_IMPORT_SUGGESTIONS,
  letterImportAsk,
  letterImportDecision,
  formatDate,
  todayInParis,
  type LetterImportItem,
  type LetterImportRun,
  type Session,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, forbidden, guarded, notFound } from '../http';
import { actsOn, casesForLetters, importedLetterMatched, importedLetterUnmatched, readable, siretOfCase } from './cases';

type Info = { request: Request; params: Record<string, unknown> };
type Stored = Omit<LetterImportItem, 'suggestions'> & { ref: string; sent: string; status: 'PENDING' | 'MATCHED' | 'IGNORED'; caseId: string | null };

/**
 * MySendingBox as the simulated worker reads it (as `SimulatedLetterList` of the API): three letters sent outside Legarec,
 * the first to Bâtiplus SAS, the only case of that name at that postal code.
 */
const MADE_UP: Omit<Stored, 'id' | 'status' | 'caseId'>[] = [
  {
    ref: 'sim_import_batiplus',
    sent: '2026-11-18',
    date: '18/11/2026',
    channel: 'REGISTERED_LETTER',
    recipient: 'BATIPLUS SAS',
    company: null,
    line: '12 rue des Artisans',
    postalCode: '69007',
    city: 'Lyon',
    tracking: '1A01234567890',
    delivered: '21/11/2026',
    simulated: true,
  },
  {
    ref: 'sim_import_valmont',
    sent: '2026-11-04',
    date: '04/11/2026',
    channel: 'LETTER',
    recipient: 'Ets Valmont',
    company: null,
    line: '8 avenue Jean Jaurès',
    postalCode: '69007',
    city: 'Lyon',
    tracking: null,
    delivered: null,
    simulated: true,
  },
  {
    ref: 'sim_import_transports',
    sent: '2026-09-22',
    date: '22/09/2026',
    channel: 'REGISTERED_LETTER',
    recipient: 'Société Nouvelle de Transports',
    company: null,
    line: '27 quai de la Loire',
    postalCode: '75019',
    city: 'Paris',
    tracking: '1A09876543210',
    delivered: '25/09/2026',
    simulated: true,
  },
];
let imports: Stored[] = [];
let counter = 0;
/** Where the last import stands: none yet, then done at once, as the simulated worker reads at once. */
let lastRun: LetterImportRun | null = null;
/** Back to an account that imported nothing. */
export const resetLetterImports = () => {
  imports = [];
  counter = 0;
  lastRun = null;
};
/** A test or a demonstration sets where the last import stands (an import running, or one that failed). */
export const setLetterImportRun = (run: LetterImportRun | null) => {
  lastRun = run;
};
/** `13/12/2026 à 23:05`, now. */
const now = () => {
  const at = new Date();
  const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(at);
  return `${formatDate(todayInParis())} à ${time}`;
};

/** The name without accents nor civility, `.` dropped and `&` read « et », its legal forms left out (`extra`: « Ets » too). */
const bareName = (name: string, extra: boolean) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/^\s*(monsieur|madame|mademoiselle|mme|mlle|mr|m)\.?\s+/u, '')
    .replaceAll('.', '')
    .replaceAll('&', ' et ')
    .replace(
      extra
        ? /\b(sasu?|sarl|eurl|sa|snc|scs|sca|sci|scop|selarl|selas|ei|eirl|gie|ste|societe|ets|etablissements?)\b/gu
        : /\b(sasu?|sarl|eurl|sa|snc|scs|sca|sci|scop|selarl|selas|ei|eirl|gie|ste|societe)\b/gu,
      ' ',
    );
/** As `app.plain_name`, after the civility: the name without accents, legal form, punctuation nor spaces. */
const plainName = (name: string) => bareName(name, false).replace(/[^a-z0-9]/gu, '');
/** As `app.name_words` (14/12/2026): its words sorted, « Ets » left out too: « DURAND Paul » is « Paul Durand ». */
const nameWords = (name: string) =>
  bareName(name, true)
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .sort()
    .join('');
/** As `app.street_key`: « 12, rue des Artisans » is « 12 RUE DES ARTISANS ». */
const streetKey = (street: string | null) =>
  (street ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/gu, '');
/** As `similarity()` of pg_trgm: the share of the groups of three letters both names have. */
const trigrams = (text: string) => {
  const padded = `  ${text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')} `;
  return new Set(Array.from({ length: Math.max(0, padded.length - 2) }, (_, index) => padded.slice(index, index + 3)));
};
const similarity = (a: string, b: string) => {
  const [left, right] = [trigrams(a), trigrams(b)];
  const shared = [...left].filter((gram) => right.has(gram)).length;
  return shared / (left.size + right.size - shared || 1);
};
/** The closer of the name and the company of the address. */
const closeness = (debtor: string, letter: Stored) => Math.max(similarity(debtor, letter.recipient ?? ''), similarity(debtor, letter.company ?? ''));
const spaceless = (code: string | null) => (code ?? '').replace(/\s/gu, '');

/**
 * As `app.match_letter_import(id, NULL)`: one case only of the same postal code whose debtor has the name or the company of
 * the address (as `app.plain_name`, or word by word in any order), or one alone of them at the same street (14/12/2026); on
 * a case the author acts on.
 */
const automatic = (session: Session, letter: Stored) => {
  const names = [letter.recipient, letter.company].filter((name): name is string => !!name);
  if (!names.length || !letter.postalCode) return;
  const plain = names.map(plainName);
  const words = names.map(nameWords);
  const found = casesForLetters(session).filter(
    (item) => spaceless(item.postalCode) === spaceless(letter.postalCode) && (plain.includes(plainName(item.debtor)) || words.includes(nameWords(item.debtor))),
  );
  const street = found.filter((item) => streetKey(item.address) !== '' && streetKey(item.address) === streetKey(letter.line));
  const chosen = found.length === 1 ? found[0] : street.length === 1 ? street[0] : undefined;
  if (chosen?.canAct) match(session, letter, chosen.id, true);
};
const match = (session: Session, letter: Stored, caseId: string, by: boolean) => {
  letter.status = 'MATCHED';
  letter.caseId = caseId;
  importedLetterMatched(
    caseId,
    session,
    { importId: letter.id, channel: letter.channel, date: letter.date, tracking: letter.tracking, delivered: letter.delivered },
    by,
  );
};
const itemOf = (session: Session, letter: Stored): LetterImportItem => {
  const { ref: _ref, sent: _sent, status: _status, caseId: _caseId, ...item } = letter;
  return {
    ...item,
    suggestions: letter.postalCode
      ? casesForLetters(session)
          .filter((one) => one.canAct && spaceless(one.postalCode) === spaceless(letter.postalCode))
          .sort((a, b) => closeness(b.debtor, letter) - closeness(a.debtor, letter))
          .slice(0, LETTER_IMPORT_SUGGESTIONS)
          .map(({ id, reference, debtor, creditor }) => ({
            id,
            reference,
            siret: siretOfCase(readable(session).find((one) => one.id === id)),
            debtor,
            creditor,
          }))
      : [],
  };
};

/** « Importer depuis MySendingBox » of Suivi des courriers (13/12/2026), as the API and its worker, at once. */
export const letterImportHandlers = [
  http.get(
    '/api/letters/imports',
    guarded<Info>(importsLetters, (_info, session) => {
      const pending = imports.filter((letter) => letter.status === 'PENDING').sort((a, b) => b.sent.localeCompare(a.sent));
      return HttpResponse.json({ items: pending.map((letter) => itemOf(session, letter)), total: pending.length, run: lastRun });
    }),
  ),
  http.post(
    '/api/letters/imports',
    guarded<Info>(importsLetters, async ({ request }, session) => {
      const parsed = letterImportAsk.safeParse(await request.json().catch(() => null));
      if (!parsed.success || parsed.data.since < LETTER_IMPORT_FIRST_DAY || parsed.data.since > todayInParis())
        return HttpResponse.json({ code: 'INVALID', fields: ['since'] }, { status: 422 });
      const counts = { read: 0, added: 0, matched: 0, earlier: 0 };
      // Those waiting from an earlier import are tried again (14/12/2026).
      for (const letter of imports.filter((known) => known.status === 'PENDING')) {
        automatic(session, letter);
        if (letter.status === 'MATCHED') counts.earlier += 1;
      }
      for (const letter of MADE_UP) {
        if (letter.sent < parsed.data.since) continue;
        counts.read += 1;
        if (imports.some((known) => known.ref === letter.ref)) continue;
        counter += 1;
        const added: Stored = { ...letter, id: `import-${counter}`, status: 'PENDING', caseId: null };
        imports.push(added);
        counts.added += 1;
        automatic(session, added);
        if (added.status === 'MATCHED') counts.matched += 1;
      }
      const at = now();
      lastRun = { state: 'DONE', since: formatDate(parsed.data.since), askedAt: at, finishedAt: at, ...counts, failure: null };
      audit(session, `Import des courriers de MySendingBox demandé depuis le ${parsed.data.since}`, 'ADMINISTRATIVE');
      return done();
    }),
  ),
  http.put(
    '/api/letters/imports/:id',
    guarded<Info>(importsLetters, async ({ request, params }, session) => {
      const parsed = letterImportDecision.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['caseId'] }, { status: 422 });
      const letter = imports.find((known) => known.id === params.id);
      if (!letter) return notFound();
      const { caseId, ignored } = parsed.data;
      if (caseId !== undefined) {
        if (letter.status !== 'PENDING') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (!readable(session).some((item) => item.id === caseId)) return notFound();
        if (!actsOn(session, caseId)) return forbidden();
        match(session, letter, caseId, false);
        audit(session, 'Courrier importé de MySendingBox rattaché au dossier', 'ADMINISTRATIVE');
        return done();
      }
      if (letter.status !== (ignored ? 'PENDING' : 'IGNORED')) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      letter.status = ignored ? 'IGNORED' : 'PENDING';
      audit(session, ignored ? 'Courrier importé de MySendingBox ignoré' : 'Courrier importé de MySendingBox remis parmi ceux à rattacher', 'ADMINISTRATIVE');
      return done();
    }),
  ),
  http.delete(
    '/api/letters/imports/:id/case',
    guarded<Info>(importsLetters, ({ params }, session) => {
      const letter = imports.find((known) => known.id === params.id);
      if (!letter) return notFound();
      if (letter.status !== 'MATCHED' || !letter.caseId) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      if (!readable(session).some((item) => item.id === letter.caseId)) return notFound();
      if (!actsOn(session, letter.caseId)) return forbidden();
      importedLetterUnmatched(letter.caseId, session, {
        importId: letter.id,
        channel: letter.channel,
        date: letter.date,
        tracking: letter.tracking,
        delivered: letter.delivered,
      });
      letter.status = 'PENDING';
      letter.caseId = null;
      audit(session, 'Courrier importé de MySendingBox dissocié du dossier', 'ADMINISTRATIVE');
      return done();
    }),
  ),
];
