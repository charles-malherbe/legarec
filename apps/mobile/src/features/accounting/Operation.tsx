import {
  bankMatched,
  companyName,
  formatCents,
  formatDate,
  formatExact,
  MATCH_REASON_LABELS,
  type BankProposal,
  type BankTransaction,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, css, Notice, Txt } from '../../ui/kit';
import { CaseSearch } from '../CaseSearch';
import { useAct } from '../useAct';
import { failureOf, matchText } from './treasury';

/** An operation of the dedicated account: what it is associated with, or what to do with it. */
export function Operation({ item }: { item: BankTransaction }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  const [searching, setSearching] = useState(false);
  const path = `/accounting/bank/transactions/${item.id}`;
  const at = (action: string, version: number) => change(`${path}/${action}`, { body: { version } });
  const scope = (out: boolean) =>
    act(
      () => at(out ? 'out-of-scope' : 'restore', item.version),
      out ? 'Opération marquée hors recouvrement.' : 'Opération remise à associer.',
      () => at(out ? 'restore' : 'out-of-scope', item.version + 1),
    );
  const associate = (target: Pick<BankProposal, 'caseId' | 'reference' | 'debtor' | 'mode'>) =>
    confirm({
      title: `Associer ce crédit à ${target.reference} ?`,
      body:
        target.mode === 'RECONCILE'
          ? 'Le virement annoncé du dossier devient définitif et sa quittance est générée, comme « Rapprocher (virement) ».'
          : 'Un virement de ce montant est enregistré sur le dossier, déjà rapproché : il devient définitif et sa quittance est générée.',
      confirmLabel: 'Associer',
      details: [
        { k: 'Dossier', v: target.reference },
        { k: 'Débiteur', v: target.debtor ? companyName(target.debtor) : '—' },
        { k: 'Montant', v: formatCents(item.amount) },
        { k: 'Reçu le', v: formatDate(item.bookedOn) },
        { k: 'Délai', v: 'appliqué dans une minute, « Annuler » jusque-là' },
      ],
      onConfirm: async () => {
        await change(`${path}/match`, {
          schema: bankMatched,
          body: { caseId: target.caseId, mode: target.mode, expectedAmount: item.amount, version: item.version },
        });
        toast({ message: `Crédit associé à ${target.reference}.`, undo: () => void act(() => at('undo', item.version + 1)) });
      },
    });
  return (
    <Card title={formatExact(item.amount)}>
      <Txt kind="strong">{item.counterparty || '—'}</Txt>
      <Txt kind="small">{[`${item.amount < 0 ? 'Débit' : 'Crédit'} du ${formatDate(item.bookedOn)}`, item.text].filter(Boolean).join(' · ')}</Txt>
      {item.match && (
        <>
          <Txt kind="strong">{[item.match.reference, item.match.debtor && companyName(item.match.debtor)].filter(Boolean).join(' · ')}</Txt>
          <Txt kind="small">{matchText(item)}</Txt>
          {item.status === 'PENDING' && item.match.canAct && (
            <Button
              look="secondary"
              label="Annuler"
              spoken={`Annuler l’association à ${item.match.reference}`}
              busy={busy}
              onPress={() => void act(() => at('undo', item.version))}
            />
          )}
        </>
      )}
      {!item.match && item.status === 'OUT_OF_SCOPE' && <Button look="secondary" label="Remettre à associer" busy={busy} onPress={() => void scope(false)} />}
      {!item.match && item.status === 'TO_MATCH' && (
        <>
          {!!item.failure && <Notice tone="warning" text={failureOf(item.failure)} />}
          {item.amount > 0 &&
            item.proposals.map((proposal) => (
              <View key={proposal.caseId} style={{ gap: 6 }}>
                <Txt kind="strong">{`${proposal.reference} · ${companyName(proposal.debtor)}`}</Txt>
                <Txt kind="small">{`${proposal.score} % · ${proposal.reasons.map((reason) => MATCH_REASON_LABELS[reason]).join(', ')}`}</Txt>
                {proposal.canAct && <Button label="Associer" spoken={`Associer au dossier ${proposal.reference}`} onPress={() => associate(proposal)} />}
              </View>
            ))}
          <View style={css.wrap}>
            {item.amount > 0 && <Button look="secondary" icon="search" label="Associer à un autre dossier" onPress={() => setSearching(true)} />}
            <Button look="secondary" label="Hors recouvrement" busy={busy} onPress={() => void scope(true)} />
          </View>
        </>
      )}
      {searching && (
        <Sheet
          title="Associer à un autre dossier"
          description={`${formatExact(item.amount)} reçus le ${formatDate(item.bookedOn)}`}
          onClose={() => setSearching(false)}
        >
          <CaseSearch
            hint="Propose d’associer ce crédit à ce dossier"
            onPick={(hit) => {
              setSearching(false);
              // A transfer announced on that case is reconciled, never recorded twice: the API refuses otherwise.
              associate({ caseId: hit.href.split('/').at(-1) ?? '', reference: companyName(hit.title), debtor: hit.title, mode: 'RECORD' });
            }}
          />
        </Sheet>
      )}
    </Card>
  );
}
