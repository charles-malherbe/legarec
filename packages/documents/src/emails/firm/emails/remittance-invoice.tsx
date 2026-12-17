import { exampleConfig, type FirmConfig } from '../config';
import {
  AppEmail,
  Block,
  Button,
  CenteredLink,
  DataTable,
  DetailsTable,
  Eyebrow,
  greeting,
  H1,
  has,
  P,
  Small,
  Spacer,
  SupportContactLine,
  TeamSignature,
} from '../components';
import { colors } from '../theme';

/** Reversement et facture. Destinataire : créancier. */
export interface RemittanceInvoiceProps {
  config: FirmConfig;
  recipient?: { first_name?: string | null } | null;
  creditor: { name: string };
  remittance: {
    date: string;
    /** Période couverte (ex. novembre 2026). */
    period?: string | null;
    collected: string;
    fees: string;
    net_amount: string;
    /** Compte crédité, masqué (ex. FR76 **** **** 4521). */
    bank_account?: string | null;
    reference: string;
  };
  invoice: {
    number: string;
    amount_excl_tax: string;
    vat: string;
    amount_incl_tax: string;
    /** Vrai si la facture est déduite du reversement. */
    settled_by_offset: boolean;
  };
  /** Détail par dossier (premières lignes). */
  lines?: { case_reference: string; debtor_name: string; collected: string; net: string }[] | null;
  /** Nombre de dossiers non listés. */
  lines_more?: number | string | null;
  invoice_url: string;
  /** Lien du relevé détaillé. */
  statement_url?: string | null;
}

export const subject = (p: RemittanceInvoiceProps) => `Reversement du ${p.remittance.date} et facture ${p.invoice.number}`;

export default function RemittanceInvoice(props: RemittanceInvoiceProps) {
  const { config, recipient, creditor, remittance, invoice, lines, lines_more, invoice_url, statement_url } = props;
  return (
    <AppEmail
      config={config}
      subject={subject(props)}
      preview={`Reversement de ${remittance.net_amount} effectué le ${remittance.date}, facture ${invoice.number} disponible.`}
      barColor={colors.green}
    >
      <Block top={28} bottom={8}>
        <H1>Reversement du {remittance.date}</H1>
        <P>{greeting(recipient?.first_name)}</P>
        <P>
          Nous avons procédé au reversement des sommes encaissées pour le compte de <strong>{creditor.name}</strong>
          {has(remittance.period) ? ` sur la période ${remittance.period}` : null}.
        </P>
        <Eyebrow mt={0}>REVERSEMENT</Eyebrow>
        <DetailsTable
          mb={null}
          rows={[
            { label: 'Sommes encaissées', value: remittance.collected },
            { label: 'Honoraires du cabinet', value: remittance.fees },
            { label: 'Montant reversé', value: remittance.net_amount },
            { label: 'Date du virement', value: remittance.date },
            { label: 'Compte crédité', value: remittance.bank_account, show: has(remittance.bank_account) },
            { label: 'Référence du virement', value: remittance.reference },
          ]}
        />
        <Eyebrow>FACTURE</Eyebrow>
        <DetailsTable
          mb={8}
          rows={[
            { label: 'Facture n°', value: invoice.number },
            { label: 'Montant HT', value: invoice.amount_excl_tax },
            { label: 'TVA', value: invoice.vat },
            { label: 'Montant TTC', value: invoice.amount_incl_tax },
          ]}
        />
        {invoice.settled_by_offset ? (
          <Small mb={0}>Cette facture est réglée par compensation : son montant a été déduit du présent reversement.</Small>
        ) : null}
        {has(lines) ? (
          <>
            <Eyebrow>DÉTAIL PAR DOSSIER</Eyebrow>
            <DataTable
              columns={[{ label: 'DOSSIER' }, { label: 'ENCAISSÉ', align: 'right' }, { label: 'REVERSÉ', align: 'right' }]}
              rows={lines.map((line) => [
                <>
                  <strong>{line.case_reference}</strong>
                  <br />
                  <span style={{ color: colors.muted, fontSize: 13 }}>{line.debtor_name}</span>
                </>,
                line.collected,
                line.net,
              ])}
            />
            {has(lines_more) ? <Small mb={0}>Et {lines_more} autre(s) dossier(s) dans le relevé détaillé.</Small> : null}
          </>
        ) : null}
        <Spacer />
        <Button href={invoice_url}>Télécharger la facture</Button>
        {has(statement_url) ? <CenteredLink href={statement_url}>Voir le relevé détaillé</CenteredLink> : null}
      </Block>
      <Block top={24} bottom={36}>
        <SupportContactLine config={config} />
        <TeamSignature firmName={config.firm_name} />
      </Block>
    </AppEmail>
  );
}

RemittanceInvoice.PreviewProps = {
  config: exampleConfig,
  recipient: { first_name: 'Claire' },
  creditor: { name: 'OMNES EDUCATION' },
  remittance: {
    date: '30/11/2026',
    period: 'novembre 2026',
    collected: '26 850,07 €',
    fees: '3 222,01 €',
    net_amount: '23 628,06 €',
    bank_account: 'FR76 **** **** 4521',
    reference: 'REV-2026-11',
  },
  invoice: {
    number: 'F2026-118',
    amount_excl_tax: '2 685,01 €',
    vat: '537,00 €',
    amount_incl_tax: '3 222,01 €',
    settled_by_offset: true,
  },
  lines: [
    { case_reference: '533 591 210 00026', debtor_name: 'KAREGEST', collected: '11 445,48 €', net: '10 072,02 €' },
    { case_reference: '315 065 292 00296', debtor_name: 'LA FRANCAISE DES JEUX', collected: '15 404,59 €', net: '13 556,04 €' },
  ],
  invoice_url: 'https://app.exemple.fr/factures/F2026-118.pdf',
  statement_url: 'https://app.exemple.fr/reversements/REV-2026-11',
} satisfies RemittanceInvoiceProps;
