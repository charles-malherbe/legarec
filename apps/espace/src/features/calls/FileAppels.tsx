import { companyName, formatCents, type CallTarget } from '@legarec/contracts';
import {
  Badge,
  Bouton,
  BoutonLibre,
  Carte,
  ElementChoix,
  EtatListe,
  Icone,
  ListeElements,
  Onglets,
  Toolbar,
  type EtatListeProps,
  type OngletItem,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { KeyboardEvent as KeyPress } from 'react';
import css from './Calls.module.css';

const KIND = {
  CALL: { label: 'Appel', tone: 'neutral' },
  CALLBACK: { label: 'Rappel', tone: 'warning' },
  MISSED: { label: 'Manqué', tone: 'danger' },
  PROMISE: { label: 'Promesse non tenue', tone: 'danger' },
  CAMPAIGN: { label: 'Campagne', tone: 'marine' },
} as const;
const PRIORITY = { HIGH: 'Haute', MEDIUM: 'Moyenne', NORMAL: 'Normale' } as const;

/** Its sheet is filled, or how much it presses. */
const done = (item: CallTarget) =>
  item.doneOutcome ? (
    <span className={`${layout.success} ${layout.inline}`}>
      <Icone icon="check" size={12} />
      Qualifié
    </span>
  ) : (
    <span className={`${layout.hint} ${item.priority === 'HIGH' ? layout.danger : ''}`}>{PRIORITY[item.priority]}</span>
  );

/** ↑ and ↓ go from line to line of the queue, Home and End to its ends. */
function onQueueKey(event: KeyPress<HTMLElement>) {
  const lines = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-line]')];
  const at = lines.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: lines.length - 1 }[event.key];
  if (at < 0 || to === undefined) return;
  event.preventDefault();
  lines[Math.max(0, Math.min(to, lines.length - 1))]?.focus();
}

/** The debtors to call, one to pick; folded to its count, it leaves its room to the call. */
export function FileAppels({
  rows,
  total,
  current,
  state,
  query,
  onQuery,
  collapsed,
  onCollapsed,
  onPick,
  onMenu,
  onAll,
  tabs,
  hidden,
}: {
  rows: CallTarget[];
  total: number;
  /** The case on the line. */
  current: string;
  /** In place of the list: nothing found, or nothing under this filter. */
  state: EtatListeProps | undefined;
  query: string;
  onQuery: (query: string) => void;
  collapsed: boolean;
  onCollapsed: (collapsed: boolean) => void;
  onPick: (caseId: string) => void;
  /** The menu of Windows or macOS on a line, in the application. */
  onMenu?: ((item: CallTarget) => Promise<void>) | false | null;
  onAll: () => void;
  /** Under a tab of the page: its filters come with it, and it has nothing to fold. */
  tabs?: OngletItem[] | null;
  hidden?: boolean;
}) {
  if (collapsed && !tabs)
    return (
      <BoutonLibre className={css.rail} aria-expanded={false} title="Afficher la file d'appels" onClick={() => onCollapsed(false)}>
        <Icone icon="chevron-right" size={16} />
        <strong>{rows.length}</strong> <span>Afficher la file d&apos;appels</span>
      </BoutonLibre>
    );
  return (
    <div className={css.queue} hidden={hidden}>
      <Carte
        region
        title="File d'appels"
        padding="none"
        tools={
          <>
            {/* The number alone keeps the title, it and the button on one line (26/12/2026). */}
            <Badge label={String(rows.length)} title={`${rows.length} affichés`} tone="marine" />
            {!tabs && <Bouton label="Réduire la file d'appels" icon="chevron-left" iconOnly variant="ghost" size="xs" onPress={() => onCollapsed(true)} />}
          </>
        }
      >
        {/* The search stands over the list it searches (26/12/2026): one row less above the page. */}
        <div className={css.finds}>
          {tabs && tabs.length > 0 && (
            <div className={css.find}>
              <Onglets label="File d'appels" items={tabs} />
            </div>
          )}
          <div className={css.find}>
            <Toolbar label="Rechercher dans la file d'appels" placeholder="Débiteur, SIRET, numéro…" query={query} onQuery={onQuery} />
          </div>
        </div>
        {state ? (
          // The queue has calls (an empty one never comes here): the way back to them, never a dead end.
          <EtatListe
            {...state}
            compact
            {...(state.kind === 'empty' && {
              actionLabel: `Voir toute la file (${total})`,
              onAction: onAll,
            })}
          />
        ) : (
          <ListeElements onKeyDown={onQueueKey}>
            {rows.map((item) => (
              <ElementChoix
                key={item.caseId}
                data-line
                aria-current={item.caseId === current}
                onClick={() => onPick(item.caseId)}
                onContextMenu={
                  onMenu
                    ? (event) => {
                        event.preventDefault();
                        void onMenu(item);
                      }
                    : undefined
                }
                title={companyName(item.debtor)}
                aside={<strong className={layout.num}>{formatCents(item.amount, { decimals: 'never' })}</strong>}
              >
                {tabs ? (
                  // Two lines: the whole queue in sight on a laptop. The creditor is read over the line, and on the call once picked.
                  <span className={css.short} title={companyName(item.creditor)}>
                    {/* Said by the reason itself: once is enough, and the reason is never cut. */}
                    {!item.reason.startsWith(KIND[item.kind].label) && <Badge label={KIND[item.kind].label} tone={KIND[item.kind].tone} />}
                    <span className={css.why}>{item.reason}</span>
                    <span className={css.slot}>
                      <span className={layout.hint}>{item.slot}</span>
                      {done(item)}
                    </span>
                  </span>
                ) : (
                  <>
                    <span className={`${layout.muted} ${layout.ellipsis}`}>{companyName(item.creditor)}</span>
                    {/* Never cut: it may hold an amount and its date. */}
                    <span className={layout.muted}>{item.reason}</span>
                    <span className={`${layout.between} ${css.when}`}>
                      <span className={layout.inline}>
                        <Badge label={KIND[item.kind].label} tone={KIND[item.kind].tone} />
                        <span className={layout.hint} title={item.slot}>
                          {item.slot}
                        </span>
                      </span>
                      {done(item)}
                    </span>
                  </>
                )}
              </ElementChoix>
            ))}
          </ListeElements>
        )}
      </Carte>
    </div>
  );
}
