import { caseDetail, companyName, formatCents, type SmsThread } from '@legarec/contracts';
import { nativeHost, startCall } from '@legarec/platform';
import { Badge, Bouton, Icone, TexteIdentifiants, useToast, type Tone } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../../app/api';
import { callCase } from '../cases/CaseHeader';
import panes from '../emails/MailWindow.module.css';
import css from './Sms.module.css';

export const SMS_STATUS: Record<NonNullable<SmsThread['status']>, [string, Tone]> = {
  OVERDUE: ['En retard', 'danger'],
  PROMISE: ['Promesse', 'warning'],
  REMINDER: ['En relance', 'info'],
  SETTLED: ['Réglé', 'success'],
};
const canAct = (item: SmsThread) => item.canAct !== false;
const digits = (text: string) => text.replace(/\D/gu, '');
/** The list only has the ends of a number (« 06 12 •• •• 48 »): found again among those of the case, or none. */
export function numberOf(masked: string, phones: string[]): string | undefined {
  const parts = masked.split('•').map(digits).filter(Boolean);
  const [start, end] = [parts[0], parts.at(-1)];
  if (parts.length < 2 || !start || !end) return undefined;
  return phones.find((phone) => digits(phone).startsWith(start) && digits(phone).endsWith(end));
}
/** Calls the number that wrote, with its case at hand. When the case no longer has it, its contacts are shown instead. */
export function useCallThread() {
  const navigate = useNavigate();
  const toast = useToast();
  return async (item: SmsThread) => {
    if (!item.caseId) return;
    try {
      const data = await api(caseDetail, `/cases/${item.caseId}`);
      const phone = numberOf(
        item.phone,
        data.contacts.filter((contact) => contact.kind === 'PHONE').map((contact) => contact.value),
      );
      if (phone) startCall(phone, callCase(data));
      else {
        void navigate(`/debiteurs/${item.caseId}?onglet=contacts`);
        toast({ message: 'Ce numéro n’est plus dans les contacts du dossier : choisissez celui à appeler.' });
      }
    } catch {
      toast({ tone: 'danger', message: 'Le numéro n’a pas pu être lu. Réessayez.' });
    }
  };
}
/** The window of « Proposer un échéancier », on the case itself. */
export const PLAN = { panel: 'plan' };

/** The right click of the desktop application; null in a browser, which keeps its own menu. */
export function useSmsMenu(onReply: (item: SmsThread) => void) {
  const navigate = useNavigate();
  const call = useCallThread();
  const host = nativeHost();
  if (!host) return null;
  return async (item: SmsThread) => {
    const picked = await host.menu([
      { id: 'reply', label: 'Répondre', off: !canAct(item) || !item.linked },
      { id: 'call', label: 'Appeler', off: !canAct(item) || !item.linked },
      ...(item.caseId
        ? [
            { id: '', label: '' },
            { id: 'plan', label: 'Proposer un échéancier', off: !canAct(item) || !item.linked },
            { id: 'open', label: 'Voir le dossier du débiteur' },
          ]
        : []),
    ]);
    if (picked === 'reply') onReply(item);
    else if (picked === 'call') await call(item);
    else if (picked === 'plan') void navigate(`/debiteurs/${item.caseId}`, { state: PLAN });
    else if (picked === 'open') void navigate(`/debiteurs/${item.caseId}`);
  };
}

/**
 * The conversation in the desktop application (27/12/2026): who writes, their case and what is done with it stay in sight, the
 * exchange has its own scroll and starts at the last SMS, and the answer is written under it.
 */
export function SmsPane({ item, onLift, children }: { item: SmsThread; onLift: () => void; children: ReactNode }) {
  const navigate = useNavigate();
  const call = useCallThread();
  const thread = useRef<HTMLOListElement>(null);
  const last = item.messages.at(-1)?.id;
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [item.id, last]);
  const name = companyName(item.name);
  return (
    <section aria-label="Conversation" className={`${layout.card} ${panes.pane}`}>
      <header className={panes.head}>
        <div className={panes.top}>
          <h2 className={panes.subject}>{item.caseId ? <Link to={`/debiteurs/${item.caseId}`}>{name}</Link> : name}</h2>
          {canAct(item) && item.linked && item.caseId && (
            <span className={panes.actions}>
              <Bouton variant="secondary" size="sm" icon="phone" label="Appeler" onPress={() => void call(item)} />
              <Bouton
                variant="secondary"
                size="sm"
                label="Proposer un échéancier"
                onPress={() => void navigate(`/debiteurs/${item.caseId}`, { state: PLAN })}
              />
            </span>
          )}
        </div>
        <span className={panes.from}>
          {item.contact !== item.name && <strong>{item.contact}</strong>}
          <span className={item.linked ? layout.muted : css.unknown}>{item.phone}</span>
          {item.linked && <span className={layout.hint}>Consentement SMS : {item.stopped ? 'retiré (STOP)' : 'actif'}</span>}
        </span>
        {item.linked && (
          <div className={panes.case}>
            <span className={panes.caseName}>
              <span className={layout.hint}>Pour le compte de </span>
              {companyName(item.creditor)}
            </span>
            <span className={panes.due}>
              <span>
                <span className={layout.hint}>Montant dû </span>
                <strong className={layout.num}>{item.due === null ? '—' : formatCents(item.due)}</strong>
              </span>
              <span>
                <span className={layout.hint}>Retard </span>
                {item.late}
              </span>
              {item.status && <Badge label={SMS_STATUS[item.status][0]} tone={SMS_STATUS[item.status][1]} />}
            </span>
          </div>
        )}
      </header>
      {item.stopped && (
        <div className={css.stop}>
          <Icone icon="alert" size={18} />
          <span>Ce numéro a répondu STOP : SMS automatiques arrêtés, gestionnaire prévenu.</span>
          {item.canLift && <Bouton variant="secondary" size="sm" label="Lever le STOP" onPress={onLift} />}
        </div>
      )}
      {/* Read with the keyboard too: the arrows scroll it once it has the focus. */}
      <ol ref={thread} className={css.thread} aria-label="Échange" tabIndex={0}>
        <SmsMessages item={item} />
        {item.linked && (
          <li data-next>
            <span className={layout.hint}>Prochain SMS automatique : {item.next}</span>
          </li>
        )}
      </ol>
      {children}
    </section>
  );
}

export function SmsMessages({ item }: { item: SmsThread }) {
  return item.messages.map((message) => (
    <li key={message.id} data-out={message.direction === 'OUT' || undefined}>
      {message.automatic && <span className={layout.hint}>{message.automatic}</span>}
      <div>
        <TexteIdentifiants text={message.text} />
      </div>
      <span className={message.failed ? layout.danger : layout.hint}>{message.meta}</span>
    </li>
  ));
}
