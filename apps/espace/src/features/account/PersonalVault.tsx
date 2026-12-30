import {
  formatDate,
  generatePassword,
  readTotp,
  siteAddress,
  totpCode,
  VAULT_ENTRIES_MAX,
  VAULT_KINDS,
  VAULT_WORDS,
  vaultEntries,
  vaultEntryBody,
  vaultSecret,
  type VaultEntry,
  type VaultEntryBody,
  type VaultKind,
  type VaultSecretValue,
} from '@legarec/contracts';
import { copySecret } from '@legarec/platform';
import {
  Alerte,
  Bouton,
  Carte,
  Champ,
  ChampMotDePasse,
  ChoixCartes,
  ElementListe,
  EtatListe,
  ListeElements,
  OFFLINE,
  Onglets,
  useConfirm,
  useToast,
  type IconName,
} from '@legarec/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './Account.module.css';
import { TotpCode } from './TotpCode';

type Typed = VaultEntryBody & { kind: VaultKind };
const EMPTY: Typed = { kind: 'LOGIN', name: '', site: '', login: '', password: '', note: '', totp: '' };
const ICONS: Record<VaultKind, IconName> = { LOGIN: 'key', CODE: 'lock', NOTE: 'file' };
/** A password left in sight is hidden again after this long; one click shows it once more. */
export const HIDDEN_AFTER_MS = 30_000;
/** What was opened and left there closes by itself: a note has nothing that hides it. */
export const CLOSED_AFTER_MS = 5 * 60_000;
const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const hostOf = (site: string) => (URL.canParse(site) ? new URL(site).hostname.replace(/^www\./u, '') : '');
const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);

/** Says whether the text reached the clipboard: some browsers refuse it when the answer took too long after the click. */
function useCopy() {
  const toast = useToast();
  return async (copied: Promise<void>, message: string) => {
    try {
      await copied;
      toast({ message });
      return true;
    } catch {
      toast({ tone: 'danger', message: 'Copie impossible : sélectionnez le texte à la main.' });
      return false;
    }
  };
}

/**
 * Mon compte › Coffre (24/12/2026): what one must keep and not write down elsewhere, read by nobody else. Since 26/12/2026
 * also codes and notes, opened under their line and typed on the page, no longer in a window. The list never holds a secret:
 * it is asked for one line at a time, after a proof of identity, kept by the open line alone and gone with it.
 */
