import {
  AUTOMATIC_SENDER,
  fullName,
  measureSms,
  templateDetail,
  templatePreviewAsked,
  templateRender,
  templatesData,
  type TemplateDetail,
} from '@legarec/contracts';
import { download as downloadFile, saveFile } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampChoix,
  DepotFichiers,
  EtatListe,
  Icone,
  Interrupteur,
  PageHeader,
  useConfirm,
  useFenetre,
  useToast,
} from '@legarec/ui';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { soon } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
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
/** The invoices, quotes and contracts keep the preview of the espace until their templates leave by the API (lot H2). */
const LEGAL = {
  billing: [
    'Paiement à 30 jours à réception. Escompte pour paiement anticipé : néant. Catégorie de l’opération : prestation de services.',
    'En cas de retard : pénalités au taux de [TAUX DES PÉNALITÉS] et indemnité forfaitaire de 40 € pour frais de recouvrement (art. L. 441-10 du Code de commerce).',
    'Legarec · SIREN [SIREN] · TVA intracommunautaire [N° TVA] · [CAPITAL ET RCS]',
  ],
  contract: [
    'Legarec · SIREN [SIREN] · [CAPITAL ET RCS] · représentée par la direction',
    'Données personnelles : Legarec agit en sous-traitant de {{client.nom}} pour les données des dossiers (art. 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
  ],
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
  item.kind === 'SMS' ? 'sms' : item.kind === 'CONTRACT' ? 'contract' : item.category === 'COLLECTION' ? 'collection' : ('billing' as const);
/** Rendered by the API with Handlebars, as it leaves (13/12/2026): the letters, e-mails and text messages of recovery. */
const rendered = (item: TemplateDetail) => item.kind === 'LETTER' || item.kind === 'EMAIL' || item.kind === 'SMS';

export function TemplatePage() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(id)}`);
  if (!data)
    return (
      <>
        <PageHeader title="Modèle" />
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
  const [acknowledged, setAcknowledged] = useState(false);
  const [fileError, setFileError] = useState('');
  const [lastImport, setLastImport] = useState<{ fileName: string; source: string } | null>(null);
  const sample = item.samples.find((entry) => entry.id === sampleId) ?? item.samples[0];
  const values = sample?.values ?? {};
  const kind = family(item);
  const path = `/templates/${item.id}`;
  const extension = item.kind === 'SMS' ? 'txt' : 'html';
  const used = [...new Set([...`${item.subject ?? ''} ${item.body}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/gu)].map((match) => match[1] ?? ''))];
  const warnings = item.pending?.checks.filter((check) => check.level === 'WARNING') ?? [];
  const errors = item.pending?.checks.filter((check) => check.level === 'ERROR') ?? [];
  const status = STATUS[item.status](item.version);
  const download = () => saveFile(new Blob([item.source], { type: item.kind === 'SMS' ? 'text/plain' : 'text/html' }), item.fileName);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError('');
    setAcknowledged(false);
    try {
      const body = { fileName: file.name, source: await file.text() };
      await change(`${path}/import`, { body });
      setLastImport(body);
    } catch {
      setFileError('Le fichier n’a pas pu être contrôlé. Réessayez.');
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
      body: `Le Directeur reçoit une notification, ainsi que le Responsable par délégation. Tant que la nouvelle version n’est pas validée, la version ${item.version} reste utilisée par les scénarios et les envois.`,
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
      body: approved ? 'Elle est utilisée dès maintenant par les scénarios et les envois.' : `La version ${item.version} reste en service.`,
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
        description={`${item.channel} · ${item.category === 'COLLECTION' ? 'Recouvrement' : 'Facturation'} · utilisé ${item.uses.toLocaleString('fr-FR')} fois ce mois · ${item.usedBy}`}
        status={status}
        actions={[
          { label: 'Liste des champs de fusion', href: '/parametres/champs-de-fusion' },
          { label: `Télécharger le fichier ${extension.toUpperCase()}`, primary: true, onPress: download },
        ]}
      />
      {item.status === 'WAITING' && (
        <Alerte
          tone="info"
          title="En attente de validation"
          text={`${item.validator} : notification envoyée. La version ${item.version} reste utilisée jusqu’à la validation.`}
        >
          {item.canValidate && (
            <div className={layout.inline}>
              <Bouton size="sm" label="Valider et publier" onPress={() => review(true)} />
              <Bouton size="sm" variant="danger-outline" label="Refuser" onPress={() => review(false)} />
            </div>
          )}
        </Alerte>
      )}
      <div className={css.columns}>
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
                  ['Version en service', `v${item.version} du ${item.date}`],
                  ['Validation', item.validator],
                ].map(([label, value]) => (
                  <Badge key={label} label={`${label} : ${value}`} tone="neutral" />
                ))}
              </div>
            </div>
          </Carte>
          <Carte
            title={`Fichier ${extension.toUpperCase()} du modèle`}
            description="Téléchargez le fichier, modifiez-le dans votre éditeur, puis importez la nouvelle version. Les champs de fusion s’écrivent {{debiteur.raison_sociale}}."
          >
            <div className={layout.stack}>
              <div className={css.file}>
                <Badge label={extension.toUpperCase()} tone="marine" />
                <span className={`${layout.text} ${layout.grow}`}>
                  <span className={layout.strong}>{item.fileName}</span>
                  <span className={layout.hint}>
                    v{item.version} · {item.fileSize} · importé le {item.date} par {fullName(item.author)}
                  </span>
                </span>
                <Bouton variant="secondary" size="sm" icon="download" label="Télécharger" onPress={download} />
              </div>
              {/* Sent at once, never listed: what the API finds in it is shown under the zone. */}
              {item.canImport && item.status !== 'WAITING' && (!item.pending || errors.length > 0) && (
                <DepotFichiers
                  label={`Déposez le fichier .${extension} ${item.pending ? 'corrigé' : 'modifié'} ici`}
                  hint={`${extension.toUpperCase()} en UTF-8, 500 Ko maximum, sans script ni ressource externe`}
                  accept={`.${extension}`}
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
                          ? 'Fichier conforme, alertes à valider'
                          : 'Fichier conforme, prêt à être soumis'}
                    </span>
                    <span className={layout.hint}>{item.pending.fileName}</span>
                  </div>
                  <ul className={css.checks}>
                    {item.pending.checks.map((check) => (
                      <li key={check.label + check.detail}>
                        <Icone
                          icon={check.level === 'OK' ? 'check' : check.level === 'WARNING' ? 'alert' : 'x'}
                          size={16}
                          color={`var(--${{ OK: 'success', WARNING: 'warning', ERROR: 'danger' }[check.level]}-fg)`}
                        />
                        <span className={layout.text}>
                          <span>
                            {check.level === 'WARNING' && 'Alerte : '}
                            {check.level === 'ERROR' && 'Erreur : '}
                            {check.label}
                          </span>
                          {check.detail && <span className={layout.hint}>{check.detail}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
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
                  <Bouton variant="secondary" size="sm" label="Annuler l’import" onPress={() => void cancelImport()} />
                </div>
              )}
              <div className={layout.between}>
                <span className={layout.hint}>Champs utilisés dans ce modèle ({used.length})</span>
                <Bouton variant="link" size="sm" label="Liste complète des champs de fusion" href="/parametres/champs-de-fusion" />
              </div>
              <div className={layout.chips}>
                {used.map((code) => (
                  <span key={code} className={css.code} title={values[code]}>{`{{${code}}}`}</span>
                ))}
              </div>
            </div>
          </Carte>
          <Carte
            title="Mentions imposées"
            description={`${kind === 'sms' ? 'Ajoutées à chaque SMS ; elles comptent dans la longueur du message.' : kind === 'collection' ? 'Ajoutées automatiquement en bas de chaque courrier envoyé pour le compte d’un créancier. Modifiables uniquement par le Directeur.' : 'Ajoutées automatiquement à chaque facture et devis. Modifiables uniquement par le Directeur.'} Bloc à placer dans le fichier : {{> ${item.block}}}`}
            footer="Textes validés par le cabinet."
          >
            <ul className={layout.body}>
              {MANDATORY[kind].map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </Carte>
          <Carte title="Historique des versions" padding="none">
            <ol className={layout.list}>
              {item.versions.map((version) => (
                <li key={version.number}>
                  <span className={layout.strong}>v{version.number}</span>
                  <span className={`${layout.text} ${layout.grow}`}>
                    <span>{version.what}</span>
                    <span className={layout.hint}>{version.who}</span>
                  </span>
                  <Badge label={version.state === 'PUBLISHED' ? 'Publiée' : 'Archivée'} tone={version.state === 'PUBLISHED' ? 'success' : 'neutral'} />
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
                </li>
              ))}
            </ol>
          </Carte>
        </div>
        <section aria-labelledby="apercu-titre" className={layout.stack}>
          <div className={layout.between}>
            <h2 id="apercu-titre" className={css.previewTitle}>
              Aperçu
            </h2>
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
          </div>
          <div className={css.paper}>
            {rendered(item) ? (
              <Apercu
                item={item}
                version={item.pending?.accepted ? 'pending' : 'current'}
                sampleId={sample?.id ?? ''}
                highlight={highlight}
                title={item.pending?.accepted ? 'Aperçu du fichier importé' : 'Aperçu du modèle'}
              />
            ) : item.pending?.accepted ? (
              <Alerte
                tone="info"
                compact
                text="Le fichier importé est contrôlé ; son aperçu viendra avec la mise en page des factures. La version en service reste montrée dans « Comparer à la version en service »."
              />
            ) : (
              <Preview item={item} values={values} highlight={highlight} kind={kind === 'contract' ? 'contract' : 'billing'} />
            )}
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
                        {rendered(item) ? (
                          <Apercu
                            item={item}
                            version="current"
                            sampleId={sample?.id ?? ''}
                            highlight={highlight}
                            title={`${item.name}, version ${item.version} en service`}
                          />
                        ) : (
                          <Preview item={item} values={values} highlight={highlight} kind={kind === 'contract' ? 'contract' : 'billing'} />
                        )}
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
    </>
  );
}

/** Read only, with the merge fields of the first example: the « Afficher » of Paramètres › Modèles (05/12/2026). */
export function TemplateReadOnly({ item }: { item: TemplateDetail }) {
  return (
    <div className={css.paper}>
      {rendered(item) ? (
        <Apercu item={item} version="current" sampleId={item.samples[0]?.id ?? ''} highlight={false} title={`Aperçu de « ${item.name} »`} />
      ) : (
        <Preview item={item} values={item.samples[0]?.values ?? {}} highlight={false} kind={family(item) === 'contract' ? 'contract' : 'billing'} />
      )}
    </div>
  );
}

/**
 * The preview of a letter, an e-mail or a text message as it leaves (13/12/2026): rendered by the API with Handlebars, the
 * version asked filled with the example chosen. A letter or an e-mail in a frame without any right (no script, form or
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
          {/* Sandboxed without any permission: no script, form or navigation from an imported file. */}
          <iframe title={title} sandbox="" className={css.frame} srcDoc={framed(data.html)} />
        </>
      )}
    </div>
  );
}

