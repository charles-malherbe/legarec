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

const TITLES = {
  firm: {
    title: 'Paramètres du cabinet',
    hub: 'Choisissez un réglage à modifier',
  },
  techniques: {
    title: 'Paramètres techniques',
    hub: 'Téléphonie, e-mails, services et sécurité',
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
  const header = TITLES[scope];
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
        title={section ? (current?.title ?? header.title) : header.title}
        description={section ? (current?.description ?? (data ? header.hub : ' ')) : header.hub}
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
          {!compact && (
            <div className={css.search}>
              <Champ
                type="search"
                label="Rechercher un paramètre"
                hideLabel
                placeholder="Rechercher : SMS, mot de passe, logo…"
                value={query}
                onChange={setQuery}
              />
            </div>
          )}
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
              <SectionBody key={`${scope}/${section}`} scope={scope} id={section} label={current.title} />
            </>
          )}
        </>
      )}
    </>
  );
  if (!compact || !data) return page;
  const other =
    scope === 'techniques'
      ? { label: 'Paramètres du cabinet', icon: 'building' as const, href: '/parametres' }
      : { label: 'Paramètres techniques', icon: 'code' as const, href: '/parametres/techniques' };
  return (
    <VoletSections
      label={header.title}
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
        ...(scope === 'techniques' || directs(user.role) ? [{ items: [other] }] : []),
      ]}
    >
      {page}
    </VoletSections>
  );
}
