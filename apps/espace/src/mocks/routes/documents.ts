import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATES,
  documentImportQuery,
  DOCUMENT_TRASH_DAYS,
  documentSearchQuery,
  FILE_MAX_BYTES,
  formatCents,
  handlesAsManager,
  LETTER_TEMPLATES,
  letterAmount,
  letterTotals,
  linkBody,
  needsFirstLetter,
  REMINDER_LEVELS,
  type ReminderTemplate,
  searchBody,
  creditorFileBody,
  type ComposeChannel,
  type DocumentCategory,
  type DocumentItem,
  type DocumentState,
  type TrashedDocument,
  type LetterRecipient,
  type LetterTemplate,
  type Session,
  todayInParis,
  directs,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { demoPdf } from '../demoPdf';
import { done, forbidden, guarded, notFound, readsCases } from '../http';
import { commentsStand } from './caseComments';
import { actsOn, commentedCase, readable, registerOfCase } from './cases';
import { firmText } from './settings';
import { letterFor, offeredTemplate } from './templates';

type Info = { request: Request; params: Record<string, unknown> };
/** As the API: the tone of each state of a document. */
const TONES: Record<DocumentState, DocumentItem['tone']> = { SCANNING: 'warning', BLOCKED: 'warning', TO_FILE: 'neutral', SHARED: 'marine', RECEIVED: 'info' };
const d = (
  id: string,
  category: DocumentItem['category'],
  name: string,
  title: string,
  debtor: string,
  caseId: string | null,
  creditorId: string,
  creditor: string,
  date: string,
  size: string,
  state: DocumentState,
  tracking: string,
  author: string,
  kind: DocumentItem['kind'] = 'PDF',
): DocumentItem => ({
  id,
  category,
  name,
  title,
  debtor,
  caseId,
  creditorId,
  creditor,
  date,
  size,
  kind,
  state,
  status: DOCUMENT_STATES[state],
  tone: TONES[state],
  tracking,
  author,
  auditedReading: false,
  canAct: false,
  containsAccessCode: false,
  sharedOn: state === 'SHARED' ? date : null,
  visibleToDebtor: category === 'RECEIPT',
  scannedOn: state === 'SCANNING' ? null : date,
  trash: null,
});
const seed = (): DocumentItem[] => [
  d(
    'd1',
    'FORMAL_NOTICE',
    'Mise en demeure – Charpentes Bellet.pdf',
    'MISE EN DEMEURE',
    'Charpentes Bellet',
    null,
    'md',
    'Matériaux Delta',
    '2026-11-16',
    '182 Ko',
    'TO_FILE',
    '—',
    'Camille Laurent',
  ),
  d(
    'd2',
    'REMINDER_LETTER',
    'Relance n°2 – Bâtiplus SAS.pdf',
    'RELANCE',
    'Bâtiplus SAS',
    'demo',
    'md',
    'Matériaux Delta',
    '2026-11-12',
    '96 Ko',
    'RECEIVED',
    // Its last sending: by registered letter, followed by La Poste (06/12/2026; a made-up number).
    'Lettre recommandée n° 1A01234567890 · avisée le 14/11/2026, en instance au bureau de poste',
    'Automatique',
  ),
  d(
    'd3',
    'PAYMENT_PLAN',
    'Échéancier 4 mois – SCI Les Tilleuls.pdf',
    'PLAN DE PAIEMENT',
    'SCI Les Tilleuls',
    null,
    'md',
    'Matériaux Delta',
    '2026-10-02',
    '140 Ko',
    'TO_FILE',
    '—',
    'Camille Laurent',
  ),
  d('d4', 'INVOICE', 'F-2026-0712.pdf', 'FACTURE', 'Bâtiplus SAS', 'demo', 'md', 'Matériaux Delta', '2026-08-15', '74 Ko', 'RECEIVED', '—', 'Matériaux Delta'),
  d(
    'd5',
    'EVIDENCE',
    'BL-2026-10-02 (contestation).pdf',
    'BON DE LIVRAISON',
    'Atelier Mistral',
    'mistral',
    'md',
    'Matériaux Delta',
    '2026-11-21',
    '84 Ko',
    'RECEIVED',
    '—',
    'Sophie Arnaud',
  ),
  d(
    'd6',
    'COURT',
    'Ordonnance IP – Menuiserie Arnal.pdf',
    'ORDONNANCE',
    'Menuiserie Arnal',
    null,
    'md',
    'Matériaux Delta',
    '2026-10-20',
    '320 Ko',
    'TO_FILE',
    '—',
    'Étude Garnier',
  ),
  d(
    'd7',
    'REMITTANCE',
    'Relevé de reversement – novembre.pdf',
    'RELEVÉ DE REVERSEMENT',
    '12 débiteurs',
    null,
    'md',
    'Matériaux Delta',
    '2026-11-15',
    '210 Ko',
    'TO_FILE',
    '—',
    'Automatique',
  ),
  d(
    'd8',
    'REMINDER_LETTER',
    'Proposition d’échéancier – Bâtiplus SAS.docx',
    'PROPOSITION D’ÉCHÉANCIER',
    'Bâtiplus SAS',
    'demo',
    'md',
    'Matériaux Delta',
    '2026-11-21',
    '48 Ko',
    'RECEIVED',
    '—',
    'Camille Laurent',
    'DOCX',
  ),
  d(
    'd9',
    'COURT',
    'PV saisie-attribution – Transports Lemaire.pdf',
    'PROCÈS-VERBAL',
    'Transports Lemaire',
    null,
    'tl',
    'TransAlp Leasing',
    '2026-11-17',
    '268 Ko',
    'TO_FILE',
    '—',
    'Étude Garnier',
  ),
  d(
    'd10',
    'EVIDENCE',
    'Avis de virement 20-11-2026.pdf',
    'AVIS DE VIREMENT',
    'Nordis Logistique',
    'nordis',
    'er',
    'Énergies Rhône',
    '2026-11-20',
    '62 Ko',
    'SCANNING',
    '—',
    'Nordis Logistique',
  ),
  d(
    'd11',
    'RECEIPT',
    'Quittance 12 500 € – Nordis Logistique.pdf',
    'QUITTANCE',
    'Nordis Logistique',
    'nordis',
    'er',
    'Énergies Rhône',
    '2026-11-20',
    '58 Ko',
    'SHARED',
    'Courrier simple · envoyé le 20/11/2026',
    'Automatique',
  ),
];
let ITEMS = seed();
/** The signed acknowledgment of the exchange « Premier courrier recommandé » of the demonstration case (mocks/routes/cases.ts). */
const DEMO_ACKNOWLEDGMENT = 'ar-0142';
/** Who filed a document of the demonstration, and when (« Rattacher à un dossier »): its history says it. */
const filed = new Map<string, { at: string; who: string }>();
/** Back to the demonstration as it was: a document filed by a test is to be filed again. */
export const resetDocuments = () => {
  ITEMS = seed();
  filed.clear();
  TRASH.length = 0;
};
/** « Corbeille » (17/12/2026): what was put there, with who did it and when. */
const TRASH: { item: DocumentItem; on: string; by: string }[] = [];
/** As the API (`app.may_trash`): the Director, the manager, the Developer for the Director. */
const mayTrash = (session: Session) => directs(session.role) || handlesAsManager(session);
/** As `app.trash_reader`: a case one acts on, or a document to file one sees. */
const trashReader = (session: Session, item: DocumentItem) =>
  item.caseId ? actsOn(session, item.caseId) : handlesAsManager(session) || item.author === `${session.firstName} ${session.lastName}`;
