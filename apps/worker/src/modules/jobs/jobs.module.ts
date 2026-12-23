import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import {
  createQueueOptions,
  SYSTEM_QUEUE,
  BACKGROUND_QUEUE,
  NOTIFICATION_QUEUE,
  RESEARCH_UPDATES_QUEUE,
  RESEARCH_EXPORT_QUEUE,
  TOPIC_SUGGESTION_QUEUE,
  ARTICLE_PDF_METADATA_QUEUE,
  ARTICLE_FULL_TEXT_QUEUE,
  ARTICLE_FULL_TEXT_V2_QUEUE,
} from '@researchos/queue';
import { ArticlePdfMetadataProcessor } from '../../processors/article-pdf-metadata.processor.js';
import { ArticleFullTextOcrProcessor } from '../../processors/article-full-text-ocr.processor.js';
import { ArticleFullTextProcessor } from '../../processors/article-full-text.processor.js';
import { ProbeProcessor } from '../../processors/probe.processor.js';
import { ResearchExportProcessor } from '../../processors/research-export.processor.js';
import {
  BackgroundJobProcessor,
  BackgroundJobRunner,
  NotificationFanoutProcessor,
  ResearchUpdateProcessor,
} from '../../processors/background-job.processor.js';
import { OutboxService } from './outbox.service.js';
import { ArticlePdfMetadataService } from './article-pdf-metadata.service.js';
import { ArticleFullTextService } from './article-full-text.service.js';
import { ArticleFullTextSweepService } from './article-full-text-sweep.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OpportunityExpiryProcessor } from '../../processors/opportunity-expiry.processor.js';
import {
  OPPORTUNITY_EXPIRY_QUEUE,
  OpportunityExpiryService,
} from './opportunity-expiry.service.js';
import { TopicSuggestionProcessor } from '../../processors/topic-suggestion.processor.js';
import { TopicEmbeddingIndexService } from './topic-embedding-index.service.js';
import { TopicEmbeddingModel } from './topic-embedding-model.js';
import { PdfEmbeddingIndexService } from './pdf-embedding-index.service.js';

@Module({
  imports: [
    NotificationsModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createQueueOptions(
          config.getOrThrow<string>('REDIS_URL'),
          config.get<string>('QUEUE_PREFIX') ?? 'researchos',
          'worker',
        ),
    }),
    BullModule.registerQueue({ name: SYSTEM_QUEUE }),
    BullModule.registerQueue({ name: BACKGROUND_QUEUE }),
    BullModule.registerQueue({ name: NOTIFICATION_QUEUE }),
    BullModule.registerQueue({ name: RESEARCH_UPDATES_QUEUE }),
    BullModule.registerQueue({ name: RESEARCH_EXPORT_QUEUE }),
    BullModule.registerQueue({ name: TOPIC_SUGGESTION_QUEUE }),
    BullModule.registerQueue({ name: ARTICLE_PDF_METADATA_QUEUE }),
    BullModule.registerQueue({ name: ARTICLE_FULL_TEXT_QUEUE }),
    BullModule.registerQueue({ name: ARTICLE_FULL_TEXT_V2_QUEUE }),
    BullModule.registerQueue({ name: OPPORTUNITY_EXPIRY_QUEUE }),
  ],
  providers: [
    ProbeProcessor,
    ResearchExportProcessor,
    BackgroundJobRunner,
    NotificationFanoutProcessor,
    ArticlePdfMetadataService,
    ArticlePdfMetadataProcessor,
    ArticleFullTextService,
    ArticleFullTextProcessor,
    ArticleFullTextOcrProcessor,
    ArticleFullTextSweepService,
    BackgroundJobProcessor,
    ResearchUpdateProcessor,
    OutboxService,
    OpportunityExpiryService,
    OpportunityExpiryProcessor,
    TopicSuggestionProcessor,
    TopicEmbeddingIndexService,
    TopicEmbeddingModel,
    PdfEmbeddingIndexService,
  ],
})
export class JobsModule {}
