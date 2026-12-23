const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** Every word typed is found, in any order, whatever the accents; a number with or without its spaces. */
export function matches(query: string, text: string): boolean {
  const typed = plain(query.trim());
  const inside = plain(text);
  const digits = typed.replace(/\s/gu, '');
  return typed.split(/\s+/u).every((word) => inside.includes(word)) || (/^\d{3,}$/u.test(digits) && inside.replace(/\s/gu, '').includes(digits));
}
