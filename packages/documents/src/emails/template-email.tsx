import { withoutMarks } from '@legarec/contracts/templateRender';
import { Fragment, type ReactElement } from 'react';
import type { RecoveryData } from '../pdf/Letter';
import { DataTable, DetailsTable, InfoCard, PaymentMethods } from './firm/components/blocks';
import { FirmHeader, RecoveryLogo } from './firm/components/header';
import { Block, EmailLayout } from './firm/components/layout';
import { RecoveryFooter } from './firm/components/signoffs';
import { Eyebrow, P, Small } from './firm/components/text';
import { colors } from './firm/theme';
import { Mentions } from './mentions';

/** The words of a zone, a single line break kept inside a paragraph. */
function Words({ text }: { text: string }) {
  return text.split('\n').map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ));
}

/**
 * An e-mail of Paramètres › Modèles (« Rappel avant échéance », « Relance e-mail niveau 1 » to 3, those the firm adds), on
 * the firm's React Email layout since 19/12/2026, as every other e-mail: the words of the firm, then what Legarec lays out
 * around them, as before: the references, the claim invoice by invoice and its sums, the means of payment (transfer and
 * cheque only), the mentions of the article R. 124-4 and the legal reminder. `logo`: the address of the kit's logo in what
 * is sent, the logo itself (a data URL) in a preview; without one, the name of the firm.
 */
export function TemplateEmail({ data, logo }: { data: RecoveryData; logo?: string }): ReactElement {
  const v = (code: string) => data.values[code] ?? '';
  const firm = v('cabinet.nom');
  return (
    <EmailLayout
      subject={withoutMarks(data.subject)}
      preview={withoutMarks(data.paragraphs.find((paragraph) => !/^(?:bonjour|madame)/iu.test(withoutMarks(paragraph))) ?? '').slice(0, 140)}
      barColor={colors.navy}
      header={
        logo ? (
          <RecoveryLogo alt={withoutMarks(firm)} src={logo} />
        ) : (
          <FirmHeader config={{ firm_name: firm, firm_tagline: 'Cabinet de recouvrement amiable' } as Parameters<typeof FirmHeader>[0]['config']} />
        )
      }
      footer={
        <RecoveryFooter mentions={<Mentions />} reference={v('dossier.reference')} name={firm} siren={v('cabinet.siren')} phone={v('cabinet.telephone')} />
      }
    >
      <Block top={28} bottom={4}>
        {data.paragraphs.map((paragraph, index) => (
          <P key={index}>
            <Words text={paragraph} />
          </P>
        ))}
      </Block>
      <Block top={16} bottom={8}>
        <Eyebrow mt={0}>RÉFÉRENCES DU DOSSIER</Eyebrow>
        <DetailsTable
          mb={null}
          wrap
          rows={[
            { label: 'Débiteur', value: v('debiteur.raison_sociale') },
            { label: 'À l’attention de', value: v('debiteur.contact'), show: v('debiteur.contact') !== '' },
            { label: 'Référence dossier', value: v('dossier.reference') },
            { label: 'Créancier', value: v('creancier.nom') },
            { label: 'Affaire suivie par', value: v('dossier.gestionnaire'), show: v('dossier.gestionnaire') !== '' },
          ]}
        />
        <Eyebrow>DÉTAIL DE LA CRÉANCE</Eyebrow>
        <DataTable
          columns={[{ label: 'Facture' }, { label: 'Émise le' }, { label: 'Échéance' }, { label: 'Reste dû', align: 'right' }]}
          rows={data.invoices.map((invoice) => [invoice.numero, invoice.date, invoice.echeance, invoice.montant])}
        />
      </Block>
      <Block top={12} bottom={8}>
        <InfoCard
          title="Récapitulatif"
          rows={[
            { label: 'Principal', value: v('creance.principal') },
            { label: 'Intérêts', value: v('creance.interets') },
            { label: 'Indemnités forfaitaires et accessoires', value: v('creance.indemnites') },
          ]}
        />
      </Block>
      <Block top={20} bottom={8}>
        <PaymentMethods
          holder={v('cabinet.titulaire')}
          bankName={v('cabinet.banque')}
          iban={v('paiement.iban')}
          bic={v('cabinet.bic')}
          reference={v('dossier.reference')}
          payee={v('cabinet.ordre_cheques')}
          address={v('cabinet.adresse_cheques')}
        />
      </Block>
      <Block top={16} bottom={28}>
        <P>Modalités en ligne : {v('paiement.lien')}.</P>
        <Small mb={0}>
          Message adressé par {firm}, {v('cabinet.adresse')}, SIREN {v('cabinet.siren')}, pour le compte de {v('creancier.nom')}
          {v('creancier.adresse') && <>, {v('creancier.adresse')}</>}
          {v('creancier.siren') && <>, SIREN {v('creancier.siren')}</>}.
        </Small>
      </Block>
    </EmailLayout>
  );
}
