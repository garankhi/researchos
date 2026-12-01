import { totalmem } from 'node:os';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ARTICLE_FULL_TEXT_JOB,
  PrismaService,
  type Prisma,
} from '@researchos/database';
import {
  JOB_ATTEMPTS,
  MAX_ARTICLE_PDF_BYTES,
  type BackgroundJobPayload,
} from '@researchos/queue';
import { createS3Storage, type StorageAdapter } from '@researchos/storage';
import { UnrecoverableError } from 'bullmq';
import {
  resolveArticleFullTextMaxRssMb,
  runArticleFullTextProcess,
  type ArticleFullTextResult,
} from './article-full-text-process.js';
import {
  flattenPages,
  groupByPage,
  mergeArticleFullTextOcr,
  pageCharacters,
  requestArticleFullTextOcr,
  resolveArticleFullTextOcr,
  type ArticleFullTextOcrSettings,
  type ArticleFullTextOcrText,
} from './article-full-text-ocr.js';
import { maxCharacters } from './article-full-text-text.js';
import {
  PdfSourceIntegrityError,
  readVerifiedPdfSource,
} from './pdf-source.js';

const downloadTimeoutMs = 30_000;
// Publishing a document near the character limit also builds its search index.
const publishTransaction = { maxWait: 10_000, timeout: 60_000 };
const chunkBatchSize = 200;
const mebibyte = 1024 * 1024;

type Tx = Prisma.TransactionClient;
type ParsedText = Extract<ArticleFullTextResult, { chunks: unknown }> &
  Partial<Pick<ArticleFullTextOcrText, 'partialReason' | 'unreadPages'>>;
type Outcome = ArticleFullTextResult | ArticleFullTextOcrText;

interface SourceFile {
  id: string;
  storage_key: string;
  size_bytes: bigint;
  sha256: string;
  is_available: boolean;
}

interface ExtractionRow {
  id: string;
  job_id: string;
  status: string;
  attempts: number;
  extractor_rank: number;
}

interface Claim {
  source: SourceFile;
  attempt: number;
  /** A PARTIAL record runs again and stays searchable until it publishes. */
  reprocess: boolean;
}

@Injectable()
export class ArticleFullTextService implements OnModuleInit {
  private readonly logger = new Logger(ArticleFullTextService.name);
  private readonly maxRssMb: number;
  private storage?: StorageAdapter;
  // One parser child at a time across both queues, so the RSS cap never doubles.
  private parserTail: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {
    this.maxRssMb = resolveArticleFullTextMaxRssMb(
      config.get<string>('ARTICLE_FULL_TEXT_MAX_RSS_MB'),
    );
  }

  onModuleInit(): void {
    // A container limit is lower than the host total; 0 means unconstrained.
    const constrained = process.constrainedMemory();
    const memoryMb = Math.floor(
      Math.min(totalmem(), constrained || Infinity) / mebibyte,
    );
    const message = `Article full-text parser memory limit ${this.maxRssMb} MiB, detected memory ${memoryMb} MiB`;
    if (memoryMb < this.maxRssMb * 2) {
      this.logger.warn(
        `${message}; lower ARTICLE_FULL_TEXT_MAX_RSS_MB or add memory`,
      );
    } else {
      this.logger.log(message);
    }
    if (resolveArticleFullTextOcr(this.config)) {
      this.logger.log('Article full-text OCR is enabled');
    } else if (this.config.get<string>('ARTICLE_FULL_TEXT_OCR_URL')?.trim()) {
      this.logger.warn(
        'Invalid ARTICLE_FULL_TEXT_OCR_URL; Article full-text OCR is disabled',
      );
    } else {
      this.logger.log('Article full-text OCR is disabled');
    }
  }

  /**
   * Returns only when this generation has a durable outcome or is obsolete.
   * `ocr` selects the OCR extractor.
   */
  async process(
    ref: BackgroundJobPayload,
    scope: string,
    ocr?: ArticleFullTextOcrSettings,
  ): Promise<void> {
    const claim = await this.claim(ref, scope);
    if (!claim) return;
    if (claim === 'exhausted') throw new UnrecoverableError('unavailable');
    const outcome = await this.extract(claim.source, ocr);
    await this.record(ref, scope, claim, outcome);
  }

