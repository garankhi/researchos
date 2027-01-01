import { createHash } from 'node:crypto';
import { PdfEmbeddings } from './pdf-embeddings.js';
import { pdfSubqueries, rankPdfAspects } from './pdf-ranking.js';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaService, pdfIndexVersion } from '@researchos/database';
import { readDatabaseFailure } from '../../common/errors/database-errors.js';
import { limits } from './assistant-limits.js';
import type { SearchSource } from './assistant-search.js';
import type { ListRequest } from './list-plan.js';
import {
  embeddingTimeout,
  rankPaperVectors,
  type PaperWindow,
} from './paper-vector.js';

/** Internal evidence only. Never serialize this object as an API source. */
export type PdfPassage = SearchSource & {
  fileId: string;
  page: number;
  chunk: number;
  windowStart?: number;
  extraction: string;
  partial: boolean;
  ocr: boolean;
  text: string;
};

function queryTerms(question: string) {
  // Keep model/user text out of the tsquery grammar. Only this code supplies
  // operators. Terms may occur on different pages and in different languages.
  const tokens = question
    .toLowerCase()
    .normalize('NFC')
    .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu);
  if (!tokens) return null;
  return [...new Set(tokens)].slice(0, limits.pdfTerms).join(' | ');
}

type PassageRow = Pick<
  PdfPassage,
  | 'id'
  | 'fileId'
  | 'extraction'
  | 'page'
  | 'chunk'
  | 'windowStart'
  | 'ocr'
  | 'partial'
  | 'text'
>;

type PaperFilter = Pick<ListRequest, 'fromYear' | 'toYear' | 'hasPdf'>;

function permittedFiles(actor: string, works: SearchSource[] | PaperFilter) {
  const selected = Array.isArray(works)
    ? Prisma.sql`VALUES ${Prisma.join(
        works.map(
          (work, index) =>
            Prisma.sql`(${index}::int, ${work.id}::uuid, ${work.revision}::uuid, ${work.fileId ?? null}::uuid)`,
        ),
      )}`
    : Prisma.sql`
      SELECT 0, v.entity_id, v.revision_id, NULL::uuid
      FROM visible_search_index(${actor}::uuid) v
      JOIN research_outputs o ON o.id = v.entity_id AND o.current_release_id = v.revision_id
      JOIN output_revisions r ON r.id = v.revision_id AND r.output_id = o.id
      WHERE v.entity_type = 'OUTPUT' AND o.sharing_status = 'SHARED'
        AND r.publication_status = 'PUBLISHED'
        ${works.fromYear === null ? Prisma.empty : Prisma.sql`AND r.publication_year >= ${works.fromYear}`}
        ${works.toYear === null ? Prisma.empty : Prisma.sql`AND r.publication_year <= ${works.toYear}`}`;
  // Authorize both the output and its file before ranking.
  return Prisma.sql`
    WITH selected(ord, id, revision, selected_file) AS (${selected}),
    permitted AS MATERIALIZED (
      SELECT s.ord, s.id, s.revision, f.id AS "fileId", e.id AS extraction, e.status = 'PARTIAL' AS partial
      FROM selected s
      JOIN research_outputs o ON o.id = s.id AND o.current_release_id = s.revision
      JOIN output_revisions r ON r.id = s.revision AND r.output_id = s.id
      JOIN output_revision_files rf ON rf.revision_id = r.id AND rf.output_id = s.id
      JOIN output_files f ON f.id = rf.file_id AND f.output_id = s.id
        AND (s.selected_file IS NULL OR f.id = s.selected_file)
      JOIN article_full_text_extractions e ON e.file_id = f.id
      WHERE r.output_type = 'ARTICLE' AND r.released_at IS NOT NULL
        AND f.is_available AND f.mime_type = 'application/pdf'
        AND e.status IN ('INDEXED', 'PARTIAL')
        AND can_view_output(${actor}::uuid, o.id)
        AND can_view_output_file(${actor}::uuid, f.id)
    )`;
}
function passageQuery(actor: string, works: SearchSource[], question: string) {
  // Don't let a single page with many chunks exhaust the candidate budget.
  // Break ties across bands of pages. Even an empty or unmatched query samples
  // the document rather than taking only its opening pages.
  return Prisma.sql`${permittedFiles(actor, works)}, terms AS (SELECT to_tsquery('simple', ${queryTerms(question)}) AS q),
    best_chunk AS (
      SELECT DISTINCT ON (p.ord, p."fileId", c.page_number) p.*,
             c.page_number AS page, c.chunk_no AS chunk, c.text_source = 'ocr' AS ocr,
             c.content, coalesce(ts_rank(c.content_tsv, t.q), 0) AS relevance
      FROM permitted p JOIN article_full_text_chunks c ON c.extraction_id = p.extraction
      CROSS JOIN terms t
      WHERE btrim(c.content) <> ''
      ORDER BY p.ord, p."fileId", c.page_number, relevance DESC, c.chunk_no
    ), bands AS (
      SELECT *, ntile(${limits.pdfPages}::int) OVER (PARTITION BY ord ORDER BY "fileId", page) AS band
      FROM best_chunk
    ), diversified AS (
      SELECT *, row_number() OVER (PARTITION BY ord, band ORDER BY relevance DESC, "fileId", page) AS within_band
      FROM bands
    ), candidates AS (
      SELECT *, row_number() OVER (PARTITION BY ord ORDER BY relevance DESC, within_band, band) AS priority
      FROM diversified
    ), passages AS (
      SELECT c.ord, c.id, c."fileId", c.extraction, c.page, c.chunk, c.ocr, c.partial,
             c.priority, off, substring(c.content FROM off FOR ${limits.pdfChars}::int) AS snippet
      FROM candidates c
      CROSS JOIN LATERAL generate_series(1, greatest(length(c.content) - ${limits.pdfOverlap}::int, 1),
        ${limits.pdfChars - limits.pdfOverlap}::int) AS offsets(off)
      WHERE c.priority <= ${limits.pdfCandidates}
    ), pages AS (
      SELECT DISTINCT ON (ord, "fileId", page) p.*,
             coalesce(ts_rank(to_tsvector('simple', snippet), t.q), 0) AS score
      FROM passages p CROSS JOIN terms t
      WHERE btrim(snippet) <> ''
      ORDER BY ord, "fileId", page, score DESC, priority, off
    ), unique_text AS (
      SELECT DISTINCT ON (ord, snippet) * FROM pages
      ORDER BY ord, snippet, priority
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY ord ORDER BY score DESC, priority) AS rank
      FROM unique_text
    )
    SELECT id, "fileId", extraction, page, chunk, ocr, partial, off AS "windowStart", snippet AS text
    FROM ranked WHERE rank <= ${limits.pdfPages} ORDER BY ord, rank
  `;
}

