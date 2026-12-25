import type { Transaction } from '../../platform/database/database';

/** The SMS received and not read, in the conversations one reads: the sum of what the page « SMS » shows beside each. */
export async function unreadSms(tx: Transaction): Promise<number> {
  const [row] = await tx.$queryRaw<{ unread: number }[]>`
    SELECT count(*)::int AS unread
    FROM conversations v JOIN exchanges e ON e.conversation_id = v.id
    WHERE v.kind = 'SMS' AND v.unread AND e.direction = 'IN' AND e.occurred_at > coalesce(v.read_at, '-infinity')`;
  return row?.unread ?? 0;
}
