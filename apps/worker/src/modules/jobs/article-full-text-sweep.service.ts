import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ARTICLE_FULL_TEXT_EXTRACTORS,
  ARTICLE_FULL_TEXT_JOB,
  BackgroundJobsService,
  PrismaService,
  enqueueArticleFullText,
  reopenJobInTransaction,
  type ArticleFullTextExtractor,
  type Prisma,
} from '@researchos/database';
import {
  ARTICLE_FULL_TEXT_V2_QUEUE,
  articleFullTextScope,
} from '@researchos/queue';
import { resolveArticleFullTextOcr } from './article-full-text-ocr.js';

const intervalMs = 10_000;
const defaultWindow = 20;
const defaultOcrWindow = 5;
const maxWindow = 100;
const cleanupLimit = 100;
// This many storage, parser or OCR outages in this period stop new work.
const pauseFailures = 3;
const pauseMinutes = 5;
// A PARTIAL record runs again after 1, 2 and 4 hours, then stays as it is.
const maxReprocess = 3;

type Tx = Prisma.TransactionClient;

interface BackfillTarget {
  scope: string;
  window: number;
  extractor: ArticleFullTextExtractor;
}

function backfillWindow(
  name: string,
  value: string | undefined,
  fallback: number,
): number {
  const window = Number(value?.trim() || fallback);
  if (!Number.isInteger(window) || window < 0 || window > maxWindow) {
    throw new Error(`${name} must be an integer between 0 and ${maxWindow}`);
  }
  return window;
}

/**
 * Queues files that have no extraction, runs PARTIAL records again and closes
 * records and jobs that can no longer finish.
 */
