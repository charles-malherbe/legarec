import { dashboard, formatCents, shellData, type Dashboard, type ShellData } from '@legarec/contracts';
import { api } from '@legarec/platform';
import { Bouton, Initiale, Progression, BoutonLibre } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { useKept } from '../frame/about';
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
  return {
    share,
    month: amounts
      ? { value: formatCents(month.recovered, { decimals: 'never' }), label: 'recouvrés ce mois', more: [goal, month.recoveredSub].filter(Boolean).join(' · ') }
      : share === null
        ? { value: month.recoveredSub, label: 'ce mois', more: '' }
        : { value: `${share} %`, label: 'de l’objectif du mois', more: month.recoveredSub },
    facts: [
      amounts ? { label: 'Encours', value: shortEuros(outstanding) } : { label: 'Débiteurs', value: debtors.toLocaleString('fr-FR') },
      // « 23 dossiers »: the number alone.
      { label: 'Retard + 30 j', value: amounts ? shortEuros(overdue30) : overdue30Sub.replace(/\s\D+$/u, '') },
      { label: 'Délai moyen', value: `${dsoDays} j` },
    ],
  };
}

const todoOf = ({ day, counts }: Read) => [
  { label: 'Relances du jour', count: counts.remindersToday, page: '/relances' },
  { label: 'Appels en file', count: counts.callQueue, page: '/appels' },
  ...(day.depositsWaiting === null ? [] : [{ label: 'Dépôts à valider', count: day.depositsWaiting, page: '/debiteurs?onglet=depots' }]),
  { label: 'E-mails non lus', count: counts.unreadEmails, page: '/e-mails' },
  { label: 'SMS non lus', count: counts.unreadSms, page: '/sms' },
  { label: 'Contentieux', count: counts.litigationUrgent, page: '/contentieux' },
];

/**
 * The widget (26/12/2026, request of the user): the day of the Director or of a manager in a small window, over the others or
 * behind them. No name of a debtor, and nothing kept: closed with the session, its window is destroyed by the native side.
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
  return (
    <main ref={box} aria-label="Widget" className={css.root}>
      <header data-tauri-drag-region="deep" className={css.head}>
        <Initiale label="" />
        <h1 className={css.title}>{read ? WHOSE[read.day.scope] : 'Legarec'}</h1>
        <Bouton
          iconOnly
          variant="ghost"
          size="sm"
          icon={widgetAmounts ? 'eye-off' : 'eye'}
          label={widgetAmounts ? 'Masquer les montants' : 'Montrer les montants'}
          onPress={() => native.widget({ ...kept, widgetAmounts: !widgetAmounts })}
        />
        <Bouton
          iconOnly
          variant="ghost"
          size="sm"
          icon="pin"
          label="Toujours devant"
          pressed={widgetOnTop}
          onPress={() => native.widget({ ...kept, widgetOnTop: !widgetOnTop })}
        />
        <Bouton iconOnly variant="ghost" size="sm" icon="x" label="Fermer le widget" onPress={() => native.widget({ ...kept, widget: false })} />
      </header>
      {read && words ? (
        <>
          <section aria-label="Chiffres du mois" className={css.month}>
            <p>
              <strong>{words.month.value}</strong> {words.month.label}
            </p>
            {words.share !== null && <Progression value={words.share} label="Objectif du mois" />}
            {words.month.more && <p className={css.more}>{words.month.more}</p>}
            <dl className={css.facts}>
              {words.facts.map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <nav aria-label="À traiter" className={css.todo}>
            {todoOf(read).map(({ label, count, page }) => (
              <BoutonLibre key={page} data-none={count === 0 || undefined} onClick={() => native.openPage(page)}>
                <strong>{count.toLocaleString('fr-FR')}</strong>
                <span>{label}</span>
              </BoutonLibre>
            ))}
          </nav>
          <p role="status" className={css.foot}>
            {failed ? 'Hors connexion · chiffres de' : 'Mis à jour à'} {clock.format(read.at)}
          </p>
        </>
      ) : (
        <p role="status" className={css.foot}>
          {failed ? 'Les chiffres n’ont pas pu être lus. Nouvel essai dans une minute.' : 'Lecture des chiffres…'}
        </p>
      )}
    </main>
  );
}
