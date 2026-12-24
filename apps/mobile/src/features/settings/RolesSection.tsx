import {
  CREDITOR_RIGHTS,
  DELEGATE_ROLES,
  DELEGATION_RULES,
  DELEGATION_SCOPES,
  delegationsData,
  directs,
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
  type PermissionAccess,
  type PermissionRole,
  type Role,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import type { Color } from '../../ui/colors';
import type { IconName } from '../../ui/icons';
import { Badge, Button, Card, Chips, css, Icon, Txt } from '../../ui/kit';
import { BlockView } from '../help/Blocks';

const ROLES: readonly Role[] = [...PERMISSION_ROLES, 'CREDITOR'];
const ICONS: Record<Role, IconName> = { DEVELOPER: 'plug', DIRECTOR: 'shield', COLLECTION_MANAGER: 'users', CLAIMS_OFFICER: 'user', CREDITOR: 'building' };
/** Who reads the accounts of the firm (`GET /members`). */
const SEES_MEMBERS: readonly Role[] = ['DIRECTOR', 'COLLECTION_MANAGER', 'DEVELOPER'];
const RIGHTS: Record<PermissionAccess, { icon: IconName; color: Color }> = {
  yes: { icon: 'check', color: 'success-fg' },
  limited: { icon: 'minus', color: 'warning-fg' },
  delegated: { icon: 'key', color: 'info-fg' },
  no: { icon: 'close', color: 'text-3' },
};
const active = (count: number) => (count === 0 ? 'aucun actif' : count === 1 ? '1 actif' : `${count} actifs`);

/** Paramètres › Rôles et permissions (13/12/2026): what the API decides, said as it enforces it (permissions.ts). */
export function RolesSection() {
  const user = useUser();
  const members = useApi(membersData, '/members', { enabled: SEES_MEMBERS.includes(user.role) }).data?.members;
  const countOf = (role: Role) => members?.filter((item) => item.role === role && item.status === 'ACTIVE').length;
  const creditors = countOf('CREDITOR');
  return (
    <>
      <Card title="Les rôles">
        <Txt kind="small">Quatre rôles dans l’espace des collaborateurs ; le créancier a le sien.</Txt>
        {ROLES.map((role) => {
          const count = countOf(role);
          return (
            <View key={role} style={{ flexDirection: 'row', gap: 12 }}>
              <Icon name={ICONS[role]} />
              <View style={[css.grow, { gap: 4 }]}>
                <Txt kind="strong" heading>
                  {ROLE_LABELS[role]}
                </Txt>
                {role === user.role && <Badge label="Votre rôle" tone="marine" />}
                <Txt>{ROLE_MISSIONS[role]}</Txt>
                <Txt kind="small">Dossiers : {ROLE_CASES[role]}</Txt>
                <Txt kind="small">{`${roleHolders(role)}${count === undefined ? '' : ` · ${active(count)}`}`}</Txt>
              </View>
            </View>
          );
        })}
        {members && <Button look="link" icon="users" label="Comptes utilisateurs" onPress={() => open('/equipe')} />}
      </Card>
      <Delegation />
      <Permissions />
      <Card title="Le créancier, dans son espace">
        <Txt kind="small">partenaires.legarec.fr : un espace à part, hors de celui des collaborateurs.</Txt>
        {CREDITOR_RIGHTS.map((right) => (
          <View key={right} style={{ flexDirection: 'row', gap: 8 }}>
            <Icon name="check" size={18} color="success-fg" />
            <Txt style={css.grow}>{right}</Txt>
          </View>
        ))}
        {creditors !== undefined && <Txt color="text-2">{`Comptes de créanciers actifs : ${creditors}.`}</Txt>}
      </Card>
    </>
  );
}

/** The administrative delegation alone has a holder since 19/12/2026: the Developer has the rights of the Director. */
function Delegation() {
  const user = useUser();
  const director = directs(user.role);
  const given = useApi(delegationsData, '/delegations', { enabled: director }).data?.manager.administrative;
  const scope = DELEGATION_SCOPES.ADMINISTRATIVE;
  /** What the reader may know of it: the manager's for a Director or a Developer, their own for the delegate, nothing for the others. */
  const state = () => {
    if (director) return given === undefined ? null : { on: given, label: `${ROLE_LABELS.COLLECTION_MANAGER} : ${given ? 'active' : 'retirée'}` };
    if (!DELEGATE_ROLES.ADMINISTRATIVE.includes(user.role)) return null;
    const on = holdsDelegation(user, 'ADMINISTRATIVE');
    return { on, label: on ? `Active pour vous${user.directorName ? `, donnée par ${fullName(user.directorName)}` : ''}` : 'Retirée pour vous' };
  };
  const shown = state();
  return (
    <Card title="Délégations du Directeur">
      <Txt kind="small">
        Une seule délégation, au Responsable du recouvrement : il agit pour le compte du Directeur, qui garde tous ses droits. Le Développeur a les droits du
        Directeur par son rôle.
      </Txt>
      <Txt kind="strong" heading>
        {scope.title}
      </Txt>
      <Txt kind="small">{scope.to}</Txt>
      <Txt>{scope.text}</Txt>
      {scope.byRole.map((item) => (
        <Txt key={item.role}>{`${ROLE_LABELS[item.role]} : ${item.text}`}</Txt>
      ))}
      {shown && (
        <Txt kind="strong" color={shown.on ? 'success-fg' : 'text-2'}>
          {shown.label}
        </Txt>
      )}
      <BlockView block={{ kind: 'list', items: [...DELEGATION_RULES] }} />
      {director && <Button look="secondary" icon="key" label="Gérer les délégations" onPress={() => open('/compte?onglet=profil')} />}
    </Card>
  );
}

/** « Qui peut faire quoi »: the table of the web portal, one role at a time, the reader's own first. */
function Permissions() {
  const user = useUser();
  const [role, setRole] = useState<PermissionRole>(PERMISSION_ROLES.find((item) => item === user.role) ?? 'CLAIMS_OFFICER');
  return (
    <Card title="Qui peut faire quoi">
      <Txt kind="small">{PERMISSIONS_DESCRIPTION}</Txt>
      <View style={{ marginHorizontal: -16 }}>
        <Chips<PermissionRole>
          label="Rôle"
          value={role}
          onChange={setRole}
          choices={PERMISSION_ROLES.map((item) => ({ value: item, label: item === user.role ? `${ROLE_LABELS[item]} (votre rôle)` : ROLE_LABELS[item] }))}
        />
      </View>
      {(Object.keys(RIGHTS) as PermissionAccess[]).map((access) => (
        <View key={access} style={{ flexDirection: 'row', gap: 8 }}>
          <Icon name={RIGHTS[access].icon} size={18} color={RIGHTS[access].color} />
          <Txt kind="small" style={css.grow}>{`${PERMISSION_LEGEND[access].term} : ${PERMISSION_LEGEND[access].text}`}</Txt>
        </View>
      ))}
      {PERMISSION_GROUPS.map((group) => (
        <View key={group.id} style={{ gap: 10, paddingTop: 8 }}>
          <Txt kind="heading">{group.title}</Txt>
          {group.rows.map((row) => {
            const right = row.rights[role];
            return (
              <View key={row.action} accessible style={{ flexDirection: 'row', gap: 10 }}>
                <Icon name={RIGHTS[right.access].icon} size={18} color={RIGHTS[right.access].color} />
                <View style={css.grow}>
                  <Txt kind="strong">{row.action}</Txt>
                  {!!row.detail && <Txt kind="small">{row.detail}</Txt>}
                  <Txt kind="small" color="text-2">
                    {right.detail ? `${right.text} (${right.detail})` : right.text}
                  </Txt>
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </Card>
  );
}
