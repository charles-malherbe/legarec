import { billingData } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { isKind, type Kind } from '../../features/billing/billing';
import { DocumentForm } from '../../features/billing/DocumentForm';
import { Allowed } from '../../features/Page';
import { useApi } from '../../lib/data';
import { Empty, Failure, PageOutline } from '../../ui/kit';

export default function NewDocumentPage() {
  return (
    <Allowed path="/facturation">
      <Loaded />
    </Allowed>
  );
}

function Loaded() {
  const { type: asked, copie, brouillon } = useLocalSearchParams<{ type?: string; copie?: string; brouillon?: string }>();
  const { data, error, refetch } = useApi(billingData, '/billing');
  const [type, setType] = useState(() => (isKind(asked) && asked !== 'CREDIT_NOTE' ? asked : 'INVOICE'));
  // Kept as it was opened: the draft read again, or gone once issued, never replaces what is being typed.
  const found = data?.drafts?.find((item) => item.id === brouillon);
  const [kept, setKept] = useState(found);
  if (found && !kept) setKept(found);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  const resume = kept ?? found;
  if (brouillon && !resume) return <Empty title="Brouillon introuvable" text="Il a été émis ou supprimé." />;
  const pick = (kind: Kind) => {
    if (kind === 'CREDIT_NOTE') router.replace('/facturation/avoir');
    else setType(kind);
  };
  return <DocumentForm key={type} data={data} type={type} copy={data.documents.find((item) => item.id === copie)} resume={resume} onKind={pick} />;
}
