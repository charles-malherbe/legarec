import {
  absenceForm,
  accountData,
  backupCodes,
  delegationsData,
  formatDate,
  fullName,
  passwordForm,
  personName,
  profileForm,
  OWN_ROLES,
  ROLE_LABELS,
  totpSetup,
  unlockCodeForm,
  webauthnOptions,
  type AccountData,
  type AccountSession,
  directs,
} from '@legarec/contracts';
import {
  ListeElements,
  ElementListe,
  Alerte,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampCode,
  ChampMotDePasse,
  ChampChoix,
  ChampTelephone,
  CodesSecours,
  EtatListe,
  OFFLINE,
  Onglets,
  PageHeader,
  Reglage,
  ReglagesAffichage,
  affichageVisible,
  ReglesMotDePasse,
  Tableau,
  useConfirm,
  useToast,
  BoutonRadio,
  GroupeRadio,
} from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { use, useState } from 'react';
import type { ZodType } from 'zod';
import { useApi, useChange } from '../../app/data';
import { HostContext } from '../../app/host';
import { securityKeysAvailable } from '@legarec/platform';
import { ApiError } from '../../app/api';
import { SESSION_KEY, useCurrentUser, useUpdatePreferences } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import layout from '@legarec/ui/layout.module.css';
import { MemberActivity } from '../team/MemberActivity';
import css from './Account.module.css';
import { MailSignatureCard } from './MailSignatureCard';
import { MediaKit } from './MediaKit';
import { PersonalVault } from './PersonalVault';
import { TemplateKit } from './TemplateKit';

const TABS = [
  ['profil', 'Profil'],
  ['activite', 'Activité'],
  ['securite', 'Sécurité et connexion'],
  ['coffre', 'Coffre'],
  ['notifications', 'Notifications'],
  ['preferences', 'Préférences'],
  ['kit', 'Kit média'],
  ['modeles', 'Kit modèles'],
] as const;
/** In the address, each section goes by its id: `/compte?onglet=securite`. */
const SLUGS = {
  profil: 'profil',
  activite: 'activite',
  securite: 'securite',
  coffre: 'coffre',
  notifications: 'notifications',
  preferences: 'preferences',
  kit: 'kit-media',
  modeles: 'kit-modeles',
} as const;
const issues = (schema: ZodType, value: unknown) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? null : Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
};

const LOCKED = 'Compte bloqué pendant 15 minutes après 5 tentatives échouées.';
const SAME_AS_ADDRESS = 'Le nouveau mot de passe doit être différent de votre adresse e-mail.';
const NO_PASSWORD = { current: '', next: '', again: '' };
/** The rules of the API (`passwordForm`), ticked as the password is typed. */
const rulesOf = (email: string, next: string, again: string): [string, boolean][] => [
  ['12 caractères minimum', next.trim().length >= 12],
  ['Au moins un chiffre', /\d/u.test(next)],
  ['Au moins un caractère spécial', /[^\p{L}\d\s]/u.test(next)],
  ['Différent de l’adresse e-mail', next.length > 0 && !email.toLowerCase().includes(next.toLowerCase())],
  ['Les deux saisies sont identiques', next.length > 0 && next === again],
];
const passwordError = (error: unknown) => {
  if (!(error instanceof ApiError) || error.status >= 500) return OFFLINE;
  // The screen goes back to the sign-in.
  if (error.status === 401) return '';
  if (error.status === 423) return LOCKED;
  return (error.body as { code?: string } | undefined)?.code === 'INVALID' ? SAME_AS_ADDRESS : 'Mot de passe actuel incorrect.';
};

/** The sections of « Mon compte », in the order of the mock-up: their id, their words and, in the address, `?onglet=<slug>`. */
export const ACCOUNT_SECTIONS = TABS;
export const ACCOUNT_SLUGS = SLUGS;
export type AccountSectionId = (typeof TABS)[number][0];

/** One section of the account. The web application shows it under its tabs, the desktop application in its own window. */
export function AccountSection({ id, data }: { id: AccountSectionId; data: AccountData }) {
  return (
    <>
      {id === 'profil' && <Profile data={data} />}
      {id === 'activite' && <MemberActivity path="/account/activity" />}
      {id === 'securite' && <Security data={data} />}
      {id === 'coffre' && <PersonalVault />}
      {id === 'notifications' && <Notifications data={data} />}
      {id === 'preferences' && <Preferences />}
      {id === 'kit' && <MediaKit />}
      {id === 'modeles' && <TemplateKit />}
    </>
  );
}

