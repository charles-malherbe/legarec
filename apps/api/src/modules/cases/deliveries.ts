import type { CaseDetail, Exchange, SendingProof } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { dayOf, longDay, sizeText } from '../../platform/format';
import {
  checkCondemnation,
  condemnation,
  condemnationNote,
  letterState,
  reminderState,
  type LetterState,
  type ReminderState,
} from '../reminders/delivery-facts';
import { detailOf } from '../reminders/sendings.jobs';

/** Whose exchanges are read: one case, or the cases of a list (10/12/2026), since a day when given. */
export interface ExchangeScope {
  caseId: string | { in: string[] };
  since?: Date;
}
/**
 * A line of the exchanges as it is read, with what the list of all the exchanges needs besides (10/12/2026): its case,
 * who asked for it, and what it may be sought by (the number of La Poste, the address or the number written to).
 */
export type ExchangeLine = Exchange & { at: Date; caseId: string; authorId: string | null; tracking: string | null; sought: string[] };
/** A line as the page of a case shows it, without what only the list needs. */
export const shownExchange = (line: Exchange): Exchange => ({
  id: line.id,
  channel: line.channel,
  title: line.title,
  text: line.text,
  when: line.when,
  delivery: line.delivery,
  acknowledgmentId: line.acknowledgmentId,
  verified: line.verified,
  ...(line.author === undefined ? {} : { author: line.author }),
  ...(line.thread === undefined ? {} : { thread: line.thread }),
  ...(line.provider === undefined ? {} : { provider: line.provider }),
  // A letter imported from MySendingBox (13/12/2026), and its import for whoever may dissociate it.
  ...(line.imported === undefined ? {} : { imported: line.imported }),
  ...(line.importId === undefined ? {} : { importId: line.importId }),
  // A call whose recording is kept, for whoever may listen (question 385).
  ...(line.recording === undefined ? {} : { recording: line.recording }),
  ...(line.transcript === undefined ? {} : { transcript: line.transcript }),
});

/**
 * What Resend said of a case, for its page (lot Q, question 226): the addresses the application marked as wrong after
 * it, and where each e-mail reminder stands. Read with the rights of the person who opens the case.
 */

/**
 * The e-mail addresses marked as wrong by the application, and not touched since: after Resend (question 224), or after
 * Hunter.io (13/12/2026).
 */
export async function invalidEmailsOf(tx: Transaction, caseId: string): Promise<CaseDetail['invalidEmails']> {
  const contacts = await tx.caseContact.findMany({
    where: { caseId, kind: 'EMAIL', status: 'INVALID' },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true, value: true, invalidatedAt: true, emailCheck: true, emailCheckedAt: true },
  });
  if (contacts.length === 0) return [];
  const ids = contacts.map((contact) => contact.id);
  const events = await tx.caseContactEvent.findMany({
    where: { caseId, contactId: { in: ids } },
    orderBy: { occurredAt: 'desc' },
    take: 500,
    select: { contactId: true, actorId: true, what: true },
  });
  const facts = await tx.sending.findMany({
    where: {
      caseId,
      channel: 'EMAIL',
      simulated: false,
      contactId: { in: ids },
      OR: [{ undeliveredAt: { not: null } }, { complainedAt: { not: null } }],
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
    select: { contactId: true, deliveredAt: true, undeliveredAt: true, undeliveredReason: true, complainedAt: true },
  });
  return contacts.flatMap((contact) => {
    // The last thing done to it: the application marked it (no author), nobody since.
    const last = events.find((row) => row.contactId === contact.id);
    if (last?.what !== 'INVALIDATED' || last.actorId !== null) return [];
    // A bounce or a complaint first: what Resend saw happened; then what Hunter.io said.
    const bounced = condemnation(
      facts.filter((fact) => fact.contactId === contact.id),
      contact.invalidatedAt,
    );
    const marked = bounced ?? checkCondemnation(contact);
    return marked ? [{ id: contact.id, value: contact.value, note: condemnationNote(marked), cause: bounced ? ('BOUNCE' as const) : ('CHECK' as const) }] : [];
  });
}

/** What the line of a reminder says besides its badge, never the address nor the message. */
const TEXT: Partial<Record<ReminderState, string>> = {
  QUEUED: 'En cours d’envoi',
  UNCERTAIN: 'Sans réponse de Resend : à trancher dans Relances, encart « Envois incertains »',
  FAILED: 'Non envoyée',
};

