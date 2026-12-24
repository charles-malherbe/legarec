import { routeOf } from '../lib/cases';

/**
 * What another application, or a link of an e-mail, asks this one to open: only a page this application has, home
 * otherwise. The parameters are left out: nothing outside chooses more than a page.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const asked = path.replace(/^https:\/\/espace\.legarec\.fr/u, '').replace(/^legarec(?:-demo)?:\/{2,3}/u, '/');
  const [page = '/'] = asked.split(/[?#]/u);
  return routeOf(page) ?? '/';
}
