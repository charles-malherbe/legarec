import {
  formatDate,
  generatePassword,
  VAULT_ENTRIES_MAX,
  VAULT_KINDS,
  VAULT_WORDS,
  vaultEntries,
  vaultSecret,
  type VaultEntry,
  type VaultSecretValue,
} from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { setStringAsync } from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import '../../lib/random';
import { useInFront } from '../../lib/useInFront';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, Chips, css, Empty, Failure, Field, Icon, Loading, Notice, Problem, Row, SearchField, Txt } from '../../ui/kit';
import { notProved } from './password';
import { TotpCode } from './TotpCode';
import { checkedEntry, EMPTY, foundIn, GONE, HIDDEN_AFTER_MS, hostOf, opened, vaultFailure, type Typed } from './entries';

const LIST = '/account/vault';
const COPIED_MS = 2 * 60_000;

/**
 * Mon compte › Coffre: the sign-ins, codes and notes one keeps, read by nobody else. The list never holds a secret: it is asked
 * for one at a time, after a proof of identity, kept by the open window alone and gone with it. Nothing is written on the phone.
 */
export function Vault() {
  const { data, error, refetch } = useApi(vaultEntries, LIST);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<VaultEntry | null>(null);
  const [form, setForm] = useState<{ id: string | null; value: Typed } | null>(null);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const full = data.items.length >= VAULT_ENTRIES_MAX;
  const rows = foundIn(data.items, query);
  return (
    <Card title="Coffre">
      <Txt color="text-2">Vos mots de passe, codes et notes importantes, visibles par vous seul.</Txt>
      {full ? (
        <Notice tone="warning" text={`Votre coffre est plein : ${VAULT_ENTRIES_MAX} éléments au plus. Supprimez ceux qui ne servent plus.`} />
      ) : (
        <Button icon="plus" label="Ajouter au coffre" onPress={() => setForm({ id: null, value: EMPTY })} />
      )}
      {data.items.length > 0 && <SearchField value={query} onChange={setQuery} placeholder="Rechercher un nom ou un site" />}
      {rows.length > 0 ? (
        <View>
          {rows.map((entry, index) => (
            <Row
              key={entry.id}
              last={index === rows.length - 1}
              label={[entry.name, VAULT_WORDS[entry.kind].one, hostOf(entry.site), entry.login].filter(Boolean).join(', ')}
              hint="Ouvre l’élément"
              onPress={() => setShown(entry)}
            >
              <Txt kind="strong">{entry.name}</Txt>
              <Txt kind="small">{entry.site ? hostOf(entry.site) : VAULT_WORDS[entry.kind].one}</Txt>
              {!!entry.login && <Txt color="text-2">{entry.login}</Txt>}
            </Row>
          ))}
        </View>
      ) : data.items.length > 0 ? (
        <Empty icon="search" title="Aucun résultat">
          <Button look="secondary" label="Effacer la recherche" onPress={() => setQuery('')} />
        </Empty>
      ) : (
        <Empty icon="key" title="Votre coffre est vide" text="Rangez-y un premier mot de passe, un code ou une note." />
      )}
      {shown && (
        <Access
          entry={shown}
          onClose={() => setShown(null)}
          onEdit={(secret) => {
            const { id, kind, name, site, login } = shown;
            setShown(null);
            setForm({ id, value: { kind, name, site, login, ...secret } });
          }}
        />
      )}
      {form && <AccessForm id={form.id} initial={form.value} onClose={() => setForm(null)} />}
    </Card>
  );
}