/** Each e-mail reminder of the case with where it stands, as lines of the exchanges, the most recent first. */
export async function reminderExchanges(tx: Transaction, scope: ExchangeScope | string, take: number): Promise<ExchangeLine[]> {
  const { caseId, since } = typeof scope === 'string' ? { caseId: scope, since: undefined } : scope;
  const lines = await tx.sending.findMany({
    where: { caseId, channel: 'EMAIL', ...(since ? { createdAt: { gte: since } } : {}) },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      caseId: true,
      createdBy: true,
      level: true,
      template: true,
      status: true,
      simulated: true,
      createdAt: true,
      sentAt: true,
      confirmedAt: true,
      contactId: true,
      deliveredAt: true,
      undeliveredAt: true,
      undeliveredReason: true,
      complainedAt: true,
    },
  });
  return lines.map((line) => {
    const { state, detail } = reminderState(line);
    const at = line.sentAt ?? line.createdAt;
    const text = [line.level ? `Niveau ${line.level}` : null, detail ?? TEXT[state] ?? null, line.simulated ? 'envoi simulé' : null]
      .filter(Boolean)
      .join(' · ');
    return {
      id: `sending-${line.id}`,
      channel: 'EMAIL_OUT' as const,
      provider: 'RESEND' as const,
      title: line.level ? `Relance n°${line.level} par e-mail` : detailOf({ channel: 'EMAIL', template: line.template, level: null }),
      text,
      when: longDay(at),
      delivery: state,
      acknowledgmentId: null,
      verified: true,
      at,
      caseId: line.caseId,
      authorId: line.createdBy,
      tracking: null,
      sought: [],
    };
  });
}

/** The e-mails of the account of Resend added by « Importer depuis Resend » (30/12/2026), as lines of the exchanges. */
export async function importedEmailExchanges(tx: Transaction, scope: ExchangeScope | string, take: number): Promise<ExchangeLine[]> {
  const { caseId, since } = typeof scope === 'string' ? { caseId: scope, since: undefined } : scope;
  const lines = await tx.emailImport.findMany({
    where: { caseId, ...(since ? { sentAt: { gte: since } } : {}) },
    orderBy: { sentAt: 'desc' },
    take,
    select: { id: true, caseId: true, sentAt: true, subject: true, state: true, simulated: true, importedBy: true },
  });
  return lines.map((line) => ({
    id: `imported-email-${line.id}`,
    channel: 'EMAIL_OUT' as const,
    provider: 'RESEND' as const,
    title: line.subject ?? 'E-mail envoyé par Resend',
    text: line.simulated ? 'envoi simulé' : '',
    when: longDay(line.sentAt),
    delivery: line.state as 'SENT' | 'DELIVERED' | 'UNDELIVERED' | 'COMPLAINED',
    acknowledgmentId: null,
    verified: true,
    imported: true,
    at: line.sentAt,
    caseId: line.caseId,
    authorId: null,
    tracking: null,
    sought: line.subject ? [line.subject] : [],
  }));
}

/** How the history says that the notice of a new message left by SMS (`portal-notice-sms`). */
const SMS_NOTICE = 'SMS · avis de nouveau message';

/** What the line of a letter says besides its badge and its number. */
const LETTER_TEXT: Partial<Record<LetterState, string>> = {
  QUEUED: 'En cours d’envoi',
  FAILED: 'Non envoyé',
};

/**
 * Each letter of the case, simple or registered, with where it stands (06/12/2026): the number La Poste tracks a
 * registered letter by, the notice left by the postman, its delivery or its return, as MySendingBox and La Poste said
 * them, and its signed acknowledgment once filed and found clean by ClamAV (question 316). The most recent first; read
 * with the rights of the person who opens the case.
 */
