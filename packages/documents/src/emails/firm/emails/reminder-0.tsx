import { has } from '../components';
import { CabinetContact, invoiceList, plural, previewCabinet, RecoveryEmail, type RecoveryData } from '../components/recovery-email';
import { colors } from '../theme';

/**
 * Rappel avant échéance (préventif) : ton courtois, ni pénalités ni recouvrement forcé.
 * Destinataire : débiteur. Les réponses sont attendues (reply-to : cabinet.email).
 */
export type Reminder0Props = RecoveryData;

/** « avant le 05/01/2027 », ou « avant l'échéance » sans date commune aux factures. */
const before = (p: Reminder0Props) => (has(p.date?.limite) ? `avant le ${p.date.limite}` : "avant l'échéance");

export const subject = (p: Reminder0Props) => `Rappel : ${invoiceList(p.creance.factures)} à régler ${before(p)}`;

export default function Reminder0(props: Reminder0Props) {
  const { cabinet, debiteur, creance } = props;
  const limite = props.date?.limite;
  const s = plural(creance.factures);
  const list = invoiceList(creance.factures);
  return (
    <RecoveryEmail
      data={props}
      subject={subject(props)}
      preview={`${list.charAt(0).toUpperCase()}${list.slice(1)} : ${creance.total} à régler ${before(props)}.`}
      barColor={colors.teal}
      accent="teal"
      badge="RAPPEL AVANT ÉCHÉANCE"
      badgeColor={colors.teal}
      title={`${s ? 'Vos' : 'Votre'} facture${s} arrive${s ? 'nt' : ''} à échéance${has(limite) ? ` le ${limite}` : ''}`}
      intro={
        <>
          Nous vous rappelons que le règlement de la somme de <strong>{creance.total}</strong> par <strong>{debiteur.raison_sociale}</strong> est attendu
          {has(limite) ? (
            <>
              {' '}
              au plus tard le <strong>{limite}</strong>
            </>
          ) : (
            " à l'échéance"
          )}
          . Si votre paiement est déjà programmé, merci de ne pas tenir compte de ce message.
        </>
      }
      calloutTitle={has(limite) ? `Échéance : ${limite}` : "À régler à l'échéance"}
      calloutBody={
        <>
          Un règlement à la date prévue vous évite les pénalités de retard et l'indemnité forfaitaire de 40 € pour frais de recouvrement prévues par l'article
          L441-10 du Code de commerce.
        </>
      }
      contact={
        <>
          Une question sur {s ? 'ces factures' : 'cette facture'} ? Contactez-nous au <CabinetContact cabinet={cabinet} />.
        </>
      }
      totalLabel="Montant à régler"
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
      { facture: { numero: '9222600101', date: '05/12/2026', echeance: '05/01/2027', initial: '4 800,00 €', total: '4 800,00 €' } },
      { facture: { numero: '9222600154', date: '15/12/2026', echeance: '15/01/2027', initial: '2 350,00 €', total: '2 350,00 €' } },
    ],
  },
  paiement: { iban: 'FR76 1460 7000 2071 3215 1266 527', lien: 'https://paiement.legarec.fr/payer/EXEMPLE' },
} satisfies Reminder0Props;
