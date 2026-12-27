import { billingPreview } from '@legarec/contracts';
import { Alerte, Bouton, EtatListe, PageA4, useDebouncedValue, useFenetre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '../../app/api';
import { framed } from '../templates/framed';
import css from './Billing.module.css';

/** The values of Paramètres › Cabinet a document prints, as that page names them. */
export const FIRM_LABELS: Record<string, string> = {
  name: 'Nom du cabinet',
  address: 'Adresse',
  phone: 'Téléphone',
  siren: 'SIREN',
  vat: 'N° TVA',
  rcs: 'Capital et RCS',
  legalForm: 'Forme juridique',
  lateRate: 'Taux des pénalités de retard',
};

/**
 * The very document that would be issued (27/12/2026), written by the API with the template in service, as its PDF, and
 * asked again a moment after what is typed. It replaces a drawing of the screen, which said other words than the PDF.
 */
export function DocumentPreview({
  label,
  title,
  path,
  body,
  children,
}: {
  /** Names the part of the screen: « Aperçu du document », « Aperçu de l’avoir ». */
  label: string;
  /** Names the page: « Facture FA-2026-0118 ». */
  title: string;
  path: '/billing/preview' | '/credit-notes/preview';
  /** What is typed; null while there is no one to bill. */
  body: object | null;
  children?: ReactNode;
}) {
  const openWindow = useFenetre();
  const typed = body && JSON.stringify(body);
  const [asked] = useDebouncedValue(typed, 400);
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: ['billing-preview', path, asked],
    queryFn: () => api(billingPreview, path, { method: 'POST', body: JSON.parse(asked!) as object }),
    enabled: asked !== null,
    // The page before stays in place while the next one is written; none is kept long, it names a client.
    placeholderData: keepPreviousData,
    gcTime: 60_000,
    retry: false,
  });
  const waiting = isPlaceholderData || typed !== asked;
  const page = data && <PageA4 title={title} srcDoc={framed(data.html)} />;
  return (
    <section aria-label={label} className={css.preview}>
      <div className={layout.between}>
        <strong>Aperçu</strong>
        <Bouton
          variant="secondary"
          size="sm"
          label="Agrandir"
          disabled={!page || Boolean(error) || typed === null}
          onPress={() => openWindow({ id: 'apercu-facturation', title, content: <div className={css.paper}>{page}</div> })}
        />
      </div>
      {typed !== null && !error && data && data.missing.length > 0 && (
        <Alerte
          tone="warning"
          compact
          text={`À compléter avant d’émettre : ${data.missing.map((item) => FIRM_LABELS[item] ?? item).join(', ')}.`}
          actionLabel="Ouvrir Paramètres › Cabinet"
          actionHref="/parametres/cabinet"
        />
      )}
      <div className={css.paper}>
        {typed === null ? (
          <Alerte tone="info" compact text="Choisissez un client pour voir le document." />
        ) : error ? (
          <EtatListe
            kind="error"
            title="Aperçu indisponible"
            text="Le document n’a pas pu être affiché. Le brouillon et l’émission restent possibles."
            onAction={() => void refetch()}
          />
        ) : page ? (
          <div className={css.page} data-waiting={waiting || undefined} aria-busy={waiting}>
            {page}
          </div>
        ) : (
          <EtatListe kind="loading" />
        )}
      </div>
      {children}
      <span className={layout.hint}>Le client reçoit ce même document en PDF. Son numéro est provisoire jusqu’à l’émission.</span>
    </section>
  );
}
