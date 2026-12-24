import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';
import * as push from '../../lib/push';
import { useUser } from '../../lib/session';
import { failureText, useToast } from '../../ui/feedback';
import { Toggle } from '../../ui/forms';
import { Button, Card, Txt } from '../../ui/kit';

const KEY = ['phone-notices'];
function usePhoneNotices() {
  const { userId } = useUser();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Read again when the person comes back from the settings of the phone.
  const { data: state } = useQuery({ queryKey: KEY, queryFn: () => push.stateFor(userId), staleTime: 0 });
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast({
        tone: 'danger',
        message: error instanceof push.NoPushError ? 'Les notifications ne sont pas encore disponibles sur ce téléphone.' : failureText(error),
      });
    } finally {
      await client.invalidateQueries({ queryKey: KEY });
      setBusy(false);
    }
  };
  return {
    state,
    busy,
    turnOn: () =>
      void run(async () => {
        if (await push.turnOn(userId)) return;
        Alert.alert('Notifications non autorisées', 'Autorisez les notifications de Legarec dans les réglages du téléphone.', [
          { text: 'Annuler', style: 'cancel' },
          { text: 'Ouvrir les réglages', onPress: () => void Linking.openSettings() },
        ]);
      }),
    turnOff: () => void run(() => push.turnOff(userId)),
    decline: () => void run(() => push.decline(userId)),
  };
}
const NEUTRAL = 'Les notifications arrivent même quand l’application est fermée, sans nom, dossier ni montant.';

/** « Mon compte » › Notifications: this phone alone. What is told, and when, follows the choices below it. */
export function PhoneNotices() {
  const { state, busy, turnOn, turnOff } = usePhoneNotices();
  return (
    <Card title="Sur ce téléphone">
      <Toggle
        label="Recevoir les notifications"
        description={NEUTRAL}
        value={state === 'ON'}
        disabled={busy || state === undefined}
        onChange={(on) => (on ? turnOn() : turnOff())}
      />
      {state === 'BLOCKED' && (
        <>
          <Txt color="text-2">Les réglages du téléphone bloquent les notifications de Legarec.</Txt>
          <Button look="secondary" icon="settings" label="Ouvrir les réglages" onPress={() => void Linking.openSettings()} />
        </>
      )}
    </Card>
  );
}
/** Proposed once, where the person reads their notifications: the application never asks by itself. */
export function PhoneNoticesOffer() {
  const { state, busy, turnOn, decline } = usePhoneNotices();
  if (state !== 'NEW') return null;
  return (
    <Card title="Être prévenu sur ce téléphone">
      <Txt color="text-2">{NEUTRAL} Vous pourrez les arrêter dans Mon compte.</Txt>
      <Button icon="bell" label="Activer les notifications" busy={busy} onPress={turnOn} />
      <Button look="link" label="Plus tard" disabled={busy} onPress={decline} />
    </Card>
  );
}
