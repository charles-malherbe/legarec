import {
  CREDITOR_RIGHTS,
  DELEGATE_ROLES,
  DELEGATION_RULES,
  DELEGATION_SCOPES,
  delegationsData,
  fullName,
  holdsDelegation,
  membersData,
  PERMISSION_GROUPS,
  PERMISSION_LEGEND,
  PERMISSION_ROLES,
  PERMISSIONS_DESCRIPTION,
  ROLE_CASES,
  ROLE_LABELS,
  ROLE_MISSIONS,
  roleHolders,
  type Delegation,
  type PermissionAccess,
  type Role,
  type Session,
} from '@legarec/contracts';
import { Badge, Carte, Droit, Icone, Legende, Matrice, Statut, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { z } from 'zod';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import css from './Roles.module.css';

/** The order of the mockup (Développeur, Directeur, Responsable, Gestionnaire), then the creditor, in its own space. */
const ROLES: readonly Role[] = [...PERMISSION_ROLES, 'CREDITOR'];
const ICONS: Record<Role, IconName> = { DEVELOPER: 'code', DIRECTOR: 'shield', COLLECTION_MANAGER: 'users', CLAIMS_OFFICER: 'user', CREDITOR: 'building' };
const KINDS: readonly Delegation[] = ['TECHNICAL', 'ADMINISTRATIVE'];
const LEGEND_ORDER: readonly PermissionAccess[] = ['yes', 'limited', 'delegated', 'no'];
/** The holders of a delegation in the order its sentence names them: « Au Responsable du recouvrement et au Développeur ». */
const HOLDERS: readonly Role[] = ['COLLECTION_MANAGER', 'DEVELOPER'];
/** Who reads the accounts of the firm (`GET /members`): the creditors' only for the Director and the Responsable. */
const SEES_MEMBERS: readonly Role[] = ['DIRECTOR', 'COLLECTION_MANAGER', 'DEVELOPER'];

const active = (count: number) => (count === 0 ? 'aucun actif' : count === 1 ? '1 actif' : `${count} actifs`);

/**
 * Paramètres › Rôles et permissions (13/12/2026): the roles and how many hold each, the delegations of the Director and
 * where they stand, who may do what, grouped by theme, and what the creditor sees. The API decides every right: this
 * page only says them, as the API enforces them (packages/contracts/src/permissions.ts).
 */
export function RolesSection() {
  const user = useCurrentUser();
  const members = useApi(membersData, '/members', { enabled: SEES_MEMBERS.includes(user.role) }).data;
  const counts = members ? countByRole(members, user.role) : null;
  return (
    <div className={layout.stack}>
      <Overview user={user} counts={counts} />
      <Delegations user={user} />
      <Permissions user={user} />
      <Creditor count={counts?.CREDITOR} />
    </div>
  );
}

/** Active accounts of each role; none for the creditors when the reader does not see their accounts (the Developer). */
function countByRole(data: z.infer<typeof membersData>, reader: Role): Partial<Record<Role, number>> {
  const counts: Partial<Record<Role, number>> = {};
  for (const role of ROLES) {
    if (role === 'CREDITOR' && reader === 'DEVELOPER') continue;
    counts[role] = data.members.filter((item) => item.role === role && item.status === 'ACTIVE').length;
  }
  return counts;
}

function Overview({ user, counts }: { user: Session; counts: Partial<Record<Role, number>> | null }) {
  return (
    <Carte
      title="Les rôles"
      description="Quatre rôles dans l’espace des collaborateurs ; le créancier a le sien."
      actionLabel={counts ? 'Comptes utilisateurs' : undefined}
      actionHref="/parametres/users"
      actionVariant="link"
    >
      <div className={css.overview}>
        <ul className={css.roles}>
          {ROLES.map((role) => {
            const count = counts?.[role];
            return (
              <li key={role} className={css.role} data-current={role === user.role || undefined} data-creditor={role === 'CREDITOR' || undefined}>
                <span aria-hidden className={css.icon}>
                  <Icone icon={ICONS[role]} size={18} />
                </span>
                <div className={css.roleText}>
                  <div className={css.roleHead}>
                    <h3>{ROLE_LABELS[role]}</h3>
                    {role === user.role && <Badge label="Votre rôle" tone="marine" />}
                  </div>
                  <p>{ROLE_MISSIONS[role]}</p>
                  <p>
                    <span className={css.term}>Dossiers :</span> {ROLE_CASES[role]}
                  </p>
                  <p className={css.count}>
                    {roleHolders(role)}
                    {count !== undefined && ` · ${active(count)}`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Carte>
  );
}

function Delegations({ user }: { user: Session }) {
  const director = user.role === 'DIRECTOR';
  const data = useApi(delegationsData, '/delegations', { enabled: director }).data;
  /** Where a delegation stands for a role that may receive it: told to the Directors only (`GET /delegations`). */
  const given = (kind: Delegation, role: Role) =>
    role === 'DEVELOPER' ? (kind === 'TECHNICAL' ? data?.developer.technical : data?.developer.administrative) : data?.manager.administrative;
  /** What the reader may know of a delegation: each holder's for a Director, their own for a delegate, nothing for the others. */
  const states = (kind: Delegation): { key: string; label: string; on: boolean }[] => {
    if (director)
      return HOLDERS.filter((role) => DELEGATE_ROLES[kind].includes(role)).flatMap((role) => {
        const on = given(kind, role);
        return on === undefined ? [] : [{ key: role, label: `${ROLE_LABELS[role]} : ${on ? 'active' : 'retirée'}`, on }];
      });
    if (!DELEGATE_ROLES[kind].includes(user.role)) return [];
    const on = holdsDelegation(user, kind);
    const by = on && user.directorName ? `, donnée par ${fullName(user.directorName)}` : '';
    return [{ key: user.role, label: on ? `Active pour vous${by}` : 'Retirée pour vous', on }];
  };
  return (
    <Carte
      title="Délégations du Directeur"
      description="Deux délégations seulement. Le délégué agit pour le compte du Directeur, qui garde tous ses droits."
      actionLabel={director ? 'Gérer les délégations' : undefined}
      actionHref="/compte?onglet=profil"
      actionVariant="link"
    >
      <div className={`${layout.stack} ${css.split}`}>
        <div className={css.delegations}>
          {KINDS.map((kind) => {
            const scope = DELEGATION_SCOPES[kind];
            const shown = states(kind);
            return (
              <section key={kind} aria-labelledby={`delegation-${kind}`} className={css.delegation}>
                <div className={css.roleHead}>
                  <span aria-hidden className={css.key}>
                    <Icone icon="key" size={16} />
                  </span>
                  <h3 id={`delegation-${kind}`}>{scope.title}</h3>
                </div>
                <p className={css.to}>{scope.to}</p>
                <p>{scope.text}</p>
                {scope.byRole.map((item) => (
                  <p key={item.role}>
                    <span className={css.term}>{ROLE_LABELS[item.role]} :</span> {item.text}
                  </p>
                ))}
                {shown.length > 0 && (
                  <ul aria-label={`État de la délégation ${scope.title.toLowerCase()}`} className={css.states}>
                    {shown.map((item) => (
                      <li key={item.key}>
                        <Statut label={item.label} tone={item.on ? 'success' : 'neutral'} strong={item.on} wrap />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
        <ul className={css.rules}>
          {DELEGATION_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>
    </Carte>
  );
}

function Permissions({ user }: { user: Session }) {
  const mine = PERMISSION_ROLES.find((role) => role === user.role);
  return (
    <Carte title="Qui peut faire quoi" description={PERMISSIONS_DESCRIPTION} padding="none">
      <div className={css.legend}>
        <Legende
          title="Comment lire le tableau"
          items={LEGEND_ORDER.map((access) => {
            const { term, text } = PERMISSION_LEGEND[access];
            return { term, text, mark: <Droit access={access} label={term} /> };
          })}
        />
      </div>
      <Matrice
        caption="Rôles et permissions"
        hideCaption
        rowHeader="Action"
        highlight={mine}
        columns={PERMISSION_ROLES.map((role) => ({ key: role, label: ROLE_LABELS[role], note: role === mine ? 'Votre rôle' : undefined }))}
        groups={PERMISSION_GROUPS.map((group) => ({
          key: group.id,
          title: group.title,
          rows: group.rows.map((row) => ({
            key: row.action,
            label: row.action,
            detail: row.detail,
            cells: Object.fromEntries(
              PERMISSION_ROLES.map((role) => {
                const right = row.rights[role];
                return [role, <Droit key={role} access={right.access} label={right.text} detail={right.detail} />];
              }),
            ),
          })),
        }))}
      />
    </Carte>
  );
}

function Creditor({ count }: { count: number | undefined }) {
  return (
    <Carte title="Le créancier, dans son espace" description="partenaires.legarec.fr : un espace à part, hors de celui des collaborateurs.">
      <div className={layout.stack}>
        <ul className={css.rights}>
          {CREDITOR_RIGHTS.map((right) => (
            <li key={right}>
              <span aria-hidden className={css.check}>
                <Icone icon="check" size={14} stroke={2.5} />
              </span>
              <span>{right}</span>
            </li>
          ))}
        </ul>
        {count !== undefined && <p className={layout.muted}>Comptes de créanciers actifs : {count}.</p>}
      </div>
    </Carte>
  );
}
