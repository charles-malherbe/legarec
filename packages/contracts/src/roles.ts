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
 * the manager. Both holders get the same administrative delegation (question 275, 07/12/2026): the team, the settings of
 * the firm, the templates, the interest rates, the creditors, the billing and the GDPR. The Developer reads and handles
 * with it the cases of the manager's scope, never those of a Director (question 410, 11/12/2026); without it, no case.
 */
export const delegation = z.enum(['TECHNICAL', 'ADMINISTRATIVE']);
export type Delegation = z.infer<typeof delegation>;

/** The roles that may receive each delegation of the Director. */
/**
 * The roles that may receive each delegation of the Director. Since 19/12/2026 (« développeur > directeur », option
 * « Tous les droits »), the Developer has every right of the Director in his own name: no delegation is his any more, and
 * the technical one has no holder left.
 */
export const DELEGATE_ROLES: Record<Delegation, readonly Role[]> = { TECHNICAL: [], ADMINISTRATIVE: ['COLLECTION_MANAGER'] };
/**
 * Has the rights of the Director (19/12/2026): the Director, and the Developer above him. Only acting on a case differs:
 * the Director acts on his own cases, the Developer on those held by nobody, by the manager or by an officer.
 */
export const directs = (role: Role | string | null | undefined): boolean => role === 'DIRECTOR' || role === 'DEVELOPER';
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
  /** « Identifiant » of the sign-in, « prénom.nom » (19/12/2026). */
  login: z.string().nullable(),
  role,
  activeDelegations: z.array(delegation),
  directorName: z.string(),
  twoFactorEnabled: z.boolean(),
  extension: z.string().nullable(),
  preferences,
  /** A code of the lock screen is chosen: thirty minutes without activity lock the espace instead of signing out (12/12/2026). */
  unlockCode: z.boolean().optional(),
});
export type Session = z.infer<typeof session>;

type Actor = Pick<Session, 'role' | 'activeDelegations' | 'userId'>;

/** Holds this delegation, whatever it opens to their role. */
export function holdsDelegation(actor: Actor, kind: Delegation): boolean {
  return DELEGATE_ROLES[kind].includes(actor.role) && actor.activeDelegations.includes(kind);
}

/** Holds this delegation whole: since question 275 (07/12/2026), the administrative one of the Developer is that of the manager. */
export function hasDelegation(actor: Actor, kind: Delegation): boolean {
  return holdsDelegation(actor, kind);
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
    // Every case, as the Director (19/12/2026).
    case 'DEVELOPER':
      return true;
    default:
      return false;
  }
}

export function canActOnCase(actor: Actor, item: { officerId: string | null; officerRole: Role | null }): boolean {
  if (actor.role === 'DIRECTOR') return item.officerId === actor.userId;
  // The Developer acts in his own name on the cases held by nobody, by the manager or by an officer (19/12/2026).
  if (actor.role === 'DEVELOPER') return item.officerRole !== 'DIRECTOR' && item.officerRole !== 'DEVELOPER';
  return canReadCase(actor, item);
}

/**
 * What the Responsable du recouvrement does beyond the cases one acts on (« Confirmer l'adresse », « Modifier le débiteur »,
 * « Lever le STOP », the grouped sendings, the uncertain sendings, the recordings and transcriptions of the calls): the
 * Developer too, under the administrative delegation, for the Director (question 410, 11/12/2026), on the cases he acts on.
 */
export function handlesAsManager(actor: Actor): boolean {
  return actor.role === 'COLLECTION_MANAGER' || actor.role === 'DEVELOPER';
}

export function canAccessTechnicalSettings(actor: Pick<Session, 'role'>): boolean {
  return actor.role === 'DEVELOPER' || actor.role === 'DIRECTOR';
}

/** The Director, or the holder of the administrative delegation, for what reads no case: the team, the firm, the templates, the interest rates. */
export function administersOffice(actor: Actor): boolean {
  return directs(actor.role) || holdsDelegation(actor, 'ADMINISTRATIVE');
}

/**
 * « Rapport rédigé au créancier » (question 431, 11/12/2026): the Director, and the Responsable du recouvrement under the
 * administrative delegation; never the Developer, whatever his delegation.
 */
export function writesCreditorReports(actor: Actor): boolean {
  return directs(actor.role) || (actor.role === 'COLLECTION_MANAGER' && holdsDelegation(actor, 'ADMINISTRATIVE'));
}

export function canAccessBilling(actor: Actor): boolean {
  return directs(actor.role) || hasDelegation(actor, 'ADMINISTRATIVE');
}
