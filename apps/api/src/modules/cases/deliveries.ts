import type { CaseDetail, Exchange } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { longDay } from '../../platform/format';
import { condemnation, condemnationNote, reminderState, type ReminderState } from '../reminders/delivery-facts';

/**
 * What Resend said of a case, for its page (lot Q, question 226): the addresses the application marked as wrong after
 * it, and where each e-mail reminder stands. Read with the rights of the person who opens the case.
 */

/** The e-mail addresses marked as wrong by the application after Resend (question 224), and not touched since. */
export async function invalidEmailsOf(tx: Transaction, caseId: string): Promise<CaseDetail['invalidEmails']> {
  const contacts = await tx.caseContact.findMany({
    where: { caseId, kind: 'EMAIL', status: 'INVALID' },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true, value: true, invalidatedAt: true },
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
    const marked = condemnation(
      facts.filter((fact) => fact.contactId === contact.id),
      contact.invalidatedAt,
    );
    return marked ? [{ id: contact.id, value: contact.value, note: condemnationNote(marked) }] : [];
  });
}

/** What the line of a reminder says besides its badge, never the address nor the message. */
const TEXT: Partial<Record<ReminderState, string>> = {
  QUEUED: 'En cours d’envoi',
  UNCERTAIN: 'Sans réponse de Resend : à trancher dans Relances, encart « Envois incertains »',
  FAILED: 'Non envoyée',
};

/** Each e-mail reminder of the case with where it stands, as lines of the exchanges, the most recent first. */
export async function reminderExchanges(tx: Transaction, caseId: string, take: number): Promise<(Exchange & { at: Date })[]> {
  const lines = await tx.sending.findMany({
    where: { caseId, channel: 'EMAIL' },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      level: true,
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
      title: line.level ? `Relance n°${line.level} par e-mail` : 'E-mail du cabinet',
      text,
      when: longDay(at),
      delivery: state,
      acknowledgmentId: null,
      verified: true,
      at,
    };
  });
}
