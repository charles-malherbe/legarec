import { companyName, membersData, personName, ROLE_LABELS, UNIQUE_ROLES, type Member } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { matches } from '../../lib/text';
import { Badge, Button, Card, Chips, css, Empty, Fact, Failure, Loading, Row, SearchField, Stats, Txt } from '../../ui/kit';
import { Page } from '../Page';
import { isOfKind, MEMBER_KINDS, MEMBER_STATUS, memberFigures, type MemberKind } from './team';

/** « Collaborateurs »: the accounts of the firm and those of the creditors; each one opens its own page. */
export function Members({ sections }: { sections: ReactNode }) {
  const { data, error, isRefetching, refetch } = useApi(membersData, '/members');
  const [kind, setKind] = useState<MemberKind>('team');
  const [query, setQuery] = useState('');
  const members = data?.members ?? [];
  const rows = members.filter((item) => isOfKind(kind, item) && matches(query, `${item.firstName} ${item.lastName} ${item.email} ${item.login ?? ''}`));
  return (
    <Page
      director
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      head={
        <View style={{ gap: 8 }}>
          {sections}
          <Chips
            label="Type de compte"
            value={kind}
            choices={MEMBER_KINDS.map((item) => ({ ...item, count: data && members.filter((member) => isOfKind(item.value, member)).length }))}
            onChange={setKind}
          />
        </View>
      }
    >
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          <Stats items={memberFigures(members)} />
          {data.canInvite && <Button icon="plus" label="Créer un compte" onPress={() => router.push('/equipe/nouveau')} />}
          <SearchField value={query} onChange={setQuery} placeholder="Collaborateur, e-mail, identifiant…" />
          <Card title="Collaborateurs">
            <Txt kind="small">Rôle unique : Responsable du recouvrement</Txt>
            {rows.length === 0 && (
              <Empty
                {...(query.trim()
                  ? { title: 'Aucun compte ne correspond', text: 'Vérifiez le nom ou l’adresse.' }
                  : { title: kind === 'pending' ? 'Aucune invitation en attente' : 'Aucun compte', text: 'Les comptes créés apparaissent ici.' })}
              />
            )}
            <View>
              {rows.map((item, index) => (
                <MemberRow key={item.id} item={item} last={index === rows.length - 1} />
              ))}
            </View>
          </Card>
        </>
      )}
    </Page>
  );
}

function MemberRow({ item, last }: { item: Member; last: boolean }) {
  const status = MEMBER_STATUS[item.status];
  const sub = item.creditor ? companyName(item.creditor) : UNIQUE_ROLES.includes(item.role) ? 'rôle unique' : '';
  return (
    <Row last={last} hint="Ouvre le compte" onPress={() => router.push({ pathname: '/equipe/[id]', params: { id: item.id } })}>
      <View style={{ gap: 4 }}>
        <View style={[css.wrap, { justifyContent: 'space-between' }]}>
          <Txt kind="strong">{personName(item.firstName, item.lastName)}</Txt>
          <Badge {...status} />
        </View>
        <Txt kind="small">{[ROLE_LABELS[item.role], sub].filter(Boolean).join(' · ')}</Txt>
        <Txt kind="small">{item.email}</Txt>
        {item.role !== 'CREDITOR' && <Fact label="Poste 3CX" value={item.extension ?? 'Standard seul'} />}
        <View style={css.wrap}>
          <Badge
            label={`2FA : ${item.twoFactor ? 'activée' : item.role === 'DEVELOPER' ? 'obligatoire' : 'non activée'}`}
            tone={item.twoFactor ? 'success' : item.role === 'DEVELOPER' ? 'danger' : 'neutral'}
          />
          {item.locked && <Badge label="Bloqué" tone="danger" />}
        </View>
      </View>
    </Row>
  );
}
