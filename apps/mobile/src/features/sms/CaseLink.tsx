import { companyName, type SearchResult, type SmsThread } from '@legarec/contracts';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Card, Txt } from '../../ui/kit';
import { CaseSearch } from '../CaseSearch';

/** An answer from an unknown number is linked to a case by hand: the cases are asked to the API as one types. */
export function CaseLink({ thread }: { thread: SmsThread }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const link = (hit: SearchResult) =>
    confirm({
      title: `Rattacher ce numéro à ${companyName(hit.title)} ?`,
      body: 'Le numéro est ajouté aux coordonnées du débiteur (à vérifier) et la conversation rejoint l’historique du dossier.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Numéro', v: thread.phone },
        { k: 'Dossier', v: `${companyName(hit.title)} · ${hit.sub}` },
      ],
      onConfirm: async () => {
        await change(`/sms/${thread.id}/link`, { body: { caseId: hit.id.replace('d:', '') } });
        toast({ message: `Conversation rattachée à ${companyName(hit.title)}.` });
      },
    });
  return (
    <Card title="Rattacher à un dossier">
      <Txt kind="small">Numéro inconnu : vérifiez l’identité avant de rattacher.</Txt>
      <CaseSearch hint="Propose de rattacher le numéro à ce dossier" onPick={link} />
    </Card>
  );
}
