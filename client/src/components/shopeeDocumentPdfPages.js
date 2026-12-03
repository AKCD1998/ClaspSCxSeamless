import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function renderShopeePdfPages(blob, signal, addPage) {
  const data = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  const task = getDocument({ data, isEvalSupported: false, enableXfa: false });
  const abort = () => void task.destroy().catch(() => {});
  signal.addEventListener('abort', abort, { once: true });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  try {
    const pdf = await task.promise;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      signal.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 2200 / Math.max(base.width, base.height)) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
      const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      signal.throwIfAborted();
      if (!image) throw new Error('จัดหน้าจาก PDF ไม่สำเร็จ');
      addPage(image, pageNumber, base.width > base.height);
      page.cleanup();
    }
  } finally {
    signal.removeEventListener('abort', abort);
    canvas.width = 0;
    canvas.height = 0;
    await task.destroy().catch(() => {});
  }
}
