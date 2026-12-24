import {
  formatDate,
  generatePassword,
  VAULT_ENTRIES_MAX,
  vaultEntries,
  vaultSecret,
  type VaultEntry,
  type VaultEntryBody,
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
import { Button, Card, css, Empty, Failure, Field, Icon, Loading, Notice, Problem, Row, SearchField, Txt } from '../../ui/kit';
import { notProved } from './password';
import { checkedEntry, EMPTY, foundIn, GONE, HIDDEN_AFTER_MS, hostOf, opened, vaultFailure } from './entries';

const LIST = '/account/vault';
const COPIED_MS = 2 * 60_000;

/**
 * Mon compte › Coffre: the sign-ins of the sites one uses, read by nobody else. The list never holds a password: it is asked
 * for one at a time, after a proof of identity, kept by the open window alone and gone with it. Nothing is written on the phone.
 */
export function Vault() {
  const { data, error, refetch } = useApi(vaultEntries, LIST);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<VaultEntry | null>(null);
  const [form, setForm] = useState<{ id: string | null; value: VaultEntryBody } | null>(null);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const full = data.items.length >= VAULT_ENTRIES_MAX;
  const rows = foundIn(data.items, query);
  return (
    <Card title="Coffre">
      <Txt color="text-2">Vos identifiants et mots de passe de sites, visibles par vous seul.</Txt>
      {full ? (
        <Notice tone="warning" text={`Votre coffre est plein : ${VAULT_ENTRIES_MAX} accès au plus. Supprimez ceux qui ne servent plus.`} />
      ) : (
        <Button icon="plus" label="Ajouter un accès" onPress={() => setForm({ id: null, value: EMPTY })} />
      )}
      {data.items.length > 0 && <SearchField value={query} onChange={setQuery} placeholder="Rechercher un site ou un identifiant" />}
      {rows.length > 0 ? (
        <View>
          {rows.map((entry, index) => (
            <Row
              key={entry.id}
              last={index === rows.length - 1}
              label={[entry.name, hostOf(entry.site), entry.login].filter(Boolean).join(', ')}
              hint="Ouvre l’accès"
              onPress={() => setShown(entry)}
            >
              <Txt kind="strong">{entry.name}</Txt>
              {!!entry.site && <Txt kind="small">{hostOf(entry.site)}</Txt>}
              {!!entry.login && <Txt color="text-2">{entry.login}</Txt>}
            </Row>
          ))}
        </View>
      ) : data.items.length > 0 ? (
        <Empty icon="search" title="Aucun résultat">
          <Button look="secondary" label="Effacer la recherche" onPress={() => setQuery('')} />
        </Empty>
      ) : (
        <Empty icon="key" title="Votre coffre est vide" text="Ajoutez un premier accès : le site, l’identifiant et le mot de passe." />
      )}
      {shown && (
        <Access
          entry={shown}
          onClose={() => setShown(null)}
          onEdit={(secret) => {
            const { id, name, site, login } = shown;
            setShown(null);
            setForm({ id, value: { name, site, login, ...secret } });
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
      body: 'L’identifiant, le mot de passe et la note sont effacés définitivement. Votre compte sur le site ne change pas.',
      confirmLabel: 'Supprimer',
      onConfirm: async () => {
        await change(`${LIST}/${entry.id}`, { method: 'DELETE' });
        toast({ message: 'Accès supprimé du coffre.' });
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
            Identifiant
          </Txt>
          <Txt kind="strong" selectable>
            {entry.login}
          </Txt>
          <Button look="secondary" label="Copier l’identifiant" onPress={() => void copy(entry.login, 'Identifiant copié.', false)} />
        </View>
      )}
      <View style={css.field}>
        <Txt kind="label" color="text-2">
          Mot de passe
        </Txt>
        {secret ? (
          <>
            <Txt kind="strong" selectable={visible}>
              {visible ? secret.password : '••••••••••••'}
            </Txt>
            <Button
              look="secondary"
              icon={visible ? 'eyeOff' : 'eye'}
              label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              onPress={() => setVisible(!visible)}
            />
            <Button label="Copier le mot de passe" onPress={() => void copy(secret.password, 'Mot de passe copié.', true)} />
          </>
        ) : (
          <Button icon="key" label="Voir le mot de passe" busy={busy === 'see'} disabled={busy !== null} onPress={() => void reveal('see', setSecret)} />
        )}
      </View>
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
function AccessForm({ id, initial, onClose }: { id: string | null; initial: VaultEntryBody; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [refusal, setRefusal] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (field: keyof VaultEntryBody) => (next: string) => setValue((now) => ({ ...now, [field]: next }));
  const save = async () => {
    const { body, errors: found = {} } = checkedEntry(value);
    setErrors(found);
    setRefusal('');
    if (!body) return;
    setBusy(true);
    try {
      await change(id ? `${LIST}/${id}` : LIST, { method: id ? 'PUT' : 'POST', body });
      toast({ message: id ? 'Accès modifié.' : 'Accès ajouté au coffre.' });
      onClose();
    } catch (failure) {
      setRefusal(vaultFailure(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={id ? 'Modifier l’accès' : 'Ajouter un accès'}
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
      <Field label="Nom" placeholder="Impôts, Infogreffe…" autoComplete="off" value={value.name} error={errors.name} onChangeText={set('name')} />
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
        label="Identifiant (facultatif)"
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
        label="Mot de passe"
        secret
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        value={value.password}
        error={errors.password}
        onChangeText={set('password')}
      />
      <Button look="secondary" icon="refresh" label="Générer un mot de passe" onPress={() => set('password')(generatePassword())} />
      <Field label="Note (facultatif)" multiline value={value.note} error={errors.note} onChangeText={set('note')} />
    </Sheet>
  );
}