// Limit the whole comparison, never silently rank the first N windows of a long paper.
const maxWindows = 512;
type Candidate = PdfPassage & {
  lexical?: number;
  vector?: Uint8Array | null;
  indexVersion?: string | null;
};
// Preserve incomplete windows so an index update never silently biases a ranking.
function windowSource(indexed: boolean) {
  const join = indexed
    ? Prisma.sql`LEFT JOIN article_pdf_embeddings v ON
    (v.extraction_id,v.page_number,v.chunk_no,v.window_start)=(c.extraction_id,c.page_number,c.chunk_no,off)
    AND v.content_hash=sha256(convert_to(snippet,'UTF8'))`
    : Prisma.empty;
  return Prisma.sql`
 FROM permitted p JOIN article_full_text_chunks c ON c.extraction_id=p.extraction
 CROSS JOIN LATERAL generate_series(1,greatest(length(c.content)-${limits.pdfOverlap}::int,1),${limits.pdfChars - limits.pdfOverlap}::int) AS offsets(off)
 CROSS JOIN LATERAL (SELECT substring(c.content FROM off FOR ${limits.pdfChars}::int) AS snippet) AS window_text
 ${join}
 WHERE btrim(c.content)<>''`;
}
function windowsQuery(
  actor: string,
  works: SearchSource[],
  query?: string,
  indexed = false,
) {
  const fields = indexed
    ? Prisma.sql`, v.vector,v.index_version AS "indexVersion"`
    : Prisma.empty;
  const lexical = query && queryTerms(query);
  // Plain tsvectors have weight D (0.1 by default). Use unit weights so
  // lexical relevance can be combined directly with cosine similarity.
  const score = lexical
    ? Prisma.sql`, ts_rank('{1,1,1,1}'::real[],to_tsvector('simple',snippet),to_tsquery('simple',${lexical})) AS lexical`
    : Prisma.empty;
  return Prisma.sql`${permittedFiles(actor, works)}
 SELECT p.id, p."fileId",p.extraction,p.partial,c.page_number AS page,c.chunk_no AS chunk,
        c.text_source='ocr' AS ocr,off AS "windowStart",snippet AS text ${score} ${fields}
 ${windowSource(indexed)}
 ORDER BY p.ord,p."fileId",c.page_number,c.chunk_no,off
 LIMIT ${maxWindows + 1}`;
}

