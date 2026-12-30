import { formatCents, importDone, importReport, newClaim, parseCents, uploadedFile, type ImportReport } from '@legarec/contracts';
import { saveFile, upload } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  Champ,
  ChampEmail,
  ChampNombre,
  ChampTelephone,
  DepotFichiers,
  ElementListe,
  emailChecker,
  ListeElements,
  Onglets,
  PageHeader,
  useConfirm,
  useToast,
} from '@legarec/ui';
import { useState } from 'react';
import css from '../app/Portal.module.css';
import { useChange } from '../app/data';

const TEMPLATE = 'debiteur;siret;email;telephone;adresse;code_postal;ville;numero_facture;date_emission;date_echeance;montant_ttc\r\n';

export function DepositPage() {
  const [mode, setMode] = useState<'one' | 'batch'>('one');
  return (
    <>
      <PageHeader title="Déposer des créances" description="Une créance ou un fichier, factures jointes" />
      <p className={css.hint}>Les factures sont transmises au gestionnaire et visibles par le débiteur dans son espace de paiement.</p>
      <Onglets
        label="Mode de dépôt"
        items={[
          { label: 'Une créance', selected: mode === 'one', pick: () => setMode('one') },
          { label: 'En lot (CSV ou Excel)', selected: mode === 'batch', pick: () => setMode('batch') },
        ]}
        layout={{ alignSelf: 'flex-start' }}
      />
      {mode === 'one' ? <OneClaim /> : <Batch />}
    </>
  );
}

const checkEmail = emailChecker('/portal/email-check');
const EMPTY = { debtor: '', siret: '', email: '', phone: '', address: '' };
const INVOICE = { number: '', issuedOn: '', dueOn: '', amount: '' };

