import { canEnrich, canAccessBilling, canAccessTechnicalSettings, hasDelegation, holdsDelegation, type Session } from '@legarec/contracts';

/**
 * What the administrative delegation opens to the Developer, who reads and acts there for the Director (questions 275 and
 * 410): the creditors, and the cases with their reminders, plans, litigation, calls, messages and documents; never the
 * reports of the cases.
 */
const DEVELOPER_READS = ['/creanciers', '/debiteurs', '/relances', '/echeanciers', '/contentieux', '/appels', '/e-mails', '/sms', '/documents'];

/** Mirrors the API rules to show the refusal screen; the API is the real control. */
export function canOpen(path: string, user: Session): boolean {
  if (path.startsWith('/parametres/techniques')) return canAccessTechnicalSettings(user);
  if (path.startsWith('/facturation') || path.startsWith('/comptabilite')) return canAccessBilling(user);
  if (path.startsWith('/enrichissement')) return canEnrich(user);
  if (path.startsWith('/equipe')) return user.role !== 'CLAIMS_OFFICER';
  // The firm's own right of the Director and of the manager.
  if (path === '/debiteurs/nouveau' || /^\/creanciers\/(?:nouveau$|[^/]+\/modifier$)/u.test(path))
    return user.role === 'DIRECTOR' || user.role === 'COLLECTION_MANAGER';
  const caseRoutes = ['/creanciers', '/debiteurs', '/relances', '/echeanciers', '/contentieux', '/appels', '/e-mails', '/sms', '/documents', '/rapports'];
  if (user.role === 'DEVELOPER') {
    // Without the administrative delegation, no case at all; with it, the cases of the manager's reach (question 410).
    if (holdsDelegation(user, 'ADMINISTRATIVE') && DEVELOPER_READS.some((route) => path.startsWith(route))) return true;
    return !caseRoutes.some((route) => path.startsWith(route));
  }
  return true;
}

/**
 * Screens used under a delegation of the Director show the « Pour le compte du Directeur » banner. `search`: the query of
 * the address, for the section « Équipe » of « Rapports » (`?onglet=equipe`, 13/12/2026), which manages the team as
 * `/equipe` did.
 */
export function delegationFor(path: string, user: Session, search = ''): string | null {
  if (path.startsWith('/parametres/techniques')) return hasDelegation(user, 'TECHNICAL') ? 'technique' : null;
  const administrative = ['/facturation', '/comptabilite', '/parametres', '/equipe'];
  const teamSection = path === '/rapports' && ['equipe', 'collaborateurs'].includes(new URLSearchParams(search).get('onglet') ?? '');
  if ((teamSection || administrative.some((route) => path.startsWith(route))) && hasDelegation(user, 'ADMINISTRATIVE')) return 'administrative';
  // The Developer reads and acts on the creditors and the cases for the Director (questions 275 and 410).
  if (user.role === 'DEVELOPER' && DEVELOPER_READS.some((route) => path.startsWith(route)) && holdsDelegation(user, 'ADMINISTRATIVE')) return 'administrative';
  return null;
}
