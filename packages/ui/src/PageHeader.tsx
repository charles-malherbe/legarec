import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Bouton, type BoutonProps } from './Bouton';
import { useEcranApplication } from './EcranApplication';
import { Indicateur, type IndicateurProps } from './Indicateur';
import { LigneChiffres } from './LigneChiffres';
import { MenuActions, type ActionDuMenu } from './MenuActions';
import css from './PageHeader.module.css';
import { useShortcut } from './shortcuts';
import { Statut, type StatutProps } from './Statut';

export type PageAction = Omit<BoutonProps, 'variant'> & {
  primary?: boolean;
  /** One button that opens a menu, for the forms of a same action (« Exporter »: Excel or CSV, 22/12/2026). */
  items?: ActionDuMenu[];
  /** Its icon alone in the bar of the desktop application, where the filters need the room. */
  small?: boolean;
};
/** One key figure of a page; its size and its frame are those of every page. */
export type ChiffreCle = Omit<IndicateurProps, 'variant' | 'size' | 'bar' | 'barTone'>;
export interface PageHeaderProps {
  title: string;
  /** A few words, on one line whatever the width (22/12/2026); every page has its own (24/12/2026): the page itself says the rest. */
  description: string;
  /** The figures of the page, put away until « Statistiques » asks for them (request of the user, 27/12/2026). */
  stats?: ChiffreCle[];
  /** What a page shows with its figures, right under them: their period, their charts. */
  statsMore?: ReactNode;
  /** Of a page that must know whether its figures are shown, to read them only then. The head draws the button. */
  statistics?: Statistiques;
  actions?: PageAction[];
  status?: Pick<StatutProps, 'label' | 'tone'>;
  statsLabel?: string;
  loading?: boolean;
  /** A step inside a page of the menu (the settings of a mailbox): the desktop application writes its title too. */
  titled?: boolean;
}

export type Statistiques = ReturnType<typeof useStatistiques>;
/**
 * « Statistiques »: the figures of a page, put away each time it opens and shown on request (request of the user,
 * 27/12/2026). One place, one look (02/01/2027): the head of the page draws the button and, right under it, the figures.
 */
export function useStatistiques() {
  const [shown, setShown] = useState(false);
  // Its icon alone wherever it stands (requests of the user, 28 and 29/12/2026): the name stays for screen readers, in the
  // tooltip and with « Icônes avec libellé ».
  const action: PageAction = {
    label: 'Statistiques',
    icon: 'chart',
    small: true,
    iconOnly: true,
    expanded: shown,
    onPress: () => setShown(!shown),
  };
  return { shown, action };
}

/**
 * What the buttons at the top of a page show (request of the user, 29/12/2026). The main one: its words, always. Those met
 * on every page (figures, export, import, refresh): `iconOnly`, their icon alone. Any other: its words with an icon, which
 * is left alone on a phone. The name of each stays for screen readers, in its tooltip and with « Icônes avec libellé ».
 */
/**
 * The head of a page, the same everywhere (24/12/2026): the title and, at the right end of its line, the buttons; under
 * them, on the whole width, the subtitle and the state of a service. On a phone, one under the other.
 */
export function PageHeader({
  title,
  description,
  stats = [],
  statsMore,
  statistics: given,
  actions = [],
  status,
  statsLabel = 'Chiffres clés',
  loading,
  titled,
}: PageHeaderProps) {
  useShortcut((event) => {
    if (!/^[a-z]$/i.test(event.key)) return;
    const target = document.querySelector<HTMLElement>(`[data-ph-key="${event.key.toUpperCase()}"]`);
    if (target) {
      event.preventDefault();
      target.click();
    }
  });
  const screen = useEcranApplication();
  const own = useStatistiques();
  const statistics = given ?? own;
  const offered = !!given || stats.length > 0;
  const all = offered ? [statistics.action, ...actions] : actions;
  const figures = offered && statistics.shown && (
    <>
      {stats.length > 0 && <ChiffresCles label={statsLabel} stats={stats} loading={loading} />}
      {statsMore}
    </>
  );
  const buttons = all.length > 0 && (
    <div className={css.actions}>
      {all.map(({ primary, items, small, ...action }) =>
        items ? (
          <MenuActions key={action.label} label={action.label} icon={action.iconOnly ? action.icon : undefined} items={items} loading={action.loading} />
        ) : (
          <Bouton
            key={action.label}
            {...action}
            iconOnly={action.iconOnly ?? (small && !!screen?.bar)}
            phoneIcon={!primary}
            labelled
            variant={primary ? 'primary' : 'secondary'}
          />
        ),
      )}
    </div>
  );
  if (screen) return <TeteApplication title={title} titled={titled} description={description.trim()} status={status} buttons={buttons} figures={figures} />;
  return (
    <div className={css.root}>
      <header className={css.header}>
        <h1 className={css.title}>{title}</h1>
        <div className={css.under}>
          <p className={css.description} title={description.trim() || undefined}>
            {description || '\u00a0'}
          </p>
          {status && <Statut live {...status} />}
        </div>
        {buttons}
      </header>
      {figures}
    </div>
  );
}

interface TeteApplicationProps extends Pick<PageHeaderProps, 'title' | 'description' | 'status' | 'titled'> {
  buttons: ReactNode;
  figures: ReactNode;
}

/**
 * The same head in the desktop application (26/12/2026). A page of the menu writes neither its name, which the menu shows,
 * nor what it is for; the subtitle that counts something goes to the status bar. The buttons join the bar of the page and
 * the figures come under it, in a thin row. Any other page keeps its title, with its subtitle on the same line.
 */
function TeteApplication({ title, titled, description, status, buttons, figures }: TeteApplicationProps) {
  const { menu, bar, figures: under, onFacts } = useEcranApplication()!;
  const named = !titled && (menu.exact || title === menu.label);
  // Words alone explain the page; with a number, they say where the work stands.
  const facts = named && /\d/.test(description) ? description : '';
  const beside = !bar && buttons ? facts : '';
  const text = beside ? '' : facts;
  const { label, tone } = (named && status) || {};
  useEffect(() => {
    onFacts(text || label ? { text, status: label ? { label, tone } : undefined } : null);
    return () => onFacts(null);
  }, [onFacts, text, label, tone]);
  return (
    <>
      {named ? (
        <h1 className={css.hidden}>{title}</h1>
      ) : (
        <header className={css.line}>
          <h1 className={css.title}>{title}</h1>
          <p className={css.description} title={description || undefined}>
            {description}
          </p>
          {status && <Statut live {...status} />}
          {!bar && buttons}
        </header>
      )}
      {named && !bar && buttons && (
        <div className={css.line}>
          <p className={css.description}>{beside}</p>
          {buttons}
        </div>
      )}
      {bar && buttons && createPortal(buttons, bar)}
      {figures && (under ? createPortal(figures, under) : figures)}
    </>
  );
}

export interface ChiffresClesProps {
  label: string;
  stats: ChiffreCle[];
  loading?: boolean;
}

/**
 * The row of key figures, the same wherever it stands (02/01/2027): cards of one height in the web application, a thin row
 * in the desktop one. No page chooses another size, and no bar makes a card taller: the figure and its words say the same.
 */
export function ChiffresCles({ label, stats, loading }: ChiffresClesProps) {
  const size = useEcranApplication() ? 'line' : 'md';
  return (
    <LigneChiffres label={label} cards>
      <div>
        {stats.map((stat) => (
          <Indicateur key={stat.label} {...stat} size={size} variant="cell" loading={loading} />
        ))}
      </div>
    </LigneChiffres>
  );
}
