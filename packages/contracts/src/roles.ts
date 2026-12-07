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

/** Roles held by a single person; the API refuses a second holder. Several Directors and Developers since 07/12/2026. */
export const UNIQUE_ROLES: readonly Role[] = ['COLLECTION_MANAGER'];

/**
 * The two delegations of the Director (04/12/2026): technical, to the Developer; administrative, to the Developer and to
 * the manager. The administrative delegation of the Developer stops at what reads no case (`administersOffice`): the
 * team, the settings of the firm, the validation of the templates, the interest rates; never a case, a creditor, the
 * billing or the GDPR (« Développeur : aucun dossier »).
 */
export const delegation = z.enum(['TECHNICAL', 'ADMINISTRATIVE']);
export type Delegation = z.infer<typeof delegation>;

/** The roles that may receive each delegation of the Director. */
export const DELEGATE_ROLES: Record<Delegation, readonly Role[]> = { TECHNICAL: ['DEVELOPER'], ADMINISTRATIVE: ['DEVELOPER', 'COLLECTION_MANAGER'] };
/** How each delegation is named on the screens and in the e-mails. */
export const DELEGATION_LABELS: Record<Delegation, string> = { TECHNICAL: 'technique', ADMINISTRATIVE: 'administrative' };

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

/** Holds this delegation, whatever it opens to their role. */
export function holdsDelegation(actor: Actor, kind: Delegation): boolean {
  return DELEGATE_ROLES[kind].includes(actor.role) && actor.activeDelegations.includes(kind);
}

/** Holds this delegation whole: the administrative one is the manager's only, that of the Developer reads no case. */
export function hasDelegation(actor: Actor, kind: Delegation): boolean {
  return holdsDelegation(actor, kind) && (kind === 'TECHNICAL' || actor.role === 'COLLECTION_MANAGER');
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

/** The Director, or the holder of the administrative delegation, for what reads no case: the team, the firm, the templates, the interest rates. */
export function administersOffice(actor: Actor): boolean {
  return actor.role === 'DIRECTOR' || holdsDelegation(actor, 'ADMINISTRATIVE');
}

export function canAccessBilling(actor: Actor): boolean {
  return actor.role === 'DIRECTOR' || hasDelegation(actor, 'ADMINISTRATIVE');
}
