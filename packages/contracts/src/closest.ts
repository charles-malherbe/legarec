/** The guess of a field mistyped (« vouliez-vous dire »): kept apart from any template language. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
/** The closest of some codes to a code mistyped, when one is near enough; a guess only for a code of a sensible length, as the distance costs the product of both lengths. */
export const closestOf = (code: string, codes: readonly string[]) =>
  code.length > 60
    ? undefined
    : codes
        .map((item) => ({ item, score: distance(code, item) }))
        .filter((entry) => entry.score <= 4)
        .sort((a, b) => a.score - b.score)[0]?.item;
