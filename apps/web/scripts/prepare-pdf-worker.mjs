import { copyFile } from 'node:fs/promises';

// Serve the exact worker version used by the client without a third-party CDN.
await copyFile(
  new URL(import.meta.resolve('pdfjs-dist/build/pdf.worker.min.mjs')),
  new URL('../public/pdf.worker.min.mjs', import.meta.url),
);
