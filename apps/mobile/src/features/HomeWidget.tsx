import { dashboard } from '@legarec/contracts';
import { useEffect } from 'react';
import { useApi, useShell } from '../lib/data';
import { useUser } from '../lib/session';
import { addWidget, canAddWidget, showWidget } from '../lib/widget';
import { useToast } from '../ui/feedback';
import { Button, Card, Txt } from '../ui/kit';

/** Gives the widget of the home screen what the application has just read. It asks the server nothing of its own. */
export function WidgetFeed() {
  const shell = useShell();
  // Read by the home page, which is under every other one.
  const { data } = useApi(dashboard, '/dashboard', { enabled: false });
  const reminders = shell.data?.counts.remindersToday;
  const deposits = data?.depositsWaiting;
  const readAt = shell.dataUpdatedAt;
  useEffect(() => {
    if (reminders !== undefined && deposits !== undefined) showWidget(reminders, deposits);
  }, [reminders, deposits, readAt]);
  return null;
}

/** « Mon compte » › Préférences. The phone asks where to put it. */
export function HomeWidgetCard() {
  const toast = useToast();
  const { role } = useUser();
  const what = role === 'CLAIMS_OFFICER' ? 'les relances du jour' : 'les relances du jour et les dépôts à valider';
  const add = () => {
    if (!addWidget()) toast({ tone: 'danger', message: 'Ce téléphone n’a pas pu ajouter le widget. Touchez longuement l’écran d’accueil, puis Widgets.' });
  };
  return (
    <Card title="Widget de l’écran d’accueil">
      <Txt color="text-2">
        Il montre {what}, sans nom ni montant. Toute personne qui voit votre téléphone peut lire ces chiffres. Ils datent de la dernière lecture par
        l’application, dont l’heure est indiquée.
      </Txt>
      {canAddWidget() ? (
        <Button look="secondary" icon="plus" label="Ajouter le widget" onPress={add} />
      ) : (
        <Txt color="text-2">Pour l’ajouter, touchez longuement l’écran d’accueil, puis Widgets et Legarec.</Txt>
      )}
    </Card>
  );
}
