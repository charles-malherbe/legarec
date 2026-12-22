import { IMPORT_COLUMNS, importAiColumns, importReport, type ImportColumn, type ImportReport } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, SuggestionIA } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../app/api';
import { useChange } from '../../app/data';
import css from './ImportPage.module.css';

/** The columns of the model, as the Director reads them. */
export const COLUMN_LABELS: Record<ImportColumn, string> = {
  debiteur: 'Débiteur',
  siret: 'SIRET',
  email: 'E-mail',
  telephone: 'Téléphone',
  adresse: 'Adresse',
  code_postal: 'Code postal',
  ville: 'Ville',
  numero_facture: 'N° de facture',
  date_emission: 'Date d’émission',
  date_echeance: 'Date d’échéance',
  montant_ttc: 'Montant TTC',
};
const OPTIONAL = new Set<ImportColumn>(['siret', 'email', 'telephone', 'code_postal', 'ville']);
type Choice = Record<ImportColumn, string>;
/** The column of the file of the model's own name, if it has one. */
const initial = (headers: string[]): Choice =>
  Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, headers.find((name) => name.trim().toLowerCase() === column) ?? ''])) as Choice;
const POLL_MS = 1500;
const POLL_TRIES = 40;

type Proposal = NonNullable<ReturnType<typeof importAiColumns.parse>['proposal']>;

/**
 * A file whose columns are not those of the model (06/12/2026): the Director says which column of the file is which, helped
 * by a proposal of the assistant, from the names of the columns and the shape of their values only. Nothing is applied
 * without a click; the file is then read again, and nothing is created before the confirmation.
 */
export function ImportColumns({ report, onRead }: { report: ImportReport & { headers: string[] }; onRead: (next: ImportReport) => void }) {
  const change = useChange();
  const [choice, setChoice] = useState<Choice>(() => initial(report.headers));
  const [asking, setAsking] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [status, setStatus] = useState<'proposed' | 'applied' | 'ignored'>('proposed');
  const [before, setBefore] = useState<Choice | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const options = [{ value: '', label: 'Aucune' }, ...report.headers.map((name) => ({ value: name, label: name }))];

  const ask = async () => {
    setAsking(true);
    setFailed(false);
    setProposal(null);
    const since = Date.now();
    try {
      await change(`/imports/${report.id}/ai-columns`);
      // Written by the worker: read again until it is there.
      for (let tries = 0; tries < POLL_TRIES && alive.current; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        const { proposal: last } = await api(importAiColumns, `/imports/${report.id}/ai-columns`);
        if (last && Date.parse(last.at) >= since - 5000) {
          if (last.outcome === 'SUGGESTED' && last.columns) {
            setProposal(last);
            setStatus('proposed');
          } else setFailed(true);
          return;
        }
      }
      setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      if (alive.current) setAsking(false);
    }
  };
  const decide = (decision: 'ACCEPTED' | 'IGNORED') =>
    proposal && change(`/imports/ai-columns/${proposal.id}/decision`, { body: { decision } }).catch(() => undefined);
  const apply = () => {
    if (!proposal?.columns) return;
    setBefore(choice);
    setChoice(Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, proposal.columns?.[column] ?? ''])) as Choice);
    setStatus('applied');
    void decide('ACCEPTED');
  };
  const read = async () => {
    setReading(true);
    try {
      const columns = Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, choice[column] || null]));
      onRead(await change(`/imports/${report.id}/columns`, { body: { columns }, schema: importReport }));
    } finally {
      setReading(false);
    }
  };
  const lacking = IMPORT_COLUMNS.filter((column) => !OPTIONAL.has(column) && !choice[column]);

  return (
    <Carte title="3. Colonnes du fichier">
      <div className={layout.stack}>
        <Alerte
          tone="info"
          compact
          text="Ce fichier n’a pas les colonnes du modèle. Indiquez quelle colonne du fichier correspond à chacune, puis relisez le fichier : rien n’est créé avant votre confirmation."
        />
        {report.aiColumns && (
          <div>
            <Bouton variant="secondary" size="sm" icon="sparkle" label="Proposer avec l’IA" loading={asking} onPress={() => void ask()} />
          </div>
        )}
        {asking && (
          <p role="status" className={layout.muted}>
            L’IA lit les noms des colonnes…
          </p>
        )}
        {failed && <Alerte tone="warning" compact text="L’IA n’a pas pu proposer de correspondance. Choisissez les colonnes vous-même." />}
        {proposal?.columns && (
          <SuggestionIA
            title="Correspondance des colonnes"
            subtitle="D’après les noms des colonnes et la forme des valeurs, sans aucune valeur du fichier."
            status={status}
            facts={IMPORT_COLUMNS.map((column) => ({ k: COLUMN_LABELS[column], v: proposal.columns?.[column] ?? 'Aucune' }))}
            appliedText="Correspondance appliquée : vérifiez-la, puis relisez le fichier."
            onApply={apply}
            onIgnore={() => {
              setStatus('ignored');
              void decide('IGNORED');
            }}
            onUndo={() => {
              if (before) setChoice(before);
              setStatus('proposed');
            }}
          />
        )}
        <div className={css.columns}>
          {IMPORT_COLUMNS.map((column) => (
            <Champ
              key={column}
              label={COLUMN_LABELS[column]}
              type="select"
              required={!OPTIONAL.has(column)}
              value={choice[column]}
              options={options}
              onChange={(value) => setChoice((current) => ({ ...current, [column]: value }))}
            />
          ))}
        </div>
        {lacking.length > 0 && <p className={layout.muted}>À choisir : {lacking.map((column) => COLUMN_LABELS[column]).join(', ')}.</p>}
        <div>
          <Bouton label="Relire le fichier avec ces colonnes" disabled={lacking.length > 0} loading={reading} onPress={() => void read()} />
        </div>
      </div>
    </Carte>
  );
}
