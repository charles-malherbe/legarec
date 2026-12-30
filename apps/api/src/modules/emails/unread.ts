import type { Transaction } from '../../platform/database/database';

/**
 * What is not read on the page « E-mails », for the page and for the menu: the conversations of the mailboxes, the cases
 * whose debtor wrote in the space (question 241), and what was written there without the access code. PostgreSQL decides
 * what each one reads.
 */
export async function unreadEmails(tx: Transaction): Promise<number> {
  const [row] = await tx.$queryRaw<{ unread: number }[]>`
    SELECT (
      (SELECT count(*) FROM conversations v WHERE v.kind = 'EMAIL' AND v.unread AND v.archived_at IS NULL
        AND EXISTS (SELECT 1 FROM exchanges e WHERE e.conversation_id = v.id AND e.direction = 'IN'))
      + (SELECT count(DISTINCT m.case_id) FROM portal_messages m JOIN cases c ON c.id = m.case_id
        WHERE c.closed_on IS NULL AND m.side = 'DEBTOR' AND m.read_by_staff_at IS NULL)
      + (SELECT count(*) FROM limited_messages l WHERE l.read_at IS NULL)
    )::int AS unread`;
  return row?.unread ?? 0;
}
