/** From this many items, a group action that can be undone asks for a confirmation (06/12/2026, groupAction.ts of the web portal). */
export const isBigGroup = (count: number) => count >= 10;
/** « 3 dossiers », « 1 document ». */
export const counted = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;
/** The first names only past a few: a confirmation stays readable. */
export const namesOf = (names: string[], shown = 5) =>
  names.length <= shown ? names.join(', ') : `${names.slice(0, shown).join(', ')} et ${counted(names.length - shown, 'autre')}`;
