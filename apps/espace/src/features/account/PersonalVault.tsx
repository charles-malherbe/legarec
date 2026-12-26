import {
  formatDate,
  generatePassword,
  siteAddress,
  VAULT_ENTRIES_MAX,
  vaultEntries,
  vaultEntryBody,
  vaultSecret,
  type VaultEntry,
  type VaultEntryBody,
  type VaultSecretValue,
} from '@legarec/contracts';
import { copySecret } from '@legarec/platform';
import { Alerte, Bouton, Carte, Champ, ChampMotDePasse, EtatListe, FenetreModale, Identifiant, OFFLINE, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './Account.module.css';

const EMPTY: VaultEntryBody = { name: '', site: '', login: '', password: '', note: '' };
/** A password left in sight is hidden again after this long; one click shows it once more. */
export const HIDDEN_AFTER_MS = 30_000;
const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hostOf = (site: string) => (URL.canParse(site) ? new URL(site).hostname.replace(/^www\./u, '') : '');
const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);

/**
 * Mon compte › Coffre (24/12/2026): the sign-ins of the sites one uses, read by nobody else. The list never holds a password:
 * it is asked for one line at a time, after a proof of identity, kept by the window alone and gone with it.
 */
export function PersonalVault() {
  const { data, error, refetch } = useApi(vaultEntries, '/account/vault');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const [seen, setSeen] = useState<{ entry: VaultEntry; secret: VaultSecretValue } | null>(null);
  const [form, setForm] = useState<{ id: string | null; value: VaultEntryBody } | null>(null);
  if (!data)
    return (
      <Carte title="Coffre">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  /** Never through a query: nothing keeps the answer. */
  const reveal = async (entry: VaultEntry, then: (secret: VaultSecretValue) => void) => {
    setOpening(entry.id);
    try {
      then(await api(vaultSecret, `/account/vault/${entry.id}/reveal`, { method: 'POST' }));
    } catch (failure) {
      // The proof was not given: the person closed the window themself.
      if (codeOf(failure) === 'PROOF_REQUIRED') return;
      const gone = failure instanceof ApiError && failure.status === 404;
      if (gone) void refetch();
      toast({ tone: 'danger', message: gone ? 'Cet accès n’existe plus.' : OFFLINE });
    } finally {
      setOpening(null);
    }
  };
  const remove = (entry: VaultEntry) =>
    confirm({
      tone: 'danger',
      title: `Supprimer « ${entry.name} » du coffre ?`,
      body: 'L’identifiant, le mot de passe et la note sont effacés définitivement. Votre compte sur le site ne change pas.',
      confirmLabel: 'Supprimer',
      onConfirm: async () => {
        await change(`/account/vault/${entry.id}`, { method: 'DELETE' });
        toast({ message: 'Accès supprimé du coffre.' });
      },
    });
  const wanted = plain(query.trim());
  const rows = data.items.filter(({ name, site, login }) => plain(`${name} ${site} ${login}`).includes(wanted));
  const full = data.items.length >= VAULT_ENTRIES_MAX;
  const add = () => setForm({ id: null, value: EMPTY });
  return (
    <>
      <Carte
        title="Coffre"
        description="Vos identifiants et mots de passe de sites, visibles par vous seul."
        actionLabel={full ? undefined : 'Ajouter un accès'}
        onAction={add}
      >
        <div className={css.vault}>
          {full && <Alerte tone="warning" text={`Votre coffre est plein : ${VAULT_ENTRIES_MAX} accès au plus. Supprimez ceux qui ne servent plus.`} />}
          {data.items.length > 0 && (
            <Champ
              label="Rechercher dans le coffre"
              hideLabel
              type="search"
              placeholder="Rechercher un site ou un identifiant"
              value={query}
              autocomplete="off"
              onChange={setQuery}
            />
          )}
          <Tableau<VaultEntry>
            caption="Accès enregistrés"
            hideCaption
            narrowCards="wide"
            rows={rows}
            rowId={(row) => row.id}
            state={
              rows.length
                ? undefined
                : data.items.length
                  ? { kind: 'noresult', onAction: () => setQuery('') }
                  : { kind: 'empty', title: 'Votre coffre est vide', text: 'Ajoutez un premier accès : le site, l’identifiant et le mot de passe.' }
            }
            columns={[
              {
                key: 'name',
                label: 'Site',
                sortValue: (row) => plain(row.name),
                render: (row) => (
                  <span className={css.site}>
                    <strong>{row.name}</strong>
                    {row.site && (
                      <a href={row.site} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir ${hostOf(row.site)} dans un nouvel onglet`}>
                        {hostOf(row.site)}
                      </a>
                    )}
                  </span>
                ),
              },
              { key: 'login', label: 'Identifiant', render: (row) => (row.login ? <Identifiant value={row.login} /> : '—') },
              { key: 'updatedOn', label: 'Modifié le', sortValue: (row) => row.updatedOn, value: (row) => formatDate(row.updatedOn) },
              {
                key: 'actions',
                label: 'Actions',
                align: 'right',
                render: (row) => (
                  <span className={css.vaultActions}>
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Voir"
                      ariaLabel={`Voir le mot de passe de ${row.name}`}
                      loading={opening === row.id}
                      disabled={opening !== null}
                      onPress={() => void reveal(row, (secret) => setSeen({ entry: row, secret }))}
                    />
                    <Bouton
                      variant="ghost"
                      size="sm"
                      icon="edit"
                      iconOnly
                      label={`Modifier ${row.name}`}
                      disabled={opening !== null}
                      onPress={() =>
                        void reveal(row, (secret) => setForm({ id: row.id, value: { name: row.name, site: row.site, login: row.login, ...secret } }))
                      }
                    />
                    <Bouton variant="ghost" size="sm" icon="trash" iconOnly label={`Supprimer ${row.name}`} onPress={() => remove(row)} />
                  </span>
                ),
              },
            ]}
          />
        </div>
      </Carte>
      {seen && <Access {...seen} onClose={() => setSeen(null)} />}
      {form && <AccessForm id={form.id} initial={form.value} onClose={() => setForm(null)} />}
    </>
  );
}

function Access({ entry, secret, onClose }: { entry: VaultEntry; secret: VaultSecretValue; onClose: () => void }) {
  const toast = useToast();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), HIDDEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);
  const copy = async (copied: Promise<void>, message: string) => {
    try {
      await copied;
      toast({ message });
    } catch {
      toast({ tone: 'danger', message: 'Copie impossible : sélectionnez le texte à la main.' });
    }
  };
  return (
    <FenetreModale open title={entry.name} description={hostOf(entry.site) || undefined} size="form" onClose={onClose}>
      <div className={css.vault}>
        {entry.login && (
          <div className={css.copied}>
            <Champ label="Identifiant" value={entry.login} readOnly autocomplete="off" />
            <Bouton
              variant="secondary"
              icon="copy"
              label="Copier"
              ariaLabel="Copier l’identifiant"
              onPress={() => void copy(navigator.clipboard.writeText(entry.login), 'Identifiant copié.')}
            />
          </div>
        )}
        <div className={css.copied}>
          <Champ
            label="Mot de passe"
            type={visible ? 'text' : 'password'}
            mono={visible}
            value={secret.password}
            readOnly
            autocomplete="off"
            spellCheck={false}
            capsLockWarning={false}
            action={
              <Bouton
                variant="ghost"
                size="sm"
                label={visible ? 'Masquer' : 'Afficher'}
                ariaLabel={`${visible ? 'Masquer' : 'Afficher'} le mot de passe`}
                onPress={() => setVisible(!visible)}
              />
            }
          />
          <Bouton
            variant="secondary"
            icon="copy"
            label="Copier"
            ariaLabel="Copier le mot de passe"
            onPress={() => void copy(copySecret(secret.password), 'Mot de passe copié.')}
          />
        </div>
        {secret.note && <Champ label="Note" type="textarea" rows={3} value={secret.note} readOnly />}
      </div>
    </FenetreModale>
  );
}

function AccessForm({ id, initial, onClose }: { id: string | null; initial: VaultEntryBody; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (field: keyof VaultEntryBody) => (next: string) => setValue((now) => ({ ...now, [field]: next }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const parsed = vaultEntryBody.safeParse({ ...value, site: siteAddress(value.site) });
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    setRefusal(null);
    setSaving(true);
    try {
      await change(id ? `/account/vault/${id}` : '/account/vault', { method: id ? 'PUT' : 'POST', body: parsed.data });
      toast({ message: id ? 'Accès modifié.' : 'Accès ajouté au coffre.' });
      onClose();
    } catch (failure) {
      const known: Record<string, string> = {
        VAULT_FULL: `Votre coffre est plein : ${VAULT_ENTRIES_MAX} accès au plus.`,
        NOT_FOUND: 'Cet accès n’existe plus.',
      };
      setRefusal(known[codeOf(failure) ?? ''] ?? OFFLINE);
      setSaving(false);
    }
  };
  return (
    <FenetreModale open title={id ? 'Modifier l’accès' : 'Ajouter un accès'} size="form" onClose={onClose}>
      <form className={css.vault} onSubmit={(event) => void submit(event)} noValidate autoComplete="off">
        {refusal && <Alerte tone="danger" text={refusal} />}
        <Champ
          label="Nom"
          value={value.name}
          error={errors.name}
          placeholder="Impôts, Infogreffe…"
          required
          autoFocus
          autocomplete="off"
          onChange={set('name')}
        />
        <Champ
          label="Adresse du site"
          type="url"
          optional
          value={value.site}
          error={errors.site}
          placeholder="www.impots.gouv.fr"
          autocomplete="off"
          onChange={set('site')}
        />
        <Champ label="Identifiant" optional value={value.login} error={errors.login} autocomplete="off" spellCheck={false} onChange={set('login')} />
        {/* `new-password`: the browser neither fills in the password of Legarec nor writes over it. */}
        <ChampMotDePasse label="Mot de passe" required value={value.password} error={errors.password} autocomplete="new-password" onChange={set('password')} />
        <div>
          <Bouton variant="ghost" size="sm" icon="refresh" label="Générer un mot de passe" onPress={() => set('password')(generatePassword())} />
        </div>
        <Champ label="Note" type="textarea" rows={3} optional value={value.note} error={errors.note} onChange={set('note')} />
        <div className={css.formActions}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton type="submit" label="Enregistrer" loading={saving} />
        </div>
      </form>
    </FenetreModale>
  );
}
