import { emailText, fullName } from '@legarec/contracts';
import { Portal } from 'radix-ui';
import { PiegeFocus } from './hooks';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { Affichage } from './affichage';
import { Badge } from './Badge';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { PaletteRecherche, type SearchHit } from './PaletteRecherche';
import { toggledLowVision } from './BoutonMalvoyant';
import type { IconName } from './icons';
import { isShortcutBlocked } from './shortcuts';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './shadcn/tooltip';
import tones from './tones.module.css';
import css from './Topbar.module.css';
import type { Tone } from './types';

export interface TopbarNotification {
  id: string;
  text: string;
  meta: string;
  href: string;
  icon: IconName;
  tone: Tone;
  unread: boolean;
}
export interface TopbarProps {
  trail: { label: string; href?: string }[];
  account: { name: string; email: string; roleLabel: string; extension: string | null; twoFactorHint?: string };
  presence: { value: 'dispo' | 'pause' | 'absent'; onChange: (value: 'dispo' | 'pause' | 'absent') => void };
  /**
   * `loading`: the API is still asked; « Recherche… » is said instead of « Aucun résultat ». `error`: it did not answer,
   * which is said with « Réessayer » (`onRetry`) above what was found without it (13/12/2026).
   */
  search: {
    hits: SearchHit[];
    query: string;
    onQuery: (value: string) => void;
    onOpen: (hit: SearchHit) => void;
    loading?: boolean;
    error?: boolean;
    onRetry?: () => void;
  };
  /** `soon`: a page not finished yet, greyed with « Bientôt », still offered (DECISIONS.md, 28/11/2026). */
  createItems: { group?: string; label: string; href: string; icon: IconName; key: string; soon?: boolean }[];
  notifications: { items: TopbarNotification[]; onRead: (id: string) => void; onReadAll: () => void; href: string; preferencesHref: string };
  accountLinks: { label: string; href: string; icon: IconName; hint?: string }[];
  /** « Aa » beside the search, at every width, opens the panel « Affichage » (DECISIONS.md, 28/11/2026). */
  /** The theme, chosen in the section « Affichage » of the account menu; the other settings are in Mon compte › Préférences. */
  display: { value: Affichage; onChange: (next: Affichage) => void };
  /** Director's name while acting under delegation. */
  delegation?: { directorName: string; kinds: string };
  offline?: boolean;
  onRetry?: () => void;
  helpHref: string;
  keyGroups: { label: string; items: { label: string; keys: string[] }[] }[];
  onGoTo: (letter: string) => boolean;
  onLogout: () => void;
  /** « Verrouiller », in the account menu (14/12/2026), once a code of the lock screen is chosen. */
  onLock?: () => void;
  /** Without a code yet, the same entry leads where it is chosen (13/12/2026). */
  lockHref?: string;
  /** The title bar of the desktop application (24/12/2026): on navy, the search in its middle, no breadcrumb. */
  desktop?: { lead: ReactNode; searchKeys: string };
}
const PRESENCE = {
  dispo: ['Disponible', 'Reçoit les appels de la file'],
  pause: ['En pause', 'Appels mis en attente'],
  absent: ['Absent', 'Appels renvoyés au remplaçant'],
} as const;
const THEMES = { light: ['Clair', 'sun'], dark: ['Sombre', 'moon'], system: ['Système', 'screen'] } as const satisfies Record<string, [string, IconName]>;
type Panel = 'create' | 'notif' | 'account' | null;
/** The presence on the avatar, a dot at its bottom right (17/12/2026). */
const TOPBAR_DOT = { dispo: 'var(--success)', pause: 'var(--warning)', absent: 'var(--text-3)' } as const;

