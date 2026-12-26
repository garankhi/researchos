import {
  ConflictException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  RESEARCH_EXPORT_JOB,
  RESEARCH_EXPORT_MAX_BYTES,
  RESEARCH_EXPORT_TTL_MS,
} from '@researchos/queue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchExport } from './research-export.js';
import type { ResearchRunDto } from './research.dto.js';

const { add, ready, redis, close, remove } = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
  ready: vi.fn(),
  close: vi.fn(),
  redis: { get: vi.fn(), del: vi.fn(), set: vi.fn() },
}));
vi.mock('bullmq', () => ({
  Queue: class {
    add = add;
    remove = remove;
    close = close;
    waitUntilReady = ready;
    on() {}
    getBackend() {
      return { client: Promise.resolve(redis) };
    }
    toKey(key: string) {
      return 'test:' + key;
    }
  },
}));
const report = {
  id: 'private-run-id',
  locale: 'en',
  question: 'How did the environments differ?',
  status: 'complete',
  processed: 2,
  total: 2,
  warning: 'incomplete',
  sections: [
    {
      heading: 'Findings',
      claims: [{ text: 'Results differed.', refs: [1, 2, 1] }],
    },
  ],
  references: [
    {
      title: 'Sea water',
      authors: 'S. Author',
      page: 2,
      year: 2023,
      outputId: 'private-output',
      fileId: 'private-attachment',
    },
    { title: 'Coastal water', page: 18, outputId: 'private-output-2' },
  ],
} satisfies ResearchRunDto;

function service() {
  return new ResearchExport(
    new ConfigService({ REDIS_URL: 'redis://localhost' }),
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  remove.mockResolvedValue(1);
  redis.del.mockResolvedValue(1);
  redis.set.mockResolvedValue('OK');
  redis.get.mockResolvedValue(
    Buffer.from([0x50, 0x4b, 3, 4]).toString('base64'),
  );
});
describe('Research exports', () => {
  it('exports a scoped Markdown review without Redis, escaping untrusted content', async () => {
    const body = (
      await service().render(
        'md',
        {
          ...report,
          question:
            'A\n# <b>[X](https://invalid.example)</b> \u202e 8e198cd4-15ec-446d-b076-10a5799c0002',
        },
        'vi',
      )
    ).toString();
    expect(body).toContain('# Tổng quan tài liệu');
    expect(body).toContain('Một số bài chưa có đủ bằng chứng');
    expect(body).toContain('Tài liệu tham khảo');
    expect(body).toContain('tr\\. 18');
    expect(body).toContain('S\\. Author · \\(2023\\) · Sea water');
    expect(body).toContain('Results differed\\. \\[1\\] \\[2\\]');
    expect(body).not.toMatch(/private-|<b>|https:|\u202e|8e198cd4|\n# </);
    expect(ready).not.toHaveBeenCalled();
  });
  it('publishes an opaque job, erases transient keys and excludes identifiers', async () => {
    const instance = service();
    await instance.render('docx', report, 'en');
    expect(add).toHaveBeenCalledWith(
      RESEARCH_EXPORT_JOB,
      {},
      expect.objectContaining({
        removeOnComplete: true,
        removeOnFail: true,
        attempts: 1,
      }),
    );
    const { jobId } = add.mock.calls[0][2];
    expect(redis.set).toHaveBeenCalledWith(
      'test:input:' + jobId,
      expect.stringContaining('References'),
      { PX: RESEARCH_EXPORT_TTL_MS },
    );
    expect(redis.set.mock.calls[0][1]).not.toMatch(/private-|outputId|fileId/);
    expect(redis.del).toHaveBeenCalledWith(
      'test:input:' + jobId,
      'test:output:' + jobId,
    );
    await instance.onModuleDestroy();
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('refuses incomplete state, unsupported claims, missing pages and oversized reports', async () => {
    for (const run of [
      { ...report, status: 'unavailable' },
      { ...report, references: report.references.slice(0, 1) },
      { ...report, sections: [] },
      {
        ...report,
        references: report.references.map((r) => ({ ...r, page: 0 })),
      },
    ])
      await expect(service().render('docx', run, 'en')).rejects.toThrow(
        ConflictException,
      );
    await expect(
      service().render(
        'docx',
        { ...report, question: 'x'.repeat(RESEARCH_EXPORT_MAX_BYTES) },
        'en',
      ),
    ).rejects.toThrow(PayloadTooLargeException);
    expect(ready).not.toHaveBeenCalled();
  });
  it('cleans up without exposing a failed worker response', async () => {
    redis.get.mockResolvedValue('internal error');
    await expect(service().render('docx', report, 'en')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(redis.del).toHaveBeenCalledTimes(1);
  });
  it('aborts polling and removes stale work at the document deadline', async () => {
    const timeout = new AbortController();
    const clock = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    redis.get.mockImplementationOnce(() => {
      timeout.abort();
      return Promise.resolve(null);
    });
    try {
      await expect(service().render('docx', report, 'en')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(clock).toHaveBeenCalledWith(RESEARCH_EXPORT_TTL_MS);
      await vi.waitFor(() =>
        expect(remove).toHaveBeenCalledWith(add.mock.calls[0][2].jobId),
      );
      expect(redis.del).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });
});
