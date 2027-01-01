import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import {
  ConflictException,
  Injectable,
  Logger,
  type OnModuleDestroy,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import {
  createQueueOptions,
  researchExportKeys,
  RESEARCH_EXPORT_JOB,
  RESEARCH_EXPORT_QUEUE,
  RESEARCH_EXPORT_MAX_BYTES,
  RESEARCH_EXPORT_TTL_MS,
  type ResearchDocumentLine,
} from '@researchos/queue';
import type { ResearchRunDto } from './research.dto.js';

const labels = {
  vi: {
    title: 'Tổng quan tài liệu',
    scope:
      'Tổng quan chỉ dựa trên các bài đã chọn trong ResearchOS. Khoảng trống được nêu trong phạm vi tập tài liệu này.',
    incomplete: 'Một số bài chưa có đủ bằng chứng để đưa vào tổng hợp.',
    references: 'Tài liệu tham khảo',
    page: 'tr.',
  },
  en: {
    title: 'Literature review',
    scope:
      'This review is limited to the selected ResearchOS papers. Any gaps refer only to this set of papers.',
    incomplete:
      'Some selected papers lacked sufficient evidence for synthesis.',
    references: 'References',
    page: 'p.',
  },
};

function plain(text: string) {
  return text
    .replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFE\uFFFF\s]+/gu, ' ')
    .replace(/\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/gi, '[…]')
    .trim();
}

// Project the re-authorized view onto the same plain-text document for both
// formats. Do not serialize the run, workspace, evidence passages or source IDs.
function documentLines(
  run: ResearchRunDto,
  locale: string,
): ResearchDocumentLine[] {
  if (
    run.status !== 'complete' ||
    !run.references.length ||
    !run.sections.some((s) => s.claims.length)
  ) {
    throw new ConflictException();
  }
  const t = locale === 'vi' ? labels.vi : labels.en;
  const lines: ResearchDocumentLine[] = [
    { kind: 'title', text: t.title },
    { kind: 'heading', text: plain(run.question) },
    { kind: 'body', text: t.scope },
  ];
  if (run.warning === 'incomplete')
    lines.push({ kind: 'body', text: t.incomplete });
  for (const section of run.sections) {
    lines.push({ kind: 'heading', text: plain(section.heading) });
    for (const claim of section.claims) {
      const text = plain(claim.text);
      if (
        !text ||
        !claim.refs.length ||
        claim.refs.some(
          (n) => !Number.isSafeInteger(n) || n < 1 || n > run.references.length,
        )
      ) {
        throw new ConflictException();
      }
      const citations = [...new Set(claim.refs)]
        .map((n) => '[' + n + ']')
        .join(' ');
      lines.push({ kind: 'body', text: text + ' ' + citations });
    }
  }
  lines.push({ kind: 'heading', text: t.references });
  run.references.forEach(({ title, authors, year, page }, i) => {
    if (!plain(title) || !Number.isSafeInteger(page) || page < 1)
      throw new ConflictException();
    const detail = [
      authors ? plain(authors) : '',
      year ? '(' + year + ')' : '',
      plain(title),
      t.page + ' ' + page,
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push({ kind: 'reference', text: '[' + (i + 1) + '] ' + detail });
  });
  return lines;
}

function markdown(lines: ResearchDocumentLine[]) {
  const body = lines
    .map(({ kind, text }) => {
      const prefix = kind === 'title' ? '# ' : kind === 'heading' ? '## ' : '';
      // Untrusted text cannot create links, HTML, or additional document blocks.
      return prefix + text.replace(/([\\\x60*_{}[\]()#+.!|<>&~:-])/g, '\\$1');
    })
    .join('\n\n');
  return Buffer.from(body + '\n', 'utf8');
}

@Injectable()
export class ResearchExport implements OnModuleDestroy {
  private queue?: Queue<
    Record<string, never>,
    void,
    typeof RESEARCH_EXPORT_JOB
  >;

  constructor(private readonly config: ConfigService) {}

  async render(
    format: 'md' | 'docx',
    run: ResearchRunDto,
    locale: string,
  ): Promise<Buffer> {
    const lines = documentLines(run, locale);
    const raw = JSON.stringify(lines);
    if (Buffer.byteLength(raw) > RESEARCH_EXPORT_MAX_BYTES)
      throw new PayloadTooLargeException();
    if (format === 'md') {
      const bytes = markdown(lines);
      if (bytes.length > RESEARCH_EXPORT_MAX_BYTES)
        throw new PayloadTooLargeException();
      return bytes;
    }
    const signal = AbortSignal.timeout(RESEARCH_EXPORT_TTL_MS);
    try {
      return await Promise.race([
        this.docx(raw, signal),
        new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('timeout')), {
            once: true,
          }),
        ),
      ]);
    } catch {
      throw new ServiceUnavailableException();
    }
  }

  private async docx(raw: string, signal: AbortSignal) {
    if (!this.queue) {
      const options = createQueueOptions(
        this.config.getOrThrow<string>('REDIS_URL'),
        this.config.get<string>('QUEUE_PREFIX'),
      );
      this.queue = new Queue(RESEARCH_EXPORT_QUEUE, options);
      this.queue.on('error', () =>
        Logger.warn('Research export queue unavailable', ResearchExport.name),
      );
    }
    const queue = this.queue;
    const token = randomUUID();
    const keys = researchExportKeys(queue, token);
    await queue.waitUntilReady();
    const redis = await queue.getBackend().client;
    signal.throwIfAborted();
    try {
      await redis.set(keys.input, raw, { PX: RESEARCH_EXPORT_TTL_MS });
      signal.throwIfAborted();
      await queue.add(
        RESEARCH_EXPORT_JOB,
        {},
        {
          jobId: token,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
      // Poll a short-lived key instead of publishing the DOCX as a BullMQ
      // return value. A fast worker may already have removed the completed job.
      for (let delay = 50; ; delay = Math.min(delay * 2, 400)) {
        signal.throwIfAborted();
        const encoded = await redis.get(keys.output);
        if (encoded !== null) {
          if (
            encoded === 'failed' ||
            encoded.length > 4 * Math.ceil(RESEARCH_EXPORT_MAX_BYTES / 3)
          )
            throw new Error('export failed');
          const bytes = Buffer.from(encoded, 'base64');
          if (
            bytes.length > RESEARCH_EXPORT_MAX_BYTES ||
            bytes.subarray(0, 4).toString('hex') !== '504b0304'
          )
            throw new Error('invalid document');
          return bytes;
        }
        await pause(delay, undefined, { signal });
      }
    } finally {
      await redis.del(keys.input, keys.output).catch(() => undefined);
      if (signal.aborted) await queue.remove(token).catch(() => undefined);
    }
  }
  async onModuleDestroy() {
    await this.queue?.close();
  }
}
