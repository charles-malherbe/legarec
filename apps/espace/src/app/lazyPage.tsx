import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

type PageOf<Part> = Part extends ComponentType<infer Props> ? ComponentType<Props> : never;
type Load = () => Promise<unknown>;
const pages: Load[] = [];
const RELOADED = 'legarec:page-reloaded';

/**
 * A page in its own file, loaded when it is opened (19/12/2026): the first screen no longer waits for the thirty others.
 * A file gone from the server means that Legarec was updated since this tab was opened: the page is read again, once, at the
 * address just asked. If that does not help, the error page says so.
 */
export function lazyPage<Module, Name extends keyof Module>(load: () => Promise<Module>, name: Name): LazyExoticComponent<PageOf<Module[Name]>> {
  pages.push(load);
  return lazy(async () => {
    try {
      const module = await load();
      sessionStorage.removeItem(RELOADED);
      return { default: module[name] as PageOf<Module[Name]> };
    } catch (error) {
      if (sessionStorage.getItem(RELOADED)) throw error;
      sessionStorage.setItem(RELOADED, '1');
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  });
}

const idle = () =>
  new Promise<void>((resolve) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve());
    else setTimeout(resolve, 200);
  });

/** The other pages, one after the other, once the first one is shown and the browser has nothing to do: opened at once then. */
export async function loadOtherPages(wait = idle): Promise<void> {
  for (const load of pages) {
    await wait();
    // One that fails is asked again when it is opened.
    await load().catch(() => undefined);
  }
}
