import { documentCases, type DocumentCase, type DocumentItem, caseLabel } from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import { Bouton, Champ, EtatListe, TexteIdentifiants, useConfirm, useToast, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import { useChange } from '../../app/data';
import css from './Documents.module.css';

/**
 * « Rattacher à un dossier » (06/12/2026): a document to file joins an open case one acts on, found by its debtor, its
 * SIRET, its reference or the number of an invoice (in the body of the request, never in the URL), after a confirmation
 * that sums it up. The API checks it all again; the histories of the case and of the document say it, and the audit.
 */
export function AttachToCase({ item }: { item: DocumentItem }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query.trim(), 250);
  const path = `/documents/${encodeURIComponent(item.id)}/cases`;
  const { data, error, refetch } = useQuery({
    queryKey: [path, search],
    queryFn: () => api(documentCases, path, { method: 'POST', body: { query: search } }),
    enabled: open && search.length > 1,
  });
  const panel = `rattacher-${item.id}`;
  const attach = (chosen: DocumentCase) =>
    confirm({
      title: `Rattacher ce document au dossier ${chosen.debtor} ?`,
      body: 'Le document rejoint le dossier et quitte « À classer ». L’historique du dossier, celui du document et le journal d’audit le notent.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Dossier', v: `${chosen.debtor} · ${caseLabel(chosen.identifier, chosen.reference)}` },
        { k: 'Créancier', v: chosen.creditor },
      ],
      onConfirm: async () => {
        try {
          await change(`/documents/${encodeURIComponent(item.id)}/attach`, { body: { caseId: chosen.id } });
        } catch (failure) {
          // Filed by someone else meanwhile, or a case closed since: the list is read again, nothing was filed.
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          toast({ message: 'Le document ou le dossier a changé entre-temps : rien n’a été rattaché.' });
          return;
        }
        toast({ message: `Document rattaché au dossier ${chosen.debtor}.` });
      },
    });
  return (
    <>
      <Bouton variant="secondary" label="Rattacher à un dossier" expanded={open} controls={panel} onPress={() => setOpen((value) => !value)} />
      {open && (
        <div id={panel} className={`${css.panel} ${layout.stack}`}>
          <Champ
            label="Dossier"
            type="search"
            value={query}
            placeholder="Débiteur, SIRET, référence ou n° de facture"
            help="Parmi les dossiers ouverts sur lesquels vous agissez."
            onChange={setQuery}
          />
          {search.length > 1 &&
            (!data ? (
              <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} count={2} compact />
            ) : data.items.length === 0 ? (
              <EtatListe
                kind="noresult"
                title="Aucun dossier"
                text="Aucun dossier ouvert sur lequel vous agissez ne correspond à cette recherche."
                onAction={() => setQuery('')}
                compact
              />
            ) : (
              <ul className={css.cases} aria-label="Dossiers proposés">
                {data.items.map((entry) => (
                  <li key={entry.id} className={layout.between}>
                    <span className={layout.text}>
                      <strong className={layout.strong}>{entry.debtor}</strong>
                      <span className={layout.hint}>
                        <TexteIdentifiants text={caseLabel(entry.identifier, entry.reference)} /> · {entry.creditor}
                      </span>
                    </span>
                    <Bouton variant="secondary" size="sm" label="Rattacher" ariaLabel={`Rattacher à ${entry.debtor}`} onPress={() => attach(entry)} />
                  </li>
                ))}
              </ul>
            ))}
        </div>
      )}
    </>
  );
}
