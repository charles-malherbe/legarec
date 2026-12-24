import { REQUEST_BODIES, VAULT_ENTRIES_MAX, vaultEntries, vaultSecret, type VaultEntryBody, type VaultSecretValue } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AnyStaff } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { Audit } from '../../platform/audit/audit';
import type { AuditAction } from '../../platform/audit/actions';
import { Database } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { Vault } from '../vault/vault';

const bodies = REQUEST_BODIES.staff;
const TABLE = 'personal_vault_entries';
type Details = Pick<VaultEntryBody, 'name' | 'site' | 'login'>;
const me = () => (currentActor() as StaffActor).userId;
const french = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/**
 * Mon compte › Coffre (24/12/2026): the sign-ins of the sites a member of the team uses. The policies of the table give each
 * one their own lines alone, whatever the role. The list never holds a password; one is opened at a time, after a proof of
 * identity, and the audit log says that it was, never which site nor what.
 */
@ApiTags('account')
@Controller('staff/account/vault')
@AnyStaff()
export class PersonalVaultController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Vault) private readonly vault: Vault,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: vaultEntries })
  async list(): Promise<z.infer<typeof vaultEntries>> {
    const found = await this.database.tx.$queryRaw<{ id: string; details_cipher: Uint8Array; updated_at: Date }[]>`SELECT * FROM app.my_vault()`;
    const items = found.map(({ id, details_cipher: cipher, updated_at: updatedAt }) => ({
      id,
      ...(JSON.parse(this.vault.openFor({ table: TABLE, id, column: 'details_cipher' }, cipher)) as Details),
      updatedOn: updatedAt.toISOString(),
    }));
    return { items: items.sort((one, other) => french.compare(one.name, other.name)) };
  }

  @Post()
  @HttpCode(204)
  @ApiNoContentResponse()
  async add(@Body({ schema: bodies['POST /account/vault'] }) body: VaultEntryBody): Promise<void> {
    const { tx } = this.database;
    const userId = me();
    if ((await tx.personalVaultEntry.count({ where: { userId } })) >= VAULT_ENTRIES_MAX) throw conflict('VAULT_FULL');
    const id = randomUUID();
    await tx.personalVaultEntry.createMany({ data: [{ id, userId, ...this.seal(id, body) }] });
    await this.log('VAULT_ENTRY_ADDED', id);
  }

  @Put(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async change(@Param('id') id: string, @Body({ schema: bodies['PUT /account/vault/:id'] }) body: VaultEntryBody): Promise<void> {
    const { count } = await this.database.tx.personalVaultEntry.updateMany({
      where: { id, userId: me() },
      data: { ...this.seal(id, body), updatedAt: new Date() },
    });
    if (!count) throw notFound();
    await this.log('VAULT_ENTRY_CHANGED', id);
  }

  @RequiresProof()
  @Post(':id/reveal')
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: vaultSecret })
  async reveal(@Param('id') id: string): Promise<VaultSecretValue> {
    const [found] = await this.database.tx.$queryRaw<{ cipher: Uint8Array | null }[]>`SELECT app.my_vault_secret(${id}::uuid) AS cipher`;
    if (!found?.cipher) throw notFound();
    await this.log('VAULT_ENTRY_REVEALED', id);
    return JSON.parse(this.vault.openFor({ table: TABLE, id, column: 'secret_cipher' }, found.cipher)) as VaultSecretValue;
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string): Promise<void> {
    const { count } = await this.database.tx.personalVaultEntry.deleteMany({ where: { id, userId: me() } });
    if (!count) throw notFound();
    await this.log('VAULT_ENTRY_REMOVED', id);
  }

  private seal(id: string, { name, site, login, password, note }: VaultEntryBody) {
    const details: Details = { name, site, login };
    const secret: VaultSecretValue = { password, note };
    return {
      detailsCipher: new Uint8Array(this.vault.sealFor({ table: TABLE, id, column: 'details_cipher' }, JSON.stringify(details))),
      secretCipher: new Uint8Array(this.vault.sealFor({ table: TABLE, id, column: 'secret_cipher' }, JSON.stringify(secret))),
    };
  }

  private log(action: Extract<AuditAction, `VAULT_ENTRY_${string}`>, id: string) {
    return this.audit.log({ action, entity: { type: 'personal_vault_entry', id } });
  }
}
