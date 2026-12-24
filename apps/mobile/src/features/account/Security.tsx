import {
  backupCodes,
  formatDate,
  passwordForm,
  totpSetup,
  UNLOCK_CODE_LENGTH,
  unlockCodeForm,
  type AccountData,
  type AccountSession,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useAuth, useUser } from '../../lib/session';
import { useInFront } from '../../lib/useInFront';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Field, Icon, Notice, Problem, Row, Txt } from '../../ui/kit';
import { issuesOf } from '../cases/shared';
import { forget } from '../../lib/biometrics';
import { LOCKED, notProved, OFFLINE, passwordErrors, rulesOf } from './password';

export function Security({ data }: { data: AccountData }) {
  return (
    <>
      <Password data={data} />
      <TwoFactor data={data} />
      <UnlockCode data={data} />
      <Sessions sessions={data.sessions} />
    </>
  );
}

function Password({ data }: { data: AccountData }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title="Mot de passe">
      <Txt color="text-2">Dernière modification : {formatDate(data.passwordChangedOn)}.</Txt>
      <Button look="secondary" icon="lock" label="Changer le mot de passe" onPress={() => setOpen(true)} />
      <Txt kind="small">
        {data.unlockCode.set
          ? 'Vos autres sessions seront fermées. Celle-ci se verrouille automatiquement après 30 minutes d’inactivité.'
          : 'Vos autres sessions seront fermées. Celle-ci se ferme automatiquement après 30 minutes d’inactivité.'}
      </Txt>
      {open && <PasswordSheet onClose={() => setOpen(false)} />}
    </Card>
  );
}

/** What is typed lives in this window alone. */
function PasswordSheet({ onClose }: { onClose: () => void }) {
  const user = useUser();
  const change = useChange();
  const toast = useToast();
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const { again, ...body } = form;
    const parsed = passwordForm.safeParse(body);
    const found: typeof errors = parsed.success ? {} : issuesOf(parsed.error);
    if (!found.next && again !== body.next) found.again = 'Les deux saisies ne sont pas identiques.';
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await change('/account/password', { method: 'PUT', body });
      toast({ message: 'Mot de passe modifié. Vos autres sessions ont été fermées.' });
      onClose();
    } catch (error) {
      setErrors(passwordErrors(error));
      setBusy(false);
    }
  };
  const field = (key: keyof typeof form, label: string, autoComplete: 'current-password' | 'new-password') => (
    <Field
      label={label}
      secret
      autoCapitalize="none"
      autoComplete={autoComplete}
      value={form[key]}
      error={errors[key]}
      onChangeText={(value) => setForm({ ...form, [key]: value })}
    />
  );
  return (
    <Sheet title="Mot de passe" busy={busy} onClose={onClose} foot={<Button label="Mettre à jour le mot de passe" busy={busy} onPress={() => void save()} />}>
      {field('current', 'Mot de passe actuel', 'current-password')}
      {field('next', 'Nouveau mot de passe', 'new-password')}
      {field('again', 'Confirmer le nouveau mot de passe', 'new-password')}
      <View style={{ gap: 6 }}>
        {rulesOf(user.email, form.next, form.again).map(([rule, met]) => (
          <View key={rule} accessible accessibilityLabel={`${rule} : ${met ? 'respecté' : 'à respecter'}`} style={css.wrap}>
            <Icon name={met ? 'check' : 'minus'} size={18} color={met ? 'success-fg' : 'text-3'} />
            <Txt kind="small" color={met ? 'success-fg' : 'text-2'} style={css.grow}>
              {rule}
            </Txt>
          </View>
        ))}
      </View>
    </Sheet>
  );
}

const METHOD = { WEBAUTHN: 'Clé de sécurité', TOTP: 'Application d’authentification' };
/**
 * The key and the backup codes are kept by this card alone, in memory: gone with the page, and hidden while the phone shows
 * another application. A security key is added on the web portal: this application reads none.
 */
