import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import {
  ARTICLE_FULL_TEXT_QUEUE,
  ARTICLE_FULL_TEXT_V2_QUEUE,
  DEAD_LETTER_QUEUE,
  TOPIC_SUGGESTION_QUEUE,
  articleFullTextScope,
  backgroundTransportId,
  createQueueOptions,
} from '@researchos/queue';
import { UnrecoverableError, Worker, type Queue } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  embeddedTextPdf,
  imageOnlyPdf,
} from '../../worker/test/fixtures/article-full-text-pdf.fixture.js';
import { articleOcrFixture, listen } from './fixtures/article-ocr-fixture.js';
import {
  holdArticleGet,
  startArticleStorageProxy,
} from './fixtures/article-storage-proxy.js';

const embeddedWord = 'embeddedriver';
const ocrWord = 'scannedforest';
const ocrText = 'Five usable words from OCR ' + ocrWord;
const mixed = Buffer.from(
  embeddedTextPdf(['Five usable words for indexing ' + embeddedWord, ''], [2]),
);
const twoScans = Buffer.from(
  embeddedTextPdf(
    ['Five usable words for indexing ' + embeddedWord, '', ''],
    [2, 3],
  ),
);

type OcrReply = (pages: number[], res: ServerResponse) => void;
type Extraction = {
  id: string;
  job_id: string;
  status: string;
  job_status: string;
  generation: number;
  attempts: number;
  reprocess_count: number;
  partial_reason: string | null;
  indexed_at: Date | null;
  failure_code: string | null;
  chunks: number;
};

function sendPages(
  pages: number[],
  res: ServerResponse,
  failed: number[] = [],
) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  res.end(
    pages
      .map((page) =>
        JSON.stringify(
          failed.includes(page)
            ? { page, status: 'timeout', text: '' }
            : { page, status: 'ok', text: ocrText + ' sheet' + page },
        ),
      )
      .join('\n') + '\n',
  );
}

