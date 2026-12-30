import { dashboard, formatCents, shellData, type Dashboard, type ShellData } from '@legarec/contracts';
import { api } from '@legarec/platform';
import { BoutonLibre, Icone, Initiale, Progression, type IconName, type Tone } from '@legarec/ui';
import tones from '@legarec/ui/tones.module.css';
import { useEffect, useState } from 'react';
import { useKept } from '../frame/about';
import { COUNTERS } from '../frame/counters';
import { native, type About } from '../native/bridge';
import css from './DayWidget.module.css';
import { useFit } from './fit';

const EVERY = 60_000;
/** The API says whose figures they are: those of the firm for a Director, of the team, or of the cases of this person. */
const WHOSE = { GLOBAL: 'Le cabinet', TEAM: 'Mon équipe', PERSONAL: 'Mes dossiers' } as const;
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
interface Read {
  day: Dashboard;
  counts: ShellData['counts'];
  at: number;
}

/** Few digits, for a small place: « 8 420 € », « 312 k€ », « 1,3 M€ ». */
export function shortEuros(cents: number): string {
  const amount = cents / 100;
  if (Math.abs(amount) < 10_000) return formatCents(cents, { decimals: 'never' });
  if (Math.abs(amount) < 999_500) return `${Math.round(amount / 1000)}\u00a0k€`;
  return `${(amount / 1_000_000).toFixed(1).replace(/\.0$/u, '').replace('.', ',')}\u00a0M€`;
}

/** Without its amounts, asked for on this computer, the widget counts: whoever passes by reads it too. */
function wordsOf({ periods: { month }, outstanding, debtors, overdue30, overdue30Sub, dsoDays }: Dashboard, amounts: boolean) {
  const share = month.targetRatio === null ? null : Math.round(month.targetRatio);
  const goal = share === null ? null : `${share} % de l’objectif`;
  const facts: { label: string; value: string; icon: IconName; tone: Tone }[] = [
    amounts
      ? { label: 'Encours', value: shortEuros(outstanding), icon: 'wallet', tone: 'marine' }
      : { label: 'Débiteurs', value: debtors.toLocaleString('fr-FR'), icon: 'wallet', tone: 'marine' },
    // « 23 dossiers »: the number alone.
    { label: 'Retard +30 j', value: amounts ? shortEuros(overdue30) : overdue30Sub.replace(/\s\D+$/u, ''), icon: 'alert', tone: 'danger' },
    { label: 'Délai moyen', value: `${dsoDays} j`, icon: 'clock', tone: 'warning' },
  ];
  return {
    share,
    facts,
    month: amounts
      ? { value: formatCents(month.recovered, { decimals: 'never' }), label: 'recouvrés ce mois', more: [goal, month.recoveredSub].filter(Boolean).join(' · ') }
      : share === null
        ? { value: month.recoveredSub, label: 'ce mois', more: '' }
        : { value: `${share} %`, label: 'de l’objectif du mois', more: `${month.recoveredSub} ce mois` },
  };
}

interface Line {
  /** Read by a screen reader and in the tip: the counters are short on the screen. */
  name: string;
  short: string;
  count: number;
  page: string;
  icon: IconName;
  tone: Tone;
}
const SHORT = { callQueue: 'Appels', unreadEmails: 'E-mails', unreadSms: 'SMS', litigationUrgent: 'Contentieux', remindersToday: 'relances du jour' } as const;
/** The two that press, large: the reminders of the day, and the deposits for whoever may take them, or else the calls. */
function linesOf({ day, counts }: Read): { large: Line[]; small: Line[] } {
  const [reminders, ...others] = COUNTERS.map(({ key, label, ...line }): Line => {
    const count = counts[key];
    return { ...line, count, name: label, short: key === 'remindersToday' && count < 2 ? 'relance du jour' : SHORT[key] };
  });
  if (day.depositsWaiting === null)
    return { large: [reminders!, { ...others[0]!, short: others[0]!.count < 2 ? 'appel en file' : 'appels en file' }], small: others.slice(1) };
  const deposits: Line = {
    name: 'Dépôts à valider',
    short: day.depositsWaiting < 2 ? 'dépôt à valider' : 'dépôts à valider',
    count: day.depositsWaiting,
    page: '/debiteurs?onglet=depots',
    icon: 'inbox',
    tone: 'marine',
  };
  return { large: [reminders!, deposits], small: others };
}

/**
 * The widget (26/12/2026, request of the user; the two cards of the Android widgets since 27/12/2026): the day of the Director or
 * of a manager in a small window, over the others or behind them. No name of a debtor, and nothing kept: closed with the session, its window is destroyed by the native side.
 */
