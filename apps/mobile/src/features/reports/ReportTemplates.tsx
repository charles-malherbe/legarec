import {
  REPORT_COLUMN_LABELS,
  REPORT_SECTION_HINTS,
  REPORT_SECTION_LABELS,
  REPORT_SECTIONS,
  REPORT_SHEET_COLUMNS,
  REPORT_SHEET_LABELS,
  REPORT_SHEETS,
  REPORT_TEMPLATE_ASK_MAX,
  REPORT_TEMPLATE_NAME_MAX,
  REPORT_UNAVAILABLE_LABELS,
  reportTemplateAsked,
  reportTemplateBody,
  reportTemplateSuggestion,
  type ReportSection,
  type ReportSheet,
  type ReportTemplate,
  type ReportTemplateBody,
  type ReportTemplateSheet,
} from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, css, Field, Problem, Txt } from '../../ui/kit';
import { Suggestion } from '../Suggestion';
import { useAct } from '../useAct';
import { moved, PERIODS, PERIOD_LABELS, templateSummary } from './figures';

const WAIT_MS = 90_000;
const FAILURES = {
  SUGGESTED: '',
  FAILED: 'L’IA n’a pas pu proposer de modèle. Reformulez votre demande, ou créez le modèle vous-même.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Reformulez votre demande, ou créez le modèle vous-même.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : créez le modèle vous-même avec « Nouveau modèle ».',
} as const;
type Opened = { kind: 'ai' } | { kind: 'form'; id?: string; initial?: ReportTemplateBody };

/** « Modèles de rapport »: what « Générer le PDF » and « Exporter Excel » take once a template is chosen. */
export function ReportTemplates({ templates, ai }: { templates: ReportTemplate[]; ai: boolean }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  const remove = (item: ReportTemplate) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer ce modèle ?',
      body: 'Il ne sera plus proposé pour le PDF ni pour l’export Excel, pour personne au cabinet.',
      confirmLabel: 'Supprimer',
      details: [{ k: 'Modèle', v: item.name }],
      onConfirm: async () => {
        try {
          await change(`/report-templates/${item.id}`, { method: 'DELETE' });
          toast({ message: 'Modèle supprimé.' });
        } catch (error) {
          toast({
            tone: 'danger',
            message:
              error instanceof ApiError && error.code === 'IN_USE'
                ? 'Un rapport programmé utilise ce modèle : changez son modèle avant de le supprimer.'
                : 'Le modèle n’a pas pu être supprimé.',
          });
        }
      },
    });
  return (
    <Card title="Modèles de rapport">
      <Txt kind="small">Les parties du PDF et les feuilles Excel que « Générer le PDF » et « Exporter Excel » reprennent quand un modèle est choisi.</Txt>
      {templates.length === 0 && <Txt color="text-2">Aucun modèle : le PDF et l’export Excel suivent le rapport standard.</Txt>}
      {templates.map((item) => (
        <View key={item.id} style={{ gap: 4 }}>
          <Txt kind="strong">{item.name}</Txt>
          <Txt kind="small">
            {`${PERIOD_LABELS[item.period]} · PDF : ${counted(item.sections.length, 'partie')} · Excel : ${counted(item.sheets.length, 'feuille')} · modifié par ${item.updatedBy} le ${item.updated}`}
          </Txt>
          {item.editable && (
            <View style={css.wrap}>
              <Button
                look="secondary"
                label="Modifier"
                spoken={`Modifier le modèle ${item.name}`}
                onPress={() => setOpened({ kind: 'form', id: item.id, initial: item })}
              />
              <Button look="link" label="Supprimer" spoken={`Supprimer le modèle ${item.name}`} onPress={() => remove(item)} />
            </View>
          )}
        </View>
      ))}
      <Button look="secondary" icon="plus" label="Nouveau modèle" onPress={() => setOpened({ kind: 'form' })} />
      {ai ? (
        <Button look="secondary" icon="sparkle" label="Créer un modèle avec l’IA" onPress={() => setOpened({ kind: 'ai' })} />
      ) : (
        <Txt kind="small">L’assistant IA est désactivé pour les modèles de rapport : créez le modèle vous-même avec « Nouveau modèle ».</Txt>
      )}
      {opened?.kind === 'form' && <TemplateForm id={opened.id} initial={opened.initial} onClose={close} />}
      {opened?.kind === 'ai' && <TemplateAssistant onApply={(initial) => setOpened({ kind: 'form', initial })} onClose={close} />}
    </Card>
  );
}

