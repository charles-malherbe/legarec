import {
  codeBySms,
  debtorAccess,
  debtorAccessError,
  debtorIdentifier,
  debtorLink,
  debtorSession,
  sirenText,
  type DebtorAccessError,
  type DebtorIdentifier,
} from '@legarec/contracts';
import { api, ApiError, signedIn } from '@legarec/platform';
import { Alerte, Bouton, Case, ChampCases, ChampCode, keptOf, useConfirm, type MotifCases, BoutonRadio, GroupeRadio } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import css from '../app/Debtor.module.css';
import { SESSION_KEY, useSession } from '../app/data';
import { Frame } from '../app/Frame';

const FAILURES: Record<DebtorAccessError['code'], (error: DebtorAccessError) => string> = {
  INVALID: (error) =>
    `Identifiant ou code incorrect. Il vous reste ${'attemptsLeft' in error ? error.attemptsLeft : 0} essai${'attemptsLeft' in error && error.attemptsLeft > 1 ? 's' : ''} avant le blocage.`,
  LOCKED: (error) => `Accès bloqué pendant ${'minutes' in error ? error.minutes : 15} minutes après 5 échecs. Vous pouvez nous appeler au 01 87 88 02 98.`,
  BLOCKED: () => 'Accès bloqué après 10 échecs. Votre gestionnaire est prévenu : un collaborateur doit vous donner un nouveau code. Appelez le 01 87 88 02 98.',
  TOO_MANY: () => 'Trop de demandes depuis cette connexion. Réessayez plus tard ou appelez le 01 87 88 02 98.',
};

/** Who signs in: a company with its SIREN, an individual with the reference of their file. */
const WHO = [
  { kind: 'SIREN', label: 'Une entreprise' },
  { kind: 'REFERENCE', label: 'Un particulier' },
] as const;
const SIREN: MotifCases = [3, 3, 3];
/** LGR-20AA-NNNNN, one box per character: « LGR-20 » and « - » filled in advance (30/12/2026), two digits of the year and the number typed. */
const REFERENCE: MotifCases = ['LGR-20', 2, '-', 5];

/** Where to go once signed in: the page of the space that was asked for, or its home. */
const PAGES = new Set(['/espace', '/espace/messages', '/espace/demandes', '/espace/payer', '/espace/echeancier']);
const nextOf = (state: unknown) => {
  const next = (state as { next?: unknown } | null)?.next;
  return typeof next === 'string' && PAGES.has(next) ? next : '/espace';
};

/** `next`: the page a QR code opens once signed in (« Signer en ligne » of a plan). */
export function AccessPage({ next: asked }: { next?: string }) {
  const { token } = useParams();
  const known = nextOf(useLocation().state);
  const next = asked ?? known;
  const session = useSession();
  const link = useQuery({
    queryKey: ['link', token],
    queryFn: () => api(debtorLink, `/debtor/links/${encodeURIComponent(token ?? '')}`),
    enabled: !!token && session.data === null,
    retry: false,
  });
  if (session.isPending || (token && session.data === null && link.isPending)) return null;
  if (session.data) return <Navigate to={next} replace />;
  return <AccessForm initial={link.data?.identifier} unknownLink={link.isError} next={next} />;
}

