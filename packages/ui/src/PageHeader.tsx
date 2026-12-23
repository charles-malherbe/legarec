import { Bouton, type BoutonProps } from './Bouton';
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
};
export interface PageHeaderProps {
  title: string;
  /** A few words, shown on one line whatever the width (22/12/2026): the page itself says the rest. */
  description?: string;
  stats?: Omit<IndicateurProps, 'variant'>[];
  actions?: PageAction[];
  status?: Pick<StatutProps, 'label' | 'tone'>;
  statsLabel?: string;
  loading?: boolean;
}

export function PageHeader({ title, description, stats = [], actions = [], status, statsLabel = 'Chiffres clés', loading }: PageHeaderProps) {
  useShortcut((event) => {
    if (!/^[a-z]$/i.test(event.key)) return;
    const target = document.querySelector<HTMLElement>(`[data-ph-key="${event.key.toUpperCase()}"]`);
    if (target) {
      event.preventDefault();
      target.click();
    }
  });
  return (
    <div className={css.root}>
      <header className={css.header}>
        <div className={css.text}>
          <h1 className={css.title}>{title}</h1>
          {description && (
            <p className={css.description} title={description.trim() || undefined}>
              {description}
            </p>
          )}
        </div>
        {(status || actions.length > 0) && (
          <div className={css.actions}>
            {status && <Statut live {...status} />}
            {actions.map(({ primary, items, ...action }) =>
              items ? (
                <MenuActions key={action.label} label={action.label} items={items} loading={action.loading} />
              ) : (
                <Bouton key={action.label} {...action} variant={primary ? 'primary' : 'secondary'} />
              ),
            )}
          </div>
        )}
      </header>
      {stats.length > 0 && <ChiffresCles label={statsLabel} stats={stats} loading={loading} />}
    </div>
  );
}

export interface ChiffresClesProps {
  label: string;
  stats: Omit<IndicateurProps, 'variant'>[];
  loading?: boolean;
  /** `lg`: the figures of the dashboard, read from afar; the amounts of a narrow cell keep the usual size. */
  size?: IndicateurProps['size'];
}

/** The row of key figures of a page header, drawn on its own where a page places it lower (the dashboard, 14/12/2026). */
export function ChiffresCles({ label, stats, loading, size }: ChiffresClesProps) {
  return (
    <LigneChiffres label={label} className={css.frame}>
      <div className={css.stats}>
        {stats.map((stat) => (
          <Indicateur key={stat.label} {...stat} size={stat.size ?? size} variant="cell" loading={loading} />
        ))}
      </div>
    </LigneChiffres>
  );
}
