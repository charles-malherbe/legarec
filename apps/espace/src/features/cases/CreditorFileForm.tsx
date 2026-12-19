import {
  companyName,
  CREDITOR_FILE_COMMENTS_MAX,
  CREDITOR_FILE_FAILURES,
  creditorFileAsked,
  creditorFileComments,
  creditorFileState,
  formatDateTime,
  fullName,
  type CaseCommentItem,
  type CaseDetail,
} from '@legarec/contracts';
import { Alerte, Bouton, Carte, Case, EtatListe, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useCaseComments } from './CaseComments';

/** Once a second, a minute at most: the worker writes the file in a few seconds. */
const TRIES = 60;
const LATE = 'Le dossier n’est pas encore prêt. Il apparaîtra dans la liste des documents dès qu’il sera écrit.';
const FAILED = 'Le dossier n’a pas pu être préparé. Réessayez dans un instant.';
const about = (item: CaseCommentItem) => (item.invoiceNumber ? `Facture ${item.invoiceNumber}` : 'Le débiteur');

/**
 * « Préparer le dossier pour le créancier » (question 485, 18/12/2026): the PDF of the case, filed among its documents and
 * shared afterwards, once read. The internal comments stay out: « Inclure des commentaires internes » lists them, none
 * checked, and each is chosen by itself.
 */
export function CreditorFileForm({ data, onReady, onClose }: { data: CaseDetail; onReady: (documentId: string) => void; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const comments = useCaseComments(data.id);
  const [including, setIncluding] = useState(false);
  // By its version as well: a comment changed since it was checked is no longer the one chosen.
  const [chosen, setChosen] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ tone: 'danger' | 'info'; text: string } | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const items = comments.data?.items ?? [];
  const isChosen = (item: CaseCommentItem) => chosen.has(item.id) && chosen.get(item.id) === item.editedAt;
  const picked = including ? items.filter(isChosen) : [];
  const toggle = (item: CaseCommentItem, on: boolean) =>
    setChosen((before) => {
      const next = new Map(before);
      if (on) next.set(item.id, item.editedAt);
      else next.delete(item.id);
      return next;
    });
  const tooMany = picked.length > CREDITOR_FILE_COMMENTS_MAX;

  /** A comment changed or deleted: read again, and chosen again. */
  const changed = async () => {
    setChosen(new Map());
    setProblem({ tone: 'danger', text: CREDITOR_FILE_FAILURES.CHANGED });
    await comments.refetch();
  };
  const prepare = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const base = `/cases/${data.id}/creditor-files`;
      const { id } = await api(creditorFileAsked, base, {
        method: 'POST',
        body: { comments: picked.map((item) => ({ id: item.id, editedAt: item.editedAt })) },
      });
      for (let attempt = 0; attempt < TRIES && open.current; attempt += 1) {
        const state = await api(creditorFileState, `${base}/${id}`);
        if (state.status === 'READY' && state.documentId) {
          await client.invalidateQueries();
          toast({ message: 'Dossier prêt : relisez-le, puis partagez-le au créancier.' });
          if (open.current) onReady(state.documentId);
          return;
        }
        if (state.status === 'FAILED') {
          if (state.failure === 'CHANGED') await changed();
          else setProblem({ tone: 'danger', text: state.failure ? CREDITOR_FILE_FAILURES[state.failure] : FAILED });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      setProblem({ tone: 'info', text: LATE });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await changed();
      else setProblem({ tone: 'danger', text: FAILED });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Carte
      title="Préparer le dossier pour le créancier"
      description="Un PDF avec les factures, les paiements reçus, le solde, l’échéancier et les actions que le créancier voit déjà dans son espace."
      actionLabel="Fermer"
      onAction={onClose}
    >
      <div className={layout.stack}>
        <Alerte
          tone="info"
          compact
          text={`Le PDF est classé dans ce dossier sans être partagé : relisez-le, puis « Partager au créancier » le montre à ${companyName(data.creditor)}.`}
        />
        <Case
          checked={including}
          disabled={busy}
          label="Inclure des commentaires internes"
          description="Par défaut, aucun n’y figure. Choisissez un par un ceux que le créancier pourra lire ; le nom de leur auteur n’est pas écrit."
          onToggle={setIncluding}
        />
        {including &&
          (comments.isPending ? (
            <EtatListe kind="loading" compact />
          ) : comments.error ? (
            <EtatListe kind="error" compact onAction={() => void comments.refetch()} />
          ) : items.length === 0 ? (
            <EtatListe compact title="Aucun commentaire" text="Ce dossier n’a aucun commentaire interne." />
          ) : (
            <ul className={layout.list} aria-label="Commentaires à inclure">
              {items.map((item) => (
                <li key={item.id}>
                  <Case
                    checked={isChosen(item)}
                    disabled={busy}
                    label={`${about(item)} · ${formatDateTime(item.createdAt)} · ${fullName(item.author)}`}
                    description={item.text}
                    identifiers={item.invoiceNumber ? [item.invoiceNumber] : undefined}
                    onToggle={(on) => toggle(item, on)}
                  />
                </li>
              ))}
            </ul>
          ))}
        {tooMany && <Alerte tone="warning" compact text={`${CREDITOR_FILE_COMMENTS_MAX} commentaires au plus dans un dossier.`} />}
        {problem && <Alerte tone={problem.tone} compact text={problem.text} />}
        <span role="status" className={layout.hint}>
          {creditorFileComments(picked.length)}
        </span>
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Préparer le PDF" loading={busy} disabled={tooMany} onPress={() => void prepare()} />
        </div>
      </div>
    </Carte>
  );
}
