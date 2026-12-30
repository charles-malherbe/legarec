import { companyName, formatDate, UNCERTAIN_SETTLE_DAYS, uncertainSendings, type UncertainSendings as Items } from '@legarec/contracts';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, css, Txt } from '../../ui/kit';
import { CaseName } from '../CaseName';
import { Even } from '../../ui/even';

type Item = Items['items'][number];
const LETTERS = { FRIENDLY: 'relance amiable', FIRM: 'relance ferme', FORMAL_NOTICE: 'mise en demeure' } as const;
const stepOf = (item: Item) =>
  item.channel === 'REGISTERED_LETTER'
    ? `Courrier recommandé, ${item.letter ? LETTERS[item.letter] : 'courrier'}`
    : item.level === null
      ? 'Rappel d’échéance'
      : `Relance par e-mail, niveau ${item.level}`;

/** What was given to Resend or MySendingBox without a clear answer: someone says whether it left. Nothing when there is none. */
export function UncertainSendings() {
  const { data } = useApi(uncertainSendings, '/sendings/uncertain');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  if (!data || data.items.length === 0) return null;
  const settle = (item: Item, sent: boolean) =>
    confirm({
      title: sent ? 'Noter cet envoi comme parti ?' : 'Noter cet envoi comme non parti ?',
      tone: sent ? 'primary' : 'danger',
      body:
        item.channel === 'REGISTERED_LETTER'
          ? sent
            ? 'À faire si MySendingBox montre le courrier comme posté. Il compte alors comme parti le jour de la demande, pour le plafond, mais ne vaut pas premier courrier.'
            : 'À faire si MySendingBox n’a aucune trace du courrier. Il ne compte plus comme parti ; un nouveau courrier pourra être demandé.'
          : sent
            ? 'À faire si Resend montre le message comme envoyé. Il compte alors comme parti le jour de la demande, pour le plafond et la relance suivante.'
            : 'À faire si Resend n’a aucune trace du message. Il ne compte plus comme parti ; une nouvelle relance pourra être demandée.',
      confirmLabel: sent ? 'Noter comme parti' : 'Noter comme non parti',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Dossier', v: item.reference },
        { k: 'Envoi', v: stepOf(item) },
        { k: 'Prestataire', v: item.channel === 'REGISTERED_LETTER' ? 'MySendingBox' : 'Resend' },
        { k: 'Demandé le', v: formatDate(item.askedAt.slice(0, 10)) },
      ],
      onConfirm: async () => {
        await change(`/sendings/${item.id}/settlement`, { method: 'PUT', body: { outcome: sent ? 'SENT' : 'NOT_SENT' } });
        toast({ message: `Envoi à ${companyName(item.debtor)} noté comme ${sent ? 'parti' : 'non parti'}.` });
      },
    });
  const many = data.items.length > 1 ? 's' : '';
  return (
    <Card title={`${data.items.length} envoi${many} incertain${many}`}>
      <Txt kind="small">
        Remis à Resend ou à MySendingBox sans réponse claire, et sans nouvelle depuis 48 heures. Vérifiez chez le prestataire, puis notez ce qui s’est passé.
        Sans décision, un e-mail est noté parti {UNCERTAIN_SETTLE_DAYS} jours après la demande.
      </Txt>
      {data.items.map((item) => (
        <Even key={item.id}>
          <CaseName
            caseId={item.caseId}
            name={item.debtor}
            text={`${item.reference} · ${stepOf(item)} · demandé le ${formatDate(item.askedAt.slice(0, 10))}`}
          />
          <View style={css.wrap}>
            <Button look="secondary" label="Partie" spoken={`Partie : ${companyName(item.debtor)}, ${stepOf(item)}`} onPress={() => settle(item, true)} />
            <Button
              look="secondary"
              label="Non partie"
              spoken={`Non partie : ${companyName(item.debtor)}, ${stepOf(item)}`}
              onPress={() => settle(item, false)}
            />
          </View>
        </Even>
      ))}
    </Card>
  );
}
