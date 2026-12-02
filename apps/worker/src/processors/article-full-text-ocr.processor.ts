import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  ARTICLE_FULL_TEXT_V2_QUEUE,
  articleFullTextScope,
  isBackgroundJobPayload,
  type BackgroundJobPayload,
} from '@researchos/queue';
import { Job, UnrecoverableError } from 'bullmq';
import {
  resolveArticleFullTextOcr,
  type ArticleFullTextOcrSettings,
} from '../modules/jobs/article-full-text-ocr.js';
import { ArticleFullTextService } from '../modules/jobs/article-full-text.service.js';

// `autorun` is off: only a worker with an OCR service takes jobs from the queue.
@Processor(ARTICLE_FULL_TEXT_V2_QUEUE, { concurrency: 1, autorun: false })
export class ArticleFullTextOcrProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(ArticleFullTextOcrProcessor.name);
  private readonly scope: string;
  private readonly ocr?: ArticleFullTextOcrSettings;

  constructor(
    @Inject(ArticleFullTextService)
    private readonly fullText: ArticleFullTextService,
    @Inject(ConfigService) config: ConfigService,
  ) {
    super();
    this.scope = articleFullTextScope(
      config.get<string>('QUEUE_PREFIX') ?? 'researchos',
      ARTICLE_FULL_TEXT_V2_QUEUE,
    );
    this.ocr = resolveArticleFullTextOcr(config);
  }

  onApplicationBootstrap(): void {
    if (!this.ocr) return;
    // The promise settles only when the worker closes.
    void this.worker.run().catch((error: Error) => this.onError(error));
  }

  process(job: Job<BackgroundJobPayload>): Promise<void> {
    if (!isBackgroundJobPayload(job.data) || !this.ocr) {
      throw new UnrecoverableError('Invalid background job reference');
    }
    return this.fullText.process(job.data, this.scope, this.ocr);
  }

  @OnWorkerEvent('error')
  onError(error: Error): void {
    this.logger.error(error.message);
  }
}
