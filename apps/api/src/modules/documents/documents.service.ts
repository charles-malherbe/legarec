import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_SENDING_REFUSALS,
  DOCUMENT_STATES,
  DOCUMENT_TRASH_DAYS,
  documentTrashRefusal,
  documentSendingRefusal,
  type DocumentCases,
  type DocumentCategory,
  type DocumentHistory,
  type DocumentItem,
  type DocumentList,
  type DocumentSearch,
  type DocumentState,
  type DocumentTrash,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Database, type Transaction } from '../../platform/database/database';
import { containing, sql } from '../../platform/database/sql';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf, sizeText } from '../../platform/format';
import { Outbox } from '../../platform/queue/outbox';
import { Storage } from '../../platform/storage/storage';
import { InternalKeys } from '../vault/internal-keys';
import { CasesService } from '../cases/cases.service';
import { SendingsService } from '../reminders/sendings.service';
import { sealedBinding } from './sealed';
import { checkFile, CONTENT_TYPES, readableText, type FileKind } from './file-type';

/** « Corbeille », at most: far more than 30 days of documents put there by mistake. */
const TRASH_SHOWN = 500;
const trashOf = (value: string | null): DocumentItem['trash'] => (value === 'ALLOWED' ? 'ALLOWED' : value === null ? null : documentTrashRefusal.parse(value));
/** Documents a search finds, at most: beyond, its words are too common to tell anything apart. */
const MATCHED = 5_000;
/**
 * « Historique » of a document, at most: its last sendings and its last readings (14/12/2026: the most recent ones, where
 * the oldest were kept before); the page shows them in pages.
 */
const HISTORY_SENDINGS = 100;
const HISTORY_READINGS = 200;
/** Cases offered to a document to file, of those its search finds. */
const CASES_OFFERED = 8;
/** A document posted as it is: what MySendingBox prints in one letter, far above a letter of a few pages. */
export const SENT_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const EXTENSIONS: Record<FileKind, string> = { PDF: 'pdf', DOCX: 'docx', PNG: 'png', JPEG: 'jpg' };
/** A number of an invoice written in the file, as a word of it; too short or without a digit, it proves nothing. */
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/gu, ' ');
const telling = (number: string) => /\d/u.test(number) && number.replace(/[^A-Za-z0-9]/gu, '').length >= 6;
const written = (content: string, number: string) => telling(number) && content.includes(` ${plain(number).trim()} `);
/** Read for the invoice numbers: the first 2 Mo of the text. */
const READ_FOR_NUMBERS = 2 * 1024 * 1024;
/** Where an imported file goes: a case, the invoice of that case it copies (question 271), and its category. */
interface Filing {
  caseId: string;
  creditorId: string;
  invoiceId: string | null;
  category: 'INVOICE' | 'EVIDENCE';
}

interface Shown {
  state: DocumentState;
  status: string;
  tone: DocumentItem['tone'];
}
const TONES: Record<DocumentState, DocumentItem['tone']> = { SCANNING: 'warning', BLOCKED: 'warning', TO_FILE: 'neutral', SHARED: 'marine', RECEIVED: 'info' };
const stateOf = (row: { scanStatus: string; caseId: string | null; sharedWithCreditorAt: Date | null }): Shown => {
  const state: DocumentState =
    row.scanStatus === 'PENDING'
      ? 'SCANNING'
      : row.scanStatus !== 'CLEAN'
        ? 'BLOCKED'
        : !row.caseId
          ? 'TO_FILE'
          : row.sharedWithCreditorAt
            ? 'SHARED'
            : 'RECEIVED';
  return { state, status: DOCUMENT_STATES[state], tone: TONES[state] };
};
type Where = NonNullable<NonNullable<Parameters<Transaction['document']['count']>[0]>['where']>;
/** « Statut » of the list: the same rules as `stateOf`, as PostgreSQL filters them. */
const STATE_WHERE: Record<DocumentState, Where> = {
  SCANNING: { scanStatus: 'PENDING' },
  BLOCKED: { scanStatus: { in: ['INFECTED', 'FAILED'] } },
  TO_FILE: { scanStatus: 'CLEAN', caseId: null },
  SHARED: { scanStatus: 'CLEAN', caseId: { not: null }, sharedWithCreditorAt: { not: null } },
  RECEIVED: { scanStatus: 'CLEAN', caseId: { not: null }, sharedWithCreditorAt: null },
};
/** « 18/11/2026 », in the time zone of the firm. */
const dayText = (date: Date) => dayOf(date).split('-').reverse().join('/');
const CHANNELS = { EMAIL: ['E-mail', ''], LETTER: ['Courrier simple', ''], REGISTERED_LETTER: ['Lettre recommandée', 'e'] } as const;
interface LastSending {
  channel: keyof typeof CHANNELS;
  status: 'QUEUED' | 'SENT' | 'FAILED' | 'UNCERTAIN';
  createdAt: Date;
  sentAt: Date | null;
  presentedAt: Date | null;
  deliveredAt: Date | null;
  undeliveredAt: Date | null;
  undeliveredReason: string | null;
  trackingNumber: string | null;
}
/** Why a sending did not arrive, as MySendingBox, La Poste or Resend said it. */
const UNDELIVERED: Record<string, string> = {
  RETURNED: 'retour à l’expéditeur',
  WRONG_ADDRESS: 'adresse erronée',
  LOST: 'perte par La Poste',
  CANCELED: 'annulation chez MySendingBox',
  HARD_BOUNCE: 'adresse rejetée',
  BOUNCE: 'rejet temporaire',
  SUPPRESSED: 'adresse écartée par Resend',
};
/**
 * « Suivi »: the last sending of the document, as `sendings` says it; a registered letter with the number La Poste tracks
 * it by (06/12/2026), to be copied, never a link.
 */
