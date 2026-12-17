import { withoutMarks } from '@legarec/contracts/templateRender';

/**
 * Zones of the window envelope of the provider of letters (MySendingBox, « Zones_Adresses », 17/12/2026), in millimetres
 * from the top left corner of the A4 page: nothing is printed in the margin; the recipient window is always visible; the
 * sender window is visible with a double window envelope, and the area around it may be.
 */
export const ENVELOPE = {
  margin: 6,
  recipient: { left: 103, top: 40, width: 97, height: 37 },
  sender: { left: 18, top: 8, width: 67, height: 23 },
} as const;

/** Where a letter prints the mode of sending and the address, inside the recipient window with room around (the models'). */
export const RECIPIENT_BOX = { left: 110, top: 43, width: 84, height: 33 } as const;

/** One typographic point, in millimetres. */
const PT = 25.4 / 72;
/** The line of the mode of sending (8 pt, line height 1.3) and the space under it, in millimetres. */
const MODE_HEIGHT = 8 * PT * 1.3 + 1.6;
/** The address: 10 pt when it holds, never under 7.5 pt. */
const ADDRESS_SIZES = [10, 9.75, 9.5, 9.25, 9, 8.75, 8.5, 8.25, 8, 7.75, 7.5] as const;
export const ADDRESS_LINE_HEIGHT = 1.35;

/**
 * Width of a character of Poppins in em, rounded up: capitals and wide letters wider, narrow letters and spaces narrower.
 * An estimate on the safe side: a line it says holds always holds in Chromium (checked by `letter-zones.test.ts`).
 */
function em(char: string): number {
  if (char === ' ') return 0.3;
  if (/[iljı'’.,:;!|]/u.test(char)) return 0.3;
  if (/[frt()\-–]/u.test(char)) return 0.42;
  if (/[mwMW@]/u.test(char)) return 0.95;
  if (/[0-9]/u.test(char)) return 0.64;
  if (/\p{Lu}/u.test(char)) return 0.78;
  return 0.6;
}
const widthOf = (text: string, size: number, bold: boolean) => [...text].reduce((sum, char) => sum + em(char), 0) * size * PT * (bold ? 1.08 : 1);

/** The lines a text takes in `width` millimetres, cut between words as the browser does (a word too long is cut in pieces). */
function linesOf(text: string, size: number, bold: boolean, width: number): number {
  let lines = 1;
  let used = 0;
  const space = widthOf(' ', size, bold);
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const w = widthOf(word, size, bold);
    if (used === 0) {
      used = w;
    } else if (used + space + w <= width) {
      used += space + w;
    } else {
      lines += 1;
      used = w;
    }
    while (used > width) {
      lines += 1;
      used -= width;
    }
  }
  return lines;
}

/**
 * The size of the address of a letter, so that the mode of sending and the whole address hold in the recipient window: the
 * largest of 10 to 7.5 pt; null when even 7.5 pt does not hold (the letter is refused before it leaves, `NO_ADDRESS`).
 */
export function addressSize(mode: string, lines: readonly { text: string; bold?: boolean }[]): number | null {
  const room = RECIPIENT_BOX.height - (mode.trim() ? MODE_HEIGHT : 0);
  if (widthOf(withoutMarks(mode), 8, true) > RECIPIENT_BOX.width) return null;
  for (const size of ADDRESS_SIZES) {
    const count = lines.reduce((sum, line) => sum + linesOf(withoutMarks(line.text), size, line.bold ?? false, RECIPIENT_BOX.width), 0);
    if (count * size * PT * ADDRESS_LINE_HEIGHT <= room) return size;
  }
  return null;
}

/** The size of the kind of a letter in its corner (22 pt as the models, smaller for a long one): within 100 mm. */
export function kindSize(kind: string): number {
  const at22 = widthOf(kind, 22, true);
  return at22 <= 100 ? 22 : Math.max(14, Math.floor((22 * 100 * 4) / at22) / 4);
}
