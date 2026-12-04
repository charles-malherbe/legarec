import { issuedPassword, mailboxesData, newMailbox, REQUEST_BODIES, type Mailbox } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomInt, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { Staff, StaffOrDelegate } from '../../platform/access/access';
import { auditSentence } from '../../platform/audit/actions';
import { Audit, type AuditEntry } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { capitalized, moment } from '../../platform/format';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';
import { InternalKeys } from '../vault/internal-keys';
import { passwordBinding } from './mailbox-password';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Sizes of an MX Plan mailbox offered by the screen, in megabytes. */
export const MAILBOX_SIZES = [1000, 5000, 10000];
const DOMAIN = '@legarec.fr';
const HISTORY = 50;
/** No letter or digit that reads like another; at least one of each kind, as OVH asks. */
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const ALL = LOWER + UPPER + DIGITS;

/** Drawn here, shown once, kept encrypted for the worker: 20 characters, mixed (OVH: 9 to 30). */
export function drawMailboxPassword(): string {
  const pick = (from: string) => from[randomInt(from.length)]!;
  const characters = [pick(LOWER), pick(UPPER), pick(DIGITS), ...Array.from({ length: 17 }, () => pick(ALL))];
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [characters[index], characters[other]] = [characters[other]!, characters[index]!];
  }
  return characters.join('');
}

interface BoxRow {
  id: string;
  address: string;
  kind: Mailbox['kind'];
  holder: string | null;
  size_mb: number;
  used_mb: number;
  protected: boolean;
  ovh_state: 'PENDING' | 'DONE' | 'FAILED';
  password_changed_at: Date | null;
}

/**
 * OVH MX Plan mailboxes of legarec.fr (Paramètres techniques › Boîtes e-mail). Each change is written by a function of
 * PostgreSQL that checks who acts, then done at OVH by the worker (`mailboxes.jobs.ts`): never an external call here, never
 * a deletion of a mailbox, never a password but once, and recouvrement@ only receives.
 */
