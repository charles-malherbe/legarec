import type { TemplateCheck, TemplateDetail, TransactionalEmailDetail } from '@legarec/contracts';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Icon, Notice, Txt } from '../../ui/kit';
import { useAct } from '../useAct';

type Item = TemplateDetail | TransactionalEmailDetail;
type Pending = NonNullable<Item['pending']>;
/** The words of the web portal, which differ between a template and an e-mail that Legarec sends on its own. */
export interface Words {
  submitBody: string;
  submitDetails: { k: string; v: string }[];
  approveBody: string;
  refuseBody: string;
  reviewDetails: { k: string; v: string }[];
  /** What waits: « Texte » or « Fichier ». */
  what: string;
  inService: string;
  restored: (version: number) => string;
  /** The first version is the kit's, brought back without a number. */
  kit?: boolean;
}
const withLevel = (checks: TemplateCheck[] | undefined, level: TemplateCheck['level']) => checks?.filter((check) => check.level === level) ?? [];

/** The life of a version: imported and checked, submitted, then published or refused by the Director or the administrative delegate. */
export function useVersions(path: string, item: Item, words: Words) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  const warnings = withLevel(item.pending?.checks, 'WARNING');
  const submit = () =>
    confirm({
      title: `Soumettre « ${item.name} » pour validation ?`,
      body: words.submitBody,
      details: [...words.submitDetails, ...warnings.map((check) => ({ k: 'Alerte acceptée', v: `${check.label} : ${check.detail}` }))],
      check: warnings.length > 0 ? { label: 'J’ai vérifié ces alertes et je les accepte', required: true } : undefined,
      confirmLabel: 'Soumettre',
      onConfirm: async (_reason, acknowledged) => {
        await change(`${path}/submit`, { body: { acknowledged } });
        toast({ message: 'Nouvelle version soumise pour validation.' });
      },
    });
  const review = (approved: boolean) =>
    confirm({
      tone: approved ? 'primary' : 'danger',
      title: approved ? `Publier la version ${item.version + 1} ?` : 'Refuser cette version ?',
      body: approved ? words.approveBody : words.refuseBody,
      details: words.reviewDetails,
      reasonLabel: approved ? undefined : 'Motif du refus',
      confirmLabel: approved ? 'Valider et publier' : 'Refuser',
      onConfirm: async (reason) => {
        await change(`${path}/review`, { body: { approved, reason } });
        toast({ message: approved ? 'Nouvelle version publiée.' : 'Version refusée.' });
      },
    });
  const cancel = () => {
    const restored = item.status === 'RESTORED';
    return act(
      () => change(`${path}/import`, { method: 'DELETE' }),
      restored ? 'Restauration annulée.' : 'Import annulé.',
      () => (restored && !words.kit ? change(`${path}/restore`, { body: {} }) : change(`${path}/import/undo`)),
    );
  };
  const restore = (number: number) =>
    act(
      () => change(`${path}/restore`, { body: words.kit && number === 1 ? {} : { version: number } }),
      words.restored(number),
      () => change(`${path}/import`, { method: 'DELETE' }),
    );
  return { submit, review, cancel, restore, busy };
}
export type Versions = ReturnType<typeof useVersions>;

export function Waiting({ item, text, versions }: { item: Item; text: string; versions: Versions }) {
  if (item.status !== 'WAITING') return null;
  return (
    <Card>
      <Notice tone="info" title="En attente de validation" text={text} />
      {item.canValidate && (
        <>
          <Button label="Valider et publier" onPress={() => versions.review(true)} />
          <Button look="danger" label="Refuser" onPress={() => versions.review(false)} />
        </>
      )}
    </Card>
  );
}

/** What the API found in the version that waits, and what may be done of it. */
export function PendingVersion({ item, words, versions }: { item: Item; words: Words; versions: Versions }) {
  const pending: Pending | null = item.pending;
  const errors = withLevel(pending?.checks, 'ERROR');
  const warnings = withLevel(pending?.checks, 'WARNING');
  const acts = item.canImport && item.status !== 'WAITING' && (pending || item.status === 'RESTORED');
  return (
    <>
      {pending && (
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Txt kind="strong">
            {errors.length > 0
              ? `Import refusé : ${errors.length} erreur${errors.length > 1 ? 's' : ''} à corriger`
              : warnings.length > 0
                ? `${words.what} conforme, alertes à valider`
                : `${words.what} conforme, prêt à être soumis`}
          </Txt>
          <Txt kind="small">{pending.fileName}</Txt>
          <Checks checks={pending.checks} />
        </View>
      )}
      {acts && (
        <>
          {errors.length === 0 && <Button label="Soumettre pour validation" onPress={versions.submit} />}
          <Button look="secondary" label="Annuler l’import" disabled={versions.busy} onPress={() => void versions.cancel()} />
        </>
      )}
    </>
  );
}

const LEVELS = {
  OK: { icon: 'check', color: 'success-fg', word: '' },
  WARNING: { icon: 'alert', color: 'warning-fg', word: 'Alerte : ' },
  ERROR: { icon: 'close', color: 'danger-fg', word: 'Erreur : ' },
} as const;
/** The points passed are counted rather than listed while something is to correct. */
export function Checks({ checks }: { checks: TemplateCheck[] }) {
  const problems = checks.filter((check) => check.level !== 'OK');
  const passed = checks.length - problems.length;
  return (
    <>
      {(problems.length > 0 ? problems : checks).map((check) => {
        const { icon, color, word } = LEVELS[check.level];
        return (
          <View key={check.label + check.detail} accessible style={{ flexDirection: 'row', gap: 8 }}>
            <Icon name={icon} size={18} color={color} />
            <View style={css.grow}>
              <Txt>{`${word}${check.label}`}</Txt>
              {!!check.detail && <Txt kind="small">{check.detail}</Txt>}
            </View>
          </View>
        );
      })}
      {problems.length > 0 && passed > 0 && <Txt kind="small">{`${passed} point${passed > 1 ? 's' : ''} conforme${passed > 1 ? 's' : ''}`}</Txt>}
    </>
  );
}

export function History({ item, words, versions }: { item: Item; words: Words; versions: Versions }) {
  return (
    <Card title="Historique des versions">
      {item.versions.map((version) => {
        const published = version.state === 'PUBLISHED';
        const kit = words.kit && version.number === 1;
        return (
          <View key={version.number} style={{ gap: 4 }}>
            <Txt kind="strong">{`v${version.number} · ${version.what}`}</Txt>
            <Txt kind="small">{version.who}</Txt>
            <Badge label={published ? words.inService : 'Archivée'} tone={published ? 'success' : 'neutral'} />
            {!published && item.canImport && item.status === 'PUBLISHED' && (
              <Button
                look="link"
                label={kit ? 'Revenir au modèle du kit' : 'Restaurer'}
                spoken={kit ? undefined : `Restaurer : v${version.number}`}
                disabled={versions.busy}
                onPress={() => void versions.restore(version.number)}
              />
            )}
          </View>
        );
      })}
    </Card>
  );
}

/** A value of Paramètres › Cabinet missing or unreadable: no e-mail can be rendered, as none could leave. */
export const firmIncomplete = (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === 'FIRM_INCOMPLETE';
