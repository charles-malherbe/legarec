import { checkZone, MERGE_FIELDS, templateDraft, type TemplateDetail, type Zones } from '@legarec/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { useDebounced } from '../../lib/useDebounced';
import { Select } from '../../ui/forms';
import { useConfirm } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Button, Card, Field, Notice, Problem, Txt } from '../../ui/kit';
import { useKeepTyped } from '../useKeepTyped';
import { Rendered } from './Preview';
import { inserted, zonesOf } from './text';
import { Checks } from './Versions';
import { ZoneDifferences } from './ZoneDifferences';

/**
 * « Modifier le texte dans l’espace »: the firm writes the words of a template, zone by zone, in plain text with its
 * {{fields}}. Each change is checked by the API as an import; « Enregistrer et contrôler » imports it, then the same
 * submission and the same validation.
 */
export function ZonesEditor(props: { item: TemplateDetail; sampleId: string; onSave: (zones: Zones) => Promise<void>; onClose: () => void }) {
  const { item, sampleId, onSave, onClose } = props;
  const confirm = useConfirm();
  const current = zonesOf(item);
  /** From the file waiting when there is one (a refused one to correct), else from the version in service. */
  const [initial] = useState(() => ({ ...current, ...item.pending?.zones }));
  const [zones, setZones] = useState<Zones>(initial);
  const [focused, setFocused] = useState(item.zones.find((zone) => !zone.singleLine)?.name ?? item.zones[0]?.name ?? '');
  /** Where the cursor was last, zone by zone: a field is written there. */
  const cursors = useRef<Record<string, { start: number; end: number }>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const written = useDebounced(zones, 600);
  const path = `/templates/${item.id}`;
  const answer = useQuery({
    queryKey: ['template-draft', path, sampleId, written],
    queryFn: () => api(templateDraft, `${path}/draft`, { method: 'POST', body: { zones: written, sample: sampleId, highlight: false } }),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const checks = answer.data?.checks ?? [];
  const errors = checks.filter((check) => check.level === 'ERROR');
  const warnings = checks.filter((check) => check.level === 'WARNING');
  const checking = written !== zones || answer.isFetching;
  const dirty = item.zones.some((zone) => (zones[zone.name] ?? '') !== (initial[zone.name] ?? ''));
  useKeepTyped(dirty);
  const write = (name: string, text: string) => setZones((before) => ({ ...before, [name]: text }));
  const insert = (code: string) => {
    const text = zones[focused] ?? '';
    const at = cursors.current[focused] ?? { start: text.length, end: text.length };
    const added = `{{${code}}}`;
    write(focused, inserted(text, at, added));
    cursors.current[focused] = { start: at.start + added.length, end: at.start + added.length };
  };
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await onSave(zones);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  const close = () =>
    dirty
      ? confirm({
          tone: 'danger',
          title: 'Abandonner les modifications ?',
          body: `Ce que vous avez écrit dans « ${item.name} » n’est pas enregistré : la version ${item.version} reste en service.`,
          confirmLabel: 'Abandonner',
          onConfirm: onClose,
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
  const focusedLabel = item.zones.find((zone) => zone.name === focused)?.label;
  return (
    <FormPage
      foot={
        <>
          {failed && <Problem text="Le texte n’a pas pu être enregistré. Réessayez." />}
          <Button label="Enregistrer et contrôler" busy={saving} disabled={!dirty} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={saving} onPress={close} />
        </>
      }
    >
      <Txt kind="title">Modifier le texte</Txt>
      <Txt kind="small">
        Écrivez le texte de chaque partie ; la mise en page, les listes et les mentions imposées sont ajoutées par Legarec. Chaque modification est contrôlée
        comme un import ; « Enregistrer et contrôler » importe le texte, puis soumission et validation, comme un fichier déposé.
      </Txt>
      <Select
        label="Insérer un champ de fusion"
        placeholder="Choisir un champ"
        value=""
        options={item.fields.map((code) => {
          const field = MERGE_FIELDS.find((entry) => entry.code === code);
          return { value: code, label: `${field?.label ?? code} · {{${code}}}`, hint: field?.group };
        })}
        onChange={insert}
        help={focusedLabel ? `Écrit à l’endroit du curseur, dans « ${focusedLabel} ».` : 'Écrit à l’endroit du curseur.'}
      />
      {item.zones.map((zone) => {
        const text = zones[zone.name] ?? '';
        const wrong = errors.find((check) => checkZone(check) === zone.label);
        return (
          <Field
            key={zone.name}
            label={zone.label}
            help={`${zone.singleLine ? 'Une seule ligne' : 'Texte simple : une ligne vide sépare deux paragraphes'} · ${text.length.toLocaleString('fr-FR')} / ${zone.max.toLocaleString('fr-FR')} caractères.`}
            error={wrong && [wrong.label, wrong.detail].filter(Boolean).join(' : ')}
            multiline={!zone.singleLine}
            value={text}
            onChangeText={(next) => write(zone.name, next)}
            onFocus={() => setFocused(zone.name)}
            onSelectionChange={({ nativeEvent }) => {
              cursors.current[zone.name] = nativeEvent.selection;
            }}
          />
        );
      })}
      <Card title="Contrôle">
        <View accessibilityLiveRegion="polite">
          <Txt kind="strong">{summary}</Txt>
        </View>
        {answer.isError && !checking && (
          <Notice tone="warning" text="Le contrôle n’a pas pu être fait. Il reprendra à la prochaine modification, ou à l’enregistrement." />
        )}
        <Checks checks={checks} />
      </Card>
      <Card title="Aperçu">
        {answer.data && !answer.data.accepted ? (
          <Notice tone="info" text="L’aperçu revient dès que le texte est conforme : corrigez les erreurs du contrôle." />
        ) : (
          answer.data?.render && <Rendered item={item} data={answer.data.render} sampleId={sampleId} />
        )}
      </Card>
      <Card title="Changements">
        <ZoneDifferences zones={item.zones} previous={current} current={zones} version={item.version} />
      </Card>
    </FormPage>
  );
}
