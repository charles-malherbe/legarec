import { has } from '../components';
import { CabinetContact, previewCabinet, RecoveryEmail, type RecoveryData } from '../components/recovery-email';
import { colors } from '../theme';

/** Rappel avant échéance (préventif). Destinataire : débiteur. Les réponses sont attendues (reply-to : cabinet.email). */
export type Reminder0Props = RecoveryData;

export const subject = (p: Reminder0Props) =>
  `Rappel avant échéance${has(p.date?.limite) ? ` : à régler au plus tard le ${p.date.limite}` : ''}`;

export default function Reminder0(props: Reminder0Props) {
  const { cabinet, dossier, creance, paiement } = props;
  const limite = props.date?.limite;
  return (
    <RecoveryEmail
      data={props}
      subject={subject(props)}
      preview={`Dossier ${dossier.reference} : ${creance.total} à régler${has(limite) ? ` au plus tard le ${limite}` : ''}. Règlement ${has(paiement.lien) ? 'en ligne, ' : ''}par virement ou par chèque.`}
      barColor={colors.navy}
      accent="navy"
      badge="RAPPEL AVANT ÉCHÉANCE"
      badgeColor={colors.navy}
      title="Facture(s) arrivant à échéance"
      intro={
        <>
          Sauf erreur de notre part, le règlement de <strong>{creance.total}</strong>, détaillé ci-dessous, est attendu
          {has(limite) ? (
            <>
              {' '}
              au plus tard le <strong>{limite}</strong>
            </>
          ) : (
            " à l'échéance"
          )}
          .
        </>
      }
      detailLabel="DÉTAIL DU RÈGLEMENT"
      amountLabel="Montant à régler"
      summary={false}
      calloutTitle={
        has(limite) ? (
          <>
            À régler au plus tard le <strong>{limite}</strong>
          </>
        ) : (
          "À régler à l'échéance"
        )
      }
      calloutBody={
        <>
          Nous vous remercions de prévoir ce règlement à l'échéance. À défaut de paiement à l'échéance, des pénalités de retard
          seront exigibles et une indemnité forfaitaire de 40 € pour frais de recouvrement sera due par facture (article L441-10 du
          Code de commerce).
        </>
      }
      contact={
        <>
          Pour toute question sur ce règlement ou en cas de difficulté de paiement, contactez-nous au <CabinetContact cabinet={cabinet} />.
        </>
      }
      alreadyPaid="Si vous avez déjà réglé, merci de ne pas tenir compte de ce message."
      team="Le département recouvrement"
    />
  );
}

Reminder0.PreviewProps = {
  cabinet: previewCabinet,
  debiteur: { raison_sociale: 'KAREGEST' },
  creancier: { nom: 'OMNES EDUCATION' },
  dossier: { reference: '533 591 210 00027' },
  date: { limite: '05/01/2027' },
  creance: {
    total: '7 150,00 €',
    factures: [
      { facture: { numero: '9222600101', date: '05/12/2026', echeance: '05/01/2027', montant: '4 800,00 €' } },
      { facture: { numero: '9222600154', date: '15/12/2026', echeance: '15/01/2027', montant: '2 350,00 €' } },
    ],
  },
  paiement: { iban: 'FR76 1460 7000 2071 3215 1266 527', lien: 'https://paiement.legarec.fr/payer/EXEMPLE' },
} satisfies Reminder0Props;
