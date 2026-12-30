import { staffLoginRequest, type LoginResponse } from '@legarec/contracts';
import { DEMO_ACCOUNTS } from '#demo';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, troubleOf } from '../lib/client';
import { useAuth } from '../lib/session';
import { Button, css, Field, Icon, Problem, Txt } from '../ui/kit';
import { Emblem } from '../ui/Emblem';
import { brandName } from '../ui/fonts';
import { useColors } from '../ui/theme';

const PORTAL = 'https://espace.legarec.fr';

/** What a refused sign-in says. `attemptsLeft` comes from the server, as on the web. */
export function refusal(error: unknown): string {
  if (!(error instanceof ApiError)) return troubleOf(error).text;
  const { attemptsLeft } = (error.body ?? {}) as { attemptsLeft?: number };
  const left = attemptsLeft === undefined ? '' : ` Il reste ${attemptsLeft} essai${attemptsLeft > 1 ? 's' : ''}.`;
  if (error.code === 'INVALID_CREDENTIALS') return `Identifiant ou mot de passe incorrect.${left}`;
  if (error.code === 'INVALID_CODE') return `Code incorrect.${left}`;
  if (error.code === 'LOCKED') return 'Trop d’essais : la connexion est bloquée pendant 15 minutes.';
  if (error.code === 'TOO_MANY' || error.status === 429) return 'Trop de demandes. Attendez une minute, puis réessayez.';
  if (error.code === 'UNAUTHORIZED') return 'Le délai est dépassé. Saisissez de nouveau votre mot de passe.';
  return troubleOf(error).text;
}

/** The frame of the sign-in and of the lock screen: the brand on the night blue, and one card. */
export function Entrance({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[css.grow, { backgroundColor: colors.nuit }]}>
      <SafeAreaView style={css.grow}>
        <KeyboardAvoidingView style={css.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 16, gap: 24 }}>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Emblem height={84} />
              <Txt kind="title" color="on-primary" style={brandName(24)}>
                Legarec
              </Txt>
            </View>
            <View style={{ width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 12, padding: 20, gap: 16 }}>
              {children}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function SignIn() {
  const auth = useAuth();
  const [factor, setFactor] = useState(false);
  const [notice, setNotice] = useState<{ text: string; url: string } | null>(null);
  const answered = async (answer: LoginResponse) => {
    if (answer.status === 'OK') return auth.opened(answer.session);
    if (answer.status === 'TWO_FACTOR' && answer.methods.includes('TOTP')) return setFactor(true);
    if (answer.status === 'WRONG_PORTAL')
      return setNotice({ text: 'Ce compte est celui d’un créancier : il s’ouvre dans l’espace partenaires.', url: answer.url });
    setNotice(
      answer.status === 'SETUP_REQUIRED'
        ? { text: 'Votre compte demande une double authentification. Installez-la une fois dans l’application web, puis revenez ici.', url: PORTAL }
        : {
            text: 'Votre compte n’a qu’une clé de sécurité, que l’application ne lit pas encore. Ajoutez une application d’authentification dans l’application web.',
            url: PORTAL,
          },
    );
  };
  return (
    <Entrance>
      {factor ? <SecondFactor onAnswer={answered} onBack={() => setFactor(false)} /> : <Password onAnswer={answered} />}
      {notice && (
        <View style={{ gap: 8 }}>
          <Problem text={notice.text} />
          <Button look="secondary" label="Ouvrir dans le navigateur" onPress={() => void Linking.openURL(notice.url)} />
        </View>
      )}
    </Entrance>
  );
}

