import { caseDetail, EMAIL_CHECK_LABELS, emailText, formatDate, type CaseDetail, type EmailCheckVerdict } from '@legarec/contracts';
import { Bouton, Statut, useToast, type Tone } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';

type Contact = CaseDetail['contacts'][number];
type InvalidEmail = CaseDetail['invalidEmails'][number];

const TONES: Record<EmailCheckVerdict, Tone> = { VALID: 'success', INVALID: 'danger', DISPOSABLE: 'warning', RISKY: 'warning', UNKNOWN: 'warning' };
/** Hunter.io answers through the worker in a few seconds: the page reads the case again meanwhile, half a minute at most. */
const WAIT_MS = 30_000;
const EVERY_MS = 3_000;
/** Why nothing was asked, in the words of the firm. */
const REFUSALS: Record<string, string> = {
  EMAIL_CHECKS_SPENT: 'Plus aucune vérification ce mois-ci : le nombre prévu dans Paramètres techniques est atteint.',
  EMAIL_CHECKS_OFF: 'La vérification des e-mails n’est pas en service : rien n’a été demandé.',
  CHANGED: 'Cette adresse vient d’être écartée des envois : la page est à jour.',
  TOO_MANY: 'Trop de vérifications demandées en une heure : réessayez plus tard.',
};

/**
 * What the page says of an address (13/12/2026): what Hunter.io said of it, in place of « Non vérifié »; beside
 * « Vérifié » when a colleague confirmed it and Hunter.io finds it throwaway or missing (its doubt alone adds nothing).
 */
export function addressStates(contact: Contact): { label: string; tone: Tone }[] {
  const colleague: { label: string; tone: Tone } = contact.verified ? { label: 'Vérifié', tone: 'success' } : { label: 'Non vérifié', tone: 'warning' };
  const check = contact.kind === 'EMAIL' ? contact.check : null;
  if (!check) return [colleague];
  const said = {
    label: check.verdict === 'VALID' ? `Adresse vérifiée le ${formatDate(check.on)}` : EMAIL_CHECK_LABELS[check.verdict],
    tone: TONES[check.verdict],
  };
  if (!contact.verified || check.verdict === 'VALID') return [said];
  return check.verdict === 'INVALID' || check.verdict === 'DISPOSABLE' ? [colleague, said] : [colleague];
}

/** Worth asking Hunter.io: never asked, or it could not tell. A colleague's confirmation spends no credit. */
export const mayCheck = (contact: Contact) => contact.kind === 'EMAIL' && !contact.verified && (!contact.check || contact.check.verdict === 'UNKNOWN');

const said = (check: Contact['check']) => (check ? `${check.verdict} ${check.on}` : 'none');

/**
 * « Vérifier l'adresse »: the case is read again every three seconds until the address shows what Hunter.io said, or
 * leaves the list when it is set aside; half a minute at most, the answer then shows at the next visit.
 */
export function useEmailCheck(caseId: string) {
  const [awaited, setAwaited] = useState<{ id: string; before: string } | null>(null);
  useApi(caseDetail, `/cases/${caseId}`, {
    enabled: awaited !== null,
    refetchInterval: (query) => {
      const contact = awaited && query.state.data?.contacts.find((item) => item.id === awaited.id);
      return contact && said(contact.check) === awaited.before ? EVERY_MS : false;
    },
  });
  useEffect(() => {
    if (!awaited) return;
    const timer = setTimeout(() => setAwaited(null), WAIT_MS);
    return () => clearTimeout(timer);
  }, [awaited]);
  return {
    waiting: (contact: Contact) => awaited?.id === contact.id && said(contact.check) === awaited.before,
    asked: (contact: Contact) => setAwaited({ id: contact.id, before: said(contact.check) }),
    /** The address asked about, set aside meanwhile: it leaves the list, so it is said aloud. */
    setAside: (data: CaseDetail) => {
      const gone = awaited && data.invalidEmails.find((item) => item.id === awaited.id && item.cause === 'CHECK');
      return gone ? `${emailText(gone.value)} : adresse invalide selon Hunter.io, écartée des envois automatiques.` : '';
    },
  };
}

/** « Vérifier l'adresse »: the address alone goes to Hunter.io, by the worker; one verification of the month. */
export function EmailCheckButton({ caseId, contact, onAsked }: { caseId: string; contact: Contact; onAsked: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true);
    try {
      await change(`/cases/${caseId}/coordinates/${contact.id}/check`);
      onAsked();
      toast({ message: 'Vérification demandée : le résultat s’affiche dans quelques secondes.' });
    } catch (failure) {
      const code = failure instanceof ApiError ? (failure.body as { code?: string } | null)?.code : undefined;
      toast({ message: REFUSALS[code ?? ''] ?? 'La vérification n’a pas pu être demandée : réessayez.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Bouton
      variant="ghost"
      size="xs"
      icon="check-circle"
      label="Vérifier l’adresse"
      ariaLabel={`Vérifier l’adresse ${emailText(contact.value)}`}
      loading={busy}
      onPress={() => void ask()}
    />
  );
}

/** « Utiliser quand même »: an address Hunter.io called invalid, back in the automatic sendings; said in the history. */
export function UseAnyway({ caseId, address }: { caseId: string; address: InvalidEmail }) {
  const change = useChange();
  const toast = useToast();
  const path = `/cases/${caseId}/coordinates/${address.id}`;
  const restore = async () => {
    try {
      await change(path, { method: 'PUT', body: { status: 'UNVERIFIED' } });
    } catch {
      return toast({ message: 'L’adresse n’a pas pu être remise en service : réessayez.', tone: 'danger' });
    }
    toast({
      message: 'Adresse remise en service : les envois automatiques peuvent de nouveau l’utiliser.',
      undo: () =>
        void change(path, { method: 'PUT', body: { status: 'INVALID' } }).catch(() => toast({ message: 'L’annulation n’a pas abouti.', tone: 'danger' })),
    });
  };
  return (
    <Bouton
      variant="ghost"
      size="xs"
      label="Utiliser quand même"
      ariaLabel={`Utiliser quand même ${emailText(address.value)}`}
      onPress={() => void restore()}
    />
  );
}

/** While Hunter.io is asked (inside the region of the address that says it aloud). */
export const Checking = () => <Statut label="Vérification en cours" tone="info" pulse />;