/** One part of an ordered choice: ticked or not, then moved up or down among those ticked. */
function Part(props: {
  label: string;
  description?: string;
  /** -1: not ticked. */
  index: number;
  count: number;
  onToggle: (next: boolean) => void;
  onMove: (step: -1 | 1) => void;
}) {
  const { label, description, index, count, onToggle, onMove } = props;
  return (
    <View>
      <Toggle label={label} description={description} value={index >= 0} onChange={onToggle} />
      {index >= 0 && count > 1 && (
        <View style={css.wrap}>
          <Button look="link" label="Monter" spoken={`Monter « ${label} »`} disabled={index === 0} onPress={() => onMove(-1)} />
          <Button look="link" label="Descendre" spoken={`Descendre « ${label} »`} disabled={index === count - 1} onPress={() => onMove(1)} />
        </View>
      )}
    </View>
  );
}

function TemplateForm({ initial, id, onClose }: { initial?: ReportTemplateBody; id?: string; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [name, setName] = useState(initial?.name ?? '');
  const [period, setPeriod] = useState<ReportTemplateBody['period']>(initial?.period ?? 'month');
  const [sections, setSections] = useState<ReportSection[]>(initial?.sections ?? ['KEY_FIGURES', 'AMOUNTS']);
  const [sheets, setSheets] = useState<ReportTemplateSheet[]>(initial?.sheets ?? [{ sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] }]);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  // The chosen ones in their order, then the others in the order of the catalogue.
  const sectionRows = [...sections, ...REPORT_SECTIONS.filter((section) => !sections.includes(section))];
  const chosen = sheets.map((item) => item.sheet);
  const sheetRows = [...chosen, ...REPORT_SHEETS.filter((sheet) => !chosen.includes(sheet))];
  const setColumns = (sheet: ReportSheet, columns: string[]) =>
    setSheets((list) => list.map((item) => (item.sheet === sheet ? ({ sheet, columns } as ReportTemplateSheet) : item)));
  const save = async () => {
    const parsed = reportTemplateBody.safeParse({ name, period, sections, sheets });
    if (!parsed.success) return setProblem(parsed.error.issues[0]?.message ?? 'Le modèle est incomplet.');
    setProblem('');
    setSaving(true);
    try {
      if (id) await change(`/report-templates/${id}`, { method: 'PUT', body: parsed.data });
      else await change('/report-templates', { body: parsed.data, schema: reportTemplateAsked });
      toast({ message: id ? 'Modèle enregistré.' : 'Modèle créé : il est proposé dans « Modèle » pour le PDF et l’export Excel.' });
      onClose();
    } catch (failure) {
      setSaving(false);
      setProblem(
        failure instanceof ApiError && failure.code === 'TOO_MANY'
          ? 'Le cabinet a déjà trente modèles : supprimez-en un avant d’en créer un autre.'
          : failure instanceof ApiError && failure.status === 403
            ? 'Seuls son auteur, le Directeur et le Responsable du recouvrement modifient ce modèle.'
            : 'Le modèle n’a pas pu être enregistré. Réessayez dans un instant.',
      );
    }
  };
  return (
    <Sheet
      title={id ? 'Modifier le modèle' : 'Nouveau modèle'}
      busy={saving}
      onClose={onClose}
      foot={
        <>
          {!!problem && <Problem text={problem} />}
          <Button label="Enregistrer le modèle" busy={saving} onPress={() => void save()} />
        </>
      }
    >
      <Field label="Nom du modèle" value={name} maxLength={REPORT_TEMPLATE_NAME_MAX} onChangeText={setName} />
      <Select label="Période par défaut" value={period} options={PERIODS} onChange={setPeriod} />
      <View>
        <Txt kind="heading">Parties du PDF</Txt>
        <Txt kind="small">Cochées, elles sont imprimées dans cet ordre.</Txt>
        {sectionRows.map((section) => {
          const index = sections.indexOf(section);
          return (
            <Part
              key={section}
              label={REPORT_SECTION_LABELS[section]}
              description={REPORT_SECTION_HINTS[section]}
              index={index}
              count={sections.length}
              onToggle={(next) => setSections((list) => (next ? [...list, section] : list.filter((item) => item !== section)))}
              onMove={(step) => setSections((list) => moved(list, index, step))}
            />
          );
        })}
      </View>
      <View>
        <Txt kind="heading">Feuilles Excel</Txt>
        <Txt kind="small">Une feuille par partie cochée, avec les colonnes cochées dans cet ordre.</Txt>
        {sheetRows.map((sheet) => {
          const index = chosen.indexOf(sheet);
          const all: readonly string[] = REPORT_SHEET_COLUMNS[sheet];
          const labels = REPORT_COLUMN_LABELS[sheet] as Record<string, string>;
          const columns: string[] = sheets[index]?.columns ?? [];
          return (
            <View key={sheet}>
              <Part
                label={REPORT_SHEET_LABELS[sheet]}
                index={index}
                count={sheets.length}
                onToggle={(next) =>
                  setSheets((list) => (next ? [...list, { sheet, columns: [...all] } as ReportTemplateSheet] : list.filter((item) => item.sheet !== sheet)))
                }
                onMove={(step) => setSheets((list) => moved(list, index, step))}
              />
              {index >= 0 && (
                <View accessibilityLabel={`Colonnes de « ${REPORT_SHEET_LABELS[sheet]} »`} style={{ paddingLeft: 20 }}>
                  {[...columns, ...all.filter((column) => !columns.includes(column))].map((column) => {
                    const at = columns.indexOf(column);
                    return (
                      <Part
                        key={column}
                        label={labels[column]!}
                        index={at}
                        count={columns.length}
                        onToggle={(next) => setColumns(sheet, next ? [...columns, column] : columns.filter((item) => item !== column))}
                        onMove={(step) => setColumns(sheet, moved(columns, at, step))}
                      />
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

/** One sentence, and the assistant proposes a template of the catalogue; « Appliquer » opens it in the form, where it is saved. */
function TemplateAssistant({ onApply, onClose }: { onApply: (template: ReportTemplateBody) => void; onClose: () => void }) {
  const change = useChange();
  const { act } = useAct();
  const [request, setRequest] = useState('');
  const [asked, setAsked] = useState<{ id: string; expired: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const path = `/report-templates/ai/${asked?.id ?? ''}`;
  const { data, isError } = useQuery({
    queryKey: [path],
    enabled: asked !== null,
    queryFn: ({ signal }) => api(reportTemplateSuggestion, path, { background: true, signal }),
    refetchInterval: (query) => (asked && !asked.expired && query.state.data?.waiting !== false ? 2_000 : false),
  });
  const waiting = asked !== null && !asked.expired && !isError && data?.waiting !== false;
  const last = data?.last ?? null;
  const ask = async () => {
    setSending(true);
    setProblem('');
    try {
      const { id } = await change('/report-templates/ai', { body: { request: request.trim() }, schema: reportTemplateAsked });
      setAsked({ id, expired: false });
      setTimeout(() => setAsked((current) => (current?.id === id ? { id, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setProblem(
        error instanceof ApiError && error.code === 'AI_OFF'
          ? 'L’assistant IA est désactivé pour les modèles de rapport : créez le modèle vous-même.'
          : status === 429
            ? 'Trop de demandes en une heure : réessayez plus tard.'
            : status === 422
              ? 'Décrivez le rapport souhaité en une phrase au moins.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      );
    } finally {
      setSending(false);
    }
  };
  const decide = (decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => act(() => change(path, { method: 'PUT', body: { decision } }));
  return (
    <Sheet
      title="Créer un modèle avec l’IA"
      onClose={onClose}
      foot={
        <Button
          icon="sparkle"
          label={last ? 'Proposer un autre modèle' : 'Proposer un modèle'}
          disabled={request.trim().length < 10}
          busy={sending || waiting}
          onPress={() => void ask()}
        />
      }
    >
      <Field
        label="Décrivez le rapport souhaité"
        multiline
        maxLength={REPORT_TEMPLATE_ASK_MAX}
        placeholder="Rapport mensuel par créancier avec taux de recouvrement, balance âgée et dossiers en échéancier"
        help="Seule cette phrase part vers l’IA, avec la liste des parties possibles : n’y écrivez ni nom, ni montant, ni référence de dossier."
        value={request}
        onChangeText={setRequest}
      />
      {!!problem && <Problem text={problem} />}
      {waiting ? (
        <Txt color="text-2">Modèle en cours de préparation…</Txt>
      ) : last?.outcome === 'SUGGESTED' && last.template ? (
        <Suggestion
          title={last.template.name}
          subtitle={`Proposé le ${last.made}`}
          status={last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
          facts={[
            ...templateSummary(last.template),
            ...(last.unavailable.length ? [{ k: 'Pas encore disponible', v: last.unavailable.map((code) => REPORT_UNAVAILABLE_LABELS[code]).join(', ') }] : []),
          ]}
          applyLabel="Appliquer"
          ignoredText="Proposition ignorée : aucun modèle n’a été créé."
          note="Proposé par l’IA, à vérifier : relisez et modifiez le modèle avant de l’enregistrer."
          onApply={() => {
            void decide('ACCEPTED');
            onApply(last.template!);
          }}
          onIgnore={() => void decide('IGNORED')}
          onUndo={() => void decide('PENDING')}
        />
      ) : last ? (
        <Txt color="text-2">{FAILURES[last.outcome]}</Txt>
      ) : (
        asked &&
        (asked.expired || isError) && (
          <Txt color="text-2">Aucune proposition n’est arrivée. Réessayez, ou créez le modèle vous-même avec « Nouveau modèle ».</Txt>
        )
      )}
    </Sheet>
  );
}