/** The invoices, quotes and contracts, drawn by the espace until their templates leave by the API (lot H2). */
function Preview({ item, values, highlight, kind }: { item: TemplateDetail; values: Record<string, string>; highlight: boolean; kind: keyof typeof LEGAL }) {
  const fill = (text: string) =>
    text.split(/(\{\{\s*[^{}\s]+\s*\}\})/u).map((part, index) => {
      const code = /^\{\{\s*([^{}\s]+)\s*\}\}$/u.exec(part)?.[1];
      if (!code) return part;
      return (
        <span key={index} className={highlight ? css.field : undefined} title={part}>
          {values[code] ?? part}
        </span>
      );
    });
  const paragraphs = item.body.split(/\n\s*\n/).map((text, index) => <p key={index}>{fill(text)}</p>);
  const legal = (
    <div className={css.legal}>
      <span>Mentions obligatoires, ajoutées automatiquement</span>
      {LEGAL[kind].map((text) => (
        <span key={text}>{fill(text)}</span>
      ))}
    </div>
  );
  const billing = item.kind === 'INVOICE';
  return (
    <article aria-label="Aperçu du document" className={css.doc}>
      <div className={css.row}>
        <div className={layout.text}>
          <b className={css.brand}>Legarec</b>
          <span>Cabinet de recouvrement amiable</span>
          <span>{billing ? 'Paris · SIREN [SIREN] · TVA [N° TVA]' : 'Paris · 01 87 88 02 98'}</span>
          {!billing && <span>administratif@legarec.fr</span>}
        </div>
        {billing && (
          <div className={layout.text}>
            <b>{item.quote ? 'Devis' : 'Facture'}</b>
            <span>
              {item.quote ? 'DE-2026-0043' : values['document.numero']} · {values['date.jour']}
            </span>
          </div>
        )}
      </div>
      <div className={css.address}>{fill('{{client.nom}}\n{{client.contact}}\n{{client.adresse}}')}</div>
      {item.subject && (
        <p>
          <b>{billing ? '' : 'Objet : '}</b>
          {fill(item.subject)}
        </p>
      )}
      {billing && (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">Désignation</th>
                <th scope="col">Montant HT</th>
              </tr>
            </thead>
            <tbody>
              {item.lines.map((line) => (
                <tr key={line.label}>
                  <td>
                    <span className={layout.text}>
                      <span>{line.label}</span>
                      <small>{line.detail}</small>
                    </span>
                  </td>
                  <td>{fill(line.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {item.totals.map((value, index) => (
            <div key={index} className={css.row}>
              <span>{['Total HT', 'TVA 20 %', 'Total TTC'][index]}</span>
              <b>{value}</b>
            </div>
          ))}
        </>
      )}
      {paragraphs}
      {!billing && <p>{fill('Fait à Paris, le {{date.jour}}, en deux exemplaires.')}</p>}
      {legal}
    </article>
  );
}
