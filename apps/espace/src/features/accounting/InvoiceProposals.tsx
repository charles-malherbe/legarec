import {
  BANK_RULE_LABELS,
  bankMatched,
  companyName,
  formatCents,
  formatExact,
  formatDate,
  PROPOSAL_REASON_LABELS,
  type BankProposals,
  type InvoiceProposal,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, EtatListe, Identifiant, Tableau, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useBankChange } from './bankDemo';

/**
 * « Propositions » of Trésorerie › Banque (request of the user, 18/12/2026): each credit that the rules of pointing lead to
 * the invoices of a debtor, with why, « Valider » and « Rejeter ». Shown unless « Pointage des virements » is « Désactivé ».
 * Validated as « Associer »: applied a minute later, « Annuler » until then.
 */
type Credit = BankProposals['credits'][number];
/** What was read of the proposals, or the examples of the demonstration. */
export interface ProposalsView {
  data: BankProposals | undefined;
  error: unknown;
  isPending: boolean;
  refetch: () => unknown;
}

/** What was paid against what is left of the invoices named. */
const gapText = (gap: number) =>
  gap === 0 ? 'Égal au reste dû' : gap > 0 ? `${formatCents(gap)} de plus que le reste dû` : `${formatCents(-gap)} de moins que le reste dû`;
const why = (proposal: InvoiceProposal) => (proposal.sure ? BANK_RULE_LABELS[proposal.rule] : PROPOSAL_REASON_LABELS[proposal.reason]);

export function InvoiceProposals({ query }: { query: ProposalsView }) {
  const { data, error, isPending, refetch } = query;
  if (error || isPending || !data) return <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />;
  const credits = data.credits.filter((credit) => credit.proposals.length > 0);
  return (
    <Carte
      title="Propositions"
      info="Virements reçus que les règles de pointage rapprochent des factures d’un débiteur. Rien n’est enregistré sans votre validation."
      padding="none"
    >
      <Tableau
        caption="Propositions de pointage"
        hideCaption
        bordered={false}
        ownHeights
        dense
        tight
        narrowCards="wide"
        sticky={false}
        rows={credits}
        rowId={(credit) => credit.id}
        state={credits.length ? undefined : { kind: 'empty', title: 'Aucune proposition', text: 'Les crédits sans facture reconnue sont dans « À associer ».' }}
        columns={[
          { key: 'day', label: 'Date', value: (credit: Credit) => formatDate(credit.bookedOn) },
          { key: 'amount', label: 'Montant', align: 'right' as const, value: (credit: Credit) => ({ text: formatExact(credit.amount), strong: true }) },
          {
            key: 'party',
            label: 'Émetteur et libellé',
            value: (credit: Credit) => ({ text: credit.counterparty || '—', sub: credit.text || undefined }),
          },
          { key: 'proposals', label: 'Factures proposées', render: (credit: Credit) => <Choices credit={credit} /> },
        ]}
      />
    </Carte>
  );
}

function Choices({ credit }: { credit: Credit }) {
  return (
    <div className={layout.stack}>
      {credit.proposals.length > 1 && <Alerte tone="warning" compact text="Plusieurs pointages possibles : vérifiez avant de valider." />}
      {credit.proposals.map((proposal) => (
        <Choice key={`${proposal.caseId}-${proposal.invoices.map((invoice) => invoice.id).join('-')}`} credit={credit} proposal={proposal} />
      ))}
    </div>
  );
}

function Choice({ credit, proposal }: { credit: Credit; proposal: InvoiceProposal }) {
  const change = useBankChange();
  const confirm = useConfirm();
  const toast = useToast();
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
        await change(`/accounting/bank/transactions/${credit.id}/proposals/accept`, {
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
          undo: () => void change(`/accounting/bank/transactions/${credit.id}/undo`, { body: { version: credit.version + 1 } }),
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
        await change(`/accounting/bank/transactions/${credit.id}/proposals/reject`, { body: { caseId: proposal.caseId, version: credit.version } });
        toast({ message: `${proposal.caseReference} ne sera plus proposé pour ce virement.` });
      },
    });
  return (
    <div className={layout.tightStack}>
      <span className={layout.inline}>
        <strong>{proposal.caseReference}</strong>
        <span>{companyName(proposal.debtor)}</span>
        <Badge label={proposal.sure ? 'Sûr' : 'À vérifier'} tone={proposal.sure ? 'success' : 'warning'} />
      </span>
      {proposal.invoices.map((invoice) => (
        <span key={invoice.id}>
          Facture <Identifiant value={invoice.number} />
          {` · échéance ${formatDate(invoice.dueOn)} · reste dû ${formatCents(invoice.left)}`}
        </span>
      ))}
      <span className={layout.muted}>{`${why(proposal)} · ${gapText(proposal.gap)} · créancier ${companyName(proposal.creditor)}`}</span>
      {proposal.canAct ? (
        <div className={layout.inline}>
          <Bouton label="Valider" size="sm" ariaLabel={`Valider le pointage sur ${proposal.caseReference}, ${numbers}`} onPress={accept} />
          <Bouton label="Rejeter" size="sm" variant="secondary" ariaLabel={`Rejeter le pointage sur ${proposal.caseReference}, ${numbers}`} onPress={reject} />
        </div>
      ) : (
        <span className={layout.muted}>Lecture seule : ce dossier ne vous est pas attribué.</span>
      )}
    </div>
  );
}
