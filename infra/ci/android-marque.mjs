// Where « L. » stands in the blue bar of a picture: the box of its gold full stop, read in the PNG itself.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export function markAt(file) {
  const png = readFileSync(file);
  const data = [];
  let [width, height, channels] = [0, 0, 0];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    const size = png.readUInt32BE(at);
    const kind = png.toString('latin1', at + 4, at + 8);
    if (kind === 'IHDR') [width, height, channels] = [png.readUInt32BE(at + 8), png.readUInt32BE(at + 12), png[at + 17] === 6 ? 4 : 3];
    if (kind === 'IDAT') data.push(png.subarray(at + 8, at + 8 + size));
  }
  const raw = inflateSync(Buffer.concat(data));
  const line = width * channels;
  let above = new Uint8Array(line);
  let box;
  for (let y = 0; y < Math.min(height, 420); y += 1) {
    const filter = raw[y * (line + 1)];
    const row = Uint8Array.from(raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1)));
    for (let x = 0; x < line; x += 1) {
      const left = x < channels ? 0 : row[x - channels];
      const up = above[x];
      const corner = x < channels ? 0 : above[x - channels];
      const guess = left + up - corner;
      const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      row[x] += [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
    }
    for (let x = Math.floor(width * 0.7); x < width; x += 1) {
      const [red, green, blue] = row.subarray(x * channels, x * channels + 3);
      if (red > 235 && green > 170 && green < 205 && blue < 40)
        box = { left: Math.min(box?.left ?? x, x), right: Math.max(box?.right ?? x, x), top: box?.top ?? y, bottom: y };
    }
    above = row;
  }
  if (!box) throw new Error(`No « L. » in ${file}.`);
  return box;
}
/** On every one of these pictures, at the same place: a pixel is the rounding of Android, and is not seen. */
export function sameMark(files) {
  const places = files.map((file) => ({ file: file.split('/').at(-1), ...markAt(file) }));
  const [first] = places;
  const moved = places.filter((place) => ['left', 'right', 'top', 'bottom'].some((side) => Math.abs(place[side] - first[side]) > 1));
  if (moved.length > 0) throw new Error(`« L. » moves: ${[first, ...moved].map((place) => JSON.stringify(place)).join(', ')}`);
}
/** Ends with the cards, whose right side is at `side`: the full stop has 2 or 3 points of blank after it, in its own letter. */
export function markOnCards(file, side) {
  const blank = side - markAt(file).right;
  if (blank < 0 || blank > 8) throw new Error(`« L. » is ${blank} pixels away from the side of the cards in ${file}.`);
}
