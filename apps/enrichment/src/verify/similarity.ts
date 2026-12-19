/**
 * The ratio of Ratcliff and Obershelp (the one of Python's difflib): twice the characters the two texts share in their
 * longest common blocks, over their total length. 1 for the same text, 0 for nothing in common; « gmial.com » and
 * « gmail.com » give 0.89.
 */
export function similarity(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  return (2 * matching(a, b)) / (a.length + b.length);
}

function matching(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  // The longest common block, then the same on each side of it.
  let best = 0;
  let atA = 0;
  let atB = 0;
  let previous = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = (previous[j - 1] ?? 0) + 1;
        if ((current[j] ?? 0) > best) {
          best = current[j] ?? 0;
          atA = i - best;
          atB = j - best;
        }
      }
    }
    previous = current;
  }
  if (!best) return 0;
  return best + matching(a.slice(0, atA), b.slice(0, atB)) + matching(a.slice(atA + best), b.slice(atB + best));
}
