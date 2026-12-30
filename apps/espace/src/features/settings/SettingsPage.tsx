import { settingsHub, directs } from '@legarec/contracts';
import {
  AffichageCompact,
  Carte,
  Alerte,
  Bouton,
  Champ,
  EtatListe,
  FiltreActif,
  Onglets,
  PageHeader,
  Tuile,
  useRechercheDePage,
  VoletSections,
  type ChiffresClesProps,
  type IconName,
} from '@legarec/ui';
import { use, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useApi } from '../../app/data';
import { pending, SOON } from '../../app/features';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import css from './Settings.module.css';
import { SectionBody } from './SectionBody';
import { SectionFigures } from './sectionFigures';

const TITLES = {
  firm: {
    title: 'Paramètres du cabinet',
    hub: 'Choisissez un réglage à modifier',
    // In the desktop application, each family says what it is for, in the same words as the other (28/12/2026).
    window: 'L’organisation du cabinet : équipe, recouvrement, documents et finances',
  },
  techniques: {
    title: 'Paramètres techniques',
    hub: 'Téléphonie, e-mails, services et sécurité',
    window: 'Le fonctionnement de l’application : téléphonie, e-mails, services et sécurité',
  },
};
/**
 * A subject set on both sides: what the firm decides in its settings, how the service is plugged in the technical ones.
 * Each page says where the other half is, so that nobody looks for it in the wrong family (28/12/2026).
 */
const TWINS: Record<'firm' | 'techniques', Record<string, { id: string; text: string; label: string }>> = {
  firm: {
    sms: {
      id: 'smspartner',
      text: 'Ici, ce que le cabinet décide pour ses SMS : expéditeur, plages et crédits. Le mode des envois est un réglage technique.',
      label: 'SMS, côté technique',
    },
    ia: {
      id: 'assistant',
      text: 'Ici, ce que le cabinet décide pour l’assistant : fonctions activées, garde-fous, budget et journal. Le fournisseur, les modèles et les prix sont des réglages techniques.',
      label: 'Assistant IA, côté technique',
    },
  },
  techniques: {
    smspartner: {
      id: 'sms',
      text: 'Ici, le mode des envois. L’expéditeur, les plages et les crédits se règlent dans les paramètres du cabinet.',
      label: 'SMS, côté cabinet',
    },
    assistant: {
      id: 'ia',
      text: 'Ici, le fournisseur, les modèles et les prix. Les fonctions activées, les garde-fous, le budget et le journal se règlent dans les paramètres du cabinet.',
      label: 'Assistant IA, côté cabinet',
    },
  },
};

