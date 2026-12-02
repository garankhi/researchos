import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PrismaService,
  notificationQueueScope,
  type Prisma,
} from '@researchos/database';
import {
  ARTICLE_FULL_TEXT_BACKOFF_MS,
  ARTICLE_FULL_TEXT_QUEUE,
  ARTICLE_FULL_TEXT_V2_QUEUE,
  ARTICLE_PDF_METADATA_QUEUE,
  BACKGROUND_QUEUE,
  DEAD_LETTER_QUEUE,
  DIGEST_QUEUE,
  DIGEST_SEND_JOB,
  NOTIFICATION_QUEUE,
  RESEARCH_UPDATES_QUEUE,
  TOPIC_SUGGESTION_JOB,
  TOPIC_SUGGESTION_QUEUE,
  articleFullTextScope,
  articlePdfMetadataScope,
  backgroundTransportId,
  createQueueOptions,
} from '@researchos/queue';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { resolveArticleFullTextOcr } from './article-full-text-ocr.js';
import { researchUpdateScope } from './research-update-scope.js';
import { TopicEmbeddingModel } from './topic-embedding-model.js';

/** DB row locks coordinate dispatchers. A crash after add but before commit
 * republishes the same transport ID; the processor also deduplicates in SQL. */
@Injectable()
export class OutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private stopping = false;
  private readonly connection: Redis;
  private readonly work: Queue;
  private readonly researchUpdates: Queue;
  private readonly notifications: Queue;
  private readonly topicSuggestions: Queue;
  private readonly articlePdfMetadata: Queue;
  private readonly articleFullText: Queue;
  /** Absent without an OCR service, so OCR jobs wait in the database. */
  private readonly articleFullTextOcr?: Queue;
  private readonly deadLetters: Queue;
  private readonly prefix: string;
  private readonly digestWork?: Queue;
  private readonly researchScope: string;
  private readonly articlePdfScope: string;
  private readonly articleFullTextScope: string;
  private readonly articleFullTextOcrScope: string;
  private readonly notificationScope: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) config: ConfigService,
    @Inject(TopicEmbeddingModel)
    private readonly topicModel?: TopicEmbeddingModel,
  ) {
    const options = createQueueOptions(
      config.getOrThrow<string>('REDIS_URL'),
      config.get<string>('QUEUE_PREFIX') ?? 'researchos',
    );
    this.prefix = options.prefix!;
    this.researchScope = researchUpdateScope(this.prefix);
    this.articlePdfScope = articlePdfMetadataScope(this.prefix);
    this.articleFullTextScope = articleFullTextScope(this.prefix);
    this.articleFullTextOcrScope = articleFullTextScope(
      this.prefix,
      ARTICLE_FULL_TEXT_V2_QUEUE,
    );
    this.notificationScope = notificationQueueScope(this.prefix);
    this.connection = new Redis(options.connection);
    const queueOptions = { ...options, connection: this.connection };
    this.work = new Queue(BACKGROUND_QUEUE, queueOptions);
    this.researchUpdates = new Queue(RESEARCH_UPDATES_QUEUE, queueOptions);
    this.notifications = new Queue(NOTIFICATION_QUEUE, queueOptions);
    this.topicSuggestions = new Queue(TOPIC_SUGGESTION_QUEUE, queueOptions);
    this.articlePdfMetadata = new Queue(
      ARTICLE_PDF_METADATA_QUEUE,
      queueOptions,
    );
    this.articleFullText = new Queue(ARTICLE_FULL_TEXT_QUEUE, queueOptions);
    this.deadLetters = new Queue(DEAD_LETTER_QUEUE, queueOptions);
    if (resolveArticleFullTextOcr(config)) {
      this.articleFullTextOcr = new Queue(
        ARTICLE_FULL_TEXT_V2_QUEUE,
        queueOptions,
      );
    }
    if (config.get<string>('DIGEST_SMTP_ENABLED') === 'true') {
      this.digestWork = new Queue(DIGEST_QUEUE, queueOptions);
    }
    for (const queue of [
      this.work,
      this.researchUpdates,
      this.notifications,
      this.topicSuggestions,
      this.articlePdfMetadata,
      this.articleFullText,
      this.articleFullTextOcr,
      this.deadLetters,
      this.digestWork,
    ]) {
      queue?.on('error', (error: Error) => this.logger.error(error.message));
    }
  }

  onModuleInit(): void {
    this.schedule(0);
  }

  private schedule(delay: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.active = this.dispatchBatch()
        .catch((error: unknown) =>
          this.logger.error(
            error instanceof Error ? error.message : 'Outbox dispatch failed',
          ),
        )
        .finally(() => this.schedule(500));
    }, delay);
    this.timer.unref();
  }

  async dispatchBatch(): Promise<void> {
    // An unconnected BullMQ client's readiness promise keeps reconnecting even
    // with maxRetriesPerRequest=1. Bound that wait before taking any SQL locks.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([
          this.work.waitUntilReady(),
          this.researchUpdates.waitUntilReady(),
          this.notifications.waitUntilReady(),
          this.topicModel?.version && this.topicSuggestions.waitUntilReady(),
          this.articlePdfMetadata.waitUntilReady(),
          this.articleFullText.waitUntilReady(),
          this.articleFullTextOcr?.waitUntilReady(),
          this.deadLetters.waitUntilReady(),
          this.digestWork?.waitUntilReady(),
        ]),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Outbox Redis connection timed out')),
            5_000,
          );
          timeout.unref();
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
    // Publication uses fail-fast producer connections, never an unbounded
    // worker connection while holding a database transaction open.
    await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<
          {
            id: string;
            job_id: string;
            generation: number;
            destination: string;
            dispatched_at: Date | null;
            kind: string;
            queue_prefix: string;
          }[]
        >`
        SELECT o.*, j.kind, j.queue_prefix
        FROM outbox o JOIN background_jobs j ON j.id = o.job_id
        LEFT JOIN topic_suggestion_requests topic_request ON topic_request.job_id = j.id
        LEFT JOIN digest_deliveries d ON d.id = CASE
          WHEN j.kind = ${DIGEST_SEND_JOB} AND j.payload->>'deliveryId' ~*
            '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          THEN (j.payload->>'deliveryId')::uuid END AND d.user_id = j.owner_id
        WHERE j.queue_prefix IN (${this.prefix}, ${this.researchScope}, ${this.articlePdfScope}, ${this.articleFullTextScope}, ${this.notificationScope},
          -- Repeats a listed scope when OCR is off.
          ${this.articleFullTextOcr ? this.articleFullTextOcrScope : this.articleFullTextScope})
          AND o.available_at <= now() AND (
          o.dispatched_at IS NULL OR (
            o.destination = 'WORK' AND j.status = 'PENDING'
            AND o.generation = j.generation
            -- Suggestions expire after 15 seconds, before the general recovery period.
            AND o.dispatched_at < now() - CASE WHEN j.kind = ${TOPIC_SUGGESTION_JOB}
              THEN interval '3 seconds' ELSE interval '30 seconds' END
          )
        ) AND (
          o.destination <> 'WORK' OR j.kind <> ${DIGEST_SEND_JOB} OR (
            j.queue_prefix = ${this.prefix} AND ${this.digestWork !== undefined}
            AND (d.id IS NULL OR d.status IN ('SENT', 'CANCELLED') OR (
              d.next_attempt_at <= now() AND (d.locked_until IS NULL OR d.locked_until <= now())
            ))
          )
        ) AND (
          o.destination <> 'WORK' OR j.kind <> ${TOPIC_SUGGESTION_JOB} OR (
            ${this.topicModel?.version != null}
            AND topic_request.status = 'pending' AND topic_request.deadline_at > now()
          )
        ) ORDER BY o.available_at LIMIT 10 FOR UPDATE OF o SKIP LOCKED
      `;
        for (const row of rows) {
          const digest = row.kind === DIGEST_SEND_JOB;
          const fullTextOcr = row.queue_prefix === this.articleFullTextOcrScope;
          const fullText =
            fullTextOcr || row.queue_prefix === this.articleFullTextScope;
          const work = fullText
            ? fullTextOcr
              ? this.articleFullTextOcr
              : this.articleFullText
            : row.queue_prefix === this.articlePdfScope
              ? this.articlePdfMetadata
              : row.queue_prefix === this.researchScope
                ? this.researchUpdates
                : row.queue_prefix === this.notificationScope
                  ? this.notifications
                  : this.work;
          const queue =
            row.destination === 'DLQ'
              ? this.deadLetters
              : digest
                ? this.digestWork
                : row.kind === TOPIC_SUGGESTION_JOB
                  ? this.topicSuggestions
                  : work;
          if (!queue) continue;
          const transportId = backgroundTransportId(row.job_id, row.generation);
          const existing = await queue.getJob(transportId);
          if (
            row.destination === 'WORK' &&
            !digest &&
            existing &&
            (await existing.getState()) === 'failed'
          ) {
            // Includes jobs BullMQ failed after exceeding its stalled-job limit,
            // or a process/database failure on the final attempt.
            if (fullText) await this.settleFullText(tx, row);
            // The FAILED update below needs PENDING, so it skips a closed job.
            const changed = await tx.background_jobs.updateMany({
              where: {
                id: row.job_id,
                generation: row.generation,
                status: 'PENDING',
              },
              data: {
                status: 'FAILED',
                error_code: 'job_failed',
                updated_at: new Date(),
              },
            });
            if (changed.count)
              await tx.outbox.createMany({
                data: [
                  {
                    job_id: row.job_id,
                    generation: row.generation,
                    destination: 'DLQ',
                  },
                ],
                skipDuplicates: true,
              });
          } else if (!existing) {
            await queue.add(
              row.destination === 'DLQ' ? 'dead-letter' : 'execute',
              {
                jobId: row.job_id,
                generation: row.generation,
              },
              {
                jobId: transportId,
                ...(row.destination === 'DLQ'
                  ? { removeOnComplete: false, removeOnFail: false }
                  : digest
                    ? {
                        attempts: 1,
                        removeOnComplete: true,
                        removeOnFail: true,
                      }
                    : fullText
                      ? {
                          backoff: {
                            type: 'exponential',
                            delay: ARTICLE_FULL_TEXT_BACKOFF_MS,
                          },
                        }
                      : {}),
              },
            );
          }
          await tx.outbox.update({
            where: { id: row.id },
            data: { dispatched_at: new Date() },
          });
        }
      },
      { timeout: 15_000 },
    );
  }

  /**
   * Runs before a failed full-text delivery turns into a dead letter. A newer
   * extractor or a file removal can end the record first. Those states are
   * final, so the job closes as COMPLETED. The locks wait for a publish that is
   * still open, in the shared order: job, then extraction.
   */
  private async settleFullText(
    tx: Prisma.TransactionClient,
    { job_id, generation }: { job_id: string; generation: number },
  ): Promise<void> {
    const jobs = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM background_jobs
      WHERE id = ${job_id}::uuid AND generation = ${generation}
        AND status = 'PENDING'
      FOR UPDATE
    `;
    if (!jobs.length) return;
    const [record] = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status::text AS status FROM article_full_text_extractions
      WHERE job_id = ${job_id}::uuid
      FOR UPDATE
    `;
    if (record?.status === 'SUPERSEDED' || record?.status === 'INVALIDATED') {
      await tx.background_jobs.update({
        where: { id: job_id },
        data: { status: 'COMPLETED', error_code: null, updated_at: new Date() },
      });
    } else if (record?.status === 'PARTIAL') {
      // A failed reprocess: the next delay counts from now.
      await tx.article_full_text_extractions.update({
        where: { id: record.id },
        data: { indexed_at: new Date() },
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.active;
    this.connection.disconnect();
    await Promise.all([
      this.work.close(),
      this.researchUpdates.close(),
      this.notifications.close(),
      this.topicSuggestions.close(),
      this.articlePdfMetadata.close(),
      this.articleFullText.close(),
      this.articleFullTextOcr?.close(),
      this.deadLetters.close(),
      this.digestWork?.close(),
    ]);
  }
}
