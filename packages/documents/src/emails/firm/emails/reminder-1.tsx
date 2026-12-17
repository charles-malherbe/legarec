import { has } from '../components';
import { CabinetContact, previewCabinet, RecoveryEmail, type RecoveryData } from '../components/recovery-email';
import { colors } from '../theme';

/** Relance niveau 1 (normale). Destinataire : débiteur. Les réponses sont attendues (reply-to : cabinet.email). */
export type Reminder1Props = RecoveryData;

export const subject = (_p: Reminder1Props) => 'Relance de paiement : facture(s) en attente de règlement';

export default function Reminder1(props: Reminder1Props) {
  const { cabinet, debiteur, dossier, creance, paiement } = props;
  const limite = props.date?.limite;
  const deadline = has(limite) ? `avant le ${limite}` : 'sous 8 jours';
  return (
    <RecoveryEmail
      data={props}
      subject={subject(props)}
      preview={`Dossier ${dossier.reference} : ${creance.total} à régler ${deadline}. Règlement ${has(paiement.lien) ? 'en ligne, ' : ''}par virement ou par chèque.`}
      barColor={colors.yellow}
      accent="navy"
      badge="RELANCE DE PAIEMENT"
      badgeColor={colors.navy}
      title="Facture(s) en attente de règlement"
      intro={
        <>
          Sauf erreur ou omission de notre part, <strong>{debiteur.raison_sociale}</strong> reste redevable de la somme de{' '}
          <strong>{creance.total}</strong>, dont le détail figure ci-dessous.
        </>
      }
      detailLabel="DÉTAIL DE LA CRÉANCE"
      amountLabel="Montant restant dû"
      summary
      calloutTitle={
        <>
          À régler <strong>{deadline}</strong>
        </>
      }
      calloutBody={
        <>
          Les pénalités de retard et les intérêts légaux continuent de courir jusqu'au paiement complet. Une indemnité forfaitaire de
          40 € pour frais de recouvrement est due par facture (article L441-10 du Code de commerce). À défaut de règlement ou de
          contact dans ce délai, nous serons contraints de poursuivre le recouvrement de cette créance, y compris par voie
          judiciaire.
        </>
      }
      contact={
        <>
          En cas de difficulté, contactez-nous au <CabinetContact cabinet={cabinet} /> afin de convenir d'un échéancier.
        </>
      }
      alreadyPaid="Vous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier."
      team="Le département recouvrement"
    />
  );
}

Reminder1.PreviewProps = {
  cabinet: previewCabinet,
  debiteur: { raison_sociale: 'KAREGEST' },
  creancier: { nom: 'OMNES EDUCATION' },
  dossier: { reference: '533 591 210 00026' },
  creance: {
    principal: '10 000,00 €',
    interets: '1 445,48 €',
    total: '11 445,48 €',
    factures: [{ facture: { numero: '9222504195', date: '02/12/2025', echeance: '02/01/2026', montant: '10 000,00 €' } }],
  },
  paiement: { iban: 'FR76 1460 7000 2071 3215 1266 527', lien: 'https://paiement.legarec.fr/payer/EXEMPLE' },
} satisfies Reminder1Props;
