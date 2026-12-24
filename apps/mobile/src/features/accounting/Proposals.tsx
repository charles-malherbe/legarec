import { bankMatched, companyName, formatCents, formatDate, formatExact, type InvoiceProposal } from '@legarec/contracts';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Notice, Txt } from '../../ui/kit';
import { useAct } from '../useAct';
import { gapText, whyText, type Credit } from './treasury';

/** A credit that the rules of pointing lead to the invoices of a debtor. Nothing is written without « Valider ». */
export function ProposedCredit({ credit }: { credit: Credit }) {
  return (
    <Card title={formatExact(credit.amount)}>
      <Txt kind="strong">{credit.counterparty || '—'}</Txt>
      <Txt kind="small">{[`Reçu le ${formatDate(credit.bookedOn)}`, credit.text].filter(Boolean).join(' · ')}</Txt>
      {credit.proposals.length > 1 && <Notice tone="warning" text="Plusieurs pointages possibles : vérifiez avant de valider." />}
      {credit.proposals.map((proposal) => (
        <Choice key={`${proposal.caseId}-${proposal.invoices.map((invoice) => invoice.id).join('-')}`} credit={credit} proposal={proposal} />
      ))}
    </Card>
  );
}

function Choice({ credit, proposal }: { credit: Credit; proposal: InvoiceProposal }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act } = useAct();
  const path = `/accounting/bank/transactions/${credit.id}`;
  const numbers = proposal.invoices.map((invoice) => invoice.number).join(', ');
  const details = [
    { k: 'Dossier', v: proposal.caseReference },
    { k: 'Débiteur', v: companyName(proposal.debtor) },
    { k: proposal.invoices.length > 1 ? 'Factures' : 'Facture', v: numbers },
    { k: 'Montant', v: formatCents(credit.amount) },
    { k: 'Écart', v: gapText(proposal.gap) },
    { k: 'Reçu le', v: formatDate(credit.bookedOn) },
  ];
  const accept = () =>
    confirm({
      title: `Valider le pointage sur ${proposal.caseReference} ?`,
      body: `${
        proposal.mode === 'RECONCILE'
          ? 'Le virement annoncé du dossier devient définitif et sa quittance est générée.'
          : 'Un virement de ce montant est enregistré sur le dossier, déjà rapproché : il devient définitif et sa quittance est générée.'
      } Il s’impute selon la règle légale : intérêts, puis la facture la plus ancienne. Le compte de l’émetteur est retenu pour ce débiteur.`,
      confirmLabel: 'Valider',
      details: [...details, { k: 'Délai', v: 'appliqué dans une minute, « Annuler » jusque-là' }],
      onConfirm: async () => {
        await change(`${path}/proposals/accept`, {
          schema: bankMatched,
          body: {
            caseId: proposal.caseId,
            invoiceIds: proposal.invoices.map((invoice) => invoice.id),
            rule: proposal.rule,
            mode: proposal.mode,
            expectedAmount: credit.amount,
            version: credit.version,
          },
        });
        toast({
          message: `Virement pointé sur ${proposal.caseReference}.`,
          undo: () => void act(() => change(`${path}/undo`, { body: { version: credit.version + 1 } })),
        });
      },
    });
  const reject = () =>
    confirm({
      tone: 'danger',
      title: `Rejeter ${proposal.caseReference} pour ce virement ?`,
      body: 'Ce dossier ne sera plus proposé pour ce virement. Sans autre proposition, le virement passe dans « À associer », où le dossier peut encore être choisi à la main.',
      confirmLabel: 'Rejeter',
      details,
      onConfirm: async () => {
        await change(`${path}/proposals/reject`, { body: { caseId: proposal.caseId, version: credit.version } });
        toast({ message: `${proposal.caseReference} ne sera plus proposé pour ce virement.` });
      },
    });
  return (
    <View style={{ gap: 6 }}>
      <View style={[css.wrap, { justifyContent: 'space-between' }]}>
        <Txt kind="strong">{`${proposal.caseReference} · ${companyName(proposal.debtor)}`}</Txt>
        <Badge label={proposal.sure ? 'Sûr' : 'À vérifier'} tone={proposal.sure ? 'success' : 'warning'} />
      </View>
      {proposal.invoices.map((invoice) => (
        <Txt key={invoice.id}>{`Facture ${invoice.number} · échéance ${formatDate(invoice.dueOn)} · reste dû ${formatCents(invoice.left)}`}</Txt>
      ))}
      <Txt kind="small">{`${whyText(proposal)} · ${gapText(proposal.gap)} · créancier ${companyName(proposal.creditor)}`}</Txt>
      {proposal.canAct ? (
        <View style={css.wrap}>
          <Button label="Valider" spoken={`Valider le pointage sur ${proposal.caseReference}, ${numbers}`} onPress={accept} />
          <Button look="secondary" label="Rejeter" spoken={`Rejeter le pointage sur ${proposal.caseReference}, ${numbers}`} onPress={reject} />
        </View>
      ) : (
        <Txt kind="small">Lecture seule : ce dossier ne vous est pas attribué.</Txt>
      )}
    </View>
  );
}