export type PassagePosition = [
  extraction: string,
  page: number,
  chunk: number,
  start: number,
];

export function validPassagePositions(
  value: unknown,
  count: number,
): value is PassagePosition[] {
  return (
    Array.isArray(value) &&
    value.length === count &&
    value.every(
      (p: unknown) =>
        Array.isArray(p) &&
        p.length === 4 &&
        typeof p[0] === 'string' &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(p[0]) &&
        p
          .slice(1)
          .every(
            (n: unknown) =>
              typeof n === 'number' &&
              Number.isInteger(n) &&
              n >= 1 &&
              n <= 2147483647,
          ) &&
        (p[3] - 1) % (limits.pdfChars - limits.pdfOverlap) === 0,
    )
  );
}

export function passagePositions(rows: PdfPassage[]) {
  const positions = rows.map((p) => [
    p.extraction,
    p.page,
    p.chunk,
    p.windowStart,
  ]);
  return validPassagePositions(positions, rows.length) ? positions : undefined;
}

// A lexical hit may be far beyond the bounded semantic ranking scan.
// Coordinates only select candidates. Recheck the release and ACL first,
// then verify the original ordered hashes before using any returned text.
function pinnedQuery(
  actor: string,
  works: SearchSource[],
  positions: PassagePosition[],
) {
  const pins = positions.map(
    ([extraction, page, chunk, start]) =>
      Prisma.sql`(${extraction}::uuid, ${page}::int, ${chunk}::int, ${start}::int)`,
  );
  return Prisma.sql`${permittedFiles(actor, works)},
    pins(extraction, page, chunk, off) AS (VALUES ${Prisma.join(pins)})
    SELECT p.id, p."fileId", p.extraction, p.partial, w.page, w.chunk, w.off AS "windowStart",
           c.text_source = 'ocr' AS ocr, substring(c.content FROM w.off FOR ${limits.pdfChars}::int) AS text
    FROM permitted p JOIN pins w ON w.extraction = p.extraction
    JOIN article_full_text_chunks c ON (c.extraction_id,c.page_number,c.chunk_no) = (w.extraction,w.page,w.chunk)
    WHERE w.off <= greatest(length(c.content) - ${limits.pdfOverlap}::int, 1)
      AND btrim(c.content) <> ''`;
}

// PARTIAL extractions can be republished under the same ID. Compare each
// authorized window in the same statement as the final availability check.
function requirePassages(rows?: PdfPassage[]) {
  if (!rows?.length) return Prisma.empty;
  const positions = passagePositions(rows);
  if (!positions) return Prisma.sql`AND false`;
  const pins = positions.map(([extraction, page, chunk, start], i) => {
    const row = rows[i];
    const digest = createHash('sha256').update(row.text).digest('hex');
    return Prisma.sql`(${row.id}::uuid, ${row.fileId}::uuid, ${extraction}::uuid,
      ${page}::int, ${chunk}::int, ${start}::int, ${row.partial}::boolean, ${row.ocr}::boolean, ${digest}::text)`;
  });
  return Prisma.sql`AND NOT EXISTS (
    SELECT FROM (VALUES ${Prisma.join(pins)}) AS w(id, file_id, extraction, page, chunk, off, partial, ocr, digest)
    WHERE NOT EXISTS (
      SELECT FROM permitted p
      JOIN article_full_text_chunks c ON c.extraction_id = p.extraction
      WHERE (p.id, p."fileId", p.extraction, p.partial) = (w.id, w.file_id, w.extraction, w.partial)
        AND (c.page_number, c.chunk_no, c.text_source = 'ocr') = (w.page, w.chunk, w.ocr)
        AND w.off <= greatest(length(c.content) - ${limits.pdfOverlap}::int, 1)
        AND btrim(c.content) <> ''
        AND sha256(convert_to(substring(c.content FROM w.off FOR ${limits.pdfChars}::int), 'UTF8')) = decode(w.digest, 'hex')
    )
  )`;
}

