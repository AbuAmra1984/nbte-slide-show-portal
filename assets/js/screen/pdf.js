// Lazy-loaded pdf.js renderer for PDF files and converted Word/PowerPoint documents.
let libPromise = null;

function loadLib() {
  if (!libPromise) {
    libPromise = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    });
  }
  return libPromise;
}

const cache = new Map(); // url -> Promise<PDFDocumentProxy>

export async function openPdf(url, key) {
  const id = key || url;
  if (!cache.has(id)) {
    cache.set(
      id,
      loadLib().then((lib) => lib.getDocument({ url, isEvalSupported: false, disableAutoFetch: false }).promise),
    );
    // Keep the cache small on long-running screens.
    if (cache.size > 6) {
      const [oldest] = cache.keys();
      cache.get(oldest).then((d) => d.destroy()).catch(() => {});
      cache.delete(oldest);
    }
  }
  try {
    return await cache.get(id);
  } catch (err) {
    cache.delete(id);
    throw err;
  }
}

/** Render one page into a canvas sized to fit `box` (CSS pixels), sharp on high-DPI screens. */
export async function renderPage(doc, pageNumber, box) {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const fit = Math.min(box.width / base.width, box.height / base.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: fit * dpr });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
  canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
  await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport }).promise;
  return canvas;
}
