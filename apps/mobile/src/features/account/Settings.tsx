import { themeChoice, type AccountData, type ThemeChoice } from '@legarec/contracts';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { useAuth, useUser } from '../../lib/session';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, Empty, Fact, Txt } from '../../ui/kit';
import { open } from '../../lib/open';
import { CallsWithCard } from '../calls/CallsWith';
import { FirmWidgetCard, HomeWidgetCard } from '../HomeWidget';
import { useAct } from '../useAct';
import { PhoneNotices } from './PhoneNotices';

export function Notifications({ data }: { data: AccountData }) {
  const change = useChange();
  const { act, busy } = useAct();
  const put = (body: Partial<AccountData>) => change('/account/notifications', { method: 'PUT', body });
  const save = (body: Partial<AccountData>, before: Partial<AccountData>) =>
    void act(
      () => put(body),
      'Préférences enregistrées.',
      () => put(before),
    );
  const toggle = (id: string, key: 'inApp' | 'email') =>
    save({ notifications: data.notifications.map((item) => (item.id === id ? { ...item, [key]: !item[key] } : item)) }, { notifications: data.notifications });
  return (
    <>
      <PhoneNotices />
      <Txt color="text-2">Choisissez comment être prévenu pour chaque événement. Seuls vos créanciers sont concernés.</Txt>
      {data.notifications.length === 0 ? (
        <Card>
          <Empty title="Aucune notification de dossier" text="Votre rôle n’accède à aucun dossier." icon="bell" />
        </Card>
      ) : (
        data.notifications.map((item) => (
          <Card key={item.id} title={item.label}>
            <Txt kind="small">{item.detail}</Txt>
            <View>
              <Toggle label="Dans l’app" description={item.label} value={item.inApp} disabled={busy} onChange={() => toggle(item.id, 'inApp')} />
              <Toggle label="E-mail" description={item.label} value={item.email} disabled={busy} onChange={() => toggle(item.id, 'email')} />
            </View>
          </Card>
        ))
      )}
      <Card>
        <Toggle
          label="Résumé quotidien par e-mail, chaque jour à 8:00"
          value={data.dailySummary}
          disabled={busy}
          onChange={(dailySummary) => save({ dailySummary }, { dailySummary: data.dailySummary })}
        />
        <Toggle
          label="Ne pas déranger en dehors de 8:00–19:00"
          value={data.quietHours}
          disabled={busy}
          onChange={(quietHours) => save({ quietHours }, { quietHours: data.quietHours })}
        />
      </Card>
    </>
  );
}

const THEMES: Record<ThemeChoice, string> = { light: 'Clair', dark: 'Sombre', system: 'Système' };
/** The theme is that of the account, here as on the web portal. The other settings of the display are those of a browser. */
export function Preferences() {
  const { preferences } = useUser();
  const { savePreferences } = useAuth();
  const { act } = useAct();
  return (
    <>
      <Card title="Préférences d’affichage">
        <Select
          label="Thème"
          value={preferences.theme}
          options={themeChoice.options.map((value) => ({ value, label: THEMES[value] }))}
          onChange={(theme) =>
            void act(
              () => savePreferences({ ...preferences, theme }),
              'Préférence enregistrée.',
              () => savePreferences(preferences),
            )
          }
        />
        <View style={{ gap: 8 }}>
          <Fact label="Langue" value="Français" />
          <Fact label="Fuseau horaire" value="Europe/Paris" />
        </View>
      </Card>
      <CallsWithCard />
      <HomeWidgetCard />
      <FirmWidgetCard />
      <Card title="Affichage">
        <Txt color="text-2">
          Ici, la taille du texte, le contraste et les animations suivent les réglages d’accessibilité de votre téléphone. La densité des tableaux, le « Mode
          malvoyant » et les autres réglages de l’espace web se règlent dans l’espace web.
        </Txt>
        <Button look="secondary" icon="external" label="Ouvrir l’espace web" onPress={() => open('/compte?onglet=preferences', { onWeb: true })} />
      </Card>
    </>
  );
}