/** As `app.trash_refusal`: being scanned, communicated, or a proof (sent, a receipt, the accounting). */
const trashOf = (session: Session, item: DocumentItem): DocumentItem['trash'] => {
  if (!mayTrash(session) || !trashReader(session, item)) return null;
  if (item.state === 'SCANNING') return 'NOT_SCANNED';
  if (item.sharedOn || item.visibleToDebtor) return 'COMMUNICATED';
  if (item.category === 'RECEIPT' || item.category === 'REMITTANCE' || item.tracking !== '—') return 'KEPT_AS_PROOF';
  return 'ALLOWED';
};
const plusDays = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** « Documents » of a case counts them as the API (`documentCount`): those filed in it, dropped ones included. */
export const documentCountOf = (caseId: string) => ITEMS.filter((item) => item.caseId === caseId).length;
/** A case that took the last document it will take (settled or lost), as the API checks `closed_on`. */
const CLOSED = new Set(['SETTLED', 'LOST']);
const r = (
  caseId: string,
  name: string,
  contact: string,
  address: string[],
  creditor: string,
  reference: string,
  lastReminder: string,
  interest: number,
  invoices: [string, string, number][],
  isIndividual = false,
  firstLetter: LetterRecipient['firstLetter'] = { reference: reference.replace(/^LGR-(\d{4})-0/, 'LR-$1-'), date: '2026-09-15' },
): LetterRecipient => ({
  caseId,
  name,
  contact,
  address,
  creditor,
  reference,
  isIndividual,
  settled: false,
  lastReminder,
  // Long enough ago in the demonstration: a reminder may leave.
  lastSending: { channel: firstLetter ? 'EMAIL' : 'REGISTERED_LETTER', on: lastReminder, freeOn: null },
  firstLetter,
  interest,
  invoices: invoices.map(([number, due, euros]) => ({ number, due, amount: euros * 100 })),
  // Read from the case when the list is served (question 342).
  register: null,
});
const RECIPIENTS = [
  r('demo', 'Bâtiplus SAS', 'M. Julien Ferrand', ['12 rue des Artisans', '69007 Lyon'], 'Matériaux Delta', 'LGR-2026-00142', '2026-11-12', 136600, [
    ['F-2026-0712', '2026-09-14', 18600],
    ['F-2026-0745', '2026-09-27', 16400],
    ['F-2026-0790', '2026-10-10', 13200],
  ]),
  r('helio', 'Groupe Hélio', 'Mme Nadia Roussel', ['8 avenue Jean-Jaurès', '75019 Paris'], 'Médiatel', 'LGR-2026-00151', '2026-11-12', 62000, [
    ['F-2026-0655', '2026-10-13', 21500],
    ['F-2026-0702', '2026-10-20', 15250],
  ]),
  r('valmont', 'Garage Valmont', 'M. Paul Valmont', ['45 route de Lyon', '38000 Grenoble'], 'TransAlp Leasing', 'LGR-2026-00098', '2026-10-28', 58000, [
    ['L-2026-0118', '2026-08-16', 5975],
    ['L-2026-0131', '2026-09-16', 5975],
    ['L-2026-0144', '2026-10-16', 5975],
    ['L-2026-0157', '2026-11-16', 5975],
  ]),
  r('durand', 'Fromagerie Durand', 'M. Marc Durand', ['3 place du Marché', '71000 Mâcon'], 'Énergies Rhône', 'LGR-2026-00181', '2026-11-03', 8400, [
    ['F-2026-0902', '2026-10-31', 3120],
    ['F-2026-0927', '2026-11-07', 3120],
  ]),
  r(
    'meunier',
    'Paul Meunier',
    'M. Paul Meunier',
    ['7 impasse des Lilas', '69003 Lyon'],
    'Crédit Horizon',
    'LGR-2026-00203',
    '2026-11-10',
    1900,
    [['CH-2026-0871', '2026-11-03', 2150]],
    true,
    null,
  ),
];
/** The whole firm as the mockup counts it: shown while nothing narrows the list of a colleague who sees every case. */
const MOCKUP_COUNTS = { REMINDER_LETTER: 1284, FORMAL_NOTICE: 212, PAYMENT_PLAN: 96, INVOICE: 1386, EVIDENCE: 318, COURT: 74, REMITTANCE: 112, RECEIPT: 148 };
/** Letters and digits, without accents or capitals: how PostgreSQL compares a search (`unaccent`, `ILIKE`). */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** As the API: the name of the file, its title, the debtor, the creditor, the reference of the case and its invoices. */
const found = (query: string, item: DocumentItem) => {
  const text = plain(query.trim());
  if (!text) return true;
  const recipient = RECIPIENTS.find((entry) => entry.caseId === item.caseId);
  return [item.name, item.title, item.debtor, item.creditor, recipient?.reference ?? '', ...(recipient?.invoices.map((invoice) => invoice.number) ?? [])].some(
    (field) => plain(field).includes(text),
  );
};
/** What the file of a document of the demonstration shows: its heading, then a second page. */
const pagesOf = (item: DocumentItem): [number, string][][] => [
  [
    [20, 'LEGAREC'],
    [10, 'Cabinet de recouvrement amiable'],
    [16, item.title],
    [11, `Le ${item.date.split('-').reverse().join('/')}`],
    [11, `Débiteur : ${item.debtor}`],
    [11, `Pour le compte de ${item.creditor}`],
    [10, 'Document de démonstration : le fichier réel s’affiche ici, page par page.'],
  ],
  [
    [14, 'Page 2'],
    [11, 'Suite du document de démonstration.'],
  ],
];
const onDocument = guarded<Info>(readsCases, ({ params }, session) => {
  const item = ITEMS.find((entry) => entry.id === params.id);
  if (!item) return notFound();
  const own = readable(session).find((entry) => entry.id === item.caseId);
  // As the API: on a case one acts on, and clean; shared, its state says it.
  if (!item.caseId) return HttpResponse.json({ code: 'TO_FILE' }, { status: 409 });
  if (!own) return notFound();
  if (!actsOn(session, own.id)) return forbidden();
  if (item.state === 'SCANNING' || item.state === 'BLOCKED') return HttpResponse.json({ code: 'NOT_SCANNED' }, { status: 409 });
  if (!item.sharedOn)
    Object.assign(item, { sharedOn: new Date().toISOString().slice(0, 10), state: 'SHARED', status: DOCUMENT_STATES.SHARED, tone: TONES.SHARED });
  return done();
});