export const trackingOf = (last: LastSending | undefined): string => {
  if (!last) return '—';
  const [name, e] = CHANNELS[last.channel];
  const channel = last.trackingNumber ? `${name} n° ${last.trackingNumber}` : name;
  if (last.deliveredAt) return `${channel} · distribué${e} le ${dayText(last.deliveredAt)}`;
  if (last.undeliveredAt) {
    const why =
      last.undeliveredReason === 'PROVIDER_FAILED'
        ? `échec chez ${last.channel === 'EMAIL' ? 'Resend' : 'MySendingBox'}`
        : (UNDELIVERED[last.undeliveredReason ?? ''] ?? null);
    return `${channel} · non distribué${e} le ${dayText(last.undeliveredAt)}${why ? ` (${why})` : ''}`;
  }
  if (last.presentedAt) return `${channel} · avisé${e} le ${dayText(last.presentedAt)}, en instance au bureau de poste`;
  if (last.status === 'SENT') return `${channel} · envoyé${e} le ${dayText(last.sentAt ?? last.createdAt)}`;
  if (last.status === 'FAILED') return `${channel} · envoi échoué le ${dayText(last.createdAt)}`;
  if (last.status === 'UNCERTAIN') return `${channel} · envoi à vérifier, demandé le ${dayText(last.createdAt)}`;
  return `${channel} · envoi demandé le ${dayText(last.createdAt)}`;
};

/** Documents of the cases. PostgreSQL decides which ones are shown; a file is read only once ClamAV found it clean. */
const ARRIVALS: Record<'UPLOAD' | 'GENERATED' | 'CREDITOR' | 'DEBTOR' | 'PROVIDER', string> = {
  UPLOAD: 'Document importé',
  GENERATED: 'Document généré',
  CREDITOR: 'Reçu du créancier',
  DEBTOR: 'Reçu du débiteur',
  // The signed acknowledgment of a registered letter (question 316).
  PROVIDER: 'Reçu de MySendingBox',
};
/** Who a document comes from when no colleague is its author. */
const SENDERS: Record<keyof typeof ARRIVALS, string> = {
  UPLOAD: 'Automatique',
  GENERATED: 'Automatique',
  CREDITOR: 'Créancier',
  DEBTOR: 'Débiteur',
  PROVIDER: 'MySendingBox',
};
/** What the audit says of a document read, in its history. */
const READINGS: Record<string, string> = {
  SEALED_LETTER_READ: 'Original avec code d’accès consulté',
  SENDING_PROOF_READ: 'Preuve d’envoi consultée ou téléchargée',
};
const SCANS = {
  CLEAN: { title: 'Analysé : aucune menace', tone: 'success' },
  INFECTED: { title: 'Analysé : fichier refusé', tone: 'danger' },
  FAILED: { title: 'Analyse impossible', tone: 'warning' },
} as const;
const SENT = {
  QUEUED: { title: 'Envoi par courrier demandé', tone: 'info' },
  SENT: { title: 'Envoyé par courrier', tone: 'success' },
  FAILED: { title: 'Envoi par courrier échoué', tone: 'danger' },
  UNCERTAIN: { title: 'Envoi par courrier à vérifier', tone: 'warning' },
} as const;

