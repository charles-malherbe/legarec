import { templateDetail } from '@legarec/contracts';
import { EtatListe } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';
import { TemplateReadOnly } from './TemplatePage';
import templates from './Templates.module.css';

/**
 * « Afficher » of Paramètres and « Aperçu » of the template kit: the template in read only, with the merge fields of an
 * example, never a real case, in a window (18/12/2026): a letter, a registered letter, an invoice, a quote or a contract as an
 * A4 page; an e-mail or an SMS as it leaves. `kit`: without what a hidden template keeps doing, which only Paramètres hides.
 */
export function TemplatePreview({ id, kit }: { id: string; kit?: boolean }) {
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(id)}`);
  return (
    <section aria-label="Aperçu en lecture seule" className={`${layout.stack} ${templates.apercu}`}>
      {data ? (
        <>
          <span className={layout.hint}>Lecture seule, avec les valeurs d’exemple de « {data.samples[0]?.label ?? 'l’aperçu'} ».</span>
          {!kit && data.whileHidden && <span className={layout.hint}>{data.whileHidden}</span>}
          <TemplateReadOnly item={data} />
        </>
      ) : (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      )}
    </section>
  );
}
