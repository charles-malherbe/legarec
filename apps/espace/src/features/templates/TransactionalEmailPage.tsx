import { TEMPLATE_FILE_TYPE, TRANSACTIONAL_EMAIL_GROUP_LABELS, transactionalEmailDetail, type TransactionalEmailDetail } from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, Case, DepotFichiers, EtatListe, Icone, PageHeader, useConfirm, useFenetre, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './Templates.module.css';
import { Apercu } from './TransactionalEmails';

const LIST = '/parametres/modeles?onglet=e-mails-transactionnels';
const STATUS = {
  PUBLISHED: (version: number) => ({ label: version > 1 ? `Version ${version} du cabinet publiée` : 'Modèle du kit en service', tone: 'success' as const }),
  IMPORTED: (version: number) => ({ label: `Version ${version + 1} importée, à soumettre`, tone: 'warning' as const }),
  RESTORED: () => ({ label: 'Version restaurée, à soumettre', tone: 'warning' as const }),
  WAITING: () => ({ label: 'En attente de validation', tone: 'info' as const }),
};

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
        <PageHeader title="E-mail transactionnel" actions={[{ label: 'Retour aux e-mails transactionnels', href: LIST }]} />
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
  const path = `/transactional-emails/${item.id}`;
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
          { label: 'Retour aux e-mails transactionnels', href: LIST },
          ...(item.editable ? [{ label: 'Télécharger le modèle', primary: true, onPress: download }] : []),
        ]}
      />
      {!item.editable && (
        <Alerte
          tone="info"
          title="E-mail de sécurité"
          text="Il garde le texte du kit d’e-mails validé : un e-mail de mot de passe, d’invitation, de vérification d’adresse, de double authentification, de nouvel appareil ou de code de signature ne se modifie pas."
        />
      )}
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
              description="Téléchargez le modèle, modifiez-le dans votre éditeur, puis importez la nouvelle version. La première ligne donne l’objet ; le texte reste entre {{#> layout}} et {{/layout}}, et les champs s’écrivent {{case.reference}}."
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
                {item.canImport && item.pending && item.status !== 'WAITING' && (
                  <div className={layout.inline}>
                    {errors.length === 0 && (
                      <Bouton size="sm" label="Soumettre pour validation" disabled={warnings.length > 0 && !acknowledged} onPress={submit} />
                    )}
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
            <ol className={layout.list}>
              {item.versions.map((version) => (
                <li key={version.number}>
                  <span className={layout.strong}>v{version.number}</span>
                  <span className={`${layout.text} ${layout.grow}`}>
                    <span>{version.what}</span>
                    <span className={layout.hint}>{version.who}</span>
                  </span>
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
                </li>
              ))}
            </ol>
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
    </>
  );
}
