import { COMMISSION_LINE_LABELS, commissionIssued, companyName, formatDate, formatExact, type CommissionDraft } from '@legarec/contracts';
import { View } from 'react-native';
import { euros } from '../../lib/cases';
import { useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { RefusedError } from '../../lib/refusals';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Fact, Notice, Txt } from '../../ui/kit';
import { Shortened } from '../Shortened';
import { commissionRefusal, debtorOf, rateText, type Commissions } from './treasury';

/** « Commission »: the drafts prepared each month, one a creditor, then the invoices issued from them. */
export function Commission({ data }: { data: Commissions }) {
  return (
    <>
      {data.switchOn ? (
        <Notice
          tone="neutral"
          text={`Depuis le ${formatDate(data.switchOn)}, les reversements versent tout le montant payé (hors frais d’ouverture) ; chaque début de mois, un brouillon de facture est préparé par créancier avec les paiements définitifs du mois précédent.`}
        />
      ) : (
        <Notice
          tone="info"
          title="Aucune date de bascule"
          text="La commission est retenue sur chaque reversement, comme aujourd’hui. Le Directeur fixe dans Paramètres › Facturation la date à partir de laquelle elle est facturée chaque mois."
        />
      )}
      {data.drafts.length === 0 && (
        <Card title="Brouillons à vérifier">
          <Empty title="Aucun brouillon" text="Le prochain est préparé au début du mois, avec les paiements définitifs du mois précédent." />
        </Card>
      )}
      {data.drafts.map((draft) => (
        <Draft key={draft.id} draft={draft} />
      ))}
      <Card title="Factures de commission émises">
        <Txt kind="small">Dans Facturation comme toute facture : PDF, envoi, avoir, « Marquer réglée ».</Txt>
        {data.issued.length === 0 && <Empty title="Aucune facture de commission" text="Les brouillons émis apparaissent ici." />}
        <Shortened
          items={data.issued}
          row={(item) => (
            <View key={item.id} style={{ paddingVertical: 8, gap: 4 }}>
              <Txt kind="strong">{`${item.number} · ${companyName(item.creditor)}`}</Txt>
              <Fact label={`Émise le ${formatDate(item.issuedOn)} · ${counted(item.lines, 'ligne')}`} value={`${euros(item.gross)} TTC`} />
            </View>
          )}
        />
      </Card>
    </>
  );
}

/** One draft: its lines as they would be invoiced, then « Émettre la facture », confirmed with its totals. */
function Draft({ draft }: { draft: CommissionDraft }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const creditor = companyName(draft.creditor);
  const left = draft.lines.length - draft.count;
  const issue = () =>
    confirm({
      title: `Émettre la facture de commission de ${creditor} ?`,
      body: 'La facture prend le prochain numéro de la série des factures et rejoint Facturation : elle ne se modifie plus, seul un avoir la corrige.',
      confirmLabel: 'Émettre la facture',
      details: [
        { k: 'Créancier', v: creditor },
        { k: 'Paiements jusqu’au', v: formatDate(draft.coversUntil) },
        { k: 'Lignes', v: String(draft.count) },
        { k: 'Commission HT', v: formatExact(draft.net) },
        { k: 'TVA 20 %', v: formatExact(draft.vat) },
        { k: 'Total TTC', v: formatExact(draft.gross) },
        { k: 'Échéance', v: '30 jours' },
      ],
      onConfirm: async () => {
        try {
          const made = await change(`/accounting/commissions/${draft.id}/issue`, {
            schema: commissionIssued,
            body: { expectedGross: draft.gross, expectedLines: draft.count },
          });
          toast({ message: `Facture ${made.number} émise : elle est dans Facturation.` });
        } catch (error) {
          const refusal = commissionRefusal(error);
          throw refusal ? new RefusedError(refusal) : error;
        }
      },
    });
  return (
    <Card title={creditor} action={<Badge label="Brouillon" tone="warning" />}>
      <Txt kind="small">{`Paiements définitifs jusqu’au ${formatDate(draft.coversUntil)} · ${counted(draft.count, 'ligne')}`}</Txt>
      <Shortened
        items={draft.lines}
        row={(line) => (
          <View key={line.id} style={{ paddingVertical: 8, gap: 4 }}>
            <View style={[css.wrap, { justifyContent: 'space-between' }]}>
              <Txt kind="strong">{debtorOf(line.debtor)}</Txt>
              <Badge label={line.live ? 'À facturer' : 'Plus définitif'} tone={line.live ? 'success' : 'danger'} />
            </View>
            <Txt kind="small">{`${line.reference} · définitif le ${formatDate(line.paidOn)}`}</Txt>
            <Fact label="Payé" value={formatExact(line.amount)} />
            <Fact
              label={line.kind === 'CLAWBACK' ? COMMISSION_LINE_LABELS.CLAWBACK : `Commission HT · ${rateText(line.rateBp)}`}
              value={formatExact(line.commission)}
            />
          </View>
        )}
      />
      <Fact label="Commission HT" value={formatExact(draft.net)} />
      <Fact strong label="Total TTC" value={formatExact(draft.gross)} />
      {left > 0 && (
        <Notice
          tone="warning"
          text={`${left} paiement${left > 1 ? 's ne sont' : ' n’est'} plus définitif${left > 1 ? 's' : ''} : laissé${left > 1 ? 's' : ''} hors de la facture.`}
        />
      )}
      <Button
        label="Émettre la facture"
        spoken={`Émettre la facture de commission de ${creditor}`}
        disabled={draft.count === 0 || draft.gross <= 0}
        onPress={issue}
      />
    </Card>
  );
}
