import {
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  Prisma,
  PrismaService,
  PdfEmbeddings,
  encodePdfVector,
  pdfIndexVersion,
  pdfWindowChars,
  pdfWindowOverlap,
} from '@researchos/database';

const reconcileMs = 60_000;
const inferenceMs = 60_000;
const leaseMs = inferenceMs + 30_000;
const batchSize = 2;

type Claim = {
  extraction_id: string;
  page_number: number;
  chunk_no: number;
  window_start: number;
  lease_token: string;
  snippet: string;
};

// The worker has no user context. Only live, released articles can enter the
// private index. The API separately checks the caller's output and file access.
const eligible = Prisma.sql`EXISTS (
  SELECT FROM article_full_text_extractions e
  JOIN output_files f ON f.id=e.file_id
  JOIN output_revision_files rf ON rf.file_id=f.id AND rf.output_id=f.output_id
  JOIN research_outputs o ON o.id=rf.output_id AND o.current_release_id=rf.revision_id
  JOIN output_revisions r ON r.id=rf.revision_id AND r.output_id=o.id
  WHERE e.id=c.extraction_id AND e.status IN ('INDEXED','PARTIAL')
    AND f.is_available AND f.mime_type='application/pdf'
    AND r.output_type='ARTICLE' AND r.released_at IS NOT NULL
)`;

const sameContent = Prisma.sql`d.content_hash=sha256(convert_to(
  substring(c.content FROM d.window_start FOR ${pdfWindowChars}::int),'UTF8'
))`;