export function PersonalVault() {
  const { data, error, refetch } = useApi(vaultEntries, '/account/vault');
  const toast = useToast();
  const copy = useCopy();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<VaultKind | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [seen, setSeen] = useState<{ id: string; secret: VaultSecretValue } | null>(null);
  const [form, setForm] = useState<{ id: string | null; value: Typed } | null>(null);
  if (!data)
    return (
      <Carte title="Coffre">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  if (form) return <EntryForm id={form.id} initial={form.value} onClose={() => setForm(null)} />;
  /** Never through a query: nothing keeps the answer. */
  const reveal = async (entry: VaultEntry, then: (secret: VaultSecretValue) => unknown) => {
    setOpening(entry.id);
    try {
      await then(await api(vaultSecret, `/account/vault/${entry.id}/reveal`, { method: 'POST' }));
    } catch (failure) {
      // The proof was not given: the person closed the window themself.
      if (codeOf(failure) === 'PROOF_REQUIRED') return;
      const gone = failure instanceof ApiError && failure.status === 404;
      if (gone) void refetch();
      toast({ tone: 'danger', message: gone ? 'Cet élément n’existe plus.' : OFFLINE });
    } finally {
      setOpening(null);
    }
  };
  const { items } = data;
  const wanted = plain(query.trim());
  const held = VAULT_KINDS.filter((one) => items.some((item) => item.kind === one));
  // The last of its kind was removed: back to the whole list.
  const shown = kind && held.includes(kind) ? kind : null;
  const rows = items.filter((item) => (!shown || item.kind === shown) && plain(`${item.name} ${item.site} ${item.login}`).includes(wanted));
  const full = items.length >= VAULT_ENTRIES_MAX;
  const add = () => setForm({ id: null, value: shown ? { ...EMPTY, kind: shown } : EMPTY });
  return (
    <Carte
      title="Coffre"
      description="Vos mots de passe, codes et notes importantes, visibles par vous seul."
      actionLabel={full ? undefined : 'Ajouter au coffre'}
      onAction={add}
    >
      <div className={css.vault}>
        {full && <Alerte tone="warning" text={`Votre coffre est plein : ${VAULT_ENTRIES_MAX} éléments au plus. Supprimez ceux qui ne servent plus.`} />}
        {items.length > 0 && (
          <div className={css.vaultFilters}>
            <Champ
              label="Rechercher dans le coffre"
              hideLabel
              type="search"
              placeholder="Nom, site ou identifiant"
              value={query}
              autocomplete="off"
              onChange={setQuery}
            />
            {held.length > 1 && (
              <Onglets
                label="Afficher"
                items={[
                  { label: 'Tout', count: items.length, selected: !shown, pick: () => setKind(null) },
                  ...held.map((one) => ({
                    label: VAULT_WORDS[one].many,
                    count: items.filter((item) => item.kind === one).length,
                    selected: shown === one,
                    pick: () => setKind(one),
                  })),
                ]}
              />
            )}
          </div>
        )}
        {rows.length === 0 ? (
          items.length > 0 ? (
            <EtatListe kind="noresult" onAction={() => setQuery('')} />
          ) : (
            <EtatListe kind="empty" title="Votre coffre est vide" text="Rangez-y un premier mot de passe, un code ou une note." />
          )
        ) : (
          <ListeElements label="Éléments du coffre" framed>
            {rows.map((row) => {
              const words = VAULT_WORDS[row.kind];
              const open = seen?.id === row.id;
              return (
                <ElementListe
                  key={row.id}
                  icon={ICONS[row.kind]}
                  title={row.name}
                  description={[
                    row.login,
                    row.site && (
                      <a key="site" href={row.site} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir ${hostOf(row.site)} dans un nouvel onglet`}>
                        {hostOf(row.site)}
                      </a>
                    ),
                  ]}
                  actions={
                    <>
                      {row.login && (
                        <Bouton
                          variant="ghost"
                          size="sm"
                          icon="copy"
                          label={words.login}
                          ariaLabel={`Copier : ${words.login} de ${row.name}`}
                          onPress={() => void copy(navigator.clipboard.writeText(row.login), `${words.login} copié.`)}
                        />
                      )}
                      {row.kind !== 'NOTE' && (
                        <Bouton
                          variant="ghost"
                          size="sm"
                          icon="copy"
                          label={words.password}
                          ariaLabel={`Copier : ${words.password} de ${row.name}`}
                          disabled={opening !== null}
                          onPress={() =>
                            void reveal(row, async (secret) => {
                              // Refused by the browser: the line opens, where it can be copied again or selected.
                              if (!(await copy(copySecret(secret.password), `${words.password} copié.`))) setSeen({ id: row.id, secret });
                            })
                          }
                        />
                      )}
                      {row.twoFactor && (
                        <Bouton
                          variant="ghost"
                          size="sm"
                          icon="copy"
                          label="Code 2FA"
                          ariaLabel={`Copier : Code 2FA de ${row.name}`}
                          disabled={opening !== null}
                          onPress={() =>
                            void reveal(row, async (secret) => {
                              const key = readTotp(secret.totp);
                              // Gone since the list was read, or refused by the browser: the line opens.
                              if (!key || !(await copy(copySecret(await totpCode(key)), 'Code copié.'))) setSeen({ id: row.id, secret });
                            })
                          }
                        />
                      )}
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label={open ? 'Fermer' : 'Voir'}
                        ariaLabel={`${open ? 'Fermer' : 'Voir'} ${row.name}`}
                        expanded={open}
                        loading={opening === row.id}
                        disabled={opening !== null}
                        onPress={() => (open ? setSeen(null) : void reveal(row, (secret) => setSeen({ id: row.id, secret })))}
                      />
                    </>
                  }
                >
                  {open && (
                    <Opened
                      entry={row}
                      secret={seen.secret}
                      onClose={() => setSeen(null)}
                      onEdit={() => {
                        setSeen(null);
                        setForm({ id: row.id, value: { kind: row.kind, name: row.name, site: row.site, login: row.login, ...seen.secret } });
                      }}
                    />
                  )}
                </ElementListe>
              );
            })}
          </ListeElements>
        )}
      </div>
    </Carte>
  );
}

function Opened({ entry, secret, onClose, onEdit }: { entry: VaultEntry; secret: VaultSecretValue; onClose: () => void; onEdit: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const copy = useCopy();
  const words = VAULT_WORDS[entry.kind];
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), HIDDEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);
  useEffect(() => {
    const timer = window.setTimeout(onClose, CLOSED_AFTER_MS);
    return () => window.clearTimeout(timer);
    // From the opening on: a new render does not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const remove = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer « ${entry.name} » du coffre ?`,
      body:
        entry.kind === 'LOGIN'
          ? entry.twoFactor
            ? 'L’identifiant, le mot de passe, la clé de double authentification et la note sont effacés définitivement. Le site continuera à demander un code : désactivez-y d’abord la double authentification, ou gardez la clé ailleurs.'
            : 'L’identifiant, le mot de passe et la note sont effacés définitivement. Votre compte sur le site ne change pas.'
          : 'Tout ce que contient cet élément est effacé définitivement.',
      confirmLabel: 'Supprimer',
      onConfirm: async () => {
        await change(`/account/vault/${entry.id}`, { method: 'DELETE' });
        toast({ message: 'Élément supprimé du coffre.' });
        onClose();
      },
    });
  return (
    <div className={css.opened}>
      {secret.password && (
        <div className={css.copied}>
          <Champ
            label={words.password}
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
                ariaLabel={`${visible ? 'Masquer' : 'Afficher'} : ${words.password}`}
                onPress={() => setVisible(!visible)}
              />
            }
          />
          <Bouton
            variant="secondary"
            icon="copy"
            label="Copier"
            ariaLabel={`Copier : ${words.password}`}
            onPress={() => void copy(copySecret(secret.password), `${words.password} copié.`)}
          />
        </div>
      )}
      {secret.totp && <TotpCode typed={secret.totp} onCopy={(copied, message) => void copy(copied, message)} />}
      {secret.note && <Champ label="Note" type="textarea" rows={entry.kind === 'NOTE' ? 6 : 3} value={secret.note} readOnly />}
      <div className={css.openedFoot}>
        <span>Modifié le {formatDate(entry.updatedOn)}</span>
        <span className={css.vaultActions}>
          <Bouton variant="secondary" size="sm" icon="edit" label="Modifier" ariaLabel={`Modifier ${entry.name}`} onPress={onEdit} />
          <Bouton variant="ghost" size="sm" icon="trash" label="Supprimer" ariaLabel={`Supprimer ${entry.name}`} onPress={remove} />
        </span>
      </div>
    </div>
  );
}

function EntryForm({ id, initial, onClose }: { id: string | null; initial: Typed; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const copy = useCopy();
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { kind } = value;
  const words = VAULT_WORDS[kind];
  const set = (field: keyof Typed) => (next: string) => setValue((now) => ({ ...now, [field]: next }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    // A note holds nothing of what was typed before its kind was chosen.
    const kept =
      kind === 'NOTE'
        ? { ...value, site: '', login: '', password: '', totp: '' }
        : { ...value, site: siteAddress(value.site), totp: kind === 'LOGIN' ? value.totp : '' };
    const parsed = vaultEntryBody.safeParse(kept);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    setRefusal(null);
    setSaving(true);
    try {
      await change(id ? `/account/vault/${id}` : '/account/vault', { method: id ? 'PUT' : 'POST', body: parsed.data });
      toast({ message: id ? 'Modifications enregistrées.' : 'Ajouté au coffre.' });
      onClose();
    } catch (failure) {
      const known: Record<string, string> = {
        VAULT_FULL: `Votre coffre est plein : ${VAULT_ENTRIES_MAX} éléments au plus.`,
        NOT_FOUND: 'Cet élément n’existe plus.',
      };
      setRefusal(known[codeOf(failure) ?? ''] ?? OFFLINE);
      setSaving(false);
    }
  };
  return (
    <Carte title={id ? `Modifier « ${initial.name} »` : 'Ajouter au coffre'} description="Tout est chiffré, et visible par vous seul.">
      <form className={css.vaultForm} onSubmit={(event) => void submit(event)} noValidate autoComplete="off">
        {refusal && <Alerte tone="danger" text={refusal} />}
        <ChoixCartes
          label="Que voulez-vous ranger ?"
          layout="grid"
          value={kind}
          options={VAULT_KINDS.map((one) => ({ value: one, label: VAULT_WORDS[one].one, hint: VAULT_WORDS[one].hint, icon: ICONS[one] }))}
          onChange={set('kind')}
        />
        <Champ label="Nom" value={value.name} error={errors.name} placeholder={words.example} required autoFocus autocomplete="off" onChange={set('name')} />
        {kind !== 'NOTE' && (
          <>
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
            <Champ label={words.login} optional value={value.login} error={errors.login} autocomplete="off" spellCheck={false} onChange={set('login')} />
            {/* `new-password`: the browser neither fills in the password of Legarec nor writes over it. */}
            <ChampMotDePasse
              label={words.password}
              required
              value={value.password}
              error={errors.password}
              autocomplete="new-password"
              onChange={set('password')}
            />
          </>
        )}
        {kind === 'LOGIN' && (
          <>
            <div>
              <Bouton variant="ghost" size="sm" icon="refresh" label="Générer un mot de passe" onPress={() => set('password')(generatePassword())} />
            </div>
            <ChampMotDePasse
              label="Clé de double authentification (2FA)"
              optional
              help="Sur le site, ajoutez une application d’authentification, puis collez ici la clé affichée à côté du QR code."
              value={value.totp ?? ''}
              error={errors.totp}
              autocomplete="off"
              onChange={set('totp')}
            />
            {/* Asked by the site before it turns its double authentication on. */}
            <TotpCode typed={value.totp ?? ''} label="Code à recopier sur le site" onCopy={(copied, message) => void copy(copied, message)} />
          </>
        )}
        <Champ
          label="Note"
          type="textarea"
          rows={kind === 'NOTE' ? 8 : 3}
          optional={kind !== 'NOTE'}
          required={kind === 'NOTE'}
          value={value.note}
          error={errors.note}
          onChange={set('note')}
        />
        <div className={css.formActions}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton type="submit" label="Enregistrer" loading={saving} />
        </div>
      </form>
    </Carte>
  );
}
