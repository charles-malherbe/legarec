import { personName, ROLE_LABELS } from '@legarec/contracts';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import { VERSION } from '../../lib/api';
import { troubleOf } from '../../lib/client';
import { useAuth, useUser } from '../../lib/session';
import { Button, Card, css, Icon, Row, Txt } from '../../ui/kit';
import type { IconName } from '../../ui/icons';

/** Every colleague opens them, as in the menu of the web portal; what each one may do there depends on the case. */
const HERE: [label: string, path: Href, icon: IconName][] = [
  ['Relances', '/relances', 'calendar'],
  ['Échéanciers', '/echeanciers', 'euro'],
  ['Appels', '/appels', 'phone'],
  ['Rechercher', '/recherche', 'search'],
  ['Notifications', '/notifications', 'bell'],
];
/** Pages of the web portal that the application does not have yet (docs/application-mobile.md, « Écrans »). */
const WEB: [label: string, path: string, icon: IconName][] = [
  ['E-mails', '/e-mails', 'mail'],
  ['SMS', '/sms', 'message'],
  ['Documents', '/documents', 'file'],
  ['Contentieux', '/contentieux', 'scale'],
];
export default function Menu() {
  const user = useUser();
  const auth = useAuth();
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
    <ScrollView contentContainerStyle={css.page}>
      <Card>
        <Txt kind="heading">{personName(user.firstName, user.lastName)}</Txt>
        <Txt color="text-2">{ROLE_LABELS[user.role]}</Txt>
        <Txt kind="small">{user.email}</Txt>
      </Card>
      <Card title="Dans l’application">
        <View>
          {HERE.map(([label, path, icon], index) => (
            <Line key={label} icon={icon} label={label} last={index === HERE.length - 1} onPress={() => router.push(path)} />
          ))}
        </View>
      </Card>
      <Card title="Dans l’espace web">
        <Txt kind="small">Ces pages s’ouvrent dans le navigateur, avec leur propre connexion, en attendant d’être dans l’application.</Txt>
        <View>
          {WEB.map(([label, path, icon], index) => (
            <Line
              key={path}
              icon={icon}
              label={label}
              last={index === WEB.length - 1}
              onPress={() => void Linking.openURL(`https://espace.legarec.fr${path}`)}
            />
          ))}
        </View>
      </Card>
      {user.unlockCode && <Button look="secondary" icon="lock" label="Verrouiller" busy={busy} onPress={() => void run(auth.lock)} />}
      <Button look="secondary" icon="signOut" label="Se déconnecter" busy={busy} onPress={() => void run(auth.signOut)} />
      <Txt kind="small" style={css.center}>
        Legarec {VERSION}
      </Txt>
    </ScrollView>
  );
}

const Line = ({ icon, label, onPress, last }: { icon: IconName; label: string; onPress: () => void; last?: boolean }) => (
  <Row onPress={onPress} label={label} last={last}>
    <View style={[css.wrap, { gap: 12 }]}>
      <Icon name={icon} />
      <Txt>{label}</Txt>
    </View>
  </Row>
);
