import { firmSignature, REQUEST_BODIES, type FirmSignature } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AnyStaff, Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, forbidden, invalid } from '../../platform/errors/api-error';
import { dayOf, sizeText } from '../../platform/format';
import { currentActor, uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';
import { Storage } from '../../platform/storage/storage';
import { checkFile } from '../documents/file-type';
import { Vault } from '../vault/vault';

/** Where the choice of the Directeur signataire is kept: outside the section « Cabinet », whose version it leaves alone. */
export const SIGNER_KEY = 'firm.signature.director';
/** Wide enough for a scan at 300 dpi of a signature, small enough for Chromium to draw without weight. */
const SIDE_MAX = 4000;

/** Width and height read in the header of a PNG or a JPEG; null when they cannot be read. */
export function imageSize(bytes: Uint8Array, kind: 'PNG' | 'JPEG'): { width: number; height: number } | null {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'PNG') {
    if (data.length < 24 || data.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) return null;
    const marker = data[offset + 1]!;
    // A start of frame (but the DHT, JPG and DAC markers, which share the range): its height, then its width.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
    offset += 2 + data.readUInt16BE(offset + 2);
  }
  return null;
}

/** The Directeur signataire as PostgreSQL decides (`app.firm_signer`): chosen and in office, or else the first in office. */
export async function firmSigner(tx: Transaction) {
  const [row] = await tx.$queryRaw<{ director_id: string; first_name: string; last_name: string; chosen: boolean; signature_id: string | null }[]>`
    SELECT director_id, first_name, last_name, chosen, signature_id FROM app.firm_signer()`;
  return row ?? null;
}

/**
 * « Signature des courriers » (questions 308 and 378, 07/12/2026), in Paramètres › Cabinet. A Director chooses the
 * Directeur signataire among the Directors in office, and puts the image of their own signature: a PNG or a JPEG, its real
 * type, its weight and its size checked, then read by ClamAV (task `scan-signature`). The letters carry the image of the
 * Directeur signataire found clean; without one, they are signed as before.
 */
