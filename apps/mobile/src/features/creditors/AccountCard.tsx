import {
  bankAccountForm,
  bicText,
  companyName,
  directs,
  formatDate,
  fullName,
  ibanGroups,
  ibanText,
  revealedIban,
  type CreditorFile,
} from '@legarec/contracts';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { api } from '../../lib/api';
import { useChange } from '../../lib/data';
import { useUser } from '../../lib/session';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, Fact, Field, Notice, Txt } from '../../ui/kit';
import { issuesOf } from '../cases/shared';

const EMPTY = { holder: '', iban: '', bic: '' };
/** Account of the remittances. The whole IBAN is asked for each time, noted each time, and kept nowhere. */
export function AccountCard({ file, onMoved }: { file: CreditorFile; onMoved: (error: unknown) => boolean }) {
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [shown, setShown] = useState<{ account: string; iban: string } | null>(null);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [withWhom, setWithWhom] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  // Hidden again as soon as the phone shows something else.
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setShown(null);
    });
    return () => watch.remove();
  }, []);
  const account = file.bankAccount;
  const path = `/creditors/${file.id}/bank-accounts`;
  const name = companyName(file.identity.name, file.identity.legalName);
  const onBehalf = directs(user.role) ? [] : [{ k: 'Pour le compte de', v: `${fullName(user.directorName)}, Directeur` }];
  if (file.bankAccess === 'NONE')
    return (
      <Card title="4. Compte de reversement">
        <Notice
          tone="neutral"
          title="Réservé au Directeur"
          text="La délégation administrative a été retirée. Le Directeur saisit ce compte ; sa confirmation par téléphone attend le retour de la délégation, car elle revient à un autre collaborateur."
        />
      </Card>
    );
  const reveal = async (id: string) => {
    try {
      const { iban } = await api(revealedIban, `${path}/${id}/reveal`, { method: 'POST' });
      setShown({ account: id, iban });
    } catch {
      toast({ message: 'L’IBAN n’a pas pu être affiché.', tone: 'danger' });
    }
  };
  /** Sends, or says that the file has changed since. */
  const send = async (to: string, body: unknown, message: string, done: () => void) => {
    try {
      await change(to, { body });
    } catch (error) {
      if (!onMoved(error)) throw error;
      return;
    }
    done();
    toast({ message });
  };
  const replace = () => {
    const parsed = bankAccountForm.safeParse(form);
    if (!parsed.success) return setErrors(issuesOf(parsed.error));
    setErrors({});
    const { data } = parsed;
    confirm({
      tone: 'danger',
      title: account ? 'Remplacer le compte de reversement ?' : 'Enregistrer le compte de reversement ?',
      body: 'Vérifiez chaque caractère avec le créancier : un IBAN erroné détourne les reversements. L’ancien compte reste dans l’historique.',
      details: [
        { k: 'Créancier', v: name },
        ...(account ? [{ k: 'Ancien compte', v: account.masked }] : []),
        { k: 'Nouvel IBAN', v: ibanText(data.iban) },
        { k: 'BIC', v: bicText(data.bic) },
        { k: 'Confirmation', v: 'Par un autre collaborateur, par téléphone : aucun reversement avant' },
        ...onBehalf,
      ],
      confirmLabel: account ? 'Remplacer le compte' : 'Enregistrer le compte',
      onConfirm: () =>
        send(path, { replaces: account?.id ?? null, account: data }, 'Compte de reversement enregistré.', () => {
          setForm(null);
          setShown(null);
        }),
    });
  };
  const confirmAccount = (known: NonNullable<typeof account>) => {
    if (!withWhom.trim()) return setErrors({ withWhom: 'Indiquez avec qui.' });
    setErrors({});
    confirm({
      title: 'Confirmer ce compte ?',
      body: 'Vous avez vérifié l’IBAN par téléphone, à un numéro déjà connu. Les reversements peuvent ensuite partir vers ce compte.',
      details: [{ k: 'Créancier', v: name }, { k: 'Compte', v: known.masked }, { k: 'Avec', v: withWhom.trim() }, ...onBehalf],
      confirmLabel: 'Confirmer le compte',
      onConfirm: () => send(`${path}/${known.id}/confirm`, { confirmedWith: withWhom.trim() }, 'Compte confirmé.', () => setWithWhom('')),
    });
  };
  const visible = !!account && shown?.account === account.id;
  const field = (key: keyof typeof EMPTY, label: string) => (
    <Field
      label={label}
      value={form?.[key] ?? ''}
      error={errors[key]}
      autoCapitalize={key === 'holder' ? 'words' : 'characters'}
      autoComplete="off"
      autoCorrect={false}
      onChangeText={(value) => setForm((current) => current && { ...current, [key]: key === 'iban' ? ibanGroups(value) : value })}
    />
  );
  return (
    <Card title="4. Compte de reversement">
      {!directs(user.role) && <Txt kind="small">Pour le compte du Directeur</Txt>}
      {account ? (
        <>
          <Fact label="Titulaire" value={companyName(account.holder)} />
          <Fact label="IBAN" value={visible ? ibanText(shown.iban) : account.masked} />
          <Fact label="BIC" value={bicText(account.bic)} />
          <Fact label="Depuis le" value={formatDate(account.since)} />
          <Fact label="Saisi par" value={account.enteredByMe ? 'Vous' : fullName(account.enteredBy)} />
          <Fact label="Confirmé" value={account.confirmed ? `Par téléphone, ${formatDate(account.confirmed.on)}, ${account.confirmed.with}` : 'Non'} />
          <Button
            look="secondary"
            icon={visible ? 'eyeOff' : 'eye'}
            label={visible ? 'Masquer l’IBAN' : 'Afficher l’IBAN'}
            onPress={() => (visible ? setShown(null) : void reveal(account.id))}
          />
        </>
      ) : (
        <Txt>Aucun compte enregistré.</Txt>
      )}
      {account && !account.confirmed && account.enteredByMe && (
        <Notice
          tone="warning"
          title="IBAN à confirmer par un autre collaborateur"
          text="Vous avez saisi ce compte : le Directeur ou le Responsable du recouvrement doit le confirmer par téléphone, à un numéro déjà connu. Sans cela, aucun reversement."
        />
      )}
      {account && !account.confirmed && !account.enteredByMe && (
        <>
          <Notice tone="warning" title="IBAN à confirmer par téléphone" text="Avec l’interlocuteur, à un numéro déjà connu. Sans cela, aucun reversement." />
          <Field label="Confirmé par téléphone avec" value={withWhom} error={errors.withWhom} autoComplete="off" onChangeText={setWithWhom} />
          <Button label="Confirmer le compte" onPress={() => confirmAccount(account)} />
        </>
      )}
      <Button look="secondary" icon="edit" label={account ? 'Remplacer le compte' : 'Saisir le compte'} onPress={() => setForm(EMPTY)} />
      <Txt kind="small">Chaque affichage est noté dans le journal d’audit. L’ancien compte est conservé.</Txt>
      {form && (
        <Sheet
          title="Compte de reversement"
          description={name}
          onClose={() => {
            setForm(null);
            setErrors({});
          }}
          foot={<Button label={account ? 'Remplacer le compte' : 'Enregistrer le compte'} onPress={replace} />}
        >
          {field('holder', 'Titulaire')}
          {field('iban', 'IBAN')}
          {field('bic', 'BIC')}
        </Sheet>
      )}
    </Card>
  );
}
