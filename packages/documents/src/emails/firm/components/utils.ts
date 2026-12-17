/**
 * Reproduit la règle `{{#if}}` de Handlebars : `undefined`, `null`, `false`, `''`, `0`
 * et un tableau vide comptent comme vides. À utiliser dans les conditions JSX
 * (`{has(x) ? … : null}`), car `{0 && …}` afficherait « 0 » avec React.
 */
export function has<T>(value: T): value is Exclude<T, null | undefined | false | '' | 0> {
  if (value === undefined || value === null || value === false || value === '' || value === 0) return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return true;
}

/** « Bonjour Claire, » ou « Bonjour, » */
export function greeting(firstName?: string | null): string {
  return has(firstName) ? `Bonjour ${firstName},` : 'Bonjour,';
}

/** Texte facultatif : renvoie le texte si la valeur est renseignée, sinon une chaîne vide. */
export function opt(value: unknown, text: string): string {
  return has(value) ? text : '';
}