@Injectable()
export class FirmSignatures {
  /** On the disk of the server, like the logo, never in the bucket (12/12/2026). */
  private readonly storage: Storage;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Storage) shared: Storage,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Vault) private readonly vault: Vault,
  ) {
    this.storage = shared.serverOnly();
  }

  async view(): Promise<FirmSignature> {
    const { tx } = this.database;
    const actor = currentActor();
    const director = actor.kind === 'staff' && actor.role === 'DIRECTOR';
    const people = await tx.user.findMany({
      where: { role: 'DIRECTOR', status: 'ACTIVE' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, firstName: true, lastName: true },
    });
    const usable = await tx.directorSignature.findMany({
      where: { directorId: { in: people.map((person) => person.id) }, scanStatus: 'CLEAN', withdrawnAt: null },
      select: { directorId: true },
    });
    const withImage = new Set(usable.map((row) => row.directorId));
    const directors = people.map((person) => ({ id: person.id, name: `${person.firstName} ${person.lastName}`, image: withImage.has(person.id) }));
    const signer = await firmSigner(tx);
    const chosen = signer ? directors.find((item) => item.id === signer.director_id) : undefined;
    return {
      canChoose: director,
      directors,
      signer: chosen && signer ? { ...chosen, chosen: signer.chosen } : null,
      own: director && actor.kind === 'staff' ? await this.own(actor.userId) : null,
    };
  }

  /** One's own image in use, and a newer one that is not (yet): as a signed agreement (question 198). */
  private async own(userId: string): Promise<NonNullable<FirmSignature['own']>> {
    const rows = await this.database.tx.directorSignature.findMany({
      where: { directorId: userId, withdrawnAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      select: { sizeBytes: true, scanStatus: true, createdAt: true },
    });
    const shown = rows.find((row) => row.scanStatus === 'CLEAN');
    const newest = rows[0];
    return {
      shown: shown ? { on: dayOf(shown.createdAt), size: sizeText(shown.sizeBytes) } : null,
      latest: newest && newest.scanStatus !== 'CLEAN' ? { on: dayOf(newest.createdAt), status: newest.scanStatus as 'PENDING' | 'INFECTED' | 'FAILED' } : null,
    };
  }

  /** A Director, as PostgreSQL knows them, whatever the guard let through. */
  private async director(tx: Transaction): Promise<void> {
    const [row] = await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`;
    if (row?.role !== 'DIRECTOR') throw forbidden();
  }

  /** A Director chooses the Directeur signataire; `current` is the one shown when they confirmed (409 if it changed). */
  async choose(body: z.infer<(typeof REQUEST_BODIES.staff)['PUT /firm-signature/signer']>): Promise<void> {
    const { tx } = this.database;
    // One after the other, as the other settings: the former value kept is the one replaced.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('settings', 0))`;
    const signer = await firmSigner(tx);
    if ((signer?.director_id ?? null) !== body.current) throw conflict('CHANGED');
    const wanted = await tx.user.findFirst({ where: { id: body.directorId, role: 'DIRECTOR', status: 'ACTIVE' }, select: { id: true } });
    if (!wanted) throw invalid({ fields: ['directorId'] });
    if (signer?.chosen && signer.director_id === wanted.id) return;
    const former = await tx.setting.findUnique({ where: { key: SIGNER_KEY }, select: { value: true } });
    const version = randomUUID();
    const previous = former ? this.vault.sealFor({ table: 'setting_versions', id: version, column: 'previous_cipher' }, JSON.stringify(former.value)) : null;
    await tx.$executeRaw`SELECT app.save_setting(${SIGNER_KEY}, ${JSON.stringify(wanted.id)}::jsonb, ${version}::uuid, ${previous})`;
    await this.audit.log({ action: 'FIRM_SIGNER_CHANGED' });
  }

  /** The body is the image alone: a PNG or a JPEG of its announced type, 4 000 pixels a side at most, or 415. */
  async upload(bytes: Uint8Array, declared: string): Promise<void> {
    const { tx } = this.database;
    await this.director(tx);
    const kind = checkFile(bytes, declared);
    if (kind !== 'PNG' && kind !== 'JPEG') throw new ApiError(415, 'REFUSED');
    const size = imageSize(bytes, kind);
    if (!size || size.width < 1 || size.height < 1 || size.width > SIDE_MAX || size.height > SIDE_MAX) throw new ApiError(415, 'REFUSED');
    const stored = await this.storage.put(bytes);
    try {
      const [who] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
      // The policy refuses anyone but a Director, for their own signature, whatever the guard let through.
      const signature = await tx.directorSignature.create({
        data: { directorId: who!.user_id, storageKey: stored.key, kind, sizeBytes: stored.size, sha256: stored.sha256 },
        select: { id: true },
      });
      await this.outbox.add({ queue: 'documents', name: 'scan-signature', payload: { signature: signature.id } });
      await this.audit.log({ action: 'DIRECTOR_SIGNATURE_UPLOADED' });
    } catch (error) {
      // Nothing written: the file goes too.
      await this.storage.remove(stored.key);
      throw error;
    }
  }

  /** A Director withdraws their own image: the letters are signed without it, and the worker erases its files. */
  async withdraw(): Promise<void> {
    const { tx } = this.database;
    await this.director(tx);
    const [who] = await tx.$queryRaw<{ user_id: string }[]>`SELECT app.user_id() AS user_id`;
    const rows = await tx.directorSignature.findMany({ where: { directorId: who!.user_id, withdrawnAt: null }, select: { id: true } });
    if (!rows.length) return;
    await tx.directorSignature.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { withdrawnAt: new Date() } });
    for (const row of rows) await this.outbox.add({ queue: 'documents', name: 'erase-signature', payload: { signature: row.id } });
    await this.audit.log({ action: 'DIRECTOR_SIGNATURE_WITHDRAWN' });
  }
}

const bodies = REQUEST_BODIES.staff;

@ApiTags('settings')
@Controller('staff/firm-signature')
export class FirmSignatureController {
  constructor(@Inject(FirmSignatures) private readonly signatures: FirmSignatures) {}

  @Get()
  @AnyStaff()
  @ApiOkResponse({ standardSchema: firmSignature })
  view() {
    return this.signatures.view();
  }

  @Put('signer')
  @Staff('DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  choose(@Body({ schema: bodies['PUT /firm-signature/signer'] }) body: z.infer<(typeof bodies)['PUT /firm-signature/signer']>) {
    return this.signatures.choose(body);
  }

  /** The body is the image alone, without its name. */
  @Post('image')
  @Staff('DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  upload(@Body({ schema: bodies['POST /firm-signature/image'] }) bytes: Uint8Array) {
    return this.signatures.upload(bytes, uploadedType());
  }

  @Delete('image')
  @Staff('DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  withdraw() {
    return this.signatures.withdraw();
  }
}