@Injectable()
export class PdfEmbeddingIndexService implements OnModuleInit, OnModuleDestroy {
  readonly embeddings = new PdfEmbeddings();
  private readonly logger = new Logger(PdfEmbeddingIndexService.name);
  private readonly shutdown = new AbortController();
  private active?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private version?: string;
  private nextScan = 0;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.ASSISTANT_PDF_INDEX === 'true') this.schedule(0);
  }

  async onModuleDestroy() {
    this.shutdown.abort();
    clearTimeout(this.timer);
    await this.active;
  }

  private schedule(delay: number) {
    if (this.shutdown.signal.aborted) return;
    this.timer = setTimeout(() => {
      this.active = this.maintain()
        .then((worked) => this.schedule(worked ? 100 : 10_000))
        .catch(() => {
          if (!this.shutdown.signal.aborted)
            this.logger.warn('PDF indexing unavailable. Will retry.');
          this.schedule(10_000);
        });
    }, delay);
    this.timer.unref();
  }

  async maintain(): Promise<boolean> {
    if (
      process.env.ASSISTANT_PDF_INDEX !== 'true' ||
      this.shutdown.signal.aborted
    )
      return false;
    const digest = await this.embeddings.digest(
      AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(5_000)]),
    );
    const version = pdfIndexVersion(digest);
    if (this.version !== version || Date.now() >= this.nextScan) {
      await this.reconcile(version);
      this.version = version;
      this.nextScan = Date.now() + reconcileMs;
    }

    const rows = await this.claim(version);
    if (!rows.length) return false;
    // The claim is already committed. Never keep row locks while using the CPU.
    let vectors: Float32Array[];
    try {
      vectors = await this.embeddings.documents(
        rows.map((row) => row.snippet),
        digest,
        AbortSignal.any([
          this.shutdown.signal,
          AbortSignal.timeout(inferenceMs),
        ]),
      );
      if (vectors.length !== rows.length)
        throw Error('Incomplete embedding batch');
    } catch {
      await this.prisma.$executeRaw`
        UPDATE article_pdf_embeddings SET lease_token=NULL,
          attempts=attempts+1,
          next_attempt_at=now() + interval '15 seconds' * power(2,least(attempts,8))
        WHERE lease_token IN (${Prisma.join(rows.map((row) => Prisma.sql`${row.lease_token}::uuid`))})
          AND index_version=${version}
      `;
      throw Error('PDF embedding batch failed');
    }
    for (const [i, row] of rows.entries()) {
      // Replacements, revocations and reclaimed leases invalidate late results.
      await this.prisma.$executeRaw`
        UPDATE article_pdf_embeddings d SET vector=${encodePdfVector(vectors[i])}::bytea,
          lease_token=NULL, attempts=0
        FROM article_full_text_chunks c
        WHERE d.extraction_id=${row.extraction_id}::uuid AND d.page_number=${row.page_number}
          AND d.chunk_no=${row.chunk_no} AND d.window_start=${row.window_start}
          AND d.lease_token=${row.lease_token}::uuid AND d.index_version=${version}
          AND (c.extraction_id,c.page_number,c.chunk_no)=(d.extraction_id,d.page_number,d.chunk_no)
          AND ${eligible} AND ${sameContent}
      `;
    }
    return true;
  }

  async reconcile(version: string) {
    // Keep successful vectors and active leases across restarts. The periodic
    // sweep also catches releases of files extracted before publication.
    await this.prisma.$executeRaw`
      WITH desired AS MATERIALIZED (
        SELECT c.extraction_id,c.page_number,c.chunk_no,off AS window_start,
          sha256(convert_to(substring(c.content FROM off FOR ${pdfWindowChars}::int),'UTF8')) AS content_hash
        FROM article_full_text_chunks c
        CROSS JOIN LATERAL generate_series(1,greatest(length(c.content)-${pdfWindowOverlap}::int,1),
          ${pdfWindowChars - pdfWindowOverlap}::int) AS offsets(off)
        WHERE btrim(c.content)<>'' AND ${eligible}
      ), obsolete AS (
        DELETE FROM article_pdf_embeddings d WHERE NOT EXISTS (
          SELECT FROM desired w WHERE (w.extraction_id,w.page_number,w.chunk_no,w.window_start)=
            (d.extraction_id,d.page_number,d.chunk_no,d.window_start)
        )
      )
      INSERT INTO article_pdf_embeddings AS d
        (extraction_id,page_number,chunk_no,window_start,index_version,content_hash)
      SELECT extraction_id,page_number,chunk_no,window_start,${version},content_hash FROM desired w
      -- Avoid locking every completed or in-flight entry on an unchanged sweep.
      WHERE NOT EXISTS (
        SELECT FROM article_pdf_embeddings existing
        WHERE (existing.extraction_id,existing.page_number,existing.chunk_no,existing.window_start)=
              (w.extraction_id,w.page_number,w.chunk_no,w.window_start)
          AND existing.index_version=${version} AND existing.content_hash=w.content_hash
      )
      ORDER BY extraction_id,page_number,chunk_no,window_start
      ON CONFLICT (extraction_id,page_number,chunk_no,window_start) DO UPDATE SET
        index_version=excluded.index_version, content_hash=excluded.content_hash,
        lease_token=NULL, attempts=0, vector=NULL, next_attempt_at=now()
      WHERE d.index_version<>excluded.index_version OR d.content_hash<>excluded.content_hash
    `;
  }

  private claim(version: string) {
    return this.prisma.$queryRaw<Claim[]>`
      WITH batch AS (
        SELECT d.extraction_id,d.page_number,d.chunk_no,d.window_start,
          substring(c.content FROM d.window_start FOR ${pdfWindowChars}::int) AS snippet
        FROM article_pdf_embeddings d
        JOIN article_full_text_chunks c USING (extraction_id,page_number,chunk_no)
        WHERE d.vector IS NULL AND d.index_version=${version}
          AND d.next_attempt_at<=now() AND ${eligible} AND ${sameContent}
        ORDER BY d.next_attempt_at,d.extraction_id,d.page_number,d.chunk_no,d.window_start
        LIMIT ${batchSize} FOR UPDATE OF d SKIP LOCKED
      )
      UPDATE article_pdf_embeddings d SET lease_token=gen_random_uuid(),
        next_attempt_at=now()+${leaseMs} * interval '1 millisecond'
      FROM batch b
      WHERE (d.extraction_id,d.page_number,d.chunk_no,d.window_start)=
        (b.extraction_id,b.page_number,b.chunk_no,b.window_start)
      RETURNING d.extraction_id,d.page_number,d.chunk_no,d.window_start,d.lease_token,b.snippet
    `;
  }
}
