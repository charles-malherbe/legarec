import { checkLine, checkZone, type TemplateCheck, type TemplateDetail, type Zones } from '@legarec/contracts';
import { Alerte, Bouton, Carte, ChampChoix, Differences, EditeurCode, Onglets, useConfirm, type EditeurCodeHandle, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChecksList, type DraftAnswer } from './TemplateEditor';
import css from './Templates.module.css';

/** A field offered by « Insérer un champ de fusion »: what it writes at the cursor. */
export interface ZoneField {
  value: string;
  label: string;
  hint?: string;
}
/** Where the editor opens: the zone and the line of the first error of a file imported, and what it names. */
export interface ZoneStart {
  zone: string;
  line: number;
  parts: string[];
}

/** The fields a check names, to select the first on its line. */
const fieldsNamed = (check: TemplateCheck) => [...`${check.detail} ${check.label}`.matchAll(/\{\{[^}]*\}\}|<[a-z!][^>\s]*/giu)].map((match) => match[0]);

/** The zone a check is about (« … dans « Corps du courrier », ligne 3 »), and its line. */
export function checkPlace(zones: TemplateDetail['zones'], check: TemplateCheck): ZoneStart | null {
  const label = checkZone(check);
  const zone = zones.find((entry) => entry.label === label);
  if (!zone) return null;
  return { zone: zone.name, line: checkLine(check) ?? 1, parts: fieldsNamed(check) };
}

/**
 * « Modifier dans l’espace » (14/12/2026; zone by zone since 15/12/2026, end of Handlebars): the firm writes the words of a
 * template, zone by zone, in plain text with its {{fields}}; the layout, the lists and the mentions are Legarec's. Each change
 * is checked by the API as an import (the same report, each point with its zone and its line), previewed once accepted, and
 * compared zone by zone with the version in service. « Enregistrer et contrôler » imports it: the same checks again, then the
 * same submission and the same validation as a file deposited.
 */
