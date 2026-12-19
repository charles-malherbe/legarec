import { companyName, emailText, fullName, memberChanges, personName, ROLE_LABELS, role as roleSchema, type Member, type Role } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, useConfirm, useToast, ChampEmail } from '@legarec/ui';
import { checkEmail } from '../../app/emailCheck';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import css from './Team.module.css';
import { EmailLink } from '../../app/EmailLink';
import { MemberActivity } from './MemberActivity';

const MISSIONS: Record<Role, string> = {
  DEVELOPER: 'Administration technique de la plateforme.',
  DIRECTOR: 'Pilotage global et décisions stratégiques.',
  COLLECTION_MANAGER: 'Encadrement de l’équipe et validation des actions sensibles.',
  CLAIMS_OFFICER: 'Traitement des dossiers au quotidien.',
  CREDITOR: 'Accès en lecture à ses dossiers, dépôt de créances, messagerie avec le gestionnaire.',
};
const STATUS = { ACTIVE: ['Actif', 'success'], INVITED: ['Invitation envoyée', 'info'], DISABLED: ['Désactivé', 'neutral'] } as const;
const STAFF: Role[] = ['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER'];

/** Support and administration of one account. */
export function MemberDetail({ item, canManage, canSupport, onClose }: { item: Member; canManage: boolean; canSupport: boolean; onClose: () => void }) {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [role, setRole] = useState(item.role);
  const [taken, setTaken] = useState('');
  const name = personName(item.firstName, item.lastName);
  const recap = [
    { k: 'Compte', v: name },
    { k: 'Adresse', v: emailText(item.email) },
  ];
  const act = (action: 'reset-link' | 'require-2fa' | 'reset-2fa' | 'unlock' | 'enable', title: string, body: string, confirmLabel: string, message: string) =>
    confirm({
      title,
      body: action === 'enable' || user.role === 'DIRECTOR' ? body : `${body} Le Directeur en est prévenu.`,
      details: recap,
      confirmLabel,
      onConfirm: async () => {
        setTaken('');
        try {
          await change(`/members/${item.id}/${action}`);
          toast({ message });
        } catch (error) {
          const holder = error instanceof ApiError && error.status === 409 ? (error.body as { holder?: string }).holder : undefined;
          if (!holder) throw error;
          setTaken(holder);
        }
      },
    });
  const saveRole = () =>
    confirm({
      title: `Changer le rôle de ${name} ?`,
      body: 'Les accès changent à sa prochaine action. Un rôle unique doit d’abord être retiré à son titulaire.',
      details: [...recap, { k: 'Rôle actuel', v: ROLE_LABELS[item.role] }, { k: 'Nouveau rôle', v: ROLE_LABELS[role] }],
      confirmLabel: 'Changer le rôle',
      onConfirm: async () => {
        setTaken('');
        try {
          await change(`/members/${item.id}/role`, { method: 'PUT', body: { role } });
          toast({ message: 'Rôle modifié.' });
        } catch (error) {
          const holder = error instanceof ApiError && error.status === 409 ? (error.body as { holder?: string }).holder : undefined;
          if (!holder) throw error;
          setTaken(holder);
        }
      },
    });
  const [identity, setIdentity] = useState({ firstName: item.firstName, lastName: item.lastName, email: item.email, login: item.login ?? '' });
  const [identityError, setIdentityError] = useState<{ field: 'firstName' | 'lastName' | 'email' | 'login'; text: string } | null>(null);
  // One's own account: a Director only (11/12/2026). The Director's account: the Director alone; those of the creditors: never the Developer.
  const editable =
    canManage &&
    item.status !== 'DISABLED' &&
    (item.role !== 'DIRECTOR' || user.role === 'DIRECTOR') &&
    (item.id !== user.userId || user.role === 'DIRECTOR') &&
    (item.role !== 'CREDITOR' || user.role !== 'DEVELOPER');
  // A staff address is its OVH mailbox: it does not change here.
  const addressEditable = item.role === 'CREDITOR';
  const identityChanged =
    identity.firstName.trim() !== item.firstName ||
    identity.lastName.trim() !== item.lastName ||
    identity.email.trim().toLowerCase() !== item.email.toLowerCase() ||
    (item.login !== null && identity.login.trim() !== item.login);
  const saveIdentity = () => {
    // « Identifiant de connexion »: a collaborator's only (19/12/2026); left out when it did not change.
    const login = item.login !== null && identity.login.trim() !== item.login ? identity.login : undefined;
    const parsed = memberChanges.safeParse({ firstName: identity.firstName, lastName: identity.lastName, email: identity.email, login });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      setIdentityError(
        field === 'email'
          ? { field, text: 'Saisissez une adresse e-mail valide.' }
          : field === 'login'
            ? { field, text: issue?.message ?? 'Identifiant non valable.' }
            : { field: field === 'lastName' ? 'lastName' : 'firstName', text: 'Ce champ est obligatoire.' },
      );
      return;
    }
    setIdentityError(null);
    const next = parsed.data;
    confirm({
      title: `Modifier le compte de ${name} ?`,
      body: addressEditable ? 'La nouvelle adresse sert dès la prochaine connexion.' : 'Le nom change partout où il apparaît.',
      details: [
        { k: 'Compte', v: name },
        { k: 'Nouveau nom', v: personName(next.firstName, next.lastName) },
        { k: 'Adresse', v: emailText(next.email) },
        ...(next.login ? [{ k: 'Nouvel identifiant', v: next.login }] : []),
      ],
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        try {
          await change(`/members/${item.id}`, { method: 'PUT', body: next });
          toast({ message: 'Compte modifié.' });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          if ((error.body as { code?: string } | undefined)?.code === 'LOGIN_TAKEN')
            setIdentityError({ field: 'login', text: 'Cet identifiant est déjà utilisé par un compte.' });
          else setIdentityError({ field: 'email', text: 'Cette adresse est déjà utilisée par un compte.' });
        }
      },
    });
  };
  const supported = canSupport && item.status === 'ACTIVE' && item.id !== user.userId && !(item.role === 'DIRECTOR' && user.role === 'COLLECTION_MANAGER');
  // That of the Developer: the Director alone. The others: the Developer; those of the creditors, who have none: the manager.
  const resets = user.role === 'DIRECTOR' || (user.role === 'DEVELOPER' ? item.role !== 'DEVELOPER' : item.role === 'CREDITOR');
  // Why the role stays as it is, when it does: said rather than hidden.
  const roleLocked = !canManage
    ? 'Votre rôle ne permet pas de changer celui de ce compte.'
    : item.role === 'CREDITOR'
      ? 'Un compte créancier garde ce rôle.'
      : item.role === 'DIRECTOR'
        ? 'Le rôle du Directeur ne se change pas.'
        : item.id === user.userId
          ? 'Vous ne pouvez pas changer votre propre rôle.'
          : item.status === 'INVITED'
            ? 'Le rôle se change une fois l’invitation acceptée.'
            : item.status === 'DISABLED'
              ? 'Réactivez le compte pour changer son rôle.'
              : '';
  const editableRole = !roleLocked;
  // Nobody but the Director names a Director.
  const offered = STAFF.filter((value) => value !== 'DIRECTOR' || user.role === 'DIRECTOR');
  const [identityOpen, setIdentityOpen] = useState(false);
  const heading = useRef<HTMLDivElement>(null);
  // The detail opens below the list: bring the keyboard to it.
  useEffect(() => heading.current?.focus(), []);
  const status = STATUS[item.status];
  // Individual figures: for the Director and the manager, on those who work on the cases.
  const followed =
    (user.role === 'DIRECTOR' || user.role === 'COLLECTION_MANAGER') &&
    (item.role === 'CLAIMS_OFFICER' || item.role === 'COLLECTION_MANAGER') &&
    item.status !== 'INVITED';
  const sections = [
    { id: 'role', title: 'Rôle' },
    { id: 'access', title: 'Connexion et sécurité' },
    { id: 'identity', title: 'Identité' },
    { id: 'activity', title: 'Activité récente' },
  ] as const;
  const title = (id: (typeof sections)[number]['id']) => sections.find((section) => section.id === id)!.title;
  const headingId = (id: string) => `member-${item.id}-${id}`;
  return (
    <div ref={heading} tabIndex={-1} role="region" aria-label={`Compte de ${name}`} className={layout.stack}>
      <Carte title={name} description={emailText(item.email)} actionLabel="Fermer" onAction={onClose}>
        <div className={layout.stack}>
          <div className={css.manageHead}>
            <div className={layout.inline}>
              <Badge label={ROLE_LABELS[item.role]} tone="marine" />
              <Badge label={status[0]} tone={status[1]} />
              {item.creditor && <Badge label={companyName(item.creditor)} />}
              {item.locked && <Badge label="Bloqué" tone="danger" />}
            </div>
            <p className={layout.muted}>{MISSIONS[item.role]}</p>
          </div>
          <div className={css.manage}>
            <section aria-labelledby={headingId('role')} className={css.manageBlock}>
              <h3 id={headingId('role')} className={css.manageTitle}>
                {title('role')}
              </h3>
              {editableRole ? (
                <div className={css.manageRow}>
                  <Champ
                    label="Nouveau rôle"
                    type="select"
                    value={role}
                    options={offered.map((value) => ({ value, label: ROLE_LABELS[value] }))}
                    onChange={(value) => setRole(roleSchema.parse(value))}
                  />
                  <Bouton variant="secondary" label="Changer le rôle" disabled={role === item.role} onPress={saveRole} />
                </div>
              ) : (
                <dl className={layout.facts}>
                  <div>
                    <dt>Rôle actuel</dt>
                    <dd>{ROLE_LABELS[item.role]}</dd>
                  </div>
                </dl>
              )}
              {roleLocked && <p className={layout.hint}>{roleLocked}</p>}
              {taken && <Alerte tone="danger" text={`Ce rôle est unique et déjà attribué à ${fullName(taken)}. Retirez-le d’abord à son titulaire.`} />}
            </section>
            <section aria-labelledby={headingId('access')} className={css.manageBlock}>
              <h3 id={headingId('access')} className={css.manageTitle}>
                {title('access')}
              </h3>
              <dl className={layout.facts}>
                <div>
                  <dt>Double authentification</dt>
                  <dd>{item.twoFactor ? 'Activée' : item.twoFactorRequired ? 'Exigée, à activer' : 'Recommandée, non activée'}</dd>
                </div>
                <div>
                  <dt>Dernière connexion</dt>
                  <dd>{item.lastSeen}</dd>
                </div>
                <div>
                  <dt>Sessions ouvertes</dt>
                  <dd>{item.sessions}</dd>
                </div>
              </dl>
              {supported && (
                <div className={css.manageActions}>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Envoyer un lien de réinitialisation"
                    onPress={() =>
                      act(
                        'reset-link',
                        `Envoyer un lien de réinitialisation à ${name} ?`,
                        'Le lien est valable 1 heure et à usage unique.',
                        'Envoyer le lien',
                        'Lien de réinitialisation envoyé.',
                      )
                    }
                  />
                  {!item.twoFactorRequired && (item.role !== 'DIRECTOR' || user.role === 'DIRECTOR') && (
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Exiger la 2FA"
                      onPress={() =>
                        act(
                          'require-2fa',
                          `Exiger la double authentification de ${name} ?`,
                          'Elle sera demandée à sa prochaine connexion.',
                          'Exiger la 2FA',
                          'Double authentification exigée.',
                        )
                      }
                    />
                  )}
                  {item.twoFactor && resets && (
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Réinitialiser la double authentification"
                      onPress={() =>
                        act(
                          'reset-2fa',
                          `Réinitialiser la double authentification de ${name} ?`,
                          'Application, clé et codes de secours sont retirés, les sessions fermées. À faire après avoir vérifié l’identité de la personne.',
                          'Réinitialiser',
                          'Double authentification réinitialisée.',
                        )
                      }
                    />
                  )}
                  {item.locked && (
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Débloquer"
                      onPress={() =>
                        act(
                          'unlock',
                          `Débloquer le compte de ${name} ?`,
                          'Les tentatives échouées sont effacées : la connexion est possible tout de suite.',
                          'Débloquer',
                          'Compte débloqué.',
                        )
                      }
                    />
                  )}
                </div>
              )}
              {canManage && item.status === 'DISABLED' && (
                <div className={css.manageActions}>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Réactiver le compte"
                    onPress={() =>
                      act(
                        'enable',
                        `Réactiver le compte de ${name} ?`,
                        'Le compte retrouve son accès, sans ses anciens dossiers.',
                        'Réactiver',
                        'Compte réactivé.',
                      )
                    }
                  />
                </div>
              )}
            </section>
            <section aria-labelledby={headingId('identity')} className={css.manageBlock}>
              <h3 id={headingId('identity')} className={css.manageTitle}>
                {title('identity')}
              </h3>
              {editable && identityOpen ? (
                <div className={layout.stack}>
                  <Champ
                    label="Prénom"
                    value={identity.firstName}
                    autocomplete="off"
                    maxLength={80}
                    error={identityError?.field === 'firstName' ? identityError.text : undefined}
                    onChange={(firstName) => setIdentity((current) => ({ ...current, firstName }))}
                  />
                  <Champ
                    label="Nom"
                    value={identity.lastName}
                    autocomplete="off"
                    maxLength={80}
                    error={identityError?.field === 'lastName' ? identityError.text : undefined}
                    onChange={(lastName) => setIdentity((current) => ({ ...current, lastName }))}
                  />
                  <ChampEmail
                    label="Adresse e-mail"
                    check={checkEmail}
                    detailed
                    value={identity.email}
                    autocomplete="off"
                    disabled={!addressEditable}
                    help={addressEditable ? 'Adresse de connexion au portail partenaires.' : 'Adresse de sa boîte OVH : elle ne se change pas ici.'}
                    error={identityError?.field === 'email' ? identityError.text : undefined}
                    onChange={(email) => setIdentity((current) => ({ ...current, email }))}
                  />
                  {item.login !== null && (
                    <Champ
                      label="Identifiant de connexion"
                      value={identity.login}
                      autocomplete="off"
                      spellCheck={false}
                      maxLength={60}
                      help="prénom.nom : lettres sans accent, chiffres, points et traits d’union ; unique dans le cabinet. L’adresse e-mail permet toujours de se connecter."
                      error={identityError?.field === 'login' ? identityError.text : undefined}
                      onChange={(login) => setIdentity((current) => ({ ...current, login }))}
                    />
                  )}
                  <div className={css.manageActions}>
                    <Bouton
                      variant="ghost"
                      size="sm"
                      label="Annuler"
                      onPress={() => {
                        setIdentityOpen(false);
                        setIdentityError(null);
                        setIdentity({ firstName: item.firstName, lastName: item.lastName, email: item.email, login: item.login ?? '' });
                      }}
                    />
                    <Bouton variant="secondary" size="sm" label="Enregistrer" disabled={!identityChanged} onPress={saveIdentity} />
                  </div>
                </div>
              ) : (
                <>
                  <dl className={layout.facts}>
                    <div>
                      <dt>Nom</dt>
                      <dd>{name}</dd>
                    </div>
                    <div>
                      <dt>Adresse</dt>
                      <dd>
                        <EmailLink address={item.email} />
                      </dd>
                    </div>
                    {item.login && (
                      <div>
                        <dt>Identifiant</dt>
                        <dd>{item.login}</dd>
                      </div>
                    )}
                    {item.creditor && (
                      <div>
                        <dt>Créancier</dt>
                        <dd>{companyName(item.creditor)}</dd>
                      </div>
                    )}
                  </dl>
                  {editable && (
                    <div className={css.manageActions}>
                      <Bouton variant="secondary" size="sm" label="Corriger le nom ou l’adresse" onPress={() => setIdentityOpen(true)} />
                    </div>
                  )}
                </>
              )}
            </section>
            <section aria-labelledby={headingId('activity')} className={css.manageBlock}>
              <h3 id={headingId('activity')} className={css.manageTitle}>
                {title('activity')}
              </h3>
              {item.activity.length > 0 ? (
                <ul className={css.manageList}>
                  {item.activity.map((entry) => (
                    <li key={entry.what + entry.when}>
                      <span>{entry.what}</span>
                      <span className={layout.hint}>{entry.when}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={layout.hint}>Aucune activité récente.</p>
              )}
              {(user.role === 'DIRECTOR' || user.role === 'DEVELOPER') && (
                <Link to="/parametres/techniques/audit" className={layout.link}>
                  Voir le journal d’audit →
                </Link>
              )}
            </section>
          </div>
        </div>
      </Carte>
      {followed && <MemberActivity path={`/members/${item.id}/activity`} />}
    </div>
  );
}
