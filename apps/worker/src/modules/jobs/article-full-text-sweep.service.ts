import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ARTICLE_FULL_TEXT_EXTRACTOR,
  ARTICLE_FULL_TEXT_JOB,
  BackgroundJobsService,
  PrismaService,
  enqueueArticleFullText,
} from '@researchos/database';
import { articleFullTextScope } from '@researchos/queue';

const intervalMs = 10_000;
const defaultWindow = 20;
const maxWindow = 100;
const cleanupLimit = 100;
// This many storage or parser outages in this period stop new backfill work.
const pauseFailures = 3;
const pauseMinutes = 5;

function backfillWindow(value: string | undefined): number {
  const window = Number(value?.trim() || defaultWindow);
  if (!Number.isInteger(window) || window < 0 || window > maxWindow) {
    throw new Error(
      `ARTICLE_FULL_TEXT_BACKFILL_WINDOW must be an integer between 0 and ${maxWindow}`,
    );
  }
  return window;
}

/** Queues files that have no extraction and closes records of failed jobs. */
@Injectable()
export class ArticleFullTextSweepService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ArticleFullTextSweepService.name);
  private readonly scope: string;
  private readonly window: number;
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
    this.scope = articleFullTextScope(
      config.get<string>('QUEUE_PREFIX') ?? 'researchos',
    );
    this.window = backfillWindow(
      config.get<string>('ARTICLE_FULL_TEXT_BACKFILL_WINDOW'),
    );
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
    // Cleanup never depends on storage, the window or the backfill pause.
    for (let count = 0; count < cleanupLimit && !this.stopping; count++) {
      if (!(await this.closeFailedJob())) break;
    }
    if (this.window > 0 && this.hasStorage && !this.stopping) {
      await this.backfill();
    }
  }

  /**
   * A job can fail without its handler, for example after BullMQ stalls it.
   * One job per transaction keeps the shared lock order: job, file, extraction.
   */
  private closeFailedJob(): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // A retry holds the job row, so its new generation is never overwritten.
      const [job] = await tx.$queryRaw<{ id: string }[]>`
        SELECT j.id FROM background_jobs j
        JOIN article_full_text_extractions e ON e.job_id = j.id
        WHERE j.kind = ${ARTICLE_FULL_TEXT_JOB} AND j.queue_prefix = ${this.scope}
          AND j.status = 'FAILED' AND e.status IN ('PENDING', 'PROCESSING')
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED
      `;
      if (!job) return false;
      await tx.$queryRaw`
        SELECT id FROM output_files
        WHERE id = (
          SELECT file_id FROM article_full_text_extractions
          WHERE job_id = ${job.id}::uuid
        )
        FOR SHARE
      `;
      // The status filter keeps a record that the file removal invalidated.
      await tx.article_full_text_extractions.updateMany({
        where: { job_id: job.id, status: { in: ['PENDING', 'PROCESSING'] } },
        data: { status: 'FAILED', failure_code: 'unavailable' },
      });
      return true;
    });
  }

  private async backfill(): Promise<void> {
    const { rank } = ARTICLE_FULL_TEXT_EXTRACTOR;
    await this.prisma.$transaction(
      async (tx) => {
        // One worker at a time, so concurrent sweeps cannot exceed the window.
        const [lock] = await tx.$queryRaw<[{ locked: boolean }]>`
          SELECT pg_try_advisory_xact_lock(
            hashtextextended(${`backfill:${this.scope}`}, 0)
          ) AS locked
        `;
        if (!lock.locked) return;

        const [load] = await tx.$queryRaw<
          [{ pending: number; outages: number }]
        >`
          SELECT
            (SELECT count(*)::int FROM background_jobs
              WHERE kind = ${ARTICLE_FULL_TEXT_JOB}
                AND queue_prefix = ${this.scope} AND status = 'PENDING') AS pending,
            (SELECT count(*)::int FROM article_full_text_extractions e
              JOIN background_jobs j ON j.id = e.job_id
              WHERE j.queue_prefix = ${this.scope}
                AND e.status = 'FAILED' AND e.failure_code = 'unavailable'
                AND e.updated_at > now() - ${pauseMinutes} * interval '1 minute') AS outages
        `;
        const slots = this.window - load.pending;
        if (slots <= 0 || load.outages >= pauseFailures) return;

        // The share lock lasts until the job commits. A removal waits for it and
        // then invalidates the new record.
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
              WHERE e.file_id = f.id AND e.extractor_rank >= ${rank}
            )
          ORDER BY f.uploaded_at, f.id
          LIMIT ${slots} FOR SHARE OF f SKIP LOCKED
        `;
        for (const file of files) {
          await enqueueArticleFullText(
            tx,
            this.jobs,
            { id: file.id, uploadedBy: file.uploaded_by },
            this.scope,
          );
        }
      },
      { timeout: 30_000 },
    );
  }
}
