import {
  contactHours,
  type agenda,
  type CalendarEvent,
  type newReminder,
  type Reminder,
  type reminderBody,
  type reminderPlanned,
  type reminderTargets,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../platform/database/database';
import { ApiError, notFound } from '../../platform/errors/api-error';
import { dayOf, startOfDay } from '../../platform/format';
import type { StaffActor } from '../account/account.service';
import { SettingValues } from '../settings/values';
import { capOf, capPeriod, type Channel } from './contact-rules';

const DAY_MS = 86_400_000;
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const asTime = (time: string) => time || null;
const LABELS: Record<Channel, string> = { EMAIL: 'e-mail', SMS: 'SMS', CALL: 'appel', LETTER: 'courrier' };
/** Two years ahead at most. */
const FURTHEST_DAYS = 730;
/** What the agenda shows: a month back, three months ahead. */
const WINDOW = { back: 30, ahead: 92 };

/** The agenda of the reminders. PostgreSQL decides which cases each one reads and acts on: nothing here filters by role. */
@Injectable()
export class RemindersService {
  constructor(@Inject(Database) private readonly database: Database) {}

  private canAct = (actor: StaffActor, officerId: string | null) => actor.role !== 'DIRECTOR' || officerId === actor.userId;

  /**
   * « Exporter l'agenda » (13/12/2026): the reminders still to do and the installments to come, from today and for the
   * weeks the agenda shows, on the cases assigned to this person. The reference of the case only: never a name.
   */
  async calendar(actor: StaffActor): Promise<CalendarEvent[]> {
    const { tx } = this.database;
    const today = dayOf(new Date());
    const range = { gte: new Date(`${today}T00:00:00Z`), lte: new Date(`${shift(today, WINDOW.ahead)}T00:00:00Z`) };
    const mine = { officerId: actor.userId };
    const caseOf = { select: { id: true, reference: true } };
    const [planned, installments] = await Promise.all([
      tx.plannedReminder.findMany({
        where: { dueOn: range, doneAt: null, case: mine },
        orderBy: [{ dueOn: 'asc' }, { dueTime: 'asc' }],
        take: 1000,
        select: { id: true, kind: true, dueOn: true, dueTime: true, case: caseOf },
      }),
      tx.installment.findMany({
        where: { dueOn: range, plan: { status: { in: ['ACTIVE', 'DEFAULT'] } }, case: mine },
        orderBy: { dueOn: 'asc' },
        take: 1000,
        select: { id: true, dueOn: true, case: caseOf },
      }),
    ]);
    return [
      ...planned.map((row) => ({
        id: row.id,
        day: dayOf(row.dueOn),
        time: row.dueTime,
        type: row.kind,
        reference: row.case.reference,
        caseId: row.case.id,
      })),
      ...installments.map((row) => ({
        id: `installment:${row.id}`,
        day: dayOf(row.dueOn),
        time: null,
        type: 'INSTALLMENT' as const,
        reference: row.case.reference,
        caseId: row.case.id,
      })),
    ].sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '').localeCompare(b.time ?? ''));
  }

  async agenda(actor: StaffActor): Promise<z.infer<typeof agenda>> {
    const { tx } = this.database;
    const today = dayOf(new Date());
    const range = { gte: new Date(`${shift(today, -WINDOW.back)}T00:00:00Z`), lte: new Date(`${shift(today, WINDOW.ahead)}T00:00:00Z`) };
    const caseOf = {
      select: { id: true, officerId: true, creditorId: true, depositedName: true, debtor: { select: { name: true } }, creditor: { select: { name: true } } },
    };
    const [planned, installments] = await Promise.all([
      tx.plannedReminder.findMany({
        where: { dueOn: range },
        orderBy: [{ dueOn: 'asc' }, { dueTime: 'asc' }],
        take: 1000,
        select: { id: true, kind: true, dueOn: true, dueTime: true, title: true, warning: true, doneAt: true, case: caseOf },
      }),
      // The installments of the plans in force: shown, never planned nor removed here.
      tx.installment.findMany({
        where: { dueOn: range, plan: { status: { in: ['ACTIVE', 'DEFAULT'] } } },
        orderBy: { dueOn: 'asc' },
        take: 1000,
        select: { id: true, number: true, dueOn: true, amountCents: true, case: caseOf },
      }),
    ]);
    const named = (row: (typeof planned)[number]['case']) => row.depositedName ?? row.debtor.name;
    const items: Reminder[] = [
      ...planned.map((row) => ({
        id: row.id,
        date: dayOf(row.dueOn),
        time: row.dueTime,
        type: row.kind,
        debtor: named(row.case),
        caseId: row.case.id,
        creditorId: row.case.creditorId,
        creditor: row.case.creditor.name,
        title: row.title,
        done: row.doneAt !== null,
        automatic: false,
        officerId: row.case.officerId,
        canAct: this.canAct(actor, row.case.officerId),
        limit: row.warning,
      })),
      ...installments.map((row) => ({
        id: `installment:${row.id}`,
        date: dayOf(row.dueOn),
        time: null,
        type: 'INSTALLMENT' as const,
        debtor: named(row.case),
        caseId: row.case.id,
        creditorId: row.case.creditorId,
        creditor: row.case.creditor.name,
        title: `Échéance n° ${row.number}`,
        done: false,
        automatic: true,
        officerId: row.case.officerId,
        canAct: false,
        limit: null,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
    // What has left this week (from Monday) on the cases one reads; texts come with lot R.
    const [monday] = capPeriod('EMAIL', today);
    const left = await tx.sending.groupBy({
      by: ['channel'],
      // As the caps: on the day it left; one that still waits, on the day it was asked; one that failed and that Resend
      // has shown to have left after all, on the day it was known to have left (question 223).
      where: {
        OR: [
          { status: { not: 'FAILED' }, OR: [{ sentAt: { gte: startOfDay(monday) } }, { sentAt: null, createdAt: { gte: startOfDay(monday) } }] },
          { status: 'FAILED', confirmedAt: { gte: startOfDay(monday) } },
        ],
      },
      _count: { _all: true },
    });
    const sent = (...channels: string[]) => left.filter((row) => channels.includes(row.channel)).reduce((sum, row) => sum + row._count._all, 0);
    return { today, items, weekly: { emails: sent('EMAIL'), sms: 0, letters: sent('LETTER', 'REGISTERED_LETTER') } };
  }

  /** « Aujourd'hui, à faire » of the page: the counter of the menu, and the widget of the phones. */
  toDoToday(): Promise<number> {
    return this.database.tx.plannedReminder.count({ where: { dueOn: new Date(`${dayOf(new Date())}T00:00:00Z`), doneAt: null } });
  }

  /** The cases one may plan a reminder on: those one acts on. */
  async targets(actor: StaffActor): Promise<z.infer<typeof reminderTargets>> {
    const rows = await this.database.tx.case.findMany({
      where: {
        closedOn: null,
        ...(actor.role === 'DIRECTOR' ? { officerId: actor.userId } : {}),
      },
      orderBy: { reference: 'asc' },
      take: 2000,
      select: { id: true, reference: true, debtorSiret: true, depositedName: true, debtor: { select: { name: true } }, creditor: { select: { name: true } } },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.depositedName ?? row.debtor.name,
        creditor: row.creditor.name,
        reference: row.reference,
        siret: row.debtorSiret,
      })),
    };
  }

  /** Over a cap of the debtor, whatever the creditor, or outside the hours: planned all the same, with the warning. */
  /** `counted`: the reminder is already in the agenda (changed), so it counts itself once. */
  private async warning(caseId: string, channel: Channel, day: string, time: string | null, counted = false): Promise<string | null> {
    const { tx } = this.database;
    const settings = await SettingValues.read(tx);
    // The hours set day by day in Paramètres › Relances (question 160).
    const hours = contactHours((field) => settings.text('firm', 'relances', field)).outsideHours(channel, day, time);
    if (hours) return hours;
    const { cap, unit } = capOf(channel, (field) => settings.text('firm', 'relances', field));
    const [from, to] = capPeriod(channel, day);
    const [row] = await tx.$queryRaw<
      { count: number }[]
    >`SELECT app.planned_contacts(${caseId}::uuid, ${channel}::planned_kind, ${from}::date, ${to}::date) AS count`;
    return (row?.count ?? 0) > (counted ? cap : cap - 1) ? `Plafond atteint : ${cap} ${unit} pour ce débiteur` : null;
  }

  private checkDay(day: string) {
    const today = dayOf(new Date());
    if (day < today) throw new ApiError(422, 'PAST_DATE');
    if (day > shift(today, FURTHEST_DAYS)) throw new ApiError(422, 'TOO_FAR');
  }

  /** In the history of the case, with both names when acting for the Director: no text typed by anyone. */
  private async note(caseId: string, kind: string, title: string, channel: Channel, day: string) {
    const detail = `${LABELS[channel]} du ${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
    await this.database.tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, ${kind}, ${title}, ${detail}, 'neutral'::event_tone, false)`;
  }

  async plan(actor: StaffActor, body: z.infer<typeof newReminder>): Promise<z.infer<typeof reminderPlanned>> {
    const { tx } = this.database;
    this.checkDay(body.date);
    const found = await tx.case.findFirst({ where: { id: body.caseId, closedOn: null }, select: { id: true, creditorId: true, officerId: true } });
    if (!found) throw notFound();
    if (!this.canAct(actor, found.officerId)) throw new ApiError(403, 'FORBIDDEN');
    const limit = await this.warning(found.id, body.type, body.date, body.time || null);
    const { id } = await tx.plannedReminder.create({
      data: {
        caseId: found.id,
        creditorId: found.creditorId,
        kind: body.type,
        dueOn: new Date(`${body.date}T00:00:00Z`),
        dueTime: asTime(body.time),
        title: body.title,
        warning: limit,
      },
      select: { id: true },
    });
    await this.note(found.id, 'REMINDER_PLANNED', 'Relance planifiée', body.type, body.date);
    return { id, limit };
  }

  /** Moved or marked done by whoever acts on the case; once done, it stays as it is. */
  async change(actor: StaffActor, id: string, body: z.infer<typeof reminderBody>): Promise<void> {
    const { tx } = this.database;
    const found = await tx.plannedReminder.findFirst({
      where: { id, case: { closedOn: null } },
      select: { id: true, caseId: true, kind: true, dueOn: true, dueTime: true, doneAt: true, case: { select: { officerId: true } } },
    });
    if (!found) throw notFound();
    if (!this.canAct(actor, found.case.officerId)) throw new ApiError(403, 'FORBIDDEN');
    if (found.doneAt) {
      // Asked again: what is done stays done (PostgreSQL refuses it too).
      if (body.done === true && body.date === undefined && body.time === undefined) return;
      throw new ApiError(409, 'DONE');
    }
    if (body.date !== undefined) this.checkDay(body.date);
    const kind = body.type ?? found.kind;
    const day = body.date ?? dayOf(found.dueOn);
    const time = body.time !== undefined ? body.time || null : found.dueTime ? found.dueTime.slice(0, 5) : null;
    // Another day, hour or channel: the caps and the hours are read again, as when it was planned.
    const moved = body.date !== undefined || body.time !== undefined || body.type !== undefined;
    await tx.plannedReminder.update({
      where: { id },
      data: {
        ...(body.date !== undefined ? { dueOn: new Date(`${body.date}T00:00:00Z`) } : {}),
        ...(body.time !== undefined ? { dueTime: asTime(body.time) } : {}),
        ...(body.type !== undefined ? { kind: body.type } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.done ? { doneAt: new Date() } : {}),
      },
      select: { id: true },
    });
    if (moved && !body.done)
      await tx.plannedReminder.update({ where: { id }, data: { warning: await this.warning(found.caseId, kind, day, time, true) }, select: { id: true } });
    if (body.done) await this.note(found.caseId, 'REMINDER_DONE', 'Relance faite', kind, day);
    else if (body.type !== undefined || body.title !== undefined) await this.note(found.caseId, 'REMINDER_CHANGED', 'Relance modifiée', kind, day);
    else if (body.date !== undefined || body.time !== undefined) await this.note(found.caseId, 'REMINDER_MOVED', 'Relance déplacée', kind, day);
  }

  /** Only a reminder planned by hand and not done: never an installment. */
  async remove(actor: StaffActor, id: string): Promise<void> {
    const { tx } = this.database;
    const found = await tx.plannedReminder.findFirst({
      where: { id, case: { closedOn: null } },
      select: { caseId: true, kind: true, dueOn: true, doneAt: true, case: { select: { officerId: true } } },
    });
    if (!found) throw notFound();
    if (!this.canAct(actor, found.case.officerId) || found.doneAt) throw new ApiError(403, 'FORBIDDEN');
    await tx.plannedReminder.delete({ where: { id }, select: { id: true } });
    await this.note(found.caseId, 'REMINDER_REMOVED', 'Relance planifiée supprimée', found.kind, dayOf(found.dueOn));
  }
}
