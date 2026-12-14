import { EMAIL_TEMPLATE_PREFIX } from '@legarec/contracts';
import type { EmailVersions } from '../../emails/renderer';
import type { Transaction } from '../../platform/database/database';

/**
 * The versions of the transactional e-mails published by the firm (lot H3), read before each message: what is in service now,
 * by name of the e-mail. Their numbers first, then the source of a version not seen yet: a published version never changes,
 * so each one is read once per process. None published: the files of the kit, as before.
 */
export class PublishedEmails {
  private readonly sources = new Map<string, string>();

  async read(tx: Transaction): Promise<EmailVersions> {
    const rows = await tx.templateVersion.findMany({
      where: { state: 'PUBLISHED', templateCode: { startsWith: EMAIL_TEMPLATE_PREFIX } },
      select: { id: true, templateCode: true, number: true },
    });
    const key = (row: { templateCode: string; number: number | null }) => `${row.templateCode}#${row.number}`;
    const missing = rows.filter((row) => !this.sources.has(key(row)));
    if (missing.length > 0)
      for (const row of await tx.templateVersion.findMany({
        where: { id: { in: missing.map((row) => row.id) } },
        select: { templateCode: true, number: true, source: true },
      }))
        this.sources.set(key(row), row.source);
    return Object.fromEntries(
      rows.flatMap((row) => {
        const source = this.sources.get(key(row));
        return source === undefined ? [] : [[row.templateCode.slice(EMAIL_TEMPLATE_PREFIX.length), { number: row.number, source }]];
      }),
    );
  }
}