function Access({ entry, onClose, onEdit }: { entry: VaultEntry; onClose: () => void; onEdit: (secret: VaultSecretValue) => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const queries = useQueryClient();
  const front = useInFront();
  const [secret, setSecret] = useState<VaultSecretValue | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState<'see' | 'edit' | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const words = VAULT_WORDS[entry.kind];
  const code = entry.kind === 'CODE';
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setVisible(false), HIDDEN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [visible]);
  // Another application came in front: the password waits for a new press.
  if (visible && !front) setVisible(false);

  /** Never through a query: nothing keeps the answer. */
  const reveal = async (why: 'see' | 'edit', then: (value: VaultSecretValue) => void) => {
    if (secret) return then(secret);
    setProblem('');
    setBusy(why);
    try {
      then(await opened(() => api(vaultSecret, `${LIST}/${entry.id}/reveal`, { method: 'POST' })));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) void queries.invalidateQueries({ queryKey: [LIST] });
      // Without a proof, the person closed the window themself: nothing has failed.
      if (!notProved(failure)) setProblem(vaultFailure(failure));
    } finally {
      setBusy(null);
    }
  };
  const say = (message: string) => {
    setSaid(message);
    AccessibilityInfo.announceForAccessibility(message);
  };
  const copy = async (value: string, message: string, hidden: boolean) => {
    setProblem('');
    try {
      // Marked as secret: neither the phone nor the keyboard shows it. An iPhone forgets it, and never sends it to another device.
      await setStringAsync(value, hidden ? { android: { isSensitive: true }, ios: { localOnly: true, expiresAt: new Date(Date.now() + COPIED_MS) } } : {});
      say(message);
    } catch {
      setProblem('Copie impossible : sélectionnez le texte à la main.');
    }
  };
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
        await change(`${LIST}/${entry.id}`, { method: 'DELETE' });
        toast({ message: 'Élément supprimé du coffre.' });
        onClose();
      },
    });
  return (
    <Sheet
      title={entry.name}
      description={hostOf(entry.site) || undefined}
      onClose={onClose}
      foot={
        <>
          <Button look="secondary" icon="edit" label="Modifier" busy={busy === 'edit'} disabled={busy !== null} onPress={() => void reveal('edit', onEdit)} />
          <Button look="danger" icon="trash" label="Supprimer" disabled={busy !== null} onPress={remove} />
        </>
      }
    >
      {!!entry.login && (
        <View style={css.field}>
          <Txt kind="label" color="text-2">
            {words.login}
          </Txt>
          <Txt kind="strong" selectable>
            {entry.login}
          </Txt>
          <Button
            look="secondary"
            label={code ? 'Copier le numéro' : 'Copier l’identifiant'}
            onPress={() => void copy(entry.login, `${words.login} copié.`, false)}
          />
        </View>
      )}
      <View style={css.field}>
        {entry.kind !== 'NOTE' && (
          <Txt kind="label" color="text-2">
            {words.password}
          </Txt>
        )}
        {secret ? (
          !!secret.password && (
            <>
              <Txt kind="strong" selectable={visible}>
                {visible ? secret.password : '••••••••••••'}
              </Txt>
              <Button
                look="secondary"
                icon={visible ? 'eyeOff' : 'eye'}
                label={`${visible ? 'Masquer' : 'Afficher'} ${code ? 'le code' : 'le mot de passe'}`}
                onPress={() => setVisible(!visible)}
              />
              <Button label={code ? 'Copier le code' : 'Copier le mot de passe'} onPress={() => void copy(secret.password, `${words.password} copié.`, true)} />
            </>
          )
        ) : (
          <Button
            icon="key"
            label={
              entry.kind === 'NOTE' ? 'Voir la note' : code ? 'Voir le code' : entry.twoFactor ? 'Voir le mot de passe et le code 2FA' : 'Voir le mot de passe'
            }
            busy={busy === 'see'}
            disabled={busy !== null}
            onPress={() => void reveal('see', setSecret)}
          />
        )}
      </View>
      {!!secret?.totp && <TotpCode typed={secret.totp} label="Code de double authentification" onCopy={(now) => void copy(now, 'Code copié.', true)} />}
      {!!secret?.note && (
        <View style={css.field}>
          <Txt kind="label" color="text-2">
            Note
          </Txt>
          <Txt selectable>{secret.note}</Txt>
        </View>
      )}
      {!!said && (
        <View style={css.wrap}>
          <Icon name="check" size={18} color="success-fg" />
          <Txt color="success-fg">{said}</Txt>
        </View>
      )}
      {!!problem && <Problem text={problem} />}
      {!!entry.site && problem !== GONE && (
        <Button
          look="secondary"
          icon="external"
          label="Ouvrir le site"
          spoken={`Ouvrir le site ${hostOf(entry.site)}`}
          onPress={() => void Linking.openURL(entry.site).catch(() => setProblem('Aucune application de ce téléphone n’ouvre cette adresse.'))}
        />
      )}
      <Txt kind="small">Modifié le {formatDate(entry.updatedOn)}</Txt>
    </Sheet>
  );
}

