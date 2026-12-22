import { canEnrich, canAccessBilling, canAccessTechnicalSettings, directs, hasDelegation, type Session } from '@legarec/contracts';

/** Mirrors the API rules to show the refusal screen; the API is the real control. */
export function canOpen(path: string, user: Session): boolean {
  if (path.startsWith('/parametres/techniques')) return canAccessTechnicalSettings(user);
  if (path.startsWith('/facturation') || path.startsWith('/tresorerie') || path.startsWith('/comptabilite')) return canAccessBilling(user);
  if (path.startsWith('/enrichissement')) return canEnrich(user);
  if (path.startsWith('/equipe')) return user.role !== 'CLAIMS_OFFICER';
  // The firm's own right of the Director and of the manager.
  if (path === '/debiteurs/nouveau' || /^\/creanciers\/(?:nouveau$|[^/]+\/modifier$)/u.test(path))
    return directs(user.role) || user.role === 'COLLECTION_MANAGER';
  // The Developer has every right of the Director (19/12/2026): every case screen and the reports.
  return true;
}

/**
 * Screens used under a delegation of the Director show the « Pour le compte du Directeur » banner. `search`: the query of
 * the address, for the section « Équipe » of « Rapports » (`?onglet=equipe`, 13/12/2026), which manages the team as
 * `/equipe` did.
 */
export function delegationFor(path: string, user: Session, search = ''): string | null {
  if (path.startsWith('/parametres/techniques')) return hasDelegation(user, 'TECHNICAL') ? 'technique' : null;
  const administrative = ['/facturation', '/tresorerie', '/parametres', '/equipe'];
  const teamSection = path === '/rapports' && ['equipe', 'collaborateurs'].includes(new URLSearchParams(search).get('onglet') ?? '');
  if ((teamSection || administrative.some((route) => path.startsWith(route))) && hasDelegation(user, 'ADMINISTRATIVE')) return 'administrative';
  return null;
}