/** « Mon compte » in the web application; the desktop application writes its own for its window (28/12/2026). */
export function AccountPage() {
  const user = useCurrentUser();
  const { data, error, refetch } = useApi(accountData, '/account');
  const [asked, setTab] = useTabParam(SLUGS, 'profil');
  const tab = TABS.some(([id]) => id === asked) ? asked : 'profil';
  return (
    <>
      <PageHeader title="Mon compte" description={`${personName(user.firstName, user.lastName)} · ${ROLE_LABELS[user.role]}`} />
      <Onglets variant="underline" label="Sections du compte" items={TABS.map(([id, label]) => ({ label, selected: id === tab, pick: () => setTab(id) }))} />
      {data ? (
        <AccountSection id={tab} data={data} />
      ) : (
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </Carte>
      )}
    </>
  );
}

/** « Changer mon rôle » (17/12/2026): what a Director may become, in their own name. */
const OWN_ROLE_OPTIONS = OWN_ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }));
/** Why the API refused it, in the words of the firm. */
const OWN_ROLE_REFUSALS: Record<string, string> = {
  LAST_DIRECTOR: 'Vous êtes le seul Directeur actif : nommez d’abord un autre Directeur dans Paramètres › Comptes utilisateurs.',
  ROLE_TAKEN: 'Le rôle de Responsable du recouvrement est déjà tenu : il n’y en a qu’un.',
};

/**
 * « Mon rôle » (17/12/2026): the Director alone changes their own, after a confirmation and a proof of identity. Their cases
 * go back to nobody and every session closes; only another Director can name them Director again.
 */
function OwnRole() {
  const change = useChange();
  const confirm = useConfirm();
  const [role, setRole] = useState<(typeof OWN_ROLES)[number]>('COLLECTION_MANAGER');
  const [refusal, setRefusal] = useState<string | null>(null);
  const ask = () =>
    confirm({
      title: `Devenir ${ROLE_LABELS[role]} ?`,
      body: 'Vous perdez les droits du Directeur dès maintenant. Vos dossiers reviennent sans gestionnaire, toutes vos sessions sont fermées et vous vous reconnecterez avec ce rôle. Seul un autre Directeur pourra vous nommer de nouveau Directeur.',
      confirmLabel: 'Changer mon rôle',
      tone: 'danger',
      details: [
        { k: 'Rôle actuel', v: ROLE_LABELS.DIRECTOR },
        { k: 'Nouveau rôle', v: ROLE_LABELS[role] },
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change('/account/role', { method: 'PUT', body: { role } });
        } catch (error) {
          const code = error instanceof ApiError && error.status === 409 ? (error.body as { code?: string } | undefined)?.code : undefined;
          if (!code || !OWN_ROLE_REFUSALS[code]) throw error;
          setRefusal(OWN_ROLE_REFUSALS[code]);
        }
      },
    });
  return (
    <Carte title="Mon rôle" description="Réservé au Directeur. Jamais le dernier Directeur actif du cabinet.">
      <div className={layout.stack}>
        <ChampChoix label="Nouveau rôle" value={role} options={OWN_ROLE_OPTIONS} onChange={(value) => setRole(value as (typeof OWN_ROLES)[number])} />
        {refusal && <Alerte tone="danger" compact text={refusal} />}
        <div className={layout.end}>
          <Bouton variant="danger-outline" label="Changer mon rôle" onPress={ask} />
        </div>
      </div>
    </Carte>
  );
}

/** Nobody changes their own name here (11/12/2026). */
const STAFF_NAME = 'Pour une correction, adressez-vous au Directeur.';
const DIRECTOR_NAME = 'Se corrige dans Paramètres › Comptes utilisateurs.';