export function passageHash(row: PdfPassage) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        row.id,
        row.revision,
        row.fileId,
        row.extraction,
        row.page,
        row.chunk,
        row.partial,
        row.ocr,
        row.text,
      ]),
    )
    .digest('hex');
}

export function passagesDigest(rows: PdfPassage[]) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        rows.map((p) => [
          p.id,
          p.revision,
          p.fileId,
          p.extraction,
          p.page,
          p.chunk,
          p.partial,
          p.ocr,
          p.text,
        ]),
      ),
    )
    .digest('hex');
}

@Injectable()
export class AssistantPdf {
  private readonly logger = new Logger(AssistantPdf.name);
  private scanningPapers = false;
  readonly embeddings = new PdfEmbeddings();
  constructor(private readonly db: PrismaService) {}

  private readRows<T>(query: Prisma.Sql) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${limits.sqlMs + 'ms'}, true)`;
        return tx.$queryRaw<T[]>(query);
      },
      { maxWait: limits.txWaitMs, timeout: limits.txMs },
    );
  }

  async rankPapers(
    actor: string,
    question: string,
    signal: AbortSignal,
    filter: PaperFilter,
  ): Promise<string[]> {
    signal.throwIfAborted();
    if (filter.hasPdf === false) return [];
    // Keyword results still answer, so only the log shows that this was skipped.
    const lexicalOnly = (reason: string) =>
      this.logger.log({
        event: 'assistant.retrieval',
        scope: 'papers',
        mode: 'lexical',
        reason,
      });
    if (this.scanningPapers) {
      lexicalOnly('busy');
      return [];
    }
    // Bound memory before fetching vectors, not just while the CPU is busy.
    this.scanningPapers = true;
    try {
      // No raw PDF text crosses the database boundary. Revalidation reuses the
      // exact same ACL, window boundaries and content hashes without the vectors.
      return await rankPaperVectors(
        question,
        signal,
        this.embeddings,
        (vectors, take) =>
          this.readRows<PaperWindow>(Prisma.sql`
        ${permittedFiles(actor, filter)}
        SELECT p.id, v.index_version AS "indexVersion",
          concat_ws(':',p.id,p.revision,p.extraction,c.page_number,c.chunk_no,off,encode(v.content_hash,'hex')) AS key
          ${vectors ? Prisma.sql`, v.vector` : Prisma.empty}
        ${windowSource(true)}
        LIMIT ${take}`),
        lexicalOnly,
      );
    } finally {
      this.scanningPapers = false;
    }
  }

  // Hashes pin the evidence order for citation replay, even after an API restart
  // or a model upgrade. They never replace the permission-filtered database read.
  async replay(
    actor: string,
    works: SearchSource[],
    hashes: string[],
    maxHashes = limits.pdfPages * works.length,
    positions?: PassagePosition[],
  ): Promise<PdfPassage[]> {
    const cap = Math.min(maxHashes, maxWindows);
    if (
      !works.length ||
      works.length > limits.agentPdfReads * limits.pdfWorks ||
      new Set(works.map((w) => w.id)).size !== works.length ||
      (positions !== undefined &&
        !validPassagePositions(positions, hashes.length)) ||
      !hashes.length ||
      hashes.length > cap ||
      new Set(hashes).size !== hashes.length
    )
      return [];
    const indexed = new Map<string, PdfPassage>();
    // A single agent answer can accumulate several valid three-paper reads.
    for (let i = 0; i < works.length; i += limits.pdfWorks) {
      const batch = works.slice(i, i + limits.pdfWorks);
      const current = await this.read(actor, batch, { positions });
      if (!current.length) return [];
      for (const row of current) indexed.set(passageHash(row), row);
    }
    const rows: PdfPassage[] = [];
    for (const hash of hashes) {
      const row = indexed.get(hash);
      if (!row) return [];
      rows.push(row);
    }
    if (works.some((work) => !rows.some((row) => row.id === work.id)))
      return [];
    return rows;
  }

  async semantic(
    actor: string,
    works: SearchSource[],
    question: string,
    signal: AbortSignal,
    currentQuestion = question,
  ) {
    if (process.env.ASSISTANT_PDF_SEMANTIC !== 'true') return;
    signal.throwIfAborted();
    const indexed = process.env.ASSISTANT_PDF_INDEX === 'true';
    let candidates: Candidate[];
    try {
      candidates = await this.read(actor, works, {
        rankQuery: question,
        indexed,
      });
    } catch (error) {
      signal.throwIfAborted();
      // During rollout the optional index table may not exist yet. The lexical
      // path runs its own authorization checks in a new read-only transaction.
      if (!indexed || readDatabaseFailure(error)?.sqlState !== '42P01')
        throw error;
      this.logger.log({
        event: 'assistant.retrieval',
        mode: 'lexical',
        reason: 'index_unavailable',
      });
      return;
    }
    signal.throwIfAborted();
    if (!candidates.length) return { rows: [], hashes: [] };
    if (candidates.length > maxWindows) {
      this.logger.log({
        event: 'assistant.retrieval',
        mode: 'lexical',
        reason: 'oversize',
      });
      return;
    }
    const started = performance.now();
    const timeoutSignal = embeddingTimeout();
    const before = this.embeddings.stats;
    let scores: number[];
    const aspects: number[][] = [];
    try {
      const deadline = AbortSignal.any([signal, timeoutSignal]);
      let score: (query: string) => Promise<number[]>;
      if (indexed) {
        const vectors: Uint8Array[] = [];
        const version = candidates[0].indexVersion;
        for (const row of candidates) {
          if (!row.vector || !version || row.indexVersion !== version) {
            this.logger.log({
              event: 'assistant.retrieval',
              mode: 'lexical',
              reason: 'index_pending',
            });
            return;
          }
          vectors.push(row.vector);
        }
        const digest = await this.embeddings.digest(deadline);
        if (version !== pdfIndexVersion(digest)) {
          this.logger.log({
            event: 'assistant.retrieval',
            mode: 'lexical',
            reason: 'index_version',
          });
          return;
        }
        score = (query) =>
          this.embeddings.storedScores(query, vectors, digest, deadline);
      } else {
        const windows = candidates.map((row) => ({
          key: passageHash(row),
          text: row.text,
        }));
        score = (query) => this.embeddings.scores(query, windows, deadline);
      }
      scores = await score(question);
      // Reuse the same authorized windows and one local CPU deadline across
      // all papers. An optional clause must never discard a good full ranking.
      if (
        works.some(
          (work) =>
            candidates.filter((row) => row.id === work.id).length >
            limits.pdfPages,
        )
      ) {
        try {
          for (const subquery of pdfSubqueries(
            currentQuestion,
            limits.pdfPages,
          )) {
            aspects.push(await score(subquery));
          }
        } catch {
          signal.throwIfAborted();
          aspects.length = 0;
        }
      }
    } catch {
      signal.throwIfAborted();
      this.logger.log({
        event: 'assistant.retrieval',
        mode: 'lexical',
        reason: timeoutSignal.aborted ? 'timeout' : 'unavailable',
        durationMs: Math.round(performance.now() - started),
      });
      return;
    }
    signal.throwIfAborted();
    const hashes: string[] = [];
    for (const work of works) {
      const pages = new Set<string>(),
        texts = new Set<string>();
      const windows = candidates
        .map((row, i) => ({ row, i }))
        .filter(({ row }) => row.id === work.id);
      const ranked = rankPdfAspects(
        windows.map(({ i }) => scores[i]),
        windows.map(({ row }) => row.lexical ?? 0),
        aspects.map((values) => windows.map(({ i }) => values[i])),
        limits.pdfPages,
      );
      for (const index of ranked) {
        const { row } = windows[index];
        const page = row.fileId + ':' + row.page;
        if (pages.has(page) || texts.has(row.text) || !row.text.trim())
          continue;
        pages.add(page);
        texts.add(row.text);
        hashes.push(passageHash(row));
        if (pages.size === limits.pdfPages) break;
      }
      if (!pages.size) return;
    }
    // CPU inference can take seconds. Re-authorize after ranking and before synthesis.
    const rows = await this.replay(actor, works, hashes);
    signal.throwIfAborted();
    this.logger.log({
      event: 'assistant.retrieval',
      mode: 'hybrid',
      aspects: aspects.length,
      index: indexed ? 'postgres' : 'memory',
      durationMs: Math.round(performance.now() - started),
      hits: indexed
        ? candidates.length
        : this.embeddings.stats.hits - before.hits,
      misses: this.embeddings.stats.misses - before.misses,
      verified: rows.length > 0,
    });
    return { rows, hashes };
  }

  // Availability is a UI hint only. Re-run the same checks on every analysis.
  async available(
    actor: string,
    rows: SearchSource[],
    required?: PdfPassage[],
  ) {
    return new Set((await this.availableInfo(actor, rows, required)).keys());
  }

  /**
   * Returns permitted indexed PDFs along with page count metadata. Never leaks
   * the existence or page count of files the caller cannot access.
   */
  async availableInfo(
    actor: string,
    rows: SearchSource[],
    required?: PdfPassage[],
  ) {
    const works = rows.filter((w) => w.kind === 'OUTPUT' && w.revision);
    if (!works.length) return new Map<string, { pageCount: number | null }>();
    const files = await this.readRows<{
      id: string;
      pageCount: number | null;
    }>(Prisma.sql`
      ${permittedFiles(actor, works)}, readable AS (
        SELECT id, extraction FROM permitted p
        WHERE EXISTS (SELECT FROM article_full_text_chunks c
          WHERE c.extraction_id=p.extraction AND btrim(c.content)<>'')
      )
      SELECT DISTINCT ON (p.id) p.id, e.page_count AS "pageCount"
      FROM readable p
      JOIN article_full_text_extractions e ON e.id = p.extraction
      WHERE TRUE ${requirePassages(required)}
      ORDER BY p.id, e.page_count DESC NULLS LAST
    `);
    return new Map(files.map((f) => [f.id, { pageCount: f.pageCount }]));
  }

  /**
   * Retrieves authorized PDF passages using hybrid semantic+lexical ranking when
   * enabled and healthy, falling back cleanly to lexical retrieval otherwise.
   */
  async readPassages(
    actor: string,
    works: SearchSource[],
    query: string,
    signal: AbortSignal,
  ): Promise<{
    rows: PdfPassage[];
    hashes: string[];
    mode: 'hybrid' | 'lexical';
  }> {
    if (process.env.ASSISTANT_PDF_SEMANTIC === 'true') {
      const semantic = await this.semantic(actor, works, query, signal);
      signal.throwIfAborted();
      if (semantic?.rows.length) {
        return {
          rows: semantic.rows,
          hashes: semantic.hashes,
          mode: 'hybrid',
        };
      }
    }
    const rows = await this.passages(actor, works, query);
    return {
      rows,
      hashes: rows.map(passageHash),
      mode: 'lexical',
    };
  }

  passages(actor: string, works: SearchSource[], question: string) {
    return this.read(actor, works, { question });
  }

  private async read(
    actor: string,
    works: SearchSource[],
    {
      question,
      rankQuery,
      indexed = false,
      positions,
    }: {
      question?: string;
      rankQuery?: string;
      indexed?: boolean;
      positions?: PassagePosition[];
    },
  ): Promise<Candidate[]> {
    if (
      works.length < 1 ||
      works.length > limits.pdfWorks ||
      works.some((w) => w.kind !== 'OUTPUT' || !w.revision) ||
      new Set(works.map((w) => w.id)).size !== works.length
    )
      return [];

    const rows = await this.readRows<PassageRow>(
      positions
        ? pinnedQuery(actor, works, positions)
        : question === undefined
          ? windowsQuery(actor, works, rankQuery, indexed)
          : passageQuery(actor, works, question),
    );

    // A partial comparison must not silently turn into a single-paper answer.
    if (
      (question !== undefined || rows.length <= maxWindows) &&
      works.some((w) => !rows.some((r) => r.id === w.id))
    )
      return [];
    return works.flatMap((work) =>
      rows
        .filter((row) => row.id === work.id)
        .map((row) => ({
          ...row,
          kind: work.kind,
          title: work.title,
          revision: work.revision,
          excerpt: work.excerpt,
          authors: work.authors,
          year: work.year,
          outputGroup: work.outputGroup,
        })),
    );
  }
}