describe.runIf(
  process.env.CI === 'true' ||
    process.env.ARTICLE_UPLOAD_E2E_STORAGE === 'seaweedfs',
)('Article OCR v2 with SeaweedFS', () => {
  const fixture = articleOcrFixture();
  const {
    article,
    dispatcher,
    seedV2,
    request,
    queue,
    options,
    sweep,
    worker,
  } = fixture;
  const sql = (statement: string, params: unknown[] = []) =>
    fixture.db.query(statement, params);
  const v1 = () => queue(ARTICLE_FULL_TEXT_QUEUE);
  const v2 = () => queue(ARTICLE_FULL_TEXT_V2_QUEUE);
  let ocr: Awaited<ReturnType<typeof listen>>;
  let reply: OcrReply;
  let redirectHits: number;
  let requests: {
    pages: number[];
    lang: string | null;
    sha256: string;
    method?: string;
    type?: string;
  }[];

  beforeEach(async () => {
    reply = sendPages;
    redirectHits = 0;
    requests = [];
    ocr = await listen((req, res) => {
      const url = new URL(req.url!, 'http://localhost');
      if (url.pathname === '/redirected') {
        redirectHits++;
        req.resume();
        res.writeHead(500).end();
        return;
      }
      if (url.pathname !== '/v1/ocr') {
        res.writeHead(404).end();
        return;
      }
      const hash = createHash('sha256');
      req.on('data', (chunk: Buffer) => hash.update(chunk));
      req.on('end', () => {
        const pages = url.searchParams.get('pages')!.split(',').map(Number);
        requests.push({
          pages,
          lang: url.searchParams.get('lang'),
          sha256: hash.digest('hex'),
          method: req.method,
          type: req.headers['content-type'],
        });
        reply(pages, res);
      });
    });
  });

  afterEach(async () => {
    await ocr?.stop();
  });

  const enabled = (more: NodeJS.ProcessEnv = {}) => ({
    ARTICLE_FULL_TEXT_OCR_URL: ocr.url,
    ...more,
  });

  async function extraction(fileId: string, rank = 2): Promise<Extraction> {
    const { rows } = await sql(
      `SELECT e.id, e.job_id, e.status, e.partial_reason, e.reprocess_count, e.indexed_at,
              e.failure_code, e.attempts, j.status AS job_status, j.generation,
              (SELECT count(*)::int FROM article_full_text_chunks WHERE extraction_id = e.id) AS chunks
       FROM article_full_text_extractions e JOIN background_jobs j ON j.id = e.job_id
       WHERE e.file_id = $1 AND e.extractor_rank = $2`,
      [fileId, rank],
    );
    return rows[0];
  }

  async function waitFor(
    fileId: string,
    expected: Partial<Extraction>,
    rank = 2,
  ) {
    await expect
      .poll(() => extraction(fileId, rank), { timeout: 15_000 })
      .toMatchObject(expected);
    return extraction(fileId, rank);
  }

  async function chunks(id: string) {
    return (
      await sql(
        'SELECT page_number, text_source, content FROM article_full_text_chunks WHERE extraction_id = $1 ORDER BY page_number, chunk_no',
        [id],
      )
    ).rows;
  }

  // RES-179 publishes the searchable snapshot; RES-180 supplies the permission-filtered API.
  async function search(fileId: string, word: string): Promise<number[]> {
    const { rows } = await sql(
      `SELECT DISTINCT e.extractor_rank AS rank FROM article_full_text_extractions e
       JOIN article_full_text_chunks c ON c.extraction_id = e.id
       WHERE e.file_id = $1 AND e.status IN ('INDEXED', 'PARTIAL')
         AND to_tsvector('simple', c.content) @@ websearch_to_tsquery('simple', $2)`,
      [fileId, word],
    );
    return rows.map((row: { rank: number }) => row.rank);
  }

  async function outbox(job: string, destination = 'WORK') {
    return (
      await sql(
        'SELECT generation, dispatched_at FROM outbox WHERE job_id = $1 AND destination = $2 ORDER BY generation',
        [job, destination],
      )
    ).rows;
  }

  async function noDlq(row: Extraction) {
    expect(await outbox(row.job_id, 'DLQ')).toEqual([]);
    expect(
      await queue(DEAD_LETTER_QUEUE).getJob(
        backgroundTransportId(row.job_id, row.generation),
      ),
    ).toBeUndefined();
  }

  async function runDispatch(env: NodeJS.ProcessEnv = {}) {
    const service = await dispatcher(env);
    try {
      await service.dispatchBatch();
      await service.dispatchBatch();
    } finally {
      await service.onModuleDestroy();
    }
  }

  async function transportState(
    q: Queue,
    row: Pick<Extraction, 'job_id' | 'generation'>,
  ) {
    return (
      await q.getJob(backgroundTransportId(row.job_id, row.generation))
    )?.getState();
  }

  async function delivery(q: Queue, jobId: string, generation: number) {
    return q.add(
      'execute',
      { jobId, generation },
      { jobId: backgroundTransportId(jobId, generation) },
    );
  }

  async function failDelivery(q: Queue, row: Extraction, stall = false) {
    const held = Promise.withResolvers<void>();
    const claimed = Promise.withResolvers<void>();
    let recoveredInHandler = false;
    const transportOptions = createQueueOptions(
      process.env.REDIS_URL!,
      q.opts.prefix,
      'worker',
    );
    const transport = new Worker(
      q.name,
      async () => {
        claimed.resolve();
        if (stall) await held.promise;
        throw new UnrecoverableError(
          'Fixture transport failure outside the handler',
        );
      },
      {
        ...transportOptions,
        autorun: false,
        lockDuration: 300,
        stalledInterval: 100,
        skipLockRenewal: stall,
        maxStalledCount: 0,
      },
    );
    transport.on('error', () => undefined); // A stalled handler no longer owns the BullMQ lock.
    const running = transport.run();
    let recovery: Worker | undefined;
    try {
      await delivery(q, row.job_id, row.generation);
      if (stall) {
        await expect
          .poll(() => transportState(q, row), { timeout: 5_000 })
          .toBe('active');
        await claimed.promise;
        // BullMQ moves a stalled delivery back to wait with a deferred failure.
        // An idle consumer must pick it up to finalize it while the first is held.
        recovery = new Worker(
          q.name,
          async () => {
            recoveredInHandler = true;
          },
          {
            ...transportOptions,
            drainDelay: 1,
            stalledInterval: 100,
            maxStalledCount: 0,
          },
        );
      }
      await expect
        // The stopped production worker may still own the 30 s stalled-check key.
        .poll(() => transportState(q, row), { timeout: stall ? 35_000 : 5_000 })
        .toBe('failed');
      if (stall) {
        const job = await q.getJob(
          backgroundTransportId(row.job_id, row.generation),
        );
        expect(job?.failedReason).toContain('stalled');
        expect(recoveredInHandler).toBe(false);
      }
    } finally {
      held.resolve();
      await Promise.all([transport.close(), recovery?.close()]);
      await running;
    }
  }

  async function age(fileId: string, hours = 9) {
    await sql(
      "UPDATE article_full_text_extractions SET indexed_at = now() - $2 * interval '1 hour' WHERE file_id = $1 AND extractor_rank = 2",
      [fileId, hours],
    );
  }

  async function seedPartial(fileId: string, old = true) {
    await seedV2(fileId);
    const row = await extraction(fileId);
    await sql(
      "UPDATE article_full_text_extractions SET status = 'PARTIAL', partial_reason = 'ocr_unavailable', indexed_at = now() WHERE id = $1",
      [row.id],
    );
    await sql("UPDATE background_jobs SET status = 'COMPLETED' WHERE id = $1", [
      row.job_id,
    ]);
    await sql('UPDATE outbox SET dispatched_at = now() WHERE job_id = $1', [
      row.job_id,
    ]);
    if (old) await age(fileId);
    return row;
  }

  async function pendingOcrJobs(): Promise<number> {
    const { rows } = await sql(
      "SELECT count(*)::int AS count FROM background_jobs WHERE queue_prefix = $1 AND status = 'PENDING'",
      [articleFullTextScope(options().prefix!, ARTICLE_FULL_TEXT_V2_QUEUE)],
    );
    return rows[0].count;
  }

  it('AC4 publishes mixed and image-only PDFs and removes the v1 snapshot', async () => {
    const a = await article(mixed);
    const b = await article(Buffer.from(imageOnlyPdf()));
    const stopV1 = await worker({});
    await waitFor(a.fileId, { status: 'INDEXED', chunks: 1 }, 1);
    await waitFor(
      b.fileId,
      { status: 'FAILED', failure_code: 'no_usable_text' },
      1,
    );
    await stopV1();
    await seedV2(a.fileId, b.fileId);
    await worker(enabled());
    const indexed = await waitFor(a.fileId, {
      status: 'INDEXED',
      job_status: 'COMPLETED',
      chunks: 2,
    });
    expect(await chunks(indexed.id)).toEqual([
      {
        page_number: 1,
        text_source: 'embedded',
        content: expect.stringContaining(embeddedWord),
      },
      {
        page_number: 2,
        text_source: 'ocr',
        content: expect.stringContaining(ocrWord),
      },
    ]);
    await waitFor(a.fileId, { status: 'SUPERSEDED', chunks: 0 }, 1);
    await waitFor(b.fileId, { status: 'SUPERSEDED', chunks: 0 }, 1);
    const image = await waitFor(b.fileId, { status: 'INDEXED', chunks: 1 });
    expect(await chunks(image.id)).toEqual([
      {
        page_number: 1,
        text_source: 'ocr',
        content: expect.stringContaining(ocrWord),
      },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests).toContainEqual({
      pages: [2],
      lang: 'vie+eng',
      sha256: createHash('sha256').update(mixed).digest('hex'),
      method: 'POST',
      type: 'application/pdf',
    });
  });

  it('AC4 supersedes PENDING and PROCESSING v1 and closes a failed Redis delivery without DLQ', async () => {
    const processing = await article(mixed);
    const pending = await article(mixed);
    const stale = await extraction(pending.fileId, 1);
    await sql(
      "UPDATE outbox SET available_at = now() + interval '1 day' WHERE job_id = $1",
      [stale.job_id],
    );
    await failDelivery(v1(), stale);

    const proxy = await startArticleStorageProxy(process.env.S3_ENDPOINT!);
    const gate = holdArticleGet();
    proxy.interceptGet(processing.key, gate.run);
    let stopV1: (() => Promise<void>) | undefined;
    try {
      stopV1 = await worker({ S3_ENDPOINT: proxy.endpoint });
      await gate.wait();
      await waitFor(
        processing.fileId,
        { status: 'PROCESSING', job_status: 'PENDING' },
        1,
      );
      expect(await extraction(pending.fileId, 1)).toMatchObject({
        status: 'PENDING',
        job_status: 'PENDING',
      });
      await seedV2(processing.fileId, pending.fileId);
      await worker(enabled());
      for (const a of [processing, pending]) {
        await waitFor(a.fileId, { status: 'INDEXED' });
        await waitFor(a.fileId, { status: 'SUPERSEDED', chunks: 0 }, 1);
      }
      await sweep(enabled());
      await sql('UPDATE outbox SET available_at = now() WHERE job_id = $1', [
        stale.job_id,
      ]);
      await runDispatch(enabled());
      for (const a of [processing, pending]) {
        await waitFor(
          a.fileId,
          { status: 'SUPERSEDED', job_status: 'COMPLETED', chunks: 0 },
          1,
        );
      }
      await noDlq(stale);
    } finally {
      gate.release();
      try {
        await stopV1?.();
      } finally {
        await proxy.stop();
      }
    }
  });

  it('AC4 recovery does not dead-letter a failed v1 delivery after v2 supersedes it', async () => {
    const a = await article(mixed);
    const stale = await extraction(a.fileId, 1);
    await sql(
      `UPDATE outbox SET available_at = now() + interval '1 day',
          dispatched_at = now() - interval '31 seconds' WHERE job_id = $1`,
      [stale.job_id],
    );
    await failDelivery(v1(), stale);
    await seedV2(a.fileId);

    // Hold only the obsolete job row so v2 can publish while sweep cannot
    // close v1. Then run recovery before the next sweep.
    await sql('BEGIN');
    try {
      await sql('SELECT id FROM background_jobs WHERE id = $1 FOR UPDATE', [
        stale.job_id,
      ]);
      const stop = await worker(enabled());
      await waitFor(a.fileId, { status: 'INDEXED', job_status: 'COMPLETED' });
      await waitFor(
        a.fileId,
        { status: 'SUPERSEDED', job_status: 'PENDING', chunks: 0 },
        1,
      );
      await stop();
    } finally {
      await sql('ROLLBACK');
    }
    await sql('UPDATE outbox SET available_at = now() WHERE job_id = $1', [
      stale.job_id,
    ]);
    await runDispatch(enabled());
    await sweep(enabled());
    await noDlq(stale);
    expect(await extraction(a.fileId, 1)).toMatchObject({
      status: 'SUPERSEDED',
      job_status: 'COMPLETED',
      chunks: 0,
    });
  });

  it('AC4 supersedes a v1 job that was queued after v2 published, without parsing', async () => {
    const a = await article(mixed);
    const early = await extraction(a.fileId, 1);
    await sql('DELETE FROM background_jobs WHERE id = $1', [early.job_id]);
    await sql('DELETE FROM article_full_text_extractions WHERE file_id = $1', [
      a.fileId,
    ]);
    await seedV2(a.fileId);
    const stop = await worker(enabled());
    await waitFor(a.fileId, { status: 'INDEXED', job_status: 'COMPLETED' });
    await stop();
    await fixture.seedV1(a.fileId);
    // A parse would fail without the stored PDF, so only the claim can close it.
    await fixture.storage.deleteObject(a.key);
    await worker(enabled());
    const late = await waitFor(
      a.fileId,
      { status: 'SUPERSEDED', job_status: 'COMPLETED', attempts: 0 },
      1,
    );
    await noDlq(late);
  });

  async function failedV1Delivery() {
    const a = await article(mixed);
    const stale = await extraction(a.fileId, 1);
    await sql(
      `UPDATE outbox SET available_at = now() + interval '1 day',
          dispatched_at = now() - interval '31 seconds' WHERE job_id = $1`,
      [stale.job_id],
    );
    await failDelivery(v1(), stale);
    await sql('UPDATE outbox SET available_at = now() WHERE job_id = $1', [
      stale.job_id,
    ]);
    return { a, stale };
  }

  it('AC4 recovery waits for an open supersede before it decides on a dead letter', async () => {
    const { a, stale } = await failedV1Delivery();
    let recovery: Promise<void> | undefined;
    await sql('BEGIN');
    try {
      await sql(
        "UPDATE article_full_text_extractions SET status = 'SUPERSEDED' WHERE id = $1",
        [stale.id],
      );
      recovery = runDispatch();
      await expect
        .poll(
          async () => {
            await sql('SELECT pg_stat_clear_snapshot()');
            const { rows } = await sql(
              `SELECT EXISTS (SELECT 1 FROM pg_stat_activity a
                 WHERE a.datname = current_database()
                   AND pg_backend_pid() = ANY(pg_blocking_pids(a.pid))) AS blocked`,
            );
            return rows[0].blocked;
          },
          { timeout: 10_000 },
        )
        .toBe(true);
      await sql('COMMIT');
    } catch (error) {
      await sql('ROLLBACK');
      throw error;
    } finally {
      await recovery;
    }
    await noDlq(stale);
    expect(await extraction(a.fileId, 1)).toMatchObject({
      status: 'SUPERSEDED',
      job_status: 'COMPLETED',
    });
  });

  it('AC4 recovery closes a failed delivery of a withdrawn PDF without a dead letter', async () => {
    const { a, stale } = await failedV1Delivery();
    await request('owner').delete(a.path).expect(200);
    await runDispatch();
    await noDlq(stale);
    expect(await extraction(a.fileId, 1)).toMatchObject({
      status: 'INVALIDATED',
      job_status: 'COMPLETED',
    });
  });

  const failures: [string, OcrReply][] = [
    [
      '5xx',
      (_pages, res) => {
        res.writeHead(503).end();
      },
    ],
    [
      'disconnect',
      (_pages, res) => {
        res.destroy();
      },
    ],
    [
      'invalid contract',
      (_pages, res) => {
        res.writeHead(200).end('{"wrong":true}\n');
      },
    ],
    [
      'redirect',
      (_pages, res) => {
        res.writeHead(307, { Location: ocr.url + '/redirected' }).end();
      },
    ],
  ];

  it.each(failures)(
    'AC5 %s publishes searchable PARTIAL without DLQ or redirect upload',
    async (_name, fail) => {
      const a = await article(mixed);
      const stop = await worker({});
      await waitFor(a.fileId, { status: 'INDEXED' }, 1);
      expect(await search(a.fileId, embeddedWord)).toEqual([1]);
      await stop();
      reply = fail;
      await seedV2(a.fileId);
      await worker(enabled());
      const partial = await waitFor(a.fileId, {
        status: 'PARTIAL',
        partial_reason: 'ocr_unavailable',
        job_status: 'COMPLETED',
        attempts: 1,
        chunks: 1,
      });
      expect(await search(a.fileId, embeddedWord)).toEqual([2]);
      expect(requests).toHaveLength(1);
      expect(redirectHits).toBe(0);
      await noDlq(partial);
    },
  );

  it.each([
    ['page timeout', 'ocr_page_failed', [2, 3]],
    ['page cap', 'ocr_page_limit', [2]],
    ['job deadline', 'ocr_page_failed', [2, 3]],
  ] as const)(
    'AC5 %s preserves embedded text and completed OCR pages',
    async (mode, reason, sent) => {
      const a = await article(twoScans);
      const stop = await worker({});
      await waitFor(a.fileId, { status: 'INDEXED' }, 1);
      expect(await search(a.fileId, embeddedWord)).toEqual([1]);
      await stop();

      let hangClosed = false;
      if (mode === 'page timeout')
        reply = (pages, res) => sendPages(pages, res, [3]);
      if (mode === 'job deadline') {
        reply = (_pages, res) => {
          res.socket!.once('close', () => {
            hangClosed = true;
          });
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          res.write(
            JSON.stringify({ page: 2, status: 'ok', text: ocrText }) + '\n',
          );
        };
      }
      await seedV2(a.fileId);
      await worker(
        enabled({
          ARTICLE_FULL_TEXT_OCR_MAX_PAGES: mode === 'page cap' ? '1' : '200',
          ARTICLE_FULL_TEXT_OCR_JOB_TIMEOUT_MS:
            mode === 'job deadline' ? '1000' : '1800000',
        }),
      );
      const partial = await waitFor(a.fileId, {
        status: 'PARTIAL',
        partial_reason: reason,
        job_status: 'COMPLETED',
        attempts: 1,
        chunks: 2,
      });
      if (mode === 'job deadline') {
        await expect.poll(() => hangClosed, { timeout: 3_000 }).toBe(true);
      }
      expect(requests.map((call) => call.pages)).toEqual([sent]);
      expect(await search(a.fileId, embeddedWord)).toEqual([2]);
      expect(await search(a.fileId, ocrWord)).toEqual([2]);
      await noDlq(partial);
    },
  );

  it('AC6 reopens once under competing sweeps, fences old generation, and keeps PARTIAL searchable until INDEXED', async () => {
    const a = await article(twoScans);
    await seedV2(a.fileId);
    reply = (pages, res) => sendPages(pages, res, [3]);
    const stop = await worker(enabled());
    const partial = await waitFor(a.fileId, {
      status: 'PARTIAL',
      job_status: 'COMPLETED',
      generation: 0,
    });
    expect(await search(a.fileId, ocrWord)).toEqual([2]);
    await expect.poll(() => transportState(v2(), partial)).toBe('completed');
    await stop();

    await age(a.fileId);
    const settings = enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' });
    await sql('BEGIN');
    let firstSweep: Promise<void> | undefined;
    try {
      await sql('SELECT id FROM output_files WHERE id = $1 FOR UPDATE', [
        a.fileId,
      ]);
      firstSweep = sweep(settings);
      await expect
        .poll(
          async () => {
            await sql('SELECT pg_stat_clear_snapshot()');
            const { rows } = await sql(
              `SELECT EXISTS (SELECT 1 FROM pg_stat_activity a
           WHERE a.datname = current_database()
             AND a.query ILIKE '%FOR SHARE%'
             AND pg_backend_pid() = ANY(pg_blocking_pids(a.pid))) AS blocked`,
            );
            return rows[0].blocked;
          },
          { timeout: 5_000 },
        )
        .toBe(true);
      // Both sweeps see the due PARTIAL. The second cannot take the first
      // sweep's advisory lock while that sweep waits for the file.
      await sweep(settings);
      expect(await outbox(partial.job_id)).toHaveLength(1);
    } finally {
      await sql('ROLLBACK');
      await firstSweep;
    }
    expect(await outbox(partial.job_id)).toEqual([
      { generation: 0, dispatched_at: expect.any(Date) },
      { generation: 1, dispatched_at: null },
    ]);
    expect(await extraction(a.fileId)).toMatchObject({
      status: 'PARTIAL',
      reprocess_count: 1,
      generation: 1,
      attempts: 0,
    });
    await sql(
      "UPDATE outbox SET available_at = now() + interval '1 day' WHERE job_id = $1 AND generation = 1",
      [partial.job_id],
    );
    await v2().remove(backgroundTransportId(partial.job_id, 0));
    const old = await delivery(v2(), partial.job_id, 0);
    const before = requests.length;
    let held: ServerResponse | undefined;
    reply = (_pages, res) => {
      held = res;
    };
    await worker(enabled());
    await expect.poll(() => old.getState()).toBe('completed');
    expect(requests).toHaveLength(before);
    expect(await extraction(a.fileId)).toMatchObject({
      generation: 1,
      attempts: 0,
      status: 'PARTIAL',
    });

    await sql(
      'UPDATE outbox SET available_at = now() WHERE job_id = $1 AND generation = 1',
      [partial.job_id],
    );
    await expect.poll(() => Boolean(held), { timeout: 15_000 }).toBe(true);
    try {
      expect(await extraction(a.fileId)).toMatchObject({
        generation: 1,
        attempts: 1,
        status: 'PARTIAL',
        partial_reason: 'ocr_page_failed',
      });
      expect(await search(a.fileId, ocrWord)).toEqual([2]);
    } finally {
      sendPages([2, 3], held!);
    }
    await waitFor(a.fileId, {
      status: 'INDEXED',
      partial_reason: null,
      job_status: 'COMPLETED',
      generation: 1,
      chunks: 3,
    });
  });

  it('AC6 keeps old OCR page text after worse retries and stops after three reprocesses', async () => {
    const a = await article(twoScans);
    await seedV2(a.fileId);
    reply = (pages, res) => sendPages(pages, res, [3]);
    await worker(enabled());
    const partial = await waitFor(a.fileId, {
      status: 'PARTIAL',
      job_status: 'COMPLETED',
    });
    const snapshot = await chunks(partial.id);
    reply = (pages, res) => sendPages(pages, res, pages);
    for (const generation of [1, 2, 3]) {
      const dueHours = 2 ** (generation - 1);
      await age(a.fileId, dueHours - 0.05);
      await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
      expect(await extraction(a.fileId)).toMatchObject({
        generation: generation - 1,
        reprocess_count: generation - 1,
      });
      await age(a.fileId, dueHours + 0.05);
      await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
      await waitFor(a.fileId, {
        status: 'PARTIAL',
        job_status: 'COMPLETED',
        generation,
        reprocess_count: generation,
      });
      expect(await chunks(partial.id)).toEqual(snapshot);
      expect(await search(a.fileId, ocrWord)).toEqual([2]);
    }
    await age(a.fileId);
    await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
    expect(
      (await outbox(partial.job_id)).map(
        (row: { generation: number }) => row.generation,
      ),
    ).toEqual([0, 1, 2, 3]);
    expect(await extraction(a.fileId)).toMatchObject({
      generation: 3,
      reprocess_count: 3,
      job_status: 'COMPLETED',
    });
  });

  it('AC6 counts the next delay from a reprocess that failed', async () => {
    const a = await article(twoScans);
    await seedV2(a.fileId);
    reply = (pages, res) => sendPages(pages, res, [3]);
    const stop = await worker(enabled());
    const partial = await waitFor(a.fileId, {
      status: 'PARTIAL',
      job_status: 'COMPLETED',
    });
    const snapshot = await chunks(partial.id);
    await stop();
    await fixture.storage.deleteObject(a.key);
    await age(a.fileId);
    const settings = enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' });
    await sweep(settings);
    await worker(enabled());
    const failed = await waitFor(a.fileId, {
      status: 'PARTIAL',
      job_status: 'COMPLETED',
      generation: 1,
      attempts: 1,
    });
    expect(Date.now() - failed.indexed_at!.getTime()).toBeLessThan(60_000);
    await sweep(settings);
    expect(await extraction(a.fileId)).toMatchObject({
      generation: 1,
      reprocess_count: 1,
    });
    expect(await chunks(partial.id)).toEqual(snapshot);
    await noDlq(failed);
  });

  it(
    'AC6 keeps PARTIAL on a BullMQ stall and reopens the failed transport generation',
    { timeout: 65_000 },
    async () => {
      const a = await article(twoScans);
      await seedV2(a.fileId);
      reply = (pages, res) => sendPages(pages, res, [3]);
      const stop = await worker(enabled());
      const partial = await waitFor(a.fileId, {
        status: 'PARTIAL',
        job_status: 'COMPLETED',
      });
      const snapshot = await chunks(partial.id);
      await expect.poll(() => transportState(v2(), partial)).toBe('completed');
      await stop();
      await age(a.fileId);
      await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
      const reopened = await extraction(a.fileId);
      expect(reopened).toMatchObject({
        status: 'PARTIAL',
        generation: 1,
        job_status: 'PENDING',
      });
      await failDelivery(v2(), reopened, true);
      await runDispatch(enabled());
      expect(await extraction(a.fileId)).toMatchObject({
        status: 'PARTIAL',
        generation: 1,
        job_status: 'FAILED',
      });
      expect(await search(a.fileId, ocrWord)).toEqual([2]);
      expect(await chunks(partial.id)).toEqual(snapshot);
      expect(await outbox(reopened.job_id, 'DLQ')).toEqual([
        { generation: 1, dispatched_at: expect.any(Date) },
      ]);
      // The stall is an outcome too, so the next delay starts again.
      await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
      expect(await extraction(a.fileId)).toMatchObject({ generation: 1 });
      await age(a.fileId);
      await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
      expect(await extraction(a.fileId)).toMatchObject({
        status: 'PARTIAL',
        generation: 2,
        job_status: 'PENDING',
        reprocess_count: 2,
      });
      reply = sendPages;
      await worker(enabled());
      await waitFor(a.fileId, { status: 'INDEXED', generation: 2, chunks: 3 });
    },
  );

  it('AC6 withdrawing a PDF during reprocess invalidates it and prevents a late publish', async () => {
    const a = await article(twoScans);
    await seedV2(a.fileId);
    reply = (pages, res) => sendPages(pages, res, [3]);
    await worker(enabled());
    await waitFor(a.fileId, {
      status: 'PARTIAL',
      job_status: 'COMPLETED',
      chunks: 2,
    });
    await age(a.fileId);
    let held: ServerResponse | undefined;
    reply = (_pages, res) => {
      held = res;
    };
    await sweep(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '1' }));
    await expect.poll(() => Boolean(held), { timeout: 15_000 }).toBe(true);
    try {
      await request('owner').delete(a.path).expect(200);
    } finally {
      sendPages([2, 3], held!);
    }
    await waitFor(a.fileId, {
      status: 'INVALIDATED',
      chunks: 0,
      job_status: 'COMPLETED',
      generation: 1,
    });
    expect(await search(a.fileId, ocrWord)).toEqual([]);
  });
  it.each([
    ['blank', ''],
    ['invalid', 'file:///no-ocr'],
  ])(
    'AC7 %s URL freezes v2 publish, consume, backfill and reopen while v1 still indexes',
    async (_mode, url) => {
      const notDispatched = await article(mixed);
      const alreadyQueued = await article(mixed);
      const backfill = await article(mixed);
      const due = await article(mixed);
      const fallback = await article(mixed);
      await seedV2(notDispatched.fileId, alreadyQueued.fileId, fallback.fileId);
      const undispatched = await extraction(notDispatched.fileId);
      const queued = await extraction(alreadyQueued.fileId);
      const failed = await extraction(fallback.fileId);
      const partial = await seedPartial(due.fileId);
      const oldV1 = await extraction(fallback.fileId, 1);
      await sql('DELETE FROM background_jobs WHERE id = $1', [oldV1.job_id]);
      await sql(
        "UPDATE article_full_text_extractions SET status = 'FAILED', failure_code = 'unavailable' WHERE id = $1",
        [failed.id],
      );
      await sql("UPDATE background_jobs SET status = 'FAILED' WHERE id = $1", [
        failed.job_id,
      ]);
      await sql(
        'UPDATE outbox SET dispatched_at = now() WHERE job_id IN ($1, $2)',
        [queued.job_id, failed.job_id],
      );
      await delivery(v2(), queued.job_id, 0);

      const disabled = {
        ARTICLE_FULL_TEXT_OCR_URL: url,
        ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '10',
        ARTICLE_FULL_TEXT_BACKFILL_WINDOW: '10',
      };
      const stop = await worker(disabled);
      await waitFor(backfill.fileId, { status: 'INDEXED' }, 1);
      await waitFor(fallback.fileId, { status: 'INDEXED', generation: 0 }, 1);
      await sweep(disabled);
      await runDispatch(disabled);
      expect(await outbox(undispatched.job_id)).toEqual([
        { generation: 0, dispatched_at: null },
      ]);
      expect(await transportState(v2(), undispatched)).toBeUndefined();
      expect(await transportState(v2(), queued)).toBe('waiting');
      expect(await extraction(alreadyQueued.fileId)).toMatchObject({
        generation: 0,
        status: 'PENDING',
        attempts: 0,
      });
      expect(await extraction(backfill.fileId)).toBeUndefined();
      expect(await outbox(partial.job_id)).toEqual([
        { generation: 0, dispatched_at: expect.any(Date) },
      ]);
      expect(await extraction(due.fileId)).toMatchObject({
        generation: 0,
        reprocess_count: 0,
      });
      expect(requests).toEqual([]);
      await stop();

      await worker(enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '10' }));
      for (const a of [notDispatched, alreadyQueued, backfill]) {
        await waitFor(a.fileId, {
          status: 'INDEXED',
          generation: 0,
          attempts: 1,
        });
      }
      await waitFor(due.fileId, {
        status: 'INDEXED',
        generation: 1,
        reprocess_count: 1,
      });
    },
  );

  it('AC8 pauses on fresh outages and shares the last backfill slot with due reprocesses', async () => {
    const old = [
      await article(mixed),
      await article(mixed),
      await article(mixed),
    ];
    const fresh = [await article(mixed), await article(mixed)];
    const occupying = await article(mixed);
    const rows = [];
    for (const a of old) rows.push(await seedPartial(a.fileId, false));
    await seedV2(occupying.fileId);
    const window = enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '5' });

    await sweep(window);
    expect(await pendingOcrJobs()).toBe(1);
    for (const a of fresh) expect(await extraction(a.fileId)).toBeUndefined();
    for (const a of old) await age(a.fileId);
    // One replica: two would take turns on the advisory lock in any order.
    await sweep(window);
    expect(await pendingOcrJobs()).toBe(5);
    for (const [index, a] of old.entries()) {
      expect(await extraction(a.fileId)).toMatchObject({
        status: 'PARTIAL',
        generation: 1,
        reprocess_count: 1,
      });
      expect(await outbox(rows[index]!.job_id)).toHaveLength(2);
    }
    const backfilled = await Promise.all(
      fresh.map((a) => extraction(a.fileId)),
    );
    expect(backfilled.filter(Boolean)).toEqual([
      expect.objectContaining({ status: 'PENDING', generation: 0 }),
    ]);
  });

  it('AC8 two live workers backfill each eligible file once within the window', async () => {
    const candidates = [
      await article(mixed),
      await article(mixed),
      await article(mixed),
    ];
    await v2().pause();
    const settings = enabled({ ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '3' });
    await Promise.all([worker(settings), worker(settings)]);
    // Live workers sweep on their own timers, behind the shared advisory lock.
    await expect.poll(() => pendingOcrJobs(), { timeout: 15_000 }).toBe(3);
    for (const a of candidates) {
      const { rows } = await sql(
        'SELECT job_id FROM article_full_text_extractions WHERE file_id = $1 AND extractor_rank = 2',
        [a.fileId],
      );
      expect(rows).toHaveLength(1);
      expect(await outbox(rows[0].job_id)).toHaveLength(1);
    }
    await v2().resume();
    for (const a of candidates)
      await waitFor(a.fileId, { status: 'INDEXED', generation: 0 });
  });

  it(
    'AC9 dispatches topic work before its 15 s deadline behind 50 v1 and 50 v2 WORK rows',
    { timeout: 25_000 },
    async () => {
      const scopes = [
        articleFullTextScope(options().prefix!),
        articleFullTextScope(options().prefix!, ARTICLE_FULL_TEXT_V2_QUEUE),
      ];
      await sql(
        `WITH work AS (
        INSERT INTO background_jobs (queue_prefix, owner_id, kind, idempotency_key, payload)
        SELECT scope, $2, 'article-full-text', scope || ':' || file, jsonb_build_object('fileId', file)
        FROM unnest($1::text[]) AS scopes(scope)
        CROSS JOIN (SELECT gen_random_uuid() AS file FROM generate_series(1, 50)) f
        RETURNING id
      ) INSERT INTO outbox (job_id, generation, available_at)
        SELECT id, 0, now() - interval '1 hour' FROM work`,
        [scopes, fixture.owner],
      );
      const backlog = await sql(
        `SELECT j.queue_prefix, count(*)::int AS count FROM outbox o JOIN background_jobs j ON j.id = o.job_id
       WHERE o.destination = 'WORK' AND o.available_at <= now() AND o.dispatched_at IS NULL
       AND j.kind = 'article-full-text' AND j.status = 'PENDING' AND o.generation = j.generation
       GROUP BY j.queue_prefix ORDER BY j.queue_prefix`,
      );
      expect(backlog.rows).toEqual(
        scopes.map((scope) => ({ queue_prefix: scope, count: 50 })),
      );

      const service = await dispatcher(
        enabled({ OLLAMA_EMBEDDING_DIGEST: 'a'.repeat(64) }),
      );
      try {
        const accepted = await request('owner')
          .post('/taxonomy/topic-suggestions')
          .send({ title: 'River sample analysis' })
          .expect(202);
        const id: string = accepted.body.data.requestId;
        service.onModuleInit();
        const readTiming = async () => {
          const { rows } = await sql(
            `SELECT o.dispatched_at < t.deadline_at AS in_time,
           extract(epoch FROM coalesce(o.dispatched_at, clock_timestamp()) - (t.deadline_at - interval '15 seconds')) * 1000 AS elapsed_ms,
           o.dispatched_at IS NOT NULL AS dispatched
           FROM outbox o JOIN topic_suggestion_requests t ON t.job_id = o.job_id
           WHERE o.job_id = $1 AND o.destination = 'WORK'`,
            [id],
          );
          return rows[0];
        };
        try {
          await expect
            .poll(async () => (await readTiming()).dispatched, {
              timeout: 15_000,
              interval: 50,
            })
            .toBe(true);
        } finally {
          const timing = await readTiming();
          console.info(
            'AC9 topic %s after %d ms (deadline 15000 ms)',
            timing.dispatched ? 'dispatched' : 'still pending',
            Math.round(Number(timing.elapsed_ms)),
          );
        }
        const timing = await readTiming();
        expect(timing.in_time).toBe(true);
        expect(
          await queue(TOPIC_SUGGESTION_QUEUE).getJob(
            backgroundTransportId(id, 0),
          ),
        ).toBeDefined();
        expect(await v1().getWaitingCount()).toBe(50);
        expect(await v2().getWaitingCount()).toBe(50);
      } finally {
        await service.onModuleDestroy();
      }
    },
  );

  it('AC9 the pre-OCR scope dispatches v1 and leaves v2 WORK undispatched', async () => {
    const a = await article(mixed);
    await seedV2(a.fileId);
    const embedded = await extraction(a.fileId, 1);
    const scanned = await extraction(a.fileId);
    await runDispatch();
    expect(await transportState(v1(), embedded)).toBe('waiting');
    expect(await transportState(v2(), scanned)).toBeUndefined();
    expect(await outbox(scanned.job_id)).toEqual([
      { generation: 0, dispatched_at: null },
    ]);
  });

  it(
    'AC10 only an admin can retry v2 after the missing PDF is restored',
    { timeout: 45_000 },
    async () => {
      const a = await article(mixed);
      const stopV1 = await worker({});
      await waitFor(a.fileId, { status: 'INDEXED' }, 1);
      await stopV1();

      await seedV2(a.fileId);
      await fixture.storage.deleteObject(a.key);
      const stop = await worker(enabled());
      const pending = await extraction(a.fileId);
      const transportId = backgroundTransportId(pending.job_id, 0);
      for (const attempts of [1, 2]) {
        await waitFor(a.fileId, { status: 'PENDING', attempts });
        await expect
          .poll(() => transportState(v2(), pending), { timeout: 5_000 })
          .toBe('delayed');
        await (await v2().getJob(transportId))!.promote();
      }
      const failed = await waitFor(a.fileId, {
        status: 'FAILED',
        job_status: 'FAILED',
        failure_code: 'unavailable',
        generation: 0,
        attempts: 3,
        chunks: 0,
      });
      await expect
        .poll(() => queue(DEAD_LETTER_QUEUE).getJob(transportId))
        .toBeDefined();
      await stop();

      const retry = '/jobs/' + failed.job_id + '/retry';
      await request().post(retry).expect(401);
      await request('owner').post(retry).expect(403);
      await request('admin')
        .get('/jobs/' + failed.job_id)
        .expect(403);
      const {
        rows: [metadata],
      } = await sql(
        "SELECT id FROM background_jobs WHERE kind = 'article-pdf-metadata' AND idempotency_key = $1",
        [a.uploadId],
      );
      await sql("UPDATE background_jobs SET status = 'FAILED' WHERE id = $1", [
        metadata.id,
      ]);
      await request('admin')
        .post('/jobs/' + metadata.id + '/retry')
        .expect(403);
      await fixture.storage.putObject(a.key, mixed, 'application/pdf');
      await request('admin').post(retry).expect(202);
      expect(await extraction(a.fileId)).toMatchObject({
        status: 'PENDING',
        generation: 1,
        attempts: 0,
        failure_code: null,
      });
      await worker(enabled());
      await waitFor(a.fileId, {
        status: 'INDEXED',
        generation: 1,
        attempts: 1,
        chunks: 2,
      });
      await request('admin').post(retry).expect(409);
    },
  );
});
