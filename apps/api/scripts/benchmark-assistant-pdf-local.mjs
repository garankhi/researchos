// Opt in explicitly. This benchmark reads real PDF text, never sends it to
// the answer gateway and prints only aggregate results.
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { AssistantPdf } from '../dist/modules/assistant/assistant-pdf.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';

const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);
const sampleSize = 6;
const stride = limits.pdfChars - limits.pdfOverlap;

function settings() {
  if (process.argv.length !== 3 || process.argv[2] !== '--dev-local')
    throw Error('opt-in');
  const endpoint = new URL(
    process.env.ASSISTANT_EMBEDDING_URL || 'http://127.0.0.1:11434',
  );
  if (
    process.env.ASSISTANT_PDF_SEMANTIC !== 'true' ||
    !loopback.has(endpoint.hostname) ||
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (process.env.ASSISTANT_EMBEDDING_MODEL || 'qwen3-embedding:0.6b') !==
      'qwen3-embedding:0.6b'
  )
    throw Error('local-embedding-required');
  const url = new URL(process.env.DATABASE_URL);
  if (
    !loopback.has(url.hostname) ||
    url.pathname !== '/researchos' ||
    !['postgresql:', 'postgres:'].includes(url.protocol)
  )
    throw Error('unexpected-target');
  url.search = '';
  url.searchParams.set(
    'options',
    '-c default_transaction_read_only=on -c statement_timeout=5000',
  );
  process.env.DATABASE_URL = url.href;
  const offset = Number(process.env.ASSISTANT_BENCH_DOCUMENT ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000)
    throw Error('invalid-document-offset');
  return offset;
}

async function sample(db, offset) {
  // Select one accessible single-file release. The target page must come
  // from the same extraction that both production retrievers will see.
  const chunks = await db.$queryRaw`
    WITH readers AS (
      SELECT id FROM users WHERE is_active ORDER BY id LIMIT 30
    ), permitted AS MATERIALIZED (
      SELECT DISTINCT u.id AS actor, o.id, r.id AS revision, f.id AS file, e.id AS extraction
      FROM readers u
      CROSS JOIN LATERAL visible_search_index(u.id) s
      JOIN research_outputs o ON o.id=s.entity_id
      JOIN output_revisions r ON r.id=o.current_release_id AND r.output_id=o.id
      JOIN output_revision_files rf ON rf.revision_id=r.id AND rf.output_id=o.id
      JOIN output_files f ON f.id=rf.file_id AND f.output_id=o.id
      JOIN article_full_text_extractions e ON e.file_id=f.id
      WHERE s.entity_type='OUTPUT' AND r.output_type='ARTICLE' AND r.released_at IS NOT NULL
        AND f.is_available AND f.mime_type='application/pdf'
        AND e.status IN ('INDEXED','PARTIAL')
        AND can_view_output(u.id,o.id) AND can_view_output_file(u.id,f.id)
    ), candidates AS (
      SELECT p.*, count(*) OVER (PARTITION BY actor,id) AS files FROM permitted p
    ), sized AS (
      SELECT p.actor,p.id,p.revision,p.file,p.extraction,
        sum(ceil(greatest(length(c.content)-${limits.pdfOverlap}::int,1)/${stride}::numeric))::int AS windows
      FROM candidates p
      JOIN article_full_text_chunks c ON c.extraction_id=p.extraction
      WHERE files=1 AND btrim(c.content)<>''
      GROUP BY p.actor,p.id,p.revision,p.file,p.extraction
      HAVING count(DISTINCT c.page_number) >= 5
    ), eligible AS (
      SELECT DISTINCT ON (id) * FROM sized WHERE windows<=70 ORDER BY id,actor
    ), chosen AS (
      SELECT * FROM eligible ORDER BY windows,id LIMIT 1 OFFSET ${offset}::int
    )
    SELECT p.*, c.page_number AS page, c.content
    FROM chosen p JOIN article_full_text_chunks c ON c.extraction_id=p.extraction
    WHERE btrim(c.content)<>'' ORDER BY c.page_number,c.chunk_no
  `;
  if (!chunks.length) throw Error('no-eligible-work');
  const { actor, id, revision, file, extraction, windows } = chunks[0];
  // A sparse cloze probe from one sentence per page. Hide alternating words
  // and keep the corpus intact. This measures source-page recovery, not
  // paraphrase accuracy or the quality of the final answer.
  const byPage = new Map();
  const segmenter = new Intl.Segmenter('und', { granularity: 'sentence' });
  for (const { page, content } of chunks) {
    if (byPage.has(page)) continue;
    for (const { segment } of segmenter.segment(
      content.replace(/\s+/gu, ' '),
    )) {
      const words = segment.match(/\p{L}[\p{L}\p{M}\p{N}]*/gu) ?? [];
      if (words.length < 12) continue;
      const question = words
        .slice(0, 24)
        .filter((_, i) => i % 2 === 0)
        .join(' ');
      byPage.set(page, { question, page });
      break;
    }
  }
  const pool = [...byPage.values()];
  if (!pool.length) throw Error('no-probes');
  const size = Math.min(pool.length, sampleSize);
  const probes = Array.from(
    { length: size },
    (_, i) => pool[Math.floor(((i + 0.5) * pool.length) / size)],
  );
  return {
    actor,
    works: [{ id, revision, kind: 'OUTPUT', title: '', excerpt: '' }],
    file,
    extraction,
    windows,
    pages: new Set(chunks.map((c) => c.page)).size,
    probes,
  };
}