/**
 * Why the letter of a document failed (question 210): a rule of the firm, in its words, when the worker gave one; any
 * other code (the provider, the task) says only that the post did not take it.
 */
export const failureText = (failure: string | null): string => {
  const known = documentSendingRefusal.safeParse(failure);
  if (known.success) return `Motif : ${DOCUMENT_SENDING_REFUSALS[known.data]}.`;
  return failure?.startsWith('PROVIDER_') ? 'Motif : MySendingBox n’a pas pris le courrier.' : 'Motif : le courrier n’a pas pu être préparé.';
};

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(SendingsService) private readonly sendings: SendingsService,
    @Inject(InternalKeys) private readonly keys: InternalKeys,
    @Inject(CasesService) private readonly casesOf: CasesService,
  ) {}

  /**
   * « Tous les documents » (06/12/2026): one page of the documents PostgreSQL shows this person, filtered, searched and
   * sorted by the API, with the counts of the categories under the same filters. The search reads the name of the file,
   * its title, the debtor, the creditor, the reference of the case and the numbers of its invoices.
   */
  async search(query: string, { category, creditor, state, case: caseId, sort, page, size }: DocumentSearch): Promise<DocumentList> {
    const { tx } = this.database;
    const matching = await this.matching(query);
    const base: Where = {
      ...(creditor === 'all' ? {} : { creditorId: creditor }),
      ...(state === 'all' ? {} : STATE_WHERE[state]),
      // Beside « Statut », which may speak of the case too.
      ...(caseId === 'all' ? {} : { AND: { caseId } }),
      ...(matching ? { id: { in: matching } } : {}),
    };
    const where: Where = category === 'all' ? base : { ...base, category };
    const found = await tx.document.count({ where });
    const shown = Math.min(page, Math.max(1, Math.ceil(found / size)));
    const rows = await tx.document.findMany({
      where,
      orderBy: sort === 'name' ? [{ originalName: 'asc' }, { id: 'asc' }] : [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (shown - 1) * size,
      take: size,
      select: {
        id: true,
        caseId: true,
        creditorId: true,
        category: true,
        kind: true,
        title: true,
        originalName: true,
        sizeBytes: true,
        scanStatus: true,
        scannedAt: true,
        sharedWithCreditorAt: true,
        visibleToDebtor: true,
        containsAccessCode: true,
        createdAt: true,
        source: true,
        author: { select: { firstName: true, lastName: true } },
        case: { select: { debtor: { select: { name: true } }, creditor: { select: { name: true } } } },
        sendings: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            channel: true,
            status: true,
            createdAt: true,
            sentAt: true,
            presentedAt: true,
            deliveredAt: true,
            undeliveredAt: true,
            undeliveredReason: true,
            trackingNumber: true,
          },
        },
      },
    });
    const [totals] = await tx.$queryRaw<{ count: bigint; size: bigint | null }[]>`SELECT count(*) AS count, sum(size_bytes) AS size FROM documents`;
    // The originals that carried the code (question 118): the Director alone sees that there is one.
    const sealed = new Set(
      (await tx.sealedLetter.findMany({ where: { documentId: { in: rows.map((row) => row.id) } }, select: { documentId: true } })).map((row) => row.documentId),
    );
    // « Dossier remis au créancier » (question 485): how many internal comments each carries, and who asked for it.
    const files = new Map(
      (
        await tx.creditorFile.findMany({
          where: { documentId: { in: rows.map((row) => row.id) } },
          select: { documentId: true, commentIds: true, requester: { select: { firstName: true, lastName: true } } },
        })
      ).map((file) => [file.documentId, file]),
    );
    const counts = await tx.document.groupBy({ by: ['category'], where: base, _count: { _all: true } });
    // The files read without being acted on, as `file()` notes them: a case of another, or none.
    const acting = new Set(
      (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT d.id FROM documents d JOIN cases c ON c.id = d.case_id
          WHERE d.id = ANY (${rows.map((row) => row.id)}::uuid[]) AND app.can_act_on_case(c.officer_id)`
      ).map((row) => row.id),
    );
    // « Mettre à la corbeille » (17/12/2026): whether this person may, and why not, as PostgreSQL will decide it.
    const trash = new Map(
      (
        await tx.$queryRaw<{ id: string; trash: string | null }[]>`
          SELECT id, CASE WHEN app.may_trash() AND app.trash_reader(id) THEN coalesce(app.trash_refusal(id), 'ALLOWED') END AS trash
          FROM unnest(${rows.map((row) => row.id)}::uuid[]) AS id`
      ).map((row) => [row.id, row.trash]),
    );
    return {
      items: rows.map((row) => {
        const file = files.get(row.id);
        const author = row.author ?? file?.requester;
        return {
          id: row.id,
          category: row.category,
          name: row.originalName,
          title: row.title,
          debtor: row.case?.debtor.name ?? '—',
          caseId: row.caseId,
          creditorId: row.creditorId ?? '',
          creditor: row.case?.creditor.name ?? '—',
          date: dayOf(row.createdAt),
          size: sizeText(row.sizeBytes),
          kind: row.kind,
          ...stateOf(row),
          tracking: trackingOf(row.sendings[0]),
          author: author ? `${author.firstName} ${author.lastName}` : SENDERS[row.source],
          ...(sealed.has(row.id) ? { sealedOriginal: true } : {}),
          auditedReading: !acting.has(row.id),
          canAct: acting.has(row.id),
          containsAccessCode: row.containsAccessCode,
          sharedOn: row.sharedWithCreditorAt ? dayOf(row.sharedWithCreditorAt) : null,
          visibleToDebtor: row.visibleToDebtor,
          scannedOn: row.scannedAt ? dayOf(row.scannedAt) : null,
          trash: trashOf(trash.get(row.id) ?? null),
          ...(file ? { creditorFile: { comments: file.commentIds.length } } : {}),
        };
      }),
      found,
      page: shown,
      total: Number(totals?.count ?? 0),
      size: sizeText(Number(totals?.size ?? 0)),
      counts: Object.fromEntries(
        (Object.keys(DOCUMENT_CATEGORIES) as DocumentCategory[]).map((key) => [key, counts.find((item) => item.category === key)?._count._all ?? 0]),
      ) as Record<DocumentCategory, number>,
    };
  }

  /** The documents a search names, among those PostgreSQL shows this person; null without a search. */
  private async matching(query: string): Promise<string[] | null> {
    const text = query.trim();
    if (!text) return null;
    const found = await this.database.tx.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM documents d
        LEFT JOIN cases c ON c.id = d.case_id LEFT JOIN debtors b ON b.id = c.debtor_id LEFT JOIN creditors k ON k.id = c.creditor_id
      WHERE unaccent(d.original_name) ILIKE ${containing(text)} OR unaccent(d.title) ILIKE ${containing(text)}
        OR unaccent(b.name) ILIKE ${containing(text)} OR unaccent(k.name) ILIKE ${containing(text)}
        OR c.reference ILIKE ${containing(text)} OR unaccent(c.external_reference) ILIKE ${containing(text)}
        OR EXISTS (SELECT 1 FROM case_invoices i WHERE i.case_id = d.case_id AND unaccent(i.number) ILIKE ${containing(text)})
      ORDER BY d.created_at DESC LIMIT ${MATCHED}`;
    return found.map((row) => row.id);
  }

  /**
   * A file received by a colleague: its real type is that announced, then it waits for ClamAV. It goes with the case whose
   * invoice number it carries, among the cases this person acts on; otherwise it is to be filed. Dropped in « Documents » of
   * a case (13/12/2026), it goes to that case alone, whatever other case its text names. Its name never left the browser: it
   * gets one of its own.
   */
  async import(bytes: Uint8Array, declared: string, caseId?: string): Promise<{ id: string; status: 'ATTACHED' | 'TO_FILE' }> {
    const { tx } = this.database;
    // The case named is checked before the file is read: nothing is kept for a case one may not act on.
    const dropped = caseId === undefined ? null : await this.droppedOn(caseId);
    const kind = checkFile(bytes, declared);
    if (!kind) throw new ApiError(415, 'REFUSED');
    const name = `Document importé le ${dayOf(new Date()).split('-').reverse().join('/')}.${EXTENSIONS[kind]}`;
    const content = ` ${plain(readableText(bytes, kind).slice(0, READ_FOR_NUMBERS))} `;
    const target = dropped ? await this.inCase(dropped, content) : await this.byNumbers(content);
    const stored = await this.storage.put(bytes);
    try {
      const [who] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
      const document = await tx.document.create({
        data: {
          caseId: target?.caseId ?? null,
          creditorId: target?.creditorId ?? null,
          invoiceId: target?.invoiceId ?? null,
          category: target?.category ?? 'EVIDENCE',
          kind,
          title: 'Document importé',
          originalName: name,
          storageKey: stored.key,
          sizeBytes: stored.size,
          sha256: stored.sha256,
          source: 'UPLOAD',
          authorId: who!.user_id,
        },
        select: { id: true },
      });
      await this.outbox.add({ queue: 'documents', name: 'scan-document', payload: { document: document.id } });
      await this.audit.log({ action: target ? 'DOCUMENT_ATTACHED' : 'DOCUMENT_TO_FILE', entity: { type: 'document', id: document.id } });
      if (target)
        await tx.$executeRaw`SELECT app.add_case_event(${target.caseId}::uuid, 'DOCUMENT_ADDED', 'Document ajouté', ${name}, 'info'::event_tone, false)`;
      return { id: document.id, status: target ? 'ATTACHED' : 'TO_FILE' };
    } catch (error) {
      // Nothing written: the file goes too.
      await this.storage.remove(stored.key);
      throw error;
    }
  }

  /** The case whose invoice number the file carries, alone among the open cases this person acts on; null: to be filed. */
  private async byNumbers(content: string): Promise<Filing | null> {
    const invoices = await this.database.tx.$queryRaw<{ id: string; case_id: string; creditor_id: string; number: string }[]>`
      SELECT i.id, i.case_id, i.creditor_id, i.number FROM case_invoices i JOIN cases c ON c.id = i.case_id
      WHERE app.can_act_on_case(c.officer_id) AND c.closed_on IS NULL`;
    const found = invoices.filter((invoice) => written(content, invoice.number));
    const cases = [...new Map(found.map((invoice) => [invoice.case_id, invoice])).values()];
    if (cases.length !== 1) return null;
    const { case_id: caseId, creditor_id: creditorId } = cases[0]!;
    // The copy of one invoice is shown to the debtor with it (question 271); a file that names several stays on the case only.
    return { caseId, creditorId, invoiceId: found.length === 1 ? found[0]!.id : null, category: 'INVOICE' };
  }

  /**
   * « Documents » of a case (13/12/2026): the case where the file was dropped, which this person must act on (404 if they do
   * not read it, 403 if they read it without acting on it) and which must be open (409).
   */
  private async droppedOn(caseId: string): Promise<{ id: string; creditorId: string }> {
    const [target] = await this.database.tx.$queryRaw<{ id: string; creditor_id: string; can_act: boolean; open: boolean }[]>`
      SELECT c.id, c.creditor_id, app.can_act_on_case(c.officer_id) AS can_act, c.closed_on IS NULL AND c.anonymized_at IS NULL AS open
      FROM cases c WHERE c.id = ${caseId}::uuid`;
    if (!target) throw notFound();
    if (!target.can_act) throw forbidden();
    if (!target.open) throw conflict('CASE_CLOSED');
    return { id: target.id, creditorId: target.creditor_id };
  }

  /**
   * Filed in the case where it was dropped, and nowhere else: an invoice of that case if its text names exactly one of them
   * (whose copy the debtor then downloads, question 271), evidence otherwise.
   */
  private async inCase(dropped: { id: string; creditorId: string }, content: string): Promise<Filing> {
    const invoices = await this.database.tx.caseInvoice.findMany({ where: { caseId: dropped.id }, select: { id: true, number: true } });
    const found = invoices.filter((invoice) => written(content, invoice.number));
    const invoiceId = found.length === 1 ? found[0]!.id : null;
    return { caseId: dropped.id, creditorId: dropped.creditorId, invoiceId, category: invoiceId ? 'INVOICE' : 'EVIDENCE' };
  }

  /**
   * « Rattacher à un dossier » (06/12/2026): the open cases this person acts on that its words find (name, SIRET, reference,
   * invoice), where this document to file may go.
   */
  async cases(id: string, query: string): Promise<DocumentCases> {
    await this.toFile(id);
    if (query.trim().length < 2) return { items: [] };
    const found = await this.casesOf.named(
      query,
      CASES_OFFERED,
      sql`AND c.closed_on IS NULL AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)`,
    );
    return { items: found.map(({ id: caseId, name, identifier, creditor, reference }) => ({ id: caseId, debtor: name, identifier, creditor, reference })) };
  }

  /**
   * The document to file joins the case chosen, open and acted on by this person: 409 if either changed since the
   * confirmation. In one's own name, with the histories of the case and of the document and the audit: PostgreSQL does it,
   * and checks everything again (`app.file_document`).
   */
  async attach(id: string, caseId: string): Promise<void> {
    await this.toFile(id);
    const { tx } = this.database;
    const [target] = await tx.$queryRaw<{ can_act: boolean; open: boolean }[]>`
      SELECT app.can_act_on_case(c.officer_id) AS can_act, c.closed_on IS NULL AND c.anonymized_at IS NULL AS open FROM cases c WHERE c.id = ${caseId}::uuid`;
    if (!target) throw notFound();
    if (!target.can_act) throw forbidden();
    if (!target.open) throw conflict('CHANGED');
    await tx.$executeRaw`SELECT app.file_document(${id}::uuid, ${caseId}::uuid)`;
  }

  /** A document to file that this person sees (policy `staff_to_file`), neither filed meanwhile nor blocked by the antivirus. */
  private async toFile(id: string): Promise<void> {
    const found = await this.database.tx.document.findUnique({ where: { id }, select: { caseId: true, scanStatus: true } });
    if (!found) throw notFound();
    if (found.caseId || (found.scanStatus !== 'PENDING' && found.scanStatus !== 'CLEAN')) throw conflict('CHANGED');
  }

  /** Shown to the creditor: attached to a case one acts on, clean, without the access code (question 118). */
  async share(id: string): Promise<void> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ case_id: string | null; scan_status: string; contains_access_code: boolean; shared: boolean; can_act: boolean }[]>`
      SELECT d.case_id, d.scan_status, d.contains_access_code, d.shared_with_creditor_at IS NOT NULL AS shared,
        coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = d.case_id), false) AS can_act
      FROM documents d WHERE d.id = ${id}::uuid`;
    if (!row) throw notFound();
    if (!row.case_id) throw conflict('TO_FILE');
    if (!row.can_act) throw forbidden();
    if (row.scan_status !== 'CLEAN') throw conflict('NOT_SCANNED');
    if (row.contains_access_code) throw conflict('CONTAINS_ACCESS_CODE');
    if (row.shared) return;
    // In one's own name, with its history and its audit: PostgreSQL does it, and checks everything again.
    await tx.$executeRaw`SELECT app.share_document(${id}::uuid)`;
  }

  /**
   * « Mettre à la corbeille » (17/12/2026): out of every list at once, restored from « Corbeille » within 30 days, then
   * erased at night. The Director, the manager and the Developer for the Director; never a proof, nor a document the
   * creditor or the debtor sees (409 with the reason).
   */
  async trash(id: string): Promise<void> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ may: boolean; reader: boolean; refusal: string | null }[]>`
      SELECT app.may_trash() AS may, app.trash_reader(d.id) AS reader, app.trash_refusal(d.id) AS refusal FROM documents d WHERE d.id = ${id}::uuid`;
    if (!row) throw notFound();
    if (!row.may || !row.reader) throw forbidden();
    if (row.refusal) throw conflict(documentTrashRefusal.parse(row.refusal));
    // In one's own name, with the history of its case and the audit: PostgreSQL checks everything again.
    await tx.$executeRaw`SELECT app.trash_document(${id}::uuid)`;
  }

  /** Out of « Corbeille », back where it was; 404 when it is not there (restored or erased since). */
  async restore(id: string): Promise<void> {
    const { tx } = this.database;
    const [found] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app.trashed_documents() WHERE id = ${id}::uuid`;
    if (!found) throw notFound();
    await tx.$executeRaw`SELECT app.restore_document(${id}::uuid)`;
  }

  /** « Corbeille »: the documents this person may restore, the most recent first, with the day each is erased. */
  async trashed(): Promise<DocumentTrash> {
    const { tx } = this.database;
    const rows = await tx.$queryRaw<
      {
        id: string;
        case_id: string | null;
        category: DocumentCategory;
        kind: 'PDF' | 'DOCX' | 'PNG' | 'JPEG';
        title: string;
        original_name: string;
        size_bytes: number;
        trashed_at: Date;
        trashed_by: string;
      }[]
    >`SELECT id, case_id, category, kind, title, original_name, size_bytes, trashed_at, trashed_by FROM app.trashed_documents() LIMIT ${TRASH_SHOWN}`;
    const cases = await tx.case.findMany({
      where: { id: { in: rows.flatMap((row) => (row.case_id ? [row.case_id] : [])) } },
      select: { id: true, debtor: { select: { name: true } }, creditor: { select: { name: true } } },
    });
    const users = await tx.user.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.trashed_by))] } },
      select: { id: true, firstName: true, lastName: true },
    });
    return {
      items: rows.map((row) => {
        const of = cases.find((item) => item.id === row.case_id);
        const by = users.find((item) => item.id === row.trashed_by);
        return {
          id: row.id,
          category: row.category,
          name: row.original_name,
          title: row.title,
          kind: row.kind,
          size: sizeText(row.size_bytes),
          debtor: of?.debtor.name ?? '—',
          creditor: of?.creditor.name ?? '—',
          caseId: row.case_id,
          trashedOn: dayOf(row.trashed_at),
          trashedBy: by ? `${by.firstName} ${by.lastName}` : '—',
          erasedOn: dayOf(new Date(row.trashed_at.getTime() + (DOCUMENT_TRASH_DAYS + 1) * 86_400_000)),
        };
      }),
    };
  }

  /**
   * « Envoyer » (question 210): a PDF of a case one acts on, clean, without the access code, posted as it is to the debtor
   * by MySendingBox as a plain letter, with the rules of the letters. Nothing else leaves this way: a scan or a Word file
   * would be printed as the post receives it.
   */
  async send(id: string): Promise<void> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<
      {
        case_id: string | null;
        kind: string;
        size_bytes: number;
        scan_status: string;
        contains_access_code: boolean;
        creditor_file: boolean;
        can_act: boolean;
      }[]
    >`
      SELECT d.case_id, d.kind::text, d.size_bytes, d.scan_status, d.contains_access_code,
        EXISTS (SELECT 1 FROM creditor_files f WHERE f.document_id = d.id) AS creditor_file,
        coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = d.case_id), false) AS can_act
      FROM documents d WHERE d.id = ${id}::uuid`;
    if (!row) throw notFound();
    if (!row.case_id) throw conflict('TO_FILE');
    if (!row.can_act) throw forbidden();
    if (row.scan_status !== 'CLEAN') throw conflict('NOT_SCANNED');
    if (row.contains_access_code) throw conflict('CONTAINS_ACCESS_CODE');
    // It may carry internal comments: for the creditor alone (question 485).
    if (row.creditor_file) throw conflict('CREDITOR_FILE');
    if (row.kind !== 'PDF') throw conflict('NOT_PDF');
    if (row.size_bytes > SENT_DOCUMENT_MAX_BYTES) throw conflict('FILE_TOO_LARGE');
    await this.sendings.document(row.case_id, id);
  }

  /**
   * « Historique » of a document: its arrival, its analysis, its filing, its sharing with the creditor and its sendings, as the row and
   * `sendings` say them, then the downloads the audit holds. PostgreSQL decides what each role reads: a document of a case one
   * cannot read is not there (404), and the audit is read by the Director and the Developer alone (policy `staff_read`).
   */
  async history(id: string): Promise<DocumentHistory> {
    const { tx } = this.database;
    const found = await tx.document.findUnique({
      where: { id },
      select: {
        createdAt: true,
        source: true,
        scanStatus: true,
        scannedAt: true,
        sharedWithCreditorAt: true,
        sharedBy: true,
        filedAt: true,
        filedBy: true,
        author: { select: { firstName: true, lastName: true } },
        // The most recent ones, when there are more (14/12/2026): the page shows them in pages, in their order.
        sendings: {
          orderBy: { createdAt: 'desc' },
          take: HISTORY_SENDINGS,
          select: { channel: true, status: true, failure: true, createdAt: true, sentAt: true, createdBy: true },
        },
      },
    });
    if (!found) throw notFound();
    const audit = await tx.auditEntry.findMany({
      where: { entityType: 'document', entityId: id, action: { in: ['DOCUMENT_DOWNLOADED', 'SEALED_LETTER_READ', 'SENDING_PROOF_READ'] } },
      orderBy: { occurredAt: 'desc' },
      take: HISTORY_READINGS,
      select: { occurredAt: true, actorLabel: true, action: true },
    });
    const ids = [found.sharedBy, found.filedBy, ...found.sendings.map((sending) => sending.createdBy)].filter((value): value is string => Boolean(value));
    const people = new Map(
      (await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } })).map((user) => [
        user.id,
        `${user.firstName} ${user.lastName}`,
      ]),
    );
    const named = (user: string | null) => (user ? (people.get(user) ?? null) : null);
    type Entry = DocumentHistory['items'][number];
    const items: Entry[] = [
      {
        at: found.createdAt.toISOString(),
        title: ARRIVALS[found.source],
        who: found.author ? `${found.author.firstName} ${found.author.lastName}` : null,
        tone: 'info',
      },
    ];
    if (found.scannedAt && found.scanStatus !== 'PENDING')
      items.push({ at: found.scannedAt.toISOString(), ...SCANS[found.scanStatus as Exclude<typeof found.scanStatus, 'PENDING'>], who: null });
    if (found.filedAt) items.push({ at: found.filedAt.toISOString(), title: 'Rattaché au dossier', who: named(found.filedBy), tone: 'info' });
    if (found.sharedWithCreditorAt)
      items.push({ at: found.sharedWithCreditorAt.toISOString(), title: 'Partagé au créancier', who: named(found.sharedBy), tone: 'info' });
    for (const sending of found.sendings)
      items.push({
        at: (sending.sentAt ?? sending.createdAt).toISOString(),
        ...SENT[sending.status],
        who: named(sending.createdBy),
        ...(sending.status === 'FAILED' ? { detail: failureText(sending.failure) } : {}),
      });
    for (const entry of audit)
      items.push({
        at: entry.occurredAt.toISOString(),
        title: READINGS[entry.action] ?? 'Téléchargé hors de ses dossiers',
        who: entry.actorLabel,
        tone: 'neutral',
      });
    return { items: items.sort((a, b) => a.at.localeCompare(b.at)) };
  }

  /** The file, once clean, under a neutral name: never the one it was sent with (CLAUDE.md). */
  async file(id: string): Promise<{ bytes: Buffer; type: string; name: string }> {
    const { tx } = this.database;
    const found = await tx.document.findUnique({ where: { id }, select: { storageKey: true, kind: true, scanStatus: true, caseId: true } });
    if (!found) throw notFound();
    if (found.scanStatus !== 'CLEAN') throw conflict('NOT_SCANNED');
    // Read by someone who does not act on its case (the Director, the manager for one to file): noted.
    const [acting] = await tx.$queryRaw<{ acts: boolean }[]>`
      SELECT coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = ${found.caseId}::uuid), false) AS acts`;
    if (!acting?.acts) await this.audit.log({ action: 'DOCUMENT_DOWNLOADED', entity: { type: 'document', id } });
    return { bytes: await this.storage.read(found.storageKey), type: CONTENT_TYPES[found.kind], name: `document.${EXTENSIONS[found.kind]}` };
  }

  /**
   * A proof of sending (11/12/2026): the proof of posting or the acknowledgment of a letter, or what left. PostgreSQL
   * decides which sendings are read; each reading is noted in the audit, whoever reads it.
   */
  async proof(id: string): Promise<{ bytes: Buffer; type: string; name: string }> {
    const { tx } = this.database;
    const proves = await tx.sending.findFirst({
      where: { OR: [{ acknowledgmentId: id }, { filingProofId: id }, { documentId: id, status: 'SENT' }] },
      select: { id: true },
    });
    const found = proves && (await tx.document.findUnique({ where: { id }, select: { storageKey: true, kind: true, scanStatus: true } }));
    if (!found) throw notFound();
    if (found.scanStatus !== 'CLEAN') throw conflict('NOT_SCANNED');
    await this.audit.log({ action: 'SENDING_PROOF_READ', entity: { type: 'document', id } });
    return { bytes: await this.storage.read(found.storageKey), type: CONTENT_TYPES[found.kind], name: `preuve-envoi.${EXTENSIONS[found.kind]}` };
  }

  /**
   * The original of a letter that carried the access code (question 118), for the Director alone: opened with the key of
   * the codes, and each reading noted in the audit. Under a neutral name, as every file.
   */
  async original(id: string): Promise<{ bytes: Buffer; type: string; name: string }> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ id: string; pdf_cipher: Uint8Array }[]>`SELECT id, pdf_cipher FROM app.sealed_letter(${id}::uuid)`;
    if (!row) throw notFound();
    const bytes = (await this.keys.ring('ACCESS_CODE_KEY')).decrypt(row.pdf_cipher, sealedBinding(row.id));
    await this.audit.log({ action: 'SEALED_LETTER_READ', entity: { type: 'document', id } });
    return { bytes, type: CONTENT_TYPES.PDF, name: 'original.pdf' };
  }
}