  private claim(
    ref: BackgroundJobPayload,
    scope: string,
  ): Promise<Claim | 'exhausted' | null> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.lockJob(tx, ref, scope))) return null;
      const { source, own, extractions } = await this.lockExtraction(
        tx,
        ref.jobId,
      );
      if (
        !source?.is_available ||
        !own ||
        !['PENDING', 'PROCESSING', 'FAILED', 'PARTIAL'].includes(own.status)
      ) {
        await this.completeJob(tx, ref.jobId);
        return null;
      }
      const reprocess = own.status === 'PARTIAL';
      // A backfill can queue this extractor while a newer one publishes.
      const outranked = extractions.some(
        (row) =>
          row.extractor_rank > own.extractor_rank &&
          ['INDEXED', 'PARTIAL'].includes(row.status),
      );
      if (outranked && !reprocess) {
        await tx.article_full_text_extractions.update({
          where: { id: own.id },
          data: { status: 'SUPERSEDED', failure_code: null },
        });
        await this.completeJob(tx, ref.jobId);
        return null;
      }
      if (own.attempts >= JOB_ATTEMPTS) {
        if (reprocess) {
          await this.delayReprocess(tx, own.id);
          await this.completeJob(tx, ref.jobId);
          return null;
        }
        // Every allowed attempt stopped before it could record an outcome.
        await this.failExtraction(tx, own.id, 'unavailable');
        await this.failJob(tx, ref, 'unavailable');
        return 'exhausted';
      }
      const attempt = own.attempts + 1;
      await tx.article_full_text_extractions.update({
        where: { id: own.id },
        data: reprocess
          ? { attempts: attempt }
          : { status: 'PROCESSING', failure_code: null, attempts: attempt },
      });
      await tx.background_jobs.update({
        where: { id: ref.jobId },
        data: { attempts: attempt, updated_at: new Date() },
      });
      return { source, attempt, reprocess };
    });
  }

  private async extract(
    source: SourceFile,
    ocr?: ArticleFullTextOcrSettings,
  ): Promise<Outcome> {
    const size = Number(source.size_bytes);
    if (size > MAX_ARTICLE_PDF_BYTES) {
      return { failureCode: 'over_limit', limit: 'bytes' };
    }
    if (size < 1) return { failureCode: 'unsupported' };
    try {
      const bytes = await readVerifiedPdfSource(
        (this.storage ??= createS3Storage()),
        source.storage_key,
        size,
        source.sha256,
        AbortSignal.timeout(downloadTimeoutMs),
      );
      const parsed = await this.parse(bytes, ocr !== undefined);
      if (!ocr || !('chunks' in parsed)) return parsed;

      const pages = parsed.ocrPages ?? [];
      const sent = pages.slice(0, ocr.maxPages);
      // The request runs here: the parser child has no environment or network.
      const response = sent.length
        ? await requestArticleFullTextOcr(bytes, sent, ocr)
        : { texts: new Map<number, string>() };
      return mergeArticleFullTextOcr(
        parsed,
        pages,
        response,
        sent.length < pages.length,
      );
    } catch (error) {
      return {
        failureCode:
          error instanceof PdfSourceIntegrityError ? 'corrupt' : 'unavailable',
      };
    }
  }

  private parse(
    bytes: Uint8Array,
    detectScanned: boolean,
  ): Promise<ArticleFullTextResult> {
    const run = this.parserTail.then(() =>
      runArticleFullTextProcess(bytes, {
        detectScanned,
        maxRssMb: this.maxRssMb,
      }),
    );
    this.parserTail = run.catch(() => undefined);
    return run;
  }

  private async record(
    ref: BackgroundJobPayload,
    scope: string,
    claim: Claim,
    result: Outcome,
  ): Promise<void> {
    const thrown = await this.prisma.$transaction(async (tx) => {
      if (!(await this.lockJob(tx, ref, scope, claim.attempt))) {
        const open = await tx.background_jobs.count({
          where: {
            id: ref.jobId,
            generation: ref.generation,
            status: 'PENDING',
          },
        });
        // A newer attempt owns the open job. Success here would claim its result.
        return open
          ? new Error('Article full-text attempt was replaced')
          : null;
      }
      const { source, own, extractions } = await this.lockExtraction(
        tx,
        ref.jobId,
      );
      const expected = claim.reprocess ? 'PARTIAL' : 'PROCESSING';
      if (!source?.is_available || own?.status !== expected) {
        await this.completeJob(tx, ref.jobId);
        return null;
      }
      if ('chunks' in result) {
        await this.publish(tx, own, extractions, result);
        await this.completeJob(tx, ref.jobId);
        return null;
      }
      if (claim.reprocess) {
        // The published text stays; the sweep decides whether to try again.
        await this.delayReprocess(tx, own.id);
        await this.completeJob(tx, ref.jobId);
        return null;
      }

      const code = result.failureCode;
      if (code === 'unavailable') {
        if (claim.attempt < JOB_ATTEMPTS) {
          await tx.article_full_text_extractions.update({
            where: { id: own.id },
            data: { status: 'PENDING' },
          });
          return new Error(code);
        }
      } else if (
        result.failureCode !== 'over_limit' ||
        ['bytes', 'pages', 'characters'].includes(result.limit)
      ) {
        // The document itself is the problem, so running it again cannot help.
        await this.failExtraction(tx, own.id, code);
        await this.completeJob(tx, ref.jobId);
        return null;
      }
      // Exhausted retries or a resource limit that an operator can change.
      await this.failExtraction(tx, own.id, code);
      await this.failJob(tx, ref, code);
      return new UnrecoverableError(code);
    }, publishTransaction);

    if ('failureCode' in result) {
      const limit = result.failureCode === 'over_limit' ? result.limit : '';
      this.logger.warn(
        `Article full-text job ${ref.jobId}: ${result.failureCode} ${limit}`.trim(),
      );
    } else if ('partialReason' in result && result.partialReason) {
      this.logger.warn(
        `Article full-text job ${ref.jobId}: partial ${result.partialReason}`,
      );
    }
    if (thrown) throw thrown;
  }

  private async publish(
    tx: Tx,
    own: ExtractionRow,
    extractions: ExtractionRow[],
    text: ParsedText,
  ): Promise<void> {
    const searchable = extractions.filter(
      (row) => row.id !== own.id && ['INDEXED', 'PARTIAL'].includes(row.status),
    );
    const outranked = searchable.some(
      (row) => row.extractor_rank > own.extractor_rank,
    );
    const superseded = outranked ? [own.id] : searchable.map((row) => row.id);
    let content: Pick<ParsedText, 'chunks' | 'characterCount'> = text;
    if (!outranked && own.status === 'PARTIAL' && text.unreadPages?.length) {
      content = await this.keepEarlierOcr(tx, own.id, text, text.unreadPages);
      // Both texts together do not fit, so the published one stays.
      if (content.characterCount > maxCharacters) return;
    }
    await tx.article_full_text_chunks.deleteMany({
      where: { extraction_id: { in: [own.id, ...superseded] } },
    });
    // The older searchable record must leave the unique index first.
    await tx.article_full_text_extractions.updateMany({
      where: { id: { in: superseded } },
      data: { status: 'SUPERSEDED', partial_reason: null, indexed_at: null },
    });
    if (outranked) return;

    // An unfinished older extractor can no longer add anything. Its job closes
    // at its next claim or in the sweep, so its job row is not locked here.
    const obsolete = extractions.filter(
      (row) =>
        row.extractor_rank < own.extractor_rank &&
        ['PENDING', 'PROCESSING', 'FAILED'].includes(row.status),
    );
    await tx.article_full_text_extractions.updateMany({
      where: { id: { in: obsolete.map((row) => row.id) } },
      data: { status: 'SUPERSEDED', failure_code: null },
    });

    const { chunks, characterCount } = content;
    for (let start = 0; start < chunks.length; start += chunkBatchSize) {
      await tx.article_full_text_chunks.createMany({
        data: chunks
          .slice(start, start + chunkBatchSize)
          .map((chunk) => ({ extraction_id: own.id, ...chunk })),
      });
    }
    await tx.article_full_text_extractions.update({
      where: { id: own.id },
      data: {
        status: text.partialReason ? 'PARTIAL' : 'INDEXED',
        partial_reason: text.partialReason ?? null,
        format: 'pdf',
        page_count: text.pageCount,
        character_count: characterCount,
        indexed_at: new Date(),
      },
    });
  }

  /** A page that this run could not read keeps the OCR text of an earlier run. */
  private async keepEarlierOcr(
    tx: Tx,
    id: string,
    text: ParsedText,
    unreadPages: number[],
  ): Promise<Pick<ParsedText, 'chunks' | 'characterCount'>> {
    const earlier = groupByPage(
      await tx.article_full_text_chunks.findMany({
        where: { extraction_id: id, page_number: { in: unreadPages } },
        select: {
          page_number: true,
          chunk_no: true,
          text_source: true,
          content: true,
        },
        orderBy: [{ page_number: 'asc' }, { chunk_no: 'asc' }],
      }),
    );
    const pages = groupByPage(text.chunks);
    let { characterCount } = text;
    for (const [pageNumber, chunks] of earlier) {
      if (!chunks.some((chunk) => chunk.text_source === 'ocr')) continue;
      characterCount +=
        pageCharacters(chunks) - pageCharacters(pages.get(pageNumber) ?? []);
      pages.set(pageNumber, chunks);
    }
    return { chunks: flattenPages(pages), characterCount };
  }

  private async lockJob(
    tx: Tx,
    ref: BackgroundJobPayload,
    scope: string,
    attempt: number | null = null,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM background_jobs
      WHERE id = ${ref.jobId}::uuid AND generation = ${ref.generation}
        AND queue_prefix = ${scope} AND kind = ${ARTICLE_FULL_TEXT_JOB}
        AND status = 'PENDING'
        AND (${attempt}::int IS NULL OR attempts = ${attempt}::int)
      FOR UPDATE
    `;
    return rows.length > 0;
  }

  /** The caller holds the job row. Shared lock order: job, file, extraction. */
  private async lockExtraction(tx: Tx, jobId: string) {
    const [source] = await tx.$queryRaw<SourceFile[]>`
      SELECT id, storage_key, size_bytes, sha256, is_available FROM output_files
      WHERE id = (
        SELECT file_id FROM article_full_text_extractions
        WHERE job_id = ${jobId}::uuid
      )
      FOR SHARE
    `;
    const extractions = source
      ? await tx.$queryRaw<ExtractionRow[]>`
          SELECT id, job_id, status::text AS status, attempts, extractor_rank
          FROM article_full_text_extractions
          WHERE file_id = ${source.id}::uuid
          ORDER BY id FOR UPDATE
        `
      : [];
    return {
      source,
      extractions,
      own: extractions.find((row) => row.job_id === jobId),
    };
  }

  /** The next reprocess delay counts from this outcome. */
  private async delayReprocess(tx: Tx, id: string): Promise<void> {
    await tx.article_full_text_extractions.update({
      where: { id },
      data: { indexed_at: new Date() },
    });
  }

  private async failExtraction(
    tx: Tx,
    id: string,
    code: Extract<
      ArticleFullTextResult,
      { failureCode: string }
    >['failureCode'],
  ): Promise<void> {
    await tx.article_full_text_extractions.update({
      where: { id },
      data: { status: 'FAILED', failure_code: code },
    });
  }

  private async completeJob(tx: Tx, id: string): Promise<void> {
    await tx.background_jobs.update({
      where: { id },
      data: { status: 'COMPLETED', error_code: null, updated_at: new Date() },
    });
  }

  private async failJob(
    tx: Tx,
    ref: BackgroundJobPayload,
    code: string,
  ): Promise<void> {
    await tx.background_jobs.update({
      where: { id: ref.jobId },
      data: {
        status: 'FAILED',
        error_code: code,
        updated_at: new Date(),
        outbox: { create: { generation: ref.generation, destination: 'DLQ' } },
      },
    });
  }
}
