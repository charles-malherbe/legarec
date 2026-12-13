import { useSearchParams } from 'react-router';

/**
 * The tab of a page kept in its address (`?onglet=`, in French like the routes), so that a link opens the page on the
 * section it names, and a reload or the back button keeps it (DECISIONS.md, 28/11/2026). `slugs`: the word of each tab
 * in the address. An address without one, or with a word the page does not know, opens `fallback`, whose address stays
 * bare. Picking a tab replaces the address instead of adding a step: back leaves the page. `param`: another word than
 * `onglet`, for a second row of tabs on the same page (the period of « Rapports », `?periode=`, 13/12/2026).
 */
export function useTabParam<T extends string>(slugs: Readonly<Record<T, string>>, fallback: NoInfer<T>, param = 'onglet'): [T, (next: T) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get(param);
  const tab = (Object.keys(slugs) as T[]).find((id) => slugs[id] === asked) ?? fallback;
  const pick = (next: T) =>
    setParams(
      (current) => {
        const kept = new URLSearchParams(current);
        if (next === fallback) kept.delete(param);
        else kept.set(param, slugs[next]);
        return kept;
      },
      { replace: true, preventScrollReset: true },
    );
  return [tab, pick];
}
