import type { ReactNode } from 'react';
import { type Accent, colors, font, margin, padding } from '../theme';
import { Badge, Callout, DetailsTable, InfoCard, PaymentMethods, TotalRow } from './blocks';
import { RecoveryLogo } from './header';
import { Block, EmailLayout, presentation } from './layout';
import { RecoveryFooter } from './signoffs';
import { A, Eyebrow, H1, P } from './text';
import { has } from './utils';

/**
 * Données des relances : champs de fusion de recouvrement, sous la même forme qu'avec
 * la plateforme (`cabinet.*`, `debiteur.*`, `creancier.*`, `dossier.*`, `date.*`, `creance.*`, `paiement.*`).
 */
export interface RecoveryData {
  cabinet: {
    nom: string;
    /** Adresse d'envoi des chèques, après le nom (ex. 42 rue Monge, 75005 Paris). */
    adresse: string;
    telephone: string;
    /** Le même, au format international : les numéros du message s'appellent d'un clic. */
    telephone_lien: string;
    /** Adresse de réponse des relances. */
    email: string;
    siren?: string | null;
  };
  debiteur: {
    raison_sociale: string;
    /** Personne à l'attention de laquelle la relance est envoyée. */
    contact?: string | null;
  };
  creancier: { nom: string; etablissement?: string | null };
  dossier: { reference: string };
  date?: {
    /** Date limite de règlement ; à défaut, délai standard du niveau. */
    limite?: string | null;
  } | null;
  creance: {
    total: string;
    /** Une entrée par facture, avec l'objet `facture` (forme des champs de fusion). */
    factures: {
      facture: {
        numero: string;
        /** Date d'émission. */
        date: string;
        /** Date d'échéance. */
        echeance: string;
        /** Montant initial, en principal. */
        initial?: string | null;
        deja_regle?: string | null;
        penalites?: string | null;
        indemnite?: string | null;
        interets?: string | null;
        /** Ce que la relance réclame pour cette facture : la somme des factures est le total. */
        total: string;
      };
    }[];
  };
  paiement: {
    iban: string;
    /** Lien de paiement en ligne : sans lui, pas de bouton « Payer ». */
    lien?: string | null;
  };
  /**
   * Mentions légales du pied de page (ancien bloc imposé `mentions_recouvrement`).
   * Par défaut : rappel de l'article L. 111-8 du CPCE seulement.
   */
  mentions?: ReactNode;
  /** Legarec: the header from the firm's settings (`config.logo_url`), in place of the logo written in `theme.ts`. */
  header?: ReactNode;
  /** Legarec: « Moyens de paiement » with every bank detail of the settings (`FirmPaymentMethods`), in place of the one built from `cabinet` and `paiement`. */
  paymentMethods?: ReactNode;
  /** Legarec: « VOTRE ESPACE DE PAIEMENT » (debtor space, SIREN and access code) of the reminders 1 to 3, after the means of payment. */
  portal?: ReactNode;
}

interface RecoveryEmailProps {
  data: RecoveryData;
  subject: string;
  preview: string;
  /** Couleur du bandeau. */
  barColor: string;
  /** Couleur d'accent : étiquette, titre, total, encadré, bouton. */
  accent: Accent;
  badge: string;
  badgeColor: string;
  title: ReactNode;
  /** Paragraphe qui suit « Nous intervenons en qualité de mandataire… ». */
  intro: ReactNode;
  /** Libellé de la ligne de total (« Total à régler » par défaut). */
  totalLabel?: string;
  calloutTitle: ReactNode;
  calloutBody: ReactNode;
  /** Paragraphe de contact (téléphone et e-mail du cabinet). */
  contact: ReactNode;
  /** Service signataire. */
  team: string;
}

