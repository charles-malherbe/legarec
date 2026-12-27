import { bankData, commissionData, formatCents, remittanceBatches, remittanceDraft } from '@legarec/contracts';
import { LigneSections, Onglets, PageHeader, type PageHeaderProps } from '@legarec/ui';
import { useState } from 'react';
import { useApi } from '../../app/data';
import { useTabParam } from '../../app/tabs';
import { Remittances, type Retained } from '../billing/Remittances';
import { Bank, Commission } from './sections';

const TABS = { remittances: 'reversements', bank: 'banque', commission: 'commission' } as const;
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
const euros = (amounts: number[]) =>
  formatCents(
    amounts.reduce((sum, amount) => sum + amount, 0),
    { decimals: 'never' },
  );

/**
 * Trésorerie (22/12/2026, request of the user): Reversements and Comptabilité in one page, with the rights of Facturation.
 * What the dedicated account receives (« Banque »), what goes to the creditors (« Reversements »), what the firm keeps
 * (« Commission »). The former addresses lead here.
 */
export function TreasuryPage() {
  const [tab, setTab] = useTabParam(TABS, 'remittances');
  const [retained, setRetained] = useState<Retained>([]);
  const draft = useApi(remittanceDraft, '/remittances/draft');
  const batches = useApi(remittanceBatches, '/remittances');
  const bank = useApi(bankData, '/accounting/bank');
  const commissions = useApi(commissionData, '/accounting/commissions');
  const ready = (draft.data?.rows ?? []).filter((row) => row.state === 'READY' && !retained.some((item) => item.creditorId === row.creditorId));
  const transfers = (batches.data?.items ?? []).filter((item) => item.status === 'VALIDATED');
  const drafts = commissions.data?.drafts ?? [];
  const waiting = (bank.data?.transactions ?? []).filter((item) => item.status === 'TO_MATCH');
  // What recovery received on the account: neither a debit nor a credit put aside.
  const received = (bank.data?.transactions ?? []).filter((item) => item.amount > 0 && item.status !== 'OUT_OF_SCOPE');
  const credits = received.filter((item) => item.status === 'TO_MATCH');
  const matched = received.filter((item) => item.status === 'MATCHED').length;
  const rate = received.length ? Math.round((matched / received.length) * 100) : 0;
  const examples = bank.data?.demo ? ' (exemples)' : '';
  // Each figure says what is left to do, and opens its section.
  const figures: PageHeaderProps['stats'] = [
    {
      label: 'À verser aux créanciers',
      value: draft.data ? euros(ready.map((row) => row.toPay)) : '',
      sub: ready.length ? `${plural(ready.length, 'virement')} à valider` : 'Aucun lot à valider',
      onPress: () => setTab('remittances'),
    },
    {
      label: 'Virements à associer',
      value: bank.data ? euros(credits.map((item) => item.amount)) : '',
      sub: credits.length ? `${plural(credits.length, 'virement')} sur le compte dédié${examples}` : 'Tout est associé',
      tone: credits.length ? 'warning' : undefined,
      onPress: () => setTab('bank'),
    },
    {
      label: 'Virements rapprochés',
      value: !bank.data ? '' : received.length ? `${rate} %` : '—',
      sub: received.length ? `${matched} sur ${plural(received.length, 'reçu')}${examples}` : 'Aucun virement reçu',
    },
    {
      label: 'Commission à facturer',
      value: commissions.data ? euros(drafts.map((item) => item.gross)) : '',
      sub: drafts.length ? `TTC · ${plural(drafts.length, 'brouillon')} à vérifier` : 'Aucun brouillon à vérifier',
      onPress: () => setTab('commission'),
    },
  ];
  return (
    <>
      <PageHeader
        title="Trésorerie"
        description="Virements reçus, reversements et commissions"
        loading={draft.isPending || commissions.isPending || bank.isPending}
        stats={figures}
      />
      <LigneSections>
        <Onglets
          label="Sections de la trésorerie"
          variant="underline"
          items={[
            // To validate, then to transfer: what waits for the firm.
            { label: 'Reversements', count: ready.length + transfers.length, selected: tab === 'remittances', pick: () => setTab('remittances') },
            { label: 'Banque', count: waiting.length, selected: tab === 'bank', pick: () => setTab('bank') },
            { label: 'Commission', count: drafts.length, selected: tab === 'commission', pick: () => setTab('commission') },
          ]}
        />
      </LigneSections>
      {tab === 'remittances' ? (
        <Remittances retained={retained} setRetained={setRetained} />
      ) : tab === 'bank' ? (
        <Bank query={bank} />
      ) : (
        <Commission query={commissions} />
      )}
    </>
  );
}
