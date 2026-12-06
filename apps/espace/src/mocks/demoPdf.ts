/** Windows-1252 codes of the characters beyond Latin-1 the demonstration writes; a narrow space becomes a space. */
const WIN_ANSI: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '–': 0x96,
  '—': 0x97,
  Œ: 0x8c,
  œ: 0x9c,
  '\u202f': 0x20,
};

/** A string of a content stream in WinAnsiEncoding, written in ASCII alone (octal escapes beyond it). */
const pdfString = (value: string) =>
  [...value]
    .map((char) => {
      if (char === '(' || char === ')' || char === '\\') return `\\${char}`;
      const code = WIN_ANSI[char] ?? char.codePointAt(0) ?? 0x3f;
      if (code < 0x20 || code > 0xff) return '?';
      return code < 0x80 ? char : `\\${code.toString(8).padStart(3, '0')}`;
    })
    .join('');

/**
 * A PDF of the demonstration: one A4 page per entry, each a list of lines (size in points, text), so that the preview
 * draws what a real file would show. All in ASCII: its offsets are counted in characters.
 */
export function demoPdf(pages: [number, string][][]): string {
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  for (const [index, lines] of pages.entries()) {
    let top = 790;
    const stream = lines
      .map(([size, line]) => {
        top -= size + 12;
        return `BT /F1 ${size} Tf 72 ${top} Td (${pdfString(line)}) Tj ET`;
      })
      .join('\n');
    bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`);
    bodies.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let pdf = '%PDF-1.4\n';
  const offsets = bodies.map((body, index) => {
    const at = pdf.length;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${pdf}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
