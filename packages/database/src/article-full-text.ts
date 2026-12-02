import { ConflictException } from '@nestjs/common';
import type { BackgroundJobsService } from './background-jobs.service.js';
import type { Prisma } from './generated/prisma/client.js';

export const ARTICLE_FULL_TEXT_JOB = 'article-full-text';
/** A new extractor needs a new version, a higher rank and a new queue. */
export const ARTICLE_FULL_TEXT_EXTRACTORS = {
  /** Embedded text only. Runs on `ARTICLE_FULL_TEXT_QUEUE`. */
  v1: { version: 'pdfjs-1', rank: 1 },
  /** Embedded text plus OCR. Runs on `ARTICLE_FULL_TEXT_V2_QUEUE`. */
  v2: { version: 'pdfjs-tesseract-1', rank: 2 },
} as const;

export type ArticleFullTextExtractor =
  (typeof ARTICLE_FULL_TEXT_EXTRACTORS)[keyof typeof ARTICLE_FULL_TEXT_EXTRACTORS];

/**
 * Records a pending extraction and its job in the caller's transaction. Safe to
 * repeat: a file has at most one record per extractor version. `queueScope` must
 * belong to the queue of `extractor`.
 */
export async function enqueueArticleFullText(
  tx: Prisma.TransactionClient,
  jobs: BackgroundJobsService,
  file: { id: string; uploadedBy: string },
  queueScope: string,
  extractor: ArticleFullTextExtractor,
): Promise<void> {
  const { version, rank } = extractor;
  const job = await jobs.submitInTransaction(
    tx,
    file.uploadedBy,
    ARTICLE_FULL_TEXT_JOB,
    `${file.id}:${version}`,
    { fileId: file.id },
    queueScope,
  );
  await tx.article_full_text_extractions.createMany({
    data: [
      {
        file_id: file.id,
        extractor_version: version,
        extractor_rank: rank,
        job_id: job.id,
      },
    ],
    skipDuplicates: true,
  });
}

/**
 * Returns the extraction of a failed job to PENDING. The caller holds the job
 * row, which keeps the shared lock order: job, then file, then extraction.
 */
export async function resetArticleFullTextForRetry(
  tx: Prisma.TransactionClient,
  jobId: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM output_files
    WHERE id = (
      SELECT file_id FROM article_full_text_extractions
      WHERE job_id = ${jobId}::uuid
    )
    FOR SHARE
  `;
  // Removing the file invalidates the record, so the status filter also rejects it.
  const { count } = await tx.article_full_text_extractions.updateMany({
    where: {
      job_id: jobId,
      status: { in: ['PENDING', 'PROCESSING', 'FAILED'] },
    },
    data: {
      status: 'PENDING',
      failure_code: null,
      format: null,
      page_count: null,
      character_count: null,
      attempts: 0,
    },
  });
  if (count !== 1) throw new ConflictException();
}
