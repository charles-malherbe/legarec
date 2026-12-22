import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { EtatListe } from './EtatListe';

type PropsOf<Part> = Part extends ComponentType<infer Props> ? Props : never;
const RELOADED = 'legarec:part-reloaded';
const AGAIN_MS = 5 * 60_000;

/** In place of a part one works in (a calendar, the viewer): the page is not read again without being asked. */
function PartieAbsente() {
  return (
    <EtatListe
      kind="error"
      title="Cette partie n’a pas pu se charger"
      text="Legarec a peut-être été mis à jour depuis l’ouverture de cette page. Rechargez-la."
      actionLabel="Recharger la page"
      onAction={() => window.location.reload()}
      compact
    />
  );
}

/**
 * A part of a page in its own file (22/12/2026). A tab opened before an update asks for a file gone from the server: the whole
 * page became « Erreur 500 » for one chart. Now a chart reads the page again, as a page does (`lazyPage`), at most once every
 * five minutes, never in a loop; if that does not help it is left out, its figures staying in the page.
 * `ask`: the page is kept as it is, and a message offers to read it again.
 */
export function lazyPart<Module, Name extends keyof Module>(
  load: () => Promise<Module>,
  name: Name,
  { ask = false }: { ask?: boolean } = {},
): LazyExoticComponent<ComponentType<PropsOf<Module[Name]>>> {
  type Part = ComponentType<PropsOf<Module[Name]>>;
  return lazy(async (): Promise<{ default: Part }> => {
    try {
      return { default: (await load())[name] as Part };
    } catch {
      if (ask) return { default: PartieAbsente };
      if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < AGAIN_MS) return { default: () => null };
      sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  });
}
