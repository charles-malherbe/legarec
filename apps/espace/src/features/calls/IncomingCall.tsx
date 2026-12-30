import { Bouton, useShortcut, TexteIdentifiants } from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { companyName, fullName, incomingCall as incoming, phoneText, caseLabel } from '@legarec/contracts';
import { useApi } from '../../app/data';
import { useCallsChange } from './callsDemo';
import css from './Calls.module.css';
import layout from '@legarec/ui/layout.module.css';

/**
 * How often a ringing call is asked for: the API keeps it two minutes, until it is answered or declined, and gives it to the
 * extension it rings on. Asked while the page is in front only, as every polling of TanStack Query.
 */
export const INCOMING_POLL_MS = 5_000;

/** A call from a known number opens the debtor's file as soon as it is answered. */
export function IncomingCall() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const change = useCallsChange();
  const data = useApi(incoming, '/calls/incoming', { refetchInterval: INCOMING_POLL_MS }).data?.call;
  const close = () => {
    // A reading on its way would open the window again until the API knows the call is taken.
    void client.cancelQueries({ queryKey: ['/calls/incoming'] });
    client.setQueryData(['/calls/incoming'], { call: null });
  };
  const answer = () => {
    if (!data) return;
    close();
    void change('/calls/incoming', { method: 'PUT', body: { answered: true } });
    void navigate(`/debiteurs/${data.caseId}`);
  };
  const decline = () => {
    close();
    void change('/calls/incoming', { method: 'PUT', body: { answered: false } });
  };
  useShortcut((event) => {
    if (!data) return;
    const key = event.key.toLowerCase();
    if (key === 'd') {
      event.preventDefault();
      answer();
    } else if (key === 'x') {
      event.preventDefault();
      decline();
    }
  });
  if (!data) return null;
  return (
    <div data-dark role="alertdialog" aria-labelledby="appel-entrant" className={css.incoming}>
      <div className={layout.text}>
        <span className={css.onDarkMuted}>Appel entrant · 3CX · file Recouvrement (800)</span>
        <strong id="appel-entrant">{fullName(data.name)}</strong>
        <span className={css.onDark}>
          {/* The number of a ringing call stays text: it is answered with « Décrocher », not dialled. */}
          {companyName(data.company)} · {phoneText(data.phone)}
        </span>
      </div>
      <div className={css.incomingBox}>
        <span className={css.onDark}>
          <TexteIdentifiants text={caseLabel(data.siret, `Dossier ${data.reference}`)} /> · {companyName(data.creditor)}
        </span>
        <span className={css.onDarkMuted}>{data.last}</span>
      </div>
      <div className={layout.inline}>
        <Bouton variant="dark" size="lg" label="Refuser" kbd="X" onPress={decline} />
        <Bouton variant="success" size="lg" label="Décrocher" kbd="D" onPress={answer} />
      </div>
    </div>
  );
}
