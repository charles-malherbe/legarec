import {
  readTotp,
  REQUEST_BODIES,
  totpText,
  VAULT_ENTRIES_MAX,
  vaultEntries,
  vaultSecret,
  type VaultEntryBody,
  type VaultSecretValue,
} from '@legarec/contracts';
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
/** The lines written before the kinds (26/12/2026) name none: they are sign-ins. */
type Details = Pick<VaultEntryBody, 'name' | 'site' | 'login' | 'kind'> & { twoFactor?: boolean };
const me = () => (currentActor() as StaffActor).userId;
const french = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/**
 * Mon compte › Coffre (24/12/2026): the sign-ins, codes and notes a member of the team keeps. The policies of the table give each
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
    const items = found.map(({ id, details_cipher: cipher, updated_at: updatedAt }) => {
      const { kind = 'LOGIN', name, site, login, twoFactor = false } = this.details(id, cipher);
      return { id, kind, name, site, login, twoFactor, updatedOn: updatedAt.toISOString() };
    });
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
    const kind = body.kind ?? (await this.kindOf(id));
    // An application installed before the codes sends none: what is kept stays.
    const totp = body.totp ?? (await this.secretOf(id))?.totp;
    const { count } = await this.database.tx.personalVaultEntry.updateMany({
      where: { id, userId: me() },
      data: { ...this.seal(id, { ...body, kind, totp }), updatedAt: new Date() },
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
    const secret = await this.secretOf(id);
    if (!secret) throw notFound();
    await this.log('VAULT_ENTRY_REVEALED', id);
    return secret;
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string): Promise<void> {
    const { count } = await this.database.tx.personalVaultEntry.deleteMany({ where: { id, userId: me() } });
    if (!count) throw notFound();
    await this.log('VAULT_ENTRY_REMOVED', id);
  }

  /** What the entry already is, for an application that does not know the kinds: changed there, a note stays a note. */
  private async kindOf(id: string) {
    const [found] = await this.database.tx.$queryRaw<{ cipher: Uint8Array }[]>`SELECT details_cipher AS cipher FROM app.my_vault() WHERE id = ${id}::uuid`;
    return found && this.details(id, found.cipher).kind;
  }

  private async secretOf(id: string): Promise<VaultSecretValue | null> {
    const [found] = await this.database.tx.$queryRaw<{ cipher: Uint8Array | null }[]>`SELECT app.my_vault_secret(${id}::uuid) AS cipher`;
    if (!found?.cipher) return null;
    // The lines written before the codes (30/12/2026) hold none.
    return { totp: '', ...(JSON.parse(this.vault.openFor({ table: TABLE, id, column: 'secret_cipher' }, found.cipher)) as Omit<VaultSecretValue, 'totp'>) };
  }

  private details(id: string, cipher: Uint8Array) {
    return JSON.parse(this.vault.openFor({ table: TABLE, id, column: 'details_cipher' }, cipher)) as Details;
  }

  private seal(id: string, { kind = 'LOGIN', name, site, login, password, note, totp: typed = '' }: VaultEntryBody) {
    const key = kind === 'LOGIN' ? readTotp(typed) : null;
    const details: Details = { kind, name, site, login, twoFactor: key !== null };
    const secret: VaultSecretValue = { password, note, totp: key ? totpText(key) : '' };
    return {
      detailsCipher: new Uint8Array(this.vault.sealFor({ table: TABLE, id, column: 'details_cipher' }, JSON.stringify(details))),
      secretCipher: new Uint8Array(this.vault.sealFor({ table: TABLE, id, column: 'secret_cipher' }, JSON.stringify(secret))),
    };
  }

  private log(action: Extract<AuditAction, `VAULT_ENTRY_${string}`>, id: string) {
    return this.audit.log({ action, entity: { type: 'personal_vault_entry', id } });
  }
}