export function Topbar(props: TopbarProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const [keys, setKeys] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const accountPanel = useRef<HTMLElement>(null);
  const goAt = useRef(0);
  const { account, presence, display, notifications, search } = props;
  const unread = notifications.items.filter((item) => item.unread).length;
  const shown = notifications.items.filter((item) => !onlyUnread || item.unread);
  // « Rechercher un dossier » of the page « Page introuvable » (14/12/2026): the search opens on arrival, once.
  const location = useLocation();
  const navigate = useNavigate();
  const asked = !!(location.state as { search?: unknown } | null)?.search;
  const [askedAt, setAskedAt] = useState<string | null>(null);
  if (asked && askedAt !== location.key) {
    setAskedAt(location.key);
    setPaletteOpen(true);
  }
  useEffect(() => {
    if (!asked) return;
    void navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [asked, location, navigate]);
  const toggle = (next: Panel) => () => setPanel(panel === next ? null : next);
  const close = () => setPanel(null);
  const initials = account.name
    .split(' ')
    .map((part) => part[0])
    .join('');

  // Opened, the menu of the account takes the focus on its first entry; closed by Échap, it gives it back to the avatar.
  useEffect(() => {
    if (panel !== 'account') return;
    accountPanel.current?.querySelector<HTMLElement>('button, a')?.focus();
  }, [panel]);
  /** Up and down go from an entry to the next, Home and End to the first and the last; Échap closes. */
  const moveInAccount = (event: ReactKeyboardEvent<HTMLElement>) => {
    const entries = [...(accountPanel.current?.querySelectorAll<HTMLElement>('button, a') ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'ArrowDown'
        ? (at + 1) % entries.length
        : event.key === 'ArrowUp'
          ? (at - 1 + entries.length) % entries.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? entries.length - 1
              : null;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      accountButton.current?.focus();
      return;
    }
    if (next === null || entries.length === 0) return;
    event.preventDefault();
    entries[next]!.focus();
  };

  useEffect(() => {
    if (!panel) return;
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setPanel(null);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [panel]);

  /** The letter beside each entry of « Créer » opens it while the list is open (shown since the mock-up, it did nothing). */
  const createByKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (panel !== 'create' || event.ctrlKey || event.metaKey || event.altKey) return;
    const item = props.createItems.find((one) => one.key === event.key.toUpperCase());
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    close();
    void navigate(item.href);
  };

  const { onGoTo } = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        openPalette();
        return;
      }
      if (event.key === 'Escape') {
        setPanel(null);
        return;
      }
      if (isShortcutBlocked(event)) return;
      if (event.key === '?') {
        event.preventDefault();
        setPanel(null);
        setKeys(true);
      } else if (event.key === '/') {
        event.preventDefault();
        openPalette();
      } else if (Date.now() - goAt.current < 1200 && onGoTo(key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        goAt.current = 0;
      } else if (key === 'g') {
        event.preventDefault();
        goAt.current = Date.now();
      } else if (key === 'n' && event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPanel((current) => (current === 'notif' ? null : 'notif'));
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onGoTo, openPalette]);

  return (
    <div ref={root} className={css.wrap} data-desktop={props.desktop ? '' : undefined}>
      <header className={css.root} data-tauri-drag-region={props.desktop ? '' : undefined}>
        {props.desktop?.lead}
        <nav aria-label="Fil d'Ariane" className={css.crumbs}>
          <ol>
            {props.trail.map((step, index) => {
              const last = index === props.trail.length - 1;
              return (
                <li key={step.label} data-last={last || undefined}>
                  {index > 0 && <Icone icon="chevron-right" size={14} color="var(--text-3)" />}
                  {!last && step.href ? (
                    <Link to={step.href} title={step.label}>
                      {step.label}
                    </Link>
                  ) : (
                    <span aria-current={last ? 'page' : undefined} title={step.label}>
                      {step.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <div role="search" className={css.searchBox}>
          <button
            type="button"
            className={css.search}
            aria-haspopup="dialog"
            aria-label="Débiteur, SIRET, SIREN, facture… Rechercher dans Legarec"
            onClick={() => openPalette()}
          >
            <Icone icon="search" size={18} />
            <span className={css.searchText}>
              Débiteur, SIRET<span className={css.searchMore}>, SIREN, facture…</span>
            </span>
            <kbd aria-hidden className={css.searchKbd} data-keys={props.desktop?.searchKeys} />
          </button>
        </div>
        <div className={css.tools}>
          <div className={css.anchor} onKeyDown={createByKey}>
            <button type="button" className={css.create} aria-expanded={panel === 'create'} aria-label="Créer" onClick={toggle('create')}>
              {/* The text alone (22/12/2026); the plus takes its place where there is no room for it. */}
              <span className={css.createIcon}>
                <Icone icon="plus" size={18} />
              </span>
              <span className={css.createText}>Créer</span>
              <span className={css.chevron}>
                <Icone icon="chevron-down" size={14} />
              </span>
            </button>
            {panel === 'create' && (
              <nav aria-label="Créer" className={css.panel} data-width="create">
                {[...new Set(props.createItems.map((item) => item.group))].map((group) => (
                  <div key={group ?? ''} role="group" aria-label={group ?? 'Créer'} className={css.createGroup}>
                    <span aria-hidden className={css.panelTitle}>
                      {group ?? 'Créer'}
                    </span>
                    {props.createItems
                      .filter((item) => item.group === group)
                      .map((item) => (
                        <Link key={item.label} to={item.href} className={css.entry} data-soon={item.soon || undefined} onClick={close}>
                          <Icone icon={item.icon} size={18} color="var(--marine-text)" />
                          <span className={css.grow}>{item.label}</span>
                          {item.soon && (
                            <span className={css.soon}>
                              Bientôt<span className={css.hidden}> disponible</span>
                            </span>
                          )}
                          <span className={css.hint}>{item.key}</span>
                        </Link>
                      ))}
                  </div>
                ))}
              </nav>
            )}
          </div>
          <span aria-hidden className={css.divider} />
          <Named name="Centre d'aide">
            <Link to={props.helpHref} className={`${css.iconButton} ${css.help}`} aria-label="Centre d'aide">
              <Icone icon="help" size={20} />
              <span data-icon-label>Aide</span>
            </Link>
          </Named>
          <div className={css.anchor}>
            <Named name="Notifications" keys="Maj N">
              <button
                type="button"
                className={css.iconButton}
                aria-expanded={panel === 'notif'}
                aria-label={`Notifications, ${unread} non lues`}
                onClick={toggle('notif')}
              >
                {/* Two words in the text of the button, in this order: « Notifications 4 », found as such at the start of its
                  name (WCAG 2.5.3; axe glues « Notifications4 », and read « 4Notifications » with the count first). The word
                  comes first in the text, and is drawn after the bell by `order`. */}
                <span data-icon-label className={css.bellLabel}>
                  Notifications
                </span>{' '}
                {/* The count of the unread on the bell (17/12/2026), hidden at 0, « 99+ » beyond. */}
                <span className={css.indicator}>
                  <Icone icon="bell" size={20} />
                  {unread > 0 && <span className={css.unread}>{unread > 99 ? '99+' : unread}</span>}
                </span>
              </button>
            </Named>
            {panel === 'notif' && (
              <section aria-label="Notifications" className={css.panel} data-width="notif">
                <div className={css.notifHead}>
                  <span className={css.strong}>Notifications</span>
                  {unread > 0 && <Bouton variant="link" size="sm" label="Tout marquer comme lu" onPress={notifications.onReadAll} />}
                </div>
                <div role="group" aria-label="Filtrer" className={css.notifTabs}>
                  <button type="button" aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>
                    Toutes
                  </button>
                  <button type="button" aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>
                    Non lues ({unread})
                  </button>
                </div>
                {shown.length === 0 && (
                  <p className={css.noNotif}>
                    <Icone icon="bell" size={20} />
                    {onlyUnread ? 'Aucune notification non lue' : 'Aucune notification'}
                  </p>
                )}
                <ul className={css.notifs}>
                  {shown.map((item) => (
                    <li key={item.id}>
                      <Link
                        to={item.href}
                        className={css.notif}
                        data-unread={item.unread || undefined}
                        onClick={() => {
                          notifications.onRead(item.id);
                          close();
                        }}
                      >
                        <span aria-hidden className={`${tones.tone} ${css.mark}`} data-tone={item.tone}>
                          <Icone icon={item.icon} size={16} />
                        </span>
                        <span className={css.grow}>
                          <span className={css.notifText}>{item.text}</span>
                          <span className={css.hint}>{item.meta}</span>
                        </span>
                        {item.unread && (
                          <span className={css.notifDot}>
                            <span className={css.hidden}>Non lue</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className={css.notifFoot}>
                  <Link to={notifications.href} onClick={close}>
                    Toutes les notifications
                  </Link>
                  <Link to={notifications.preferencesHref} onClick={close}>
                    Préférences
                  </Link>
                </div>
              </section>
            )}
          </div>
          <div className={css.anchor}>
            <button
              ref={accountButton}
              type="button"
              className={css.account}
              aria-haspopup="true"
              aria-expanded={panel === 'account'}
              aria-label={`Compte de ${fullName(account.name)}, statut ${PRESENCE[presence.value][0]}`}
              title={`Mon compte · ${fullName(account.name)}`}
              onClick={toggle('account')}
            >
              <span className={css.indicator}>
                <span aria-hidden className={css.initials} data-initials={initials} />
                <span aria-hidden className={css.dot} style={{ background: TOPBAR_DOT[presence.value] }} />
              </span>
              {/* The name on a wide screen (20/12/2026): whose session this is, at a glance on a shared computer. */}
              <span className={css.accountName}>{fullName(account.name)}</span>
              <span className={css.chevron}>
                <Icone icon="chevron-down" size={14} />
              </span>
            </button>
            {panel === 'account' && (
              <section ref={accountPanel} aria-label="Compte" className={css.panel} data-width="account" onKeyDown={moveInAccount}>
                {/* « Voir mon profil », a button at the top right of the identity (14/12/2026): the profile, where the name is changed. */}
                <div className={css.identity}>
                  <span className={css.indicator}>
                    <span aria-hidden className={css.initials} data-size="lg" data-initials={initials} />
                    <span aria-hidden className={css.dot} style={{ background: TOPBAR_DOT[presence.value] }} />
                  </span>
                  <span className={css.grow}>
                    <span className={css.strong}>{fullName(account.name)}</span>
                    <span className={css.hint} data-ellipsis title={emailText(account.email)}>
                      {emailText(account.email)}
                    </span>
                    <Badge label={account.roleLabel} tone="marine" layout={{ alignSelf: 'flex-start', marginTop: 'var(--sp-1h)' }} />
                  </span>
                  <Bouton variant="secondary" size="sm" label="Voir mon profil" href={props.accountLinks[0]?.href ?? '/compte'} onPress={close} />
                </div>
                {/* The status of 3CX is that of a telephone extension: without one, it says nothing. */}
                {account.extension && (
                  <div className={css.section}>
                    <span className={css.panelTitle}>Statut 3CX · poste {account.extension}</span>
                    {/* Three choices side by side, the hint of the chosen one under them (14/12/2026, « Améliorer le menu de
                        l'avatar »): the menu stays open, as for the theme. */}
                    <div role="radiogroup" aria-label="Statut téléphonique" className={css.themes}>
                      {(Object.keys(PRESENCE) as (keyof typeof PRESENCE)[]).map((value) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={presence.value === value}
                          aria-describedby={presence.value === value ? 'statut-3cx-detail' : undefined}
                          onClick={() => presence.onChange(value)}
                        >
                          <span aria-hidden className={css.presence} data-value={value} />
                          {PRESENCE[value][0]}
                        </button>
                      ))}
                    </div>
                    <span id="statut-3cx-detail" className={`${css.hint} ${css.detail}`}>
                      {PRESENCE[presence.value][1]}
                    </span>
                  </div>
                )}
                {/* The first link is « Voir mon profil » above: not twice. */}
                {props.accountLinks.length > 1 && (
                  <nav aria-label="Mon compte" className={css.section}>
                    {props.accountLinks.slice(1).map((link) => (
                      <Link key={link.label} to={link.href} className={css.entry} onClick={close}>
                        <Icone icon={link.icon} size={16} color="var(--text-3)" />
                        <span className={css.grow}>{link.label}</span>
                        {link.hint && <span className={css.hint}>{link.hint}</span>}
                      </Link>
                    ))}
                  </nav>
                )}
                <div className={css.section}>
                  <span className={css.panelTitle}>Affichage</span>
                  <button
                    type="button"
                    className={css.entry}
                    aria-pressed={display.value.display.lowVision}
                    onClick={() => display.onChange(toggledLowVision(display.value))}
                  >
                    <Icone icon="eye" size={18} color="var(--text-3)" />
                    <span className={css.grow}>
                      <span>Mode malvoyant</span>
                      <span className={css.hint}>
                        {display.value.display.lowVision ? 'Activé : un clic revient à l’affichage standard' : 'Contraste renforcé, police très lisible'}
                      </span>
                    </span>
                    {display.value.display.lowVision && <Icone icon="check" size={16} stroke={2.5} color="var(--marine-text)" />}
                  </button>
                  <div role="radiogroup" aria-label="Thème" className={css.themes}>
                    {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((theme) => (
                      <button
                        key={theme}
                        type="button"
                        role="radio"
                        aria-checked={display.value.theme === theme}
                        onClick={() => display.onChange({ ...display.value, theme })}
                      >
                        <Icone icon={THEMES[theme][1]} size={14} />
                        {THEMES[theme][0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={css.section}>
                  <button
                    type="button"
                    className={css.entry}
                    onClick={() => {
                      close();
                      setKeys(true);
                    }}
                  >
                    <Icone icon="keyboard" size={18} color="var(--text-3)" />
                    <span className={css.grow}>Raccourcis clavier</span>
                    <kbd className={css.kbd}>?</kbd>
                  </button>
                </div>
                {/* The session last: « Verrouiller » keeps it, « Se déconnecter » ends it (14/12/2026). */}
                <div className={css.section}>
                  {(props.onLock || props.lockHref) && (
                    <>
                      {props.onLock ? (
                        <button
                          type="button"
                          className={css.entry}
                          onClick={() => {
                            close();
                            props.onLock?.();
                          }}
                        >
                          <Icone icon="lock" size={18} color="var(--text-3)" />
                          <span className={css.grow}>
                            <span>Verrouiller</span>
                            <span className={css.hint}>Votre code à 4 chiffres rouvre l’espace</span>
                          </span>
                        </button>
                      ) : (
                        <Link to={props.lockHref ?? '/compte'} className={css.entry} onClick={close}>
                          <Icone icon="lock" size={18} color="var(--text-3)" />
                          <span className={css.grow}>
                            <span>Verrouiller</span>
                            <span className={css.hint}>Choisir d’abord un code à 4 chiffres</span>
                          </span>
                        </Link>
                      )}
                    </>
                  )}
                  <button type="button" className={css.entry} data-danger onClick={props.onLogout}>
                    <Icone icon="logout" size={18} />
                    Se déconnecter
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      </header>
      {props.delegation && (
        <div role="status" className={css.delegation}>
          <Icone icon="users" size={16} />
          <strong>Pour le compte du Directeur</strong>
          <span>
            {fullName(props.delegation.directorName)} · délégation {props.delegation.kinds}. Vos deux noms sont notés dans l’historique.
          </span>
        </div>
      )}
      {props.offline && (
        <div role="status" className={css.offline}>
          <strong>Connexion perdue.</strong>
          <span>
            Vos saisies sont gardées sur cet ordinateur et seront envoyées dès le retour du réseau. Les appels 3CX restent possibles depuis le téléphone.
          </span>
          <Bouton label="Réessayer" icon="refresh" variant="secondary" size="xs" onPress={props.onRetry} layout={{ marginLeft: 'auto' }} />
        </div>
      )}

      <PaletteRecherche opened={paletteOpen} onClose={closePalette} {...search} />
      {keys && <KeysDialog groups={props.keyGroups} onClose={() => setKeys(false)} />}
    </div>
  );
}

/** The name of an icon button under it, with its keys (20/12/2026); its `aria-label` already says it to screen readers. */
function Named({ name, keys, children }: { name: string; keys?: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side="bottom">
          {name}
          {keys && <span className={css.tipKeys}>{keys}</span>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function KeysDialog({ groups, onClose }: { groups: TopbarProps['keyGroups']; onClose: () => void }) {
  return (
    <Dialog label="Raccourcis clavier" onClose={onClose} wide>
      <div className={css.keysHead}>
        <div>
          <h2 className={css.dialogTitle}>Raccourcis clavier</h2>
          <span className={css.hint}>Inactifs pendant la saisie dans un champ</span>
        </div>
        <Bouton label="Fermer" icon="x" iconOnly variant="ghost" size="sm" onPress={onClose} />
      </div>
      <div className={css.keys}>
        {groups.map((group) => (
          <section key={group.label}>
            <h3>{group.label}</h3>
            {group.items.map((item) => (
              <div key={item.label} className={css.keyRow}>
                <span>{item.label}</span>
                <span className={css.keyCaps}>
                  {item.keys.map((key) => (
                    <kbd key={key} className={css.kbd}>
                      {key}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  );
}

function Dialog({
  label,
  role = 'dialog',
  wide,
  onClose,
  children,
}: {
  label: string;
  role?: 'dialog' | 'alertdialog';
  wide?: boolean;
  onClose?: () => void;
  children: ReactNode;
}) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => void setTimeout(() => opener?.focus?.(), 0), [opener]);
  return (
    <Portal.Root>
      <div
        role="presentation"
        data-modal-open="true"
        className={css.overlay}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose?.();
        }}
      >
        <PiegeFocus>
          <div
            role={role}
            aria-modal="true"
            aria-label={label}
            tabIndex={-1}
            className={css.dialog}
            data-wide={wide || undefined}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && onClose) {
                event.stopPropagation();
                onClose();
              }
            }}
          >
            {children}
          </div>
        </PiegeFocus>
      </div>
    </Portal.Root>
  );
}

/** Warning shown after 28 minutes without activity; logout at 30 minutes. */
/** `locks`: a code of the lock screen is chosen, and the espace is locked instead of signed out (12/12/2026). */
export function SessionExpiry({
  secondsLeft,
  onStay,
  onLogout,
  locks = false,
}: {
  secondsLeft: number;
  onStay: () => void;
  onLogout: () => void;
  locks?: boolean;
}) {
  const left = `${Math.floor(secondsLeft / 60)} min ${String(secondsLeft % 60).padStart(2, '0')} s`;
  const title = locks ? 'Votre session va être verrouillée' : 'Votre session va expirer';
  return (
    <Dialog label={title} role="alertdialog">
      <div className={css.expiry}>
        <h2 className={css.dialogTitle}>{title}</h2>
        {locks ? (
          <p>
            Sans activité, l’espace sera verrouillé dans <strong>{left}</strong>. Votre code de verrouillage à 4 chiffres le rouvrira.
          </p>
        ) : (
          <p>
            Sans activité, vous serez déconnecté dans <strong>{left}</strong>. Les fiches en cours de saisie sont conservées en brouillon.
          </p>
        )}
        <div className={css.expiryActions}>
          <Bouton variant="secondary" size="lg" label="Se déconnecter" onPress={onLogout} />
          <Bouton size="lg" label="Rester connecté" autoFocus onPress={onStay} />
        </div>
      </div>
    </Dialog>
  );
}
