import { directs, settingsHub } from '@legarec/contracts';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { matches } from '../../lib/text';
import { FormPage } from '../../ui/FormPage';
import { ICONS, type IconName } from '../../ui/icons';
import { Badge, Button, Card, css, Empty, Failure, Loading, Notice, Row, SearchField, Txt } from '../../ui/kit';
import { Disc } from '../../ui/tiles';
import { ForDirector } from '../ForDirector';
import { toneOf } from './Fields';
import type { Scope } from './form';
import { Section } from './Section';

const TITLES = {
  firm: { title: 'Paramètres du cabinet', hub: 'Choisissez un réglage à modifier', base: '/parametres' },
  techniques: { title: 'Paramètres techniques', hub: 'Téléphonie, e-mails, services et sécurité', base: '/parametres/techniques' },
} as const;
const READ_ONLY = {
  firm: 'Lecture seule : vous consultez ces paramètres, ils sont modifiés par le Directeur ou par délégation.',
  techniques: 'Lecture seule : la configuration technique est modifiée par le Directeur ou, par délégation, par le Développeur.',
} as const;
const READ_ONLY_SECTION = {
  firm: 'Ces paramètres sont modifiés par le Directeur ou, par délégation, par le Responsable du recouvrement ou le Développeur.',
  techniques: 'La configuration technique est modifiée par le Directeur ou, par délégation, par le Développeur.',
} as const;
/** The icons of the web portal that have another name here. */
const OTHERS: Record<string, IconName> = { image: 'palette', route: 'list', sms: 'message', invoice: 'wallet', box: 'archive' };
const iconOf = (name: string): IconName => (Object.hasOwn(ICONS, name) ? (name as IconName) : (OTHERS[name] ?? 'settings'));

const Denied = () => (
  <Empty
    icon="lock"
    title="Réservé au rôle Développeur"
    text="La configuration technique (3CX, e-mails, boîtes OVH, API, secrets, sécurité et journaux) n’est accessible qu’au Développeur et au Directeur."
  >
    <Button look="secondary" label="Retour aux paramètres du cabinet" onPress={() => router.replace('/parametres' as Href)} />
  </Empty>
);

/** The sections of Paramètres du cabinet, or of Paramètres techniques, by group. */
export function Hub({ scope }: { scope: Scope }) {
  const user = useUser();
  const denied = scope === 'techniques' && !directs(user.role);
  const { data, error, isRefetching, refetch } = useApi(settingsHub, `/settings/${scope}`, { enabled: !denied });
  const [query, setQuery] = useState('');
  if (denied) return <Denied />;
  const { title, hub, base } = TITLES[scope];
  const hits = (data?.groups ?? [])
    .map(({ label, tiles }) => ({ label, tiles: tiles.filter((tile) => matches(query, `${tile.title} ${tile.description} ${label}`)) }))
    .filter(({ tiles }) => tiles.length > 0);
  return (
    <FormPage refreshing={isRefetching} onRefresh={() => void refetch()}>
      {scope === 'firm' && <ForDirector />}
      <View>
        <Txt kind="title">{title}</Txt>
        <Txt kind="small">{hub}</Txt>
      </View>
      <SearchField value={query} onChange={setQuery} placeholder="Rechercher : SMS, mot de passe, logo…" />
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {!data.canEdit && <Notice tone="neutral" text={READ_ONLY[scope]} />}
          {hits.length === 0 && (
            <Empty title="Aucun résultat" text="Aucun paramètre ne correspond à cette recherche." icon="search">
              <Button look="secondary" label="Effacer la recherche" onPress={() => setQuery('')} />
            </Empty>
          )}
          {hits.map((group) => (
            <Card key={group.label} title={group.label}>
              <View>
                {group.tiles.map((tile, index) => (
                  <Row
                    key={tile.id}
                    last={index === group.tiles.length - 1}
                    label={[tile.title, tile.description, tile.status].filter(Boolean).join(', ')}
                    onPress={() => open(`${base}/${tile.id}`)}
                  >
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <Disc icon={iconOf(tile.icon)} />
                      <View style={[css.grow, { gap: 4 }]}>
                        <Txt kind="strong">{tile.title}</Txt>
                        <Txt kind="small">{tile.description}</Txt>
                        {!!tile.status && <Badge label={tile.status} tone={toneOf(tile.statusTone)} />}
                      </View>
                    </View>
                  </Row>
                ))}
              </View>
            </Card>
          ))}
          {scope === 'firm' && directs(user.role) && (
            <Button look="secondary" icon="sliders" label="Paramètres techniques" onPress={() => open('/parametres/techniques')} />
          )}
        </>
      )}
    </FormPage>
  );
}

/** One section, by its name in the address: what the hub does not list for this person is not found. */
export function SectionPage({ scope, id }: { scope: Scope; id: string }) {
  const user = useUser();
  const denied = scope === 'techniques' && !directs(user.role);
  const { data, error, refetch } = useApi(settingsHub, `/settings/${scope}`, { enabled: !denied });
  if (denied) return <Denied />;
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const tile = data.groups.flatMap((group) => group.tiles).find((item) => item.id === id);
  if (!tile)
    return (
      <Empty title="Paramètre introuvable" text="Ce paramètre n’existe pas ou ne vous est pas accessible." icon="settings">
        <Button look="secondary" label="Tous les paramètres" onPress={() => router.replace(TITLES[scope].base as Href)} />
      </Empty>
    );
  // « Comptes utilisateurs » says its own rights, and « Rôles et permissions » has nothing to change.
  const readOnly = !data.canEdit && id !== 'users' && !(scope === 'firm' && id === 'roles') ? READ_ONLY_SECTION[scope] : undefined;
  return <Section scope={scope} id={id} title={tile.title} description={tile.description} readOnly={readOnly} />;
}
