import { claimDeadlineText, formatDate, insolvencyHeadline, todayInParis, type CaseDetail } from '@legarec/contracts';
import { openExternal } from '@legarec/platform';
import { Alerte, Bouton, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

type Insolvency = NonNullable<CaseDetail['insolvency']>;

/**
 * Watch of the BODACC (07/12/2026): the collective procedure of the debtor, at the top of the case. Nothing asks the debtor
 * for a payment while it holds; the manager, or the Director on a case of their own, lifts it with a reason (« Confirm »).
 * The API asks the rights again and refuses when a notice came since the page was shown.
 */
export function InsolvencyAlert({ caseId, insolvency, today = todayInParis() }: { caseId: string; insolvency: Insolvency; today?: string }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const headline = insolvencyHeadline(insolvency);
  const published = formatDate(insolvency.publishedOn);
  // « … : déclarer la créance avant le 20/01/2027 », or that the two months are over; nothing after another notice.
  const deadline = claimDeadlineText(insolvency.claimDeadline, today);
  const lift = () =>
    confirm({
      tone: 'danger',
      title: 'Lever la suspension ?',
      body: 'Les relances, courriers, SMS et liens de paiement pourront de nouveau partir sur ce dossier, et le débiteur revenir dans la file d’appels, malgré la procédure collective. Un nouvel avis publié au BODACC suspendra de nouveau le dossier.',
      confirmLabel: 'Lever la suspension',
      details: [
        { k: 'Avis', v: headline },
        { k: 'Publication', v: `BODACC du ${published}` },
        ...(insolvency.court ? [{ k: 'Tribunal', v: insolvency.court }] : []),
        { k: 'Avis levés', v: String(insolvency.count) },
      ],
      reasonLabel: 'Motif',
      reasonPlaceholder: 'Par exemple : accord écrit du mandataire judiciaire',
      reasonHelp: 'Obligatoire, 10 caractères au moins · conservé dans l’historique du dossier',
      reasonMinLength: 10,
      onConfirm: async (reason) => {
        try {
          await change(`/cases/${caseId}/insolvency-lift`, { body: { notice: insolvency.notice, count: insolvency.count, reason } });
          toast({ message: 'Suspension levée : les envois du dossier reprennent selon les règles habituelles.' });
        } catch (error) {
          // A notice came, or someone lifted it, since the page was shown: the case is read again, nothing was lifted.
          if (error instanceof ApiError && error.status === 409) {
            toast({ tone: 'danger', message: 'Rien n’a été levé : le dossier a changé depuis son affichage. Relisez l’alerte avant de recommencer.' });
            return;
          }
          throw error;
        }
      },
    });
  return (
    <Alerte tone="danger" title="Le débiteur fait l’objet d’une procédure collective">
      <span>
        {headline} (BODACC du {published}){deadline ? ` : ${deadline}` : ''}.
      </span>
      <span className={layout.muted}>
        Relances, courriers, SMS et liens de paiement sont suspendus, et le débiteur n’est plus proposé dans la file d’appels.
        {insolvency.court ? ` ${insolvency.court}.` : ''}
        {insolvency.count > 1 ? ` ${insolvency.count} avis publiés au BODACC concernent ce dossier.` : ''}
      </span>
      <span className={layout.inline}>
        <Bouton variant="link" size="sm" iconRight="external" label="Voir l’avis au BODACC" onPress={() => openExternal(insolvency.url)} />
        {insolvency.canLift && <Bouton variant="secondary" size="sm" label="Lever la suspension" onPress={lift} />}
      </span>
    </Alerte>
  );
}
