import { caseLabel, companyName, formatCents, fullName, isInvoiceClosed, type CaseStatus, type Dashboard, directs } from '@legarec/contracts';
import type { StaffActor } from '../account/account.service';

type StaffRole = StaffActor['role'];
import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../platform/database/database';
import { notFound } from '../../platform/errors/api-error';
import { dayOf, timeOf } from '../../platform/format';
import { STATUS_LABELS } from '../cases/labels';
import { shownStatuses } from '../cases/shown-status';
import { lateDays } from '../creditors/late';
import { SettingValues } from '../settings/values';
import { agedBalance, CLOSED, leftOf, oldestOf } from './aging';
import { ENTRUSTED, entrustedOf } from '../payments/entrusted';

const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const plural = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;
const euros = (cents: string) => Math.round(Number(cents.replace(/\s/gu, '').replace(',', '.')) * 100) || 0;

type Priority = Dashboard['priorities'][number];
/** What waits for someone, from the state of the cases: nothing is typed by hand. */
const TASKS: Partial<Record<CaseStatus, Omit<Priority, 'id' | 'title' | 'meta' | 'href' | 'done' | 'tone'> & { kind: string }>> = {
  NEW: { kind: 'first-letter', tag: 'Premier courrier', icon: 'mail', cta: 'Ouvrir' },
  PROMISE: { kind: 'promise', tag: 'Promesse', icon: 'euro', cta: 'Vérifier' },
  DISPUTE: { kind: 'dispute', tag: 'Contesté', icon: 'alert', cta: 'Traiter' },
  // A claim is declared to the mandataire, not called for; a debtor nobody reaches is looked for (21/12/2026).
  INSOLVENCY: { kind: 'insolvency', tag: 'Procédure collective', icon: 'scale', cta: 'Suivre' },
  UNREACHABLE: { kind: 'unreachable', tag: 'Injoignable', icon: 'phone', cta: 'Compléter' },
  OVERDUE: { kind: 'call', tag: 'À appeler', icon: 'phone', cta: 'Appeler' },
  FORMAL_NOTICE: { kind: 'formal-notice', tag: 'Mise en demeure', icon: 'scale', cta: 'Suivre' },
};
const FEED: Record<string, Dashboard['feed'][number]['kind']> = { PAYMENT: 'PAYMENT', CALL: 'CALL', MESSAGE: 'MESSAGE', PLAN: 'APPROVAL' };

/** The dashboard of the team. PostgreSQL decides which cases each one reads: nothing here filters by role. */
@Injectable()
export class DashboardService {
  constructor(@Inject(Database) private readonly database: Database) {}

