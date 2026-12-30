import { caseList, formatCents, type CaseListItem, caseLabel } from '@legarec/contracts';
import { Alerte, Bouton, Case, Champ, ChoixCartes, FenetreModale, useConfirm, useDebouncedValue, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

/** At most this many cases are offered at once: the search narrows the rest. */
const SHOWN = 6;
/** A case in these states cannot go to litigation (the API refuses it): it is not offered. */
const OUT = new Set(['LITIGATION', 'SETTLED', 'LOST', 'PLAN']);

/** What the API answers when it refuses the transfer, said to the colleague. */
const REFUSALS: Record<string, string> = {
  ALREADY_IN_LITIGATION: 'Ce dossier est déjà au contentieux.',
  CASE_CLOSED: 'Ce dossier est clos : il ne peut plus passer au contentieux.',
  PLAN_IN_PROGRESS: 'Un échéancier est en cours sur ce dossier : il doit être annulé ou terminé avant le contentieux.',
  LITIGATION_CLOSED: 'Une procédure a déjà été close pour ce dossier.',
  CHANGED: 'Le dossier vient de changer : choisissez-le à nouveau.',
};

const late = (item: CaseListItem) => (item.daysLate && item.daysLate > 0 ? ` · ${item.daysLate} j de retard` : '');

/**
 * « Transférer un dossier » from the Contentieux page (21/12/2026): the case is found, the reason written and the agreement
 * of the creditor noted in a window, without leaving the page. The most overdue cases are offered first.
 */
export function TransferToLitigation({ onClose, onDone }: { onClose: () => void; onDone: (caseId: string) => void }) {
  const change = useChange();
  const toast = useToast();
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const [chosen, setChosen] = useState('');
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState('');
  const { data, isPending, error } = useQuery({
    queryKey: ['/cases/search', search, 'litigation'],
    queryFn: () => api(caseList, '/cases/search?creditor=all&status=all&officer=all', { method: 'POST', body: { query: search } }),
    placeholderData: keepPreviousData,
  });
  const eligible = (data?.items ?? []).filter((item) => item.canAct && !OUT.has(item.status)).sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1));
  const shown = eligible.slice(0, SHOWN);
  const picked = eligible.find((item) => item.id === chosen);
  const ready = Boolean(picked) && reason.trim().length > 0 && !sending;
  const transfer = async (item: CaseListItem) => {
    setSending(true);
    setRefused('');
    try {
      await change('/cases/litigation', { body: { ids: [item.id], reason: reason.trim(), consentReceived: consent } });
      toast({ message: `${item.name} est transmis au contentieux.` });
      onDone(item.id);
    } catch (failure) {
      const code = failure instanceof ApiError ? (failure.body as { code?: string } | null)?.code : undefined;
      if (failure instanceof ApiError && failure.status === 403) setRefused('Ce dossier est suivi par un collègue : vous ne pouvez pas le transférer.');
      else if (code && REFUSALS[code]) setRefused(REFUSALS[code]);
      else setRefused('Le transfert n’a pas abouti. Réessayez dans un instant.');
      if (code === 'CHANGED' || code === 'ALREADY_IN_LITIGATION' || code === 'CASE_CLOSED') setChosen('');
    } finally {
      setSending(false);
    }
  };
  /** A procedure engages: the summary is confirmed before anything is sent (CLAUDE.md, « Confirm avec récapitulatif »). */
  const send = () => {
    if (!picked || !ready) return;
    confirm({
      tone: 'danger',
      title: `Passer ${picked.name} en contentieux ?`,
      body: 'Les relances amiables s’arrêtent. Quand le mandat du créancier exige son accord écrit, aucune étape qui engage des frais n’est possible avant que cet accord soit noté.',
      details: [
        { k: 'Débiteur', v: picked.name },
        { k: 'Dossier', v: caseLabel(picked.identifier, picked.reference) },
        { k: 'Créancier', v: picked.creditor },
        { k: 'Montant dû', v: formatCents(picked.amount) },
        { k: 'Motif', v: reason.trim() },
        { k: 'Accord du créancier', v: consent ? 'Reçu' : 'À noter si le mandat l’exige' },
      ],
      confirmLabel: 'Passer en contentieux',
      onConfirm: () => transfer(picked),
    });
  };
  return (
    <FenetreModale open size="form" title="Transférer un dossier au contentieux" description="Les relances amiables du dossier s’arrêtent." onClose={onClose}>
      <form
        className={layout.stack}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Champ
          type="search"
          label="Dossier"
          placeholder="Débiteur, SIRET, référence…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setChosen('');
          }}
        />
        {error ? (
          <Alerte tone="danger" title="Les dossiers n’ont pas pu être chargés." />
        ) : isPending ? (
          <p className={layout.muted}>Chargement des dossiers…</p>
        ) : shown.length === 0 ? (
          <p className={layout.muted}>
            {search ? 'Aucun dossier à transférer ne correspond à cette recherche.' : 'Aucun dossier ne peut passer au contentieux.'}
          </p>
        ) : (
          <>
            <ChoixCartes
              label={search ? 'Résultats' : 'Les plus en retard'}
              value={chosen}
              options={shown.map((item) => ({
                value: item.id,
                label: item.name,
                hint: `${caseLabel(item.identifier, item.reference)} · ${item.creditor} · ${formatCents(item.amount, { decimals: 'never' })} · ${item.statusLabel}${late(item)}`,
              }))}
              onChange={(value) => {
                setChosen(value);
                setRefused('');
              }}
            />
            {eligible.length > SHOWN && (
              <p className={layout.muted}>
                {eligible.length - SHOWN} autre{eligible.length - SHOWN > 1 ? 's' : ''} dossier{eligible.length - SHOWN > 1 ? 's' : ''} : précisez la recherche.
              </p>
            )}
          </>
        )}
        <Champ type="textarea" label="Motif du passage en contentieux" value={reason} maxLength={500} rows={3} onChange={setReason} />
        <Case
          checked={consent}
          label="Accord écrit du créancier reçu"
          description="Pour les créanciers dont le mandat exige un accord écrit. Sans cette case, l’accord reste à noter dans Contentieux."
          onToggle={setConsent}
        />
        {refused && <Alerte tone="danger" title={refused} />}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton type="submit" variant="danger" label="Transférer au contentieux" loading={sending} disabled={!ready} />
        </div>
      </form>
    </FenetreModale>
  );
}
