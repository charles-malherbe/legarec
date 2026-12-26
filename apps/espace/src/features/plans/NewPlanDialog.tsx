import { caseList, formatCents, type CaseListItem, caseLabel } from '@legarec/contracts';
import { Alerte, Bouton, Champ, ChoixCartes, EtatListe, FenetreModale, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import { counted } from '../../shared/groupAction';

/** At most this many cases are offered at once: the search narrows the rest. */
const SHOWN = 6;
/** Nothing left to ask amicably, or a plan already running: not offered. */
const OUT = new Set(['LITIGATION', 'SETTLED', 'LOST', 'PLAN']);
const late = (item: CaseListItem) => (item.daysLate && item.daysLate > 0 ? ` · ${item.daysLate} j de retard` : '');

/**
 * « Nouvel échéancier » from Échéanciers (22/12/2026): the debtor is chosen first, then the simulator opens on it. Until
 * then it opened on the latest case without a plan, whoever the plan was for.
 */
export function NewPlanDialog({
  creditor,
  running,
  onClose,
  onPick,
}: {
  creditor: string;
  /** The cases with a plan still open: one per case, changed by « Modifier le plan ». */
  running: string[];
  onClose: () => void;
  onPick: (caseId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const [chosen, setChosen] = useState('');
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['/cases/search', search, 'new-plan', creditor],
    queryFn: () =>
      api(caseList, `/cases/search?${new URLSearchParams({ creditor, status: 'all', officer: 'all' })}`, { method: 'POST', body: { query: search } }),
    placeholderData: keepPreviousData,
  });
  const eligible = (data?.items ?? [])
    .filter((item) => item.canAct && item.amount > 0 && !OUT.has(item.status) && !running.includes(item.id))
    .sort((a, b) => (b.daysLate ?? -1) - (a.daysLate ?? -1));
  const shown = eligible.slice(0, SHOWN);
  const picked = shown.find((item) => item.id === chosen);
  return (
    <FenetreModale open size="form" title="Nouvel échéancier" description="Choisissez le débiteur à qui le proposer." onClose={onClose}>
      <form
        className={layout.stack}
        onSubmit={(event) => {
          event.preventDefault();
          if (picked) onPick(picked.id);
        }}
      >
        <Champ
          type="search"
          label="Débiteur"
          placeholder="Nom, SIRET, référence…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setChosen('');
          }}
        />
        {error ? (
          <EtatListe kind="error" compact onAction={() => void refetch()} />
        ) : isPending ? (
          <EtatListe kind="loading" compact />
        ) : shown.length === 0 ? (
          <Alerte
            tone="info"
            compact
            text={search ? 'Aucun dossier sans échéancier ne correspond à cette recherche.' : 'Aucun dossier ne peut recevoir d’échéancier.'}
          />
        ) : (
          <>
            <ChoixCartes
              label={search ? 'Résultats' : 'Les plus en retard'}
              value={chosen}
              options={shown.map((item) => ({
                value: item.id,
                label: item.name,
                hint: `${caseLabel(item.identifier, item.reference)} · ${item.creditor} · ${formatCents(item.amount, { decimals: 'never' })}${late(item)}`,
              }))}
              onChange={setChosen}
            />
            {eligible.length > SHOWN && <p className={layout.muted}>{counted(eligible.length - SHOWN, 'autre')} : précisez la recherche.</p>}
          </>
        )}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton type="submit" label="Continuer" disabled={!picked} />
        </div>
      </form>
    </FenetreModale>
  );
}
