import { API_KEY_DAYS, type ApiKeyDays, type ApiKeyItem, apiKeysData, issuedApiKey, newApiKey } from '@legarec/contracts';
import { copySecret, openExternal } from '@legarec/platform';
import { Alerte, Bouton, Carte, Champ, EtatListe, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './Settings.module.css';

const EMPTY: { name: string; days: ApiKeyDays } = { name: '', days: '90' };

/**
 * API keys (26/12/2026): how another tool of the firm reads Legarec, as described at api.legarec.fr/docs. The key is drawn
 * by the API and shown once, never kept in a cache; the list never holds it.
 */
export function ApiKeysCard({ canEdit }: { canEdit: boolean }) {
  const { data, error, refetch } = useApi(apiKeysData, '/api-keys');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<{ name: string; key: string; expires: string } | null>(null);
  if (!data)
    return (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  const submit = () => {
    if (!form) return;
    const parsed = newApiKey.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    confirm({
      title: 'Créer cette clé d’API ?',
      body: 'Elle permettra de lire les dossiers, les créanciers et les chiffres du cabinet, sans rien modifier. Elle s’affiche une seule fois.',
      details: [
        { k: 'Nom', v: parsed.data.name },
        { k: 'Durée', v: API_KEY_DAYS[parsed.data.days] },
      ],
      confirmLabel: 'Créer la clé',
      onConfirm: async () => {
        const made = await change('/api-keys', { body: parsed.data, schema: issuedApiKey });
        setForm(null);
        setIssued({ name: parsed.data.name, ...made });
      },
    });
  };
  const revoke = (item: ApiKeyItem) =>
    confirm({
      tone: 'danger',
      title: `Révoquer ${item.name} ?`,
      body: 'La clé cesse de fonctionner immédiatement et l’outil qui l’utilise ne pourra plus lire Legarec. Cette action est irréversible.',
      details: [
        { k: 'Clé', v: item.name },
        { k: 'Dernière utilisation', v: item.used },
      ],
      confirmLabel: 'Révoquer définitivement',
      onConfirm: async () => {
        await change(`/api-keys/${item.id}/revoke`);
        toast({ message: `${item.name} révoquée.` });
      },
    });
  return (
    <>
      {issued && (
        <Alerte
          tone="warning"
          title={`Clé de ${issued.name}`}
          text={`Elle n’est affichée qu’une seule fois : collez-la dans votre outil. Valable jusqu’au ${issued.expires}. Ne l’envoyez ni par e-mail ni par message.`}
        >
          <div className={layout.stack}>
            <code className={css.password} data-testid="issued-key">
              {issued.key}
            </code>
            <div className={layout.inline}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="copy"
                label="Copier la clé"
                onPress={() => void copySecret(issued.key).then(() => toast({ message: 'Clé copiée.' }))}
              />
              <Bouton size="sm" label="Masquer définitivement" onPress={() => setIssued(null)} />
            </div>
          </div>
        </Alerte>
      )}
      <Carte
        title="Clés d’API"
        description="Pour lire Legarec depuis un autre outil du cabinet"
        info={
          <>
            <p>Une clé lit les dossiers, les créanciers et les chiffres du cabinet. Elle ne modifie rien.</p>
            <p>
              Les applications Legarec (web, bureau et téléphone) n’en ont pas besoin : chacun s’y connecte avec son compte. N’inscrivez jamais une clé dans une
              application ou une page remise à d’autres, car elle pourrait en être extraite.
            </p>
          </>
        }
        actionLabel={canEdit ? 'Créer une clé d’API' : undefined}
        onAction={() => {
          setErrors({});
          setForm(EMPTY);
        }}
        padding="none"
      >
        <div className={css.pad}>
          <Bouton variant="secondary" size="sm" icon="external" label="Voir la documentation" onPress={() => openExternal(data.docsUrl)} />
        </div>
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
              label="Nom de la clé"
              value={form.name}
              help="L’outil qui l’utilisera, par exemple « Logiciel comptable »."
              error={errors.name}
              onChange={(name) => setForm({ ...form, name })}
            />
            <Champ
              label="Durée"
              type="select"
              value={form.days}
              options={Object.entries(API_KEY_DAYS).map(([value, label]) => ({ value, label }))}
              onChange={(days) => setForm({ ...form, days: days as ApiKeyDays })}
            />
            <div className={layout.end}>
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setForm(null)} />
              <Bouton type="submit" size="sm" label="Créer la clé" />
            </div>
          </form>
        )}
        {data.items.length === 0 ? (
          <p className={`${layout.hint} ${css.pad}`}>Aucune clé d’API.</p>
        ) : (
          <Tableau
            caption="Clés d’API"
            hideCaption
            bordered={false}
            sticky={false}
            narrowCards="wide"
            rows={data.items}
            rowId={(row) => row.id}
            columns={[
              {
                key: 'name',
                label: 'Clé',
                render: (row) => (
                  <span className={layout.text}>
                    <span className={layout.strong}>{row.name}</span>
                    <span className={layout.hint}>
                      Créée le {row.created} par {row.createdBy}
                    </span>
                  </span>
                ),
              },
              { key: 'used', label: 'Dernière utilisation', render: (row) => row.used },
              { key: 'expires', label: 'Valable jusqu’au', render: (row) => row.expires },
              {
                key: 'actions',
                label: 'Actions',
                render: (row) =>
                  canEdit ? (
                    <Bouton variant="danger-outline" size="xs" label="Révoquer" ariaLabel={`Révoquer : ${row.name}`} onPress={() => revoke(row)} />
                  ) : null,
              },
            ]}
          />
        )}
      </Carte>
    </>
  );
}
