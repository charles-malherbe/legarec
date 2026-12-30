import {
  companyName,
  emailText,
  firstNameCase,
  formatDateTime,
  fullName,
  handedInvitation,
  isReservedAddress,
  memberRemoval,
  membersData,
  personName,
  role as roleSchema,
  ROLE_LABELS,
  UNIQUE_ROLES,
  type Member,
  type Role,
} from '@legarec/contracts';
import {
  LigneChiffres,
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  ChampChoix,
  EtatListe,
  FiltreActif,
  Indicateur,
  type IndicateurProps,
  Onglets,
  Tableau,
  useConfirm,
  useToast,
  ChampEmail,
  type ChiffresClesProps,
  type PageAction,
  type ToolbarProps,
  BoutonLibre,
  useStatistiques,
  useRechercheDePage,
} from '@legarec/ui';
import { checkEmail } from '../../app/emailCheck';
import { useState, type ReactNode } from 'react';
import { api, ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { matches } from '../../shared/listState';
import { MemberDetail } from './MemberDetail';
import layout from '@legarec/ui/layout.module.css';
import css from './Team.module.css';
import { EmailLink } from '../../app/EmailLink';

const STATUS = { ACTIVE: ['Actif', 'success'], INVITED: ['Invitation envoyée', 'info'], DISABLED: ['Désactivé', 'neutral'] } as const;
const KINDS = [
  ['team', 'Équipe', (item: Member) => item.role !== 'CREDITOR' && item.status !== 'INVITED'],
  ['creditors', 'Créanciers', (item: Member) => item.role === 'CREDITOR' && item.status !== 'INVITED'],
  ['pending', 'Invitations', (item: Member) => item.status === 'INVITED'],
] as const;
const STAFF: Role[] = ['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER'];

/** What « Rapports › Collaborateurs » puts in its frame (20/12/2026), rather than inside the card. */
export interface MembersParts {
  actions: PageAction[];
  toolbar: ToolbarProps;
  figures: ChiffresClesProps;
  content: ReactNode;
}

/**
 * Accounts of the firm. Unique roles are refused by the API when someone already holds them. With a function as child,
 * the action, the kinds, the search and the figures go to the frame of the page; alone (Paramètres), they stay in the card.
 */
export function MembersCard({ children }: { children?: (parts: MembersParts) => ReactNode } = {}) {
  const statistics = useStatistiques();
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, refetch } = useApi(membersData, '/members');
  const [inviting, setInviting] = useState(false);
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('team');
  const [query, setQuery] = useState('');
  // No field of its own (28/12/2026): in the desktop application, the accounts are filtered from the search of the title bar.
  useRechercheDePage(children ? null : { label: 'Filtrer les comptes', query, onQuery: setQuery });
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [extension, setExtension] = useState('');
  // Shown once, kept nowhere: hidden for good by « Masquer définitivement » or by leaving the page.
  const [handed, setHanded] = useState<{ name: string; email: string; url: string; expiresAt: string } | null>(null);
  const toolbar: ToolbarProps = {
    label: 'Type de compte et recherche',
    tabsLabel: 'Type de compte',
    placeholder: 'Collaborateur, e-mail, identifiant…',
    query,
    onQuery: setQuery,
    tabs: KINDS.map(([id, label, match]) => ({
      label,
      count: data?.members.filter(match).length,
      selected: id === kind,
      pick: () => {
        setKind(id);
        setOpenId(null);
      },
    })),
  };
  if (!data) {
    const state = (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
    const stats = error ? [] : ['Équipe active', 'Accès créanciers', '2FA à activer', 'Invitations'].map((label) => ({ label, value: '' }));
    return children ? children({ actions: [], toolbar, figures: { label: 'Synthèse des comptes', stats, loading: true }, content: state }) : state;
  }
  const manager = data.members.find((item) => item.role === 'COLLECTION_MANAGER' && item.status === 'ACTIVE');
  const disable = (item: Member) =>
    confirm({
      tone: 'danger',
      title: `Désactiver le compte de ${personName(item.firstName, item.lastName)} ?`,
      body:
        item.role === 'CREDITOR'
          ? 'Le compte est désactivé (jamais supprimé). Il n’accède plus au portail partenaires ; ses dossiers et l’historique sont conservés.'
          : 'Le compte est désactivé (jamais supprimé). Ses dossiers sont réattribués par le Responsable, le mot de passe de sa boîte OVH est retiré et l’historique est conservé.',
      confirmLabel: 'Désactiver',
      reasonLabel: 'Motif',
      details: [
        { k: item.role === 'CREDITOR' ? 'Interlocuteur' : 'Collaborateur', v: personName(item.firstName, item.lastName) },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
        item.role === 'CREDITOR'
          ? { k: 'Créancier', v: companyName(item.creditor) }
          : { k: 'Dossiers à réattribuer', v: `${item.cases}${manager ? ` → ${personName(manager.firstName, manager.lastName)}` : ''}` },
      ],
      onConfirm: async (reason) => {
        await change(`/members/${item.id}/disable`, { body: { reason, cases: item.cases } });
        toast({ message: item.role === 'CREDITOR' ? 'Compte désactivé.' : 'Compte désactivé, dossiers remis au Responsable.' });
      },
    });
  // Expired or not, an invitation is deleted the same way (10/12/2026).
  const cancelInvite = (item: Member) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer cette invitation ?',
      body: 'Le lien envoyé ne fonctionnera plus.',
      confirmLabel: 'Supprimer l’invitation',
      details: [{ k: 'Adresse', v: emailText(item.email) }],
      onConfirm: async () => {
        await change(`/members/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Invitation supprimée.' });
      },
    });
  // « Supprimer » (10/12/2026): never used, deleted for good; otherwise disabled as « Désactiver » does, then anonymized.
  const remove = (item: Member) => {
    const name = personName(item.firstName, item.lastName);
    const partner = item.role === 'CREDITOR';
    const returned = item.status === 'ACTIVE' && !partner;
    return confirm({
      tone: 'danger',
      title: `Supprimer le compte de ${name} ?`,
      body: item.neverUsed
        ? 'Ce compte ne s’est jamais connecté et n’a rien fait dans l’application : il est supprimé définitivement. Cette action est irréversible.'
        : `Ce compte a déjà servi : il est ${item.status === 'ACTIVE' ? 'désactivé puis ' : ''}anonymisé. Son nom devient « ${partner ? 'Ancien interlocuteur' : 'Ancien collaborateur'} » ; adresse e-mail, poste, double authentification et sessions sont effacés. L’historique est conservé. Cette action est irréversible.`,
      confirmLabel: 'Supprimer le compte',
      details: [
        { k: partner ? 'Interlocuteur' : 'Collaborateur', v: name },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
        {
          k: 'Ce qui sera fait',
          v: item.neverUsed ? 'Suppression définitive (compte jamais utilisé)' : 'Désactivation et anonymisation (compte déjà utilisé)',
        },
        ...(partner ? [{ k: 'Créancier', v: companyName(item.creditor) }] : []),
        ...(returned ? [{ k: 'Dossiers à réattribuer', v: `${item.cases}${manager ? ` → ${personName(manager.firstName, manager.lastName)}` : ''}` }] : []),
      ],
      onConfirm: async () => {
        const { outcome } = await change(`/members/${item.id}/erase`, { body: { cases: item.cases, erase: item.neverUsed }, schema: memberRemoval });
        if (openId === item.id) setOpenId(null);
        toast({ message: outcome === 'DELETED' ? 'Compte supprimé.' : 'Compte désactivé et anonymisé.' });
      },
    });
  };
  const removable = (item: Member) => data.canDisable && item.status !== 'INVITED' && item.role !== 'DIRECTOR' && item.id !== user.userId;
  const handOver = (item: Member) => {
    const name = personName(item.firstName, item.lastName);
    return confirm({
      title: `Tirer un lien d’activation pour ${name} ?`,
      body: 'Pour une personne que l’e-mail d’invitation n’atteint pas : le lien est affiché une seule fois, à lui remettre en main propre. Valable 72 heures, il remplace tout lien envoyé avant ; la personne y choisit son mot de passe. Le Directeur en est prévenu.',
      confirmLabel: 'Tirer le lien',
      details: [
        { k: 'Compte', v: name },
        { k: 'Adresse', v: emailText(item.email) },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
      ],
      onConfirm: async () => {
        const answer = await api(handedInvitation, `/members/${item.id}/invitation-link`, { method: 'POST' });
        setHanded({ name, email: item.email, ...answer });
      },
    });
  };
  const saveExtension = async () => {
    if (!editing) return;
    const before = editing.extension;
    await change(`/members/${editing.id}/extension`, { method: 'PUT', body: { extension: extension.trim() || null } });
    toast({ message: 'Poste 3CX enregistré.', undo: () => void change(`/members/${editing.id}/extension`, { method: 'PUT', body: { extension: before } }) });
    setEditing(null);
  };
  const test = KINDS.find(([id]) => id === kind)?.[2] ?? (() => true);
  const rows = data.members.filter((item) => test(item) && matches(query, item.firstName, item.lastName, item.email, item.login));
  const open = data.members.find((item) => item.id === openId);
  const team = data.members.filter(KINDS[0][2]);
  const active = (item: Member) => item.status === 'ACTIVE';
  const teamActive = team.filter(active).length;
  const teamOff = team.length - teamActive;
  const partners = data.members.filter(KINDS[1][2]);
  const firms = new Set(partners.map((item) => item.creditor).filter(Boolean)).size;
  const exposed = data.members.filter((item) => active(item) && !item.twoFactor);
  const mandatory = exposed.filter((item) => item.twoFactorRequired).length;
  const protectedShare = data.members.filter(active).length
    ? Math.round((100 * (data.members.filter(active).length - exposed.length)) / data.members.filter(active).length)
    : 100;
  const pending = data.members.filter(KINDS[2][2]).length;
  const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
  // Each figure says what it counts and opens the list behind it (03/12/2026).
  const figures: (Pick<IndicateurProps, 'label' | 'value' | 'sub' | 'tone' | 'subTone' | 'bar' | 'barTone'> & { opens?: (typeof KINDS)[number][0] })[] = [
    {
      label: 'Équipe active',
      value: `${teamActive} / ${team.length}`,
      sub: teamOff ? `dont ${plural(teamOff, 'désactivé')}` : 'comptes internes',
      bar: team.length ? Math.round((100 * teamActive) / team.length) : 0,
      barTone: 'success',
      opens: 'team',
    },
    {
      label: 'Accès créanciers',
      value: String(partners.filter(active).length),
      sub: partners.length ? `pour ${plural(firms, 'créancier')}` : 'aucun accès ouvert',
      opens: 'creditors' as const,
    },
    {
      label: '2FA à activer',
      value: String(exposed.length),
      tone: exposed.length ? 'warning' : 'success',
      sub: mandatory ? `dont ${plural(mandatory, 'obligatoire')}` : exposed.length ? 'aucune obligatoire' : 'tous les comptes actifs protégés',
      subTone: mandatory ? 'danger' : 'default',
      bar: protectedShare,
      barTone: mandatory ? 'danger' : exposed.length ? 'warning' : 'success',
    },
    {
      label: 'Invitations',
      value: String(pending),
      sub: pending ? 'en attente d’activation' : 'aucune en attente',
      opens: 'pending',
    },
  ];
  const show = (next: (typeof KINDS)[number][0]) => {
    setKind(next);
    setQuery('');
  };
  const content = (
    <>
      {handed && (
        <Alerte
          tone="warning"
          title={`Lien d’activation de ${handed.name}`}
          text={`Affiché une seule fois. Remettez-le en main propre à ${handed.name} (${emailText(handed.email)}) ; valable jusqu’au ${formatDateTime(handed.expiresAt)}.`}
        >
          <div className={layout.stack}>
            <code className={css.handedLink} data-testid="handed-link">
              {handed.url}
            </code>
            <div className={layout.inline}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="copy"
                label="Copier le lien"
                onPress={() => void navigator.clipboard.writeText(handed.url).then(() => toast({ message: 'Lien copié.' }))}
              />
              <Bouton size="sm" label="Masquer définitivement" onPress={() => setHanded(null)} />
            </div>
          </div>
        </Alerte>
      )}
      {!children && (
        <div className={layout.end}>
          <Bouton {...statistics.action} variant="secondary" size="sm" />
        </div>
      )}
      {!children && statistics.shown && (
        <LigneChiffres label="Synthèse des comptes" cards>
          <div>
            {figures.map(({ opens, ...figure }) =>
              opens ? (
                <BoutonLibre key={figure.label} className={css.figure} aria-pressed={kind === opens} onClick={() => show(opens)}>
                  <Indicateur variant="cell" {...figure} />
                </BoutonLibre>
              ) : (
                <div key={figure.label} className={css.figure}>
                  <Indicateur variant="cell" {...figure} />
                </div>
              ),
            )}
          </div>
        </LigneChiffres>
      )}
      <Carte
        title="Collaborateurs"
        description="Rôle unique : Responsable du recouvrement"
        padding="none"
        actionLabel={data.canInvite && !children ? (inviting ? 'Fermer' : 'Créer un compte') : undefined}
        onAction={() => setInviting(!inviting)}
      >
        {inviting && <InviteForm creditors={data.creditors} onDone={() => setInviting(false)} />}
        {!children && (
          <div className={layout.between} style={{ padding: 'var(--sp-3) var(--sp-5)' }}>
            <Onglets label="Type de compte" items={toolbar.tabs ?? []} />
            <FiltreActif query={query} onClear={() => setQuery('')} />
          </div>
        )}
        <Tableau
          caption="Collaborateurs"
          hideCaption
          narrowCards="wide"
          tight
          bordered={false}
          rows={rows}
          rowId={(row) => row.id}
          activeRowId={open?.id}
          state={
            rows.length > 0
              ? undefined
              : query.trim()
                ? { kind: 'noresult', title: 'Aucun compte ne correspond', text: 'Vérifiez le nom ou l’adresse.', onAction: () => setQuery('') }
                : { kind: 'empty', title: kind === 'pending' ? 'Aucune invitation en attente' : 'Aucun compte', text: 'Les comptes créés apparaissent ici.' }
          }
          columns={[
            {
              key: 'name',
              label: 'Collaborateur',
              render: (row) => (
                <span className={layout.text}>
                  <span className={layout.strong}>{personName(row.firstName, row.lastName)}</span>
                  <EmailLink address={row.email} />
                  {row.login && <span className={layout.hint}>Identifiant : {row.login}</span>}
                </span>
              ),
            },
            {
              key: 'role',
              label: 'Rôle',
              value: (row) => ({
                text: ROLE_LABELS[row.role],
                sub: row.creditor ? companyName(row.creditor) : UNIQUE_ROLES.includes(row.role) ? 'rôle unique' : undefined,
              }),
            },
            {
              key: 'extension',
              label: 'Poste 3CX',
              render: (row) =>
                editing?.id === row.id ? (
                  <span className={layout.inline}>
                    <Champ
                      label={`Poste de ${firstNameCase(row.firstName)}`}
                      hideLabel
                      value={extension}
                      inputMode="numeric"
                      maxLength={5}
                      onChange={setExtension}
                      layout={{ width: 80 }}
                    />
                    <Bouton size="sm" label="Enregistrer" onPress={() => void saveExtension()} />
                  </span>
                ) : (
                  <span className={layout.inline}>
                    {row.extension ?? (row.role === 'CREDITOR' ? '—' : 'Standard seul')}
                    {data.canEditExtension && row.status === 'ACTIVE' && (
                      <Bouton
                        variant="link"
                        size="xs"
                        label="Modifier"
                        ariaLabel={`Modifier le poste de ${personName(row.firstName, row.lastName)}`}
                        onPress={() => {
                          setEditing(row);
                          setExtension(row.extension ?? '');
                        }}
                      />
                    )}
                  </span>
                ),
            },
            {
              key: '2fa',
              label: 'Double authentification',
              render: (row) => (
                <Badge
                  label={row.twoFactor ? 'Activée' : row.role === 'DEVELOPER' ? 'Obligatoire' : 'Non activée'}
                  tone={row.twoFactor ? 'success' : row.role === 'DEVELOPER' ? 'danger' : 'neutral'}
                />
              ),
            },
            { key: 'status', label: 'État', render: (row) => <Badge label={STATUS[row.status][0]} tone={STATUS[row.status][1]} /> },
            {
              key: 'open',
              label: 'Détail',
              render: (row) => (
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Gérer"
                  ariaLabel={`Gérer : ${personName(row.firstName, row.lastName)}`}
                  expanded={row.id === openId}
                  onPress={() => setOpenId(row.id === openId ? null : row.id)}
                />
              ),
            },
            {
              key: 'actions',
              label: 'Actions',
              render: (row) =>
                removable(row) ? (
                  <span className={layout.inline}>
                    {row.status === 'ACTIVE' && (
                      <Bouton
                        variant="danger-outline"
                        size="sm"
                        label="Désactiver"
                        ariaLabel={`Désactiver ${personName(row.firstName, row.lastName)}`}
                        onPress={() => disable(row)}
                      />
                    )}
                    <Bouton
                      variant="danger-outline"
                      size="sm"
                      label="Supprimer"
                      ariaLabel={`Supprimer le compte de ${personName(row.firstName, row.lastName)}`}
                      onPress={() => remove(row)}
                    />
                  </span>
                ) : data.canInvite && row.status === 'INVITED' ? (
                  <span className={layout.inline}>
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Lien à remettre"
                      ariaLabel={`Lien à remettre : ${personName(row.firstName, row.lastName)}`}
                      onPress={() => handOver(row)}
                    />
                    <Bouton
                      variant="danger-outline"
                      size="sm"
                      label="Supprimer"
                      ariaLabel={`Supprimer l’invitation de ${personName(row.firstName, row.lastName)}`}
                      onPress={() => cancelInvite(row)}
                    />
                  </span>
                ) : (
                  <span className={layout.hint}>{row.lastSeen}</span>
                ),
            },
          ]}
        />
      </Carte>
      {open && (
        <MemberDetail key={`${open.id}-${open.role}`} item={open} canManage={data.canDisable} canSupport={data.canSupport} onClose={() => setOpenId(null)} />
      )}
    </>
  );
  if (!children) return content;
  return children({
    actions: data.canInvite ? [{ label: inviting ? 'Fermer' : 'Créer un compte', primary: true, kbd: 'N', onPress: () => setInviting(!inviting) }] : [],
    toolbar,
    figures: { label: 'Synthèse des comptes', stats: figures.map(({ opens: _, ...figure }) => figure) },
    content,
  });
}

function InviteForm({ creditors, onDone }: { creditors: { id: string; name: string }[]; onDone: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('CLAIMS_OFFICER');
  const [creditorId, setCreditorId] = useState('');
  const partner = role === 'CREDITOR';
  const [taken, setTaken] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [touched, setTouched] = useState(false);
  // A shared or technical address (recouvrement@, dpo@…) is never the account of a person: said here, as the API refuses it.
  const reserved = !partner && isReservedAddress(email.trim().split('@')[0] ?? '');
  const goodEmail = partner ? /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim()) : /^[^\s@]+@legarec\.fr$/i.test(email.trim()) && !reserved;
  // Said once the field is left, rather than a button greyed without a word.
  const emailError =
    touched && email.trim() && !goodEmail
      ? partner
        ? 'Adresse e-mail invalide (nom@entreprise.fr).'
        : reserved
          ? 'Adresse partagée réservée : choisissez une adresse nominative (initiales@legarec.fr).'
          : 'Adresse @legarec.fr attendue (initiales@legarec.fr).'
      : undefined;
  const valid = firstName.trim() && lastName.trim() && goodEmail && (!partner || creditorId);
  const submit = () =>
    confirm({
      title: 'Envoyer cette invitation ?',
      body: partner
        ? 'La personne reçoit un lien valable 72 heures pour choisir son mot de passe.'
        : 'La personne reçoit, dès que sa boîte est créée, un lien valable 72 heures pour choisir son mot de passe.',
      confirmLabel: 'Envoyer l’invitation',
      details: [
        { k: 'Nom', v: personName(firstName, lastName) },
        { k: 'Adresse', v: emailText(email) },
        { k: 'Rôle', v: ROLE_LABELS[role] },
        ...(partner
          ? [{ k: 'Créancier', v: companyName(creditors.find((item) => item.id === creditorId)?.name) }]
          : [{ k: 'Boîte e-mail', v: 'Demandée au Développeur' }]),
      ],
      onConfirm: async () => {
        setTaken(null);
        setDuplicate(false);
        try {
          await change('/members', { body: { firstName, lastName, email, role, creditorId: partner ? creditorId : undefined } });
          toast({ message: partner ? 'Invitation envoyée.' : 'Compte créé : l’invitation part dès que la boîte existe.' });
          onDone();
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            const holder = (error.body as { holder?: string }).holder;
            if (holder) setTaken(holder);
            else setDuplicate(true);
          }
          throw error;
        }
      },
    });
  return (
    <div className={layout.stack} style={{ padding: 'var(--sp-4) var(--sp-5)', borderBottom: '1px solid var(--border)' }}>
      <div className={layout.form}>
        <Champ label="Prénom" required value={firstName} onChange={setFirstName} />
        <Champ label="Nom" required value={lastName} onChange={setLastName} />
        <ChampEmail
          label={partner ? 'Adresse e-mail' : 'Adresse professionnelle'}
          // A colleague's own box is not open yet when it is typed: only the address of a creditor is looked at.
          check={partner ? checkEmail : undefined}
          detailed
          required
          value={email}
          placeholder={partner ? 'nom@entreprise.fr' : 'initiales@legarec.fr'}
          help={
            partner
              ? 'Adresse de l’interlocuteur chez le créancier.'
              : 'Adresse @legarec.fr. Initiales en double : ajoutez la deuxième lettre du nom (cla@). La boîte est demandée au Développeur.'
          }
          error={emailError}
          onBlur={() => setTouched(true)}
          onChange={setEmail}
        />
        <Champ
          label="Rôle"
          type="select"
          value={role}
          // No creditor account without access to the creditors: the Developer, with their administrative delegation.
          options={[...STAFF, ...(creditors.length > 0 ? (['CREDITOR'] as const) : [])].map((value) => ({ value, label: ROLE_LABELS[value] }))}
          onChange={(value) => setRole(roleSchema.parse(value))}
        />
        {partner && (
          <ChampChoix
            label="Créancier"
            required
            value={creditorId}
            options={creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))}
            onChange={setCreditorId}
          />
        )}
      </div>
      {duplicate && <Alerte tone="danger" text="Cette adresse est déjà utilisée par un compte." />}
      {taken && (
        <Alerte tone="danger" text={`Le rôle ${ROLE_LABELS[role]} est unique et déjà attribué à ${fullName(taken)}. Retirez-le d’abord à son titulaire.`} />
      )}
      <div className={layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onDone} />
        <Bouton label="Envoyer l’invitation" disabled={!valid} onPress={submit} />
      </div>
    </div>
  );
}