function Password({ onAnswer }: { onAnswer: (answer: LoginResponse) => Promise<void> | void }) {
  const auth = useAuth();
  const colors = useColors();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const next = useRef<ComponentRef<typeof TextInput>>(null);
  const send = async (id = identifier, secret = password) => {
    const checked = staffLoginRequest.safeParse({ identifier: id, password: secret, portal: 'espace' });
    if (!checked.success) {
      const of = (name: string) => checked.error.issues.find((issue) => issue.path[0] === name)?.message;
      return setErrors({ identifier: of('identifier'), password: of('password') });
    }
    setErrors({});
    setBusy(true);
    try {
      await onAnswer(await auth.signIn(checked.data.identifier, secret, remember));
    } catch (error) {
      setPassword('');
      setErrors({ form: refusal(error) });
    } finally {
      setBusy(false);
    }
  };
  if (DEMO_ACCOUNTS.length)
    return (
      <>
        <Txt kind="heading">Démonstration</Txt>
        <Txt color="text-2">Tous les dossiers sont inventés. Rien n’est envoyé au serveur Legarec.</Txt>
        {DEMO_ACCOUNTS.map((account) => (
          <Button
            key={account.identifier}
            look="secondary"
            busy={busy}
            label={`${account.name} · ${account.role}`}
            onPress={() => void send(account.identifier, account.password)}
          />
        ))}
        {!!errors.form && <Problem text={errors.form} />}
      </>
    );
  return (
    <>
      <Txt kind="heading">Connexion</Txt>
      <Field
        label="Identifiant"
        value={identifier}
        onChangeText={setIdentifier}
        error={errors.identifier}
        placeholder="prénom.nom ou adresse e-mail"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        keyboardType="email-address"
        returnKeyType="next"
        onSubmitEditing={() => next.current?.focus()}
        submitBehavior="submit"
      />
      <Field
        ref={next}
        label="Mot de passe"
        secret
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void send()}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: remember }}
        onPress={() => setRemember(!remember)}
        style={[css.row, { paddingVertical: 0 }]}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            borderWidth: 1,
            alignItems: 'center',
            justifyContent: 'center',
            borderColor: remember ? colors.marine : colors['border-strong'],
            backgroundColor: remember ? colors.marine : colors.surface,
          }}
        >
          {remember && <Icon name="check" size={18} color="on-primary" />}
        </View>
        <Txt style={css.grow}>Rester connecté</Txt>
      </Pressable>
      {!!errors.form && <Problem text={errors.form} />}
      <Button label="Se connecter" busy={busy} onPress={() => void send()} />
      <Button look="link" label="Mot de passe oublié ?" onPress={() => void Linking.openURL(`${PORTAL}/mot-de-passe-oublie`)} />
    </>
  );
}

function SecondFactor({ onAnswer, onBack }: { onAnswer: (answer: LoginResponse) => Promise<void> | void; onBack: () => void }) {
  const auth = useAuth();
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (typed = code) => {
    if (!typed.trim()) return setError('Saisissez votre code.');
    setError('');
    setBusy(true);
    try {
      await onAnswer(await auth.secondFactor(backup ? 'BACKUP_CODE' : 'TOTP', typed.trim()));
    } catch (refused) {
      setCode('');
      setError(refusal(refused));
      if (refused instanceof ApiError && (refused.code === 'UNAUTHORIZED' || refused.code === 'LOCKED')) onBack();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Txt kind="heading">Vérification en deux étapes</Txt>
      <Txt color="text-2">
        {backup
          ? 'Saisissez un de vos codes de secours. Il ne servira qu’une fois.'
          : 'Saisissez le code à 6 chiffres de votre application d’authentification.'}
      </Txt>
      <Field
        key={backup ? 'backup' : 'totp'}
        label={backup ? 'Code de secours' : 'Code à 6 chiffres'}
        value={code}
        error={error}
        onChangeText={(value) => {
          setCode(value);
          // The sixth digit sends it, typed or pasted.
          if (!backup && /^\d{6}$/u.test(value)) void send(value);
        }}
        autoFocus
        editable={!busy}
        keyboardType={backup ? 'default' : 'number-pad'}
        autoComplete={backup ? 'off' : 'one-time-code'}
        maxLength={backup ? 20 : 6}
        returnKeyType="go"
        onSubmitEditing={() => void send()}
      />
      <Button label="Valider" busy={busy} onPress={() => void send()} />
      <Button
        look="link"
        label={backup ? 'Utiliser l’application d’authentification' : 'Utiliser un code de secours'}
        onPress={() => {
          setBackup(!backup);
          setCode('');
          setError('');
        }}
      />
      <Button look="link" label="Retour" onPress={onBack} />
    </>
  );
}
