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
import { ListeElements, ElementListe, Bouton, Carte, Case, Champ, SuggestionIA, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

/** After this long without an answer, the screen stops reading again: the worker may be stopped. */
const WAIT_MS = 90_000;
export const PERIOD_LABELS = { month: 'Mois', quarter: 'Trimestre', year: 'Année' } as const;
const FAILURES = {
  FAILED: 'L’IA n’a pas pu proposer de modèle. Reformulez votre demande, ou créez le modèle vous-même.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Reformulez votre demande, ou créez le modèle vous-même.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : créez le modèle vous-même avec « Nouveau modèle ».',
} as const;

/** One step up or down in a list; nothing beyond its ends. */
function moved<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** « Monter » and « Descendre » for one item of an ordered list, named by it for whoever hears the page. */
function Order({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (step: -1 | 1) => void }) {
  return (
    <span className={layout.inline}>
      <Bouton size="xs" variant="ghost" label="Monter" ariaLabel={`Monter « ${name} »`} disabled={index === 0} onPress={() => onMove(-1)} />
      <Bouton size="xs" variant="ghost" label="Descendre" ariaLabel={`Descendre « ${name} »`} disabled={index === count - 1} onPress={() => onMove(1)} />
    </span>
  );
}

/** What a template holds, in words: the parts of the PDF, then the sheets of the Excel file. */
export function templateSummary(template: Pick<ReportTemplateBody, 'period' | 'sections' | 'sheets'>): { k: string; v: string }[] {
  return [
    { k: 'Période par défaut', v: PERIOD_LABELS[template.period] },
    { k: 'PDF', v: template.sections.map((section) => REPORT_SECTION_LABELS[section]).join(', ') },
    {
      k: 'Excel',
      v: template.sheets
        .map((item) => {
          const labels = REPORT_COLUMN_LABELS[item.sheet] as Record<string, string>;
          return `${REPORT_SHEET_LABELS[item.sheet]} (${item.columns.map((column) => labels[column]).join(', ')})`;
        })
        .join(' ; '),
    },
  ];
}

/**
 * A template written or changed by hand, or a proposal of the assistant to check: its name, its default period, the parts of
 * the PDF in their order, the sheets of the Excel file and their columns in their order. Only the blocks of the catalogue.
 */
function TemplateForm({ initial, id, onDone }: { initial?: ReportTemplateBody; id?: string; onDone: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [name, setName] = useState(initial?.name ?? '');
  const [period, setPeriod] = useState<ReportTemplateBody['period']>(initial?.period ?? 'month');
  const [sections, setSections] = useState<ReportSection[]>(initial?.sections ?? ['KEY_FIGURES', 'AMOUNTS']);
  const [sheets, setSheets] = useState<ReportTemplateSheet[]>(initial?.sheets ?? [{ sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] }]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The chosen ones in their order, then the others in the order of the catalogue.
  const sectionRows = [...sections, ...REPORT_SECTIONS.filter((section) => !sections.includes(section))];
  const chosenSheets = sheets.map((item) => item.sheet);
  const sheetRows = [...chosenSheets, ...REPORT_SHEETS.filter((sheet) => !chosenSheets.includes(sheet))];
  const setColumns = (sheet: ReportSheet, columns: string[]) =>
    setSheets((list) => list.map((item) => (item.sheet === sheet ? ({ sheet, columns } as ReportTemplateSheet) : item)));

  const save = async () => {
    const parsed = reportTemplateBody.safeParse({ name, period, sections, sheets });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Le modèle est incomplet.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (id) await change(`/report-templates/${id}`, { method: 'PUT', body: parsed.data });
      else await change('/report-templates', { body: parsed.data, schema: reportTemplateAsked });
      toast({ message: id ? 'Modèle enregistré.' : 'Modèle créé : il est proposé dans « Modèle » pour le PDF et l’export Excel.' });
      onDone();
    } catch (failure) {
      const code = failure instanceof ApiError ? (failure.body as { code?: string } | null)?.code : null;
      setError(
        code === 'TOO_MANY'
          ? 'Le cabinet a déjà trente modèles : supprimez-en un avant d’en créer un autre.'
          : failure instanceof ApiError && failure.status === 403
            ? 'Seuls son auteur, le Directeur et le Responsable du recouvrement modifient ce modèle.'
            : 'Le modèle n’a pas pu être enregistré. Réessayez dans un instant.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={layout.stack}>
      <Champ label="Nom du modèle" required value={name} maxLength={REPORT_TEMPLATE_NAME_MAX} onChange={setName} />
      <Champ
        label="Période par défaut"
        type="select"
        value={period}
        options={Object.entries(PERIOD_LABELS).map(([value, label]) => ({ value, label }))}
        onChange={(value) => setPeriod(value as ReportTemplateBody['period'])}
      />
      <fieldset className={layout.tightStack} style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className={layout.strong}>Parties du PDF</legend>
        <span className={layout.hint}>Cochées, elles sont imprimées dans cet ordre.</span>
        {sectionRows.map((section) => {
          const index = sections.indexOf(section);
          return (
            <div key={section} className={layout.inline}>
              <span className={layout.grow}>
                <Case
                  label={REPORT_SECTION_LABELS[section]}
                  description={REPORT_SECTION_HINTS[section]}
                  checked={index >= 0}
                  onToggle={(next) => setSections((list) => (next ? [...list, section] : list.filter((item) => item !== section)))}
                />
              </span>
              {index >= 0 && (
                <Order
                  name={REPORT_SECTION_LABELS[section]}
                  index={index}
                  count={sections.length}
                  onMove={(step) => setSections((list) => moved(list, index, step))}
                />
              )}
            </div>
          );
        })}
      </fieldset>
      <fieldset className={layout.tightStack} style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className={layout.strong}>Feuilles Excel</legend>
        <span className={layout.hint}>Une feuille par partie cochée, avec les colonnes cochées dans cet ordre.</span>
        {sheetRows.map((sheet) => {
          const index = chosenSheets.indexOf(sheet);
          const chosen = sheets[index];
          const all = REPORT_SHEET_COLUMNS[sheet] as readonly string[];
          const labels = REPORT_COLUMN_LABELS[sheet] as Record<string, string>;
          const columns = (chosen?.columns ?? []) as string[];
          return (
            <div key={sheet} className={layout.tightStack}>
              <div className={layout.inline}>
                <span className={layout.grow}>
                  <Case
                    label={REPORT_SHEET_LABELS[sheet]}
                    checked={index >= 0}
                    onToggle={(next) =>
                      setSheets((list) => (next ? [...list, { sheet, columns: [...all] } as ReportTemplateSheet] : list.filter((item) => item.sheet !== sheet)))
                    }
                  />
                </span>
                {index >= 0 && (
                  <Order
                    name={REPORT_SHEET_LABELS[sheet]}
                    index={index}
                    count={sheets.length}
                    onMove={(step) => setSheets((list) => moved(list, index, step))}
                  />
                )}
              </div>
              {chosen && (
                <div
                  className={layout.tightStack}
                  style={{ paddingInlineStart: 'var(--sp-5)' }}
                  role="group"
                  aria-label={`Colonnes de « ${REPORT_SHEET_LABELS[sheet]} »`}
                >
                  {[...columns, ...all.filter((column) => !columns.includes(column))].map((column) => {
                    const at = columns.indexOf(column);
                    return (
                      <div key={column} className={layout.inline}>
                        <span className={layout.grow}>
                          <Case
                            label={labels[column]!}
                            checked={at >= 0}
                            onToggle={(next) => setColumns(sheet, next ? [...columns, column] : columns.filter((item) => item !== column))}
                          />
                        </span>
                        {at >= 0 && (
                          <Order name={labels[column]!} index={at} count={columns.length} onMove={(step) => setColumns(sheet, moved(columns, at, step))} />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      {error && (
        <p role="alert" className={layout.danger}>
          {error}
        </p>
      )}
      <div className={layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onDone} />
        <Bouton label="Enregistrer le modèle" loading={saving} onPress={() => void save()} />
      </div>
    </div>
  );
}

/**
 * « Créer un modèle avec l’IA »: one sentence, and the assistant proposes a template of the catalogue, shown as a
 * suggestion to check. « Appliquer » opens it in the form, where it is changed and saved; nothing is saved without a click.
 */
function TemplateAssistant({ onApply, onClose }: { onApply: (template: ReportTemplateBody) => void; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [request, setRequest] = useState('');
  const [asked, setAsked] = useState<{ id: string; expired: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const path = asked ? `/report-templates/ai/${asked.id}` : '';
  const { data, isError } = useQuery({
    queryKey: [path],
    enabled: asked !== null,
    queryFn: () => api(reportTemplateSuggestion, path, { background: true }),
    refetchInterval: (query) => (asked && !asked.expired && query.state.data?.waiting !== false ? 2_000 : false),
  });
  const waiting = asked !== null && !asked.expired && !isError && data?.waiting !== false;
  const last = data?.last ?? null;

  const ask = async () => {
    setSending(true);
    try {
      const { id } = await change('/report-templates/ai', { body: { request: request.trim() }, schema: reportTemplateAsked });
      const mark = { id, expired: false };
      setAsked(mark);
      window.setTimeout(() => setAsked((current) => (current?.id === id ? { ...mark, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour les modèles de rapport : créez le modèle vous-même.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : error instanceof ApiError && error.status === 422
                ? 'Décrivez le rapport souhaité en une phrase au moins.'
                : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    } finally {
      setSending(false);
    }
  };
  const decide = (decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => change(`/report-templates/ai/${asked!.id}`, { method: 'PUT', body: { decision } });

  return (
    <div className={`${layout.stack} ${layout.assistant}`}>
      <Champ
        label="Décrivez le rapport souhaité"
        type="textarea"
        rows={3}
        value={request}
        maxLength={REPORT_TEMPLATE_ASK_MAX}
        placeholder="Rapport mensuel par créancier avec taux de recouvrement, balance âgée et dossiers en échéancier"
        help="Seule cette phrase part vers l’IA, avec la liste des parties possibles : n’y écrivez ni nom, ni montant, ni référence de dossier."
        onChange={setRequest}
      />
      <div className={layout.end}>
        <Bouton variant="secondary" label="Fermer" onPress={onClose} />
        <Bouton
          variant="ai-solid"
          icon="sparkle"
          label={last ? 'Proposer un autre modèle' : 'Proposer un modèle'}
          disabled={request.trim().length < 10}
          loading={sending || waiting}
          onPress={() => void ask()}
        />
      </div>
      {waiting ? (
        <p role="status" className={layout.muted}>
          Modèle en cours de préparation…
        </p>
      ) : last?.outcome === 'SUGGESTED' && last.template ? (
        <SuggestionIA
          title={last.template.name}
          subtitle={`Proposé le ${last.made}`}
          status={last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
          facts={[
            ...templateSummary(last.template),
            ...(last.unavailable.length ? [{ k: 'Pas encore disponible', v: last.unavailable.map((code) => REPORT_UNAVAILABLE_LABELS[code]).join(', ') }] : []),
          ]}
          factWeight="regular"
          applyLabel="Appliquer"
          ignoredText="Proposition ignorée : aucun modèle n’a été créé."
          note="Proposé par l’IA, à vérifier : relisez et modifiez le modèle avant de l’enregistrer."
          onApply={() => {
            void decide('ACCEPTED');
            onApply(last.template!);
          }}
          onIgnore={() => void decide('IGNORED').then(() => toast({ message: 'Proposition ignorée.', undo: () => void decide('PENDING') }))}
          onUndo={() => void decide('PENDING')}
        />
      ) : last ? (
        <p role="status" className={layout.muted}>
          {FAILURES[last.outcome as keyof typeof FAILURES]}
        </p>
      ) : asked && (asked.expired || isError) ? (
        <p role="status" className={layout.muted}>
          Aucune proposition n’est arrivée. Réessayez, ou créez le modèle vous-même avec « Nouveau modèle ».
        </p>
      ) : null}
    </div>
  );
}

/**
 * « Modèles de rapport » (17/12/2026): the templates of the firm that « Générer » and « Exporter » may take,
 * written by hand or proposed by the assistant. Changed or removed by their author, the Director or the manager.
 */
export function ReportTemplates({ templates, ai }: { templates: ReportTemplate[]; ai: boolean }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  /** What is open: the assistant, a new template (maybe from a proposal), or one of the list. */
  const [open, setOpen] = useState<{ kind: 'ai' } | { kind: 'form'; id?: string; initial?: ReportTemplateBody } | null>(null);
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
          const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
          toast({
            tone: 'danger',
            message:
              code === 'IN_USE' ? 'Un rapport programmé utilise ce modèle : changez son modèle avant de le supprimer.' : 'Le modèle n’a pas pu être supprimé.',
          });
        }
      },
    });

  return (
    <Carte
      title="Modèles de rapport"
      fill
      info="Les parties du PDF et les feuilles Excel que « Générer » et « Exporter » reprennent quand un modèle est choisi."
      // Both ways to make one on the line of the title: the list starts right under it (02/01/2027).
      tools={open === null && ai && <Bouton variant="ai" size="sm" icon="sparkle" label="Créer un modèle avec l’IA" onPress={() => setOpen({ kind: 'ai' })} />}
      actionLabel={open === null ? 'Nouveau modèle' : undefined}
      actionVariant="secondary"
      onAction={() => setOpen({ kind: 'form' })}
    >
      <div className={layout.stack}>
        {open?.kind === 'form' ? (
          <TemplateForm key={open.id ?? 'new'} id={open.id} initial={open.initial} onDone={() => setOpen(null)} />
        ) : open?.kind === 'ai' ? (
          <TemplateAssistant onApply={(template) => setOpen({ kind: 'form', initial: template })} onClose={() => setOpen(null)} />
        ) : ai ? null : (
          <p className={layout.muted}>L’assistant IA est désactivé pour les modèles de rapport : créez le modèle vous-même avec « Nouveau modèle ».</p>
        )}
        {templates.length === 0 ? (
          <p className={layout.muted}>Aucun modèle : le PDF et l’export Excel suivent le rapport standard.</p>
        ) : (
          <ListeElements framed>
            {templates.map((item) => (
              <ElementListe
                key={item.id}
                title={item.name}
                description={`${PERIOD_LABELS[item.period]} · PDF : ${item.sections.length} partie${item.sections.length > 1 ? 's' : ''} · Excel : ${item.sheets.length} feuille${item.sheets.length > 1 ? 's' : ''} · modifié par ${item.updatedBy} le ${item.updated}`}
                actions={
                  item.editable &&
                  open === null && (
                    <>
                      <Bouton
                        size="sm"
                        variant="ghost"
                        icon="edit"
                        iconOnly
                        label="Modifier"
                        ariaLabel={`Modifier le modèle ${item.name}`}
                        onPress={() => setOpen({ kind: 'form', id: item.id, initial: item })}
                      />
                      <Bouton
                        size="sm"
                        variant="ghost"
                        icon="trash"
                        iconOnly
                        label="Supprimer"
                        ariaLabel={`Supprimer le modèle ${item.name}`}
                        onPress={() => remove(item)}
                      />
                    </>
                  )
                }
              />
            ))}
          </ListeElements>
        )}
      </div>
    </Carte>
  );
}
