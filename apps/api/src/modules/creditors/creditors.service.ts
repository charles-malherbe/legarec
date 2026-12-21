import {
  hasDelegation,
  isValidSiren,
  type CreditorFile,
  type CreditorListItem,
  type CreditorFigures,
  type MandateForm,
  type MandateVersion,
  type NewCreditor,
  directs,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { siretText, type bankAccountChange, type creditorChanges, type creditorChoices, type creditorDetail, type mandateAmendment } from '@legarec/contracts';
import { Audit } from '../../platform/audit/audit';
import type { Actor } from '../../platform/database/actor';
import { Database, type Transaction } from '../../platform/database/database';
import { containing, joined, sql, wordsOf } from '../../platform/database/sql';
import { conflict, invalid, notFound } from '../../platform/errors/api-error';
import { capitalized, ago, dayOf, moment } from '../../platform/format';
import { companyOf } from '../companies/company-records';
import { STATUS_LABELS } from '../cases/labels';
import { shownStatuses } from '../cases/shown-status';
import { lateDays } from './late';
import { currentOf, dayText, hasContract, percent, signedOn, stateOf, termsOf } from './mandates';
import { SettingValues } from '../settings/values';
import { Vault } from '../vault/vault';
import { ScenariosService } from '../reminders/scenarios.service';

export type StaffActor = Extract<Actor, { kind: 'staff' }>;
type Identity = NewCreditor['identity'];
type Account = z.infer<typeof bankAccountChange>['account'];

const compact = (value: string) => value.replace(/\s/gu, '').toUpperCase();
const date = (value: string) => new Date(`${value}T00:00:00Z`);
const dayBefore = (value: string) => new Date(date(value).getTime() - 86_400_000);
export const initialsOf = (name: string) =>
  name
    .split(/[\s-]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
const masked = (iban: string) => `${iban.slice(0, 4)} •••• •••• ${iban.slice(-4)}`;
const shortName = (person: { firstName: string; lastName: string }) => `${person.firstName.charAt(0)}. ${person.lastName}`;
const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;
const person = { select: { firstName: true, lastName: true } } as const;

type MandateRow = NonNullable<Awaited<ReturnType<CreditorsService['mandates']>>[number]>;

interface Totals {
  debtors: number;
  invoices: number;
  outstanding: number;
  /** Principal of every invoice entrusted, paid or not. */
  entrusted: number;
  /** Payments received this year, in Paris, a bounced cheque left out. */
  recoveredYear: number;
  /** Payments received since the start, a bounced cheque left out. */
  recoveredTotal: number;
}
const NONE: Totals = { debtors: 0, invoices: 0, outstanding: 0, entrusted: 0, recoveredYear: 0, recoveredTotal: 0 };

/** Two months before its end, a mandate is to be renewed. */
const RENEWAL_DAYS = 60;

/** Creditors, mandates and accounts. The Director and the manager act in their own right; the account is the Director's, or their delegate's. */
@Injectable()
export class CreditorsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Vault) private readonly vault: Vault,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(ScenariosService) private readonly scenarios: ScenariosService,
  ) {}

  async list(): Promise<CreditorListItem[]> {
    const found = await this.listed();
    const totals = await this.totals(found.map((item) => item.id));
    return found.map((item) => this.summary(item, totals.get(item.id) ?? NONE));
  }

  /** The figures of the header of the list: the same creditors and the same cases as the list, never a value typed in the screen. */
  async figures(): Promise<CreditorFigures> {
    const found = await this.listed();
    const totals = [...(await this.totals(found.map((item) => item.id))).values()];
    const entrusted = totals.reduce((total, item) => total + item.entrusted, 0);
    const recovered = totals.reduce((total, item) => total + item.recoveredTotal, 0);
    const fees = found.flatMap((item) => currentOf(item.mandates)?.amicableRateBp ?? []);
    return {
      year: Number(dayOf(new Date()).slice(0, 4)),
      activeMandates: fees.length,
      // Weighted by what each creditor entrusted, as the rate of each card.
      recoveryRate: entrusted ? Math.min(100, Math.round((recovered / entrusted) * 100)) : null,
      // A plain mean of the mandates in force: each creditor counts once, whatever its portfolio.
      meanFeeBp: fees.length ? Math.round(fees.reduce((total, fee) => total + fee, 0) / fees.length) : null,
    };
  }

  /** The active creditors the person may read (row security), with their mandates. */
  private listed() {
    return this.database.tx.creditor.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, siren: true, sector: true, manager: person, mandates: { orderBy: { startsOn: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  /** Under the search box. */
  async named(query: string, limit: number) {
    const words = wordsOf(query);
    if (words.length === 0) return [];
    const number = query.replace(/\s/gu, '');
    const found = await this.database.tx.$queryRaw<{ id: string; name: string; siren: string | null }[]>`
      SELECT id, name, siren FROM creditors
      WHERE status = 'ACTIVE' AND ((${joined(
        words.map((word) => sql`(unaccent(name) ILIKE ${containing(word)} OR unaccent(legal_name) ILIKE ${containing(word)})`),
        ' AND ',
      )}) OR (${/^\d{3,14}$/u.test(number)} AND siren LIKE ${`${number.slice(0, 9)}%`}))
      ORDER BY name, id LIMIT ${limit}`;
    const totals = await this.totals(found.map((item) => item.id));
    return found.map((item) => ({ ...item, debtors: (totals.get(item.id) ?? NONE).debtors }));
  }

  /** The creditor an address names: its identifier, or its SIREN (20/12/2026). */
  private async addressed(key: string): Promise<string> {
    if (!/^\d{9}$/u.test(key)) return key;
    const found = await this.database.tx.creditor.findUnique({ where: { siren: key }, select: { id: true } });
    if (!found) throw notFound();
    return found.id;
  }

  async detail(actor: StaffActor, key: string): Promise<z.infer<typeof creditorDetail>> {
    const id = await this.addressed(key);
    const item = await this.database.tx.creditor.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        siren: true,
        sector: true,
        portalEnabled: true,
        createdAt: true,
        manager: person,
        mandates: { orderBy: { startsOn: 'asc' } },
        contacts: { where: { isMain: true } },
      },
    });
    if (!item) throw notFound();
    const totals = (await this.totals([id])).get(id) ?? NONE;
    const current = currentOf(item.mandates);
    // In the order of their start: the first one to come is the next.
    const next = item.mandates.find((mandate) => stateOf(mandate) === 'TO_COME');
    const [main] = item.contacts;
    return {
      ...this.summary(item, totals),
      mandateSince: dayText(item.mandates[0]?.startsOn ?? item.createdAt),
      ownerName: item.manager ? fullName(item.manager) : '',
      totalDebtors: totals.debtors,
      portfolio: await this.portfolio(id),
      // Payments and remittances: with their own modules.
      payouts: [],
      nextPayout: { date: dayOf(new Date()), net: 0, gross: 0, fee: 0 },
      activity: await this.activity(id),
      mandateTerms: current ? termsOf(current, 'creditor') : [],
      mandate: current ? versionOf(current, await signedOn(this.database.tx, id)) : null,
      nextMandateOn: next ? dayText(next.startsOn) : null,
      contact: {
        name: main?.name ?? '',
        title: main?.title ?? '',
        phone: main?.phone ?? '',
        // No address is made up: the firm's own was shown for a creditor without a main contact.
        email: main?.email ?? '',
        portalEnabled: item.portalEnabled,
      },
      company: await companyOf(this.database.tx, item.siren, 'creditor'),
    };
  }

  // ---------------------------------------------------------------- Form « Créancier et mandat »

  async choices(actor: StaffActor): Promise<z.infer<typeof creditorChoices>> {
    const managers = await this.database.tx.user.findMany({
      where: { status: 'ACTIVE', role: { in: ['DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] } },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const values = await SettingValues.read(this.database.tx);
    const rate = /^(\d{1,3}(?:[.,]\d{1,2})?)/u.exec(values.text('firm', 'reversements', 'commission'))?.[1];
    return {
      managers: managers.map((manager) => ({ id: manager.id, name: fullName(manager) })),
      bankAccess: this.bankAccess(actor),
      defaults: { amicableRateBp: rate ? Math.min(10_000, Math.round(Number(rate.replace(',', '.')) * 100)) : 0 },
    };
  }

  async file(actor: StaffActor, key: string): Promise<CreditorFile> {
    const id = await this.addressed(key);
    const { tx } = this.database;
    const item = await tx.creditor.findUnique({
      where: { id },
      select: {
        id: true,
        version: true,
        siren: true,
        name: true,
        legalName: true,
        vatNumber: true,
        sector: true,
        address: true,
        postalCode: true,
        city: true,
        managerId: true,
        portalEnabled: true,
        updatedBy: true,
        updatedAt: true,
        mandates: { orderBy: { startsOn: 'desc' } },
        contacts: { orderBy: [{ isMain: 'desc' }, { name: 'asc' }] },
      },
    });
    if (!item) throw notFound();
    const author = item.updatedBy ? await tx.user.findUnique({ where: { id: item.updatedBy }, select: { firstName: true, lastName: true } }) : null;
    const access = this.bankAccess(actor);
    const account =
      access === 'EDIT'
        ? await tx.creditorBankAccount.findFirst({
            where: { creditorId: id, validUntil: null },
            select: { id: true, holder: true, ibanMasked: true, bic: true, validFrom: true, confirmedAt: true, confirmedWith: true, createdBy: true },
          })
        : null;
    const signed = await signedOn(tx, id);
    const typist = account ? await tx.user.findUnique({ where: { id: account.createdBy }, select: { firstName: true, lastName: true } }) : null;
    return {
      id,
      version: item.version,
      siren: item.siren ?? '',
      identity: {
        legalName: item.legalName ?? item.name,
        name: item.name,
        sector: item.sector ?? '',
        vatNumber: item.vatNumber ?? '',
        address: item.address ?? '',
        postalCode: item.postalCode ?? '',
        city: item.city ?? '',
        managerId: item.managerId,
        portalEnabled: item.portalEnabled,
      },
      contacts: item.contacts.map(({ name, title, email, phone, isMain }) => ({ name, title: title ?? '', email, phone: phone ?? '', isMain })),
      mandates: item.mandates.map((mandate) => versionOf(mandate, signed)),
      openCases: await tx.case.count({ where: { creditorId: id, closedOn: null } }),
      updatedBy: author ? fullName(author) : null,
      updatedAt: capitalized(ago(item.updatedAt)),
      bankAccess: access,
      bankAccount: account && {
        id: account.id,
        holder: account.holder,
        masked: account.ibanMasked,
        bic: account.bic,
        since: dayOf(account.validFrom),
        confirmed: account.confirmedAt ? { on: dayOf(account.confirmedAt), with: account.confirmedWith ?? '' } : null,
        enteredBy: typist ? fullName(typist) : '',
        enteredByMe: account.createdBy === actor.userId,
      },
    };
  }

  async create(actor: StaffActor, body: NewCreditor): Promise<{ id: string }> {
    const { tx } = this.database;
    const siren = compact(body.siren);
    if (await tx.creditor.findUnique({ where: { siren }, select: { id: true } })) throw conflict('SIREN_TAKEN');
    await this.checkManager(body.identity.managerId);
    const id = randomUUID();
    await tx.creditor.create({ data: { id, siren, ...columns(body.identity), updatedBy: actor.userId }, select: { id: true } });
    await this.writeContacts(tx, id, body.contacts);
    const scenario = await this.scenarios.choice(body.mandate);
    await tx.mandate.create({ data: { creditorId: id, ...mandateColumns(body.mandate), ...scenario, createdBy: actor.userId }, select: { id: true } });
    await this.audit.log({ action: 'CREDITOR_CREATED', entity: { type: 'creditor', id } });
    return { id };
  }

  async change(actor: StaffActor, id: string, { version, siren: typed, identity, contacts }: z.infer<typeof creditorChanges>): Promise<void> {
    const { tx } = this.database;
    await this.checkManager(identity.managerId);
    const siren = compact(typed);
    const before = await tx.creditor.findUnique({ where: { id }, select: { siren: true, siret: true } });
    if (!before) throw notFound();
    // A new SIREN, corrected by the Director or the manager: unique, and the SIRET of another company is dropped.
    const renumbered = (before.siren ?? '') !== siren;
    if (renumbered && !isValidSiren(siren)) throw invalid({ fields: ['siren'] });
    if (renumbered && (await tx.creditor.findUnique({ where: { siren }, select: { id: true } }))) throw conflict('SIREN_TAKEN');
    const number = renumbered ? { siren, ...(before.siret && !before.siret.startsWith(siren) ? { siret: null } : {}) } : {};
    const { count } = await tx.creditor.updateMany({
      where: { id, version },
      data: { ...columns(identity), ...number, version: { increment: 1 }, updatedBy: actor.userId, updatedAt: new Date() },
    });
    if (!count) {
      if (!(await tx.creditor.findUnique({ where: { id }, select: { id: true } }))) throw notFound();
      throw conflict('CHANGED');
    }
    await tx.creditorContact.deleteMany({ where: { creditorId: id } });
    await this.writeContacts(tx, id, contacts);
    await this.audit.log({ action: 'CREDITOR_CHANGED', entity: { type: 'creditor', id } });
  }

  /** The terms of a mandate never change: the new one starts where the former one ends. Cases already open keep theirs. */
  async amend(actor: StaffActor, id: string, { amends, mandate }: z.infer<typeof mandateAmendment>): Promise<void> {
    const { tx } = this.database;
    await this.locked(tx, id);
    const [last] = await tx.mandate.findMany({ where: { creditorId: id }, orderBy: { startsOn: 'desc' }, take: 1 });
    if (!last || last.id !== amends) throw conflict('CHANGED');
    if (mandate.startsOn <= dayText(last.startsOn)) throw invalid({ fields: ['mandate.startsOn'] });
    // A mandate that ended before is not extended by its amendment.
    const end = dayBefore(mandate.startsOn);
    if (last.endsOn === null || last.endsOn > end) await tx.mandate.update({ where: { id: last.id }, data: { endsOn: end }, select: { id: true } });
    // A scenario of the firm hidden since: kept by the amendment of a mandate that followed it.
    const scenario = await this.scenarios.choice(mandate, last.scenarioId);
    const { id: added } = await tx.mandate.create({
      data: { creditorId: id, amendsId: last.id, ...mandateColumns(mandate), ...scenario, createdBy: actor.userId },
      select: { id: true },
    });
    await this.audit.log({ action: 'MANDATE_AMENDED', entity: { type: 'mandate', id: added } });
  }

  // ---------------------------------------------------------------- Account of the remittances

  async replaceAccount(actor: StaffActor, id: string, { replaces, account }: z.infer<typeof bankAccountChange>): Promise<void> {
    const { tx } = this.database;
    await this.locked(tx, id);
    const current = await tx.creditorBankAccount.findFirst({ where: { creditorId: id, validUntil: null }, select: { id: true } });
    if ((current?.id ?? null) !== replaces) throw conflict('CHANGED');
    if (current) await tx.creditorBankAccount.update({ where: { id: current.id }, data: { validUntil: new Date() }, select: { id: true } });
    await this.writeAccount(actor, id, account);
  }

  /** By someone other than whoever typed it (question 142): PostgreSQL refuses it too. */
  async confirmAccount(actor: StaffActor, id: string, accountId: string, confirmedWith: string): Promise<void> {
    const typed = await this.database.tx.creditorBankAccount.findFirst({ where: { id: accountId, creditorId: id }, select: { createdBy: true } });
    if (typed?.createdBy === actor.userId) throw conflict('SAME_PERSON');
    const { count } = await this.database.tx.creditorBankAccount.updateMany({
      where: { id: accountId, creditorId: id, validUntil: null, confirmedAt: null },
      data: { confirmedBy: actor.userId, confirmedAt: new Date(), confirmedWith },
    });
    if (!count) throw conflict('CHANGED');
    await this.audit.log({ action: 'CREDITOR_ACCOUNT_CONFIRMED', entity: { type: 'creditor', id } });
  }

  /** Shown on demand, and noted each time. */
  async reveal(id: string, accountId: string): Promise<{ iban: string }> {
    const { tx } = this.database;
    const account = await tx.creditorBankAccount.findFirst({ where: { id: accountId, creditorId: id }, select: { id: true } });
    const [row] = account ? await tx.$queryRaw<{ cipher: Uint8Array | null }[]>`SELECT app.creditor_iban(${accountId}::uuid) AS cipher` : [];
    if (!row?.cipher) throw notFound();
    await this.audit.log({ action: 'CREDITOR_IBAN_SHOWN', entity: { type: 'creditor', id } });
    return { iban: this.vault.openFor({ table: 'creditor_bank_accounts', id: accountId, column: 'iban_cipher' }, row.cipher).replace(/(.{4})(?=.)/gu, '$1 ') };
  }

  private async writeAccount(actor: StaffActor, creditorId: string, account: Account): Promise<void> {
    const { tx } = this.database;
    const id = randomUUID();
    const iban = compact(account.iban);
    const [behalf] = await tx.$queryRaw<{ id: string | null }[]>`SELECT app.on_behalf_of() AS id`;
    // Written without reading it back: the team never selects the value. Unconfirmed: someone else makes the call (question 142).
    await tx.$executeRaw`
      INSERT INTO creditor_bank_accounts (id, creditor_id, holder, iban_cipher, iban_masked, bic, created_by, on_behalf_of_id)
      VALUES (${id}::uuid, ${creditorId}::uuid, ${account.holder}, ${this.vault.sealFor({ table: 'creditor_bank_accounts', id, column: 'iban_cipher' }, iban)}, ${masked(iban)}, ${compact(account.bic)},
        ${actor.userId}::uuid, ${behalf?.id ?? null}::uuid)`;
    await this.audit.log({ action: 'CREDITOR_ACCOUNT_CHANGED', entity: { type: 'creditor', id: creditorId } });
  }

  // ---------------------------------------------------------------- Shared

  private bankAccess(actor: StaffActor): 'EDIT' | 'NONE' {
    // The Director and the Developer (19/12/2026), or the manager with the administrative delegation.
    return directs(actor.role) ||
      (actor.role === 'COLLECTION_MANAGER' &&
        hasDelegation({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }, 'ADMINISTRATIVE'))
      ? 'EDIT'
      : 'NONE';
  }

  /** One change after the other for a creditor. */
  private async locked(tx: Transaction, id: string): Promise<void> {
    const [row] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM creditors WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
    if (!row) throw notFound();
  }

  private async checkManager(id: string | null): Promise<void> {
    if (id === null) return;
    const found = await this.database.tx.user.findFirst({
      where: { id, status: 'ACTIVE', role: { in: ['DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] } },
      select: { id: true },
    });
    if (!found) throw invalid({ fields: ['identity.managerId'] });
  }

  private async writeContacts(tx: Transaction, creditorId: string, contacts: NewCreditor['contacts']): Promise<void> {
    for (const { name, title, email, phone, isMain } of contacts)
      await tx.creditorContact.create({ data: { creditorId, name, title: title || null, email, phone: phone || null, isMain }, select: { id: true } });
  }

  mandates(creditorId: string) {
    return this.database.tx.mandate.findMany({ where: { creditorId }, orderBy: { startsOn: 'asc' } });
  }

  /** What the person sees of the cases of each creditor. */
  private async totals(ids: string[]): Promise<Map<string, Totals>> {
    // What the actor may read of the cases (row security): the same figures as the list of cases.
    const rows = await this.database.tx.$queryRaw<
      { creditor_id: string; debtors: number; invoices: number; outstanding: bigint; entrusted: bigint; recovered_year: bigint; recovered_total: bigint }[]
    >`
      SELECT c.creditor_id, count(DISTINCT c.debtor_id)::int AS debtors, coalesce(sum(i.invoices), 0)::int AS invoices,
        coalesce(sum(i.amount), 0)::bigint AS outstanding, coalesce(sum(i.principal), 0)::bigint AS entrusted,
        coalesce(sum(p.year), 0)::bigint AS recovered_year, coalesce(sum(p.total), 0)::bigint AS recovered_total
      FROM cases c LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE principal_paid_cents < principal_cents) AS invoices,
          sum(principal_cents - principal_paid_cents) FILTER (WHERE principal_paid_cents < principal_cents) AS amount,
          sum(principal_cents + CASE WHEN state = 'WRITTEN_OFF' THEN waived_cents ELSE 0 END) AS principal
        FROM case_invoices WHERE case_id = c.id
      ) i ON true LEFT JOIN LATERAL (
        SELECT sum(amount_cents) FILTER (WHERE received_on >= date_trunc('year', now() AT TIME ZONE 'Europe/Paris')::date) AS year,
          sum(amount_cents) AS total
        FROM payments WHERE case_id = c.id AND status <> 'BOUNCED'
      ) p ON true
      WHERE c.creditor_id = ANY (${ids}::uuid[]) GROUP BY 1`;
    return new Map(
      rows.map((row) => [
        row.creditor_id,
        {
          debtors: row.debtors,
          invoices: row.invoices,
          outstanding: Number(row.outstanding),
          entrusted: Number(row.entrusted),
          recoveredYear: Number(row.recovered_year),
          recoveredTotal: Number(row.recovered_total),
        },
      ]),
    );
  }

  /** The last steps of its cases, as the actor may read them: the history of each case. */
  private async activity(creditorId: string): Promise<z.infer<typeof creditorDetail>['activity']> {
    const events = await this.database.tx.caseEvent.findMany({
      where: { creditorId },
      orderBy: { occurredAt: 'desc' },
      take: 8,
      select: { id: true, title: true, actorLabel: true, occurredAt: true, case: { select: { status: true, debtor: { select: { name: true } } } } },
    });
    return events.map((event) => ({
      id: event.id,
      who: event.case.debtor.name,
      what: `${event.title.charAt(0).toLowerCase()}${event.title.slice(1)} · ${event.actorLabel}`,
      when: moment(event.occurredAt).slice(0, 16),
      status: event.case.status,
    }));
  }

  private async portfolio(creditorId: string): Promise<z.infer<typeof creditorDetail>['portfolio']> {
    const now = dayOf(new Date());
    const cases = await this.database.tx.case.findMany({
      where: { creditorId, closedOn: null },
      select: {
        id: true,
        reference: true,
        status: true,
        debtorSiret: true,
        debtor: { select: { name: true, kind: true } },
        invoices: { orderBy: { dueOn: 'asc' } },
      },
    });
    const statuses = await shownStatuses(
      this.database.tx,
      cases.map((item) => item.id),
    );
    return cases
      .map(({ id, reference, status: stored, debtorSiret, debtor, invoices }) => {
        const status = statuses.get(id) ?? stored;
        const unpaid = invoices.filter((invoice) => invoice.principalPaidCents < invoice.principalCents);
        return {
          id,
          name: debtor.name,
          reference,
          // As in the list of debtors: the SIRET of the case, else it is asked for (a company is known by its SIRET, 06/12/2026).
          identifier: debtor.kind === 'INDIVIDUAL' ? 'Particulier' : debtorSiret ? `SIRET ${siretText(debtorSiret)}` : 'SIRET à compléter',
          amount: unpaid.reduce((total, invoice) => total + invoice.principalCents - invoice.principalPaidCents, 0),
          daysLate: lateDays(unpaid[0]?.dueOn ?? null, now) ?? 0,
          status,
          statusLabel: STATUS_LABELS[status],
          invoices: unpaid.map((invoice) => ({
            number: invoice.number,
            reference: invoice.reference,
            externalRef: invoice.externalRef ?? '',
            due: dayText(invoice.dueOn),
            total: invoice.claimedCents,
            left: invoice.principalCents - invoice.principalPaidCents,
            state: invoice.state,
          })),
        };
      })
      .sort((left, right) => right.amount - left.amount)
      .slice(0, 100);
  }

  private summary(
    item: {
      id: string;
      name: string;
      siren: string | null;
      sector: string | null;
      manager: { firstName: string; lastName: string } | null;
      mandates: MandateRow[];
    },
    { debtors, invoices, outstanding, entrusted, recoveredYear, recoveredTotal }: Totals,
  ): CreditorListItem {
    const current = currentOf(item.mandates);
    const last = item.mandates.at(-1);
    const ends = current?.endsOn && current.id === last?.id ? current.endsOn : null;
    const renewal = ends !== null && ends.getTime() - Date.now() < RENEWAL_DAYS * 86_400_000;
    const status = current ? (renewal ? `Renouvellement ${dayText(ends).slice(5, 7)}/${dayText(ends).slice(0, 4)}` : 'Mandat actif') : 'Aucun mandat actif';
    return {
      id: item.id,
      initials: initialsOf(item.name),
      name: item.name,
      sector: item.sector ?? '',
      siren: (item.siren ?? '').replace(/(\d{3})(?=\d)/gu, '$1 '),
      debtors,
      invoices,
      outstanding,
      recovered: recoveredYear,
      // Of all that was entrusted, what came back (interest and indemnities make it go above the principal).
      rate: entrusted ? Math.min(100, Math.round((recoveredTotal / entrusted) * 100)) : 0,
      fee: current ? `${percent(current.amicableRateBp)} HT` : '—',
      owner: item.manager ? shortName(item.manager) : '',
      status: current && !renewal ? 'ACTIVE' : 'RENEWAL',
      statusLabel: status,
    };
  }
}

function columns(identity: Identity) {
  return {
    name: identity.name,
    legalName: identity.legalName,
    sector: identity.sector || null,
    vatNumber: identity.vatNumber ? compact(identity.vatNumber) : null,
    address: identity.address,
    postalCode: identity.postalCode,
    city: identity.city,
    managerId: identity.managerId,
    portalEnabled: identity.portalEnabled,
  };
}
function mandateColumns({ startsOn, endsOn, ...terms }: MandateForm) {
  return { ...terms, startsOn: date(startsOn), endsOn: endsOn ? date(endsOn) : null };
}
function versionOf(mandate: MandateRow, signed: Date | null): MandateVersion {
  return {
    id: mandate.id,
    startsOn: dayText(mandate.startsOn),
    endsOn: mandate.endsOn ? dayText(mandate.endsOn) : null,
    amicableRateBp: mandate.amicableRateBp,
    litigationRateBp: mandate.litigationRateBp,
    openingFeeCents: mandate.openingFeeCents,
    planMonthsWithoutConsent: mandate.planMonthsWithoutConsent as 3 | 6 | 12,
    discountMaxBp: mandate.discountMaxBp,
    litigationNeedsConsent: mandate.litigationNeedsConsent,
    deferSmallRemittances: mandate.deferSmallRemittances,
    interestMode: mandate.interestMode,
    contractRateBp: mandate.contractRateBp,
    fixedIndemnity: mandate.fixedIndemnity,
    reportingDay: mandate.reportingDay,
    scenario: mandate.scenario,
    scenarioId: mandate.scenarioId,
    state: stateOf(mandate),
    hasContract: hasContract(mandate, signed),
  };
}