function summarize(measurements) {
  const ms = measurements.map((m) => m.ms).sort((a, b) => a - b);
  const percentile = (p) => Number(ms[Math.ceil(p * ms.length) - 1].toFixed(1));
  return {
    top1: measurements.filter((m) => m.rank === 1).length,
    inTopK: measurements.filter((m) => m.rank > 0 && m.rank <= limits.pdfPages)
      .length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

async function run() {
  const offset = settings();
  Logger.overrideLogger(false);
  const db = new PrismaService();
  try {
    const [session] =
      await db.$queryRaw`SELECT current_database() AS db,current_setting('transaction_read_only') AS ro`;
    if (session.db !== 'researchos' || session.ro !== 'on')
      throw Error('unexpected-session');
    const { actor, works, file, extraction, windows, pages, probes } =
      await sample(db, offset);
    const pdf = new AssistantPdf(db);
    const persisted = process.env.ASSISTANT_PDF_INDEX === 'true';
    let scoredWindows = 0;
    if (persisted) {
      const score = pdf.embeddings.storedScores.bind(pdf.embeddings);
      pdf.embeddings.storedScores = async (question, vectors, ...args) => {
        const result = await score(question, vectors, ...args);
        scoredWindows += result.length;
        return result;
      };
      // Fail rather than benchmarking a hidden document embedding request.
      pdf.embeddings.scores = pdf.embeddings.documents = async () => {
        throw Error('unexpected-document-inference');
      };
    }
    const lexical = [],
      warm = [];
    let coldCalls = 1;
    const semantic = async (question, coldStart = false) => {
      const start = performance.now();
      const lookup = () =>
        pdf.semantic(actor, works, question, AbortSignal.timeout(95000));
      let result = await lookup();
      // Allow one bounded continuation when the first 90 s run actually
      // exhausted its budget building the index. Don't retry service outages.
      if (
        coldStart &&
        result === undefined &&
        performance.now() - start >= 89000 &&
        pdf.embeddings.stats.misses > 0
      ) {
        coldCalls++;
        result = await lookup();
      }
      const ms = performance.now() - start;
      if (!result?.rows.length) {
        console.error(
          JSON.stringify({
            partial: true,
            ms: Math.round(ms),
            coldCalls,
            cache: pdf.embeddings.stats,
          }),
        );
        throw Error('semantic-unavailable');
      }
      const replayStart = performance.now();
      const replayed = await pdf.replay(actor, works, result.hashes);
      const replayMs = performance.now() - replayStart;
      if (
        replayed.length !== result.rows.length ||
        replayed.some((row, i) => {
          const original = result.rows[i];
          return (
            row.fileId !== file ||
            row.extraction !== extraction ||
            row.page !== original.page ||
            row.chunk !== original.chunk ||
            row.text !== original.text
          );
        })
      )
        throw Error('replay-mismatch');
      return { ms, rows: result.rows, replayMs };
    };
    // Always start with a fresh API instance. Persistent mode should only embed queries.
    const cold = await semantic(probes[0].question, true);
    const replays = [cold.replayMs];
    const before = { ...pdf.embeddings.stats };
    for (const { question, page } of probes) {
      const rank = (rows) =>
        rows.findIndex(
          (row) =>
            row.fileId === file &&
            row.extraction === extraction &&
            row.page === page,
        ) + 1;
      const start = performance.now();
      const rows = await pdf.passages(actor, works, question);
      if (!rows.length) throw Error('lexical-unavailable');
      lexical.push({ ms: performance.now() - start, rank: rank(rows) });
      const result = await semantic(question);
      replays.push(result.replayMs);
      warm.push({ ms: result.ms, rank: rank(result.rows) });
    }
    const after = pdf.embeddings.stats;
    if (persisted && scoredWindows !== windows * (1 + probes.length))
      throw Error('incomplete-index');
    console.log(
      JSON.stringify(
        {
          index: persisted ? 'postgres' : 'memory',
          scoredWindows,
          pages,
          windows,
          queries: probes.length,
          k: limits.pdfPages,
          lexical: summarize(lexical),
          hybridWarm: summarize(warm),
          hybridColdMs: Math.round(cold.ms),
          coldCalls,
          coldCache: before,
          warmCache: {
            hits: after.hits - before.hits,
            misses: after.misses - before.misses,
          },
          replayChecks: replays.length,
          replayMaxMs: Number(Math.max(...replays).toFixed(1)),
        },
        null,
        2,
      ),
    );
  } finally {
    await db.$disconnect();
  }
}

run().catch((error) => {
  const known = [
    'opt-in',
    'unexpected-target',
    'local-embedding-required',
    'invalid-document-offset',
    'unexpected-session',
    'no-eligible-work',
    'no-probes',
    'lexical-unavailable',
    'semantic-unavailable',
    'replay-mismatch',
    'incomplete-index',
  ];
  console.error(
    known.includes(error.message)
      ? error.message
      : 'local-benchmark-unavailable',
  );
  process.exitCode = 1;
});
