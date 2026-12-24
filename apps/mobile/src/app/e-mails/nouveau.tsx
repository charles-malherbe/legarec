import { mailboxData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { NewMessage } from '../../features/emails/NewMessage';
import { useApi } from '../../lib/data';
import { Empty, Failure, Loading } from '../../ui/kit';

export default function NewEmail() {
  const { brouillon } = useLocalSearchParams<{ brouillon?: string }>();
  const { data, error, isPending, refetch } = useApi(mailboxData, '/emails');
  const found = data?.drafts.find((item) => item.id === brouillon);
  // Kept as it was opened: the list read again, or the draft deleted once sent, never replaces what is being typed.
  const [kept, setKept] = useState(found);
  if (found && !kept) setKept(found);
  const draft = kept ?? found;
  if (isPending) return <Loading />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  if (brouillon && !draft) return <Empty title="Brouillon introuvable" text="Il a été envoyé ou supprimé." />;
  return <NewMessage sender={data.sender} templates={data.templates} draft={draft} />;
}
