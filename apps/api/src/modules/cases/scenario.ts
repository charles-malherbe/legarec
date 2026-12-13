import { scenarioDay, sortedSteps, type CaseDetail, type ScenarioChannel, type ScenarioStep } from '@legarec/contracts';

type Shown = CaseDetail['scenario'][number];

/**
 * What the story of a case says of its scenario. Days as `2026-11-25`, in the time zone of the firm; lists the oldest first.
 */
export interface ScenarioFacts {
  today: string;
  openedOn: string;
  /** The due date of the oldest invoice not paid: the day the steps count from; null once everything is paid. */
  oldestDue: string | null;
  /** The first letter has left: no reminder leaves before it (always a registered letter). */
  firstLetter: boolean;
  /** Settled, lost, closed or in litigation: what was done is shown, nothing comes next. */
  stopped: boolean;
  /** A promise, a plan or a dispute while « Suspendre le scénario… » is on. */
  suspended: boolean;
  /** The day each level of e-mail reminder first left: 1 friendly, 2 firm, 3 formal notice. */
  emails: ReadonlyMap<number, string>;
  sms: readonly string[];
  calls: readonly string[];
  /** Simple letters; the first letter is always a registered one. */
  letters: readonly string[];
  formalNotice: string | null;
}

/** Said after the title, unless the title says it already. */
const CHANNEL_WORDS: Readonly<Record<ScenarioChannel, string | null>> = {
  EMAIL: 'e-mail',
  SMS: 'SMS',
  CALL: null,
  LETTER: 'courrier',
  REGISTERED_LETTER: 'LRAR',
};
const plus = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const french = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const labelOf = ({ title, channel }: ScenarioStep) => {
  const word = CHANNEL_WORDS[channel];
  return word && !title.toLocaleLowerCase('fr-FR').includes(word.toLocaleLowerCase('fr-FR')) ? `${title} (${word})` : title;
};

/**
 * What proves a step done, channel by channel: the k-th active step of a channel is proven by the k-th sending of that
 * channel. An e-mail after the due date by the reminder of level k (friendly, firm, formal notice); an e-mail before the due
 * date has no line of its own, it is never shown done. The first registered letter of the scenario: the formal notice,
 * whatever its channel; the first letter of the case never proves a step, it comes before them all.
 */
function proofs(steps: readonly ScenarioStep[], facts: ScenarioFacts): (string | null)[] {
  const seen: Record<ScenarioChannel, number> = { EMAIL: 0, SMS: 0, CALL: 0, LETTER: 0, REGISTERED_LETTER: 0 };
  return steps.map((step) => {
    if (step.channel === 'EMAIL' && step.day < 0) return null;
    const rank = ++seen[step.channel];
    switch (step.channel) {
      case 'EMAIL':
        return facts.emails.get(rank) ?? null;
      case 'SMS':
        return facts.sms[rank - 1] ?? null;
      case 'CALL':
        return facts.calls[rank - 1] ?? null;
      case 'LETTER':
        return facts.letters[rank - 1] ?? null;
      case 'REGISTERED_LETTER':
        return rank === 1 ? facts.formalNotice : null;
    }
  });
}

/**
 * The scenario of a case, as its card shows it (13/12/2026, « Scénario de relance » was empty): the active steps of the
 * scenario it follows, in the order of their day, counted from the oldest due date not paid. A step is done when the story
 * of the case proves it (`proofs`), never because its day has passed. The first step not done is the next one, once the
 * first letter has left, unless the scenario is suspended or the case stopped; a step before the due date (J−3) is left out
 * once the case came to the firm after it.
 */
export function scenarioSteps(steps: readonly ScenarioStep[], facts: ScenarioFacts): Shown[] {
  const active = sortedSteps(steps).filter((step) => step.active);
  const done = proofs(active, facts);
  let next = facts.firstLetter && !facts.stopped && !facts.suspended;
  let suspendedSaid = false;
  const shown: Shown[] = [];
  active.forEach((step, index) => {
    const day = scenarioDay(step.day);
    const label = labelOf(step);
    const proof = done[index];
    if (proof) {
      shown.push({ label, when: `${day} · faite le ${french(proof)}`, state: 'DONE' });
      return;
    }
    const planned = facts.oldestDue === null ? null : plus(facts.oldestDue, step.day);
    if (facts.stopped || (step.day < 0 && (planned === null || planned < facts.openedOn))) return;
    let date = planned ? `prévue le ${french(planned)}` : '';
    if (next && planned && planned <= facts.today) date = `à faire depuis le ${french(planned)}`;
    if (facts.suspended && !suspendedSaid) {
      date = 'scénario suspendu';
      suspendedSaid = true;
    }
    shown.push({ label, when: [day, date].filter(Boolean).join(' · '), state: next ? 'NEXT' : 'TODO' });
    next = false;
  });
  return shown;
}
