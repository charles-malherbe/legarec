import {
  checkLine,
  EMAIL_CONFIG_FIELDS,
  TEMPLATE_FILE_TYPE,
  TRANSACTIONAL_EMAIL_GROUP_LABELS,
  isSecurityEmail,
  transactionalEmailDetail,
  transactionalEmailDraft,
  type TransactionalEmailDetail,
} from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import {
  ListeElements,
  ElementListe,
  Alerte,
  Badge,
  Bouton,
  Carte,
  Case,
  DepotFichiers,
  Differences,
  EtatListe,
  PageHeader,
  useConfirm,
  useFenetre,
  useToast,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useParams } from 'react-router';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { ChecksList, partsOf, TemplateEditor, type Insertable } from './TemplateEditor';
import css from './Templates.module.css';
import { Apercu, EmailRendu } from './TransactionalEmails';

const LIST = '/parametres/modeles?onglet=e-mails-transactionnels';
const STATUS = {
  PUBLISHED: (version: number) => ({ label: version > 1 ? `Version ${version} du cabinet publiée` : 'Modèle du kit en service', tone: 'success' as const }),
  IMPORTED: (version: number) => ({ label: `Version ${version + 1} importée, à soumettre`, tone: 'warning' as const }),
  RESTORED: () => ({ label: 'Version restaurée, à soumettre', tone: 'warning' as const }),
  WAITING: () => ({ label: 'En attente de validation', tone: 'info' as const }),
};

/**
 * What « Insérer un champ de fusion » offers in an e-mail (14/12/2026): its own values, those of an item of a list (written
 * in its loop), then the values of the firm.
 */
const insertables = (item: TransactionalEmailDetail): Insertable[] => [
  ...item.fields.map((code) => {
    const [list, field] = code.split('[].');
    return field
      ? { value: code, label: `{{${field}}}`, hint: `Dans {{#each ${list}}} … {{/each}}`, text: `{{${field}}}`, rooted: false }
      : { value: code, label: `{{${code}}}`, hint: 'Valeur de cet e-mail', text: `{{${code}}}`, rooted: true };
  }),
  ...EMAIL_CONFIG_FIELDS.map((code) => ({ value: code, label: `{{${code}}}`, hint: 'Valeur du cabinet', text: `{{${code}}}`, rooted: true })),
];

/**
 * An e-mail of « E-mails transactionnels » (request of the user, 13/12/2026, lot H3), changed as a template of « Recouvrement »:
 * its file (the subject on the first line, then its body in Handlebars) downloaded, changed, imported and checked by the
 * API, submitted, then published by the Director or the holder of the administrative delegation; « Revenir au modèle du kit »
 * brings the file of the kit back as a new version. Those of security are shown, never changed.
 */
export function TransactionalEmailPage() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useApi(transactionalEmailDetail, `/transactional-emails/${encodeURIComponent(id)}`);
  if (!data)
    return (
      <>
        <PageHeader
          title="E-mail transactionnel"
          description="Message envoyé automatiquement"
          actions={[{ label: 'Retour aux e-mails transactionnels', icon: 'arrow-left', href: LIST }]}
        />
        <div className={layout.card}>
          {error instanceof ApiError && error.status === 404 ? (
            <EtatListe kind="empty" title="E-mail introuvable" text="Cet e-mail n’existe pas, ou c’est une relance : voyez l’onglet « Recouvrement »." />
          ) : (
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
          )}
        </div>
      </>
    );
  return <Email key={data.id} item={data} />;
}

