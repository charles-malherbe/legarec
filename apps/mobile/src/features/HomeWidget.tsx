import { dashboard, directs } from '@legarec/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useApi, useShell } from '../lib/data';
import { chooseAmounts, firmWords, showsAmounts } from '../lib/firmWidget';
import { useUser } from '../lib/session';
import { addWidget, canAddWidget, reserveFirmWidget, showFirmWidget, showWidget } from '../lib/widget';
import { failureText, useToast } from '../ui/feedback';
import { Toggle } from '../ui/forms';
import { Button, Card, Txt } from '../ui/kit';

const amountsOf = (userId: string) => ['widget-amounts', userId];
const useAmounts = (userId: string) => useQuery({ queryKey: amountsOf(userId), queryFn: () => showsAmounts(userId), staleTime: Infinity });

/** Gives the widgets of the home screen what the application has just read. It asks the server nothing of its own. */
export function WidgetFeed() {
  const { userId, role } = useUser();
  const shell = useShell();
  // Read by the home page, which is under every other one.
  const { data, dataUpdatedAt } = useApi(dashboard, '/dashboard', { enabled: false });
  const { data: amounts } = useAmounts(userId);
  const counts = shell.data?.counts;
  const deposits = data?.depositsWaiting;
  const readAt = shell.dataUpdatedAt;
  useEffect(() => {
    if (counts === undefined || deposits === undefined) return;
    const { remindersToday, callQueue, unreadEmails, unreadSms, litigationUrgent } = counts;
    showWidget({ reminders: remindersToday, deposits, calls: callQueue, emails: unreadEmails, sms: unreadSms, litigation: litigationUrgent });
  }, [counts, deposits, readAt]);
  const whole = directs(role);
  useEffect(() => {
    if (!whole) reserveFirmWidget();
    else if (data?.scope === 'GLOBAL' && amounts !== undefined) {
      const { words, percent } = firmWords(data, amounts);
      showFirmWidget(words, percent, dataUpdatedAt);
    }
  }, [whole, data, amounts, dataUpdatedAt]);
  return null;
}

/** The phone asks where to put it. */
function AddWidget({ label, firm }: { label: string; firm: boolean }) {
  const toast = useToast();
  const add = () => {
    if (!addWidget(firm)) toast({ tone: 'danger', message: 'Ce téléphone n’a pas pu ajouter le widget. Touchez longuement l’écran d’accueil, puis Widgets.' });
  };
  return canAddWidget() ? (
    <Button look="secondary" icon="plus" label={label} onPress={add} />
  ) : (
    <Txt color="text-2">Pour l’ajouter, touchez longuement l’écran d’accueil, puis Widgets et Legarec.</Txt>
  );
}

/** « Mon compte » › Préférences. */
export function HomeWidgetCard() {
  const { role } = useUser();
  const what = role === 'CLAIMS_OFFICER' ? 'les relances du jour' : 'les relances du jour, les dépôts à valider';
  return (
    <Card title="Widget « À traiter »">
      <Txt color="text-2">
        Il montre {what}, les appels en file, les e-mails et SMS non lus et les accords attendus au contentieux, sans nom ni montant. Toucher un chiffre ouvre
        sa page ; la loupe ouvre la recherche. Toute personne qui voit votre téléphone peut lire ces chiffres. Ils datent de la dernière lecture par
        l’application, dont l’heure est indiquée.
      </Txt>
      <AddWidget label="Ajouter le widget" firm={false} />
    </Card>
  );
}

/** The same place, for who sees the whole firm. */
export function FirmWidgetCard() {
  const { userId, role } = useUser();
  const client = useQueryClient();
  const toast = useToast();
  const { data: amounts = false } = useAmounts(userId);
  if (!directs(role)) return null;
  const choose = async (shown: boolean) => {
    try {
      await chooseAmounts(userId, shown);
      client.setQueryData(amountsOf(userId), shown);
    } catch (error) {
      toast({ tone: 'danger', message: failureText(error) });
    }
  };
  return (
    <Card title="Widget « Le cabinet »">
      <Txt color="text-2">
        Il montre le mois du cabinet, les débiteurs, les dossiers en retard de plus de 30 jours et le délai moyen de paiement. Les montants sont masqués tant
        que vous ne les demandez pas.
      </Txt>
      <Toggle
        label="Montrer les montants"
        description="Recouvré, encours et retards : toute personne qui voit votre téléphone pourra les lire."
        value={amounts}
        onChange={(shown) => void choose(shown)}
      />
      <AddWidget label="Ajouter le widget du cabinet" firm />
    </Card>
  );
}
