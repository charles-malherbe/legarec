import type { EmailThread } from '@legarec/contracts';
import { nativeHost } from '@legarec/platform';
import { useToast } from '@legarec/ui';
import { useNavigate } from 'react-router';
import { useChange } from '../../app/data';
import { refusalText } from './refusals';

const own = (mail: EmailThread) => mail.canAct !== false;
/** Answered from here: neither a bounce, nor the case of somebody else, nor a debtor who left no address. */
export const answerable = (mail: EmailThread) => own(mail) && mail.category !== 'BOUNCE' && !(mail.source === 'DEBTOR_PORTAL' && !mail.verified && !mail.email);
/** Forwarded and archived: the messages of the space of the debtor stay with the case. */
export const forwardable = (mail: EmailThread) => own(mail) && mail.source !== 'DEBTOR_PORTAL';

/** Out of the inbox, or back in it; undone by the toast. */
export function useArchive() {
  const change = useChange();
  const toast = useToast();
  return async (mail: EmailThread) => {
    const archived = !mail.archived;
    const put = (value: boolean) => change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived: value } });
    try {
      await put(archived);
    } catch (error) {
      toast({
        tone: 'danger',
        message: refusalText(error) ?? (archived ? 'Le message n’a pas été archivé. Réessayez.' : 'Le message n’a pas été remis dans la boîte. Réessayez.'),
      });
      return;
    }
    toast({ message: archived ? 'Message archivé.' : 'Message remis dans la boîte.', undo: () => void put(!archived) });
  };
}

/** The right click of the desktop application: the menu of Windows or macOS. Null in a browser, which keeps its own. */
export function useMailMenu(onWriting: (mail: EmailThread, what: 'reply' | 'forward') => void) {
  const archive = useArchive();
  const navigate = useNavigate();
  const host = nativeHost();
  if (!host) return null;
  return async (mail: EmailThread) => {
    const where = mail.caseId ? `/debiteurs/${mail.caseId}` : mail.creditorId ? `/creanciers/${mail.creditorId}` : null;
    const picked = await host.menu([
      { id: 'reply', label: 'Répondre', off: !answerable(mail) },
      { id: 'forward', label: 'Transférer', off: !forwardable(mail) },
      { id: '', label: '' },
      { id: 'archive', label: mail.archived ? 'Désarchiver' : 'Archiver', off: !forwardable(mail) },
      ...(where
        ? [
            { id: '', label: '' },
            { id: 'open', label: mail.caseId ? 'Voir le dossier du débiteur' : 'Voir le créancier' },
          ]
        : []),
    ]);
    if (picked === 'reply' || picked === 'forward') onWriting(mail, picked);
    else if (picked === 'archive') await archive(mail);
    else if (picked === 'open' && where) void navigate(where);
  };
}
