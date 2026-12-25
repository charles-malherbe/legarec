import { ask } from '../lib/asked';
import { routeOf } from '../lib/cases';

/** Pages of this application alone, that its shortcuts and its widget open. */
const OWN = new Set(['/recherche', '/documents/ajouter', '/depots']);
/**
 * What another application, a link of an e-mail or a shortcut asks this one to open: only a page this application has, home
 * otherwise. The parameters are left out: nothing outside chooses more than a page.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  const found = path.replace(/^https:\/\/espace\.legarec\.fr/u, '').replace(/^legarec(?:-demo)?:\/{2,3}/u, '/');
  const [page = '/'] = found.split(/[?#]/u);
  // Files handed over by another application (expo-sharing): `Arrivals` opens their page; the one in front stays under it.
  if (page === '/expo-sharing') return initial ? '/' : null;
  const route = OWN.has(page) ? page : (routeOf(page) ?? '/');
  ask(route);
  return route;
}