/** What is typed lives in this window alone. */
function AccessForm({ id, initial, onClose }: { id: string | null; initial: Typed; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [refusal, setRefusal] = useState('');
  const [busy, setBusy] = useState(false);
  const { kind } = value;
  const words = VAULT_WORDS[kind];
  const set = (field: keyof Typed) => (next: string) => setValue((now) => ({ ...now, [field]: next }));
  const save = async () => {
    const { body, errors: found = {} } = checkedEntry(value);
    setErrors(found);
    setRefusal('');
    if (!body) return;
    setBusy(true);
    try {
      await change(id ? `${LIST}/${id}` : LIST, { method: id ? 'PUT' : 'POST', body });
      toast({ message: id ? 'Modifications enregistrées.' : 'Ajouté au coffre.' });
      onClose();
    } catch (failure) {
      setRefusal(vaultFailure(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={id ? `Modifier « ${initial.name} »` : 'Ajouter au coffre'}
      busy={busy}
      onClose={onClose}
      foot={
        <>
          <Button label="Enregistrer" busy={busy} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={busy} onPress={onClose} />
        </>
      }
    >
      {!!refusal && <Problem text={refusal} />}
      <Chips
        label="Que voulez-vous ranger ?"
        value={kind}
        choices={VAULT_KINDS.map((one) => ({ value: one, label: VAULT_WORDS[one].one }))}
        onChange={(next) => setValue((now) => ({ ...now, kind: next }))}
      />
      <Field label="Nom" placeholder={words.example} autoComplete="off" value={value.name} error={errors.name} onChangeText={set('name')} />
      {kind !== 'NOTE' && (
        <>
          <Field
            label="Adresse du site (facultatif)"
            placeholder="www.impots.gouv.fr"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            value={value.site}
            error={errors.site}
            onChangeText={set('site')}
          />
          <Field
            label={`${words.login} (facultatif)`}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            value={value.login}
            error={errors.login}
            onChangeText={set('login')}
          />
          {/* No filling in by the phone: it would offer the password of Legarec, or keep this one elsewhere. */}
          <Field
            label={words.password}
            secret
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            value={value.password}
            error={errors.password}
            onChangeText={set('password')}
          />
        </>
      )}
      {kind === 'LOGIN' && (
        <>
          <Button look="secondary" icon="refresh" label="Générer un mot de passe" onPress={() => set('password')(generatePassword())} />
          <Field
            label="Clé de double authentification, 2FA (facultatif)"
            help="Sur le site, ajoutez une application d’authentification, puis collez ici la clé affichée à côté du QR code."
            secret
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            value={value.totp ?? ''}
            error={errors.totp}
            onChangeText={set('totp')}
          />
          {/* Asked by the site before it turns its double authentication on. */}
          <TotpCode
            typed={value.totp ?? ''}
            label="Code à recopier sur le site"
            onCopy={(now) =>
              void setStringAsync(now, { android: { isSensitive: true } }).then(
                () => toast({ message: 'Code copié.' }),
                () => setRefusal('Copie impossible : recopiez le code à la main.'),
              )
            }
          />
        </>
      )}
      <Field label={kind === 'NOTE' ? 'Note' : 'Note (facultatif)'} multiline value={value.note} error={errors.note} onChangeText={set('note')} />
    </Sheet>
  );
}
