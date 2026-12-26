import { BANK_STATUS_LABELS, bankProposals } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { Button, Card, Chips, Empty, Failure, Loading, Notice, Txt } from '../../ui/kit';
import { Connection, ReconciliationExport, StatementImport } from './BankAccount';
import { Operation } from './Operation';
import { ProposedCredit } from './Proposals';
import { BANK_STATES, operationsOf, proposedCredits, type Bank as BankData, type BankState } from './treasury';

const STEP = 20;
/** « Banque »: the dedicated account read, and each of its credits pointed on a case. */
export function Bank({ data }: { data: BankData }) {
  const on = data.matching !== 'OFF';
  const { data: found, error, refetch } = useApi(bankProposals, '/accounting/bank/proposals', { enabled: on && !data.demo });
  const [asked, setAsked] = useState<BankState>(on ? 'PROPOSED' : 'TO_MATCH');
  const [limit, setLimit] = useState(STEP);
  if (data.demo)
    return (
      <>
        <Notice
          tone="info"
          title="Démonstration"
          text="La lecture de la banque est en mode « Simulé » (Paramètres techniques › Banque) : les virements d’exemple se pointent dans l’application web. La démonstration s’arrête dès que vous importez un vrai relevé."
        />
        <StatementImport csv={on} />
      </>
    );
  const state = asked === 'PROPOSED' && !on ? 'TO_MATCH' : asked;
  const proposed = proposedCredits(on ? found?.credits : undefined);
  const shown = state === 'PROPOSED' ? [] : operationsOf(data.transactions, state, proposed);
  const total = state === 'PROPOSED' ? proposed.length : shown.length;
  return (
    <>
      <Connection data={data} />
      <StatementImport csv={on} />
      <View style={{ marginHorizontal: -16 }}>
        <Chips<BankState>
          label="État des opérations"
          value={state}
          choices={[
            ...(on ? [{ value: 'PROPOSED' as const, label: 'Propositions', count: proposed.length }] : []),
            ...BANK_STATES.map((status) => ({
              value: status,
              label: BANK_STATUS_LABELS[status],
              count: operationsOf(data.transactions, status, proposed).length,
            })),
          ]}
          onChange={(next) => {
            setAsked(next);
            setLimit(STEP);
          }}
        />
      </View>
      {state === 'PROPOSED' && (
        <Txt kind="small">Virements reçus que les règles de pointage rapprochent des factures d’un débiteur. Rien n’est enregistré sans votre validation.</Txt>
      )}
      {state === 'PROPOSED' && !found ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        total === 0 && (
          <Card>
            {state === 'PROPOSED' ? (
              <Empty title="Aucune proposition" text="Les crédits sans facture reconnue sont dans « À associer »." />
            ) : (
              <Empty title="Aucune opération" text="Rien dans cet état pour le moment." />
            )}
          </Card>
        )
      )}
      {state === 'PROPOSED'
        ? proposed.slice(0, limit).map((credit) => <ProposedCredit key={credit.id} credit={credit} />)
        : shown.slice(0, limit).map((item) => <Operation key={item.id} item={item} />)}
      {total > limit && <Button look="secondary" label={`Voir la suite (${total - limit})`} onPress={() => setLimit(limit + STEP)} />}
      {on && <ReconciliationExport />}
    </>
  );
}