function TwoFactor({ data }: { data: AccountData }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const auth = useAuth();
  const front = useInFront();
  const [key, setKey] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { twoFactor } = data;
  const run = async (action: () => Promise<unknown>, explain: (caught: unknown) => string) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (caught) {
      if (!notProved(caught)) setError(explain(caught));
    } finally {
      setBusy(false);
    }
  };
  const start = () =>
    run(
      async () => setKey((await change('/account/two-factor/totp', { schema: totpSetup })).key),
      () => OFFLINE,
    );
  const verify = () =>
    run(
      async () => {
        const result = await change('/account/two-factor/totp/verify', { body: { code: code.replace(/\s/gu, '') }, schema: backupCodes });
        setCodes(result.backupCodes);
        setKey(null);
        setCode('');
        toast({ message: 'Double authentification activée.' });
        await auth.refresh();
      },
      (caught) => {
        const status = caught instanceof ApiError ? caught.status : 0;
        return status === 422 ? 'Code incorrect. Vérifiez l’heure de votre appareil et réessayez.' : status === 423 ? LOCKED : OFFLINE;
      },
    );
  const disable = () =>
    confirm({
      tone: 'danger',
      title: 'Désactiver la double authentification ?',
      body: 'Votre compte ne sera plus protégé que par votre mot de passe.',
      details: [{ k: 'Méthode actuelle', v: METHOD[twoFactor.method ?? 'TOTP'] }],
      confirmLabel: 'Désactiver',
      onConfirm: async () => {
        await change('/account/two-factor', { method: 'DELETE' });
        toast({ message: 'Double authentification désactivée.' });
        await auth.refresh();
      },
    });
  return (
    <Card
      title="Double authentification"
      action={<Badge label={twoFactor.enabled ? 'Activée' : 'Non activée'} tone={twoFactor.enabled ? 'success' : 'warning'} />}
    >
      <Txt kind="small">
        {twoFactor.enabled && twoFactor.since
          ? `${METHOD[twoFactor.method ?? 'TOTP']} · activée le ${formatDate(twoFactor.since)}`
          : 'Proposée à tous les rôles, obligatoire pour le Développeur.'}
      </Txt>
      {!!error && <Problem text={error} />}
      {codes.length > 0 ? (
        <>
          <Txt kind="strong">Codes de secours</Txt>
          <Txt color="text-2">Ils vous permettent de vous connecter si vous perdez votre téléphone.</Txt>
          <Txt selectable kind="heading" heading={false} style={{ fontVariant: ['tabular-nums'], lineHeight: 30 }}>
            {front ? codes.join('\n') : 'Masqués'}
          </Txt>
          <Button label="J'ai conservé mes codes" onPress={() => setCodes([])} />
        </>
      ) : key ? (
        <>
          <Txt color="text-2">Saisissez cette clé dans votre application d’authentification, puis entrez le code affiché.</Txt>
          <Txt selectable kind="heading" heading={false}>
            {front ? key : 'Masquée'}
          </Txt>
          <Txt kind="small">Un appui long sur la clé permet de la copier.</Txt>
          <Field label="Code à 6 chiffres" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" maxLength={7} />
          <Button label="Activer" busy={busy} disabled={code.replace(/\s/gu, '').length !== 6} onPress={() => void verify()} />
          <Button
            look="secondary"
            label="Annuler"
            disabled={busy}
            onPress={() => {
              setKey(null);
              setCode('');
              setError('');
            }}
          />
        </>
      ) : (
        <>
          <Button
            look="secondary"
            icon="shield"
            label={twoFactor.enabled ? 'Changer d’application' : 'Utiliser une application'}
            busy={busy}
            onPress={() => void start()}
          />
          {twoFactor.enabled && !twoFactor.mandatory && <Button look="danger" label="Désactiver" onPress={disable} />}
          <Txt kind="small">Une clé de sécurité s’enregistre dans l’espace web : l’application ne la lit pas.</Txt>
        </>
      )}
    </Card>
  );
}

