import {
  codeBySms,
  debtorAccess,
  debtorAccessError,
  debtorIdentifier,
  debtorLink,
  debtorSession,
  type DebtorAccessError,
  type DebtorIdentifier,
} from '@legarec/contracts';
import { api, ApiError } from '@legarec/platform';
import { Alerte, Bouton, Case, ChampCases, Icone, keptOf, useConfirm, type MotifCases } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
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

/** The first year of a Legarec reference; the list of years runs from it to the current year (Paris). */
const FIRST_YEAR = 2026;
const currentYear = () => Number(new Intl.DateTimeFormat('fr-FR', { year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date()));
const yearsOffered = () => Array.from({ length: Math.max(1, currentYear() - FIRST_YEAR + 1) }, (_, at) => currentYear() - at);
/** Who signs in: a company with its SIREN, an individual with the reference of their file. */
const WHO = [
  { kind: 'SIREN', label: 'Une entreprise', hint: 'avec votre SIREN', icon: 'building' },
  { kind: 'REFERENCE', label: 'Un particulier', hint: 'avec votre référence', icon: 'user' },
] as const;
const SIREN: MotifCases = [3, 3, 3];
const CODE: MotifCases = [4];
/** A full reference, typed, pasted or carried by a link: its year and its 5 digits. */
const REFERENCE = /LGR-(\d{4})-(\d{5})/u;
const referenceOf = (text: string) => {
  const found = REFERENCE.exec(text.toUpperCase().replace(/\s/gu, ''));
  return found ? { year: Number(found[1]), number: found[2]! } : null;
};

export function AccessPage() {
  const { token } = useParams();
  const session = useSession();
  const link = useQuery({
    queryKey: ['link', token],
    queryFn: () => api(debtorLink, `/debtor/links/${encodeURIComponent(token ?? '')}`),
    enabled: !!token && session.data === null,
    retry: false,
  });
  if (session.isPending || (token && session.data === null && link.isPending)) return null;
  if (session.data) return <Navigate to="/espace" replace />;
  return <AccessForm initial={link.data?.identifier} unknownLink={link.isError} />;
}

function AccessForm({ initial, unknownLink }: { initial?: { kind: DebtorIdentifier['kind']; value: string }; unknownLink: boolean }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [kind, setKind] = useState<DebtorIdentifier['kind']>(initial?.kind ?? 'SIREN');
  // What each tab's boxes hold, kept apart: switching tabs never mixes a SIREN with a reference.
  const linked = initial?.kind === 'REFERENCE' ? referenceOf(initial.value) : null;
  const [typed, setTyped] = useState<Record<DebtorIdentifier['kind'], string>>(() => ({
    SIREN: initial?.kind === 'SIREN' ? keptOf(initial.value, SIREN, 'digits') : '',
    REFERENCE: linked?.number ?? '',
  }));
  // The year of the reference: chosen in a list, the current year unless a link says otherwise.
  const [year, setYear] = useState(() => linked?.year ?? currentYear());
  const years = yearsOffered();
  if (!years.includes(year)) years.push(year);
  const value = kind === 'SIREN' ? typed.SIREN : `LGR-${year}-${typed.REFERENCE}`;
  const takeReference = (text: string) => {
    const found = referenceOf(text);
    if (!found) return false;
    setYear(found.year);
    setTyped((all) => ({ ...all, REFERENCE: found.number }));
    return true;
  };
  const motif: MotifCases =
    kind === 'SIREN'
      ? SIREN
      : [
          'LGR-',
          <select key="year" aria-label="Année du dossier" className={css.year} value={year} onChange={(event) => setYear(Number(event.currentTarget.value))}>
            {years.map((offered) => (
              <option key={offered} value={offered}>
                {offered}
              </option>
            ))}
          </select>,
          '-',
          5,
        ];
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
      client.setQueryData(SESSION_KEY, await api(debtorSession, '/debtor/access', { method: 'POST', body: parsed.data }));
      await navigate('/espace');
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
      body: 'Si un numéro est enregistré dans votre dossier, le code y est envoyé.',
      details: [{ k: kind === 'SIREN' ? 'SIREN' : 'Référence', v: value }],
      confirmLabel: 'Envoyer le SMS',
      onConfirm: async () => {
        try {
          await api(codeBySms, '/debtor/code-by-sms', { method: 'POST', body: parsed.data });
          setSms('Si un numéro est enregistré dans votre dossier, le code vient d’être envoyé.');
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
          </div>
          <p>Munissez-vous du courrier, de l’e-mail ou du SMS reçu : il porte votre identifiant et votre code d’accès à 4 lettres.</p>
          {unknownLink && <Alerte tone="warning" text="Ce lien n’est plus valable. Saisissez votre identifiant." />}
          <fieldset className={css.who}>
            <legend>Vous êtes</legend>
            {WHO.map((option) => (
              <label key={option.kind} data-checked={kind === option.kind || undefined}>
                <input
                  type="radio"
                  name="qui"
                  value={option.kind}
                  checked={kind === option.kind}
                  onChange={() => {
                    setKind(option.kind);
                    setErrors({});
                  }}
                />
                <span className={css.whoIcon} aria-hidden>
                  <Icone icon={option.icon} size={20} />
                </span>
                <span className={css.whoText}>
                  <strong>{option.label}</strong>
                  <span>{option.hint}</span>
                </span>
                <span className={css.whoCheck} aria-hidden>
                  <Icone icon="check" size={14} />
                </span>
              </label>
            ))}
          </fieldset>
          <ChampCases
            key={kind}
            label={kind === 'SIREN' ? 'SIREN' : 'Référence du dossier'}
            help={
              kind === 'SIREN'
                ? '9 chiffres'
                : 'Indiquée en haut du courrier, de l’e-mail ou du SMS reçu (LGR-AAAA-NNNNN) : choisissez l’année, puis les 5 derniers chiffres.'
            }
            motif={motif}
            accept="digits"
            value={typed[kind]}
            error={errors.value}
            onChange={(next) => setTyped((all) => ({ ...all, [kind]: next }))}
            onPasteText={kind === 'REFERENCE' ? takeReference : undefined}
          />
          <ChampCases
            label="Code d’accès"
            help="4 lettres, sans I ni O. Minuscules acceptées."
            motif={CODE}
            accept="letters"
            value={code}
            error={errors.code}
            onChange={setCode}
          />
          <Case label="Mémoriser cet appareil pendant 30 jours" checked={remember} onToggle={setRemember} />
          {failure && <Alerte tone={failure.code === 'INVALID' ? 'warning' : 'danger'} text={FAILURES[failure.code](failure)} />}
          {offline && <Alerte tone="danger" text="Le service ne répond pas. Réessayez dans quelques instants." />}
          {sms && <Alerte tone="success" text={sms} />}
          <Bouton type="submit" size="lg" full label="Accéder à mon dossier" loading={busy} disabled={blocked} />
          <Bouton variant="secondary" full icon="sms" label="Recevoir mon code par SMS" disabled={failure?.code === 'BLOCKED'} onPress={askSms} />
          <p className={css.hint}>Aucun compte à créer. Sans code, demandez-le par téléphone au 01 87 88 02 98.</p>
          <Bouton variant="link" size="sm" label="Je n’ai pas mon code : payer ou écrire au cabinet" href="/acces-limite" />
        </form>
      </section>
    </Frame>
  );
}
