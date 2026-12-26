// Run after building api. Only synthetic passages and a local, preinstalled model.
import assert from 'node:assert/strict';
import {
  encodePdfVector,
  PdfEmbeddings,
  pdfIndexVersion,
} from '@researchos/database';
import { rankPaperVectors } from '../dist/modules/assistant/paper-vector.js';
import { holdout } from './assistant-retrieval-holdout.mjs';

const baseURL = 'http://127.0.0.1:11434';
const model = 'qwen3-embedding:0.6b';
const round = (n) => Math.round(n * 10) / 10;

async function measure(work) {
  const cpu = process.cpuUsage();
  const start = performance.now();
  const result = await work();
  const elapsed = performance.now() - start;
  const { user, system } = process.cpuUsage(cpu);
  // Ollama runs outside Node. Wall time includes inference, process CPU does not.
  return {
    result,
    wallMs: round(elapsed),
    nodeCpuMs: round((user + system) / 1000),
  };
}

async function backend(digest, signal) {
  const response = await fetch(baseURL + '/api/ps', {
    signal,
    redirect: 'error',
  });
  assert.ok(response.ok, 'Ollama process statistics unavailable');
  const { models } = await response.json();
  const bytes = models.find((m) => m.digest === digest)?.size_vram;
  if (bytes === 0) return 'cpu';
  return bytes > 0 ? 'gpu-offload' : 'unknown';
}

async function scan(rows, probes, embeddings, signal) {
  const times = [];
  let top1 = 0,
    fallback = 0,
    cpu = 0;
  const keys = rows.map(({ id, key, indexVersion }) => ({
    id,
    key,
    indexVersion,
  }));
  const read = async (vectors, take) => (vectors ? rows : keys).slice(0, take);
  for (const { question, id } of probes) {
    const { result, nodeCpuMs, wallMs } = await measure(() =>
      rankPaperVectors(question, signal, embeddings, read),
    );
    if (!result.length) fallback++;
    if (result[0] === id) top1++;
    cpu += nodeCpuMs;
    times.push(wallMs);
  }
  times.sort((a, b) => a - b);
  const percentile = (p) => times[Math.ceil(p * times.length) - 1];
  return {
    windows: rows.length,
    samples: times.length,
    top1,
    fallback,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    meanNodeCpuMs: round(cpu / times.length),
  };
}

export async function benchmark(signal) {
  const embeddings = new PdfEmbeddings({ baseURL, model });
  const digest = await embeddings.digest(signal);
  const indexVersion = pdfIndexVersion(digest);
  const passages = holdout.flatMap(({ passages }, id) =>
    passages.map((text) => ({ id: String(id), text })),
  );
  const probes = holdout.flatMap(({ probes }, id) =>
    probes
      .filter((p) => p.group === 'cross')
      .map(({ question }) => ({ question, id: String(id) })),
  );
  const { result, wallMs, nodeCpuMs } = await measure(() =>
    embeddings.documents(
      passages.map((p) => p.text),
      digest,
      signal,
    ),
  );
  const device = await backend(digest, signal);
  const vectors = result.map(encodePdfVector);
  // Exercise the real sentinel check without coupling this script to the scan limit.
  let cap;
  const overflow = await rankPaperVectors(
    probes[0].question,
    signal,
    embeddings,
    async (_, take) => {
      cap = take - 1;
      return Array(take).fill({
        id: '0',
        key: '0',
        indexVersion,
        vector: vectors[0],
      });
    },
  );
  assert.ok(
    cap >= passages.length && overflow.length === 0,
    'Expected oversized scan to fall back',
  );
  // Repeat vectors with distinct window keys to stress decoding and scoring,
  // keeping the same set of candidate papers for both loads.
  const rows = Array.from({ length: cap }, (_, i) => {
    const j = i % passages.length;
    return {
      id: passages[j].id,
      key: String(i),
      indexVersion,
      vector: Uint8Array.from(vectors[j]),
    };
  });
  const scans = [];
  for (const size of [passages.length, cap]) {
    scans.push(await scan(rows.slice(0, size), probes, embeddings, signal));
  }

  const inputs = passages
    .slice(0, 4)
    .map(({ text }, i) => ({ key: String(i), text }));
  const score = () => embeddings.scores(probes[0].question, inputs, signal);
  const [cold, busy] = await Promise.all([
    measure(score),
    measure(() => assert.rejects(score(), /Embedding service busy/)),
  ]);
  const warm = await measure(score);
  assert.equal(embeddings.stats.hits, inputs.length);
  assert.equal(embeddings.stats.misses, inputs.length);
  return {
    model,
    device,
    papers: holdout.length,
    index: { windows: result.length, wallMs, nodeCpuMs },
    scans,
    overflowFallback: true,
    busyRejectedMs: busy.wallMs,
    passageCache: {
      ...embeddings.stats,
      coldMs: cold.wallMs,
      warmMs: warm.wallMs,
    },
  };
}

if (import.meta.main) {
  // Isolated CLI process only. Never load the application or its environment files.
  process.env.ASSISTANT_PDF_INDEX = 'true';
  process.env.ASSISTANT_PDF_SEMANTIC = 'true';
  delete process.env.ASSISTANT_EMBEDDING_TIMEOUT_MS;
  const report = await benchmark(AbortSignal.timeout(110_000));
  console.log(JSON.stringify(report, null, 2));
  if (report.scans.some((scan) => scan.fallback > 0 || scan.top1 === 0))
    process.exitCode = 1;
}
