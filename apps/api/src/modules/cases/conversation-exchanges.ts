import type { Exchange } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { longDay } from '../../platform/format';
import type { ExchangeLine, ExchangeScope } from './deliveries';

/** What is shown of a message: its beginning, enough to know what it says. */
export const EXCERPT = 500;
const excerpt = (text: string) => {
  const flat = text.replace(/\s+/gu, ' ').trim();
  return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT - 1)}…` : flat;
};

/** Where a message of the team stands, as the badges of the exchanges say it; nothing for a message received. */
const deliveryOf = (line: { direction: 'IN' | 'OUT'; state: 'RECEIVED' | 'QUEUED' | 'SENT' | 'FAILED'; deliveredAt: Date | null }): Exchange['delivery'] => {
  if (line.direction === 'IN') return null;
  if (line.state === 'FAILED') return 'FAILED';
  if (line.state === 'QUEUED') return 'QUEUED';
  return line.deliveredAt ? 'DELIVERED' : 'SENT';
};

/** An SMS has no subject: who wrote it. */
const SMS_TITLES = { IN: 'SMS du débiteur', OUT: 'SMS du cabinet' } as const;

/**
 * The e-mails and SMS of a case, received or written by the team (10/12/2026): its subject or its text, its author, where
 * it stands and the conversation it belongs to in E-mails or SMS. Read with the rights of the person who opens the case
 * (PostgreSQL decides). A received text was stored without the access code by the worker (`withoutCodes`, and
 * `app.mask_received_text` for an SMS linked afterwards); a message written without the code has no case and is not here.
 * The most recent first.
 */
export async function conversationExchanges(
  tx: Transaction,
  scope: ExchangeScope | string,
  take: number,
  only: { channels?: ('EMAIL' | 'SMS')[]; direction?: 'IN' | 'OUT' } = {},
): Promise<ExchangeLine[]> {
  const { caseId, since } = typeof scope === 'string' ? { caseId: scope, since: undefined } : scope;
  const lines = await tx.exchange.findMany({
    where: {
      caseId,
      ...(since ? { occurredAt: { gte: since } } : {}),
      ...(only.channels ? { channel: { in: only.channels } } : {}),
      ...(only.direction ? { direction: only.direction } : {}),
    },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take,
    select: {
      id: true,
      caseId: true,
      conversationId: true,
      counterpart: true,
      channel: true,
      direction: true,
      state: true,
      authorId: true,
      subject: true,
      text: true,
      deliveredAt: true,
      occurredAt: true,
      conversation: { select: { counterpart: true, counterpartName: true, subject: true } },
    },
  });
  if (lines.length === 0) return [];
  const authors = [...new Set(lines.flatMap((line) => (line.authorId ? [line.authorId] : [])))];
  const names = new Map(
    authors.length
      ? (await tx.user.findMany({ where: { id: { in: authors } }, select: { id: true, firstName: true, lastName: true } })).map((user) => [
          user.id,
          `${user.firstName} ${user.lastName}`,
        ])
      : [],
  );
  // E-mails lists a conversation once the other side has written in it; SMS lists them all.
  const emails = [...new Set(lines.flatMap((line) => (line.channel === 'EMAIL' ? [line.conversationId] : [])))];
  const answered = new Set(
    emails.length
      ? (
          await tx.exchange.findMany({
            where: { conversationId: { in: emails }, direction: 'IN' },
            distinct: ['conversationId'],
            select: { conversationId: true },
          })
        ).map((line) => line.conversationId)
      : [],
  );
  return lines.map((line) => {
    const email = line.channel === 'EMAIL';
    const author =
      line.direction === 'OUT'
        ? line.authorId
          ? (names.get(line.authorId) ?? null)
          : null
        : email
          ? line.conversation.counterpartName || line.conversation.counterpart
          : null;
    const subject = line.subject || line.conversation.subject;
    return {
      id: `exchange-${line.id}`,
      channel: `${line.channel}_${line.direction}` as const,
      // A message of a colleague leaves by their own mailbox, an SMS by SMS Partner.
      ...(!email && line.direction === 'OUT' ? { provider: 'SMSPARTNER' as const } : {}),
      title: email ? subject || 'Sans objet' : SMS_TITLES[line.direction],
      text: [excerpt(line.text), line.state === 'FAILED' ? 'Non envoyé' : null].filter(Boolean).join(' · '),
      when: longDay(line.occurredAt),
      delivery: deliveryOf(line),
      acknowledgmentId: null,
      verified: true,
      author,
      thread: !email || answered.has(line.conversationId) ? { kind: line.channel, id: line.conversationId } : null,
      at: line.occurredAt,
      caseId: line.caseId!,
      authorId: line.authorId,
      tracking: null,
      sought: [line.counterpart],
    };
  });
}