/**
 * A document to file that this person may file, as the API: the documents to file of the demonstration are seen by the
 * manager, the Developer for the Director and the Director (the API shows them to the manager, to the Developer under the
 * administrative delegation for the Director, question 410, and to their sender); a filed or blocked one has changed.
 */
const toFile = (id: unknown, session: Session): DocumentItem | Response => {
  const item = ITEMS.find((entry) => entry.id === id);
  if (!item || (!item.caseId && session.role === 'CLAIMS_OFFICER')) return notFound();
  if (item.caseId || item.state === 'BLOCKED') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
  return item;
};

const BATCH_CREDITORS = [
  { id: 'md', name: 'Matériaux Delta' },
  { id: 'er', name: 'Énergies Rhône' },
  { id: 'mt', name: 'Médiatel' },
  { id: 'tl', name: 'TransAlp Leasing' },
];
/** Share of the portfolio kept by each filter of the demonstration. */
const batchOf = (creditor: string, age: string) => {
  const part = { md: 0.34, er: 0.26, mt: 0.21, tl: 0.11, ch: 0.08 }[creditor] ?? 1;
  const share = { '0-30': 0.6, '60+': 0.45 }[age] ?? 1;
  const scale = (value: number) => Math.round(value * part * share);
  return { debtors: scale(38), invoices: scale(162), amount: scale(214380) * 100, withoutFirstLetter: scale(3) };
};
/** The types a file may be announced with, as the API accepts them. */
const KINDS: Partial<Record<string, DocumentItem['kind']>> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
};
const EXTENSIONS: Record<DocumentItem['kind'], string> = { PDF: 'pdf', DOCX: 'docx', PNG: 'png', JPEG: 'jpg' };
/** As the API: the text of a PDF as words, where an invoice number counts with one digit and 6 letters or digits at least. */
const words = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/gu, ' ')} `;
const writes = (content: string, number: string) =>
  /\d/u.test(number) && number.replace(/[^A-Za-z0-9]/gu, '').length >= 6 && content.includes(` ${words(number).trim()} `);
/** « 74 Ko », « 1,2 Mo »: the size of a document as the API writes it. */
const sizeOf = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 ** 2).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
export const documentHandlers = [
  // « Tous les documents », as the API (06/12/2026): filters in the URL, the search in the body, one page at a time.
  http.post(
    '/api/documents/search',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const filters = documentSearchQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      const body = searchBody.safeParse(await request.json().catch(() => null));
      if (!filters.success || !body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { category, creditor, state, case: caseId, sort, page, size } = filters.data;
      const own = new Set(readable(session).map((item) => item.id));
      const officer = session.role === 'CLAIMS_OFFICER';
      const visible = officer ? ITEMS.filter((item) => item.caseId && own.has(item.caseId)) : ITEMS;
      const base = visible.filter(
        (item) =>
          (caseId === 'all' || item.caseId === caseId) &&
          (creditor === 'all' || item.creditorId === creditor) &&
          (state === 'all' || item.state === state) &&
          found(body.data.query, item),
      );
      const shown = base
        .filter((item) => category === 'all' || item.category === category)
        .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'fr') : b.date.localeCompare(a.date) || b.id.localeCompare(a.id)));
      const last = Math.max(1, Math.ceil(shown.length / size));
      const current = Math.min(page, last);
      const items = shown.slice((current - 1) * size, current * size);
      return HttpResponse.json({
        // The formal notice left with the access code (question 118): that its original exists is said to the Director alone.
        // As the API: a file read without acting on its case, or on none, is noted in the audit (06/12/2026).
        items: items.map((item) => ({
          ...item,
          auditedReading: !item.caseId || !actsOn(session, item.caseId),
          canAct: !!item.caseId && actsOn(session, item.caseId),
          trash: trashOf(session, item),
          ...(directs(session.role) && item.id === 'd1' ? { sealedOriginal: true } : {}),
        })),
        found: shown.length,
        page: current,
        total: officer ? visible.length : 3630,
        size: officer ? '1,1 Mo' : '2,4 Go',
        counts:
          !officer && caseId === 'all' && creditor === 'all' && state === 'all' && !body.data.query.trim()
            ? MOCKUP_COUNTS
            : Object.fromEntries(
                (Object.keys(DOCUMENT_CATEGORIES) as DocumentCategory[]).map((key) => [key, base.filter((item) => item.category === key).length]),
              ),
      });
    }),
  ),
  http.post(
    '/api/documents/import',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const query = documentImportQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!query.success || bytes.byteLength === 0 || bytes.byteLength > FILE_MAX_BYTES) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { caseId } = query.data;
      // Dropped in « Documents » of a case (13/12/2026), as the API: the case is checked before the file is read.
      const target = caseId === undefined ? undefined : readable(session).find((entry) => entry.id === caseId);
      if (caseId !== undefined) {
        if (!target) return notFound();
        if (!actsOn(session, target.id)) return forbidden();
        if (CLOSED.has(target.status)) return HttpResponse.json({ code: 'CASE_CLOSED' }, { status: 409 });
      }
      const kind = KINDS[(request.headers.get('content-type') ?? '').toLowerCase()];
      if (!kind) return HttpResponse.json({ code: 'REFUSED' }, { status: 415 });
      if (!target) {
        const status = actsOn(session, 'demo') ? 'ATTACHED' : 'TO_FILE';
        audit(session, status === 'ATTACHED' ? 'Document importé et rattaché à un dossier' : 'Document importé, à classer');
        return HttpResponse.json({ id: crypto.randomUUID(), status });
      }
      // In that case alone: an invoice of the case when its text names exactly one of them (question 271), evidence otherwise.
      const content = kind === 'PDF' ? words(new TextDecoder('latin1').decode(bytes.subarray(0, 2 * 1024 * 1024))) : ' ';
      const named = (RECIPIENTS.find((entry) => entry.caseId === target.id)?.invoices ?? []).filter((invoice) => writes(content, invoice.number));
      const today = todayInParis();
      const id = crypto.randomUUID();
      ITEMS.push(
        d(
          id,
          named.length === 1 ? 'INVOICE' : 'EVIDENCE',
          `Document importé le ${today.split('-').reverse().join('/')}.${EXTENSIONS[kind]}`,
          'Document importé',
          target.name,
          target.id,
          target.creditorId,
          target.creditor,
          today,
          sizeOf(bytes.byteLength),
          'SCANNING',
          '—',
          `${session.firstName} ${session.lastName}`,
          kind,
        ),
      );
      audit(session, 'Document importé et rattaché à un dossier');
      return HttpResponse.json({ id, status: 'ATTACHED' });
    }),
  ),
  http.post('/api/documents/:id/share', onDocument),
  // « Dossier remis au créancier » (question 485), as the API: no comment but those chosen, filed unshared; written at once here.
  http.post(
    '/api/cases/:id/creditor-files',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const found = commentedCase(params.id, session);
      const target = readable(session).find((entry) => entry.id === params.id);
      if (!found || !target) return notFound();
      if (!found.canAct) return forbidden();
      const parsed = creditorFileBody.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['comments'] }, { status: 422 });
      const { comments } = parsed.data;
      if (!commentsStand(target.id, comments)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const id = crypto.randomUUID();
      ITEMS.push({
        ...d(
          id,
          'EVIDENCE',
          `dossier-creancier-${target.reference}.pdf`,
          `Dossier pour le créancier ${target.reference}`,
          target.name,
          target.id,
          target.creditorId,
          target.creditor,
          todayInParis(),
          '96 Ko',
          'RECEIVED',
          '—',
          `${session.firstName} ${session.lastName}`,
        ),
        creditorFile: { comments: comments.length },
      });
      const count = comments.length;
      found.note(
        'Préparation du dossier pour le créancier',
        count === 0 ? 'Sans commentaire interne' : `Avec ${count} ${count > 1 ? 'commentaires internes' : 'commentaire interne'}`,
      );
      audit(session, `Dossier pour le créancier préparé : ${count} commentaires internes inclus`);
      return HttpResponse.json({ id });
    }),
  ),
  http.get(
    '/api/cases/:id/creditor-files/:fileId',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = readable(session).some((entry) => entry.id === params.id) && ITEMS.find((entry) => entry.id === params.fileId && entry.caseId === params.id);
      return item && item.creditorFile ? HttpResponse.json({ status: 'READY', failure: null, documentId: item.id }) : notFound();
    }),
  ),
  // « Corbeille » (17/12/2026), as the API: put there, given back, listed with the day each is erased.
  http.post(
    '/api/documents/:id/trash',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = ITEMS.find((entry) => entry.id === params.id);
      const own = item?.caseId ? readable(session).some((entry) => entry.id === item.caseId) : !!item && session.role !== 'CLAIMS_OFFICER';
      if (!item || !own) return notFound();
      const trash = trashOf(session, item);
      if (!trash) return forbidden();
      if (trash !== 'ALLOWED') return HttpResponse.json({ code: trash }, { status: 409 });
      ITEMS = ITEMS.filter((entry) => entry !== item);
      TRASH.unshift({ item, on: todayInParis(), by: `${session.firstName} ${session.lastName}` });
      audit(session, 'Document mis à la corbeille');
      return done();
    }),
  ),
  http.post(
    '/api/documents/:id/restore',
    guarded<Info>(readsCases, ({ params }, session) => {
      const kept = TRASH.find((entry) => entry.item.id === params.id);
      if (!kept || !mayTrash(session) || !trashReader(session, kept.item)) return notFound();
      TRASH.splice(TRASH.indexOf(kept), 1);
      ITEMS.push(kept.item);
      audit(session, 'Document restauré de la corbeille');
      return done();
    }),
  ),
  http.get(
    '/api/documents/trash',
    guarded<Info>(readsCases, (_info, session) =>
      HttpResponse.json({
        items: mayTrash(session)
          ? TRASH.filter((entry) => trashReader(session, entry.item)).map(({ item, on, by }): TrashedDocument => ({
              id: item.id,
              category: item.category,
              name: item.name,
              title: item.title,
              kind: item.kind,
              size: item.size,
              debtor: item.debtor,
              creditor: item.creditor,
              caseId: item.caseId,
              trashedOn: on,
              trashedBy: by,
              erasedOn: plusDays(on, DOCUMENT_TRASH_DAYS + 1),
            }))
          : [],
      }),
    ),
  ),
  // « Rattacher à un dossier » (06/12/2026): the open cases one acts on that the words find (in the body), then the one chosen.
  http.post(
    '/api/documents/:id/cases',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const item = toFile(params.id, session);
      if (item instanceof Response) return item;
      const body = searchBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const words = plain(body.data.query.trim());
      if (words.length < 2) return HttpResponse.json({ items: [] });
      return HttpResponse.json({
        items: readable(session)
          .filter(
            (entry) =>
              actsOn(session, entry.id) &&
              !CLOSED.has(entry.status) &&
              [entry.name, entry.reference, entry.identifier, entry.creditor].some((text) => plain(text).includes(words)),
          )
          .slice(0, 8)
          .map((entry) => ({ id: entry.id, debtor: entry.name, identifier: entry.identifier, creditor: entry.creditor, reference: entry.reference })),
      });
    }),
  ),
  http.post(
    '/api/documents/:id/attach',
    guarded<Info>(readsCases, async ({ params, request }, session) => {
      const item = toFile(params.id, session);
      if (item instanceof Response) return item;
      const body = linkBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const target = readable(session).find((entry) => entry.id === body.data.caseId);
      if (!target) return notFound();
      if (!actsOn(session, target.id)) return forbidden();
      if (CLOSED.has(target.status)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      const state: DocumentState = item.state === 'TO_FILE' ? 'RECEIVED' : item.state;
      Object.assign(item, {
        caseId: target.id,
        debtor: target.name,
        creditorId: target.creditorId,
        creditor: target.creditor,
        state,
        status: DOCUMENT_STATES[state],
        tone: TONES[state],
      });
      filed.set(item.id, { at: new Date().toISOString(), who: `${session.firstName} ${session.lastName}` });
      audit(session, 'Document à classer rattaché à un dossier');
      return done();
    }),
  ),
  // A clean file under a neutral name; the demonstration gives the same one for each document.
  http.get(
    '/api/documents/:id/file',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = ITEMS.find((entry) => entry.id === params.id);
      if (!item || (item.caseId && !readable(session).some((entry) => entry.id === item.caseId))) return notFound();
      // As the API: nothing before the antivirus found it clean.
      if (item.state === 'SCANNING' || item.state === 'BLOCKED') return HttpResponse.json({ code: 'NOT_SCANNED' }, { status: 409 });
      if (item.kind !== 'PDF')
        return new HttpResponse('PK', {
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'content-disposition': 'attachment; filename="document.docx"',
          },
        });
      return new HttpResponse(demoPdf(pagesOf(item)), {
        headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="document.pdf"' },
      });
    }),
  ),
  // A proof of sending of the demonstration (11/12/2026), each reading noted in the audit.
  http.get(
    '/api/documents/:id/proof',
    guarded<Info>(readsCases, ({ params }, session) => {
      const title = { [DEMO_ACKNOWLEDGMENT]: 'AVIS DE RÉCEPTION SIGNÉ', 'depot-0142': 'PREUVE DE DÉPÔT', d2: 'RELANCE' }[String(params.id)];
      if (!title || !readable(session).some((entry) => entry.id === 'demo')) return notFound();
      audit(session, 'Preuve d’envoi consultée ou téléchargée');
      return new HttpResponse(
        demoPdf([
          [
            [20, 'LEGAREC'],
            [16, title],
            [11, 'Débiteur : Bâtiplus SAS'],
          ],
        ]),
        { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="preuve-envoi.pdf"' } },
      );
    }),
  ),
  // The original that carried the access code: the Director alone, each reading noted in the audit.
  http.get(
    '/api/documents/:id/original',
    guarded<Info>(readsCases, ({ params }, session) => {
      if (!directs(session.role)) return forbidden();
      if (params.id !== 'd1') return notFound();
      audit(session, 'Original avec code d’accès consulté');
      return new HttpResponse('%PDF-1.4\n%%EOF\n', {
        headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="original.pdf"' },
      });
    }),
  ),
  // Its life as the API tells it: the arrival, the analysis, then the sendings; the audit for the Director alone.
  http.get(
    '/api/documents/:id/history',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = ITEMS.find((entry) => entry.id === params.id);
      if (!item || (item.caseId && !readable(session).some((entry) => entry.id === item.caseId))) return notFound();
      const at = (time: string) => `${item.date}T${time}:00.000Z`;
      return HttpResponse.json({
        items: [
          { at: at('08:12'), title: 'Document généré', who: item.author === 'Automatique' ? null : item.author, tone: 'info' },
          { at: at('08:13'), title: 'Analysé : aucune menace', who: null, tone: 'success' },
          ...(directs(session.role) ? [{ at: at('09:40'), title: 'Téléchargé hors de ses dossiers', who: 'Directeur', tone: 'neutral' }] : []),
          ...(filed.has(item.id) ? [{ ...filed.get(item.id)!, title: 'Rattaché au dossier', tone: 'info' }] : []),
        ],
      });
    }),
  ),
  // Posted to the debtor as a plain letter (question 210): a document of a case one acts on; one to file is refused.
  http.post(
    '/api/documents/:id/send',
    guarded<Info>(readsCases, ({ params }, session) => {
      const item = ITEMS.find((entry) => entry.id === params.id);
      if (!item) return notFound();
      if (!item.caseId) return HttpResponse.json({ code: 'TO_FILE' }, { status: 409 });
      const own = readable(session).find((entry) => entry.id === item.caseId);
      if (!own) return notFound();
      if (!actsOn(session, own.id)) return forbidden();
      // « Dossier remis au créancier » (question 485): never to the debtor.
      if (item.creditorFile) return HttpResponse.json({ code: 'CREDITOR_FILE' }, { status: 409 });
      if (item.kind !== 'PDF') return HttpResponse.json({ code: 'NOT_PDF' }, { status: 409 });
      return done();
    }),
  ),
  http.get(
    '/api/documents/compose',
    guarded<Info>(readsCases, ({ request }, session) => {
      const allowed = readable(session)
        .filter((item) => session.role !== 'DIRECTOR' || item.officerId === session.userId)
        .map((item) => item.id);
      const params = new URL(request.url).searchParams;
      return HttpResponse.json({
        firm: { name: 'LEGAREC', address: '[ADRESSE DU CABINET]', phone: '01 87 88 02 98', siren: '[SIREN]' },
        recipients: RECIPIENTS.filter((item) => allowed.includes(item.caseId)).map((item) => ({ ...item, register: registerOfCase(item.caseId) })),
        // Prices of the demonstration: the API gives those MySendingBox answered.
        postage: { LETTER: { price: 150, on: '2026-11-27' }, REGISTERED_LETTER: { price: 700, on: '2026-11-27' } },
        // A grouped sending: the manager's, and the Developer's for the Director (question 410), as the API.
        batch: handlesAsManager(session) ? { creditors: BATCH_CREDITORS, ...batchOf(params.get('creditor') ?? '', params.get('age') ?? '') } : null,
      });
    }),
  ),
  http.post(
    '/api/documents/compose',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { caseIds, filters, expected, template, channel } = (await request.json()) as {
        caseIds: string[] | null;
        filters: { creditor: string; age: string } | null;
        expected?: number;
        template?: string;
        channel?: string;
      };
      // A template hidden or removed in Paramètres › Modèles is no longer offered (05/12/2026).
      const code = LETTER_TEMPLATES[template as keyof typeof LETTER_TEMPLATES]?.slug;
      if (code && !offeredTemplate(code)) return HttpResponse.json({ code: 'TEMPLATE_HIDDEN' }, { status: 409 });
      // Every case of these lists still has a balance.
      if (template === 'CLEARANCE') return HttpResponse.json({ code: 'NOT_SETTLED' }, { status: 422 });
      if (!caseIds) {
        if (!handlesAsManager(session)) return forbidden();
        const batch = batchOf(filters?.creditor ?? '', filters?.age ?? '');
        // As the API: whoever has no first letter is left out of what waits for it (question 83).
        const waits = needsFirstLetter(template as LetterTemplate, (channel ?? 'DOWNLOAD') as ComposeChannel);
        const count = batch.debtors - (waits ? batch.withoutFirstLetter : 0);
        return filters && count > 0 && count === expected
          ? HttpResponse.json({ queued: count, skipped: [] })
          : HttpResponse.json({ code: 'SELECTION_CHANGED' }, { status: 409 });
      }
      const allowed = readable(session)
        .filter((item) => session.role !== 'DIRECTOR' || item.officerId === session.userId)
        .map((item) => item.id);
      return caseIds.every((id) => allowed.includes(id)) ? HttpResponse.json({ queued: caseIds.length, skipped: [] }) : forbidden();
    }),
  ),
  // The debtors found by their words, or the one of a case, among those one acts on (26/12/2026).
  http.post(
    '/api/documents/compose/recipients',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { caseId, query } = (await request.json()) as { caseId?: string; query?: string };
      const text = plain(query ?? '');
      const items = RECIPIENTS.filter((item) => actsOn(session, item.caseId)).filter((item) =>
        caseId
          ? item.caseId === caseId
          : [item.name, item.creditor, item.reference, ...item.invoices.map((one) => one.number)].some((field) => plain(field).includes(text)),
      );
      return HttpResponse.json({ items: items.map((item) => ({ ...item, register: registerOfCase(item.caseId) })) });
    }),
  ),
  // The e-mail of a reminder, written as the API writes it, with the figures of this debtor; the access code masked.
  http.post(
    '/api/documents/compose/email',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { template, caseId, recipient } = (await request.json()) as { template: ReminderTemplate; caseId: string; recipient?: string };
      const item = RECIPIENTS.find((entry) => entry.caseId === caseId);
      if (!item) return notFound();
      if (!actsOn(session, caseId)) return forbidden();
      const refused = (refusal: string) => HttpResponse.json({ subject: null, html: null, text: null, refusal });
      if (!item.firstLetter) return refused('NO_FIRST_LETTER');
      if (recipient !== undefined && !recipient.includes('@')) return refused('UNKNOWN_RECIPIENT');
      const level = REMINDER_LEVELS[template];
      const { indemnity } = letterTotals(item, level >= 2);
      const money = (cents: number) => formatCents(cents, { decimals: 'always' });
      const day = (iso: string) => iso.split('-').reverse().join('/');
      const { renderEmail } = await import('@legarec/documents');
      const count = item.invoices.length;
      const lines = item.invoices.map((invoice) => ({ invoice, fees: level >= 2 ? Math.round(indemnity / count) : 0 }));
      const email = await renderEmail(
        `reminder-${level}`,
        {
          case: {
            reference: item.reference,
            total_due: money(lines.reduce((sum, { invoice, fees }) => sum + invoice.amount + fees, 0)),
            access_code: 'QZXW',
          },
          creditor: { name: item.creditor },
          debtor: { company_name: item.name, siren: '732 829 007' },
          invoices: lines.map(({ invoice, fees }) => ({
            number: invoice.number,
            issue_date: day(new Date(Date.parse(invoice.due) - 30 * 86_400_000).toISOString().slice(0, 10)),
            due_date: day(invoice.due),
            principal: money(invoice.amount),
            ...(fees > 0 ? { indemnity: money(fees) } : {}),
            total: money(invoice.amount + fees),
          })),
        },
        {
          firm_name: firmText('name'),
          firm_siren: firmText('siren'),
          phone: firmText('phone'),
          phone_href: firmText('phone'),
          collection_email: 'recouvrement@legarec.fr',
          support_email: 'support@legarec.fr',
          portal_url: 'https://paiement.legarec.fr',
          portal_label: 'paiement.legarec.fr',
          account_holder: firmText('holder'),
          iban: firmText('iban'),
          bic: firmText('bic'),
          cheque_payee: firmText('chequePayee'),
          cheque_address: firmText('chequeAddress'),
          plan_approval_threshold: firmText('duration') || '12',
          firm_address: firmText('address'),
          website_url: 'https://www.legarec.fr',
          website_label: 'www.legarec.fr',
        },
      );
      const masked = (body: string) => body.replace(/\bQZXW\b/gu, '••••');
      return HttpResponse.json({ subject: email.subject, html: masked(email.html), text: masked(email.text), refusal: null });
    }),
  ),
  // The letter as it would leave: the template in service, with this debtor and these invoices; or the rule that stops it.
  http.post(
    '/api/documents/compose/preview',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { template, caseId, channel, delay, highlight } = (await request.json()) as {
        template: LetterTemplate;
        caseId: string;
        channel: ComposeChannel;
        delay: number;
        highlight: boolean;
      };
      const item = RECIPIENTS.find((entry) => entry.caseId === caseId);
      if (!item) return notFound();
      if (!actsOn(session, caseId)) return forbidden();
      const refused = (refusal: string) => HttpResponse.json({ html: null, refusal, amount: null });
      if (template === 'CLEARANCE' && !item.settled) return refused('NOT_SETTLED');
      if ((template === 'FIRM' || template === 'FORMAL_NOTICE') && !item.firstLetter) return refused('NO_FIRST_LETTER');
      const { principal, interest, indemnity } = letterTotals(item, template !== 'FRIENDLY');
      const amount = letterAmount(template, item, true);
      const money = (cents: number) => formatCents(cents, { decimals: 'always' });
      const day = (iso: string) => iso.split('-').reverse().join('/');
      const limit = new Date(Date.now() + delay * 86_400_000).toISOString().slice(0, 10);
      const html = letterFor(
        LETTER_TEMPLATES[template].slug,
        {
          'dossier.reference': item.reference,
          ...(item.firstLetter
            ? { 'dossier.premier_courrier_reference': item.firstLetter.reference, 'dossier.premier_courrier_date': day(item.firstLetter.date) }
            : {}),
          'debiteur.raison_sociale': item.name,
          'debiteur.adresse': item.address.join('\n'),
          'debiteur.contact': item.contact,
          'creance.principal': money(principal),
          'creance.interets': money(interest),
          'creance.indemnites': money(indemnity),
          'creance.total': money(amount),
          'creance.factures': item.invoices.map((invoice) => invoice.number).join(', '),
          'creancier.nom': item.creditor,
          'date.limite': day(limit),
        },
        item.invoices.map((invoice) => ({ numero: invoice.number, date: day(invoice.due), echeance: day(invoice.due), montant: money(invoice.amount) })),
        channel === 'REGISTERED_LETTER' ? 'Lettre recommandée avec accusé de réception' : 'Lettre simple',
        highlight,
      );
      return HttpResponse.json({ html, refusal: html ? null : 'NOT_AVAILABLE', amount: html ? amount : null });
    }),
  ),
  http.post(
    '/api/documents/compose/draft',
    guarded<Info>(readsCases, async ({ request }, session) => {
      const { caseId } = (await request.json()) as { caseId: string };
      return actsOn(session, caseId) ? done() : forbidden();
    }),
  ),
];
