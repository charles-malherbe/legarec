import { issuedServiceToken, newServiceAccount, SERVICE_SCOPES, serviceAccountsData, type ServiceAccountItem, type ServiceScope } from '@legarec/contracts';
import { copySecret } from '@legarec/platform';
import { Alerte, Badge, Bouton, Carte, Case, Champ, EtatListe, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './Settings.module.css';

const EMPTY = { name: '', scopes: ['STATUS'] as ServiceScope[] };
const scopesOf = (scopes: readonly ServiceScope[]) => scopes.map((scope) => SERVICE_SCOPES[scope]).join(', ');

/**
 * Service accounts (lot X): how n8n calls the API. The token is drawn by the API and shown once, never kept in a cache; the
 * list never holds it.
 */
export function ServiceAccountsCard({ canEdit }: { canEdit: boolean }) {
  const { data, error, refetch } = useApi(serviceAccountsData, '/service-accounts');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  if (!data)
    return (
      <div className={layout.card}>
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </div>
    );
  const submit = () => {
    if (!form) return;
    const parsed = newServiceAccount.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    confirm({
      title: 'Créer ce compte de service ?',
      body: 'L’application tire un jeton d’accès à l’API, affiché une seule fois : copiez-le dans les identifiants de n8n. Il ne pourra plus être affiché.',
      details: [
        { k: 'Nom', v: parsed.data.name },
        { k: 'Portées', v: scopesOf(parsed.data.scopes) },
      ],
      confirmLabel: 'Créer le compte',
      onConfirm: async () => {
        const { token } = await change('/service-accounts', { body: parsed.data, schema: issuedServiceToken });
        setForm(null);
        setIssued({ name: parsed.data.name, token });
      },
    });
  };
  const renew = (item: ServiceAccountItem) =>
    confirm({
      tone: 'danger',
      title: `Renouveler le jeton de ${item.name} ?`,
      body: 'L’ancien jeton cesse de fonctionner immédiatement : les automatisations de n8n qui l’utilisent échoueront jusqu’à ce que le nouveau y soit collé. Le nouveau jeton est affiché une seule fois.',
      details: [
        { k: 'Compte', v: item.name },
        { k: 'Portées', v: scopesOf(item.scopes) },
      ],
      confirmLabel: 'Renouveler le jeton',
      onConfirm: async () => {
        const { token } = await change(`/service-accounts/${item.id}/renew`, { schema: issuedServiceToken });
        setIssued({ name: item.name, token });
      },
    });
  const revoke = (item: ServiceAccountItem) =>
    confirm({
      tone: 'danger',
      title: `Révoquer ${item.name} ?`,
      body: 'Le jeton cesse de fonctionner immédiatement et le compte est retiré de la liste ; le journal d’audit garde la trace de la révocation. Cette action est irréversible.',
      details: [
        { k: 'Compte', v: item.name },
        { k: 'Dernière utilisation', v: item.used },
      ],
      confirmLabel: 'Révoquer définitivement',
      onConfirm: async () => {
        await change(`/service-accounts/${item.id}/revoke`);
        toast({ message: `${item.name} révoqué.` });
      },
    });
  const toggle = (scope: ServiceScope, on: boolean) =>
    setForm((current) => (current ? { ...current, scopes: on ? [...current.scopes, scope] : current.scopes.filter((other) => other !== scope) } : current));
  return (
    <>
      {issued && (
        <Alerte
          tone="warning"
          title={`Jeton de ${issued.name}`}
          text="Il n’est affiché qu’une seule fois : collez-le dans n8n (identifiant « Header Auth », en-tête Authorization, valeur « Bearer » suivie du jeton). Ne l’envoyez ni par e-mail ni par message."
        >
          <div className={layout.stack}>
            <code className={css.password} data-testid="issued-token">
              {issued.token}
            </code>
            <div className={layout.inline}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="copy"
                label="Copier le jeton"
                onPress={() => void copySecret(issued.token).then(() => toast({ message: 'Jeton copié.' }))}
              />
              <Bouton size="sm" label="Masquer définitivement" onPress={() => setIssued(null)} />
            </div>
          </div>
        </Alerte>
      )}
      <Carte
        title="Comptes de service"
        description={`Accès de n8n à l’API (https://api.legarec.fr/service), limités aux portées choisies · ${data.items.length} compte${data.items.length > 1 ? 's' : ''} actif${data.items.length > 1 ? 's' : ''}`}
        actionLabel={canEdit ? 'Créer un compte de service' : undefined}
        onAction={() => {
          setErrors({});
          setForm(EMPTY);
        }}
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
              value={form.name}
              help="Pour reconnaître le compte dans la liste et dans n8n, par exemple « n8n »."
              error={errors.name}
              onChange={(name) => setForm({ ...form, name })}
            />
            <fieldset className={layout.stack}>
              <legend className={layout.strong}>Portées</legend>
              {(Object.keys(SERVICE_SCOPES) as ServiceScope[]).map((scope) => (
                <Case key={scope} label={SERVICE_SCOPES[scope]} checked={form.scopes.includes(scope)} onToggle={(on) => toggle(scope, on)} />
              ))}
              {errors.scopes && (
                <p role="alert" className={layout.hint}>
                  {errors.scopes}
                </p>
              )}
            </fieldset>
            <div className={layout.end}>
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setForm(null)} />
              <Bouton type="submit" size="sm" label="Créer le compte" />
            </div>
          </form>
        )}
        {data.items.length === 0 ? (
          <p className={`${layout.hint} ${css.pad}`}>Aucun compte de service : n8n n’a pas encore d’accès à l’API.</p>
        ) : (
          <Tableau
            caption="Comptes de service"
            hideCaption
            bordered={false}
            sticky={false}
            narrowCards="wide"
            rows={data.items}
            rowId={(row) => row.id}
            columns={[
              {
                key: 'name',
                label: 'Compte',
                render: (row) => (
                  <span className={layout.text}>
                    <span className={layout.strong}>{row.name}</span>
                    <span className={layout.hint}>
                      Créé le {row.created} par {row.createdBy} · utilisé {row.used}
                    </span>
                  </span>
                ),
              },
              { key: 'scopes', label: 'Portées', render: (row) => scopesOf(row.scopes) },
              { key: 'token', label: 'Jeton', render: () => 'Enregistré, non affichable' },
              { key: 'renewed', label: 'Dernier renouvellement', render: (row) => row.renewed },
              { key: 'status', label: 'État', render: () => <Badge label="Actif" tone="success" /> },
              {
                key: 'actions',
                label: 'Actions',
                render: (row) =>
                  canEdit ? (
                    <span className={css.actions}>
                      <Bouton variant="secondary" size="xs" label="Renouveler" ariaLabel={`Renouveler le jeton : ${row.name}`} onPress={() => renew(row)} />
                      <Bouton variant="danger-outline" size="xs" label="Révoquer" ariaLabel={`Révoquer : ${row.name}`} onPress={() => revoke(row)} />
                    </span>
                  ) : null,
              },
            ]}
          />
        )}
      </Carte>
    </>
  );
}