function Email({ item }: { item: TransactionalEmailDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const openWindow = useFenetre();
  const [acknowledged, setAcknowledged] = useState(false);
  const [fileError, setFileError] = useState('');
  const [lastImport, setLastImport] = useState<{ fileName: string; source: string } | null>(null);
  /** « Modifier dans l’espace »: open, with the line to show first. */
  const [editing, setEditing] = useState<{ start: { line: number; parts: string[] } | null } | null>(null);
  const path = `/transactional-emails/${item.id}`;
  const editable = item.canImport && item.status !== 'WAITING';
  const edit = (line: number | null = null, parts: string[] = []) => setEditing({ start: line === null ? null : { line, parts } });
  const saveEdited = async (source: string) => {
    const body = { fileName: `${item.id}-v${item.version + 1}.hbs`, source };
    setFileError('');
    setAcknowledged(false);
    await change(`${path}/import`, { body });
    setLastImport(body);
    setEditing(null);
  };
  const warnings = item.pending?.checks.filter((check) => check.level === 'WARNING') ?? [];
  const errors = item.pending?.checks.filter((check) => check.level === 'ERROR') ?? [];
  const status = STATUS[item.status](item.version);
  const download = () => saveFile(new Blob([item.source], { type: TEMPLATE_FILE_TYPE }), item.fileName);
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
    const kept = lastImport;
    try {
      await change(`${path}/import`, { method: 'DELETE' });
    } catch {
      setFileError('L’import n’a pas été annulé. Réessayez.');
      return;
    }
    toast({
      message: item.status === 'RESTORED' ? 'Restauration annulée.' : 'Import annulé.',
      undo: kept ? () => void change(`${path}/import`, { body: kept }) : () => void change(`${path}/import/undo`),
    });
  };
  const restore = (number: number) =>
    void change(`${path}/restore`, { body: number === 1 ? {} : { version: number } }).then(() =>
      toast({
        message:
          number === 1 ? 'Modèle du kit copié dans une nouvelle version, à soumettre.' : `Version ${number} copiée dans une nouvelle version, à soumettre.`,
        undo: () => void change(`${path}/import`, { method: 'DELETE' }),
      }),
    );
  const submit = () =>
    confirm({
      title: `Soumettre « ${item.name} » pour validation ?`,
      body: `Le Directeur valide la nouvelle version, ou le titulaire de la délégation administrative. Jusque-là, la version ${item.version} reste celle qui part.`,
      details: [
        { k: 'E-mail', v: item.name },
        { k: 'Nouvelle version', v: `v${item.version + 1}` },
        { k: 'Validation', v: item.validator },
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
        ? 'Elle part dès maintenant, à la place de la précédente, dans chaque e-mail de ce type.'
        : `La version ${item.version} reste celle qui part.`,
      details: [
        { k: 'E-mail', v: item.name },
        { k: 'Destinataires', v: item.to },
      ],
      reasonLabel: approved ? undefined : 'Motif du refus',
      confirmLabel: approved ? 'Valider et publier' : 'Refuser',
      onConfirm: async (reason) => {
        await change(`${path}/review`, { body: { approved, reason } });
        toast({ message: approved ? 'Nouvelle version publiée.' : 'Version refusée.' });
      },
    });
  const preview = item.pending?.accepted ? 'pending' : 'current';
  return (
    <>
      <PageHeader
        title={item.name}
        description={`E-mail transactionnel · ${TRANSACTIONAL_EMAIL_GROUP_LABELS[item.group]} · ${item.to}`}
        status={status}
        actions={[
          { label: 'Retour aux e-mails transactionnels', icon: 'arrow-left', href: LIST },
          ...(item.editable ? [{ label: 'Télécharger le modèle', primary: true, onPress: download }] : []),
        ]}
      />
      {!item.editable &&
        (isSecurityEmail(item.id) ? (
          <Alerte
            tone="info"
            title="E-mail de sécurité"
            text="Il garde le texte du kit d’e-mails validé : un e-mail de mot de passe, d’invitation, de vérification d’adresse, de double authentification, de nouvel appareil ou de code de signature ne se modifie pas."
          />
        ) : (
          <Alerte
            tone="info"
            title="Modèle du cabinet"
            text="Écrit par le cabinet, il n’a pas de fichier à télécharger ni à importer : il se lit ici avec la démonstration, et aucune règle ne l’envoie encore."
          />
        ))}
      {item.status === 'WAITING' && (
        <Alerte tone="info" title="En attente de validation" text={`${item.validator}. La version ${item.version} reste celle qui part jusqu’à la validation.`}>
          {item.canValidate && (
            <div className={layout.inline}>
              <Bouton size="sm" label="Valider et publier" onPress={() => review(true)} />
              <Bouton size="sm" variant="danger-outline" label="Refuser" onPress={() => review(false)} />
            </div>
          )}
        </Alerte>
      )}
      {editing ? (
        <TemplateEditor
          name={item.name}
          initial={item.pending?.source ?? item.source}
          current={item.source}
          currentVersion={item.version}
          fields={insertables(item)}
          draftKey={[path]}
          draft={(source) => api(transactionalEmailDraft, `${path}/draft`, { method: 'POST', body: { source } })}
          preview={(answer) =>
            answer?.preview ? (
              <EmailRendu item={item} label="Aperçu du texte en cours" preview={answer.preview} />
            ) : (
              <EtatListe kind="loading" compact count={2} />
            )
          }
          start={editing.start}
          onSave={saveEdited}
          onClose={() => setEditing(null)}
        />
      ) : (
        <div className={css.columns}>
          <div className={layout.stack}>
            <Carte title="E-mail">
              <div className={layout.stack}>
                <p className={layout.hint}>{item.trigger}</p>
                <div className={layout.chips}>
                  {[
                    ['Destinataires', item.to],
                    ['Version en service', item.version > 1 ? `v${item.version} du ${item.date}` : 'v1, modèle du kit'],
                    ...(item.editable ? [['Validation', item.validator]] : []),
                  ].map(([label, value]) => (
                    <Badge key={label} label={`${label} : ${value}`} tone="neutral" />
                  ))}
                </div>
              </div>
            </Carte>
            {item.editable && (
              <Carte
                title="Fichier du modèle"
                info="Modifiez le modèle dans l’espace, contrôlé à mesure que vous écrivez ; ou téléchargez-le, modifiez-le dans votre éditeur, puis importez la nouvelle version. La première ligne donne l’objet ; le texte reste entre {{#> layout}} et {{/layout}}, et les champs s’écrivent {{case.reference}}."
              >
                <div className={layout.stack}>
                  <div className={css.file}>
                    <Badge label="HBS" tone="marine" />
                    <span className={`${layout.text} ${layout.grow}`}>
                      <span className={`${layout.strong} ${css.wraps}`}>{item.fileName}</span>
                      <span className={layout.hint}>
                        v{item.version} · {item.fileSize} · {item.version > 1 ? `publiée le ${item.date} par ${item.author}` : 'modèle du kit'}
                      </span>
                    </span>
                    <Bouton variant="secondary" size="sm" icon="download" label="Télécharger" onPress={download} />
                    {editable && !item.pending && <Bouton size="sm" icon="edit" label="Modifier dans l’espace" onPress={() => edit()} />}
                  </div>
                  {/* Sent at once, never listed: what the API finds in it is shown under the zone. */}
                  {item.canImport && item.status !== 'WAITING' && (!item.pending || errors.length > 0) && (
                    <DepotFichiers
                      label={`Déposez le fichier .hbs ${item.pending ? 'corrigé' : 'modifié'} ici`}
                      hint="Fichier .hbs en UTF-8, 500 Ko maximum, sans script ni ressource externe"
                      accept=".hbs,.html,.txt"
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
                        <span className={`${layout.hint} ${css.wraps}`}>{item.pending.fileName}</span>
                      </div>
                      <ChecksList checks={item.pending.checks} onLine={editable ? edit : undefined} />
                      {warnings.length > 0 && errors.length === 0 && item.status !== 'WAITING' && (
                        <Case label="J’ai vérifié ces alertes et je les accepte" checked={acknowledged} onToggle={setAcknowledged} />
                      )}
                    </div>
                  )}
                  {item.canImport && item.pending && item.status !== 'WAITING' && (
                    <div className={layout.inline}>
                      {errors.length === 0 && (
                        <Bouton size="sm" label="Soumettre pour validation" disabled={warnings.length > 0 && !acknowledged} onPress={submit} />
                      )}
                      <Bouton
                        variant={errors.length > 0 ? 'primary' : 'secondary'}
                        size="sm"
                        icon="edit"
                        label={errors.length > 0 ? 'Corriger dans l’espace' : 'Modifier dans l’espace'}
                        onPress={() => {
                          const first = errors.find((check) => checkLine(check) !== null);
                          edit(first ? checkLine(first) : null, first ? partsOf(first) : []);
                        }}
                      />
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="Voir les changements"
                        onPress={() =>
                          openWindow({
                            id: `e-mail-changements-${item.id}`,
                            title: `${item.name} : changements par rapport à la version ${item.version}`,
                            content: (
                              <Differences
                                label={`Changements par rapport à la version ${item.version} en service`}
                                previous={item.source}
                                current={item.pending!.source}
                              />
                            ),
                          })
                        }
                      />
                      <Bouton variant="secondary" size="sm" label="Annuler l’import" onPress={() => void cancelImport()} />
                    </div>
                  )}
                  <span className={layout.hint}>
                    Champs de cet e-mail ({item.fields.length}), en plus des valeurs du cabinet {'{{config.…}}'} ; dans une liste, entre {'{{#each …}}'} et{' '}
                    {'{{/each}}'} :
                  </span>
                  <div className={layout.chips}>
                    {item.fields.map((code) => (
                      <span key={code} className={css.code}>{`{{${code}}}`}</span>
                    ))}
                  </div>
                </div>
              </Carte>
            )}
            <Carte title="Historique des versions" padding="none">
              <ListeElements>
                {item.versions.map((version) => (
                  <ElementListe
                    key={version.number}
                    media={`v${version.number}`}
                    title={version.what}
                    description={version.who}
                    actions={
                      <>
                        <Badge label={version.state === 'PUBLISHED' ? 'En service' : 'Archivée'} tone={version.state === 'PUBLISHED' ? 'success' : 'neutral'} />
                        {version.state === 'ARCHIVED' && item.canImport && item.status === 'PUBLISHED' && (
                          <Bouton
                            variant="ghost"
                            size="sm"
                            label={version.number === 1 ? 'Revenir au modèle du kit' : 'Restaurer'}
                            ariaLabel={version.number === 1 ? 'Revenir au modèle du kit' : `Restaurer : v${version.number}`}
                            onPress={() => restore(version.number)}
                          />
                        )}
                      </>
                    }
                  />
                ))}
              </ListeElements>
            </Carte>
          </div>
          <section aria-labelledby="apercu-titre" className={layout.stack}>
            <h2 id="apercu-titre" className={css.previewTitle}>
              {preview === 'pending' ? 'Aperçu du fichier importé' : 'Aperçu'}
            </h2>
            <div className={css.paper}>
              <Apercu key={preview} item={item} version={preview} label={preview === 'pending' ? `Fichier importé : ${item.name}` : `Aperçu : ${item.name}`} />
            </div>
            {preview === 'pending' && (
              <div className={layout.inline}>
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Comparer à la version en service"
                  onPress={() =>
                    openWindow({
                      id: `e-mail-${item.id}`,
                      title: `${item.name}, version ${item.version} en service`,
                      content: (
                        <div className={css.paper}>
                          <Apercu item={item} label={`${item.name}, version ${item.version} en service`} />
                        </div>
                      ),
                    })
                  }
                />
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
