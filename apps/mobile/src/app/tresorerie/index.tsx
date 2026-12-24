import { bankData, commissionData, remittanceBatches, remittanceDraft } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Bank } from '../../features/accounting/Bank';
import { Commission } from '../../features/accounting/Commission';
import { Remittances } from '../../features/accounting/Remittances';
import { treasuryFigures, withRetained, type Retained, type Section } from '../../features/accounting/treasury';
import { Allowed, Page } from '../../features/Page';
import { useApi } from '../../lib/data';
import { Chips, Failure, Loading, Stats } from '../../ui/kit';

export default function TreasuryPage() {
  return (
    <Allowed path="/tresorerie">
      <Treasury />
    </Allowed>
  );
}

/** What the dedicated account receives, what goes to the creditors, what the firm keeps. */
function Treasury() {
  const { onglet } = useLocalSearchParams<{ onglet?: string }>();
  const [section, setSection] = useState<Section>(onglet === 'banque' ? 'bank' : onglet === 'commission' ? 'commission' : 'remittances');
  // Held here: a creditor kept out of the batch stays so when another section is looked at.
  const [retained, setRetained] = useState<Retained>([]);
  const draft = useApi(remittanceDraft, '/remittances/draft');
  const batches = useApi(remittanceBatches, '/remittances');
  const bank = useApi(bankData, '/accounting/bank');
  const commissions = useApi(commissionData, '/accounting/commissions');
  const rows = draft.data && withRetained(draft.data.rows, retained);
  const waiting = section === 'remittances' ? [draft, batches] : section === 'bank' ? [bank] : [commissions];
  const failed = waiting.find((query) => query.error && !query.data);
  const all = [draft, batches, bank, commissions];
  const toTransfer = batches.data?.items.filter((item) => item.status === 'VALIDATED').length ?? 0;
  return (
    <Page
      director
      refreshing={all.some((query) => query.isRefetching)}
      onRefresh={() => {
        for (const query of all) void query.refetch();
      }}
      head={
        <>
          <View style={{ paddingHorizontal: 16 }}>
            <Stats items={treasuryFigures({ rows, bank: bank.data, commissions: commissions.data })} />
          </View>
          <Chips<Section>
            label="Sections de la trésorerie"
            value={section}
            choices={[
              { value: 'remittances', label: 'Reversements', count: (rows?.filter((row) => row.state === 'READY').length ?? 0) + toTransfer },
              { value: 'bank', label: 'Banque', count: bank.data?.transactions.filter((item) => item.status === 'TO_MATCH').length ?? 0 },
              { value: 'commission', label: 'Commission', count: commissions.data?.drafts.length ?? 0 },
            ]}
            onChange={setSection}
          />
        </>
      }
    >
      {failed ? (
        <Failure error={failed.error} onRetry={() => void failed.refetch()} />
      ) : section === 'remittances' && draft.data && rows && batches.data ? (
        <Remittances draft={draft.data} rows={rows} batches={batches.data.items} retained={retained} setRetained={setRetained} />
      ) : section === 'bank' && bank.data ? (
        <Bank data={bank.data} />
      ) : section === 'commission' && commissions.data ? (
        <Commission data={commissions.data} />
      ) : (
        <Loading />
      )}
    </Page>
  );
}
