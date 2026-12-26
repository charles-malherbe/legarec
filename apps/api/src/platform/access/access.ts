import { hasDelegation, holdsDelegation, type Delegation, type Role, type ServiceScope } from '@legarec/contracts';
import { SetMetadata } from '@nestjs/common';
import type { Actor } from '../database/actor';
import type { Portal } from '../http/origin';

export { PREFIX, type Portal } from '../http/origin';

export type StaffRole = Exclude<Role, 'CREDITOR'>;

export type AccessRule =
  | {
      portal: 'staff';
      anonymous?: boolean;
      roles?: readonly StaffRole[];
      delegations?: readonly Delegation[];
      office?: boolean;
      /** Answered while the session is locked; every other route answers 423. */
      whileLocked?: boolean;
    }
  | { portal: 'partner' | 'debtor'; anonymous?: boolean }
  | { portal: 'public' | 'hook' | 'health' | 'docs' | 'open' }
  | { portal: 'service'; scope: string };

export const ACCESS = Symbol('legarec:access');
const rule = (value: AccessRule) => SetMetadata(ACCESS, value);

/** A route without one of these decorators stops the API from starting. */
export const Staff = (...roles: StaffRole[]) => rule({ portal: 'staff', roles });
/** Allowed to these roles, and to the holder of one of these delegations of the Director, who then acts on their behalf. */
export const StaffOrDelegate = (delegation: Delegation | readonly Delegation[], ...roles: StaffRole[]) =>
  rule({ portal: 'staff', roles, delegations: typeof delegation === 'string' ? [delegation] : delegation });
/**
 * The same, for what reads no case (the team, the settings of the firm, the templates, the interest rates). Since
 * question 275 (07/12/2026), the administrative delegation of the Developer is whole too: both rules open the same.
 */
export const StaffOrOfficeDelegate = (delegations: readonly Delegation[], ...roles: StaffRole[]) => rule({ portal: 'staff', roles, delegations, office: true });
/**
 * Acts on cases: the roles that hold them, and the Developer under the administrative delegation, on the cases he reads for
 * the Director (question 410, 11/12/2026); PostgreSQL (`app.can_act_on_case`) says which.
 */
export const ActsOnCases = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
/**
 * What the Responsable du recouvrement does on the cases beyond acting on them (« Modifier le débiteur », « Confirmer
 * l'adresse », « Envois incertains », « Écouter » and « Lire la transcription » of a call): the Director on theirs, the
 * Responsable, and the Developer under the administrative delegation, for the Director, on the cases he reads for them
 * (question 410, 11/12/2026); PostgreSQL says which.
 */
export const ActsAsManager = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR', 'COLLECTION_MANAGER');
/** The Responsable du recouvrement, or the Developer acting for the Director as them (question 410): the grouped letters, for one. */
export const handlesAsManager = (actor: Actor) => actor.kind === 'staff' && (actor.role === 'COLLECTION_MANAGER' || actor.role === 'DEVELOPER');
/** Any signed-in collaborator. */
export const AnyStaff = () => rule({ portal: 'staff' });
/** Any signed-in collaborator, even behind the lock screen: who is there, and nothing else. */
export const StaffEvenLocked = () => rule({ portal: 'staff', whileLocked: true });
export const Partner = () => rule({ portal: 'partner' });
export const Debtor = () => rule({ portal: 'debtor' });
/** Before signing in: login, forgotten password, invitation. */
export const Anonymous = (portal: 'staff' | 'partner' | 'debtor') => rule({ portal, anonymous: true });
export const Public = () => rule({ portal: 'public' });
export const Hook = () => rule({ portal: 'hook' });
/** n8n, with a token of a service account holding this scope of the closed list (lot X). */
export const ServiceAccount = (scope: ServiceScope) => rule({ portal: 'service', scope });
export const Health = () => rule({ portal: 'health' });
/** A tool of the firm, with an API key (26/12/2026): read only, with the rights of whoever made the key. */
export const Open = () => rule({ portal: 'open' });
/** The documentation of the `/open` routes, for anyone. */
export const Docs = () => rule({ portal: 'docs' });

/** Finds out who is calling, from the cookie of the portal. */
export interface ActorResolver {
  resolve(portal: Portal, request: { headers: Record<string, unknown> }, access?: AccessRule): Promise<Actor | null>;
}
export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');

/** Nobody has to be signed in. */
export const isOpen = (access: AccessRule) =>
  access.portal === 'public' ||
  access.portal === 'hook' ||
  access.portal === 'health' ||
  access.portal === 'docs' ||
  ('anonymous' in access && access.anonymous === true);

const KIND: Partial<Record<Portal, Actor['kind']>> = { staff: 'staff', partner: 'partner', debtor: 'debtor', service: 'service', open: 'staff' };

/** Actor allowed by a rule: `null` when the caller must sign in, `false` when they may not. */
export function allow(access: AccessRule, actor: Actor | null): Actor | null | false {
  if (access.portal === 'public' || access.portal === 'health' || access.portal === 'docs') return { kind: 'public' };
  if (access.portal === 'hook') return { kind: 'hook' };
  if ('anonymous' in access && access.anonymous) return { kind: 'anonymous' };
  if (!actor) return null;
  if (actor.kind !== KIND[access.portal]) return false;
  if (access.portal === 'service') return actor.kind === 'service' && actor.scopes.includes(access.scope) ? actor : false;
  // An API key opens the `/open` routes, and nothing else opens them; it opens no other route (26/12/2026).
  if (access.portal === 'open') return actor.kind === 'staff' && actor.apiKey ? actor : false;
  if (actor.kind === 'staff' && actor.apiKey) return false;
  if (access.portal !== 'staff' || actor.kind !== 'staff') return actor;
  if (!access.roles || access.roles.includes(actor.role)) return actor;
  // The Developer has every right of the Director, in his own name (19/12/2026), and keeps what a delegation opened him.
  if (actor.role === 'DEVELOPER' && (access.roles.includes('DIRECTOR') || access.delegations?.length)) return actor;
  const holder = { role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId };
  const held = access.delegations?.find((kind) => (access.office ? holdsDelegation(holder, kind) : hasDelegation(holder, kind)));
  return held ? { ...actor, actingFor: held } : false;
}
