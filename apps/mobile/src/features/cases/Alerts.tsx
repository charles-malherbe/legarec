import { claimDeadlineText, formatDate, insolvencyHeadline, todayInParis, type CaseDetail } from '@legarec/contracts';
import { Linking } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Button, Notice } from '../../ui/kit';
import type { Panel } from './Actions';
import { useResume } from './StateSheets';

/** What holds the collection of the case, above everything else. */
export function CaseAlerts({ data, open }: { data: CaseDetail; open: (panel: Panel) => void }) {
  const resume = useResume(data);
  return (
    <>
      {data.insolvency && <Insolvency caseId={data.id} insolvency={data.insolvency} />}
      {data.status === 'DISPUTE' && !data.disputeHeld && (
        <Notice tone="info" title="Facture contestée" text="Une facture contestée n’est plus réclamée ; les autres le restent." />
      )}
      {data.status === 'DISPUTE' && data.disputeHeld && (
        <>
          <Notice
            tone="warning"
            title="Créance contestée"
            text="Les relances, les rappels d’échéance et les liens de paiement sont suspendus jusqu’à la levée de la contestation."
          />
          {data.canAct && <Button look="secondary" label="Lever la contestation" onPress={() => open('dispute')} />}
        </>
      )}
      {data.status === 'ON_HOLD' && (
        <>
          <Notice
            tone="warning"
            title="Dossier suspendu à la demande du créancier"
            text="Les relances, les rappels d’échéance, les liens de paiement et les campagnes d’appels sont arrêtés jusqu’à la reprise."
          />
          {data.canAct && <Button look="secondary" label="Reprendre le recouvrement" onPress={resume} />}
        </>
      )}
      {data.status === 'UNREACHABLE' && (
        <Notice
          tone="warning"
          title="Débiteur injoignable"
          text="Aucun numéro, aucune adresse e-mail ni adresse postale valide. Ajoutez un contact ou corrigez l’adresse : le dossier retrouve aussitôt son statut."
        />
      )}
      {!data.canAct && (
        <Notice tone="info" title="Lecture seule" text="Ce dossier est suivi par un autre collaborateur. Votre consultation est notée dans l’historique." />
      )}
      {!!data.contactLimit && <Notice tone="warning" text={data.contactLimit} />}
    </>
  );
}

function Insolvency({ caseId, insolvency }: { caseId: string; insolvency: NonNullable<CaseDetail['insolvency']> }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const headline = insolvencyHeadline(insolvency);
  const deadline = claimDeadlineText(insolvency.claimDeadline, todayInParis());
  const { notice, count } = insolvency;
  const restore = () =>
    void change(`/cases/${caseId}/insolvency-restore`, { body: { count } }).catch(() =>
      toast({ message: 'L’annulation n’a pas abouti : la suspension reste levée. Rechargez le dossier.', tone: 'danger' }),
    );
  const lift = () =>
    confirm({
      tone: 'danger',
      title: 'Lever la suspension ?',
      body: 'Les relances, courriers, SMS et liens de paiement pourront de nouveau partir sur ce dossier, et le débiteur revenir dans la file d’appels, malgré la procédure collective. Un nouvel avis publié au BODACC suspendra de nouveau le dossier.',
      confirmLabel: 'Lever la suspension',
      details: [
        { k: 'Avis', v: headline },
        { k: 'Publication', v: `BODACC du ${formatDate(insolvency.publishedOn)}` },
        ...(insolvency.court ? [{ k: 'Tribunal', v: insolvency.court }] : []),
        { k: 'Avis levés', v: String(count) },
      ],
      reasonLabel: 'Motif',
      reasonPlaceholder: 'Par exemple : accord écrit du mandataire judiciaire',
      reasonHelp: 'Obligatoire, 10 caractères au moins · conservé dans l’historique du dossier',
      reasonMinLength: 10,
      onConfirm: async (reason) => {
        try {
          await change(`/cases/${caseId}/insolvency-lift`, { body: { notice, count, reason } });
        } catch (error) {
          // A notice came, or someone lifted it, since the page was shown.
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          return toast({ tone: 'danger', message: 'Rien n’a été levé : le dossier a changé depuis son affichage. Relisez l’alerte avant de recommencer.' });
        }
        toast({ message: 'Suspension levée : les envois du dossier reprennent selon les règles habituelles.', undo: restore });
      },
    });
  return (
    <>
      <Notice
        tone="danger"
        title="Le débiteur fait l’objet d’une procédure collective"
        text={[
          `${headline} (BODACC du ${formatDate(insolvency.publishedOn)})${deadline ? ` : ${deadline}` : ''}.`,
          insolvency.administrator && `Mandataire judiciaire ou liquidateur : ${insolvency.administrator}.`,
          'Relances, courriers, SMS et liens de paiement sont suspendus.',
        ]
          .filter(Boolean)
          .join(' ')}
      />
      <Button look="link" icon="external" label="Voir l’avis au BODACC" onPress={() => void Linking.openURL(insolvency.url)} />
      {insolvency.canLift && <Button look="secondary" label="Lever la suspension" onPress={lift} />}
    </>
  );
}