/** Structure commune du rappel avant échéance et des relances 1 à 3. */
export function RecoveryEmail(props: RecoveryEmailProps) {
  const { data, accent } = props;
  const { cabinet, debiteur, creancier, dossier, creance, paiement } = data;
  const color = colors[accent];
  return (
    <EmailLayout
      subject={props.subject}
      preview={props.preview}
      barColor={props.barColor}
      header={data.header ?? <RecoveryLogo alt={cabinet.nom} />}
      footer={
        <RecoveryFooter
          mentions={data.mentions}
          reference={dossier.reference}
          name={cabinet.nom}
          siren={cabinet.siren}
          phone={cabinet.telephone}
        />
      }
    >
      <Block top={28} bottom={4}>
        <Badge color={props.badgeColor}>{props.badge}</Badge>
        <H1 color={color}>{props.title}</H1>
        <P>Madame, Monsieur,</P>
        <P>
          Nous intervenons en qualité de mandataire de la société{' '}
          <strong>
            {creancier.nom}
            {has(creancier.etablissement) ? ` pour l'établissement ${creancier.etablissement}` : ''}
          </strong>
          .
        </P>
        <P>{props.intro}</P>
      </Block>
      <Block top={16} bottom={8}>
        <Eyebrow mt={0}>RÉFÉRENCES DU DOSSIER</Eyebrow>
        <DetailsTable
          mb={null}
          wrap
          rows={[
            { label: 'Débiteur', value: debiteur.raison_sociale },
            { label: "À l'attention de", value: debiteur.contact, show: has(debiteur.contact) },
            { label: 'Référence dossier', value: dossier.reference },
            { label: 'Créancier', value: creancier.nom },
            { label: 'Établissement', value: creancier.etablissement, show: has(creancier.etablissement) },
          ]}
        />
        <Eyebrow>DÉTAIL DE LA CRÉANCE</Eyebrow>
        {creance.factures.map(({ facture }, i) => (
          <InfoCard
            key={i}
            title={`Facture n° ${facture.numero}`}
            rows={[
              { label: "Date d'émission", value: facture.date },
              { label: "Date d'échéance", value: facture.echeance },
              { label: 'Montant initial', value: facture.initial, show: has(facture.initial) },
              { label: 'Déjà réglé', value: facture.deja_regle, show: has(facture.deja_regle) },
              { label: 'Pénalités de retard', value: facture.penalites, show: has(facture.penalites) },
              { label: 'Indemnité forfaitaire de recouvrement', value: facture.indemnite, show: has(facture.indemnite) },
              { label: 'Intérêts légaux', value: facture.interets, show: has(facture.interets) },
              { label: 'Total facture', value: facture.total, total: true },
            ]}
          />
        ))}
        <TotalRow label={props.totalLabel ?? 'Total à régler'} value={creance.total} color={color} />
      </Block>
      <Block top={24} bottom={8}>
        <Callout accent={accent} title={props.calloutTitle}>
          {props.calloutBody}
        </Callout>
      </Block>
      {has(paiement.lien) ? (
        <Block top={28} bottom={0} center>
          <table {...presentation} align="center" style={{ borderCollapse: 'collapse', ...margin(0, 'auto', 0, 'auto') }}>
            <tbody>
              <tr>
                <td align="center" bgcolor={color} style={{ borderRadius: 6, ...padding(15, 32, 15, 32), backgroundColor: color }}>
                  <a
                    href={paiement.lien}
                    target="_blank"
                    style={{
                      display: 'inline-block',
                      fontFamily: font,
                      fontSize: 17,
                      lineHeight: '20px',
                      fontWeight: 'bold',
                      color: colors.white,
                      textDecoration: 'none',
                    }}
                  >
                    Payer
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
          <p style={{ ...margin(10, 0, 0, 0), fontFamily: font, fontSize: 13, lineHeight: 1.5, color: colors.muted, textAlign: 'center' }}>
            Vous pouvez aussi régler par virement ou par chèque ci-dessous.
          </p>
        </Block>
      ) : null}
      <Block top={32} bottom={8}>
        {/* Legarec: the means of payment of the settings when given. */}
        {data.paymentMethods ?? (
          <PaymentMethods
            holder={cabinet.nom}
            iban={paiement.iban}
            reference={dossier.reference}
            payee={cabinet.nom}
            address={`${cabinet.nom}, ${cabinet.adresse}`}
          />
        )}
      </Block>
      {/* Legarec: the block of the debtor space, with the firm's blocks. */}
      {data.portal ? (
        <Block top={28} bottom={8}>
          {data.portal}
        </Block>
      ) : null}
      <Block top={28} bottom={36}>
        <P>{props.contact}</P>
        <P>Vous avez déjà réglé ? Répondez simplement à ce message en joignant votre justificatif : nous clôturerons le dossier.</P>
        <P mb={20}>Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.</P>
        <p style={{ ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 15, lineHeight: 1.6, color: colors.ink }}>
          <strong>{props.team}</strong>
          <br />
          <span style={{ color: colors.muted }}>
            {cabinet.nom}
            <br />
            <a href={`tel:${cabinet.telephone_lien}`} style={{ color: colors.muted, textDecoration: 'underline', whiteSpace: 'nowrap' }}>
              {cabinet.telephone}
            </a>{' '}
            | {cabinet.email}
          </span>
        </p>
      </Block>
    </EmailLayout>
  );
}

/** Téléphone et e-mail du cabinet, pour les phrases de contact. */
export function CabinetContact({ cabinet }: { cabinet: RecoveryData['cabinet'] }) {
  return (
    <>
      <A href={`tel:${cabinet.telephone_lien}`} variant="phone">
        {cabinet.telephone}
      </A>{' '}
      ou à <A href={`mailto:${cabinet.email}`}>{cabinet.email}</A>
    </>
  );
}

type Factures = RecoveryData['creance']['factures'];
/** « s » au pluriel. */
export const plural = (factures: Factures) => (factures.length > 1 ? 's' : '');
/** Legarec: au-delà, l'objet compte les factures au lieu de les citer. */
const CITED = 5;
/** « facture 92225 », « factures 1, 2 et 3 » ou « 12 factures ». */
export function invoiceList(factures: Factures): string {
  const numbers = factures.map(({ facture }) => facture.numero);
  if (numbers.length > CITED) return `${numbers.length} factures`;
  return numbers.length > 1 ? `factures ${numbers.slice(0, -1).join(', ')} et ${numbers.at(-1)}` : `facture ${numbers.join('')}`;
}

/** Adresse de réponse des relances : l'e-mail du cabinet. */
export const recoveryReplyTo = (data: RecoveryData) => data.cabinet.email;

/** Données d'aperçu communes aux relances. */
export const previewCabinet: RecoveryData['cabinet'] = {
  nom: 'LEGAREC',
  adresse: '42 rue Monge, 75005 Paris',
  telephone: '01 87 88 02 98',
  telephone_lien: '+33187880298',
  email: 'recouvrement@legarec.fr',
  siren: '107 794 018',
};
