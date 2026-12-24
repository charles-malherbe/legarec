import { accountData, personName, ROLE_LABELS } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Activity } from '../features/account/Activity';
import { Profile } from '../features/account/Profile';
import { Security } from '../features/account/Security';
import { MediaKit } from '../features/account/MediaKit';
import { Notifications, Preferences } from '../features/account/Settings';
import { Vault } from '../features/account/Vault';
import { useApi } from '../lib/data';
import { useUser } from '../lib/session';
import { FormPage } from '../ui/FormPage';
import { Chips, Failure, Loading, Txt, type Choice } from '../ui/kit';

/** The sections of the web portal, by the names they have in its address: `/compte?onglet=securite`. */
const TABS = [
  { value: 'profil', label: 'Profil' },
  { value: 'activite', label: 'Activité' },
  { value: 'securite', label: 'Sécurité et connexion' },
  { value: 'coffre', label: 'Coffre' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'preferences', label: 'Préférences' },
  { value: 'kit-media', label: 'Kit média' },
] as const satisfies Choice<string>[];
type Tab = (typeof TABS)[number]['value'];

export default function Account() {
  const user = useUser();
  const { onglet } = useLocalSearchParams<{ onglet?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.find(({ value }) => value === onglet)?.value ?? 'profil');
  const { data, error, isRefetching, refetch } = useApi(accountData, '/account');
  return (
    <FormPage refreshing={isRefetching} onRefresh={() => void refetch()}>
      <View style={{ gap: 4 }}>
        <Txt kind="title">{personName(user.firstName, user.lastName)}</Txt>
        <Txt kind="small">{ROLE_LABELS[user.role]}</Txt>
      </View>
      <View style={{ marginHorizontal: -16 }}>
        <Chips<Tab> label="Sections du compte" value={tab} onChange={setTab} choices={[...TABS]} />
      </View>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {tab === 'profil' && <Profile data={data} />}
          {tab === 'activite' && <Activity path="/account/activity" />}
          {tab === 'securite' && <Security data={data} />}
          {tab === 'coffre' && <Vault />}
          {tab === 'notifications' && <Notifications data={data} />}
          {tab === 'preferences' && <Preferences />}
          {tab === 'kit-media' && <MediaKit />}
        </>
      )}
    </FormPage>
  );
}
