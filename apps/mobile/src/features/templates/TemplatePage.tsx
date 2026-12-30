import {
  administersOffice,
  fieldsOf,
  fullName,
  templateDetail,
  templatePreviewAsked,
  withCentsMark,
  type TemplateDetail,
  type Zones,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { shareFile } from '../../lib/files';
import { open } from '../../lib/open';
import { RefusedError } from '../../lib/refusals';
import { useUser } from '../../lib/session';
import { usePreparedPdf } from '../../lib/usePreparedPdf';
import { Select } from '../../ui/forms';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Badge, Button, Card, css, Empty, Fact, Failure, Loading, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { BlockView } from '../help/Blocks';
import { useAct } from '../useAct';
import { Preview } from './Preview';
import { nextFileName, zonesOf } from './text';
import { History, PendingVersion, useVersions, Waiting, type Words } from './Versions';
import { mandatoryOf, TEST_REFUSALS } from './words';
import { ZoneDifferences } from './ZoneDifferences';
import { ZonesEditor } from './ZonesEditor';

const STATUS: Record<TemplateDetail['status'], (version: number) => { label: string; tone: Tone }> = {
  PUBLISHED: (version) => ({ label: `Version ${version} publiée`, tone: 'success' }),
  IMPORTED: (version) => ({ label: `Version ${version + 1} importée, à soumettre`, tone: 'warning' }),
  RESTORED: () => ({ label: 'Ancienne version restaurée, à soumettre', tone: 'warning' }),
  WAITING: () => ({ label: 'En attente de validation', tone: 'info' }),
};
/** Refused: most likely hidden or shown again by someone else meanwhile. */
const REFUSED = 'Le modèle a changé entre-temps : rechargez la page, puis réessayez.';

export function TemplatePage({ id }: { id: string }) {
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(id)}`);
  if (data) return <Template key={data.id} item={data} onRefresh={() => void refetch()} />;
  if (error instanceof ApiError && error.status === 404)
    return <Empty title="Modèle introuvable" text="Ce modèle n’existe pas ou n’est plus utilisé." icon="template" />;
  return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
}

function Template({ item, onRefresh }: { item: TemplateDetail; onRefresh: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { prepare, pending: preparing } = usePreparedPdf();
  const [sampleId, setSampleId] = useState(item.samples[0]?.id ?? '');
  const [editing, setEditing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const path = `/templates/${item.id}`;
  const category = item.category === 'COLLECTION' ? 'Recouvrement' : 'Facturation';
  const named = `${item.name} (${item.channel})`;
  const words: Words = {
    submitBody: `Le Directeur reçoit une notification, ainsi que le Responsable par délégation. Tant que la nouvelle version n’est pas validée, la version ${item.version} reste utilisée par les scénarios et les envois.`,
    submitDetails: [
      { k: 'Modèle', v: named },
      { k: 'Nouvelle version', v: `v${item.version + 1}` },
      { k: 'Validation', v: item.validator },
      { k: 'Utilisé par', v: item.usedBy },
    ],
    approveBody: 'Elle est utilisée dès maintenant par les scénarios et les envois.',
    refuseBody: `La version ${item.version} reste en service.`,
    reviewDetails: [
      { k: 'Modèle', v: named },
      { k: 'Utilisé par', v: item.usedBy },
    ],
    what: 'Texte',
    inService: 'Publiée',
    restored: (version) => `Version ${version} copiée dans un nouveau brouillon.`,
  };
  const versions = useVersions(path, item, words);
  const current = zonesOf(item);
  const editable = item.canImport && item.status !== 'WAITING';
  const refused = item.pending?.checks.some((check) => check.level === 'ERROR') ?? false;
  const save = async (zones: Zones) => {
    await change(`${path}/import`, { body: { fileName: nextFileName(item), zones } });
    setEditing(false);
  };
  if (editing) return <ZonesEditor item={item} sampleId={sampleId} onSave={save} onClose={() => setEditing(false)} />;

  const used = [...new Set(Object.values(current).flatMap((text) => fieldsOf(text)))];
  const values = item.samples.find((entry) => entry.id === sampleId)?.values ?? {};
  const mandatory = mandatoryOf(item);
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
          const reason = error instanceof ApiError && (error.status === 409 || error.status === 429) ? TEST_REFUSALS[error.code ?? ''] : undefined;
          throw reason ? new RefusedError(reason) : error;
        }
        toast({ message: item.kind === 'SMS' ? 'Test envoyé à votre mobile.' : 'Test envoyé à votre adresse.' });
      },
    });
  return (
    <FormPage onRefresh={onRefresh}>
      <View style={{ gap: 6 }}>
        <Txt kind="title">{item.name}</Txt>
        <Txt kind="small">{`${item.channel} · ${category} · utilisé ${item.uses.toLocaleString('fr-FR')} fois ce mois`}</Txt>
        <View style={css.wrap}>
          <Badge {...STATUS[item.status](item.version)} />
          {item.hidden && <Badge label="Masqué" tone="neutral" />}
        </View>
        {!!item.whileHidden && <Txt kind="small">{item.whileHidden}</Txt>}
      </View>
      <Waiting
        item={item}
        versions={versions}
        text={`${item.validator} : notification envoyée. La version ${item.version} reste utilisée jusqu’à la validation.`}
      />
      <Card title={item.pending?.accepted ? 'Aperçu du fichier importé' : 'Aperçu du modèle'}>
        <Select
          label="Dossier utilisé pour l’aperçu"
          value={sampleId}
          options={item.samples.map((entry) => ({ value: entry.id, label: entry.label }))}
          onChange={setSampleId}
        />
        <Preview item={item} version={item.pending?.accepted ? 'pending' : 'current'} sampleId={sampleId} />
        <Button
          look="secondary"
          icon="file"
          label="Aperçu en PDF"
          busy={preparing !== null}
          onPress={() =>
            void prepare(
              `Aperçu : ${item.name}`,
              item.id,
              templatePreviewAsked,
              `${path}/preview`,
              { sample: sampleId },
              (id) => `/templates/previews/${id}/file`,
              {
                FIRM_INCOMPLETE: 'Des valeurs du cabinet ou du modèle sont encore entre crochets : complétez-les avant l’aperçu.',
                NOT_AVAILABLE: 'L’aperçu PDF n’est pas encore disponible pour ce modèle.',
              },
            )
          }
        />
        {(item.kind === 'SMS' || item.kind === 'EMAIL') && item.canImport && <Button look="secondary" icon="send" label="M’envoyer un test" onPress={test} />}
      </Card>
      <Card title="Texte du modèle">
        <Txt kind="small">Le cabinet écrit le texte, partie par partie ; la mise en page, les listes et les mentions imposées sont ajoutées par Legarec.</Txt>
        <Fact label="Version en service" value={`v${item.version} du ${item.date}`} />
        <Fact label="Importé par" value={fullName(item.author)} />
        <Fact label="Validation" value={item.validator} />
        <PendingVersion item={item} words={words} versions={versions} />
        {editable && (
          <Button
            look={refused ? 'primary' : 'secondary'}
            icon="edit"
            label={refused ? 'Corriger le texte' : 'Modifier le texte'}
            onPress={() => setEditing(true)}
          />
        )}
        {item.pending && <Button look="secondary" label="Voir les changements" onPress={() => setComparing(true)} />}
        <Button look="link" icon="download" label="Télécharger le fichier texte" onPress={() => void shareFile(item.fileName, 'text/plain', item.source)} />
      </Card>
      <Card title={`Champs utilisés dans ce modèle (${used.length})`}>
        {used.map((code) => (
          <View key={code} accessible>
            <Txt selectable>{`{{${code}}}`}</Txt>
            {!!values[code] && <Txt kind="small">{withCentsMark(values[code])}</Txt>}
          </View>
        ))}
        <Button look="link" icon="list" label="Liste complète des champs de fusion" onPress={() => open('/parametres/champs-de-fusion')} />
      </Card>
      <Card title="Mentions imposées">
        <Txt kind="small">{`${mandatory.where} Le texte du modèle ne les contient pas : Legarec les place.`}</Txt>
        <BlockView block={{ kind: 'list', items: mandatory.texts }} />
        <Txt kind="small">Textes validés par le cabinet.</Txt>
      </Card>
      <History item={item} words={words} versions={versions} />
      <Visibility item={item} />
      {comparing && item.pending && (
        <Sheet title={`${item.name} : changements par rapport à la version ${item.version}`} onClose={() => setComparing(false)}>
          <ZoneDifferences zones={item.zones} previous={current} current={item.pending.zones} version={item.version} />
        </Sheet>
      )}
    </FormPage>
  );
}

/** Hidden or shown again at once, with « Annuler »; one that the firm added is removed for good, asked first. */
function Visibility({ item }: { item: TemplateDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  if (!administersOffice(useUser())) return null;
  const turn = (hide: boolean) =>
    change(`/templates/${item.id}/${hide ? 'hide' : 'show'}`).catch((error: unknown) => {
      throw error instanceof ApiError ? new RefusedError(REFUSED) : error;
    });
  const hide = !item.hidden;
  const toggle = () =>
    act(
      () => turn(hide),
      hide
        ? `« ${item.name} » est masqué : il n’est plus proposé à l’envoi ni à la génération.${item.whileHidden ? ` ${item.whileHidden}` : ''}`
        : `« ${item.name} » est de nouveau proposé à l’envoi et à la génération.`,
      () => turn(!hide),
    );
  const remove = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer le modèle « ${item.name} » ?`,
      body: 'Il disparaît de la liste et ne peut plus être réaffiché : pour le mettre de côté, masquez-le plutôt. Ses versions, l’historique et les documents déjà générés restent intacts ; une version en attente de validation est annulée.',
      confirmLabel: 'Supprimer le modèle',
      details: [
        { k: 'Modèle', v: item.name },
        { k: 'Canal', v: item.channel },
        { k: 'Catégorie', v: item.category === 'BILLING' ? 'Facturation' : 'Recouvrement' },
        { k: 'Documents déjà générés', v: 'Conservés' },
      ],
      onConfirm: async () => {
        try {
          await change(`/templates/${item.id}`, { method: 'DELETE' });
        } catch (error) {
          throw error instanceof ApiError ? new RefusedError(REFUSED) : error;
        }
        toast({ message: 'Modèle supprimé.' });
        router.back();
      },
    });
  return (
    <Card title="Dans la liste">
      <Button look="secondary" icon={hide ? 'eyeOff' : 'eye'} label={hide ? 'Masquer' : 'Réafficher'} disabled={busy} onPress={() => void toggle()} />
      {item.custom && <Button look="danger" icon="trash" label="Supprimer" onPress={remove} />}
    </Card>
  );
}
