import {
  AUTOMATIC_SENDER,
  fieldsOf,
  fullName,
  measureSms,
  MERGE_FIELDS,
  templateDetail,
  templateDraft,
  templatePreviewAsked,
  templateRender,
  templatesData,
  TEMPLATE_TEXT_FILE_TYPE,
  withCentsMark,
  type TemplateDetail,
  type TemplateRender,
  type Zones,
} from '@legarec/contracts';
import { download as downloadFile, saveFile } from '@legarec/platform';
import {
  ListeElements,
  ElementListe,
  AffichageCompact,
  Alerte,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampChoix,
  DepotFichiers,
  EtatListe,
  Interrupteur,
  PageHeader,
  useConfirm,
  useFenetre,
  PageA4,
  useToast,
} from '@legarec/ui';
import { use, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { soon } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { ChecksList } from './TemplateEditor';
import { checkPlace, ZoneDifferences, ZonesEditor, type ZoneField, type ZoneStart } from './ZonesEditor';
import css from './Templates.module.css';

/** Why the API refused « M’envoyer un test », in place of the usual failure of the confirmation. */
const TEST_REFUSALS: Partial<Record<string, string>> = {
  TEMPLATE_INCOMPLETE: 'Le texte du modèle contient encore des valeurs entre crochets : complétez-le avant d’envoyer un test.',
  FIRM_INCOMPLETE: 'Des valeurs du cabinet sont encore entre crochets : complétez-les dans Paramètres › Cabinet avant d’envoyer un test.',
  SERVICE_NOT_READY: 'Le service d’envoi des e-mails n’est pas encore configuré : le test ne peut pas partir.',
  NOT_AVAILABLE: 'L’envoi d’un test n’est pas encore disponible pour ce modèle.',
  NO_MOBILE: 'Renseignez votre mobile personnel dans Mon compte : le test d’un SMS part à ce numéro.',
  TOO_MANY: 'Trop de tests envoyés en une heure : réessayez plus tard.',
};

/** The preview loads nothing from outside, whatever the file contains: the logo and the fonts of a letter are inside its page. */
const PREVIEW_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
/**
 * The page rendered by the API, as the frame shows it: its policy first, then the marks of « Repérer les champs » in the
 * colours of the theme (the frame reads none of the espace's styles).
 */
const framed = (html: string) => {
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => root.getPropertyValue(name).trim();
  const marks = `<style>mark.champ{background:${token('--bleu-pale')};color:inherit;border-bottom:1px solid ${token('--bleu-200')};border-radius:${token('--r-xs')}}</style>`;
  const head = `${PREVIEW_POLICY}${marks}`;
  // After the doctype, never before it: the page keeps its standards mode.
  if (/<head[^>]*>/iu.test(html)) return html.replace(/<head[^>]*>/iu, (tag) => `${tag}${head}`);
  if (/<html[^>]*>/iu.test(html)) return html.replace(/<html[^>]*>/iu, (tag) => `${tag}<head>${head}</head>`);
  return `${head}${html}`;
};
const STATUS = {
  PUBLISHED: (version: number) => ({ label: `Version ${version} publiée`, tone: 'success' as const }),
  IMPORTED: (version: number) => ({ label: `Version ${version + 1} importée, à soumettre`, tone: 'warning' as const }),
  RESTORED: () => ({ label: 'Ancienne version restaurée, à soumettre', tone: 'warning' as const }),
  WAITING: () => ({ label: 'En attente de validation', tone: 'info' as const }),
};
const MANDATORY = {
  collection: [
    'Identité et adresse du cabinet, et mention qu’il agit pour le compte du créancier',
    'Nom ou dénomination sociale du créancier et son adresse',
    'Fondement et montant de la somme due, en distinguant principal, intérêts et accessoires',
    'Indication d’avoir à payer et modalités de paiement',
    'Reproduction de l’article L. 111-8 du CPCE, dans la rédaction validée par le cabinet',
  ],
  billing: [
    'Numéro unique et date d’émission',
    'Identité, SIREN et numéro de TVA du cabinet et du client',
    'Désignation, montants HT, taux et montant de TVA, total TTC',
    'Date d’échéance et conditions d’escompte',
    'Taux des pénalités de retard et indemnité forfaitaire de 40 €',
  ],
  credit: [
    'Numéro unique et date d’émission',
    'Numéro et date de la facture corrigée, et motif',
    'Identité, SIREN et numéro de TVA du cabinet et du client',
    'Désignation, montants HT, taux et montant de TVA, total TTC',
  ],
  contract: [
    'Identité, SIREN et représentant légal des deux parties',
    'Date et signature des deux parties',
    'Clause de protection des données (art. 28 du RGPD)',
  ],
  sms: [
    'Nom du cabinet et du créancier',
    'Mention « STOP : répondez STOP » pour ne plus recevoir de SMS',
    'Pas d’envoi le dimanche, les jours fériés ni hors des plages prévues',
  ],
};
const family = (item: TemplateDetail) =>
  item.kind === 'SMS'
    ? 'sms'
    : item.kind === 'CONTRACT'
      ? 'contract'
      : item.credit
        ? 'credit'
        : item.category === 'COLLECTION'
          ? 'collection'
          : ('billing' as const);
/** What the API answers to a file it cannot read as a template. */
const FILE_REFUSALS: Partial<Record<string, string>> = {
  NOT_A_TEMPLATE_FILE: 'Ce fichier ne contient aucune section « ## … » : téléchargez le fichier du modèle et gardez ses titres de section.',
  FILE_TOO_LARGE: 'Le fichier dépasse 500 Ko.',
};
/**
 * What « Insérer un champ de fusion » offers (15/12/2026): the fields the checks accept in this template, as the API lists
 * them (a letter reads nothing of an invoice, an invoice nothing of the recovery; the access code in a letter alone).
 */
const insertables = (item: TemplateDetail): ZoneField[] =>
  item.fields.map((code) => {
    const field = MERGE_FIELDS.find((entry) => entry.code === code);
    return { value: code, label: `${field?.label ?? code} · {{${code}}}`, ...(field ? { hint: field.group } : {}) };
  });
/** The zones of the version in service, by name. */
const zonesOf = (item: TemplateDetail): Zones => Object.fromEntries(item.zones.map((zone) => [zone.name, zone.text]));

export function TemplatePage() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(id)}`);
  if (!data)
    return (
      <>
        <PageHeader title="Modèle" description="Texte et réglages du modèle" />
        <div className={layout.card}>
          {error instanceof ApiError && error.status === 404 ? (
            <EtatListe kind="empty" title="Modèle introuvable" text="Ce modèle n’existe pas ou n’est plus utilisé." />
          ) : (
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
          )}
        </div>
      </>
    );
  return <Template key={data.id} item={data} />;
}

function Template({ item }: { item: TemplateDetail }) {
  const list = useApi(templatesData, '/templates');
  const navigate = useNavigate();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const openWindow = useFenetre();
  const [sampleId, setSampleId] = useState(item.samples[0]?.id ?? '');
  const [highlight, setHighlight] = useState(true);
  const compact = use(AffichageCompact);
  const [acknowledged, setAcknowledged] = useState(false);
  const [fileError, setFileError] = useState('');
  const [lastImport, setLastImport] = useState<{ fileName: string; source?: string; zones?: Zones } | null>(null);
  /** « Modifier dans l’espace »: open, with the zone and the line to show first. */
  const [editing, setEditing] = useState<{ start: ZoneStart | null } | null>(null);
  const sample = item.samples.find((entry) => entry.id === sampleId) ?? item.samples[0];
  const values = sample?.values ?? {};
  const kind = family(item);
  const path = `/templates/${item.id}`;
  // Every template is a text file of sections « ## zone » (15/12/2026, end of Handlebars).
  const accepted = '.txt';
  const current = zonesOf(item);
  // The fields of the zones in service.
  const used = [...new Set(Object.values(current).flatMap((text) => fieldsOf(text)))];
  const warnings = item.pending?.checks.filter((check) => check.level === 'WARNING') ?? [];
  const errors = item.pending?.checks.filter((check) => check.level === 'ERROR') ?? [];
  // One of the firm never published: used nowhere yet (24/12/2026).
  const status = !item.ready && item.status === 'PUBLISHED' ? { label: 'Pas encore publié', tone: 'warning' as const } : STATUS[item.status](item.version);
  const download = () => saveFile(new Blob([item.source], { type: TEMPLATE_TEXT_FILE_TYPE }), item.fileName);
  const editable = item.canImport && item.status !== 'WAITING';
  /** From the file waiting when there is one (a refused one to correct), else from the version in service. */
  const edit = (start: ZoneStart | null = null) => setEditing({ start });
  const saveEdited = async (zones: Zones) => {
    const body = { fileName: item.fileName.replace(/-v\d+\.txt$/u, `-v${item.version + 1}.txt`), zones };
    setFileError('');
    setAcknowledged(false);
    await change(`${path}/import`, { body });
    setLastImport(body);
    setEditing(null);
  };
  const compare = (pending: Zones) =>
    openWindow({
      id: `modele-changements-${item.id}`,
      title: `${item.name} : changements par rapport à la version ${item.version}`,
      content: <ZoneDifferences zones={item.zones} previous={current} current={pending} version={item.version} />,
    });
  const previewTools = (
    <span className={layout.inline}>
      <Champ
        label="Dossier utilisé pour l’aperçu"
        hideLabel
        type="select"
        value={sampleId}
        options={item.samples.map((entry) => ({ value: entry.id, label: entry.label }))}
        onChange={setSampleId}
      />
      <Interrupteur checked={highlight} label="Repérer les champs" labelPosition="end" size="sm" onToggle={setHighlight} />
    </span>
  );
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError('');
    setAcknowledged(false);
    try {
      const body = { fileName: file.name, source: await file.text() };
      await change(`${path}/import`, { body });
      setLastImport(body);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined;
      setFileError((code && FILE_REFUSALS[code]) ?? 'Le fichier n’a pas pu être contrôlé. Réessayez.');
    }
  };
  const cancelImport = async () => {
    const restored = item.status === 'RESTORED';
    const kept = lastImport;
    try {
      await change(`${path}/import`, { method: 'DELETE' });
    } catch {
      setFileError('L’import n’a pas été annulé. Réessayez.');
      return;
    }
    toast({
      message: restored ? 'Restauration annulée.' : 'Import annulé.',
      undo: restored
        ? () => void change(`${path}/restore`, { body: {} })
        : kept
          ? () => void change(`${path}/import`, { body: kept })
          : () => void change(`${path}/import/undo`),
    });
  };
  const submit = () =>
    confirm({
      title: `Soumettre « ${item.name} » pour validation ?`,
      body: `Le Directeur reçoit une notification, ainsi que le Responsable par délégation. ${item.ready ? `Tant que la nouvelle version n’est pas validée, la version ${item.version} reste utilisée${item.billing ? '' : ' par les scénarios et les envois'}.` : 'Le modèle n’est pas utilisé avant sa validation.'}`,
      details: [
        { k: 'Modèle', v: `${item.name} (${item.channel})` },
        { k: 'Nouvelle version', v: `v${item.version + 1}` },
        { k: 'Validation', v: item.validator },
        { k: 'Utilisé par', v: item.usedBy },
        ...warnings.map((check) => ({ k: 'Alerte acceptée', v: `${check.label} : ${check.detail}` })),
      ],
      confirmLabel: 'Soumettre',
      onConfirm: async () => {
        await change(`${path}/submit`, { body: { acknowledged } });
        toast({ message: 'Nouvelle version soumise pour validation.' });
      },
    });
  const review = (approved: boolean) =>
    confirm({
      tone: approved ? 'primary' : 'danger',
      title: approved ? `Publier la version ${item.version + 1} ?` : 'Refuser cette version ?',
      body: approved
        ? item.billing
          ? 'Les documents émis à partir de maintenant l’utilisent ; ceux déjà émis ne changent pas.'
          : 'Elle est utilisée dès maintenant par les scénarios et les envois.'
        : item.ready
          ? `La version ${item.version} reste en service.`
          : 'Le modèle reste non publié.',
      details: [
        { k: 'Modèle', v: `${item.name} (${item.channel})` },
        { k: 'Utilisé par', v: item.usedBy },
      ],
      reasonLabel: approved ? undefined : 'Motif du refus',
      confirmLabel: approved ? 'Valider et publier' : 'Refuser',
      onConfirm: async (reason) => {
        await change(`${path}/review`, { body: { approved, reason } });
        toast({ message: approved ? 'Nouvelle version publiée.' : 'Version refusée.' });
      },
    });
  const [previewing, setPreviewing] = useState(false);
  /** Written by the worker from the example chosen: asked, then read once ready (a few seconds at most). */
  const previewPdf = async () => {
    setPreviewing(true);
    const told = (message: string) => toast({ message, tone: 'danger' });
    try {
      const { id } = await api(templatePreviewAsked, `${path}/preview`, { method: 'POST', body: { sample: sampleId } });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { blob, name } = await downloadFile(`/templates/previews/${id}/file`);
          saveFile(blob, name);
          return;
        } catch (error) {
          const code = error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined;
          if (code !== 'NOT_READY') throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      told('L’aperçu n’est pas prêt. Réessayez dans un instant.');
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined;
      told(
        code === 'FIRM_INCOMPLETE'
          ? 'Des valeurs du cabinet ou du modèle sont encore entre crochets : complétez-les avant l’aperçu.'
          : code === 'NOT_AVAILABLE'
            ? 'L’aperçu PDF n’est pas encore disponible pour ce modèle.'
            : 'L’aperçu n’a pas pu être préparé. Réessayez dans un instant.',
      );
    } finally {
      setPreviewing(false);
    }
  };
  const test = () =>
    confirm({
      title: 'Envoyer un test ?',
      body: `Le message part avec les données de démonstration, à vous seulement${item.kind === 'SMS' ? ', sur votre mobile personnel' : ''}.`,
      details: [{ k: 'Modèle', v: item.name }],
      confirmLabel: 'Envoyer le test',
      onConfirm: async () => {
        try {
          await change(`${path}/test`);
        } catch (error) {
          // Refused by a rule, or too many tests: the dialog closes on the reason; any other failure, as before.
          const code = error instanceof ApiError && (error.status === 409 || error.status === 429) ? (error.body as { code?: string } | null)?.code : undefined;
          const reason = code ? TEST_REFUSALS[code] : undefined;
          if (!reason) throw error;
          toast({ message: reason, tone: 'danger' });
          return;
        }
        toast({ message: item.kind === 'SMS' ? 'Test envoyé à votre mobile.' : 'Test envoyé à votre adresse.' });
      },
    });
  return (
    <>
      <PageHeader
        title={item.name}
        description={`${item.channel} · ${item.category === 'COLLECTION' ? 'Recouvrement' : 'Facturation'} · utilisé ${item.uses.toLocaleString('fr-FR')} fois ce mois`}
        status={status}
        actions={[
          { label: 'Liste des champs de fusion', href: '/parametres/champs-de-fusion' },
          { label: 'Télécharger le fichier texte', primary: true, onPress: download },
        ]}
      />
      {!item.ready && item.status === 'PUBLISHED' && !editing && (
        <Alerte
          tone="info"
          title="Modèle pas encore publié"
          text={
            item.billing
              ? 'Adaptez son texte, ou gardez-le tel quel, puis soumettez-le : une fois validé, il est proposé dans Facturation.'
              : 'Écrivez son texte, puis soumettez-le : il ne sert à rien tant qu’il n’est pas validé.'
          }
        />
      )}
      {item.status === 'WAITING' && (
        <Alerte
          tone="info"
          title="En attente de validation"
          text={`${item.validator} : notification envoyée. ${item.ready ? `La version ${item.version} reste utilisée jusqu’à la validation.` : 'Le modèle n’est pas utilisé avant la validation.'}`}
        >
          {item.canValidate && (
            <div className={layout.inline}>
              <Bouton size="sm" label="Valider et publier" onPress={() => review(true)} />
              <Bouton size="sm" variant="danger-outline" label="Refuser" onPress={() => review(false)} />
            </div>
          )}
        </Alerte>
      )}
      {editing ? (
        <ZonesEditor
          name={item.name}
          zones={item.zones}
          initial={item.pending?.zones ?? current}
          current={current}
          currentVersion={item.version}
          fields={insertables(item)}
          draftKey={[path, sampleId, highlight]}
          draft={(zones) => api(templateDraft, `${path}/draft`, { method: 'POST', body: { zones, sample: sampleId, highlight } })}
          preview={(answer) =>
            answer?.render ? (
              <RenduModele item={item} data={answer.render} sampleId={sampleId} highlight={highlight} title="Aperçu du texte en cours" />
            ) : (
              <EtatListe kind="loading" compact count={2} />
            )
          }
          previewTools={previewTools}
          start={editing.start}
          // Complete from the start: it may be published as it is.
          asIs={!item.ready && item.billing !== null && !item.pending}
          onSave={saveEdited}
          onClose={() => setEditing(null)}
        />
      ) : (
        <div data-panes="wide" className={css.columns}>
          <div className={layout.stack}>
            <Carte title="Modèle">
              <div className={layout.stack}>
                <div className={layout.form}>
                  <ChampChoix
                    label="Modèle à modifier"
                    value={item.id}
                    options={(list.data?.items ?? [item]).map((entry) => ({ value: entry.id, label: entry.name }))}
                    onChange={(value) => value && void navigate(`/parametres/modeles/${value}`)}
                  />
                  <Champ label="Nom affiché dans l’application" value={item.name} readOnly />
                </div>
                <div className={layout.chips}>
                  {[
                    ['Type', item.channel],
                    ['Catégorie', item.category === 'COLLECTION' ? 'Recouvrement' : 'Facturation'],
                    item.ready ? ['Version en service', `v${item.version} du ${item.date}`] : ['Version', 'texte de départ'],
                    ['Validation', item.validator],
                  ].map(([label, value]) => (
                    <Badge key={label} label={`${label} : ${value}`} tone="neutral" />
                  ))}
                </div>
              </div>
            </Carte>
            <Carte
              title="Texte du modèle"
              info="Le cabinet écrit le texte, partie par partie ; la mise en page, les listes et les mentions imposées sont ajoutées par Legarec. Modifiez le texte dans l’espace, contrôlé à mesure que vous écrivez ; ou téléchargez le fichier texte, modifiez-le sans toucher aux titres « ## … », puis importez-le. Les champs de fusion s’écrivent {{debiteur.raison_sociale}}."
            >
              <div className={layout.stack}>
                <div className={css.file}>
                  <Badge label="TXT" tone="marine" />
                  <span className={`${layout.text} ${layout.grow}`}>
                    <span className={layout.strong}>{item.fileName}</span>
                    <span className={layout.hint}>
                      v{item.version} · {item.fileSize} · importé le {item.date} par {fullName(item.author)}
                    </span>
                  </span>
                  <Bouton variant="secondary" size="sm" icon="download" label="Télécharger" onPress={download} />
                  {editable && !item.pending && <Bouton size="sm" icon="edit" label="Modifier dans l’espace" onPress={() => edit()} />}
                </div>
                {/* Sent at once, never listed: what the API finds in it is shown under the zone. */}
                {item.canImport && item.status !== 'WAITING' && (!item.pending || errors.length > 0) && (
                  <DepotFichiers
                    label={`Déposez le fichier .txt ${item.pending ? 'corrigé' : 'modifié'} ici`}
                    hint="Texte en UTF-8, 500 Ko maximum, une section « ## … » par partie, sans HTML"
                    accept={accepted}
                    maxMb={0.5}
                    files={[]}
                    onChange={(files) => void importFile(files[0])}
                  />
                )}
                {fileError && <Alerte tone="danger" text={fileError} />}
                {item.pending && (
                  <div className={layout.stack} role="status">
                    <div className={layout.between}>
                      <span className={layout.strong}>
                        {errors.length > 0
                          ? `Import refusé : ${errors.length} erreur${errors.length > 1 ? 's' : ''} à corriger`
                          : warnings.length > 0
                            ? 'Texte conforme, alertes à valider'
                            : 'Texte conforme, prêt à être soumis'}
                      </span>
                      <span className={layout.hint}>{item.pending.fileName}</span>
                    </div>
                    <ChecksList
                      checks={item.pending.checks}
                      onLine={
                        editable
                          ? (line) => {
                              const check = item.pending?.checks.find((entry) => entry.label.endsWith(`ligne ${line}`));
                              edit(check ? checkPlace(item.zones, check) : null);
                            }
                          : undefined
                      }
                    />
                    {warnings.length > 0 && errors.length === 0 && item.status !== 'WAITING' && (
                      <Case label="J’ai vérifié ces alertes et je les accepte" checked={acknowledged} onToggle={setAcknowledged} />
                    )}
                  </div>
                )}
                {item.canImport && (item.pending || item.status === 'RESTORED') && item.status !== 'WAITING' && (
                  <div className={layout.inline}>
                    {errors.length === 0 && (
                      <Bouton size="sm" label="Soumettre pour validation" disabled={warnings.length > 0 && !acknowledged} onPress={submit} />
                    )}
                    {item.pending && (
                      <Bouton
                        variant={errors.length > 0 ? 'primary' : 'secondary'}
                        size="sm"
                        icon="edit"
                        label={errors.length > 0 ? 'Corriger dans l’espace' : 'Modifier dans l’espace'}
                        onPress={() => {
                          const first = errors.map((check) => checkPlace(item.zones, check)).find((place) => place !== null);
                          edit(first ?? null);
                        }}
                      />
                    )}
                    {item.pending && <Bouton variant="secondary" size="sm" label="Voir les changements" onPress={() => compare(item.pending!.zones)} />}
                    <Bouton variant="secondary" size="sm" label="Annuler l’import" onPress={() => void cancelImport()} />
                  </div>
                )}
                <div className={layout.between}>
                  <span className={layout.hint}>Champs utilisés dans ce modèle ({used.length})</span>
                  <Bouton variant="link" size="sm" label="Liste complète des champs de fusion" href="/parametres/champs-de-fusion" />
                </div>
                <div className={layout.chips}>
                  {used.map((code) => (
                    <span key={code} className={css.code} title={values[code] && withCentsMark(values[code])}>{`{{${code}}}`}</span>
                  ))}
                </div>
              </div>
            </Carte>
            <Carte
              title="Mentions imposées"
              info={`${kind === 'sms' ? 'Ajoutées à chaque SMS ; elles comptent dans la longueur du message.' : kind === 'collection' ? 'Ajoutées automatiquement en bas de chaque courrier envoyé pour le compte d’un créancier. Modifiables uniquement par le Directeur.' : 'Ajoutées automatiquement à chaque facture et devis. Modifiables uniquement par le Directeur.'} Le texte du modèle ne les contient pas : Legarec les place.`}
              footer="Textes validés par le cabinet."
            >
              <ul className={layout.body}>
                {MANDATORY[kind].map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </Carte>
            <Carte title="Historique des versions" padding="none">
              <ListeElements>
                {item.versions.map((version) => (
                  <ElementListe
                    key={version.number}
                    media={`v${version.number}`}
                    title={item.ready ? version.what : 'Texte de départ'}
                    description={item.ready ? version.who : 'Pas encore validé'}
                    actions={
                      <>
                        {item.ready ? (
                          <Badge label={version.state === 'PUBLISHED' ? 'Publiée' : 'Archivée'} tone={version.state === 'PUBLISHED' ? 'success' : 'neutral'} />
                        ) : (
                          <Badge label="Non publiée" tone="neutral" />
                        )}
                        {version.state === 'ARCHIVED' && item.canImport && item.status === 'PUBLISHED' && (
                          <Bouton
                            variant="ghost"
                            size="sm"
                            label="Restaurer"
                            ariaLabel={`Restaurer : v${version.number}`}
                            onPress={() =>
                              void change(`${path}/restore`, { body: { version: version.number } }).then(() =>
                                toast({
                                  message: `Version ${version.number} copiée dans un nouveau brouillon.`,
                                  undo: () => void change(`${path}/import`, { method: 'DELETE' }),
                                }),
                              )
                            }
                          />
                        )}
                      </>
                    }
                  />
                ))}
              </ListeElements>
            </Carte>
          </div>
          <section aria-labelledby="apercu-titre" className={`${layout.stack} ${css.preview}`}>
            <div className={layout.between}>
              <h2 id="apercu-titre" className={css.previewTitle}>
                Aperçu
              </h2>
              {previewTools}
            </div>
            <div className={css.paper} tabIndex={compact ? 0 : undefined}>
              <Apercu
                item={item}
                version={item.pending?.accepted ? 'pending' : 'current'}
                sampleId={sample?.id ?? ''}
                highlight={highlight}
                title={item.pending?.accepted ? 'Aperçu du fichier importé' : 'Aperçu du modèle'}
              />
            </div>
            <div className={layout.inline}>
              {item.pending?.accepted && (
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Comparer à la version en service"
                  onPress={() =>
                    openWindow({
                      id: `modele-${item.id}`,
                      title: `${item.name}, version ${item.version} en service`,
                      content: (
                        <div className={css.paper}>
                          <Apercu
                            item={item}
                            version="current"
                            sampleId={sample?.id ?? ''}
                            highlight={highlight}
                            title={`${item.name}, version ${item.version} en service`}
                          />
                        </div>
                      ),
                    })
                  }
                />
              )}
              <Bouton variant="secondary" size="sm" label="Télécharger l’aperçu (PDF)" loading={previewing} onPress={() => void previewPdf()} />
              {(item.kind === 'SMS' || item.kind === 'EMAIL') && item.canImport && (
                <Bouton variant="secondary" size="sm" label="M’envoyer un test" onPress={test} soon={soon('template-tests')} />
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/** Read only, with the merge fields of the first example: the « Afficher » of Paramètres › Modèles (05/12/2026). */
export function TemplateReadOnly({ item }: { item: TemplateDetail }) {
  return (
    <div className={css.paper}>
      <Apercu item={item} version="current" sampleId={item.samples[0]?.id ?? ''} highlight={false} title={`Aperçu de « ${item.name} »`} />
    </div>
  );
}

/**
 * The preview of a template as it leaves (13/12/2026): rendered by the API (React since 15/12/2026), the version asked filled with the
 * example chosen. A letter, an e-mail, an invoice, a quote or a contract in a frame without any right (no script, form or
 * navigation, nothing loaded from outside); a text message as its words, each value with its field.
 */
function Apercu({
  item,
  version,
  sampleId,
  highlight,
  title,
}: {
  item: TemplateDetail;
  version: 'current' | 'pending' | number;
  sampleId: string;
  highlight: boolean;
  title: string;
}) {
  const query = new URLSearchParams({ version: String(version), sample: sampleId, highlight: highlight ? '1' : '0' });
  const { data, error, refetch } = useApi(templateRender, `/templates/${encodeURIComponent(item.id)}/render?${query}`);
  if (!data)
    return error instanceof ApiError && error.status === 422 ? (
      <Alerte
        tone="danger"
        title="Aperçu impossible"
        text="Ce modèle ne se remplit pas avec le dossier d’exemple : un champ lui manque, ou le texte dépasse la longueur permise."
      />
    ) : (
      <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
    );
  return <RenduModele item={item} data={data} sampleId={sampleId} highlight={highlight} title={title} />;
}

/** A template rendered by the API (its version in service, a file waiting, or the text of the editor of the espace). */
function RenduModele({
  item,
  data,
  sampleId,
  highlight,
  title,
}: {
  item: TemplateDetail;
  data: TemplateRender;
  sampleId: string;
  highlight: boolean;
  title: string;
}) {
  const sample = item.samples.find((entry) => entry.id === sampleId) ?? item.samples[0];
  const text = data.segments.map((segment) => segment.text).join('');
  const measured = measureSms(text);
  return (
    <div className={layout.stack}>
      {data.incomplete && (
        <Alerte
          tone="warning"
          compact
          text="Des valeurs sont encore entre crochets : rien ne partirait avec elles. Complétez celles du cabinet dans Paramètres › Cabinet."
        />
      )}
      {item.kind === 'SMS' ? (
        <>
          <article aria-label="Aperçu du SMS" className={css.sms}>
            {data.segments.map((segment, index) =>
              segment.field ? (
                <span key={index} className={highlight ? css.field : undefined} title={`{{${segment.field}}}`}>
                  {segment.text}
                </span>
              ) : (
                <span key={index}>{segment.text}</span>
              ),
            )}
          </article>
          <span className={layout.hint}>
            {measured.length.toLocaleString('fr-FR')} caractères · {measured.segments} SMS
          </span>
        </>
      ) : (
        <>
          {item.kind === 'EMAIL' && (
            <div className={layout.text}>
              <span>
                <b>De :</b> {AUTOMATIC_SENDER}
              </span>
              <span>
                <b>À :</b> {[sample?.values['debiteur.contact'], sample?.values['debiteur.raison_sociale']].filter(Boolean).join(', ')}
              </span>
              <span>
                <b>Objet :</b> {data.subject}
              </span>
            </div>
          )}
          {/* Sandboxed without any permission: no script, form or navigation from an imported file. A letter, an invoice, a
              quote or a contract always as an A4 page (18/12/2026); an e-mail at the width of the window. */}
          {item.kind === 'EMAIL' ? (
            <iframe title={title} sandbox="" className={css.frame} srcDoc={framed(data.html)} />
          ) : (
            <PageA4 title={title} srcDoc={framed(data.html)} />
          )}
        </>
      )}
    </div>
  );
}
