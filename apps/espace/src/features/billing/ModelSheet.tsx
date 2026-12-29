import { templateRender } from '@legarec/contracts';
import { Alerte, EtatListe, PageA4 } from '@legarec/ui';
import { useApi } from '../../app/data';
import { framed } from '../templates/framed';
import css from './Sheet.module.css';

/**
 * The template in service with its example values (29/12/2026, « Afficher le modèle même si aucun document à émettre ou
 * corriger »): what the sheet shows when there is nothing yet to fill it with. Read only, and said to be an example.
 */
export function ModelSheet({ templateId, name, title, text }: { templateId: string; name: string; title: string; text: string }) {
  const { data, error, refetch } = useApi(templateRender, `/templates/${templateId}/render`);
  return (
    <>
      <Alerte tone="info" title={title} text={text} />
      {data ? (
        <div className={`${css.page} ${css.model}`}>
          <PageA4 title={`${name}, modèle avec des valeurs d’exemple`} srcDoc={framed(data.html)} />
        </div>
      ) : (
        <EtatListe kind={error ? 'error' : 'loading'} title={error ? 'Modèle indisponible' : undefined} onAction={() => void refetch()} />
      )}
    </>
  );
}
