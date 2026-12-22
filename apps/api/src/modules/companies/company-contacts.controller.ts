import { contactSuggestions, type ContactSuggestions } from '@legarec/contracts';
import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ActsOnCases } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { CasesService, normalized, type StaffActor } from '../cases/cases.service';
import { CONTACTS_DAYS } from './company-contacts.jobs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** The contacts Société Contacts publishes for the debtor of a case (22/12/2026), for whoever acts on it: proposals, never added by themselves. */
@ApiTags('cases')
@Controller('staff/cases/:id/contact-suggestions')
export class CompanyContactsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CasesService) private readonly cases: CasesService,
  ) {}

  @Get()
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: contactSuggestions })
  async read(@Param('id') id: string): Promise<ContactSuggestions> {
    const { state, read, known } = await this.state(id);
    const fresh = (kind: 'EMAIL' | 'PHONE', values: string[]) =>
      values.filter((value) => !known.some((contact) => contact.kind === kind && contact.valueNormalized === normalized(kind, value)));
    return {
      state,
      checkedAt: read?.checkedAt.toISOString() ?? null,
      emails: fresh('EMAIL', read?.emails ?? []),
      phones: fresh('PHONE', read?.phones ?? []),
    };
  }

  /**
   * Asked when the tab opens and nothing was read for thirty days: by the worker, never in the request. 409 CONTACTS_OFF
   * without a key, CONTACTS_NOT_APPLICABLE without the SIREN of a company, CASE_CLOSED, CONTACTS_RECENT.
   */
  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CONTACTS_OFF, CONTACTS_NOT_APPLICABLE, CASE_CLOSED, CONTACTS_RECENT' })
  async ask(@Param('id') id: string): Promise<void> {
    const { state, debtorId, closed } = await this.state(id);
    if (state === 'NOT_A_COMPANY') throw conflict('CONTACTS_NOT_APPLICABLE');
    if (closed) throw conflict('CASE_CLOSED');
    if (state === 'OFF') throw conflict('CONTACTS_OFF');
    if (state === 'READ') throw conflict('CONTACTS_RECENT');
    // A reading counts in the subscription of the firm.
    await this.limits.take({ name: 'company-contacts', max: 1, seconds: 600 }, debtorId);
    await this.limits.take({ name: 'company-contacts-user', max: 60, seconds: 3600 }, (currentActor() as StaffActor).userId);
    await this.outbox.add({ queue: 'checks', name: 'company-contacts', payload: { debtor: debtorId } });
  }

  private async state(id: string) {
    const { tx } = this.database;
    if (!UUID.test(id)) throw notFound();
    // Unknown, of someone else, anonymized: as every action on a case.
    await this.cases.acting(id);
    const found = await tx.case.findUnique({
      where: { id },
      select: {
        closedOn: true,
        debtorId: true,
        debtor: { select: { kind: true, siren: true } },
        // The wrong ones too: an address that bounced is not proposed again.
        contacts: { select: { kind: true, valueNormalized: true } },
      },
    });
    if (!found) throw notFound();
    const base = { debtorId: found.debtorId, closed: found.closedOn !== null, known: found.contacts };
    if (found.debtor.kind !== 'COMPANY' || !found.debtor.siren) return { ...base, state: 'NOT_A_COMPANY' as const, read: null };
    const [key] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.societe_contacts_ready() AS ready`;
    if (!key?.ready) return { ...base, state: 'OFF' as const, read: null };
    const read = await tx.companyContact.findFirst({
      where: { siren: found.debtor.siren, checkedAt: { gt: new Date(Date.now() - CONTACTS_DAYS * 86_400_000) } },
      select: { checkedAt: true, emails: true, phones: true },
    });
    return { ...base, state: read ? ('READ' as const) : ('NEVER' as const), read };
  }
}
