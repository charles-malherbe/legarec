import type { CaseDetail } from '@legarec/contracts';

type Step = CaseDetail['scenario'][number];

/** A step of Paramètres › Scénarios de relance, as the firm left it: « J+7 · E-mail · Relance n°1, rappel amiable ». */
export interface ScenarioSetting {
  id: string;
  label: string;
  checked: boolean;
}

/**
 * What the story of a case says of its scenario. Days as `2026-11-25`, in the time zone of the firm; null when nothing
 * happened.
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
  sms: string | null;
  call: string | null;
  formalNotice: string | null;
}

/**
 * What proves each step of the catalogue done, by its identifier (`s1`…`s6`, fixed in the catalogue). The reminder before
 * the due date (`s1`) has no line of its own: it is never shown done.
 */
const PROOF: Readonly<Record<string, (facts: ScenarioFacts) => string | null>> = {
  s2: (facts) => facts.emails.get(1) ?? null,
  s3: (facts) => facts.sms,
  s4: (facts) => facts.emails.get(2) ?? null,
  s5: (facts) => facts.call,
  s6: (facts) => facts.formalNotice ?? facts.emails.get(3) ?? null,
};
const CHANNEL_WORDS: Readonly<Record<string, string>> = { 'E-mail': 'e-mail', SMS: 'SMS', LRAR: 'LRAR', Courrier: 'courrier' };

/** « J+7 · E-mail · Relance n°1, rappel amiable » → its day, its channel and its title. */
const partsOf = (label: string) => {
  const [day = '', channel = '', ...title] = label.split(' · ');
  return { day, channel, title: title.join(' · ') || label };
};
/** « J−3 » (minus sign) or « J+7 » → −3 or 7; null for anything else. */
const offsetOf = (day: string) => {
  const match = /^J([+−-])(\d+)$/u.exec(day);
  return match ? (match[1] === '+' ? 1 : -1) * Number(match[2]) : null;
};
const plus = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const french = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/**
 * The scenario of a case, as its card shows it (13/12/2026, « Scénario de relance » was empty): the steps switched on in
 * Paramètres, in their order, counted from the oldest due date not paid. A step is done when the story of the case proves
 * it (`PROOF`), never because its day has passed. The first step not done is the next one, once the first letter has left,
 * unless the scenario is suspended or the case stopped; a step before the due date (J−3) is left out once the case came to
 * the firm after it.
 */
export function scenarioSteps(settings: readonly ScenarioSetting[], facts: ScenarioFacts): Step[] {
  let next = facts.firstLetter && !facts.stopped && !facts.suspended;
  let suspendedSaid = false;
  const steps: Step[] = [];
  for (const setting of settings.filter((item) => item.checked)) {
    const { day, channel, title } = partsOf(setting.label);
    const offset = offsetOf(day);
    const planned = facts.oldestDue !== null && offset !== null ? plus(facts.oldestDue, offset) : null;
    const done = PROOF[setting.id]?.(facts) ?? null;
    const label = CHANNEL_WORDS[channel] ? `${title} (${CHANNEL_WORDS[channel]})` : title;
    if (done) {
      steps.push({ label, when: `${day} · faite le ${french(done)}`, state: 'DONE' });
      continue;
    }
    if (facts.stopped || (offset !== null && offset < 0 && (planned === null || planned < facts.openedOn))) continue;
    let date = planned ? `prévue le ${french(planned)}` : '';
    if (next && planned && planned <= facts.today) date = `à faire depuis le ${french(planned)}`;
    if (facts.suspended && !suspendedSaid) {
      date = 'scénario suspendu';
      suspendedSaid = true;
    }
    steps.push({ label, when: [day, date].filter(Boolean).join(' · '), state: next ? 'NEXT' : 'TODO' });
    next = false;
  }
  return steps;
}