@ApiTags('mailboxes')
@Controller('staff/mailboxes')
export class MailboxesController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(InternalKeys) private readonly keys: InternalKeys,
    @Inject(Outbox) private readonly outbox: Outbox,
  ) {}

  @Get()
  @Staff('DIRECTOR', 'DEVELOPER')
  @ApiOkResponse({ standardSchema: mailboxesData })
  async list(): Promise<z.infer<typeof mailboxesData>> {
    const { tx } = this.database;
    const boxes = await tx.$queryRaw<BoxRow[]>`
      SELECT m.id, m.address::text AS address, m.kind::text AS kind, u.first_name || ' ' || u.last_name AS holder, m.size_mb, m.used_mb,
        m.protected, m.ovh_state::text AS ovh_state, m.password_changed_at
      FROM mailboxes m LEFT JOIN users u ON u.id = m.holder_id ORDER BY m.protected DESC, m.address`;
    const [redirections, replies, collection] = await Promise.all([
      tx.mailboxRedirection.findMany({ where: { removing: false }, select: { id: true, mailboxId: true, target: true }, orderBy: { createdAt: 'asc' } }),
      tx.mailboxAutoReply.findMany({ where: { removing: false }, select: { mailboxId: true, text: true, until: true } }),
      tx.vaultSecret.findFirst({ where: { name: 'COLLECTION_MAILBOX_PASSWORD', status: 'VALID' }, select: { id: true } }),
    ]);
    const connection = (box: BoxRow): Mailbox['connection'] => {
      if (box.ovh_state === 'FAILED') return 'ERROR';
      if (box.ovh_state === 'PENDING') return 'PENDING';
      // recouvrement@ is read with the password of the vault (question 93); the others with the one drawn here.
      if (box.protected) return collection ? 'OK' : 'PASSWORD_NEEDED';
      return box.password_changed_at ? 'OK' : 'PASSWORD_NEEDED';
    };
    const replyOf = (mailboxId: string) => {
      const found = replies.find((item) => item.mailboxId === mailboxId);
      return found ? { text: found.text, until: found.until ? found.until.toISOString().slice(0, 10) : null } : null;
    };
    const requests = await tx.$queryRaw<{ id: string; holder: string; local: string; requested_by: string }[]>`
      SELECT r.id, h.first_name || ' ' || h.last_name AS holder, r.local, b.first_name || ' ' || b.last_name AS requested_by
      FROM mailbox_requests r JOIN users h ON h.id = r.user_id JOIN users b ON b.id = r.requested_by
      WHERE r.status = 'OPEN' ORDER BY r.created_at`;
    // Those of the team whose address has no mailbox yet, and none asked for.
    const holders = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT u.id, u.first_name || ' ' || u.last_name AS name FROM users u
      WHERE u.role <> 'CREDITOR' AND u.status IN ('ACTIVE', 'INVITED') AND u.email::text LIKE ${`%${DOMAIN}`}
        AND NOT EXISTS (SELECT 1 FROM mailboxes m WHERE m.address = u.email)
        AND NOT EXISTS (SELECT 1 FROM mailbox_requests r WHERE r.user_id = u.id AND r.status = 'OPEN')
      ORDER BY u.last_name, u.first_name`;
    const history = await tx.$queryRaw<
      { id: string; occurred_at: Date; actor_label: string; behalf: string | null; action: string; params: Record<string, unknown>; address: string | null }[]
    >`
      SELECT a.id, a.occurred_at, a.actor_label, o.first_name || ' ' || o.last_name AS behalf, a.action, a.params,
        coalesce(m.address::text, r.local || ${DOMAIN}) AS address
      FROM audit_log a LEFT JOIN users o ON o.id = a.on_behalf_of_id
        LEFT JOIN mailboxes m ON a.entity_type = 'mailbox' AND m.id = a.entity_id
        LEFT JOIN mailbox_requests r ON a.entity_type = 'mailbox_request' AND r.id = a.entity_id
      WHERE a.entity_type IN ('mailbox', 'mailbox_request') ORDER BY a.occurred_at DESC LIMIT ${HISTORY}`;
    return {
      items: boxes.map((box) => ({
        id: box.id,
        address: box.address,
        holder: box.holder,
        kind: box.kind,
        usedMb: box.used_mb,
        sizeMb: box.size_mb,
        connection: connection(box),
        protected: box.protected,
        redirections: redirections.filter((item) => item.mailboxId === box.id).map(({ id, target }) => ({ id, to: target })),
        autoReply: replyOf(box.id),
      })),
      sizes: MAILBOX_SIZES,
      holders,
      requests: requests.map(({ id, holder, local, requested_by }) => ({ id, holder, local, requestedBy: requested_by })),
      history: history.map((entry) => ({
        id: entry.id,
        when: moment(entry.occurred_at),
        who: entry.actor_label,
        onBehalfOf: entry.behalf,
        what: capitalized(`${auditSentence(entry.action, entry.params)}${entry.address ? ` : ${entry.address}` : ''}`),
      })),
    };
  }

  @Post()
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: issuedPassword })
  async create(@Body({ schema: bodies['POST /mailboxes'] }) body: In<'POST /mailboxes'>): Promise<z.infer<typeof issuedPassword>> {
    const { tx } = this.database;
    let wanted = { local: body.local, holderId: body.holderId, sizeMb: body.sizeMb };
    if (body.requestId !== undefined) {
      // The address and the holder come from the request, never from the screen.
      const asked = await tx.mailboxRequest.findFirst({ where: { id: body.requestId, status: 'OPEN' }, select: { local: true, userId: true } });
      if (!asked) throw conflict('REQUEST_GONE');
      const parsed = newMailbox.safeParse({ local: asked.local, holderId: asked.userId, sizeMb: body.sizeMb });
      if (!parsed.success) throw invalid({ fields: ['local'] });
      wanted = parsed.data;
    }
    if (!MAILBOX_SIZES.includes(wanted.sizeMb)) throw invalid({ fields: ['sizeMb'] });
    if (await tx.mailbox.findFirst({ where: { address: `${wanted.local}${DOMAIN}` }, select: { id: true } })) throw conflict('ADDRESS_TAKEN');
    const id = randomUUID();
    const password = drawMailboxPassword();
    const ring = await this.keys.ring('MAILBOX_SECRETS_KEY');
    await tx.$executeRaw`SELECT app.create_mailbox(${id}::uuid, ${wanted.local}, ${wanted.holderId}::uuid, ${wanted.sizeMb}::integer,
      ${ring.encrypt(password, passwordBinding(id))}, ${body.requestId ?? null}::uuid)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-create', payload: { mailboxId: id } });
    await this.log({ action: 'MAILBOX_CREATED', entity: { type: 'mailbox', id } });
    return { password };
  }

  /** The account of the collaborator is not touched: their invitation waits, and can be cancelled from Équipe. */
  @Delete('requests/:id')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async refuse(@Param('id') id: string): Promise<void> {
    await this.database.tx.$executeRaw`SELECT app.refuse_mailbox_request(${id}::uuid)`;
    await this.log({ action: 'MAILBOX_REQUEST_REFUSED', entity: { type: 'mailbox_request', id } });
  }

  @Post(':id/password')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: issuedPassword })
  async password(@Param('id') id: string): Promise<z.infer<typeof issuedPassword>> {
    const box = await this.box(id);
    if (box.protected) throw forbidden();
    const password = drawMailboxPassword();
    const ring = await this.keys.ring('MAILBOX_SECRETS_KEY');
    await this.database.tx.$executeRaw`SELECT app.renew_mailbox_password(${id}::uuid, ${ring.encrypt(password, passwordBinding(id))})`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-password', payload: { mailboxId: id } });
    await this.log({ action: 'MAILBOX_PASSWORD_CHANGED', entity: { type: 'mailbox', id } });
    return { password };
  }

  @Post(':id/redirections')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async redirect(@Param('id') id: string, @Body({ schema: bodies['POST /mailboxes/:id/redirections'] }) { to }: In<'POST /mailboxes/:id/redirections'>) {
    await this.box(id);
    const redirection = randomUUID();
    await this.database.tx.$executeRaw`SELECT app.add_mailbox_redirection(${redirection}::uuid, ${id}::uuid, ${to}::citext)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-redirection', payload: { redirectionId: redirection } });
    await this.log({ action: 'MAILBOX_REDIRECTION_ADDED', entity: { type: 'mailbox', id } });
  }

  @Put(':id/redirections/:redirectionId')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async changeRedirection(
    @Param('id') id: string,
    @Param('redirectionId') redirection: string,
    @Body({ schema: bodies['PUT /mailboxes/:id/redirections/:redirectionId'] }) { to }: In<'PUT /mailboxes/:id/redirections/:redirectionId'>,
  ) {
    await this.redirection(id, redirection);
    await this.database.tx.$executeRaw`SELECT app.change_mailbox_redirection(${redirection}::uuid, ${id}::uuid, ${to}::citext)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-redirection', payload: { redirectionId: redirection } });
    await this.log({ action: 'MAILBOX_REDIRECTION_CHANGED', entity: { type: 'mailbox', id } });
  }

  @Delete(':id/redirections/:redirectionId')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async removeRedirection(@Param('id') id: string, @Param('redirectionId') redirection: string) {
    await this.redirection(id, redirection);
    await this.database.tx.$executeRaw`SELECT app.remove_mailbox_redirection(${redirection}::uuid, ${id}::uuid)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-redirection', payload: { redirectionId: redirection } });
    await this.log({ action: 'MAILBOX_REDIRECTION_REMOVED', entity: { type: 'mailbox', id } });
  }

  @Put(':id/auto-reply')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async saveReply(@Param('id') id: string, @Body({ schema: bodies['PUT /mailboxes/:id/auto-reply'] }) { text, until }: In<'PUT /mailboxes/:id/auto-reply'>) {
    // recouvrement@ only receives: not even an automatic reply leaves it.
    if ((await this.box(id)).protected) throw forbidden();
    if (!text.trim()) throw invalid({ fields: ['text'] });
    await this.database.tx.$executeRaw`SELECT app.set_mailbox_auto_reply(${id}::uuid, ${text}, ${until}::date)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-auto-reply', payload: { mailboxId: id } });
    await this.log({ action: 'MAILBOX_AUTO_REPLY_SAVED', entity: { type: 'mailbox', id } });
  }

  @Delete(':id/auto-reply')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async removeReply(@Param('id') id: string) {
    await this.box(id);
    await this.database.tx.$executeRaw`SELECT app.remove_mailbox_auto_reply(${id}::uuid)`;
    await this.outbox.add({ queue: 'maintenance', name: 'mailbox-auto-reply', payload: { mailboxId: id } });
    await this.log({ action: 'MAILBOX_AUTO_REPLY_REMOVED', entity: { type: 'mailbox', id } });
  }

  private log(entry: AuditEntry): Promise<void> {
    return this.audit.log(entry);
  }

  private async box(id: string): Promise<{ protected: boolean }> {
    const found = await this.database.tx.mailbox.findUnique({ where: { id }, select: { protected: true } });
    if (!found) throw notFound();
    return found;
  }

  private async redirection(mailboxId: string, id: string): Promise<void> {
    await this.box(mailboxId);
    const found = await this.database.tx.mailboxRedirection.findFirst({ where: { id, mailboxId, removing: false }, select: { id: true } });
    if (!found) throw notFound();
  }
}