export function DayWidget({ about }: { about: About }) {
  const box = useFit<HTMLElement>();
  const kept = useKept(about);
  const { widgetOnTop, widgetAmounts } = kept;
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let there = true;
    // Marked as such: a widget left open keeps no session alive.
    const ask = () =>
      Promise.all([api(dashboard, '/dashboard?creditor=all', { background: true }), api(shellData, '/shell', { background: true })]).then(
        ([day, { counts }]) => {
          if (!there) return;
          setRead({ day, counts, at: Date.now() });
          setFailed(false);
        },
        () => there && setFailed(true),
      );
    void ask();
    const timer = setInterval(() => void ask(), EVERY);
    return () => {
      there = false;
      clearInterval(timer);
    };
  }, []);
  const words = read && wordsOf(read.day, widgetAmounts);
  const lines = read && linesOf(read);
  const when = read && `${failed ? 'Hors connexion · ' : ''}Lu à ${clock.format(read.at)}`;
  const tools = (
    <span className={css.tools}>
      <Tool
        icon={widgetAmounts ? 'eye-off' : 'eye'}
        label={widgetAmounts ? 'Masquer les montants' : 'Montrer les montants'}
        onPress={() => native.widget({ ...kept, widgetAmounts: !widgetAmounts })}
      />
      <Tool icon="pin" label="Toujours devant" pressed={widgetOnTop} onPress={() => native.widget({ ...kept, widgetOnTop: !widgetOnTop })} />
      <Tool icon="x" label="Fermer le widget" onPress={() => native.widget({ ...kept, widget: false })} />
    </span>
  );
  return (
    <main ref={box} aria-label="Widget" className={css.root}>
      <section aria-labelledby="widget-day" className={css.card}>
        <header data-tauri-drag-region="deep" className={css.head}>
          <Initiale label="" />
          <h1 id="widget-day" className={css.title}>
            À traiter
          </h1>
          <span role="status" className={css.when}>
            {when ?? (failed ? '' : 'Lecture des chiffres…')}
          </span>
          {tools}
          <BoutonLibre className={css.search} aria-label="Rechercher un débiteur" title="Rechercher un débiteur" onClick={() => native.search()}>
            <Icone icon="search" size={18} />
          </BoutonLibre>
        </header>
        {lines ? (
          <nav aria-label="À traiter" className={css.todo}>
            {lines.large.map(({ name, short, count, page, icon, tone }) => (
              <BoutonLibre
                key={page}
                className={`${tones.tone} ${css.tile}`}
                data-tone={count === 0 ? 'neutral' : tone}
                aria-label={`${name} : ${count}`}
                onClick={() => native.openPage(page)}
              >
                <strong>{count.toLocaleString('fr-FR')}</strong>
                <Mark icon={icon} />
                <span className={css.label}>{short}</span>
              </BoutonLibre>
            ))}
            <span className={css.row}>
              {lines.small.map(({ name, short, count, page, icon, tone }) => (
                <BoutonLibre
                  key={page}
                  className={css.count}
                  aria-label={`${name} : ${count}`}
                  title={name}
                  data-none={count === 0 || undefined}
                  onClick={() => native.openPage(page)}
                >
                  <Mark icon={icon} tone={count === 0 ? 'neutral' : tone} />
                  <strong>{count.toLocaleString('fr-FR')}</strong>
                  <span className={css.label}>{short}</span>
                </BoutonLibre>
              ))}
            </span>
          </nav>
        ) : (
          failed && <p className={css.lost}>Les chiffres n’ont pas pu être lus. Nouvel essai dans une minute.</p>
        )}
      </section>
      {read && words && (
        <section aria-labelledby="widget-month" className={css.card}>
          <header data-tauri-drag-region="deep" className={css.head}>
            <Initiale label="" />
            <h2 id="widget-month" className={css.title}>
              {WHOSE[read.day.scope]}
            </h2>
            <span className={css.when}>{when}</span>
          </header>
          <div className={`${tones.tone} ${css.month}`} data-tone="success">
            <p className={css.figure}>
              <strong>{words.month.value}</strong> <span>{words.month.label}</span>
            </p>
            {words.share !== null && <Progression value={words.share} label="Objectif du mois" size="md" tone="success" />}
            {words.month.more && <p className={css.more}>{words.month.more}</p>}
          </div>
          <dl className={css.row}>
            {words.facts.map(({ label, value, icon, tone }) => (
              <div key={label} className={css.count}>
                <Mark icon={icon} tone={tone} />
                <dd>{value}</dd>
                <dt className={css.label}>{label}</dt>
              </div>
            ))}
          </dl>
        </section>
      )}
    </main>
  );
}

/** The picture of a subject on its disc, in the colour it has everywhere. */
function Mark({ icon, tone }: { icon: IconName; tone?: Tone }) {
  return (
    <span aria-hidden className={`${tone ? tones.tone : ''} ${css.mark}`} data-tone={tone}>
      <Icone icon={icon} size={16} />
    </span>
  );
}

function Tool({ icon, label, pressed, onPress }: { icon: IconName; label: string; pressed?: boolean; onPress: () => void }) {
  return (
    <BoutonLibre className={css.tool} aria-label={label} title={label} aria-pressed={pressed} onClick={onPress}>
      <Icone icon={icon} size={16} />
    </BoutonLibre>
  );
}
