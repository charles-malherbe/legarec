import { checkLine, type TemplateCheck } from '@legarec/contracts';
import { Alerte, Bouton, Carte, ChampChoix, Differences, EditeurCode, Icone, Interrupteur, Onglets, useConfirm, type EditeurCodeHandle } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import css from './Templates.module.css';

/** A field offered by « Insérer un champ de fusion »: what it writes, and whether `@root.` reaches it from inside a loop. */
export interface Insertable {
  value: string;
  label: string;
  hint?: string;
  /** Written as it is outside a loop. */
  text: string;
  /** A field of the document, read from inside `{{#each}}` with `@root.`; false for a field of the item of a list. */
  rooted: boolean;
}
/** What the API answers on the text being written: the report of an import, and the preview once accepted. */
export interface DraftAnswer {
  accepted: boolean;
  checks: TemplateCheck[];
}

/** Inside a loop at the cursor: more `{{#each` opened before it than closed. */
const inLoop = (before: string) => (before.match(/\{\{#each\b/gu)?.length ?? 0) > (before.match(/\{\{\/each\s*\}\}/gu)?.length ?? 0);

/** What a check names, to select it on its line: the fields, blocks and tags quoted in its detail, the editor taking the first there. */
export const partsOf = (check: TemplateCheck) =>
  [...`${check.detail} ${check.label}`.matchAll(/\{\{[^}]*\}\}|<[a-z!][^>\s]*|(?<=attribut )[a-z-]+/giu)]
    .map((match) => match[0])
    // A field named before the blocks around it and the way to write it: « {{case.deadline}} » before « {{/each}} ».
    .sort((a, b) => Number(/^\{\{[#/@]|@root/u.test(a)) - Number(/^\{\{[#/@]|@root/u.test(b)));

/**
 * The report of the checks, each point with its line (14/12/2026): « Ligne 43 » leads the editor to it, or opens the editor
 * there when the file was imported. The points passed are counted rather than listed while something is to correct.
 */
export function ChecksList({ checks, onLine }: { checks: TemplateCheck[]; onLine?: (line: number, parts: string[]) => void }) {
  const problems = checks.filter((check) => check.level !== 'OK');
  const passed = checks.length - problems.length;
  const shown = problems.length > 0 ? problems : checks;
  return (
    <ul className={css.checks}>
      {shown.map((check) => {
        const line = checkLine(check);
        return (
          <li key={check.label + check.detail}>
            <Icone
              icon={check.level === 'OK' ? 'check' : check.level === 'WARNING' ? 'alert' : 'x'}
              size={16}
              color={`var(--${{ OK: 'success', WARNING: 'warning', ERROR: 'danger' }[check.level]}-fg)`}
            />
            <span className={`${layout.text} ${layout.grow}`}>
              <span>
                {check.level === 'WARNING' && 'Alerte : '}
                {check.level === 'ERROR' && 'Erreur : '}
                {check.label}
              </span>
              {check.detail && <span className={layout.hint}>{check.detail}</span>}
            </span>
            {line !== null && onLine && (
              <Bouton
                variant="link"
                size="sm"
                label={`Ligne ${line}`}
                ariaLabel={`Aller à la ligne ${line} : ${check.label}`}
                onPress={() => onLine(line, partsOf(check))}
              />
            )}
          </li>
        );
      })}
      {problems.length > 0 && passed > 0 && (
        <li>
          <Icone icon="check" size={16} color="var(--success-fg)" />
          <span className={layout.hint}>
            {passed} point{passed > 1 ? 's' : ''} conforme{passed > 1 ? 's' : ''}
          </span>
        </li>
      )}
    </ul>
  );
}

/**
 * « Modifier dans l’espace » (request of the user, 14/12/2026): the file of a template written here rather than downloaded,
 * changed elsewhere and imported. The text is checked by the API as one writes (the same report as an import, each error with
 * its line), previewed once accepted, and compared with the version in service. « Enregistrer et contrôler » imports it:
 * the same checks again, then the same submission and the same validation as a file deposited.
 */
export function TemplateEditor<D extends DraftAnswer>({
  name,
  initial,
  current,
  currentVersion,
  fields,
  draft,
  draftKey,
  preview,
  previewTools,
  start,
  onSave,
  onClose,
}: {
  name: string;
  initial: string;
  current: string;
  currentVersion: number;
  fields: Insertable[];
  /** Asks the API for the report and the preview of a text. */
  draft: (source: string) => Promise<D>;
  /** What else the preview depends on (the example, « Repérer les champs »). */
  draftKey: readonly unknown[];
  preview: (answer: D | undefined) => ReactNode;
  previewTools?: ReactNode;
  /** Where to show first: the first error of a file imported, and what it names. */
  start?: { line: number; parts: string[] } | null;
  onSave: (source: string) => Promise<void>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const editor = useRef<EditeurCodeHandle>(null);
  const tabs = useId();
  const [source, setSource] = useState(initial);
  const [insert, setInsert] = useState('');
  const [tab, setTab] = useState<'apercu' | 'changements'>('apercu');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [wrap, setWrap] = useState(false);
  const [debounced] = useDebouncedValue(source, 600);
  const answer = useQuery({
    queryKey: ['template-draft', ...draftKey, debounced],
    queryFn: () => draft(debounced),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const checks = answer.data?.checks ?? [];
  const errors = checks.filter((check) => check.level === 'ERROR');
  const warnings = checks.filter((check) => check.level === 'WARNING');
  const checking = debounced !== source || answer.isFetching;
  const marks = new Map<number, 'error' | 'warning'>();
  for (const check of [...warnings, ...errors]) {
    const at = checkLine(check);
    if (at !== null) marks.set(at, check.level === 'ERROR' ? 'error' : 'warning');
  }
  const dirty = source !== initial;
  // Once mounted, the line of the first error of the file imported.
  const [first] = useState(start);
  useEffect(() => {
    if (first) requestAnimationFrame(() => editor.current?.goToLine(first.line, first.parts));
  }, [first]);
  const pick = (value: string) => {
    const field = fields.find((item) => item.value === value);
    setInsert('');
    if (!field || !editor.current) return;
    editor.current.insert(field.rooted && inLoop(editor.current.before()) ? `{{@root.${field.text.slice(2, -2)}}}` : field.text);
  };
  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await onSave(source);
    } catch {
      setSaveError('Le fichier n’a pas pu être enregistré. Réessayez.');
      setSaving(false);
    }
  };
  const close = () =>
    dirty
      ? confirm({
          tone: 'danger',
          title: 'Abandonner les modifications ?',
          body: `Ce que vous avez écrit dans « ${name} » n’est pas enregistré : la version ${currentVersion} reste en service.`,
          confirmLabel: 'Abandonner',
          onConfirm: () => onClose(),
        })
      : onClose();
  const summary = checking
    ? 'Contrôle en cours…'
    : answer.isError
      ? 'Contrôle impossible pour le moment'
      : errors.length > 0
        ? `${errors.length} erreur${errors.length > 1 ? 's' : ''} à corriger`
        : warnings.length > 0
          ? `Fichier conforme, ${warnings.length} alerte${warnings.length > 1 ? 's' : ''} à vérifier`
          : 'Fichier conforme';
  return (
    <Carte
      title="Modifier le fichier dans l’espace"
      description="Chaque modification est contrôlée comme un import. « Enregistrer et contrôler » importe le texte : même contrôle, puis soumission et validation, comme un fichier déposé."
    >
      <div className={layout.stack}>
        <div className={css.editorBar}>
          <ChampChoix
            label="Insérer un champ de fusion"
            placeholder="Chercher un champ…"
            value={insert}
            options={fields.map(({ value, label, hint }) => ({ value, label, hint }))}
            onChange={pick}
            help="Écrit à l’endroit du curseur ; dans une boucle {{#each}}, un champ du document s’écrit {{@root.…}}."
            layout={{ flex: '1 1 18rem', maxWidth: '32rem' }}
          />
          <div className={layout.inline}>
            <Interrupteur checked={wrap} label="Retour à la ligne" labelPosition="end" size="sm" onToggle={setWrap} />
            <Bouton variant="secondary" size="sm" label="Annuler" onPress={close} />
            <Bouton size="sm" label="Enregistrer et contrôler" loading={saving} disabled={!dirty} onPress={() => void save()} />
          </div>
        </div>
        {saveError && <Alerte tone="danger" text={saveError} />}
        <div className={css.editor}>
          <EditeurCode
            ref={editor}
            label={`Fichier du modèle « ${name} »`}
            help={
              wrap
                ? 'Handlebars et HTML. Tab quitte le champ. Lignes repliées : les numéros reviennent sans « Retour à la ligne ».'
                : 'Handlebars et HTML. Tab quitte le champ ; « Retour à la ligne » replie les lignes longues.'
            }
            value={source}
            onChange={setSource}
            marks={marks}
            wrap={wrap}
          />
          <section aria-labelledby={`${tabs}-controle`} className={layout.stack}>
            <h3 id={`${tabs}-controle`} className={css.previewTitle}>
              Contrôle
            </h3>
            <p
              role="status"
              className={css.summary}
              data-tone={checking ? 'neutral' : errors.length > 0 || answer.isError ? 'danger' : warnings.length > 0 ? 'warning' : 'success'}
            >
              {summary}
            </p>
            {answer.isError && !checking && (
              <Alerte tone="warning" compact text="Le contrôle n’a pas pu être fait. Il reprendra à la prochaine modification, ou à l’enregistrement." />
            )}
            {checks.length > 0 && <ChecksList checks={checks} onLine={(at, parts) => editor.current?.goToLine(at, parts)} />}
          </section>
        </div>
        <div className={layout.between}>
          <Onglets
            label="Aperçu ou changements"
            variant="underline"
            items={[
              { label: 'Aperçu', selected: tab === 'apercu', controls: `${tabs}-panneau`, pick: () => setTab('apercu') },
              { label: 'Changements', selected: tab === 'changements', controls: `${tabs}-panneau`, pick: () => setTab('changements') },
            ]}
          />
          {tab === 'apercu' && previewTools}
        </div>
        <div id={`${tabs}-panneau`} role="tabpanel" aria-label={tab === 'apercu' ? 'Aperçu' : 'Changements'}>
          {tab === 'changements' ? (
            <Differences label={`Changements par rapport à la version ${currentVersion} en service`} previous={current} current={source} />
          ) : answer.data && !answer.data.accepted ? (
            <Alerte tone="info" compact text="L’aperçu revient dès que le fichier est conforme : corrigez les erreurs du contrôle." />
          ) : (
            <div className={css.paper}>{preview(answer.data)}</div>
          )}
        </div>
      </div>
    </Carte>
  );
}
