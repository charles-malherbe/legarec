import { z } from 'zod';
import { displaySettings, themeChoice } from './display';

export const role = z.enum(['DEVELOPER', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER', 'CREDITOR']);
export type Role = z.infer<typeof role>;

export const ROLE_LABELS: Record<Role, string> = {
  DEVELOPER: 'Développeur',
  DIRECTOR: 'Directeur',
  COLLECTION_MANAGER: 'Responsable du recouvrement',
  CLAIMS_OFFICER: 'Gestionnaire de créances',
  CREDITOR: 'Créancier',
};

/** Roles held by a single person; the API refuses a second holder. */
export const UNIQUE_ROLES: readonly Role[] = ['DEVELOPER', 'DIRECTOR', 'COLLECTION_MANAGER'];

/**
 * OFFICE: the administrative delegation without any case (03/12/2026), held by the Developer: the team, the settings of the
 * firm, the validation of the templates, the interest rates. Never a case, a creditor or money.
 */
export const delegation = z.enum(['TECHNICAL', 'ADMINISTRATIVE', 'OFFICE']);
export type Delegation = z.infer<typeof delegation>;

/** The only role that may receive each delegation of the Director. */
export const DELEGATE_ROLE: Record<Delegation, Role> = { TECHNICAL: 'DEVELOPER', ADMINISTRATIVE: 'COLLECTION_MANAGER', OFFICE: 'DEVELOPER' };
/** How each delegation is named on the screens and in the e-mails. */
export const DELEGATION_LABELS: Record<Delegation, string> = {
  TECHNICAL: 'technique',
  ADMINISTRATIVE: 'administrative',
  OFFICE: 'administrative, sans dossiers',
};

export const preferences = z.object({
  theme: themeChoice,
  density: z.enum(['comfortable', 'compact']),
  /** Read and written by the person alone (display.ts). */
  display: displaySettings,
  /** False until some were saved, here or from the sign-in page: the first sign-in then keeps those of the device. */
  displayChosen: z.boolean(),
  /** The menu of the espace reduced to its icons, and the groups closed in it, by their key (DECISIONS.md, 28/11/2026). */
  menuCollapsed: z.boolean(),
  menuClosedGroups: z.array(z.string().regex(/^[a-z]{1,16}$/u)).max(10),
});
export const session = z.object({
  userId: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.email(),
  role,
  activeDelegations: z.array(delegation),
  directorName: z.string(),
  twoFactorEnabled: z.boolean(),
  extension: z.string().nullable(),
  preferences,
});
export type Session = z.infer<typeof session>;

type Actor = Pick<Session, 'role' | 'activeDelegations' | 'userId'>;

export function hasDelegation(actor: Actor, kind: Delegation): boolean {
  return DELEGATE_ROLE[kind] === actor.role && actor.activeDelegations.includes(kind);
}

/** Case access rules. The API enforces them; the UI only mirrors them to hide actions. */
export function canReadCase(actor: Actor, item: { officerId: string | null; officerRole: Role | null }): boolean {
  switch (actor.role) {
    case 'DIRECTOR':
      return true;
    case 'COLLECTION_MANAGER':
      return item.officerId === null || item.officerId === actor.userId || item.officerRole === 'CLAIMS_OFFICER';
    case 'CLAIMS_OFFICER':
      return item.officerId === actor.userId;
    default:
      return false;
  }
}

export function canActOnCase(actor: Actor, item: { officerId: string | null; officerRole: Role | null }): boolean {
  if (actor.role === 'DIRECTOR') return item.officerId === actor.userId;
  return canReadCase(actor, item);
}

export function canAccessTechnicalSettings(actor: Pick<Session, 'role'>): boolean {
  return actor.role === 'DEVELOPER' || actor.role === 'DIRECTOR';
}

/** The Director, or a delegate for what reads no case: the team, the firm, the templates, the interest rates. */
export function administersOffice(actor: Actor): boolean {
  return actor.role === 'DIRECTOR' || hasDelegation(actor, 'ADMINISTRATIVE') || hasDelegation(actor, 'OFFICE');
}

export function canAccessBilling(actor: Actor): boolean {
  return actor.role === 'DIRECTOR' || hasDelegation(actor, 'ADMINISTRATIVE');
}
