import { has } from '../components';
import { CabinetContact, plural, previewCabinet, RecoveryEmail, type RecoveryData } from '../components/recovery-email';
import { colors } from '../theme';

/** Relance niveau 2 (importance haute). Destinataire : débiteur. Les réponses sont attendues (reply-to : cabinet.email). */
export type Reminder2Props = RecoveryData;

export const subject = (_p: Reminder2Props) => 'Deuxième rappel : dossier en voie de contentieux';

export default function Reminder2(props: Reminder2Props) {
  const { cabinet, debiteur, dossier, creance } = props;
  const s = plural(creance.factures);
  const limite = props.date?.limite;
  const deadline = has(limite) ? `avant le ${limite}` : 'sous 5 jours';
  return (
    <RecoveryEmail
      data={props}
      subject={subject(props)}
      preview={`Deuxième rappel pour le dossier ${dossier.reference} : réglez ${deadline} pour éviter le contentieux.`}
      barColor={colors.orange}
      accent="orange"
      badge="DEUXIÈME RAPPEL : DOSSIER EN VOIE DE CONTENTIEUX"
      badgeColor={colors.orange}
      title={`Facture${s} impayée${s} : dernier délai avant contentieux`}
      intro={
        <>
          Notre première relance est restée sans réponse. <strong>{debiteur.raison_sociale}</strong> reste redevable de la somme
          de <strong>{creance.total}</strong>. Le retard de paiement est constitué et le dossier est en voie de transmission à
          notre service contentieux.
        </>
      }
      calloutTitle={`Dernier délai amiable : règlement ${deadline}`}
      calloutBody={
        <>
          À défaut de règlement ou d'accord écrit sur un échéancier dans ce délai, votre dossier sera transmis à notre service
          contentieux pour le dépôt d'une requête en injonction de payer devant la juridiction compétente. Les frais de procédure
          pourront alors être mis à votre charge, en plus des pénalités de retard qui continuent de courir. Régler maintenant est
          le seul moyen d'éviter ces frais et d'arrêter le cours des pénalités de retard.
        </>
      }
      contact={
        <>
          Un échéancier reste possible si vous nous contactez avant l'expiration du délai, au <CabinetContact cabinet={cabinet} />.
          Passé ce délai, cette possibilité ne sera plus offerte.
        </>
      }
      team="Le service contentieux"
    />
  );
}

Reminder2.PreviewProps = {
  cabinet: previewCabinet,
  debiteur: { raison_sociale: 'LA FRANCAISE DES JEUX' },
  creancier: { nom: 'OMNES EDUCATION' },
  dossier: { reference: '315 065 292 00296' },
  creance: {
    total: '13 627,25 €',
    factures: [
      { facture: { numero: '9062506706', date: '27/11/2025', echeance: '27/12/2025', initial: '7 614,00 €', indemnite: '40,00 €', total: '7 654,00 €' } },
      { facture: { numero: '9062508310', date: '22/01/2026', echeance: '22/02/2026', initial: '5 933,25 €', indemnite: '40,00 €', total: '5 973,25 €' } },
    ],
  },
  paiement: { iban: 'FR76 1460 7000 2071 3215 1266 527', lien: 'https://paiement.legarec.fr/payer/EXEMPLE' },
} satisfies Reminder2Props;
