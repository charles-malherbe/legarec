import type { PlanSignatureProof } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Database } from '../../platform/database/database';
import { notFound } from '../../platform/errors/api-error';
import { Storage } from '../../platform/storage/storage';
import { InternalKeys } from '../vault/internal-keys';
import { sealMatches } from './plan-seal';

/**
 * « Vérifier la signature » (question 449): the proof kept for a plan the team reads (PostgreSQL chooses), with its two
 * checks made again now: the seal on the facts kept, and the fingerprint of the PDF read on the file stored.
 */
@Injectable()
export class PlanSignatureProofs {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(InternalKeys) private readonly keys: InternalKeys,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  async proof(planId: string): Promise<PlanSignatureProof> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<
      {
        id: string;
        plan_id: string;
        case_id: string;
        creditor_id: string;
        signer_name: string;
        signed_at: Date;
        ip: string | null;
        user_agent: string;
        code_channel: string;
        code_destination_masked: string;
        consent_text: string;
        consent_version: string;
        document_id: string;
        document_sha256: string;
        seal: Uint8Array | null;
        signed_document_id: string | null;
        signer_phone: string | null;
      }[]
    >`SELECT s.id, s.plan_id, s.case_id, s.creditor_id, s.signer_name, s.signed_at, host(s.ip) AS ip, s.user_agent, s.code_channel,
        s.code_destination_masked, s.consent_text, s.consent_version, s.document_id, s.document_sha256, s.seal, s.signed_document_id, s.signer_phone
      FROM plan_signatures s WHERE s.plan_id = ${planId}::uuid`;
    if (!row) throw notFound();
    const facts = {
      id: row.id,
      planId: row.plan_id,
      caseId: row.case_id,
      creditorId: row.creditor_id,
      signerName: row.signer_name,
      signedAt: row.signed_at,
      ip: row.ip,
      userAgent: row.user_agent,
      codeChannel: row.code_channel,
      codeDestinationMasked: row.code_destination_masked,
      consentText: row.consent_text,
      consentVersion: row.consent_version,
      documentSha256: row.document_sha256,
      signerPhone: row.signer_phone,
    };
    const document = await tx.document.findFirst({ where: { id: row.document_id, purgedAt: null }, select: { storageKey: true } });
    let documentValid = false;
    if (document) {
      try {
        documentValid =
          createHash('sha256')
            .update(await this.storage.read(document.storageKey))
            .digest('hex') === row.document_sha256;
      } catch {
        documentValid = false;
      }
    }
    return {
      planId: row.plan_id,
      signer: row.signer_name,
      signedAt: row.signed_at.toISOString(),
      ip: row.ip,
      userAgent: row.user_agent,
      channel: row.code_channel === 'SMS' ? 'SMS' : 'EMAIL',
      destination: row.code_destination_masked,
      phone: row.signer_phone,
      consentText: row.consent_text,
      consentVersion: row.consent_version,
      documentSha256: row.document_sha256,
      seal: row.seal ? Buffer.from(row.seal).toString('hex') : '',
      signedDocumentId: row.signed_document_id,
      sealValid: sealMatches(await this.keys.keys('PLAN_SEAL_KEY'), facts, row.seal),
      documentValid,
    };
  }
}
