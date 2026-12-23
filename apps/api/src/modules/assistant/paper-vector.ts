import { pdfIndexVersion, type PdfEmbeddings } from '@researchos/database';
import { limits } from './assistant-limits.js';

// At most 8 MiB of stored vectors per scan. Crossing the limit means lexical
// retrieval only, never ranking an arbitrary prefix of the visible catalogue.
const maxWindows = 2048;

export type PaperWindow = {
  id: string;
  key: string;
  indexVersion: string | null;
  vector?: Uint8Array | null;
};

export function embeddingTimeout() {
  const timeout = Number(process.env.ASSISTANT_EMBEDDING_TIMEOUT_MS);
  return AbortSignal.timeout(
    Number.isSafeInteger(timeout) && timeout > 0
      ? Math.min(timeout, limits.turnMs)
      : 8000,
  );
}

export async function rankPaperVectors(
  question: string,
  signal: AbortSignal,
  embeddings: PdfEmbeddings,
  read: (vectors: boolean, take: number) => Promise<PaperWindow[]>,
): Promise<string[]> {
  signal.throwIfAborted();
  if (
    process.env.ASSISTANT_PDF_INDEX !== 'true' ||
    process.env.ASSISTANT_PDF_SEMANTIC !== 'true' ||
    !question.trim()
  )
    return [];
  const deadline = AbortSignal.any([signal, embeddingTimeout()]);
  try {
    const rows = await read(true, maxWindows + 1);
    deadline.throwIfAborted();
    if (!rows.length || rows.length > maxWindows) return [];
    const version = rows[0].indexVersion;
    const vectors: Uint8Array[] = [];
    for (const row of rows) {
      if (!row.vector || !version || row.indexVersion !== version) return [];
      vectors.push(row.vector);
    }
    const digest = await embeddings.digest(deadline);
    if (version !== pdfIndexVersion(digest)) return [];
    const scores = await embeddings.storedScores(
      question,
      vectors,
      digest,
      deadline,
    );
    deadline.throwIfAborted();
    if (scores.length !== rows.length || !scores.every(Number.isFinite))
      return [];

    // Inference is outside the transaction. Discard stale rankings on any
    // permission, version or content change, irrespective of SQL row order.
    const keys = new Set(rows.map((r) => r.key));
    const current = await read(false, maxWindows + 1);
    deadline.throwIfAborted();
    if (
      current.length !== rows.length ||
      current.some(
        (row) => row.indexVersion !== version || !keys.delete(row.key),
      )
    )
      return [];

    // One vote per publication so long PDFs do not dominate rank fusion.
    const best = new Map<string, number>();
    rows.forEach(({ id }, i) => {
      if (scores[i] > (best.get(id) ?? 0)) best.set(id, scores[i]);
    });
    return [...best]
      .sort(([a, left], [b, right]) => right - left || a.localeCompare(b))
      .slice(0, limits.listRows)
      .map(([id]) => id);
  } catch {
    // A busy CPU, missing optional index, or failed local model is recoverable.
    // Explicit cancellation always propagates to the caller.
    signal.throwIfAborted();
    return [];
  }
}
