import { getDocument, GlobalWorkerOptions, RenderingCancelledException, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
// The « legacy » build: the other one calls functions (`Map.getOrInsertComputed`, `Math.sumPrecise`) that only the newest browsers have.
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Loaded with the first preview only (a chunk of its own); the worker comes from the site itself (script-src 'self').
GlobalWorkerOptions.workerSrc = worker;

/** A PDF opened for its preview, drawn one page at a time. */
export interface OpenedPdf {
  pages: number;
  /** Draws a page across `width` CSS pixels; a page asked meanwhile replaces it. */
  draw: (page: number, canvas: HTMLCanvasElement, width: number) => Promise<void>;
  close: () => void;
}

/**
 * Opens a PDF already downloaded, with nothing more fetched: no WebAssembly, no font, CMap or colour profile from a URL.
 * The security policy of the site stays as it is (no 'wasm-unsafe-eval', connect-src towards the API alone).
 */
export async function openPdf(data: Uint8Array): Promise<OpenedPdf> {
  const task = getDocument({ data, useWasm: false, useWorkerFetch: false, enableXfa: false });
  const pdf = await task.promise.catch((error: unknown) => {
    // Not opened (password, damaged file): its worker stops all the same.
    void task.destroy();
    throw error;
  });
  let drawing: RenderTask | null = null;
  let asked = 0;
  return {
    pages: pdf.numPages,
    async draw(number, canvas, width) {
      const turn = (asked += 1);
      const page = await pdf.getPage(number);
      // Another page was asked meanwhile: it is the one drawn.
      if (turn !== asked) return;
      drawing?.cancel();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
      const task = page.render({ canvas, viewport });
      drawing = task;
      try {
        await task.promise;
      } catch (error) {
        // Replaced by another page: that one is drawn instead.
        if (!(error instanceof RenderingCancelledException)) throw error;
      } finally {
        if (drawing === task) drawing = null;
      }
    },
    close: () => void task.destroy(),
  };
}
