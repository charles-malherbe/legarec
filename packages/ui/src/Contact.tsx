import { emailText, isPlaceholder, phoneText } from '@legarec/contracts';
import { toTelHref } from '@legarec/platform';
import layout from './layout.module.css';

/**
 * An e-mail address or a phone number is always a link (05/12/2026): mailto: in lower case, tel: through the 3CX client
 * registered for it, the number written as in France (« 01 87 88 02 98 ») or abroad (« +32 2 123 45 67 »).
 */
export function LienEmail({ address, subject, className }: { address: string | null | undefined; subject?: string; className?: string }) {
  if (address && isPlaceholder(address)) return <>{address}</>;
  const shown = emailText(address);
  if (!shown) return null;
  const href = `mailto:${shown}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return (
    <a className={className ?? layout.link} href={href}>
      {shown}
    </a>
  );
}

export function LienTelephone({ number, className }: { number: string | null | undefined; className?: string }) {
  // A value still between brackets is not a number yet: shown as it is, not linked.
  if (number && isPlaceholder(number)) return <>{number}</>;
  const shown = phoneText(number);
  if (!shown) return null;
  return (
    <a className={className ?? layout.link} href={toTelHref(shown)}>
      {shown}
    </a>
  );
}
