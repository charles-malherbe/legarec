import { loadParts } from '@legarec/ui';
import { lazy, useState, type ComponentType, type JSX } from 'react';

type PropsOf<Part> = Part extends ComponentType<infer Props> ? Props : never;
/** `load`: reads its file before it is opened. */
type LazyPage<Props> = ComponentType<Props> & { load: Load };
type Load = () => Promise<unknown>;
const pages: Load[] = [];
const RELOADED = 'legarec:page-reloaded';

/**
 * A page in its own file, loaded when it is opened (19/12/2026): the first screen no longer waits for the thirty others.
 * A file gone from the server means that Legarec was updated since this tab was opened: the page is read again, once, at the
 * address just asked. If that does not help, the error page says so.
 * Once its file is read, a page is drawn at once (26/12/2026): `lazy` alone would leave the place empty for 300 ms, the time
 * React waits before it replaces what stands for a page.
 */
export function lazyPage<Module, Name extends keyof Module>(load: () => Promise<Module>, name: Name): LazyPage<PropsOf<Module[Name]>> {
  type Page = ComponentType<PropsOf<Module[Name]>>;
  let known: Page | undefined;
  const read = async () => {
    known = (await load())[name] as Page;
    return known;
  };
  pages.push(read);
  const Waited = lazy(async () => {
    try {
      const page = await read();
      sessionStorage.removeItem(RELOADED);
      return { default: page };
    } catch (error) {
      if (sessionStorage.getItem(RELOADED)) throw error;
      sessionStorage.setItem(RELOADED, '1');
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  }) as unknown as Page;
  function Opened(props: PropsOf<Module[Name]>) {
    // The same one for as long as the page is shown: another would lose what is typed in it.
    const [Page] = useState(() => known ?? Waited);
    return <Page {...(props as typeof props & JSX.IntrinsicAttributes)} />;
  }
  return Object.assign(Opened, { load: read });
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
  await wait();
  await loadParts();
}