function Profile({ data }: { data: AccountData }) {
  const user = useCurrentUser();
  const change = useChange();
  const toast = useToast();
  const [mobile, setMobile] = useState(data.personalMobile ?? '');
  const [absence, setAbsence] = useState(data.absence);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const saveProfile = async () => {
    const found = issues(profileForm, { personalMobile: mobile });
    setErrors(found ?? {});
    if (found) return;
    const before = data.personalMobile ?? '';
    await change('/account/profile', { method: 'PUT', body: { personalMobile: mobile } });
    toast({
      message: 'Profil enregistré.',
      undo: () => void change('/account/profile', { method: 'PUT', body: { personalMobile: before } }).then(() => setMobile(before)),
    });
  };
  const saveAbsence = async () => {
    const found = issues(absenceForm, absence);
    setErrors(found ?? {});
    if (found) return;
    const before = data.absence;
    await change('/account/absence', { method: 'PUT', body: absence });
    toast({ message: 'Absence enregistrée.', undo: () => void change('/account/absence', { method: 'PUT', body: before }).then(() => setAbsence(before)) });
  };
  return (
    <div className={layout.columns}>
      <div className={layout.wide}>
        <Carte title="Informations personnelles">
          <form
            className={layout.stack}
            onSubmit={(event) => {
              event.preventDefault();
              void saveProfile();
            }}
          >
            <div className={css.identity}>
              <Champ label="Prénom" value={user.firstName} readOnly />
              <Champ label="Nom" value={user.lastName} readOnly help={user.role === 'DIRECTOR' ? DIRECTOR_NAME : STAFF_NAME} />
              <Champ label="E-mail" type="email" value={user.email} readOnly />
              <Champ
                label="Identifiant"
                value={user.login ?? 'Aucun'}
                readOnly
                info="Pour vous connecter, avec votre mot de passe ; votre adresse e-mail fonctionne aussi. Modifiable par qui gère l’équipe."
              />
              <Champ label="Fonction" value={ROLE_LABELS[user.role]} readOnly />
              <Champ
                label="Poste 3CX"
                value={user.extension ?? 'Aucun'}
                readOnly
                info="Modifiable par le Développeur. Le renvoi vers le mobile se règle dans 3CX."
              />
              <ChampTelephone
                label="Mobile personnel"
                optional
                value={mobile}
                error={errors.personalMobile}
                info="Vu par vous, les Directeurs et le Responsable du recouvrement ; jamais par un créancier ni un débiteur. Aucun SMS n’y part. Effacé quand le compte est désactivé."
                onChange={setMobile}
              />
            </div>
            <div className={layout.end}>
              <Bouton type="submit" label="Enregistrer" />
            </div>
          </form>
        </Carte>
        <MailSignatureCard />
      </div>
      <div className={layout.aside}>
        {directs(user.role) && <Delegations />}
        {user.role === 'DIRECTOR' && <OwnRole />}
        {user.role !== 'DEVELOPER' && (
          <Carte
            title="Absence et remplacement"
            info="Pendant votre absence, votre remplaçant reçoit des notifications neutres, sans accès à vos dossiers ; le Responsable peut les réattribuer."
          >
            <form
              className={layout.stack}
              onSubmit={(event) => {
                event.preventDefault();
                void saveAbsence();
              }}
            >
              <ChampChoix
                label="Remplaçant"
                value={absence.substituteId}
                options={[{ value: '', label: 'Aucun' }, ...data.substitutes.map((item) => ({ value: item.id, label: fullName(item.name) }))]}
                onChange={(substituteId) => setAbsence({ ...absence, substituteId })}
              />
              <div className={layout.form}>
                <Champ label="Du" type="date" value={absence.from} onChange={(from) => setAbsence({ ...absence, from })} />
                <Champ label="Au" type="date" value={absence.to} error={errors.to} onChange={(to) => setAbsence({ ...absence, to })} />
              </div>
              <Case
                label="Envoyer une réponse automatique aux débiteurs"
                checked={absence.autoReply}
                onToggle={(autoReply) => setAbsence({ ...absence, autoReply })}
              />
              <div className={layout.end}>
                <Bouton type="submit" variant="secondary" size="sm" label="Enregistrer l’absence" />
              </div>
            </form>
          </Carte>
        )}
      </div>
    </div>
  );
}

