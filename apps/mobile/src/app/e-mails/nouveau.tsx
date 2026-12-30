import { billingRecipients, mailboxData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { NewMessage, type DocumentToSend } from '../../features/emails/NewMessage';
import { useApi } from '../../lib/data';
import { Empty, Failure, PageOutline } from '../../ui/kit';

/** The word that names a document of the billing in the subject of the message. */
const DOCUMENT_WORDS: Record<string, string> = { INVOICE: 'Facture', CREDIT_NOTE: 'Avoir', QUOTE: 'Devis', CONTRACT: 'Contrat' };

export default function NewEmail() {
  const { document, genre = '' } = useLocalSearchParams<{ document?: string; genre?: string }>();
  return document ? <WithDocument id={document} word={DOCUMENT_WORDS[genre] ?? 'Document'} /> : <Message />;
}

/** « Envoyer » of Facturation: the contacts of the creditor are read first; without one, nothing opens. */
function WithDocument({ id, word }: { id: string; word: string }) {
  const { data, error, refetch } = useApi(billingRecipients, `/billing/${encodeURIComponent(id)}/recipients`);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  if (data.contacts.length === 0) return <Empty title="Aucun contact" text="Ce créancier n’a aucun contact : ajoutez-en un sur sa fiche avant l’envoi." />;
  return <Message attachment={{ ...data, id, word }} />;
}

function Message({ attachment }: { attachment?: DocumentToSend }) {
  const { brouillon } = useLocalSearchParams<{ brouillon?: string }>();
  const { data, error, isPending, refetch } = useApi(mailboxData, '/emails');
  const found = data?.drafts.find((item) => item.id === brouillon);
  // Kept as it was opened: the list read again, or the draft deleted once sent, never replaces what is being typed.
  const [kept, setKept] = useState(found);
  if (found && !kept) setKept(found);
  const draft = kept ?? found;
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  if (brouillon && !draft) return <Empty title="Brouillon introuvable" text="Il a été envoyé ou supprimé." />;
  return <NewMessage sender={data.sender} templates={data.templates} draft={draft} attachment={attachment} />;
}
