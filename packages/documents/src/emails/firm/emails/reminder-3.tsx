import { has } from '../components';
import { CabinetContact, previewCabinet, RecoveryEmail, type RecoveryData } from '../components/recovery-email';
import { colors } from '../theme';

/** Relance niveau 3 (urgente, dernier avis). Destinataire : débiteur. Les réponses sont attendues (reply-to : cabinet.email). */
export type Reminder3Props = RecoveryData;

export const subject = (_p: Reminder3Props) => 'Dernier avis avant procédure judiciaire';

export default function Reminder3(props: Reminder3Props) {
  const { cabinet, debiteur, dossier, creance } = props;
  const limite = props.date?.limite;
  const deadline = has(limite) ? `avant le ${limite}` : 'sous 48 heures';
  return (
    <RecoveryEmail
      data={props}
      subject={subject(props)}
      preview={`Dernier avis : sans règlement ${deadline}, le dossier ${dossier.reference} sera transmis au tribunal.`}
      barColor={colors.red}
      accent="red"
      badge="DERNIER AVIS AVANT PROCÉDURE JUDICIAIRE"
      badgeColor={colors.red}
      title={`Sans règlement ${deadline}, votre dossier sera transmis au tribunal`}
      intro={
        <>
          Malgré nos précédentes relances, restées sans effet, <strong>{debiteur.raison_sociale}</strong> reste redevable de la
          somme de <strong>{creance.total}</strong>. Cette créance est certaine, liquide et exigible. Le présent message constitue
          notre <strong>dernier avis</strong> avant l'engagement d'une procédure judiciaire.
        </>
      }
      detailLabel="DÉTAIL DE LA CRÉANCE"
      amountLabel="Montant restant dû"
      summary
      calloutTitle={`Délai impératif : règlement ${deadline}`}
      calloutBody={
        <>
          Passé ce délai, sans règlement ni prise de contact de votre part, nous déposerons <strong>sans autre avis</strong> une
          requête en injonction de payer devant la juridiction compétente. Une fois l'ordonnance rendue exécutoire, son exécution
          forcée sera confiée à un commissaire de justice : <strong>saisie sur vos comptes bancaires</strong> ou saisie de vos
          biens, les frais d'exécution étant à la charge du débiteur. Les pénalités de retard continuent de courir jusqu'au
          paiement complet. <strong>Aucun nouveau délai ne sera accordé.</strong>
        </>
      }
      contact={
        <>
          Si un règlement partiel immédiat accompagné d'une proposition d'échéancier nous parvient dans le délai, nous suspendrons
          la procédure. Contactez-nous sans attendre au <CabinetContact cabinet={cabinet} />.
        </>
      }
      alreadyPaid="Vous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier."
      team="Le service contentieux"
    />
  );
}

Reminder3.PreviewProps = {
  cabinet: previewCabinet,
  debiteur: { raison_sociale: 'KAREGEST', contact: 'MADAME ANNA TAPEK' },
  creancier: { nom: 'OMNES EDUCATION' },
  dossier: { reference: '533 591 210 00026' },
  date: { limite: '25/11/2026' },
  creance: {
    principal: '10 000,00 €',
    interets: '1 405,48 €',
    indemnites: '40,00 €',
    total: '11 445,48 €',
    factures: [{ facture: { numero: '9222504195', date: '02/12/2025', echeance: '02/01/2026', montant: '10 000,00 €' } }],
  },
  paiement: { iban: 'FR76 1460 7000 2071 3215 1266 527', lien: 'https://paiement.legarec.fr/payer/EXEMPLE' },
} satisfies Reminder3Props;