/** One click each way, with an « Annuler »: the Director keeps every right during a delegation. */
function Delegations() {
  const { data } = useApi(delegationsData, '/delegations');
  const change = useChange();
  const client = useQueryClient();
  const toast = useToast();
  if (!data) return null;
  /** The administrative delegation of the manager: the Developer has the rights of the Director by his role (19/12/2026). */
  const set = async (slot: 'manager/administrative', active: boolean, silent = false) => {
    try {
      await change(`/delegations/${slot}`, { method: 'PUT', body: { active } });
    } catch {
      toast({ message: 'La délégation n’a pas été modifiée.', tone: 'danger' });
      return;
    }
    await client.invalidateQueries({ queryKey: SESSION_KEY });
    if (!silent) toast({ message: active ? 'Délégation redonnée.' : 'Délégation retirée.', undo: () => void set(slot, !active, true) });
  };
  return (
    <Carte title="Délégations" description="Vous gardez tous vos droits. Le retrait prend effet immédiatement." padding="none">
      <Reglage
        first
        label="Administrative (Responsable du recouvrement)"
        description={`Responsable du recouvrement : ${fullName(data.manager.name)}. Équipe, paramètres du cabinet (hors identité et coordonnées bancaires), modèles, taux d’intérêt, comptes bancaires des créanciers, facturation et reversements, registre RGPD, attribution des dossiers, rapport mensuel au créancier.`}
        checked={data.manager.administrative}
        onToggle={(next) => void set('manager/administrative', next)}
      />
    </Carte>
  );
}

function Security({ data }: { data: AccountData }) {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState(NO_PASSWORD);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const savePassword = async () => {
    const { again, ...body } = form;
    const found = issues(passwordForm, body) ?? {};
    if (!found.next && again !== body.next) found.again = 'Les deux saisies ne sont pas identiques.';
    setErrors(found);
    if (saving || Object.keys(found).length) return;
    setSaving(true);
    try {
      await change('/account/password', { method: 'PUT', body });
      setForm(NO_PASSWORD);
      toast({ message: 'Mot de passe modifié. Vos autres sessions ont été fermées.' });
    } catch (error) {
      const refused = passwordError(error);
      setErrors({ [refused === SAME_AS_ADDRESS ? 'next' : 'current']: refused });
    } finally {
      setSaving(false);
    }
  };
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
        await change(`/account/sessions${all ? '' : `/${targets[0]?.id}`}`, { method: 'DELETE' });
        toast({ message: all ? 'Autres sessions déconnectées.' : 'Session déconnectée.' });
      },
    });
  const others = data.sessions.filter((item) => !item.current);
  const { LockSettings } = use(HostContext);
  return (
    <div className={layout.columns}>
      <div className={layout.wide}>
        <Carte title="Mot de passe">
          <form
            className={layout.stack}
            onSubmit={(event) => {
              event.preventDefault();
              void savePassword();
            }}
          >
            {/* For the password manager: which account the password is of. */}
            <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
            <p className={layout.muted}>Dernière modification : {formatDate(data.passwordChangedOn)}.</p>
            <div className={css.password}>
              <ChampMotDePasse
                label="Mot de passe actuel"
                autocomplete="current-password"
                value={form.current}
                error={errors.current}
                onChange={(current) => setForm({ ...form, current })}
              />
              <ChampMotDePasse
                label="Nouveau mot de passe"
                autocomplete="new-password"
                value={form.next}
                error={errors.next}
                onChange={(next) => setForm({ ...form, next })}
              />
              <ChampMotDePasse
                label="Confirmer le nouveau mot de passe"
                autocomplete="new-password"
                value={form.again}
                error={errors.again}
                onChange={(again) => setForm({ ...form, again })}
              />
            </div>
            <ReglesMotDePasse rules={rulesOf(user.email, form.next, form.again)} />
            <div>
              <Bouton type="submit" label="Mettre à jour le mot de passe" loading={saving} />
            </div>
            <p className={layout.muted}>
              {data.unlockCode.set
                ? 'Vos autres sessions seront fermées. Celle-ci se verrouille automatiquement après 30 minutes d’inactivité.'
                : 'Vos autres sessions seront fermées. Celle-ci se ferme automatiquement après 30 minutes d’inactivité.'}
            </p>
          </form>
        </Carte>
        <TwoFactor data={data} />
        <UnlockCode data={data} />
        {LockSettings && <LockSettings code={data.unlockCode.set} />}
      </div>
      <div className={layout.aside}>
        <Carte title="Sessions actives" padding="none">
          <ListeElements>
            {data.sessions.map((item) => (
              <ElementListe
                key={item.id}
                icon={item.mobile ? 'phone' : 'layers'}
                title={item.device}
                description={item.meta}
                actions={
                  item.current ? (
                    <Badge label="Cette session" tone="success" />
                  ) : (
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Déconnecter"
                      ariaLabel={`Déconnecter : ${item.device}`}
                      onPress={() => signOut([item], false)}
                    />
                  )
                }
              />
            ))}
          </ListeElements>
          {others.length > 0 && (
            <div className={css.pad}>
              <Bouton variant="danger-outline" size="sm" label="Déconnecter les autres sessions" onPress={() => signOut(others, true)} />
            </div>
          )}
        </Carte>
      </div>
    </div>
  );
}

