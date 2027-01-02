import {
  canTestSecret,
  newSecret,
  renewedSecret,
  SECRET_USES,
  secretsData,
  secretValueIssue,
  SERVICE_SECRETS,
  type SecretItem,
  type SecretTestOutcome,
  type ServiceSecret,
  directs,
} from '@legarec/contracts';
import { Badge, Bouton, Carte, Champ, Depliant, EtatListe, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import css from './Settings.module.css';

const STATUS = {
  VALID: ['Valide', 'success'],
  EXPIRING: ['Expire sous 15 j', 'warning'],
  REVOKE_PENDING: ['Révocation à valider', 'danger'],
  REVOKED: ['Révoqué', 'neutral'],
} as const;
/** What the provider said of the key, and what to do then. */
const TESTS: Record<SecretTestOutcome, readonly [label: string, tone: 'success' | 'danger' | 'warning' | 'neutral', then: string]> = {
  RUNNING: ['Test en cours', 'neutral', ''],
  ACCEPTED: ['Clé acceptée', 'success', ''],
  REFUSED: ['Clé refusée', 'danger', 'à renouveler'],
  SUBSCRIPTION: ['Abonnement terminé', 'warning', 'la clé est bonne'],
  QUOTA: ['Quota atteint', 'warning', 'la clé est bonne'],
  UNKNOWN: ['Test sans réponse', 'neutral', 'réessayez plus tard'],
};
const READ_AGAIN_MS = 2_000;
const EMPTY = { name: '', value: '', rotation: '90' };
/** A line of the list: a saved key, or a key of the catalogue not typed yet (`item` null). */
interface Row {
  id: string;
  name: string;
  service: string;
  item: SecretItem | null;
}

/** Write-only: a value typed here is sent once to the API and never comes back. */
export function SecretsCard({ canEdit }: { canEdit: boolean }) {
  const { data, error, refetch } = useApi(secretsData, '/secrets', {
    refetchInterval: ({ state }) => (state.data?.items.some((item) => item.test?.outcome === 'RUNNING') ? READ_AGAIN_MS : false),
  });
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [renewing, setRenewing] = useState<{ item: SecretItem; value: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!data)
    return (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  const saved = data.items.filter((item) => item.status !== 'REVOKED');
  const active = saved.length;
  const expiring = saved.filter((item) => item.status === 'EXPIRING').length;
  /** Every key the application can use, in the order of the catalogue: saved, or still to type. */
  const order = (name: string) => {
    const index = Object.keys(SERVICE_SECRETS).indexOf(name);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  const missing: Row[] = (Object.keys(SERVICE_SECRETS) as ServiceSecret[])
    .filter((name) => !saved.some((item) => item.name === name))
    .map((name) => ({ id: `missing-${name}`, name, service: SERVICE_SECRETS[name], item: null }));
  const rows: Row[] = [
    ...saved
      .filter((item) => !item.internal)
      .map((item): Row => ({ id: item.id, name: item.name, service: item.service, item }))
      .sort((a, b) => order(a.name) - order(b.name)),
    ...saved.filter((item) => item.internal).map((item): Row => ({ id: item.id, name: item.name, service: item.service, item })),
  ];
  const director = directs(user.role);
  const test = async (item: SecretItem) => {
    await change(`/secrets/${item.id}/test`);
    toast({ message: `Test demandé : ${item.name}.` });
  };
  const keep = async (item: SecretItem) => {
    await change(`/secrets/${item.id}/keep`);
    toast({ message: `Révocation de ${item.name} refusée.` });
  };
  const revoke = (item: SecretItem) =>
    confirm({
      tone: 'danger',
      title: `Révoquer ${item.name} ?`,
      body: `${director ? '' : 'La révocation attend l’accord du Directeur. '}Le service ${item.service} cessera immédiatement de fonctionner jusqu’à l’ajout d’une nouvelle clé. ${director ? 'La clé est supprimée de la liste ; ' : 'Une fois révoquée, la clé sera supprimée de la liste ; '}le journal d’audit garde la trace de la révocation. Cette action est irréversible.`,
      details: [
        { k: 'Secret', v: item.name },
        { k: 'Service', v: item.service },
        { k: 'Environnement', v: item.environment },
      ],
      confirmLabel: director ? 'Révoquer définitivement' : 'Demander la révocation',
      onConfirm: async () => {
        await change(`/secrets/${item.id}/revoke`);
        toast({ message: director ? `${item.name} révoqué et supprimé.` : 'Révocation soumise au Directeur.' });
      },
    });
  const renew = () => {
    if (!renewing) return;
    const { item, value } = renewing;
    const parsed = renewedSecret.required().safeParse({ value });
    if (!parsed.success) return setErrors({ renewed: parsed.error.issues[0]?.message ?? '' });
    const issue = secretValueIssue(item.name, parsed.data.value);
    if (issue) return setErrors({ renewed: issue });
    setErrors({});
    confirm({
      title: `Renouveler ${item.name} ?`,
      body: `La valeur créée chez ${item.service} remplace l’ancienne dès maintenant. Elle est chiffrée et ne pourra plus être affichée.`,
      details: [
        { k: 'Secret', v: item.name },
        { k: 'Service', v: item.service },
        { k: 'Environnement', v: item.environment },
      ],
      confirmLabel: 'Renouveler la clé',
      onConfirm: async () => {
        await change(`/secrets/${item.id}/rotate`, { body: parsed.data });
        setRenewing(null);
        toast({ message: `${item.name} renouvelé.` });
      },
    });
  };
  /** Drawn by the application: nothing is typed, and nothing is lost. */
  const renewInternal = (item: SecretItem) =>
    confirm({
      title: `Renouveler ${item.name} ?`,
      body: 'L’application tire une nouvelle clé et chiffre de nouveau les données avec elle. Rien ne change pour les utilisateurs.',
      details: [
        { k: 'Clé interne', v: item.name },
        { k: 'Usage', v: item.service },
      ],
      confirmLabel: 'Renouveler la clé',
      onConfirm: async () => {
        await change(`/secrets/${item.id}/rotate`, { body: {} });
        toast({ message: `${item.name} renouvelé.` });
      },
    });
  const submit = () => {
    if (!form) return;
    const parsed = newSecret.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    confirm({
      title: 'Enregistrer ce secret dans le coffre ?',
      body: 'La valeur est chiffrée et ne pourra plus être affichée.',
      details: [
        { k: 'Secret', v: parsed.data.name },
        { k: 'Service', v: SERVICE_SECRETS[parsed.data.name] },
      ],
      confirmLabel: 'Enregistrer dans le coffre',
      onConfirm: async () => {
        await change('/secrets', { body: parsed.data });
        setForm(null);
        toast({ message: 'Secret enregistré dans le coffre.' });
      },
    });
  };
  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((current) => (current ? { ...current, [key]: value } : current));
  const table = (lines: Row[], caption: string) => (
    <Tableau
      caption={caption}
      hideCaption
      bordered={false}
      // A short list: no inner scroll box, one card per row when narrow.
      sticky={false}
      narrowCards="wide"
      rows={lines}
      rowId={(row) => row.id}
      columns={[
        {
          key: 'name',
          label: 'Secret',
          render: ({ name, service, item }) => (
            <span className={layout.text}>
              <span className={layout.strong}>{service}</span>
              <span className={layout.hint}>{SECRET_USES[name as keyof typeof SECRET_USES]}</span>
              <span className={layout.hint}>{item ? `${name} · ${item.environment}` : name}</span>
            </span>
          ),
        },
        { key: 'value', label: 'Valeur', render: ({ item }) => (item ? 'Enregistrée, non affichable' : '—') },
        { key: 'rotated', label: 'Dernière rotation', render: ({ item }) => item?.rotated ?? '—' },
        {
          key: 'status',
          label: 'État',
          render: ({ item }) => {
            if (!item) return <Badge label="Non saisie" tone="neutral" />;
            if (!item.test) return <Badge label={STATUS[item.status][0]} tone={STATUS[item.status][1]} />;
            const [label, tone, then] = TESTS[item.test.outcome];
            return (
              <span className={layout.text} role="status">
                {/* « Valide » speaks of the rotation: it would contradict « Clé refusée ». */}
                {item.status !== 'VALID' && (
                  <span>
                    <Badge label={STATUS[item.status][0]} tone={STATUS[item.status][1]} />
                  </span>
                )}
                <span>
                  <Badge label={label} tone={tone} />
                </span>
                <span className={layout.hint}>{[item.test.outcome === 'RUNNING' ? '' : `testée ${item.test.at}`, then].filter(Boolean).join(' · ')}</span>
              </span>
            );
          },
        },
        {
          key: 'actions',
          label: 'Actions',
          render: ({ name, item: row }) =>
            !canEdit ? null : !row ? (
              <Bouton
                variant="secondary"
                size="xs"
                label="Saisir"
                ariaLabel={`Saisir : ${name}`}
                onPress={() => {
                  setErrors({});
                  setRenewing(null);
                  setForm({ ...EMPTY, name });
                }}
              />
            ) : row.internal ? (
              <Bouton variant="secondary" size="xs" label="Renouveler" ariaLabel={`Renouveler : ${row.name}`} onPress={() => renewInternal(row)} />
            ) : (
              <span className={css.actions}>
                {canTestSecret(row.name) && (
                  <Bouton
                    variant="secondary"
                    size="xs"
                    label="Tester"
                    disabled={row.status === 'REVOKE_PENDING' || row.test?.outcome === 'RUNNING'}
                    ariaLabel={`Tester : ${row.name}`}
                    onPress={() => void test(row)}
                  />
                )}
                <Bouton
                  variant="secondary"
                  size="xs"
                  label="Renouveler"
                  disabled={row.status === 'REVOKE_PENDING'}
                  ariaLabel={`Renouveler : ${row.name}`}
                  onPress={() => {
                    setErrors({});
                    setRenewing({ item: row, value: '' });
                  }}
                />
                <Bouton
                  variant="danger-outline"
                  size="xs"
                  label="Révoquer"
                  ariaLabel={`Révoquer : ${row.name}`}
                  disabled={row.status === 'REVOKE_PENDING' && !director}
                  onPress={() => revoke(row)}
                />
                {row.status === 'REVOKE_PENDING' && director && (
                  <Bouton variant="ghost" size="xs" label="Refuser" ariaLabel={`Refuser la révocation : ${row.name}`} onPress={() => void keep(row)} />
                )}
              </span>
            ),
        },
      ]}
    />
  );
  return (
    <>
      <p role="note" className={layout.notice}>
        Les secrets sont chiffrés dans un coffre dédié, jamais dans le code ni dans les e-mails. Une valeur enregistrée ne peut plus être affichée : elle se
        renouvelle ou se révoque, avec une trace dans le journal d’audit.
      </p>
      <Carte
        title="Secrets enregistrés"
        description={`${active} secrets actifs · ${missing.length} non saisis · ${expiring} à renouveler bientôt`}
        actionLabel={canEdit && missing.length > 0 ? 'Ajouter un secret' : undefined}
        onAction={() => setForm(EMPTY)}
        padding="none"
      >
        {form && (
          <form
            className={`${layout.form} ${css.pad}`}
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Champ
              label="Nom"
              type="select"
              value={form.name}
              error={errors.name}
              options={[{ value: '', label: 'Choisir' }, ...missing.map((row) => ({ value: row.name, label: `${row.service} · ${row.name}` }))]}
              onChange={set('name')}
            />
            <Champ label="Service" value={SERVICE_SECRETS[form.name as ServiceSecret] ?? ''} readOnly />
            <Champ label="Valeur" type="password" autocomplete="new-password" value={form.value} error={errors.value} onChange={set('value')} />
            <Champ
              label="Rotation"
              type="select"
              value={form.rotation}
              options={[
                { value: '90', label: 'Tous les 90 jours' },
                { value: '30', label: 'Tous les 30 jours' },
                { value: 'MANUAL', label: 'Manuelle' },
              ]}
              onChange={set('rotation')}
            />
            <div className={layout.end}>
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setForm(null)} />
              <Bouton type="submit" size="sm" label="Enregistrer dans le coffre" />
            </div>
          </form>
        )}
        {renewing && (
          <form
            className={`${layout.form} ${css.pad}`}
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              renew();
            }}
          >
            <Champ
              label={`Nouvelle valeur de ${renewing.item.name}`}
              type="password"
              autocomplete="new-password"
              help={`Créez la nouvelle clé chez ${renewing.item.service}, puis collez-la ici.`}
              value={renewing.value}
              error={errors.renewed}
              onChange={(value) => setRenewing({ ...renewing, value })}
            />
            <div className={layout.end}>
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setRenewing(null)} />
              <Bouton type="submit" size="sm" label="Renouveler" />
            </div>
          </form>
        )}
        {table(rows, 'Secrets enregistrés')}
        {missing.length > 0 && (
          <div className={css.pad}>
            {/* Nothing is stored for them: folded, so that the list shows the keys of the firm alone (02/01/2027). */}
            <Depliant
              title={`Clés non saisies (${missing.length})`}
              hint="Rien n’est enregistré pour elles : à saisir seulement si le cabinet utilise le service."
            >
              {table(missing, 'Clés non saisies')}
            </Depliant>
          </div>
        )}
      </Carte>
    </>
  );
}