function AccessForm({ initial, unknownLink, next }: { initial?: { kind: DebtorIdentifier['kind']; value: string }; unknownLink: boolean; next: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [kind, setKind] = useState<DebtorIdentifier['kind']>(initial?.kind ?? 'SIREN');
  // What each choice's boxes hold, kept apart: switching never mixes a SIREN with a reference.
  const [typed, setTyped] = useState<Record<DebtorIdentifier['kind'], string>>(() => ({
    SIREN: initial?.kind === 'SIREN' ? keptOf(initial.value, SIREN, 'digits') : '',
    REFERENCE: initial?.kind === 'REFERENCE' ? keptOf(initial.value, REFERENCE, 'digits') : '',
  }));
  const value = kind === 'SIREN' ? typed.SIREN : `LGR-20${typed.REFERENCE.slice(0, 2)}-${typed.REFERENCE.slice(2)}`;
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ value?: string; code?: string }>({});
  const [failure, setFailure] = useState<DebtorAccessError | null>(null);
  const [sms, setSms] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const report = (error: unknown) => {
    const body = error instanceof ApiError ? debtorAccessError.safeParse(error.body) : undefined;
    if (body?.success) setFailure(body.data);
    else setOffline(true);
  };
  const submit = async () => {
    const parsed = debtorAccess.safeParse({ identifier: { kind, value }, code, remember });
    setOffline(false);
    if (!parsed.success) {
      const find = (key: string) => parsed.error.issues.find((issue) => issue.path[0] === key)?.message;
      return setErrors({ value: find('identifier'), code: find('code') });
    }
    setErrors({});
    setBusy(true);
    try {
      // The code only travels in the request body, never in a URL.
      const session = await api(debtorSession, '/debtor/access', { method: 'POST', body: parsed.data });
      // Whoever was there before: nothing of theirs stays, and the other tabs ask the API who is there now.
      client.clear();
      signedIn();
      client.setQueryData(SESSION_KEY, session);
      await navigate(next);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  };
  const askSms = () => {
    const parsed = debtorIdentifier.safeParse({ kind, value });
    if (!parsed.success) return setErrors({ value: parsed.error.issues[0]?.message });
    setErrors({});
    confirm({
      title: 'Recevoir votre code par SMS ?',
      body: 'Le code part vers le numéro de mobile confirmé de votre dossier, s’il y en a un. Par sécurité, ce numéro n’est pas affiché.',
      details: [{ k: kind === 'SIREN' ? 'SIREN' : 'Référence', v: kind === 'SIREN' ? sirenText(value) : value }],
      confirmLabel: 'Envoyer le SMS',
      onConfirm: async () => {
        try {
          await api(codeBySms, '/debtor/code-by-sms', { method: 'POST', body: parsed.data });
          setSms('Si votre dossier a un numéro de mobile confirmé, le code vient d’y être envoyé. Rien reçu ? Appelez le 01 87 88 02 98.');
        } catch (error) {
          report(error);
        }
      },
    });
  };
  const blocked = failure?.code === 'LOCKED' || failure?.code === 'BLOCKED';
  return (
    <Frame>
      <section aria-labelledby="acces-titre" className={css.narrow}>
        <form
          className={css.panel}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className={css.text}>
            <h1 id="acces-titre">Accéder à mon dossier</h1>
            <p>Avec l’identifiant et le code reçus</p>
          </div>
          {unknownLink && <Alerte tone="warning" text="Ce lien n’est plus valable. Saisissez votre identifiant." />}
          <fieldset role="presentation" className={css.who}>
            <legend>Vous êtes</legend>
            <GroupeRadio
              label="Vous êtes"
              value={kind}
              onChange={(next: typeof kind) => {
                setKind(next);
                setErrors({});
              }}
            >
              {WHO.map((option) => (
                <label key={option.kind} data-checked={kind === option.kind || undefined}>
                  <BoutonRadio value={option.kind} />
                  <span>{option.label}</span>
                </label>
              ))}
            </GroupeRadio>
          </fieldset>
          <ChampCases
            key={kind}
            label={kind === 'SIREN' ? 'SIREN' : 'Référence du dossier'}
            help={
              kind === 'SIREN' ? '9 chiffres' : 'En haut du courrier, de l’e-mail ou du SMS reçu : complétez l’année (2 chiffres), puis le numéro (5 chiffres).'
            }
            motif={kind === 'SIREN' ? SIREN : REFERENCE}
            printedBoxes={kind === 'REFERENCE'}
            groups={kind === 'SIREN'}
            centered
            accept="digits"
            value={typed[kind]}
            error={errors.value}
            onChange={(next) => setTyped((all) => ({ ...all, [kind]: next }))}
          />
          <ChampCode
            label="Code d’accès"
            help="4 lettres, sans I ni O. Minuscules acceptées."
            length={4}
            accept="letters"
            value={code}
            error={errors.code}
            onChange={setCode}
            centered
          />
          <Case label="Mémoriser cet appareil pendant 30 jours" checked={remember} onToggle={setRemember} />
          {failure && <Alerte tone={failure.code === 'INVALID' ? 'warning' : 'danger'} text={FAILURES[failure.code](failure)} />}
          {offline && <Alerte tone="danger" text="Le service ne répond pas. Réessayez dans quelques instants." />}
          {sms && <Alerte tone="success" text={sms} />}
          <Bouton type="submit" size="lg" full label="Accéder à mon dossier" loading={busy} disabled={blocked} />
          {/* Without the code: the SMS as a second button (30/12/2026), the limited access as a quiet link. */}
          <Bouton variant="secondary" size="lg" full label="Recevoir mon code par SMS" disabled={failure?.code === 'BLOCKED'} onPress={askSms} />
          <div className={css.noCode}>
            <Bouton variant="link" size="sm" label="Je n’ai pas mon code : payer ou écrire au cabinet" href="/acces-limite" />
            <span>
              Vous êtes créancier&nbsp;? <a href="https://partenaires.legarec.fr">Aller sur partenaires.legarec.fr</a>
            </span>
          </div>
        </form>
      </section>
    </Frame>
  );
}