  async read(role: StaffRole, userId: string, creditor: string): Promise<Dashboard> {
    const { tx } = this.database;
    const today = dayOf(new Date());
    const cases = await tx.case.findMany({
      where: creditor === 'all' ? {} : { creditorId: creditor },
      select: {
        id: true,
        reference: true,
        status: true,
        openedOn: true,
        closedOn: true,
        officerId: true,
        debtorSiret: true,
        depositedName: true,
        creditor: { select: { id: true, name: true, siren: true, sector: true } },
        debtor: { select: { id: true, name: true, kind: true, siren: true } },
        invoices: { select: { ...ENTRUSTED, principalPaidCents: true, dueOn: true } },
        payments: { select: { amountCents: true, status: true, receivedOn: true } },
      },
    });
    const left = leftOf;
    const oldest = oldestOf;
    // « Balance âgée »: one definition, shared with the templates of the reports (question 471).
    const { open, ages, outstanding, aging } = agedBalance(cases, today);
    const payments = cases.flatMap((row) =>
      row.payments.filter((payment) => payment.status !== 'BOUNCED').map((payment) => ({ ...payment, day: dayOf(payment.receivedOn) })),
    );
    const recoveredSince = (day: string) => payments.filter((payment) => payment.day >= day).reduce((sum, payment) => sum + payment.amountCents, 0);
    const settings = await SettingValues.read(tx);
    const monthlyTarget = euros(settings.text('firm', 'regles', 'monthly-goal'));
    const callTarget = Number.parseInt(settings.text('firm', 'regles', 'call-goal'), 10) || 0;

    const monday = new Date(`${today}T12:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const starts = { week: dayOf(monday), month: `${today.slice(0, 7)}-01`, year: `${today.slice(0, 4)}-01-01` };
    const ratio = (amount: number, target: number) => (target ? Math.min(100, Math.round((amount / target) * 100)) : null);
    const period = (name: keyof typeof starts, note: string, target: number) => {
      const recovered = recoveredSince(starts[name]);
      const count = payments.filter((payment) => payment.day >= starts[name]).length;
      return { note, recovered, recoveredSub: plural(count, 'paiement'), targetRatio: ratio(recovered, target) };
    };

    const allInvoices = cases.flatMap((row) => row.invoices);
    const settled = cases.filter((row) => row.status === 'SETTLED' && row.closedOn);
    const dso = settled.length
      ? Math.round(settled.reduce((sum, row) => sum + (row.closedOn!.getTime() - row.openedOn.getTime()) / 86_400_000, 0) / settled.length)
      : 0;

    // Written as in every list (22/12/2026): « Garage Valmont SARL », « Paul MEUNIER », whatever the capitals typed.
    const name = (row: (typeof cases)[number]) => {
      const typed = row.depositedName ?? row.debtor.name;
      return row.debtor.kind === 'INDIVIDUAL' ? fullName(typed) : companyName(typed);
    };
    const marks = new Set((await tx.taskMark.findMany({ where: { userId }, select: { key: true } })).map((mark) => mark.key));
    // Shown as in « Débiteurs »; the amounts and the balance keep reading the status stored.
    const statuses = await shownStatuses(
      tx,
      open.map((row) => row.id),
    );
    const shown = (row: { id: string; status: CaseStatus }) => statuses.get(row.id) ?? row.status;
    const priorities = open
      .filter((row) => TASKS[shown(row)] && (role !== 'DIRECTOR' || row.officerId === userId) && (role !== 'CLAIMS_OFFICER' || row.officerId === userId))
      .sort((a, b) => (lateDays(oldest(b), today) ?? 0) - (lateDays(oldest(a), today) ?? 0))
      .slice(0, 8)
      .map((row) => {
        const { kind, ...task } = TASKS[shown(row)]!;
        const id = `${kind}:${row.id}`;
        const days = lateDays(oldest(row), today);
        return {
          ...task,
          id,
          title: name(row),
          meta: `${caseLabel(row.debtorSiret ?? row.debtor.siren, row.reference)} · ${formatCents(left(row))}${days ? ` · ${plural(days, 'jour')} de retard` : ''}`,
          tone: shown(row),
          // The address of a case file in the espace (the same as the search and the notifications).
          href: `/debiteurs/${row.id}`,
          done: marks.has(id),
        };
      });

    const events = await tx.caseEvent.findMany({
      where: creditor === 'all' ? {} : { creditorId: creditor },
      orderBy: { occurredAt: 'desc' },
      take: 8,
      select: {
        id: true,
        kind: true,
        title: true,
        actorLabel: true,
        occurredAt: true,
        case: { select: { reference: true, debtorSiret: true, debtor: { select: { siren: true } } } },
      },
    });
    const now = new Date(`${today}T12:00:00Z`);
    const months = Array.from({ length: 6 }, (_, index) => {
      const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1));
      const key = at.toISOString().slice(0, 7);
      return {
        label: MONTHS[at.getUTCMonth()]!,
        amount: payments.filter((payment) => payment.day.startsWith(key)).reduce((sum, payment) => sum + payment.amountCents, 0),
      };
    });

    const byCreditor = new Map<string, (typeof cases)[number][]>();
    for (const row of cases) byCreditor.set(row.creditor.id, [...(byCreditor.get(row.creditor.id) ?? []), row]);
    const team =
      role === 'CLAIMS_OFFICER'
        ? []
        : (
            await tx.user.findMany({
              where: { role: { in: ['CLAIMS_OFFICER', 'COLLECTION_MANAGER'] }, status: 'ACTIVE' },
              orderBy: { lastName: 'asc' },
              select: { id: true, firstName: true, lastName: true },
            })
          ).map((user) => ({
            id: user.id,
            name: `${user.firstName} ${user.lastName}`,
            // Presence and calls come with the telephony (lot T).
            presence: 'away' as const,
            calls: null,
            target: callTarget,
          }));

    return {
      scope: directs(role) ? 'GLOBAL' : role === 'COLLECTION_MANAGER' ? 'TEAM' : 'PERSONAL',
      date: today,
      outstanding,
      debtors: new Set(open.map((row) => row.debtor.id)).size,
      invoices: open.reduce((sum, row) => sum + row.invoices.filter((invoice) => invoice.principalPaidCents < invoice.principalCents).length, 0),
      // PostgreSQL lets the Director and the manager alone read them (question 155).
      depositsWaiting: directs(role) || role === 'COLLECTION_MANAGER' ? await this.database.tx.claimDeposit.count({ where: { status: 'PENDING' } }) : null,
      overdue30: ages.filter((item) => item.days > 30).reduce((sum, item) => sum + item.amount, 0),
      overdue30Sub: plural(ages.filter((item) => item.days > 30).length, 'dossier'),
      periods: {
        week: period('week', 'Cette semaine', monthlyTarget ? Math.round(monthlyTarget / 4) : 0),
        month: period('month', 'Ce mois-ci', monthlyTarget),
        year: period('year', 'Cette année', monthlyTarget * 12),
      },
      invoicesRecovered: allInvoices.filter((invoice) => invoice.principalPaidCents >= invoice.principalCents && !isInvoiceClosed(invoice.state)).length,
      invoicesEntrusted: allInvoices.length,
      dsoDays: dso,
      dsoSub: settled.length ? `sur ${plural(settled.length, 'dossier')} réglé${settled.length > 1 ? 's' : ''}` : 'aucun dossier réglé',
      priorities,
      feed: events.map((event) => ({
        id: event.id,
        kind: FEED[event.kind.split('_')[0]!] ?? 'SYSTEM',
        text: event.title,
        meta: `${caseLabel(event.case.debtorSiret ?? event.case.debtor.siren, event.case.reference)} · ${event.actorLabel}`,
        time: dayOf(event.occurredAt) === today ? timeOf(event.occurredAt) : `${dayOf(event.occurredAt).slice(8, 10)}/${dayOf(event.occurredAt).slice(5, 7)}`,
      })),
      monthlyTarget,
      months,
      aging,
      creditors: [...byCreditor.values()].map((rows) => {
        const first = rows[0]!.creditor;
        const entrusted = rows.reduce((sum, row) => sum + row.invoices.reduce((all, invoice) => all + entrustedOf(invoice), 0), 0);
        const recovered = rows.reduce(
          (sum, row) => sum + row.payments.filter((payment) => payment.status !== 'BOUNCED').reduce((all, payment) => all + payment.amountCents, 0),
          0,
        );
        return {
          id: first.id,
          name: first.name,
          siren: first.siren ?? '',
          sector: first.sector ?? '',
          debtors: new Set(rows.map((row) => row.debtor.id)).size,
          invoices: rows.reduce((sum, row) => sum + row.invoices.length, 0),
          outstanding: rows.filter((row) => !CLOSED.includes(row.status)).reduce((sum, row) => sum + left(row), 0),
          recovered,
          rate: entrusted ? Math.round((recovered / entrusted) * 100) : 0,
        };
      }),
      topDebtors: [...ages]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5)
        .map(({ row, days, amount }) => ({
          id: row.id,
          name: name(row),
          siret: row.debtorSiret ?? '',
          creditor: row.creditor.name,
          amount,
          daysLate: days,
          status: shown(row),
          statusLabel: STATUS_LABELS[shown(row)],
        })),
      team,
    };
  }

  /** Marked done for the person only; a key of a case they no longer read is refused. */
  async mark(role: StaffRole, userId: string, id: string, done: boolean): Promise<void> {
    const { tx } = this.database;
    const match = /^([a-z-]{1,32}):([0-9a-f-]{36})$/u.exec(id);
    // The Director has priorities on their own cases only, as in `read()`.
    const own = role === 'DIRECTOR' ? { officerId: userId } : {};
    if (!match || !(await tx.case.findFirst({ where: { id: match[2], ...own }, select: { id: true } }))) throw notFound();
    if (done) await tx.taskMark.upsert({ where: { userId_key: { userId, key: id } }, create: { userId, key: id }, update: {}, select: { key: true } });
    else await tx.taskMark.deleteMany({ where: { userId, key: id } });
  }
}
