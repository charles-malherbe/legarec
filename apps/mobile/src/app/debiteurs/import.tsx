import { caseChoices, companyName, formatCents, IMPORT_COLUMNS, importDone, importReport, type ImportColumn, type ImportReport } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { api } from '../../lib/api';
import { count } from '../../lib/cases';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { pickFiles, type PickedFile } from '../../lib/files';
import { counted } from '../../lib/groups';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, css, Failure, Notice, PageOutline, Problem, Txt } from '../../ui/kit';

/** The columns of the model, as the Director reads them. */
const COLUMN_LABELS: Record<ImportColumn, string> = {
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
/** Excel and CSV, under the names that phones give them. */
const TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
const ERRORS_SHOWN = 50;

/** The Director imports a file of invoices for a creditor (30/11/2026): read line by line, then each debtor opened as a case. */
export default function ImportPage() {
  const { data, error, refetch } = useApi(caseChoices, '/cases/choices');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { creancier } = useLocalSearchParams<{ creancier?: string }>();
  const [chosen, setChosen] = useState(creancier ?? '');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; pending: number } | null>(null);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  const creditorId = data.creditors.find(({ id }) => id === chosen)?.id ?? '';
  const creditor = companyName(data.creditors.find(({ id }) => id === creditorId)?.name);
  const analyse = async (next: PickedFile | null, forCreditor: string) => {
    setFile(next);
    setReport(null);
    setResult(null);
    setFailed('');
    if (!next || !forCreditor) return;
    setBusy(true);
    try {
      setReport(await api(importReport, `/imports/creditors/${encodeURIComponent(forCreditor)}`, { method: 'POST', file: await next.read() }));
    } catch {
      setFailed('Le fichier n’a pas pu être lu. Rien n’a été créé : vérifiez son format, puis choisissez-le à nouveau.');
    } finally {
      setBusy(false);
    }
  };
  const submit = (read: ImportReport) =>
    confirm({
      title: `Ouvrir les dossiers de ${counted(read.valid, 'facture')} ?`,
      body: `Chaque débiteur du fichier devient un dossier de ${creditor}, sans gestionnaire, sous le mandat en vigueur. Un débiteur qui a déjà un dossier ouvert chez ce créancier n’est pas importé.${read.errors.length ? ` Les lignes en erreur (${count(read.errors.length)}) ne sont pas importées.` : ''}`,
      details: [
        { k: 'Créancier', v: creditor },
        { k: 'Lignes du fichier', v: count(read.lines) },
        { k: 'Factures valides', v: `${count(read.valid)} · ${formatCents(read.total)}` },
        { k: 'Lignes en erreur', v: count(read.errors.length) },
      ],
      confirmLabel: 'Ouvrir les dossiers',
      onConfirm: async () => {
        try {
          setResult(await change(`/imports/${read.id}/confirm`, { body: { expected: read.valid }, schema: importDone }));
          toast({ message: 'Import terminé.' });
        } catch (problem) {
          // Already confirmed, or gone after 30 days: the file is read again.
          if (!(problem instanceof ApiError) || (problem.status !== 404 && problem.status !== 409)) throw problem;
          setFailed('Cet import n’est plus disponible. Choisissez le fichier à nouveau.');
        }
        setReport(null);
        setFile(null);
      },
    });
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={css.page}>
      <Card title="1. Créancier">
        <Select
          label="Créancier"
          value={creditorId}
          options={data.creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))}
          disabled={busy}
          onChange={(value) => {
            setChosen(value);
            // The same file, read again for the creditor chosen.
            void analyse(file, value);
          }}
        />
      </Card>
      <Card title="2. Fichier des factures">
        <Txt kind="small">Un fichier CSV ou Excel (.xlsx), une ligne par facture, 5 000 lignes au plus.</Txt>
        <Button
          look="secondary"
          icon="upload"
          label={file ? 'Choisir un autre fichier' : 'Choisir le fichier'}
          busy={busy}
          onPress={() =>
            void pickFiles(TYPES).then(([picked]) => {
              if (picked) void analyse(picked, creditorId);
            })
          }
        />
        {file && <Txt>{file.name}</Txt>}
        {file && !creditorId && <Notice tone="info" text="Choisissez le créancier : le fichier sera lu pour lui." />}
        {!!failed && <Problem text={failed} />}
        {report && (
          <>
            <Notice tone="success" text={`${counted(report.lines, 'ligne')} lues, ${count(report.valid)} prêtes à importer · ${formatCents(report.total)}`} />
            {report.errors.length > 0 && <Notice tone="warning" text={`${counted(report.errors.length, 'ligne')} à corriger`} />}
            {report.errors.slice(0, ERRORS_SHOWN).map((item) => (
              <Txt key={item.line} kind="small">
                Ligne {item.line} : {item.message}
              </Txt>
            ))}
            {report.errors.length > ERRORS_SHOWN && <Txt kind="small">Et {count(report.errors.length - ERRORS_SHOWN)} autres.</Txt>}
            <Button label={`Importer ${counted(report.valid, 'facture')}`} disabled={report.valid === 0} onPress={() => submit(report)} />
          </>
        )}
        {result && (
          <>
            <Notice
              tone="success"
              text={`${counted(result.created, 'facture')} dans les dossiers ouverts, sans gestionnaire.${result.pending > 0 ? ` Non importées : ${count(result.pending)} (ligne en erreur ou dossier déjà ouvert). Corrigez-les dans un nouveau fichier.` : ''}`}
            />
            <Button look="secondary" label="Voir les débiteurs" onPress={() => router.dismissTo('/debiteurs')} />
          </>
        )}
      </Card>
      {report?.headers && <Columns key={report.id} id={report.id} headers={report.headers} onRead={setReport} />}
    </ScrollView>
  );
}

/** A file whose columns are not those of the model: the Director says which is which, then it is read again. */
function Columns({ id, headers, onRead }: { id: string; headers: string[]; onRead: (next: ImportReport) => void }) {
  const change = useChange();
  const [choice, setChoice] = useState(
    () =>
      Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, headers.find((name) => name.trim().toLowerCase() === column) ?? ''])) as Record<
        ImportColumn,
        string
      >,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const lacking = IMPORT_COLUMNS.filter((column) => !OPTIONAL.has(column) && !choice[column]);
  const read = async () => {
    setBusy(true);
    setFailed('');
    try {
      const columns = Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, choice[column] || null]));
      onRead(await change(`/imports/${id}/columns`, { body: { columns }, schema: importReport }));
    } catch (error) {
      setFailed(failureText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="3. Colonnes du fichier">
      <Notice
        tone="info"
        text="Ce fichier n’a pas les colonnes du modèle. Indiquez quelle colonne du fichier correspond à chacune, puis relisez le fichier : rien n’est créé avant votre confirmation."
      />
      {IMPORT_COLUMNS.map((column) => (
        <Select
          key={column}
          label={OPTIONAL.has(column) ? `${COLUMN_LABELS[column]} (facultatif)` : COLUMN_LABELS[column]}
          value={choice[column]}
          options={[{ value: '', label: 'Aucune' }, ...headers.map((name) => ({ value: name, label: name }))]}
          onChange={(value) => setChoice((current) => ({ ...current, [column]: value }))}
        />
      ))}
      {lacking.length > 0 && <Txt kind="small">À choisir : {lacking.map((column) => COLUMN_LABELS[column]).join(', ')}.</Txt>}
      {!!failed && <Problem text={failed} />}
      <Button label="Relire le fichier avec ces colonnes" disabled={lacking.length > 0} busy={busy} onPress={() => void read()} />
    </Card>
  );
}
