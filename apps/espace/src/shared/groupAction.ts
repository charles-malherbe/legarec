/**
 * Group actions on a list (06/12/2026): from this many items, an action asks for a confirmation that says how many.
 * Below, an action that can be undone runs at once, with « Annuler » in its message. Whatever its size, an action that
 * sends or shows something to someone else always asks first (CLAUDE.md, « Toute action qui engage »).
 */
export const BIG_GROUP = 10;

export const isBigGroup = (count: number) => count >= BIG_GROUP;

/** « 3 dossiers », « 1 document ». */
export const counted = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;

/** The names of the items, the first ones only past a few: a confirmation stays readable. */
export const namesOf = (names: string[], shown = 5) =>
  names.length <= shown ? names.join(', ') : `${names.slice(0, shown).join(', ')} et ${counted(names.length - shown, 'autre')}`;

/** One call after the other, so that the server keeps its pace; what failed is counted, the rest goes on. */
export async function eachOf<Item>(items: Item[], run: (item: Item) => Promise<unknown>): Promise<{ done: Item[]; failed: Item[] }> {
  const done: Item[] = [];
  const failed: Item[] = [];
  for (const item of items) {
    try {
      await run(item);
      done.push(item);
    } catch {
      failed.push(item);
    }
  }
  return { done, failed };
}
