import { creditNotesData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { invoiceText } from '../../features/billing/billing';
import { CreditNoteForm } from '../../features/billing/CreditNoteForm';
import { takeOver } from '../../features/billing/handOver';
import { Allowed } from '../../features/Page';
import { useApi } from '../../lib/data';
import { Select } from '../../ui/forms';
import { css, Empty, Failure, Notice, PageOutline } from '../../ui/kit';
import { View } from 'react-native';

export default function CreditNotePage() {
  return (
    <Allowed path="/facturation">
      <Loaded />
    </Allowed>
  );
}

function Loaded() {
  const { facture, brouillon } = useLocalSearchParams<{ facture?: string; brouillon?: string }>();
  const { data, error, refetch } = useApi(creditNotesData, '/credit-notes');
  const [prefill] = useState(takeOver);
  const [picked, setPicked] = useState('');
  const found = data?.drafts.find((item) => item.id === brouillon);
  const [draft, setDraft] = useState(found);
  if (found && !draft) setDraft(found);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  if (!data.invoices.length)
    return <Empty title="Aucune facture à corriger" text="Seules les factures émises, pas encore annulées, peuvent recevoir un avoir." />;
  const wanted = draft?.invoice ?? facture ?? prefill?.invoice;
  // The invoice asked for: never another one in its place.
  const asked = draft
    ? data.invoices.find((item) => item.id === draft.invoiceId)
    : wanted
      ? data.invoices.find((item) => item.number === wanted)
      : data.invoices[0];
  const initial = picked || asked?.id;
  if (!initial)
    return (
      <View style={css.page}>
        <Notice
          tone="warning"
          title="Facture déjà annulée ou introuvable"
          text={`${wanted ?? 'Cette facture'} ne peut plus recevoir d’avoir. Choisissez une autre facture, ou revenez en arrière.`}
        />
        <Select
          label="2. Facture à corriger"
          value=""
          placeholder="Choisir une facture"
          options={data.invoices.map((item) => ({ value: item.id, label: invoiceText(item) }))}
          onChange={setPicked}
        />
      </View>
    );
  return (
    <CreditNoteForm
      data={data}
      initialId={initial}
      draft={asked && !picked ? draft : undefined}
      prefill={draft || picked ? undefined : (prefill ?? undefined)}
      onReload={() => void refetch()}
    />
  );
}