/** Code of the lock screen: with it, thirty minutes without activity lock the session instead of signing out. */
function UnlockCode({ data: { unlockCode } }: { data: AccountData }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const remove = () =>
    confirm({
      tone: 'danger',
      title: 'Retirer le code de verrouillage ?',
      body: 'Après 30 minutes d’inactivité, vous serez de nouveau déconnecté au lieu de voir l’écran de verrouillage.',
      confirmLabel: 'Retirer le code',
      onConfirm: async () => {
        await change('/account/unlock-code', { method: 'DELETE' });
        // The former code, kept for the finger, no longer opens anything.
        await forget();
        toast({ message: 'Code de verrouillage retiré.' });
        await auth.refresh();
      },
    });
  return (
    <Card title="Code de verrouillage" action={<Badge label={unlockCode.set ? 'Activé' : 'Non activé'} tone={unlockCode.set ? 'success' : 'neutral'} />}>
      <Txt kind="small">
        {unlockCode.set && unlockCode.since
          ? `Choisi le ${formatDate(unlockCode.since)}. Après 30 minutes d’inactivité, l’espace se verrouille au lieu de vous déconnecter.`
          : 'Choisissez un code à 4 chiffres : après 30 minutes d’inactivité, l’espace se verrouillera au lieu de vous déconnecter.'}
      </Txt>
      <Button look="secondary" icon="lock" label={unlockCode.set ? 'Changer le code' : 'Choisir un code'} onPress={() => setOpen(true)} />
      {unlockCode.set && <Button look="danger" label="Retirer le code" onPress={remove} />}
      {open && <UnlockCodeSheet known={unlockCode.set} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function UnlockCodeSheet({ known, onClose }: { known: boolean; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const auth = useAuth();
  const [form, setForm] = useState({ code: '', confirmation: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const parsed = unlockCodeForm.safeParse(form);
    setErrors(parsed.success ? {} : issuesOf(parsed.error));
    if (!parsed.success) return;
    setBusy(true);
    try {
      await change('/account/unlock-code', { method: 'PUT', body: { code: form.code } });
      // The former code, kept for the finger, no longer opens anything.
      await forget();
      toast({ message: known ? 'Code de verrouillage modifié.' : 'Code de verrouillage enregistré.' });
      onClose();
      await auth.refresh();
    } catch (caught) {
      setBusy(false);
      if (notProved(caught)) return;
      setErrors({
        code: caught instanceof ApiError && caught.status === 422 ? 'Ce code est trop simple : évitez 4 chiffres identiques ou qui se suivent.' : OFFLINE,
      });
    }
  };
  const field = (key: keyof typeof form, label: string) => (
    <Field
      label={label}
      secureTextEntry
      keyboardType="number-pad"
      autoComplete="off"
      maxLength={UNLOCK_CODE_LENGTH}
      value={form[key]}
      error={errors[key]}
      onChangeText={(value) => setForm({ ...form, [key]: value })}
    />
  );
  return (
    <Sheet title="Code de verrouillage" busy={busy} onClose={onClose} foot={<Button label="Enregistrer le code" busy={busy} onPress={() => void save()} />}>
      {field('code', 'Code à 4 chiffres')}
      {field('confirmation', 'Confirmer le code')}
      <Notice
        tone="neutral"
        text="Évitez 0000, 1234 et les chiffres identiques ou qui se suivent. Ce code ne remplace pas votre mot de passe ni la double authentification."
      />
    </Sheet>
  );
}

function Sessions({ sessions }: { sessions: AccountSession[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const others = sessions.filter((item) => !item.current);
  const signOut = (targets: AccountSession[], all: boolean) =>
    confirm({
      tone: 'danger',
      title: all ? 'Déconnecter les autres sessions ?' : `Déconnecter « ${targets[0]?.device} » ?`,
      body: all
        ? 'Tous vos autres appareils devront se reconnecter. À faire si un appareil a été perdu, volé ou partagé.'
        : 'Cet appareil devra se reconnecter avec votre mot de passe.',
      details: targets.map((item) => ({ k: item.device, v: item.meta })),
      confirmLabel: all ? 'Déconnecter les autres sessions' : 'Déconnecter',
      onConfirm: async () => {
        await change(`/account/sessions${all ? '' : `/${encodeURIComponent(targets[0]!.id)}`}`, { method: 'DELETE' });
        toast({ message: all ? 'Autres sessions déconnectées.' : 'Session déconnectée.' });
      },
    });
  return (
    <Card title="Sessions actives">
      <View>
        {sessions.map((item, index) => (
          <Row key={item.id} last={index === sessions.length - 1}>
            <Icon name={item.mobile ? 'mobile' : 'computer'} />
            <View style={[css.grow, { gap: 4 }]}>
              <Txt kind="strong">{item.device}</Txt>
              <Txt kind="small">{item.meta}</Txt>
              {item.current ? (
                <Badge label="Cette session" tone="success" />
              ) : (
                <Button
                  look="secondary"
                  label="Déconnecter"
                  spoken={`Déconnecter : ${item.device}`}
                  style={{ alignSelf: 'flex-start' }}
                  onPress={() => signOut([item], false)}
                />
              )}
            </View>
          </Row>
        ))}
      </View>
      {others.length > 0 && <Button look="danger" label="Déconnecter les autres sessions" onPress={() => signOut(others, true)} />}
    </Card>
  );
}