export function ZonesEditor<D extends DraftAnswer>({
  name,
  zones: specs,
  initial,
  current,
  currentVersion,
  fields,
  draft,
  draftKey,
  preview,
  previewTools,
  start,
  asIs = false,
  onSave,
  onClose,
}: {
  name: string;
  zones: TemplateDetail['zones'];
  initial: Zones;
  current: Zones;
  currentVersion: number;
  fields: ZoneField[];
  /** Asks the API for the report and the preview of the zones. */
  draft: (zones: Zones) => Promise<D>;
  /** What else the preview depends on (the example, « Repérer les champs »). */
  draftKey: readonly unknown[];
  preview: (answer: D | undefined) => ReactNode;
  previewTools?: ReactNode;
  start?: ZoneStart | null;
  /** The text may be saved unchanged: the first words of a template never published. */
  asIs?: boolean;
  onSave: (zones: Zones) => Promise<void>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const editors = useRef(new Map<string, EditeurCodeHandle>());
  const tabs = useId();
  const [zones, setZones] = useState<Zones>(() => Object.fromEntries(specs.map((zone) => [zone.name, initial[zone.name] ?? ''])));
  /** The zone the cursor was last in: « Insérer un champ de fusion » writes there. */
  const [focused, setFocused] = useState(start?.zone ?? specs.find((zone) => !zone.singleLine)?.name ?? specs[0]?.name ?? '');
  const [insert, setInsert] = useState('');
  const [tab, setTab] = useState<'apercu' | 'changements'>('apercu');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [debounced] = useDebouncedValue(zones, 600);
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
  const checking = debounced !== zones || answer.isFetching;
  const dirty = specs.some((zone) => (zones[zone.name] ?? '') !== (initial[zone.name] ?? ''));
  const goTo = (place: ZoneStart) => {
    setFocused(place.zone);
    editors.current.get(place.zone)?.goToLine(place.line, place.parts);
  };
  const [first] = useState(start);
  useEffect(() => {
    if (first) requestAnimationFrame(() => editors.current.get(first.zone)?.goToLine(first.line, first.parts));
  }, [first]);
  const pick = (value: string) => {
    setInsert('');
    if (value) editors.current.get(focused)?.insert(`{{${value}}}`);
  };
  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await onSave(zones);
    } catch {
      setSaveError('Le texte n’a pas pu être enregistré. Réessayez.');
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
          ? `Texte conforme, ${warnings.length} alerte${warnings.length > 1 ? 's' : ''} à vérifier`
          : 'Texte conforme';
  const focusedLabel = specs.find((zone) => zone.name === focused)?.label ?? '';
  return (
    <Carte
      title="Modifier le texte dans l’espace"
      description="Écrivez le texte de chaque partie ; la mise en page, les listes et les mentions imposées sont ajoutées par Legarec. Chaque modification est contrôlée comme un import ; « Enregistrer et contrôler » importe le texte, puis soumission et validation, comme un fichier déposé."
    >
      <div className={layout.stack}>
        <div className={css.editorBar}>
          <ChampChoix
            label="Insérer un champ de fusion"
            placeholder="Chercher un champ…"
            value={insert}
            options={fields}
            onChange={pick}
            help={focusedLabel ? `Écrit à l’endroit du curseur, dans « ${focusedLabel} ».` : 'Écrit à l’endroit du curseur.'}
            layout={{ flex: '1 1 18rem', maxWidth: '32rem' }}
          />
          <div className={layout.inline}>
            <Bouton variant="secondary" size="sm" label="Annuler" onPress={close} />
            <Bouton size="sm" label="Enregistrer et contrôler" loading={saving} disabled={!dirty && !asIs} onPress={() => void save()} />
          </div>
        </div>
        {saveError && <Alerte tone="danger" text={saveError} />}
        <div className={css.editor}>
          <div className={layout.stack}>
            {specs.map((zone) => {
              const marks = new Map<number, 'error' | 'warning'>();
              for (const check of [...warnings, ...errors]) {
                const at = checkLine(check);
                if (at !== null && checkZone(check) === zone.label) marks.set(at, check.level === 'ERROR' ? 'error' : 'warning');
              }
              const length = (zones[zone.name] ?? '').length;
              return (
                // The zone the cursor enters is the one a field is written in.
                <div key={zone.name} onFocus={() => setFocused(zone.name)}>
                  <EditeurCode
                    ref={(handle) => {
                      if (handle) editors.current.set(zone.name, handle);
                      else editors.current.delete(zone.name);
                    }}
                    label={zone.label}
                    help={`${zone.singleLine ? 'Une seule ligne' : 'Texte simple : une ligne vide sépare deux paragraphes'} · ${length.toLocaleString('fr-FR')} / ${zone.max.toLocaleString('fr-FR')} caractères.`}
                    value={zones[zone.name] ?? ''}
                    onChange={(text) => setZones((before) => ({ ...before, [zone.name]: text }))}
                    marks={marks}
                    wrap
                  />
                </div>
              );
            })}
          </div>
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
            {checks.length > 0 && (
              <ChecksList
                checks={checks}
                onLine={(line) => {
                  const check = checks.find((entry) => checkLine(entry) === line && checkZone(entry) !== null);
                  const place = check && checkPlace(specs, check);
                  if (place) goTo(place);
                }}
              />
            )}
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
            <ZoneDifferences zones={specs} previous={current} current={zones} version={currentVersion} />
          ) : answer.data && !answer.data.accepted ? (
            <Alerte tone="info" compact text="L’aperçu revient dès que le texte est conforme : corrigez les erreurs du contrôle." />
          ) : (
            <div className={css.paper}>{preview(answer.data)}</div>
          )}
        </div>
      </div>
    </Carte>
  );
}

/** « Changements »: each zone beside the same zone of the version in service; those unchanged are said so. */
export function ZoneDifferences({ zones, previous, current, version }: { zones: TemplateDetail['zones']; previous: Zones; current: Zones; version: number }) {
  const changed = zones.filter((zone) => (previous[zone.name] ?? '') !== (current[zone.name] ?? ''));
  if (changed.length === 0) return <Alerte tone="info" compact text={`Aucun changement par rapport à la version ${version} en service.`} />;
  return (
    <div className={layout.stack}>
      {changed.map((zone) => (
        <Differences
          key={zone.name}
          label={`« ${zone.label} » : changements par rapport à la version ${version}`}
          previous={previous[zone.name] ?? ''}
          current={current[zone.name] ?? ''}
        />
      ))}
    </div>
  );
}
