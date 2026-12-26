import { lazy, useState, type ComponentType, type JSX } from 'react';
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
 * Once its file is read, a part is drawn with the page (26/12/2026), without the 300 ms React waits before it replaces an empty
 * place. The parts are read in advance (`loadParts`), but for a `heavy` one: the viewer, whose engine is only for a document.
 */
const inAdvance: (() => Promise<unknown>)[] = [];
export const loadParts = () => Promise.allSettled(inAdvance.map((load) => load()));

export function lazyPart<Module, Name extends keyof Module>(
  load: () => Promise<Module>,
  name: Name,
  { ask = false, heavy = false }: { ask?: boolean; heavy?: boolean } = {},
): ComponentType<PropsOf<Module[Name]>> {
  type Part = ComponentType<PropsOf<Module[Name]>>;
  let known: Part | undefined;
  const read = async () => {
    known = (await load())[name] as Part;
    return known;
  };
  if (!heavy) inAdvance.push(read);
  const Waited = lazy(async (): Promise<{ default: Part }> => {
    try {
      return { default: await read() };
    } catch {
      if (ask) return { default: PartieAbsente };
      if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < AGAIN_MS) return { default: () => null };
      sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  }) as unknown as Part;
  return function Shown(props: PropsOf<Module[Name]>) {
    const [Part] = useState(() => known ?? Waited);
    return <Part {...(props as typeof props & JSX.IntrinsicAttributes)} />;
  };
}
