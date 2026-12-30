import { caseChoices, companyName, formatCents, importDone, importReport, type ImportReport, directs } from '@legarec/contracts';
import { saveFile, upload } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, ChampChoix, DepotFichiers, EtatListe, PageHeader, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../app/api';
import { ImportColumns } from './ImportColumns';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { AccessDenied } from '../error/ErrorPage';
import css from './ImportPage.module.css';

const TEMPLATE = 'debiteur;siret;email;telephone;adresse;code_postal;ville;numero_facture;date_emission;date_echeance;montant_ttc\r\n';
const plural = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;

/**
 * The Director imports a file of invoices for a creditor (30/11/2026): the same file as the creditor's portal, read line
 * by line, then each debtor opened at once as a case held by nobody, as an accepted deposit is.
 */
export function ImportPage() {
  const user = useCurrentUser();
  const allowed = directs(user.role);
  const { data, error, refetch } = useApi(caseChoices, '/cases/choices', { enabled: allowed });
  if (!allowed) return <AccessDenied />;
  return (
    <>
      <PageHeader
        title="Importer des factures"
        description="Un fichier CSV ou Excel par créancier"
        actions={[{ label: 'Importer des notes', href: '/debiteurs/import/notes' }]}
      />
      {data ? (
        <Importer creditors={data.creditors} />
      ) : (
        <div className={layout.card}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      )}
    </>
  );
}

function Importer({ creditors }: { creditors: { id: string; name: string }[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  // From a creditor's page, its own creditor is already chosen.
  const [search] = useSearchParams();
  const asked = search.get('creancier') ?? '';
  const [creditorId, setCreditorId] = useState(creditors.some((item) => item.id === asked) ? asked : '');
  const [files, setFiles] = useState<File[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; pending: number } | null>(null);
  const creditor = companyName(creditors.find((item) => item.id === creditorId)?.name);
  const reset = () => {
    setReport(null);
    setResult(null);
    setFailed(false);
  };
  const analyse = async (next: File[], forCreditor = creditorId) => {
    setFiles(next);
    reset();
    const file = next[0];
    if (!file || !forCreditor) return;
    setBusy(true);
    try {
      setReport(await upload(importReport, `/imports/creditors/${forCreditor}`, file));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const submit = () =>
    report &&
    confirm({
      title: `Ouvrir les dossiers de ${plural(report.valid, 'facture')} ?`,
      body: `Chaque débiteur du fichier devient un dossier de ${creditor}, sans gestionnaire, sous le mandat en vigueur. Un débiteur qui a déjà un dossier ouvert chez ce créancier n’est pas importé.${report.errors.length > 0 ? ` Les ${plural(report.errors.length, 'ligne')} en erreur ne sont pas importées.` : ''}`,
      details: [
        { k: 'Créancier', v: creditor },
        { k: 'Lignes du fichier', v: report.lines.toLocaleString('fr-FR') },
        { k: 'Factures valides', v: `${report.valid.toLocaleString('fr-FR')} · ${formatCents(report.total)}` },
        { k: 'Lignes en erreur', v: report.errors.length.toLocaleString('fr-FR') },
      ],
      confirmLabel: 'Ouvrir les dossiers',
      onConfirm: async () => {
        try {
          setResult(await change(`/imports/${report.id}/confirm`, { body: { expected: report.valid }, schema: importDone }));
          setReport(null);
          setFiles([]);
          toast({ message: 'Import terminé.' });
        } catch (problem) {
          // Already confirmed, or gone after 30 days: the file is read again.
          if (problem instanceof ApiError && (problem.status === 404 || problem.status === 409)) {
            setReport(null);
            setFiles([]);
            setFailed(true);
            return;
          }
          throw problem;
        }
      },
    });
  return (
    <>
      <Carte title="1. Créancier">
        <div className={layout.form}>
          <ChampChoix
            label="Créancier"
            required
            value={creditorId}
            options={creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))}
            onChange={(value) => {
              setCreditorId(value);
              // The same file, read again for the creditor chosen.
              void analyse(files, value);
            }}
          />
        </div>
      </Carte>
      <Carte title="2. Fichier des factures">
        <div className={layout.stack}>
          <DepotFichiers
            label="Déposez votre fichier CSV ou Excel"
            hint="Une ligne par facture · 5 000 lignes au plus"
            info="Plusieurs e-mails ou téléphones d’un débiteur : sur ses différentes lignes, ou dans la même case séparés par « | »."
            accept=".csv,.xlsx"
            files={files}
            onChange={(next) => void analyse(next)}
          />
          <div>
            <Bouton
              variant="link"
              size="sm"
              icon="download"
              label="Télécharger le modèle"
              onPress={() => saveFile(new Blob(['﻿', TEMPLATE], { type: 'text/csv;charset=utf-8' }), 'modele-import-factures.csv')}
            />
          </div>
          {!creditorId && files.length > 0 && <Alerte tone="info" compact text="Choisissez le créancier : le fichier sera lu pour lui." />}
          {busy && (
            <p role="status" className={layout.muted}>
              Analyse du fichier en cours…
            </p>
          )}
          {failed && <Alerte tone="danger" text="Le fichier n’a pas pu être importé. Rien n’a été créé : vérifiez son format et déposez-le à nouveau." />}
          {report && (
            <div role="status" className={layout.stack}>
              <div className={css.summary}>
                <strong>
                  {plural(report.lines, 'ligne')} analysée{report.lines > 1 ? 's' : ''}
                </strong>
                <Badge label={`${report.valid.toLocaleString('fr-FR')} prêtes à importer · ${formatCents(report.total)}`} tone="success" />
                {report.contacts > 0 && <Badge label={`${plural(report.contacts, 'contact')} supplémentaire${report.contacts > 1 ? 's' : ''}`} tone="info" />}
                {report.errors.length > 0 && <Badge label={`${report.errors.length.toLocaleString('fr-FR')} à corriger`} tone="warning" />}
              </div>
              {report.errors.length > 0 && (
                <ul className={css.errors} aria-label="Lignes à corriger">
                  {report.errors.map((item) => (
                    <li key={item.line}>
                      <strong>Ligne {item.line}</strong>
                      {item.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {result && (
            <Alerte
              tone="success"
              text={`${plural(result.created, 'facture')} importée${result.created > 1 ? 's' : ''} : les dossiers sont ouverts, sans gestionnaire.${result.pending > 0 ? ` ${plural(result.pending, 'facture')} n’${result.pending > 1 ? 'ont' : 'a'} pas été importée${result.pending > 1 ? 's' : ''} (ligne en erreur ou dossier déjà ouvert) : corrigez-les dans un nouveau fichier.` : ''}`}
            />
          )}
          {result && (
            <p className={layout.muted}>
              <Link to="/debiteurs">Voir les débiteurs</Link>
            </p>
          )}
          <div className={css.end}>
            <Bouton
              label={report ? `Importer les ${report.valid.toLocaleString('fr-FR')} factures` : 'Importer les factures'}
              disabled={!report || report.valid === 0}
              onPress={() => submit()}
            />
          </div>
        </div>
      </Carte>
      {report?.headers && <ImportColumns key={report.id} report={{ ...report, headers: report.headers }} onRead={setReport} />}
    </>
  );
}