export function SettingsPage({ scope = 'firm' }: { scope?: 'firm' | 'techniques' }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const { section } = useParams();
  const base = scope === 'firm' ? '/parametres' : '/parametres/techniques';
  const denied = scope === 'techniques' && !directs(user.role);
  const { data, error, refetch } = useApi(settingsHub, `/settings/${scope}`, { enabled: !denied });
  const [query, setQuery] = useState('');
  const compact = use(AffichageCompact);
  // In the desktop application, the sections are looked for from the search of the title bar (28/12/2026).
  const handed = useRechercheDePage(compact ? { label: 'Filtrer les paramètres', query, onQuery: setQuery } : null);
  // The figures of the section shown, behind « Statistiques » as on every page (30/12/2026).
  const [figures, setFigures] = useState<Pick<ChiffresClesProps, 'label' | 'stats'> | null>(null);
  const header = TITLES[scope];
  /** Both families can be opened: the Director and the Developer. */
  const both = scope === 'techniques' || directs(user.role);
  const twin = section ? TWINS[scope][section] : undefined;
  if (denied)
    return (
      <>
        <PageHeader title={header.title} description={header.hub} />
        <section role="alert" className={layout.card}>
          <EtatListe
            kind="error"
            title="Réservé au rôle Développeur"
            text="La configuration technique (3CX, e-mails, boîtes OVH, API, secrets, sécurité et journaux) n’est accessible qu’au Développeur et au Directeur."
            actionLabel="Retour aux paramètres du cabinet"
            onAction={() => void navigate('/parametres')}
          />
        </section>
      </>
    );
  const groups = data?.groups ?? [];
  // The section of a part not ready stays, greyed with « Bientôt », and says what it waits for (DECISIONS.md, 28/11/2026).
  const waiting = section ? pending(`${base}/${section}`) : undefined;
  const group = groups.find((item) => item.tiles.some((tile) => tile.id === section));
  const current = group?.tiles.find((tile) => tile.id === section);
  const hits = groups
    .map((item) => ({ ...item, tiles: item.tiles.filter((tile) => matches(query, tile.title, tile.description, item.label)) }))
    .filter((item) => item.tiles.length > 0);
  const page = (
    <>
      {section && !compact && (
        <Bouton label={`Tous les ${header.title.toLowerCase()}`} icon="arrow-left" variant="link" size="sm" href={base} layout={{ alignSelf: 'flex-start' }} />
      )}
      <PageHeader
        // Another section opens with its figures put away.
        key={`${scope}/${section ?? ''}`}
        stats={figures?.stats}
        statsLabel={figures?.label}
        title={section ? (current?.title ?? header.title) : header.title}
        description={section ? (current?.description ?? (data ? header.hub : ' ')) : compact ? header.window : header.hub}
        // In the application, the overview names its family: nothing else tells the two apart at a glance.
        titled={compact && !section}
        actions={
          // In the application, the other settings are at the foot of the column.
          compact
            ? []
            : scope === 'techniques'
              ? [{ label: 'Paramètres du cabinet', icon: 'building', size: 'sm', href: '/parametres' }]
              : user.role === 'DEVELOPER' || directs(user.role)
                ? [{ label: 'Paramètres techniques', icon: 'code', size: 'sm', href: '/parametres/techniques' }]
                : []
        }
      />
      {!data ? (
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </Carte>
      ) : !section ? (
        <div className={css.hub}>
          {!data.canEdit && (
            // Said once for the page, not on every tile (03/12/2026).
            <Alerte
              tone="neutral"
              icon="lock"
              compact
              text={
                scope === 'firm'
                  ? 'Lecture seule : vous consultez ces paramètres, ils sont modifiés par le Directeur ou par délégation.'
                  : 'Lecture seule : la configuration technique est modifiée par le Directeur ou, par délégation, par le Développeur.'
              }
            />
          )}
          {hits.length === 0 && <EtatListe kind="noresult" actionLabel="Effacer la recherche" onAction={() => setQuery('')} />}
          <div className={css.groups} style={{ '--groups': hits.length } as CSSProperties}>
            {hits.map((item) => (
              <section key={item.label} aria-label={item.label} className={css.group}>
                <h2>{item.label}</h2>
                <div className={css.tiles}>
                  {item.tiles.map((tile) => (
                    <Tuile
                      key={tile.id}
                      title={tile.title}
                      description={tile.description}
                      icon={tile.icon as IconName}
                      status={tile.status}
                      statusTone={tile.statusTone}
                      href={`${base}/${tile.id}`}
                      soon={!!pending(`${base}/${tile.id}`)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : !current || !group ? (
        <Carte padding="none">
          <EtatListe
            kind="empty"
            title="Paramètre introuvable"
            text="Ce paramètre n’existe pas ou ne vous est pas accessible."
            actionLabel="Tous les paramètres"
            onAction={() => void navigate(base)}
          />
        </Carte>
      ) : (
        <>
          {group.tiles.length > 1 && !compact && (
            <Onglets
              variant="underline"
              label={group.label}
              items={group.tiles.map((tile) => ({ label: tile.title, selected: tile.id === section, pick: () => void navigate(`${base}/${tile.id}`) }))}
            />
          )}
          {waiting ? (
            <Carte padding="none">
              <EtatListe
                kind="empty"
                title="Bientôt disponible"
                text={`${SOON[waiting].charAt(0).toUpperCase()}${SOON[waiting].slice(1)}`}
                actionLabel={`Tous les ${header.title.toLowerCase()}`}
                onAction={() => void navigate(base)}
              />
            </Carte>
          ) : (
            <>
              {/* Nothing to change on Comptes utilisateurs, which says its own rights, nor on Rôles et permissions. */}
              {!data.canEdit && section !== 'users' && !(scope === 'firm' && section === 'roles') && (
                <Alerte
                  tone="neutral"
                  icon="lock"
                  title="Lecture seule"
                  text={
                    scope === 'firm'
                      ? 'Ces paramètres sont modifiés par le Directeur ou, par délégation, par le Responsable du recouvrement ou le Développeur.'
                      : 'La configuration technique est modifiée par le Directeur ou, par délégation, par le Développeur.'
                  }
                  actionLabel="En savoir plus sur les rôles"
                  actionHref="/parametres/roles"
                />
              )}
              {compact && twin && both && (
                <Alerte
                  tone="neutral"
                  icon={scope === 'firm' ? 'code' : 'building'}
                  compact
                  text={twin.text}
                  actionLabel={twin.label}
                  actionHref={`${scope === 'firm' ? '/parametres/techniques' : '/parametres'}/${twin.id}`}
                />
              )}
              <SectionFigures value={setFigures}>
                <SectionBody key={`${scope}/${section}`} scope={scope} id={section} label={current.title} />
              </SectionFigures>
            </>
          )}
        </>
      )}
    </>
  );
  if (!compact || !data) return page;
  return (
    <VoletSections
      label={header.title}
      // Who can open both sees them as two families, side by side at the head of the column, never as one more section.
      families={
        both
          ? {
              label: 'Famille de paramètres',
              items: [
                { label: 'Cabinet', icon: 'building', href: '/parametres', current: scope === 'firm', hint: `Paramètres du cabinet. ${TITLES.firm.window}.` },
                {
                  label: 'Technique',
                  icon: 'code',
                  href: '/parametres/techniques',
                  current: scope === 'techniques',
                  hint: `Paramètres techniques. ${TITLES.techniques.window}.`,
                },
              ],
            }
          : undefined
      }
      shown={section ?? ''}
      top={
        handed ? (
          query.trim() && <FiltreActif query={query} onClear={() => setQuery('')} />
        ) : (
          <Champ type="search" label="Rechercher un paramètre" hideLabel placeholder="Rechercher…" value={query} onChange={setQuery} />
        )
      }
      groups={[
        { items: [{ label: 'Vue d’ensemble', icon: 'dashboard', href: base, current: !section }] },
        ...hits.map((item) => ({
          title: item.label,
          items: item.tiles.map((tile) => ({
            label: tile.title,
            icon: tile.icon as IconName,
            href: `${base}/${tile.id}`,
            current: tile.id === section,
            notice: tile.status && (tile.statusTone === 'warning' || tile.statusTone === 'danger') ? tile.status : undefined,
          })),
        })),
      ]}
    >
      {page}
    </VoletSections>
  );
}
