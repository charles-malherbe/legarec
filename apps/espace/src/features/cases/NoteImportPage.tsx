import { NOTE_LINES_MAX, NOTE_PROBLEMS, directs, notePlan, notesImported, readNotes, type NoteLine, type NotePlan } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, DepotFichiers, PageHeader, Tableau, TexteIdentifiants, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, api } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { AccessDenied } from '../error/ErrorPage';
import css from './ImportPage.module.css';

const counted = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;
const dayOf = (on: string) => on.split('-').reverse().join('/');
/** A file saved by Excel on Windows is not in UTF-8: read as such, its accents would be lost. */
async function textOf(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * The comments of the former follow-up, as notes the creditor reads (30/12/2026): the number of an invoice says the case,
 * each note keeps its day. The history cannot be undone, so every note is shown before the import is confirmed.
 */
export function NoteImportPage() {
  const user = useCurrentUser();
  if (!directs(user.role)) return <AccessDenied />;
  return (
    <>
      <PageHeader title="Importer des notes" description="Des notes lues par le créancier, chacune à sa date" />
      <Importer />
    </>
  );
}

function Importer() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [lines, setLines] = useState<NoteLine[]>([]);
  const [left, setLeft] = useState(0);
  const [plan, setPlan] = useState<NotePlan | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState<number | null>(null);
  const read = async (next: File[]) => {
    setFiles(next);
    setPlan(null);
    setFailed(null);
    setImported(null);
    const file = next[0];
    if (!file) return;
    setBusy(true);
    try {
      const found = readNotes(await textOf(file));
      if (found.error) return setFailed(found.error);
      setLines(found.lines);
      setLeft(found.left);
      setPlan(await api(notePlan, '/cases/notes/preview', { method: 'POST', body: { lines: found.lines } }));
    } catch {
      setFailed('Le fichier n’a pas pu être lu. Rien n’a été importé : vérifiez-le et déposez-le à nouveau.');
    } finally {
      setBusy(false);
    }
  };
  const submit = () =>
    plan &&
    confirm({
      title: `Importer ${counted(plan.notes.length, 'note')} ?`,
      body: 'Les créanciers les liront dans leur espace. Une note importée ne se modifie plus et ne se supprime plus.',
      confirmLabel: 'Importer',
      onConfirm: async () => {
        try {
          const done = await change('/cases/notes/import', { body: { lines, expected: plan.notes.length }, schema: notesImported });
          setImported(done.imported);
          setPlan(null);
          setFiles([]);
          toast({ message: `${counted(done.imported, 'note')} importée${done.imported > 1 ? 's' : ''}.` });
        } catch (problem) {
          if (problem instanceof ApiError && problem.status === 409) {
            setPlan(null);
            setFiles([]);
            setFailed('Des dossiers ont changé depuis l’aperçu. Rien n’a été importé : déposez le fichier à nouveau.');
            return;
          }
          throw problem;
        }
      },
    });
  return (
    <>
      <Carte title="Fichier">
        <div className={layout.stack}>
          <DepotFichiers
            label="Déposez votre fichier CSV"
            hint={`Une ligne par note · ${NOTE_LINES_MAX} lignes au plus`}
            info="Colonnes : « Numéro de facture », « Date de la note » et « Note visible du créancier ». Avec une colonne « État », seules les lignes « Proposé » sont lues."
            accept=".csv"
            files={files}
            onChange={(next) => void read(next)}
          />
          {busy && (
            <p role="status" className={layout.muted}>
              Lecture du fichier en cours…
            </p>
          )}
          {failed && <Alerte tone="danger" text={failed} />}
          {imported !== null && (
            <>
              <Alerte tone="success" text={`${counted(imported, 'note')} importée${imported > 1 ? 's' : ''} dans l’historique des dossiers.`} />
              <p className={layout.muted}>
                <Link to="/debiteurs">Voir les débiteurs</Link>
              </p>
            </>
          )}
        </div>
      </Carte>
      {plan && (
        <Carte title="Aperçu">
          <div className={layout.stack}>
            <div className={css.summary} role="status">
              <Badge label={`${counted(plan.notes.length, 'note')} à importer`} tone={plan.notes.length > 0 ? 'success' : 'neutral'} />
              {plan.already > 0 && <Badge label={`${plan.already} déjà dans l’historique`} tone="neutral" />}
              {plan.problems.length > 0 && <Badge label={`${counted(plan.problems.length, 'ligne')} à vérifier`} tone="warning" />}
              {left > 0 && <Badge label={`${counted(left, 'ligne')} non proposée${left > 1 ? 's' : ''}`} tone="neutral" />}
            </div>
            {plan.problems.length > 0 && (
              <ul className={css.errors} aria-label="Lignes à vérifier">
                {plan.problems.map((item) => (
                  <li key={item.line}>
                    <strong>Ligne {item.line}</strong>
                    <TexteIdentifiants text={`Facture ${item.invoice} : ${NOTE_PROBLEMS[item.reason]}`} values={[item.invoice]} />
                  </li>
                ))}
              </ul>
            )}
            {plan.notes.length > 0 && (
              <Tableau
                narrowCards
                caption="Notes à importer"
                hideCaption
                rows={plan.notes}
                rowId={(row) => String(row.line)}
                rowLabel={(row) => `${row.debtor}, ${dayOf(row.on)}`}
                columns={[
                  { key: 'debtor', label: 'Débiteur', card: 'title', render: (row) => <strong>{row.debtor}</strong> },
                  { key: 'on', label: 'Date', render: (row) => dayOf(row.on) },
                  { key: 'creditor', label: 'Créancier', render: (row) => row.creditor },
                  { key: 'text', label: 'Note', render: (row) => <TexteIdentifiants text={row.text} values={[row.invoice]} /> },
                ]}
              />
            )}
            <div className={css.end}>
              <Bouton
                label={plan.notes.length > 0 ? `Importer ${counted(plan.notes.length, 'note')}` : 'Aucune note à importer'}
                disabled={plan.notes.length === 0}
                onPress={() => submit()}
              />
            </div>
          </div>
        </Carte>
      )}
    </>
  );
}