function OneClaim() {
  const change = useChange();
  const confirm = useConfirm();
  const [form, setForm] = useState(EMPTY);
  const [invoices, setInvoices] = useState([INVOICE]);
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const set = (key: keyof typeof EMPTY) => (value: string) => {
    setDone(false);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const submit = () => {
    const parsed = newClaim.safeParse({ ...form, invoices: invoices.map((item) => ({ ...item, amount: parseCents(item.amount) })) });
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
    setErrors({});
    const total = parsed.data.invoices.reduce((sum, item) => sum + item.amount, 0);
    confirm({
      title: 'Confier cette créance à Legarec ?',
      body: 'Votre créance est transmise au cabinet, qui ouvre le dossier après vérification. Les relances démarrent ensuite selon les conditions de votre convention. Vous suivez l’avancement dans cet espace.',
      details: [
        { k: 'Débiteur', v: parsed.data.debtor },
        {
          k: parsed.data.invoices.length > 1 ? 'Factures' : 'Facture',
          v: parsed.data.invoices.map((item) => item.number).join(', '),
          identifiers: parsed.data.invoices.map((item) => item.number),
        },
        { k: 'Montant TTC', v: formatCents(total, { decimals: 'always' }) },
        { k: 'Pièces jointes', v: String(files.length) },
      ],
      confirmLabel: 'Confier la créance',
      onConfirm: async () => {
        const attachments: string[] = [];
        for (const file of files) attachments.push((await upload(uploadedFile, '/portal/attachments', file)).id);
        await change('/portal/claims', { body: { ...parsed.data, attachments } });
        setForm(EMPTY);
        setInvoices([INVOICE]);
        setFiles([]);
        setDone(true);
      },
    });
  };
  const field = (key: keyof typeof EMPTY, label: string, more: Partial<Parameters<typeof Champ>[0]> = {}) => (
    <Champ label={label} value={form[key]} error={errors[key]} onChange={set(key)} {...more} />
  );
  return (
    <form
      aria-label="Nouvelle créance"
      className={css.panel}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <fieldset className={css.form}>
        <legend>Débiteur</legend>
        {field('debtor', 'Nom ou raison sociale', { placeholder: 'Ex. : Menuiserie Arnal', required: true })}
        {field('siret', 'SIRET du débiteur (si professionnel)', { placeholder: '14 chiffres, ex. 512 334 871 00088', mask: 'siret' })}
        <ChampEmail label="E-mail" value={form.email} error={errors.email} onChange={set('email')} check={checkEmail} />
        <ChampTelephone label="Téléphone" value={form.phone} error={errors.phone} onChange={set('phone')} />
        {field('address', 'Adresse', { required: true })}
      </fieldset>
      {invoices.map((invoice, index) => {
        const cell = (key: keyof typeof INVOICE, label: string, more: Partial<Parameters<typeof Champ>[0]> = {}) => (
          <Champ
            label={index === 0 ? label : `${label}, facture ${index + 1}`}
            required
            value={invoice[key]}
            error={errors[`invoices.${index}.${key}`]}
            onChange={(value) => {
              setDone(false);
              setInvoices((current) => current.map((item, position) => (position === index ? { ...item, [key]: value } : item)));
            }}
            {...more}
          />
        );
        return (
          <fieldset key={index} className={css.form}>
            <legend>{index === 0 ? 'Facture' : `Facture ${index + 1}`}</legend>
            {cell('number', 'N° de facture')}
            {cell('issuedOn', "Date d'émission", { type: 'date' })}
            {cell('dueOn', 'Échéance', { type: 'date' })}
            <ChampNombre
              label={index === 0 ? 'Montant TTC (€)' : `Montant TTC (€), facture ${index + 1}`}
              kind="amount"
              min={0}
              required
              value={invoice.amount}
              error={errors[`invoices.${index}.amount`]}
              onChange={(value) => {
                setDone(false);
                setInvoices((current) => current.map((item, position) => (position === index ? { ...item, amount: value } : item)));
              }}
            />
            {index > 0 && (
              <Bouton
                variant="ghost"
                size="sm"
                label="Retirer cette facture"
                ariaLabel={`Retirer cette facture : facture ${index + 1}`}
                onPress={() => setInvoices((current) => current.filter((_item, position) => position !== index))}
              />
            )}
          </fieldset>
        );
      })}
      <DepotFichiers
        label="Déposez la facture (PDF) et ses justificatifs"
        hint="Bon de commande, bon de livraison, relances déjà envoyées…"
        accept=".pdf,.png,.jpg,.jpeg"
        multiple
        files={files}
        onChange={setFiles}
      />
      {done && <Alerte tone="success" text="Créance déposée. Le cabinet la vérifie avant d’ouvrir le dossier ; vous le verrez ensuite dans Dossiers." />}
      <div className={css.end}>
        <Bouton variant="secondary" label="Ajouter une autre facture" onPress={() => setInvoices((current) => [...current, INVOICE])} />
        <Bouton type="submit" label="Déposer la créance" />
      </div>
    </form>
  );
}

function Batch() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; pending: number } | null>(null);
  const analyse = async (next: File[]) => {
    setFiles(next);
    setReport(null);
    setResult(null);
    setFailed(false);
    const file = next[0];
    if (!file) return;
    setBusy(true);
    try {
      setReport(await upload(importReport, '/portal/imports', file));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const submit = () =>
    report &&
    confirm({
      title: `Confier ${report.valid} créances à Legarec ?`,
      body: `Vos ${report.valid} créances sont transmises au cabinet, qui ouvre les dossiers après vérification. Les relances démarrent ensuite selon les conditions de votre convention. Vous suivez l’avancement dans cet espace.${report.errors.length > 0 ? ` Les ${report.errors.length} lignes en erreur ne sont pas importées.` : ''}`,
      details: [
        { k: 'Lignes du fichier', v: String(report.lines) },
        { k: 'Lignes valides', v: `${report.valid} · ${formatCents(report.total)}` },
        { k: 'Lignes en erreur', v: String(report.errors.length) },
      ],
      confirmLabel: `Confier les ${report.valid} créances`,
      onConfirm: async () => {
        setResult(await change(`/portal/imports/${report.id}/confirm`, { schema: importDone }));
        setReport(null);
        setFiles([]);
        toast({ message: 'Import terminé.' });
      },
    });
  return (
    <section aria-label="Import en lot" className={css.panel}>
      <DepotFichiers
        label="Déposez votre fichier CSV ou Excel"
        hint="Une ligne par facture · PDF des factures dans un fichier .zip"
        info="Plusieurs e-mails ou téléphones d’un débiteur : sur ses différentes lignes, ou dans la même case séparés par « | »."
        accept=".csv,.xlsx,.zip"
        files={files}
        onChange={(next) => void analyse(next)}
      />
      <div>
        <Bouton
          variant="link"
          size="sm"
          icon="download"
          label="Télécharger le modèle"
          onPress={() => saveFile(new Blob(['﻿', TEMPLATE], { type: 'text/csv;charset=utf-8' }), 'modele-depot-creances.csv')}
        />
      </div>
      {busy && (
        <p role="status" className={css.hint}>
          Analyse du fichier en cours…
        </p>
      )}
      {failed && <Alerte tone="danger" text="Le fichier n’a pas pu être analysé. Rien n’a été créé : vérifiez son format et réessayez." />}
      {report && (
        <div role="status" className={css.thread}>
          <div className={css.inline}>
            <strong>{report.lines} lignes analysées</strong>
            <Badge label={`${report.valid} prêtes à importer · ${formatCents(report.total)}`} tone="success" />
            {report.contacts > 0 && (
              <Badge label={`${report.contacts} contact${report.contacts > 1 ? 's' : ''} supplémentaire${report.contacts > 1 ? 's' : ''}`} tone="info" />
            )}
            {report.errors.length > 0 && <Badge label={`${report.errors.length} à corriger`} tone="warning" />}
          </div>
          {report.errors.length > 0 && (
            <ListeElements framed dense label="Lignes à corriger">
              {report.errors.map((item) => (
                <ElementListe key={item.line} title={`Ligne ${item.line}`} description={item.message} />
              ))}
            </ListeElements>
          )}
        </div>
      )}
      {result && (
        <Alerte
          tone="success"
          text={`${result.created} créances déposées : le cabinet les vérifie avant d’ouvrir les dossiers.${result.pending > 0 ? ` Les ${result.pending} lignes à corriger n’ont pas été créées : déposez-les dans un nouveau fichier.` : ''}`}
        />
      )}
      <div className={css.end}>
        <Bouton
          label={report ? `Importer les ${report.valid} créances` : 'Importer les créances'}
          disabled={!report || report.valid === 0}
          onPress={() => submit()}
        />
      </div>
    </section>
  );
}
