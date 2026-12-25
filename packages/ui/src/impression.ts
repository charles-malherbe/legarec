import type { PDFDocumentProxy } from 'pdfjs-dist';

/** Points to an inch in a PDF, and dots to an inch on the paper: a letter read as sharply as a printed one. */
const POINTS = 72;
const DOTS = 200;

/** What the paper receives, and nothing on the screen (`[data-print]`, impression.css): one picture for each page. */
let sheet: HTMLElement | null = null;
/** To be called when the document leaves the screen: the system may still read the pages while its print window is open. */
export function clearPrint(): void {
  for (const picture of sheet?.querySelectorAll('img') ?? []) if (picture.src.startsWith('blob:')) URL.revokeObjectURL(picture.src);
  sheet?.remove();
  sheet = null;
}

async function show(sources: string[]): Promise<void> {
  clearPrint();
  sheet = document.createElement('div');
  sheet.dataset.print = '';
  sheet.ariaHidden = 'true';
  const pictures = sources.map((source) => Object.assign(new Image(), { src: source, alt: '' }));
  sheet.append(...pictures);
  document.body.append(sheet);
  // Not ready, a picture is a white page.
  await Promise.all(pictures.map((picture) => picture.decode()));
}

async function draw(doc: PDFDocumentProxy, number: number): Promise<string> {
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale: DOTS / POINTS });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
  await page.render({ canvas, viewport, intent: 'print' }).promise;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  // Freed at once: a long document would hold hundreds of megabytes.
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('unreadable');
  return URL.createObjectURL(blob);
}

/** Every page as it is in the file, whatever the zoom or the turn on the screen. */
export async function printPdf(doc: PDFDocumentProxy, print: () => Promise<void>): Promise<void> {
  const sources: string[] = [];
  for (let number = 1; number <= doc.numPages; number += 1) sources.push(await draw(doc, number));
  await show(sources);
  await print();
}

export async function printImage(url: string, print: () => Promise<void>): Promise<void> {
  await show([url]);
  await print();
}
