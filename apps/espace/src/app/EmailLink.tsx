import { emailText } from '@legarec/contracts';
import { LienEmail } from '@legarec/ui';
import { Link } from 'react-router';
import { ready } from './features';

/**
 * An e-mail address shown in the portal is always a link (05/12/2026). Once the mailboxes of the firm are linked, it opens
 * the message form of E-mails, the address passed in the history state, never in the URL; until then, a mailto: link.
 */
export function EmailLink({ address, className }: { address: string | null | undefined; className?: string }) {
  const shown = emailText(address);
  if (!shown) return null;
  if (!ready('emails')) return <LienEmail address={shown} className={className} />;
  return (
    <Link to="/e-mails" state={{ to: shown }} className={className}>
      {shown}
    </Link>
  );
}
