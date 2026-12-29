import { REMINDER_GAP_DAYS, type ContactChannel, type contactHours, type SendingRefusal } from '@legarec/contracts';
import { dayOf, startOfDay } from '../../platform/format';

/**
 * The caps of contacts by debtor (Paramètres › Relances, « Plafonds »). The hours, day by day, and the public holidays are
 * in @legarec/contracts (`contactHours`, question 160): the same for the simulations.
 */
export type Channel = ContactChannel;
const DAY_MS = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The period a cap counts over: the week from Monday, or the month for letters. */
export function capPeriod(channel: Channel, day: string): [from: string, to: string] {
  if (channel === 'LETTER') {
    const [year, month] = day.split('-').map(Number) as [number, number];
    return [`${day.slice(0, 7)}-01`, iso(Date.UTC(year, month, 0))];
  }
  const time = Date.parse(`${day}T12:00:00Z`);
  const monday = time - ((new Date(time).getUTCDay() + 6) % 7) * DAY_MS;
  return [iso(monday), iso(monday + 6 * DAY_MS)];
}

const CAP_FIELDS: Record<Channel, [field: string, unit: string, strict: number]> = {
  CALL: ['calls', 'appels par semaine', 2],
  EMAIL: ['emails', 'e-mails par semaine', 2],
  SMS: ['sms', 'SMS par semaine', 1],
  LETTER: ['letters', 'courriers par mois', 2],
};
/** The cap of a channel as the settings say it; an unreadable value never lifts the cap. */
export function capOf(channel: Channel, setting: (field: string) => string): { cap: number; unit: string } {
  const [field, unit, strict] = CAP_FIELDS[channel];
  const value = Number(setting(field));
  return { cap: Number.isInteger(value) && value > 0 ? value : strict, unit };
}

/**
 * Until when a sending that waits (a key, a value of the firm, the hours) may still leave: the end of the next day the
 * firm writes on, after the day it was asked. Beyond, it has failed (`EXPIRED`): a reminder never leaves days late.
 */
export function sendingDeadline(asked: Date, hours: ReturnType<typeof contactHours>): Date {
  let day = dayOf(asked);
  // Two weeks never go without a day the firm writes on; the loop ends whatever the settings say.
  for (let tries = 0; tries < 14; tries += 1) {
    day = iso(Date.parse(`${day}T12:00:00Z`) + DAY_MS);
    if (!hours.outsideHours('EMAIL', day, null)) break;
  }
  return startOfDay(iso(Date.parse(`${day}T12:00:00Z`) + DAY_MS));
}

/**
 * The promise of payment that holds on a case (question 218), read with the case by whoever reads it: the last one noted on
 * the sheet of a call (« Promesse de paiement »), whoever took the call. A later promise replaces it; « Annuler » of its
 * sheet empties the call, and the one before holds again. Another outcome noted since leaves it as it is.
 */
export const LAST_PROMISE = {
  where: { outcome: 'PROMISE_TO_PAY' as const, promiseOn: { not: null } },
  orderBy: { qualifiedAt: 'desc' as const },
  take: 1,
  select: { promiseOn: true },
};

/**
 * The day the reminders of a case wait until, included, read from `LAST_PROMISE`: the promised day, while it has not passed
 * in Paris (`today`, a day of `dayOf`). Null the day after, or without a promise.
 */
export function promisedUntil(promises: readonly { promiseOn: Date | null }[], today: string): string | null {
  const day = promises[0]?.promiseOn?.toISOString().slice(0, 10);
  return day !== undefined && day >= today ? day : null;
}

/**
 * Why no reminder leaves on a case in that state (question 218): a collective procedure of the debtor published at the
 * BODACC and not lifted for the case (`insolventCases`, watch of the BODACC, 07/12/2026), a dispute or a litigation, a request of the creditor to wait
 * (21/12/2026), a plan
 * that is respected (maquette/HANDOFF.md: « Les relances sont suspendues tant que le plan est respecté »), then a promise
 * of payment until its day (`promisedUntil`). The caller passes null where a promise stops nothing (the proposal of a plan,
 * a payment link).
 */
export function suspensionOf(
  status: string,
  activePlans: number,
  promised: string | null,
  insolvent: boolean,
): Extract<SendingRefusal, 'DEBTOR_INSOLVENT' | 'CASE_DISPUTED' | 'CASE_ON_HOLD' | 'PLAN_RESPECTED' | 'PROMISE_PENDING'> | null {
  if (insolvent) return 'DEBTOR_INSOLVENT';
  if (status === 'DISPUTE' || status === 'LITIGATION') return 'CASE_DISPUTED';
  if (status === 'ON_HOLD') return 'CASE_ON_HOLD';
  if (activePlans > 0) return 'PLAN_RESPECTED';
  return promised === null ? null : 'PROMISE_PENDING';
}

/** A line of `sendings`, as the gap between two reminders of Rédaction reads it. */
interface SentLine {
  channel: string;
  template: string;
  status: string;
  sentAt: Date | null;
  confirmedAt: Date | null;
  createdAt: Date;
}
/**
 * The last thing that left for the debtor of a case, by e-mail or by post (29/12/2026). One still on its way, or whose fate
 * is unknown, counts on the day it was asked; one that failed does not, unless the provider said it had left. The notice of
 * a new message answers the debtor: it is none.
 */
export function lastSendingOf(lines: readonly SentLine[]): { channel: 'EMAIL' | 'LETTER' | 'REGISTERED_LETTER'; at: Date } | null {
  let last: ReturnType<typeof lastSendingOf> = null;
  for (const line of lines) {
    if (line.template === 'PORTAL_NOTICE' || (line.status === 'FAILED' && !line.confirmedAt)) continue;
    const at = line.sentAt ?? line.confirmedAt ?? line.createdAt;
    if (!last || at > last.at) last = { channel: line.channel === 'EMAIL' || line.channel === 'LETTER' ? line.channel : 'REGISTERED_LETTER', at };
  }
  return last;
}
/** The day a reminder of Rédaction may leave again, `REMINDER_GAP_DAYS` days after the last sending whatever its channel; null when it may today. */
export function heldUntil(lines: readonly SentLine[], today: string): string | null {
  const last = lastSendingOf(lines);
  if (!last) return null;
  const free = iso(Date.parse(`${dayOf(last.at)}T12:00:00Z`) + REMINDER_GAP_DAYS * DAY_MS);
  return free > today ? free : null;
}