export async function letterExchanges(
  tx: Transaction,
  scope: ExchangeScope | string,
  take: number,
  channels: ('LETTER' | 'REGISTERED_LETTER')[] = ['LETTER', 'REGISTERED_LETTER'],
): Promise<ExchangeLine[]> {
  const { caseId, since } = typeof scope === 'string' ? { caseId: scope, since: undefined } : scope;
  const lines = await tx.sending.findMany({
    where: { caseId, channel: { in: channels }, ...(since ? { createdAt: { gte: since } } : {}) },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      caseId: true,
      createdBy: true,
      channel: true,
      template: true,
      status: true,
      simulated: true,
      createdAt: true,
      sentAt: true,
      trackingNumber: true,
      presentedAt: true,
      deliveredAt: true,
      undeliveredAt: true,
      undeliveredReason: true,
      acknowledgmentId: true,
    },
  });
  // A letter imported from MySendingBox (13/12/2026): its import, for whoever may dissociate it (PostgreSQL shows it to them alone).
  const imported = lines.flatMap((line) => (line.template === 'IMPORTED' ? [line.id] : []));
  const imports = new Map(
    imported.length === 0
      ? []
      : (
          await tx.$queryRaw<{ id: string; sending_id: string }[]>`
            SELECT i.id, i.sending_id FROM letter_imports i JOIN cases c ON c.id = i.case_id
            WHERE i.sending_id = ANY (${imported}::uuid[]) AND app.can_act_on_case(c.officer_id)`
        ).map((row) => [row.sending_id, row.id]),
  );
  // An acknowledgment is shown once it may be opened: neither waiting for ClamAV, nor refused, nor erased.
  const waiting = lines.flatMap((line) => (line.acknowledgmentId ? [line.acknowledgmentId] : []));
  const readable = new Set(
    waiting.length === 0
      ? []
      : (await tx.document.findMany({ where: { id: { in: waiting }, scanStatus: 'CLEAN' }, select: { id: true } })).map((document) => document.id),
  );
  return lines.map((line) => {
    const { state, detail } = letterState(line);
    const acknowledgment = line.acknowledgmentId && readable.has(line.acknowledgmentId) ? line.acknowledgmentId : null;
    const registered = line.channel === 'REGISTERED_LETTER';
    // A registered letter without any answer waits in « Envois incertains »; a simple one is never listed there.
    const unsure = `Sans réponse de MySendingBox${registered ? ' : à trancher dans Relances, encart « Envois incertains »' : ''}`;
    const at = line.sentAt ?? line.createdAt;
    const text = [
      line.trackingNumber ? `N° ${line.trackingNumber}` : null,
      detail ?? (state === 'UNCERTAIN' ? unsure : (LETTER_TEXT[state] ?? null)),
      line.simulated ? 'envoi simulé' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id: `sending-${line.id}`,
      channel: registered ? ('REGISTERED_LETTER' as const) : ('LETTER' as const),
      provider: 'MYSENDINGBOX' as const,
      title: detailOf({ channel: line.channel, template: line.template, level: null }),
      text,
      when: longDay(at),
      delivery: acknowledgment ? ('ACKNOWLEDGED' as const) : state,
      acknowledgmentId: acknowledgment,
      verified: true,
      at,
      caseId: line.caseId,
      authorId: line.createdBy,
      tracking: line.trackingNumber,
      sought: line.trackingNumber ? [line.trackingNumber] : [],
      ...(line.template === 'IMPORTED' ? { imported: true, ...(imports.has(line.id) ? { importId: imports.get(line.id)! } : {}) } : {}),
    };
  });
}

/**
 * The files that prove the sendings of a case (11/12/2026): the proof of posting and the signed acknowledgment MySendingBox
 * gave, and what left, by post or joined to an e-mail. Clean files only, the most recent first; read with the rights of
 * the person who opens the case. Neither Resend nor SMS Partner gives any file.
 */
export async function proofsOf(tx: Transaction, caseId: string, take: number): Promise<SendingProof[]> {
  const lines = await tx.sending.findMany({
    where: { caseId, status: 'SENT', OR: [{ acknowledgmentId: { not: null } }, { filingProofId: { not: null } }, { documentId: { not: null } }] },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      channel: true,
      template: true,
      level: true,
      sentAt: true,
      createdAt: true,
      trackingNumber: true,
      acknowledgmentId: true,
      filingProofId: true,
      documentId: true,
    },
  });
  const ids = lines.flatMap((line) => [line.acknowledgmentId, line.filingProofId, line.documentId]).filter((id): id is string => id !== null);
  if (ids.length === 0) return [];
  const files = new Map(
    (
      await tx.document.findMany({
        where: { id: { in: ids }, scanStatus: 'CLEAN' },
        select: { id: true, kind: true, sizeBytes: true, createdAt: true },
      })
    ).map((file) => [file.id, file]),
  );
  const proofs = lines.flatMap((line) =>
    (
      [
        ['ACKNOWLEDGMENT', line.acknowledgmentId],
        ['FILING', line.filingProofId],
        ['COPY', line.documentId],
      ] as const
    ).flatMap(([kind, id]) => {
      const file = id ? files.get(id) : undefined;
      if (!file || file.kind === 'DOCX') return [];
      const at = kind === 'COPY' ? (line.sentAt ?? line.createdAt) : file.createdAt;
      return [
        {
          id: file.id,
          kind,
          title: detailOf(line),
          provider: line.channel === 'EMAIL' ? ('RESEND' as const) : ('MYSENDINGBOX' as const),
          date: dayOf(at),
          tracking: line.trackingNumber,
          fileKind: file.kind,
          size: sizeText(file.sizeBytes),
        },
      ];
    }),
  );
  return proofs.toSorted((a, b) => b.date.localeCompare(a.date));
}

/**
 * The notices of a new message that left by SMS (question 256): their text is kept nowhere, the history alone says they
 * left. As lines of the exchanges, the most recent first.
 */
export async function noticeExchanges(tx: Transaction, caseId: string, take: number): Promise<(Exchange & { at: Date })[]> {
  const lines = await tx.caseEvent.findMany({
    where: { caseId, kind: 'REMINDER_SENT', detail: SMS_NOTICE },
    orderBy: { occurredAt: 'desc' },
    take,
    select: { id: true, occurredAt: true },
  });
  return lines.map((line) => ({
    id: `notice-${line.id}`,
    channel: 'SMS_OUT' as const,
    provider: 'SMSPARTNER' as const,
    title: 'Avis de nouveau message',
    text: '',
    when: longDay(line.occurredAt),
    delivery: 'SENT' as const,
    acknowledgmentId: null,
    verified: true,
    author: 'automatique',
    at: line.occurredAt,
  }));
}
