import { templateDetail } from '@legarec/contracts';
import { Alerte, Bouton, Case, EtatListe, Onglets } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi } from '../../app/data';
import { ReminderEmailView, type useReminderEmail } from '../cases/ReminderEmail';
import { TemplateReadOnly } from '../templates/TemplatePage';
import css from './Compose.module.css';
import type { Model } from './composition';
import { LetterPreview, type useLetter } from './LetterPreview';

/** Of a grouped sending, one letter at a time. */
export interface Examples {
  position: number;
  total: number;
  onMove: (step: 1 | -1) => void;
}

/**
 * What leaves, beside the sheet: the letter of the debtor chosen, written by the API; before one is chosen, the template
 * as « Modèles de documents » shows it, with the values of an example.
 */
export function ComposePreview({
  model,
  name,
  letter,
  email,
  examples,
  marked,
  onMark,
}: {
  model: Model | undefined;
  /** The debtor whose letter is shown; null while nobody is. */
  name: string | null;
  letter: ReturnType<typeof useLetter>;
  /** The e-mail the letter is joined to; null when none leaves. */
  email: ReturnType<typeof useReminderEmail> | null;
  examples: Examples | null;
  marked: boolean;
  onMark: (marked: boolean) => void;
}) {
  const [message, setMessage] = useState(false);
  const mail = message && name !== null ? email : null;
  return (
    <section aria-label="Aperçu du document" className={css.preview}>
      <div className={css.previewHead}>
        <span className={layout.inline}>
          <strong>Aperçu</strong>
          {examples && examples.total > 0 && (
            <>
              <Bouton variant="secondary" size="sm" icon="chevron-left" iconOnly label="Destinataire précédent" onPress={() => examples.onMove(-1)} />
              <span className={layout.hint}>
                Exemple {examples.position + 1} sur {examples.total}
              </span>
              <Bouton variant="secondary" size="sm" icon="chevron-right" iconOnly label="Destinataire suivant" onPress={() => examples.onMove(1)} />
            </>
          )}
          {!examples && name === null && model && <span className={layout.hint}>Modèle « {model.name} », avec des valeurs d’exemple</span>}
        </span>
        {name !== null && !mail && <Case label="Surligner les champs remplis automatiquement" checked={marked} onToggle={onMark} />}
      </div>
      {name !== null && email && (
        <Onglets
          label="Ce qui part"
          items={[
            { label: 'Courrier joint', selected: !message, pick: () => setMessage(false) },
            { label: 'E-mail', selected: message, pick: () => setMessage(true) },
          ]}
        />
      )}
      {name !== null && mail ? (
        <ReminderEmailView email={mail} name={name} />
      ) : name !== null && model ? (
        <div className={css.paper}>
          <LetterPreview letter={letter} title={`Courrier « ${model.name} » à ${name}`} />
        </div>
      ) : examples ? (
        <Alerte tone="info" compact text="Aucun exemple à afficher pour cette sélection." />
      ) : (
        model && <ModelPreview slug={model.slug} />
      )}
      {name !== null && !mail && <p className={`${layout.hint} ${css.note}`}>Le code d’accès du débiteur est ajouté à l’envoi seulement.</p>}
    </section>
  );
}

function ModelPreview({ slug }: { slug: string }) {
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(slug)}`);
  return data ? <TemplateReadOnly key={slug} item={data} /> : <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />;
}
