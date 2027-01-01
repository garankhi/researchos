import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import {
  isJobUuid,
  researchExportKeys,
  RESEARCH_EXPORT_JOB,
  RESEARCH_EXPORT_QUEUE,
  RESEARCH_EXPORT_TTL_MS,
  RESEARCH_EXPORT_MAX_BYTES,
  type ResearchDocumentLine,
} from '@researchos/queue';

function isLine(line: unknown): line is ResearchDocumentLine {
  return (
    !!line &&
    typeof line === 'object' &&
    'kind' in line &&
    (line.kind === 'title' ||
      line.kind === 'heading' ||
      line.kind === 'body' ||
      line.kind === 'reference') &&
    'text' in line &&
    typeof line.text === 'string' &&
    !!line.text.trim() &&
    !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(line.text)
  );
}

export async function renderDocument(raw: string) {
  if (Buffer.byteLength(raw) > RESEARCH_EXPORT_MAX_BYTES)
    throw new Error('Oversize report');
  const lines: unknown = JSON.parse(raw);
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 1024 ||
    !lines.every(isLine)
  ) {
    throw new Error('Invalid report');
  }
  const document = new Document({
    creator: 'ResearchOS',
    sections: [
      {
        children: lines.map(
          ({ kind, text }) =>
            new Paragraph({
              heading:
                kind === 'title'
                  ? HeadingLevel.TITLE
                  : kind === 'heading'
                    ? HeadingLevel.HEADING_1
                    : undefined,
              keepNext: kind === 'title' || kind === 'heading',
              indent:
                kind === 'reference' ? { left: 360, hanging: 360 } : undefined,
              spacing: { after: 150 },
              children: [new TextRun({ text })],
            }),
        ),
      },
    ],
  });
  const output = await Packer.toBuffer(document);
  if (output.length > RESEARCH_EXPORT_MAX_BYTES)
    throw new Error('Oversize document');
  return output;
}

@Processor(RESEARCH_EXPORT_QUEUE, { concurrency: 2 })
export class ResearchExportProcessor extends WorkerHost {
  @OnWorkerEvent('error')
  onError() {
    Logger.error(
      'Research document worker unavailable',
      ResearchExportProcessor.name,
    );
  }

  async process(job: Job<Record<string, never>, void>): Promise<void> {
    if (!isJobUuid(job.id) || job.name !== RESEARCH_EXPORT_JOB) {
      throw new UnrecoverableError('Unsupported research export');
    }
    const keys = researchExportKeys(this.worker, job.id);
    const redis = await this.worker.getBackend().client.catch(() => {
      throw new UnrecoverableError('Research export unavailable');
    });
    try {
      const input = await redis.get(keys.input);
      if (!input) return; // The download timed out or was abandoned.
      await redis.del(keys.input);
      const bytes = await renderDocument(input);
      await redis.set(keys.output, bytes.toString('base64'), {
        PX: RESEARCH_EXPORT_TTL_MS,
      });
    } catch {
      // Return a content-free failure marker to the waiting HTTP request.
      await redis
        .set(keys.output, 'failed', { PX: RESEARCH_EXPORT_TTL_MS })
        .catch(() => undefined);
      throw new UnrecoverableError('Research export failed');
    }
  }
}