/** The window that asks for a proof was closed: nothing has failed. */
const notProved = (caught: unknown) => caught instanceof ApiError && caught.status === 403;

function TwoFactor({ data }: { data: AccountData }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [setup, setSetup] = useState<{ image: string; key: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const { twoFactor } = data;
  const startTotp = async () => {
    setError('');
    try {
      const result = await change('/account/two-factor/totp', { schema: totpSetup });
      const { toDataURL } = await import('qrcode');
      setSetup({ key: result.key, image: await toDataURL(result.uri, { margin: 1, width: 180 }) });
    } catch (caught) {
      if (!notProved(caught)) setError(OFFLINE);
    }
  };
  const verify = async () => {
    try {
      const result = await change('/account/two-factor/totp/verify', { body: { code: code.replace(/\s/g, '') }, schema: backupCodes });
      setCodes(result.backupCodes);
      setSetup(null);
      setCode('');
      toast({ message: 'Double authentification activée.' });
    } catch (caught) {
      if (notProved(caught)) return;
      const status = caught instanceof ApiError ? caught.status : 0;
      setError(status === 422 ? 'Code incorrect. Vérifiez l’heure de votre appareil et réessayez.' : status === 423 ? LOCKED : OFFLINE);
    }
  };
  const startKey = async () => {
    setError('');
    try {
      const options = await change('/account/two-factor/webauthn', { schema: webauthnOptions });
      const { startRegistration } = await import('@simplewebauthn/browser');
      const response = await startRegistration({ optionsJSON: options as never });
      setCodes((await change('/account/two-factor/webauthn/verify', { body: response, schema: backupCodes })).backupCodes);
      toast({ message: 'Clé de sécurité enregistrée.' });
    } catch (caught) {
      if (!notProved(caught)) setError('La clé de sécurité n’a pas été enregistrée. Réessayez ou choisissez l’application d’authentification.');
    }
  };
  const disable = () =>
    confirm({
      tone: 'danger',
      title: 'Désactiver la double authentification ?',
      body: 'Votre compte ne sera plus protégé que par votre mot de passe.',
      details: [{ k: 'Méthode actuelle', v: twoFactor.method === 'WEBAUTHN' ? 'Clé de sécurité' : 'Application d’authentification' }],
      confirmLabel: 'Désactiver',
      onConfirm: async () => {
        await change('/account/two-factor', { method: 'DELETE' });
        toast({ message: 'Double authentification désactivée.' });
      },
    });
  return (
    <Carte
      title="Double authentification"
      badge={twoFactor.enabled ? 'Activée' : 'Non activée'}
      badgeTone={twoFactor.enabled ? 'success' : 'warning'}
      description={
        twoFactor.enabled && twoFactor.since
          ? `${twoFactor.method === 'WEBAUTHN' ? 'Clé de sécurité' : 'Application d’authentification'} · activée le ${formatDate(twoFactor.since)}`
          : 'Proposée à tous les rôles, obligatoire pour le Développeur.'
      }
    >
      <div className={layout.stack}>
        {error && <Alerte tone="danger" text={error} />}
        {codes.length > 0 ? (
          <>
            <span className={layout.strong}>Codes de secours</span>
            <p className={layout.body}>Ils vous permettent de vous connecter si vous perdez votre téléphone.</p>
            <CodesSecours codes={codes} />
            <div className={layout.inline}>
              <Bouton size="sm" label="J'ai conservé mes codes" onPress={() => setCodes([])} />
            </div>
          </>
        ) : setup ? (
          <form
            className={layout.stack}
            onSubmit={(event) => {
              event.preventDefault();
              void verify();
            }}
          >
            <p className={layout.body}>Scannez ce code avec votre application d’authentification, ou saisissez la clé, puis entrez le code affiché.</p>
            <img src={setup.image} width={180} height={180} alt="Code QR à scanner avec l’application d’authentification" />
            <span className={layout.strong}>{setup.key}</span>
            <ChampCode label="Code à 6 chiffres" length={6} oneTimeCode value={code} onChange={setCode} />
            <div className={layout.inline}>
              <Bouton type="submit" size="sm" label="Activer" />
              <Bouton variant="secondary" size="sm" label="Annuler" onPress={() => setSetup(null)} />
            </div>
          </form>
        ) : (
          <div className={layout.inline}>
            <Bouton
              variant="secondary"
              size="sm"
              label={twoFactor.enabled ? 'Changer d’application' : 'Utiliser une application'}
              onPress={() => void startTotp()}
            />
            {securityKeysAvailable() && (
              <Bouton variant="secondary" size="sm" icon="key" label="Utiliser une clé de sécurité" onPress={() => void startKey()} />
            )}
            {twoFactor.enabled && !twoFactor.mandatory && <Bouton variant="danger-outline" size="sm" label="Désactiver" onPress={disable} />}
          </div>
        )}
      </div>
    </Carte>
  );
}

const NO_CODE = { code: '', confirmation: '' };
/**
 * Code of the lock screen (12/12/2026): with it, thirty minutes without activity lock the espace instead of signing out.
 * Chosen, changed or removed after a proof of identity; never one itself.
 */
function UnlockCode({ data }: { data: AccountData }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<typeof NO_CODE | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { unlockCode } = data;
  const save = async () => {
    if (!form) return;
    const found = issues(unlockCodeForm, form) ?? {};
    setErrors(found);
    if (saving || Object.keys(found).length) return;
    setSaving(true);
    try {
      await change('/account/unlock-code', { method: 'PUT', body: { code: form.code } });
      setForm(null);
      toast({ message: unlockCode.set ? 'Code de verrouillage modifié.' : 'Code de verrouillage enregistré.' });
    } catch (caught) {
      if (notProved(caught)) return;
      setErrors({
        code: caught instanceof ApiError && caught.status === 422 ? 'Ce code est trop simple : évitez 4 chiffres identiques ou qui se suivent.' : OFFLINE,
      });
    } finally {
      setSaving(false);
    }
  };
  const remove = () =>
    confirm({
      tone: 'danger',
      title: 'Retirer le code de verrouillage ?',
      body: 'Après 30 minutes d’inactivité, vous serez de nouveau déconnecté au lieu de voir l’écran de verrouillage.',
      confirmLabel: 'Retirer le code',
      onConfirm: async () => {
        await change('/account/unlock-code', { method: 'DELETE' });
        toast({ message: 'Code de verrouillage retiré.' });
      },
    });
  return (
    <Carte
      title="Code de verrouillage"
      badge={unlockCode.set ? 'Activé' : 'Non activé'}
      badgeTone={unlockCode.set ? 'success' : 'neutral'}
      description={
        unlockCode.set && unlockCode.since
          ? `Choisi le ${formatDate(unlockCode.since)}. Après 30 minutes d’inactivité, l’espace se verrouille au lieu de vous déconnecter.`
          : 'Choisissez un code à 4 chiffres : après 30 minutes d’inactivité, l’espace se verrouillera au lieu de vous déconnecter.'
      }
    >
      {form ? (
        <form
          className={layout.stack}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className={css.password}>
            <ChampCode label="Code à 4 chiffres" length={4} mask value={form.code} error={errors.code} onChange={(code) => setForm({ ...form, code })} />
            <ChampCode
              label="Confirmer le code"
              length={4}
              mask
              value={form.confirmation}
              error={errors.confirmation}
              onChange={(confirmation) => setForm({ ...form, confirmation })}
            />
          </div>
          <p className={layout.muted}>
            Évitez 0000, 1234 et les chiffres identiques ou qui se suivent. Ce code ne remplace pas votre mot de passe ni la double authentification.
          </p>
          <div className={layout.inline}>
            <Bouton type="submit" size="sm" label="Enregistrer le code" loading={saving} />
            <Bouton
              variant="secondary"
              size="sm"
              label="Annuler"
              onPress={() => {
                setForm(null);
                setErrors({});
              }}
            />
          </div>
        </form>
      ) : (
        <div className={layout.inline}>
          <Bouton variant="secondary" size="sm" icon="lock" label={unlockCode.set ? 'Changer le code' : 'Choisir un code'} onPress={() => setForm(NO_CODE)} />
          {unlockCode.set && <Bouton variant="danger-outline" size="sm" label="Retirer le code" onPress={remove} />}
        </div>
      )}
    </Carte>
  );
}

function Notifications({ data }: { data: AccountData }) {
  const change = useChange();
  const { NoticeSettings } = use(HostContext);
  const toast = useToast();
  const save = async (body: Partial<AccountData>, before: Partial<AccountData>) => {
    await change('/account/notifications', { method: 'PUT', body });
    toast({ message: 'Préférences enregistrées.', undo: () => void change('/account/notifications', { method: 'PUT', body: before }) });
  };
  const toggle = (id: string, key: 'inApp' | 'email') =>
    void save(
      { notifications: data.notifications.map((item) => (item.id === id ? { ...item, [key]: !item[key] } : item)) },
      { notifications: data.notifications },
    );
  return (
    <>
      <Carte
        title="Préférences de notification"
        info="Choisissez comment être prévenu pour chaque événement. Seuls vos créanciers sont concernés."
        padding="none"
      >
        {data.notifications.length === 0 ? (
          <EtatListe kind="empty" title="Aucune notification de dossier" text="Votre rôle n’accède à aucun dossier." />
        ) : (
          <Tableau
            caption="Préférences de notification"
            hideCaption
            bordered={false}
            rows={data.notifications}
            rowId={(row) => row.id}
            columns={[
              {
                key: 'event',
                label: 'Événement',
                render: (row) => (
                  <span className={layout.text}>
                    <span className={layout.strong}>{row.label}</span>
                    <span className={layout.hint}>{row.detail}</span>
                  </span>
                ),
              },
              {
                key: 'inApp',
                label: 'Dans l’app',
                render: (row) => <Case label={`${row.label} dans l’app`} hideLabel checked={row.inApp} onToggle={() => toggle(row.id, 'inApp')} />,
              },
              {
                key: 'email',
                label: 'E-mail',
                render: (row) => <Case label={`${row.label} par e-mail`} hideLabel checked={row.email} onToggle={() => toggle(row.id, 'email')} />,
              },
            ]}
          />
        )}
        <div className={`${layout.between} ${css.pad}`}>
          <Case
            label="Résumé quotidien par e-mail, chaque jour à 8:00"
            checked={data.dailySummary}
            onToggle={(dailySummary) => void save({ dailySummary }, { dailySummary: data.dailySummary })}
          />
          <Case
            label="Ne pas déranger en dehors de 8:00–19:00"
            checked={data.quietHours}
            onToggle={(quietHours) => void save({ quietHours }, { quietHours: data.quietHours })}
          />
        </div>
      </Carte>
      {NoticeSettings && <NoticeSettings />}
    </>
  );
}

function Preferences() {
  const { preferences } = useCurrentUser();
  const shown = affichageVisible(preferences.display);
  const update = useUpdatePreferences();
  const toast = useToast();
  const set = (next: Partial<typeof preferences>) => {
    void update(next);
    toast({ message: 'Préférence enregistrée.', undo: () => void update(preferences) });
  };
  return (
    <>
      <Carte title="Préférences d’affichage">
        <div className={layout.stack}>
          <div className={layout.form}>
            <Champ label="Langue" value="Français" readOnly />
            <Champ label="Fuseau horaire" value="Europe/Paris" readOnly />
          </div>
          <Choice
            label="Densité des tableaux"
            value={preferences.density}
            options={[
              ['comfortable', 'Confortable'],
              ['compact', 'Compacte'],
            ]}
            onChange={(density) => set({ density })}
          />
        </div>
      </Carte>
      <Carte title="Affichage">
        {/* The same settings as the panel of « Aa », in full page (DECISIONS.md, 28/11/2026). */}
        <ReglagesAffichage
          layout="page"
          value={{ theme: preferences.theme, display: shown }}
          onChange={({ theme, display }) => set({ theme, display: display === shown ? preferences.display : display })}
        />
      </Carte>
    </>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <fieldset role="presentation" className={css.choice}>
      <legend>{label}</legend>
      <GroupeRadio label={label} value={value} onChange={onChange}>
        {options.map(([id, text]) => (
          <label key={id} data-checked={id === value || undefined}>
            <BoutonRadio value={id} />
            {text}
          </label>
        ))}
      </GroupeRadio>
    </fieldset>
  );
}
