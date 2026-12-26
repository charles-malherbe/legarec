import {
  backupCodes,
  firstNameCase,
  fullName,
  linkGone,
  linkInfo,
  loginError,
  newPassword,
  ROLE_LABELS,
  totpKey,
  type LinkGoneReason,
} from '@legarec/contracts';
import { api, ApiError, nativeHost } from '@legarec/platform';
import { useQuery } from '@tanstack/react-query';
import { useContext, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Alerte } from './Alerte';
import { Bouton } from './Bouton';
import { Champ } from './Champ';
import { ChampMotDePasse, ReglesMotDePasse } from './ChampMotDePasse';
import { LienEmail } from './Contact';
import { CodesSecours, SaisieApplication } from './DoubleAuthentification';
import { OFFLINE, TOO_MANY } from './FormulaireConnexion';
import { Icone } from './Icone';
import { PageConnexion, PortailContext } from './PageConnexion';
import css from './PageConnexion.module.css';

const back = <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la connexion" href="/connexion" layout={{ alignSelf: 'flex-start' }} />;

export function ForgotPasswordPage() {
  // The espace takes « Identifiant », prénom.nom or the address (19/12/2026); the link always goes to the account's address.
  const staff = useContext(PortailContext) === 'espace';
  const native = !!nativeHost();
  const { identifier: typed = '' } = (useLocation().state ?? {}) as { identifier?: string };
  const [email, setEmail] = useState(native ? typed : '');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const send = async () => {
    setFailure('');
    setBusy(true);
    try {
      await api(z.undefined(), '/auth/forgot-password', { method: 'POST', body: staff ? { identifier: email } : { email } });
      setSent(true);
    } catch (error) {
      setSent(false);
      const status = error instanceof ApiError ? error.status : 0;
      setFailure(
        status === 429
          ? TOO_MANY
          : status === 422
            ? staff
              ? 'Saisissez votre identifiant ou votre adresse e-mail.'
              : 'Saisissez une adresse e-mail valide.'
            : OFFLINE,
      );
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };
  if (native && sent)
    return (
      <PageConnexion key="envoye">
        <LienEnvoye identifier={email} busy={busy} onAgain={() => void send()} onEdit={() => setSent(false)} />
      </PageConnexion>
    );
  return (
    <PageConnexion>
      <form className={css.step} onSubmit={submit}>
        {back}
        <div className={css.heading}>
          <h1>Mot de passe oublié</h1>
          <p>Recevez par e-mail un lien valable 1 heure</p>
        </div>
        {staff ? (
          <Champ
            label="Identifiant"
            size="lg"
            autocomplete="username"
            spellCheck={false}
            placeholder="prénom.nom"
            help="Votre identifiant prénom.nom, ou votre adresse e-mail."
            required
            value={email}
            onChange={setEmail}
          />
        ) : (
          <Champ label="Adresse e-mail" type="email" size="lg" autocomplete="username" required value={email} onChange={setEmail} />
        )}
        {sent && (
          <Alerte
            tone="success"
            text={
              staff
                ? 'Si un compte correspond, un lien vient d’être envoyé à son adresse e-mail.'
                : `Si un compte existe pour ${email}, un lien vient d'être envoyé.`
            }
          />
        )}
        {failure && <Alerte tone="danger" text={failure} />}
        <Bouton type="submit" size="lg" label="Envoyer le lien" loading={busy} onPress={() => {}} />
      </form>
    </PageConnexion>
  );
}

/** Another link is not asked for at once: the first one takes a moment to come, and only the last one works. */
const AGAIN_AFTER = 60;
/**
 * The desktop application (25/12/2026): the link opens in the browser, so the screen says what to do there, and to come back.
 * Never whether the account exists.
 */
function LienEnvoye({ identifier, busy, onAgain, onEdit }: { identifier: string; busy: boolean; onAgain: () => void; onEdit: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();
  const [left, setLeft] = useState(AGAIN_AFTER);
  const [again, setAgain] = useState(false);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (left === 0) return;
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);
  return (
    <div className={css.step}>
      <div className={css.heading} data-center>
        <span aria-hidden className={css.sent}>
          <Icone icon="mail" size={24} />
        </span>
        <h1 ref={heading} tabIndex={-1}>
          Consultez votre messagerie
        </h1>
        <p>Si un compte correspond à cet identifiant, un lien vient d’être envoyé à son adresse e-mail.</p>
      </div>
      <p className={css.whose}>
        <Icone icon="user" size={16} />
        <strong>{identifier}</strong>
        <Bouton variant="link" size="sm" label="Corriger" ariaLabel="Corriger l’identifiant" onPress={onEdit} />
      </p>
      <ol className={css.steps}>
        <li>
          <span>
            <strong>Ouvrez l’e-mail de Legarec</strong>
            Le lien est valable 1{'\u00a0'}heure et s’ouvre dans votre navigateur.
          </span>
        </li>
        <li>
          <span>
            <strong>Choisissez votre nouveau mot de passe</strong>
            12{'\u00a0'}caractères minimum.
          </span>
        </li>
        <li>
          <span>
            <strong>Revenez ici</strong>
            Connectez-vous avec ce mot de passe.
          </span>
        </li>
      </ol>
      <Bouton size="lg" full label="Revenir à la connexion" onPress={() => void navigate('/connexion', { state: { identifier } })} />
      <div className={css.missing}>
        <p role="status">
          {again && !busy ? 'Demande renvoyée. Suivez le lien du dernier e-mail reçu.' : 'Rien reçu ? Regardez aussi dans les courriers indésirables.'}
        </p>
        <Bouton
          variant="link"
          size="sm"
          icon="refresh"
          label={left > 0 ? `Renvoyer le lien dans ${left} s` : 'Renvoyer le lien'}
          disabled={left > 0}
          loading={busy}
          onPress={() => {
            setLeft(AGAIN_AFTER);
            setAgain(true);
            onAgain();
          }}
        />
      </div>
    </div>
  );
}

function PasswordFields({
  email,
  first,
  second,
  onFirst,
  onSecond,
  labels,
}: {
  email: string;
  first: string;
  second: string;
  onFirst: (v: string) => void;
  onSecond: (v: string) => void;
  labels: [string, string];
}) {
  return (
    <>
      <ChampMotDePasse label={labels[0]} size="lg" autocomplete="new-password" value={first} onChange={onFirst} />
      <ChampMotDePasse label={labels[1]} size="lg" autocomplete="new-password" value={second} onChange={onSecond} />
      <ReglesMotDePasse rules={passwordRules(email, first, second)} />
    </>
  );
}
export function passwordRules(email: string, first: string, second: string): [string, boolean][] {
  return [
    ['12 caractères minimum', newPassword.safeParse(first).success],
    ['Différent de l’adresse e-mail', first.length > 0 && !email.toLowerCase().includes(first.toLowerCase())],
    ['Les deux saisies sont identiques', first.length > 0 && first === second],
  ];
}
const isAllowed = (...args: Parameters<typeof passwordRules>) => passwordRules(...args).every(([, ok]) => ok);
/** Why the link no longer works, as the API tells it (13/12/2026); `UNKNOWN` when it tells nothing. */
type Gone = LinkGoneReason | 'UNKNOWN';
const goneOf = (error: unknown): Gone | undefined =>
  error instanceof ApiError && error.status === 410 ? (linkGone.safeParse(error.body).data?.reason ?? 'UNKNOWN') : undefined;
const RESET_GONE: Record<Gone, string> = {
  REPLACED: 'Ce lien a été remplacé par un plus récent : utilisez le dernier e-mail reçu, ou demandez un nouveau lien depuis « Mot de passe oublié ».',
  USED: 'Ce lien a déjà servi : votre mot de passe a été changé. Connectez-vous, ou demandez un nouveau lien depuis « Mot de passe oublié ».',
  SETUP_EXPIRED: 'Ce lien a expiré (validité 1 heure). Demandez-en un nouveau depuis « Mot de passe oublié ».',
  EXPIRED: 'Ce lien a expiré (validité 1 heure). Demandez-en un nouveau depuis « Mot de passe oublié ».',
  UNKNOWN: 'Ce lien ne fonctionne plus : il a expiré, ou il est incomplet. Demandez-en un nouveau depuis « Mot de passe oublié ».',
};
const INVITATION_GONE: Record<Gone, string> = {
  REPLACED:
    'Ce lien a été remplacé par un plus récent : seul le dernier lien envoyé ou remis fonctionne. Utilisez-le, ou demandez-en un nouveau à la personne qui vous a invité.',
  USED: 'Ce lien a déjà servi : votre compte est activé. Connectez-vous avec votre adresse e-mail et votre mot de passe.',
  SETUP_EXPIRED:
    'Votre mot de passe est enregistré, mais le quart d’heure prévu pour la double authentification est passé. Connectez-vous avec votre adresse e-mail et ce mot de passe ; la double authentification se règle ensuite.',
  EXPIRED: 'Cette invitation a expiré (validité 72 heures). Demandez-en une nouvelle à la personne qui vous a invité.',
  UNKNOWN:
    'Ce lien d’invitation ne fonctionne plus : il a expiré, l’invitation a été annulée, ou le lien est incomplet. Demandez-en un nouveau à la personne qui vous a invité.',
};
/** The account is open: what is left to do is to sign in. */
const OPEN: Gone[] = ['USED', 'SETUP_EXPIRED'];
const signIn = <Bouton size="lg" label="Se connecter" href="/connexion" layout={{ alignSelf: 'flex-start' }} />;

function useLink(kind: 'reset' | 'invitation') {
  const { token = '' } = useParams();
  // Used while its page is open, or replaced by another one.
  const [gone, setGone] = useState<Gone>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const query = useQuery({ queryKey: [kind, token], queryFn: () => api(linkInfo, `/auth/${kind}/${token}`), retry: false, refetchOnReconnect: false });
  const { isError, error } = query;
  return {
    token,
    data: gone ? undefined : query.data,
    gone: gone ?? goneOf(error),
    failed: failed || (isError && !goneOf(error)),
    busy,
    /** Once at a time: a second click would find the link used. The page says when it has expired, or when the service does not answer. */
    run: async (step: () => Promise<void>) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setFailed(false);
      try {
        await step();
      } catch (caught) {
        const reason = goneOf(caught);
        if (reason) setGone(reason);
        else setFailed(true);
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
}

export function ResetPasswordPage() {
  const { token, data, gone, failed, busy, run } = useLink('reset');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [done, setDone] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await run(async () => {
      await api(z.undefined(), `/auth/reset/${token}`, { method: 'POST', body: { password: first } });
      setDone(true);
    });
  };
  return (
    <PageConnexion>
      <form className={css.step} onSubmit={(event) => void submit(event)}>
        {back}
        <div className={css.heading}>
          <h1>Nouveau mot de passe</h1>
          {data && (
            <p>
              Pour <LienEmail address={data.email} /> · lien valable 1 heure
            </p>
          )}
        </div>
        {gone && <Alerte tone={gone === 'USED' ? 'info' : 'danger'} text={RESET_GONE[gone]} />}
        {gone === 'USED' && signIn}
        {failed && <Alerte tone="danger" text={OFFLINE} />}
        {data && !done && (
          <PasswordFields
            email={data.email}
            first={first}
            second={second}
            onFirst={setFirst}
            onSecond={setSecond}
            labels={['Nouveau mot de passe', 'Confirmer le mot de passe']}
          />
        )}
        {done && <Alerte tone="success" text="Mot de passe modifié. Vos autres sessions ont été fermées ; reconnectez-vous." />}
        {data && !done && (
          <Bouton
            type="submit"
            size="lg"
            label="Enregistrer le mot de passe"
            loading={busy}
            disabled={!isAllowed(data.email, first, second)}
            onPress={() => {}}
          />
        )}
      </form>
    </PageConnexion>
  );
}

export function ActivationPage() {
  const { token, data, gone, failed, busy, run } = useLink('invitation');
  const [step, setStep] = useState(1);
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [key, setKey] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [wrongCode, setWrongCode] = useState<string>();
  const choosePassword = () =>
    run(async () => {
      setKey((await api(totpKey, `/auth/invitation/${token}/password`, { method: 'POST', body: { password: first } })).totpKey);
      setStep(2);
    });
  const verify = (code: string) => {
    setWrongCode(undefined);
    return run(async () => {
      try {
        setCodes((await api(backupCodes, `/auth/invitation/${token}/totp`, { method: 'POST', body: { code } })).backupCodes);
        setStep(3);
      } catch (error) {
        const known = error instanceof ApiError ? loginError.safeParse(error.body) : undefined;
        if (!known?.success) throw error;
        // The account is open: what is locked is the second factor, which may be set up later.
        setWrongCode(known.data.code === 'LOCKED' ? 'Compte bloqué pendant 15 minutes après 5 tentatives échouées.' : 'Code incorrect ou expiré.');
      }
    });
  };
  const titles = [`Bienvenue, ${firstNameCase(data?.firstName ?? '')}`, 'Double authentification', 'Codes de secours'];
  const texts = ['Choisissez votre mot de passe', 'Une seconde vérification à la connexion', 'Pour vous connecter sans votre téléphone'];
  return (
    <PageConnexion>
      <div className={css.step}>
        {back}
        {gone && <Alerte tone={OPEN.includes(gone) ? 'info' : 'danger'} text={INVITATION_GONE[gone]} />}
        {gone && OPEN.includes(gone) && signIn}
        {failed && <Alerte tone="danger" text={OFFLINE} />}
        {data && (
          <>
            <div className={css.heading}>
              <span className={css.eyebrow}>Activation · étape {step} sur 3</span>
              <h1>{titles[step - 1]}</h1>
              <p>{texts[step - 1]}</p>
            </div>
            {/* What the subtitle leaves out: who invites and for which role, whom the second factor binds. */}
            {step === 1 && (
              <p className={css.note}>
                Invitation de {fullName(data.invitedBy)} · rôle {data.role ? ROLE_LABELS[data.role] : ''} · lien valable 72 h
              </p>
            )}
            {step === 2 && <p className={css.note}>Obligatoire pour le rôle Développeur.</p>}
            {step === 1 && (
              <>
                <PasswordFields
                  email={data.email}
                  first={first}
                  second={second}
                  onFirst={setFirst}
                  onSecond={setSecond}
                  labels={['Mot de passe', 'Confirmer']}
                />
                <Bouton size="lg" label="Continuer" loading={busy} disabled={!isAllowed(data.email, first, second)} onPress={() => void choosePassword()} />
              </>
            )}
            {step === 2 && (
              <>
                <SaisieApplication totpKey={key} error={wrongCode} busy={busy} onVerify={(code) => void verify(code)} />
                {!data.twoFactorRequired && (
                  <Bouton variant="ghost" size="sm" label="Plus tard (recommandé pour votre rôle, non obligatoire)" href="/connexion" />
                )}
              </>
            )}
            {step === 3 && (
              <>
                <CodesSecours codes={codes} />
                <Bouton size="lg" label="J'ai conservé mes codes · accéder à Legarec" href="/connexion" />
              </>
            )}
          </>
        )}
      </div>
    </PageConnexion>
  );
}