@Injectable()
export class ArticleFullTextSweepService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ArticleFullTextSweepService.name);
  private readonly embedded: BackfillTarget;
  private readonly ocr: BackfillTarget;
  private readonly ocrEnabled: boolean;
  private readonly hasStorage: boolean;
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private stopping = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(BackgroundJobsService)
    private readonly jobs: BackgroundJobsService,
    @Inject(ConfigService) config: ConfigService,
  ) {
    const prefix = config.get<string>('QUEUE_PREFIX') ?? 'researchos';
    this.embedded = {
      scope: articleFullTextScope(prefix),
      window: backfillWindow(
        'ARTICLE_FULL_TEXT_BACKFILL_WINDOW',
        config.get<string>('ARTICLE_FULL_TEXT_BACKFILL_WINDOW'),
        defaultWindow,
      ),
      extractor: ARTICLE_FULL_TEXT_EXTRACTORS.v1,
    };
    this.ocr = {
      scope: articleFullTextScope(prefix, ARTICLE_FULL_TEXT_V2_QUEUE),
      window: backfillWindow(
        'ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW',
        config.get<string>('ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW'),
        defaultOcrWindow,
      ),
      extractor: ARTICLE_FULL_TEXT_EXTRACTORS.v2,
    };
    this.ocrEnabled = resolveArticleFullTextOcr(config) !== undefined;
    this.hasStorage = Boolean(
      config.get<string>('S3_BUCKET')?.trim() &&
      config.get<string>('S3_REGION')?.trim(),
    );
  }

  onApplicationBootstrap(): void {
    this.schedule(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.active;
  }

  private schedule(delay: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.active = this.sweep()
        .catch((error: unknown) =>
          this.logger.warn(
            `Article full-text sweep failed: ${error instanceof Error ? error.name : 'unknown error'}`,
          ),
        )
        .finally(() => this.schedule(intervalMs));
    }, delay);
    this.timer.unref();
  }

  private async sweep(): Promise<void> {
    // Cleanup never depends on storage, OCR, the window or the backfill pause.
    for (const { scope } of [this.embedded, this.ocr]) {
      await this.repeat(() => this.closeFailedJob(scope));
      await this.repeat(() => this.closeSupersededJob(scope));
    }
    if (!this.hasStorage) return;
    if (this.embedded.window > 0 && !this.stopping) {
      await this.backfill(this.embedded);
    }
    if (this.ocrEnabled && this.ocr.window > 0 && !this.stopping) {
      // Reopened records take their places in the window before new files.
      await this.reprocessPartial();
      if (!this.stopping) await this.backfill(this.ocr);
    }
  }

  private async repeat(step: () => Promise<boolean>): Promise<void> {
    for (let count = 0; count < cleanupLimit && !this.stopping; count++) {
      if (!(await step())) return;
    }
  }

  /**
   * A job can fail without its handler, for example after BullMQ stalls it.
   * One job per transaction keeps the shared lock order: job, file, extraction.
   * A PARTIAL record keeps its text; the reprocess step can reopen its job.
   */
  private closeFailedJob(scope: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // A retry holds the job row, so its new generation is never overwritten.
      const [job] = await tx.$queryRaw<{ id: string }[]>`
        SELECT j.id FROM background_jobs j
        JOIN article_full_text_extractions e ON e.job_id = j.id
        WHERE j.kind = ${ARTICLE_FULL_TEXT_JOB} AND j.queue_prefix = ${scope}
          AND j.status = 'FAILED' AND e.status IN ('PENDING', 'PROCESSING')
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED
      `;
      if (!job) return false;
      await this.shareFile(tx, job.id);
      // The status filter keeps a record that the file removal invalidated.
      await tx.article_full_text_extractions.updateMany({
        where: { job_id: job.id, status: { in: ['PENDING', 'PROCESSING'] } },
        data: { status: 'FAILED', failure_code: 'unavailable' },
      });
      return true;
    });
  }

  /**
   * A newer extractor superseded this record. Closing the open job stops the
   * outbox from turning it into a failed job and a dead letter later.
   */
  private closeSupersededJob(scope: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // SUPERSEDED is final, so the job lock alone keeps this true.
      const [job] = await tx.$queryRaw<{ id: string }[]>`
        SELECT j.id FROM background_jobs j
        JOIN article_full_text_extractions e ON e.job_id = j.id
        WHERE j.kind = ${ARTICLE_FULL_TEXT_JOB} AND j.queue_prefix = ${scope}
          AND j.status = 'PENDING' AND e.status = 'SUPERSEDED'
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED
      `;
      if (!job) return false;
      await tx.background_jobs.update({
        where: { id: job.id },
        data: { status: 'COMPLETED', error_code: null, updated_at: new Date() },
      });
      return true;
    });
  }

  private shareFile(tx: Tx, jobId: string) {
    return tx.$queryRaw<{ id: string; is_available: boolean }[]>`
      SELECT id, is_available FROM output_files
      WHERE id = (
        SELECT file_id FROM article_full_text_extractions
        WHERE job_id = ${jobId}::uuid
      )
      FOR SHARE
    `;
  }

  /**
   * Free places in the window of a scope, or 0 during an outage pause. The
   * advisory lock lets one worker at a time fill the window.
   */
  private async freeSlots(
    tx: Tx,
    { scope, window }: BackfillTarget,
  ): Promise<number> {
    const [lock] = await tx.$queryRaw<[{ locked: boolean }]>`
      SELECT pg_try_advisory_xact_lock(
        hashtextextended(${`backfill:${scope}`}, 0)
      ) AS locked
    `;
    if (!lock.locked) return 0;

    // A claim touches updated_at, so a PARTIAL outage is dated by indexed_at.
    const [load] = await tx.$queryRaw<[{ pending: number; outages: number }]>`
      SELECT
        (SELECT count(*)::int FROM background_jobs
          WHERE kind = ${ARTICLE_FULL_TEXT_JOB}
            AND queue_prefix = ${scope} AND status = 'PENDING') AS pending,
        (SELECT count(*)::int FROM article_full_text_extractions e
          JOIN background_jobs j ON j.id = e.job_id
          WHERE j.queue_prefix = ${scope} AND (
            (e.status = 'FAILED' AND e.failure_code = 'unavailable'
              AND e.updated_at > now() - ${pauseMinutes} * interval '1 minute')
            OR (e.status = 'PARTIAL' AND e.partial_reason = 'ocr_unavailable'
              AND e.indexed_at > now() - ${pauseMinutes} * interval '1 minute')
          )) AS outages
    `;
    if (load.outages >= pauseFailures) return 0;
    return Math.max(window - load.pending, 0);
  }

  /** One record per transaction, in the order: job, file, extraction. */
  private async reprocessPartial(): Promise<void> {
    const { scope, window } = this.ocr;
    // Read without locks; each candidate is checked again under its locks.
    const candidates = await this.prisma.$queryRaw<{ job_id: string }[]>`
      SELECT e.job_id FROM article_full_text_extractions e
      JOIN background_jobs j ON j.id = e.job_id
      JOIN output_files f ON f.id = e.file_id
      WHERE j.kind = ${ARTICLE_FULL_TEXT_JOB} AND j.queue_prefix = ${scope}
        AND j.status IN ('COMPLETED', 'FAILED') AND f.is_available
        AND e.status = 'PARTIAL'
        AND e.partial_reason IN ('ocr_unavailable', 'ocr_page_failed')
        AND e.reprocess_count < ${maxReprocess}
        AND e.indexed_at < now() - power(2, e.reprocess_count) * interval '1 hour'
      ORDER BY e.indexed_at, e.id
      LIMIT ${window}
    `;
    for (const candidate of candidates) {
      if (this.stopping) return;
      if (!(await this.reopen(candidate.job_id))) return;
    }
  }

  /** Returns false when the window has no place left. */
  private reopen(jobId: string): Promise<boolean> {
    const { scope } = this.ocr;
    return this.prisma.$transaction(async (tx) => {
      if ((await this.freeSlots(tx, this.ocr)) < 1) return false;
      // FAILED covers a job that failed outside its handler.
      const [job] = await tx.$queryRaw<{ id: string; generation: number }[]>`
        SELECT id, generation FROM background_jobs
        WHERE id = ${jobId}::uuid AND kind = ${ARTICLE_FULL_TEXT_JOB}
          AND queue_prefix = ${scope} AND status IN ('COMPLETED', 'FAILED')
        FOR UPDATE SKIP LOCKED
      `;
      if (!job) return true;
      const [file] = await this.shareFile(tx, job.id);
      if (!file?.is_available) return true;
      await tx.$queryRaw`
        SELECT id FROM article_full_text_extractions
        WHERE file_id = ${file.id}::uuid
        ORDER BY id FOR UPDATE
      `;
      const count = await tx.$executeRaw`
        UPDATE article_full_text_extractions
        SET attempts = 0, reprocess_count = reprocess_count + 1
        WHERE job_id = ${job.id}::uuid AND status = 'PARTIAL'
          AND partial_reason IN ('ocr_unavailable', 'ocr_page_failed')
          AND reprocess_count < ${maxReprocess}
          AND indexed_at < now() - power(2, reprocess_count) * interval '1 hour'
      `;
      if (count === 1) await reopenJobInTransaction(tx, job);
      return true;
    });
  }

  private async backfill(target: BackfillTarget): Promise<void> {
    const { rank } = target.extractor;
    await this.prisma.$transaction(
      async (tx) => {
        const slots = await this.freeSlots(tx, target);
        if (slots <= 0) return;

        // The share lock lasts until the job commits. A removal waits for it and
        // then invalidates the new record. A searchable record of a newer
        // extractor makes an older one useless; any other record of it does not.
        const files = await tx.$queryRaw<{ id: string; uploaded_by: string }[]>`
          SELECT f.id, f.uploaded_by FROM output_files f
          WHERE f.is_available
            AND EXISTS (
              SELECT 1 FROM article_creation_uploads u
              WHERE u.consumed_file_id = f.id
            )
            AND EXISTS (
              SELECT 1 FROM output_revision_files rf
              JOIN output_revisions r ON r.id = rf.revision_id
              WHERE rf.file_id = f.id AND r.output_type = 'ARTICLE'
            )
            AND NOT EXISTS (
              SELECT 1 FROM article_full_text_extractions e
              WHERE e.file_id = f.id AND (
                e.extractor_rank = ${rank} OR (
                  e.extractor_rank > ${rank}
                  AND e.status IN ('INDEXED', 'PARTIAL')
                )
              )
            )
          ORDER BY f.uploaded_at, f.id
          LIMIT ${slots} FOR SHARE OF f SKIP LOCKED
        `;
        for (const file of files) {
          await enqueueArticleFullText(
            tx,
            this.jobs,
            { id: file.id, uploadedBy: file.uploaded_by },
            target.scope,
            target.extractor,
          );
        }
      },
      { timeout: 30_000 },
    );
  }
}
