import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  ARTICLE_FULL_TEXT_QUEUE,
  articleFullTextScope,
  isBackgroundJobPayload,
  type BackgroundJobPayload,
} from '@researchos/queue';
import { Job, UnrecoverableError } from 'bullmq';
import { ArticleFullTextService } from '../modules/jobs/article-full-text.service.js';

// One at a time: each job may hold a parser process near its memory limit.
@Processor(ARTICLE_FULL_TEXT_QUEUE, { concurrency: 1 })
export class ArticleFullTextProcessor extends WorkerHost {
  private readonly logger = new Logger(ArticleFullTextProcessor.name);
  private readonly scope: string;

  constructor(
    @Inject(ArticleFullTextService)
    private readonly fullText: ArticleFullTextService,
    @Inject(ConfigService) config: ConfigService,
  ) {
    super();
    this.scope = articleFullTextScope(
      config.get<string>('QUEUE_PREFIX') ?? 'researchos',
    );
  }

  process(job: Job<BackgroundJobPayload>): Promise<void> {
    if (!isBackgroundJobPayload(job.data)) {
      throw new UnrecoverableError('Invalid background job reference');
    }
    return this.fullText.process(job.data, this.scope);
  }

  @OnWorkerEvent('error')
  onError(error: Error): void {
    this.logger.error(error.message);
  }
}
