import { formatCents, letterPreview, SENDING_REFUSALS, type LetterPreview as Seen } from '@legarec/contracts';
import { AffichageCompact, Alerte, EtatListe, PageA4 } from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { api } from '../../app/api';
import { framed } from '../templates/framed';
import css from './Documents.module.css';

export interface LetterAsked {
  template: string;
  caseId: string;
  channel: string;
  delay: number;
  highlight: boolean;
}

/** Why the letter cannot be written, as a sentence. */
export const refusalText = (refusal: NonNullable<Seen['refusal']>) =>
  refusal === 'UNREADABLE_MESSAGE'
    ? 'Ce courrier ne peut pas être écrit : une valeur demandée par le modèle manque dans le dossier.'
    : `Ce courrier ne peut pas partir : ${SENDING_REFUSALS[refusal]}.`;

/**
 * The very letter that would leave (26/12/2026), written by the API with the published template and the figures of the case,
 * asked again at each choice; null while no debtor is chosen. The words are in the body, nothing in the address.
 */
export function useLetter(asked: LetterAsked | null) {
  return useQuery({
    queryKey: ['letter-preview', asked],
    queryFn: () => api(letterPreview, '/documents/compose/preview', { method: 'POST', body: asked }),
    enabled: asked !== null,
    // The letter before stays in place while the next one is written; none is kept long, it names a debtor.
    placeholderData: keepPreviousData,
    gcTime: 60_000,
    retry: false,
  });
}

export function LetterPreview({ letter, title }: { letter: ReturnType<typeof useLetter>; title: string }) {
  const compact = use(AffichageCompact);
  const { data, error, isPlaceholderData, refetch } = letter;
  if (error)
    return (
      <EtatListe
        kind="error"
        title="Aperçu indisponible"
        text="Le courrier n’a pas pu être affiché. Le brouillon et l’envoi restent possibles."
        onAction={() => void refetch()}
      />
    );
  if (!data) return <EtatListe kind="loading" />;
  if (data.html === null) return <Alerte tone="warning" compact text={data.refusal ? refusalText(data.refusal) : 'Aucun aperçu pour ce courrier.'} />;
  return (
    <div className={css.letter} data-waiting={isPlaceholderData || undefined} aria-busy={isPlaceholderData} tabIndex={compact ? 0 : undefined}>
      <PageA4 title={`${title}${data.amount === null ? '' : `, ${formatCents(data.amount)}`}`} srcDoc={framed(data.html)} />
    </div>
  );
}
