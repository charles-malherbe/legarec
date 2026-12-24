import { canAccessBilling, canEnrich, hasDelegation, type Session } from '@legarec/contracts';
import { matches } from './text';

/** The pages that steer the firm, and who opens each (access.ts of the web portal): the API stays the real control. */
export function canOpen(path: string, user: Session): boolean {
  if (path === '/facturation' || path === '/tresorerie') return canAccessBilling(user);
  if (path === '/enrichissement') return canEnrich(user);
  if (path === '/equipe') return user.role !== 'CLAIMS_OFFICER';
  return true;
}
/** Found by their name in the search, as on the web portal: « Enrichissement » and « Équipe » are in no menu. */
const SCREENS = [
  ['/facturation', 'Facturation'],
  ['/tresorerie', 'Trésorerie'],
  ['/enrichissement', 'Enrichissement'],
  ['/equipe', 'Équipe'],
  ['/rapports', 'Rapports'],
] as const;
export const screensFor = (user: Session, typed: string) =>
  typed.trim().length < 2 ? [] : SCREENS.flatMap(([path, label]) => (canOpen(path, user) && matches(typed, label) ? [{ path, label }] : []));

/** Who holds the administrative delegation acts here for the Director (delegationFor of the web portal). */
export const actsUnderDelegation = (user: Session) => hasDelegation(user, 'ADMINISTRATIVE');
