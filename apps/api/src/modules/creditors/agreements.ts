import type { CreditorAgreement, PortalAgreement } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { ApiError, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { Outbox } from '../../platform/queue/outbox';
import { Storage } from '../../platform/storage/storage';
import { sizeText } from '../documents/documents.service';
import { checkFile } from '../documents/file-type';

/** Under a neutral name: never that of the creditor (CLAUDE.md, no personal data in a file name). */
export const AGREEMENT_FILE_NAME = 'convention-de-mandat.pdf';

/**
 * Signed mandate agreement (question 198). The Director or the manager puts the PDF on the page of the creditor: its real
 * type is checked, then it waits for ClamAV (task `scan-agreement`). The creditor reads, in its portal, the latest one
 * found clean; a replacement keeps the former one, still shown until the new one is clean.
 */
@Injectable()
export class CreditorAgreements {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /** A creditor this person reads: PostgreSQL decides (404 otherwise). */
  private async seen(creditorId: string): Promise<void> {
    if (!(await this.database.tx.creditor.findUnique({ where: { id: creditorId }, select: { id: true } }))) throw notFound();
  }

  async view(creditorId: string): Promise<CreditorAgreement> {
    await this.seen(creditorId);
    const rows = await this.database.tx.creditorAgreement.findMany({
      where: { creditorId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      select: { sizeBytes: true, scanStatus: true, createdAt: true },
    });
    const clean = rows.findIndex((row) => row.scanStatus === 'CLEAN');
    const shown = clean >= 0 ? rows[clean]! : null;
    const newest = rows[0];
    return {
      shown: shown ? { on: dayOf(shown.createdAt), size: sizeText(shown.sizeBytes) } : null,
      latest: newest && newest.scanStatus !== 'CLEAN' ? { on: dayOf(newest.createdAt), status: newest.scanStatus as 'PENDING' | 'INFECTED' | 'FAILED' } : null,
    };
  }

  /** The body is the file alone: a PDF without anything active, or 415. Its name never left the browser. */
  async upload(creditorId: string, bytes: Uint8Array, declared: string): Promise<void> {
    const { tx } = this.database;
    await this.seen(creditorId);
    if (checkFile(bytes, declared) !== 'PDF') throw new ApiError(415, 'REFUSED');
    const stored = await this.storage.put(bytes);
    try {
      const [who] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
      // The policy refuses anyone but the Director and the manager, whatever the guard let through.
      const agreement = await tx.creditorAgreement.create({
        data: { creditorId, storageKey: stored.key, sizeBytes: stored.size, sha256: stored.sha256, uploadedBy: who!.user_id },
        select: { id: true },
      });
      await this.outbox.add({ queue: 'documents', name: 'scan-agreement', payload: { agreement: agreement.id } });
      await this.audit.log({ action: 'CREDITOR_AGREEMENT_UPLOADED', entity: { type: 'creditor', id: creditorId } });
    } catch (error) {
      // Nothing written: the file goes too.
      await this.storage.remove(stored.key);
      throw error;
    }
  }

  /** The file shown to the creditor, for the team that reads the creditor. */
  async staffFile(creditorId: string): Promise<Buffer> {
    await this.seen(creditorId);
    const found = await this.database.tx.creditorAgreement.findFirst({
      where: { creditorId, scanStatus: 'CLEAN' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { storageKey: true },
    });
    if (!found) throw notFound();
    await this.audit.log({ action: 'CREDITOR_AGREEMENT_DOWNLOADED', entity: { type: 'creditor', id: creditorId } });
    return this.storage.read(found.storageKey);
  }

  private async own() {
    const [found] = await this.database.tx.$queryRaw<{ id: string; storage_key: string; size_bytes: number; created_at: Date }[]>`
      SELECT id, storage_key, size_bytes, created_at FROM app.partner_agreement()`;
    return found ?? null;
  }

  async partnerView(): Promise<PortalAgreement> {
    const found = await this.own();
    return { agreement: found ? { on: dayOf(found.created_at), size: sizeText(found.size_bytes) } : null };
  }

  async partnerFile(creditorId: string): Promise<Buffer> {
    const found = await this.own();
    if (!found) throw notFound();
    await this.audit.log({ action: 'CREDITOR_AGREEMENT_DOWNLOADED', entity: { type: 'creditor', id: creditorId } });
    return this.storage.read(found.storage_key);
  }
}
