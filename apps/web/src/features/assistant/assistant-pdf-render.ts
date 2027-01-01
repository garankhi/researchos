import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist';
import { quoteRanges } from './assistant-highlights';

GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export async function renderCitation(
  url: string,
  pageNumber: number,
  signatures: string[],
  container: HTMLDivElement,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const loading = getDocument({
    url,
    stopAtErrors: true,
    maxImageSize: 16_000_000,
  });
  signal.addEventListener(
    'abort',
    () => void loading.destroy().catch(() => {}),
    { once: true },
  );
  const pdf = await loading.promise;
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  if (base.rotation || base.height > 4 * base.width) return false;
  const width = Math.max(560, Math.min(1000, container.clientWidth));
  const viewport = page.getViewport({ scale: width / base.width });
  const content = await page.getTextContent();
  signal.throwIfAborted();
  if (content.items.length > 20_000) return false;
  const raw = content.items
    .map((item) => ('str' in item ? item.str : ''))
    .join('');
  const ranges = await quoteRanges(raw, signatures);
  signal.throwIfAborted();
  if (!ranges.length) return false;

  const canvas = document.createElement('canvas');
  const layer = document.createElement('div');
  container.replaceChildren(canvas, layer);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.maxWidth = 'none';
  canvas.style.width = width + 'px';
  canvas.style.height = viewport.height + 'px';
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  const text = new TextLayer({
    textContentSource: content,
    container: layer,
    viewport,
  });
  layer.style.width = canvas.style.width;
  layer.style.height = canvas.style.height;
  layer.style.setProperty(
    '--total-scale-factor',
    String(viewport.scale * viewport.userUnit),
  );
  const task = page.render({
    canvas,
    viewport,
    transform: [ratio, 0, 0, ratio, 0, 0],
  });
  signal.addEventListener(
    'abort',
    () => {
      task.cancel();
      text.cancel();
    },
    { once: true },
  );
  await Promise.all([task.promise, text.render()]);
  signal.throwIfAborted();
  if (text.textContentItemsStr.join('') !== raw) return false;
  let offset = 0;
  for (const span of text.textDivs) {
    const value = span.textContent ?? '';
    // Work backwards so offsets into the unmarked prefix remain valid.
    for (let i = ranges.length - 1; i >= 0; i--) {
      const start = Math.max(0, ranges[i].start - offset);
      const end = Math.min(value.length, ranges[i].end - offset);
      if (end <= start || !span.firstChild) continue;
      const part = document.createRange();
      part.setStart(span.firstChild, start);
      part.setEnd(span.firstChild, end);
      part.surroundContents(document.createElement('mark'));
    }
    offset += value.length;
  }
  const first = layer.querySelector('mark');
  if (!first) return false;
  const box = first.getBoundingClientRect();
  const frame = container.getBoundingClientRect();
  container.scrollTop = box.top - frame.top - frame.height / 3;
  container.scrollLeft = box.left - frame.left - frame.width / 3;
  return true;
}
