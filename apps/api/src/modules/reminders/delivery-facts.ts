import type { LetterUndelivered } from '../../letters/mysendingbox';
import { dayOf } from '../../platform/format';

/** « 12/11 », as the mockup writes the day of a bounce. */
export const shortDay = (date: Date) => `${dayOf(date).slice(8, 10)}/${dayOf(date).slice(5, 7)}`;

/** What Resend said of the reminders sent to an address, as written on the line of each one. */
export interface Fact {
  contactId: string | null;
  deliveredAt: Date | null;
  undeliveredAt: Date | null;
  undeliveredReason: string | null;
  complainedAt: Date | null;
}

/** Why the application marked an address as wrong, in the words of the history of the case (question 226). */
const CONDEMNED: Record<string, string> = { HARD_BOUNCE: 'Rebond Resend', SUPPRESSED: 'Adresse écartée par Resend' };

/** The fact that made the application mark the address as wrong: the last one at or before it was marked. */
export function condemnation(facts: readonly Fact[], invalidatedAt: Date | null): { reason: string; at: Date } | null {
  if (!invalidatedAt) return null;
  let found: { reason: string; at: Date } | null = null;
  for (const fact of facts) {
    const seen = [
      fact.complainedAt ? { reason: 'Signalement comme indésirable', at: fact.complainedAt } : null,
      fact.undeliveredAt && fact.undeliveredReason && CONDEMNED[fact.undeliveredReason]
        ? { reason: CONDEMNED[fact.undeliveredReason]!, at: fact.undeliveredAt }
        : null,
    ];
    for (const one of seen) if (one && one.at <= invalidatedAt && (!found || one.at > found.at)) found = one;
  }
  return found;
}

/** What the history of a case says of an address that Hunter.io had set aside: neither the address nor a name. */
const CHECK_REASON = 'Vérification Hunter.io';

/**
 * An address the application set aside because Hunter.io said it did not exist (13/12/2026, the service removed on
 * 19/12/2026): the reason and the day, as `condemnation` gives them for a bounce; null for any other. It stays set aside
 * until a colleague uses it anyway. Read for a coordinate marked invalid by the application and not touched since.
 */
export const checkCondemnation = (contact: { emailCheck: string | null; emailCheckedAt: Date | null }): { reason: string; at: Date } | null =>
  contact.emailCheck === 'INVALID' && contact.emailCheckedAt ? { reason: CHECK_REASON, at: contact.emailCheckedAt } : null;

/** « rebond Resend le 12/11 » of the mockup: neither the address nor the message. */
export const condemnationNote = (marked: { reason: string; at: Date }) =>
  `${marked.reason.charAt(0).toLowerCase()}${marked.reason.slice(1)} le ${shortDay(marked.at)}`;

type Said = 'DELIVERED' | 'UNDELIVERED' | 'COMPLAINED';

/** The last thing Resend said of one reminder, or of several: delivered, undelivered or complained about. */
function lastSaid(facts: readonly Fact[]): { said: Said; at: Date; reason: string | null } | null {
  let found: { said: Said; at: Date; reason: string | null } | null = null;
  for (const fact of facts)
    for (const [at, said, reason] of [
      [fact.deliveredAt, 'DELIVERED', null],
      [fact.undeliveredAt, 'UNDELIVERED', fact.undeliveredReason],
      [fact.complainedAt, 'COMPLAINED', null],
    ] as const)
      if (at && (!found || at > found.at)) found = { said, at, reason };
  return found;
}

const SAID_TEXT: Record<Said, string> = {
  DELIVERED: 'relance distribuée',
  UNDELIVERED: 'relance non distribuée',
  COMPLAINED: 'relance signalée comme indésirable',
};

/** The last thing Resend said of the reminders to a valid address (« relance distribuée le 12/11 »). */
export function lastFact(facts: readonly Fact[]): string | null {
  const found = lastSaid(facts);
  return found ? `${SAID_TEXT[found.said]} le ${shortDay(found.at)}` : null;
}

/** Why Resend did not deliver it, as the history of the case says it (question 226). */
const UNDELIVERED_DETAIL: Record<string, string> = {
  HARD_BOUNCE: 'adresse rejetée',
  BOUNCE: 'rejet temporaire',
  SUPPRESSED: 'adresse écartée par Resend',
  PROVIDER_FAILED: 'échec chez Resend',
};

export type ReminderState = 'QUEUED' | 'SENT' | 'DELIVERED' | 'UNDELIVERED' | 'COMPLAINED' | 'FAILED' | 'UNCERTAIN';

/**
 * Where one e-mail reminder stands, for the case page: the last thing Resend said of it wins; otherwise its own status.
 * A reminder noted « non envoyée » that Resend showed to have left after all is « envoyée » (question 223).
 */
export function reminderState(line: Fact & { status: 'QUEUED' | 'SENT' | 'FAILED' | 'UNCERTAIN'; confirmedAt: Date | null; simulated: boolean }): {
  state: ReminderState;
  detail: string | null;
} {
  const said = line.simulated ? null : lastSaid([line]);
  if (said?.said === 'DELIVERED') return { state: 'DELIVERED', detail: `distribuée le ${shortDay(said.at)}` };
  if (said?.said === 'COMPLAINED') return { state: 'COMPLAINED', detail: `signalée comme indésirable le ${shortDay(said.at)}` };
  if (said?.said === 'UNDELIVERED') {
    const why = said.reason ? UNDELIVERED_DETAIL[said.reason] : undefined;
    return { state: 'UNDELIVERED', detail: `${why ?? 'non distribuée'} le ${shortDay(said.at)}` };
  }
  if (line.status === 'FAILED') return line.confirmedAt ? { state: 'SENT', detail: 'partie malgré un échec signalé' } : { state: 'FAILED', detail: null };
  return { state: line.status, detail: null };
}

/** Why a letter did not arrive, as the history of the case says it: « Courrier non distribué · … · retourné à l’expéditeur ». */
export const LETTER_UNDELIVERED: Record<LetterUndelivered, string> = {
  RETURNED: 'retourné à l’expéditeur',
  WRONG_ADDRESS: 'adresse erronée',
  LOST: 'perdu par La Poste',
  CANCELED: 'annulé chez MySendingBox',
  PROVIDER_FAILED: 'échec chez MySendingBox',
};

export type LetterState = 'QUEUED' | 'SENT' | 'DELIVERED' | 'UNDELIVERED' | 'FAILED' | 'UNCERTAIN';

/**
 * Where one letter stands, for the case page (06/12/2026): delivered or back, as MySendingBox and La Poste said it, else
 * the notice left by the postman; otherwise its own status. Each fact is written once, on a letter that left for real.
 */
export function letterState(line: {
  status: 'QUEUED' | 'SENT' | 'FAILED' | 'UNCERTAIN';
  presentedAt: Date | null;
  deliveredAt: Date | null;
  undeliveredAt: Date | null;
  undeliveredReason: string | null;
}): { state: LetterState; detail: string | null } {
  if (line.deliveredAt) return { state: 'DELIVERED', detail: `distribué le ${shortDay(line.deliveredAt)}` };
  if (line.undeliveredAt) {
    const why = LETTER_UNDELIVERED[line.undeliveredReason as LetterUndelivered] as string | undefined;
    return { state: 'UNDELIVERED', detail: `${why ?? 'non distribué'} le ${shortDay(line.undeliveredAt)}` };
  }
  if (line.presentedAt) return { state: line.status, detail: `avisé le ${shortDay(line.presentedAt)}, en instance au bureau de poste` };
  return { state: line.status, detail: null };
}
