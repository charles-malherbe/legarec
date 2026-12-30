import { billingData, creditNotesData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { CreditNoteDetail, DocumentDetail } from '../../features/billing/DocumentDetail';
import { Allowed, Page } from '../../features/Page';
import { useApi } from '../../lib/data';
import { Empty, Failure, PageOutline } from '../../ui/kit';

export default function BillingDocumentPage() {
  return (
    <Allowed path="/facturation">
      <Document />
    </Allowed>
  );
}

function Document() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const billing = useApi(billingData, '/billing');
  const credits = useApi(creditNotesData, '/credit-notes');
  const document = billing.data?.documents.find((item) => item.id === id);
  const note = credits.data?.items.find((item) => item.id === id);
  const refresh = () => {
    void billing.refetch();
    void credits.refetch();
  };
  if (!document && !note) {
    const error = billing.error ?? credits.error;
    if (error) return <Failure error={error} onRetry={refresh} />;
    if (billing.isPending || credits.isPending) return <PageOutline />;
  }
  return (
    <Page director refreshing={billing.isRefetching} onRefresh={refresh}>
      {document ? <DocumentDetail row={document} /> : note ? <CreditNoteDetail item={note} /> : <Empty title="Document introuvable" />}
    </Page>
  );
}
