import { personName, ROLE_LABELS } from '@legarec/contracts';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { VERSION } from '../../lib/api';
import * as biometrics from '../../lib/biometrics';
import { troubleOf } from '../../lib/client';
import { useShell } from '../../lib/data';
import { beyondBar, creationsOf, menuOf } from '../../lib/menu';
import { open } from '../../lib/open';
import { useAuth, useUser } from '../../lib/session';
import { useToast } from '../../ui/feedback';
import type { IconName } from '../../ui/icons';
import { Card, css, Row, Txt } from '../../ui/kit';
import { Counter, Disc, Initials, Tiles } from '../../ui/tiles';

export default function Menu() {
  const user = useUser();
  const auth = useAuth();
  const toast = useToast();
  const shell = useShell();
  const unread = shell.data?.notifications.filter((item) => item.unread).length ?? 0;
  const groups = beyondBar(menuOf(user, shell.data?.counts));
  const creations = creationsOf(user);
  const name = personName(user.firstName, user.lastName);
  const [finger, setFinger] = useState(false);
  useEffect(() => void biometrics.enabled().then(setFinger), []);
  const stopFinger = async () => {
    await biometrics.forget();
    setFinger(false);
    toast({ message: 'L’application se déverrouille de nouveau avec le code.' });
  };
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      const { title, text } = troubleOf(error);
      Alert.alert(title, text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView
      contentContainerStyle={[css.page, { gap: 20 }]}
      refreshControl={<RefreshControl refreshing={shell.isRefetching} onRefresh={() => void shell.refetch()} />}
    >
      <Card>
        <View>
          <Row alone onPress={() => open('/compte')} label={`Mon compte, ${name}, ${ROLE_LABELS[user.role]}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Initials name={name} />
              <View style={css.grow}>
                <Txt kind="heading">{name}</Txt>
                <Txt color="text-2">{ROLE_LABELS[user.role]}</Txt>
                <Txt kind="small">{user.email}</Txt>
              </View>
            </View>
          </Row>
          <Line icon="search" label="Rechercher" onPress={() => router.push('/recherche')} />
          <Line icon="bell" label="Notifications" count={unread} countLabel="non lues" onPress={() => router.push('/notifications')} last />
        </View>
      </Card>
      {groups.map(({ title, items }) => (
        <Section key={title} title={title}>
          <Tiles items={items} />
        </Section>
      ))}
      <Section title="Créer">
        <Card style={{ paddingVertical: 4 }}>
          <View>
            {creations.map((item, index) => (
              <Line key={item.path} icon={item.icon} label={item.label} last={index === creations.length - 1} onPress={() => open(item.path)} />
            ))}
          </View>
        </Card>
      </Section>
      <Section title="Session">
        <Card style={{ paddingVertical: 4 }}>
          <View>
            {user.unlockCode && <Line icon="lock" label="Verrouiller" disabled={busy} onPress={() => void run(auth.lock)} />}
            {finger && <Line icon="finger" label="Ne plus utiliser l’empreinte ou le visage" disabled={busy} onPress={() => void run(stopFinger)} />}
            <Line icon="signOut" label="Se déconnecter" tone="danger" disabled={busy} onPress={() => void run(auth.signOut)} last />
          </View>
        </Card>
      </Section>
      <Txt kind="small" style={css.center}>
        Legarec {VERSION}
      </Txt>
    </ScrollView>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={{ gap: 10 }}>
    <Txt kind="heading">{title}</Txt>
    {children}
  </View>
);

function Line(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  count?: number;
  countLabel?: string;
  tone?: 'marine' | 'danger';
  disabled?: boolean;
  last?: boolean;
}) {
  const { icon, label, onPress, count = 0, countLabel, tone = 'marine', disabled = false, last } = props;
  return (
    <Row onPress={disabled ? () => {} : onPress} label={count ? `${label}, ${count} ${countLabel}` : label} last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Disc icon={icon} tone={tone} size={36} />
        <Txt style={css.grow}>{label}</Txt>
        {count > 0 && <Counter value={count} />}
      </View>
    </Row>
  );
}
