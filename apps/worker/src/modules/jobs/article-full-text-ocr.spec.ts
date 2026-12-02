import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mergeArticleFullTextOcr,
  requestArticleFullTextOcr,
  resolveArticleFullTextOcr,
} from './article-full-text-ocr.js';

const pdf = new TextEncoder().encode('%PDF-1.7 test');
const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

function settings(url: string, jobTimeoutMs = 5_000) {
  const resolved = resolveArticleFullTextOcr({
    get: (key: string) =>
      ({
        ARTICLE_FULL_TEXT_OCR_URL: url,
        ARTICLE_FULL_TEXT_OCR_JOB_TIMEOUT_MS: String(jobTimeoutMs),
      })[key] as never,
  });
  if (!resolved) throw new Error('OCR is disabled');
  return resolved;
}

async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function row(page: number, text: string, status = 'ok'): string {
  return `${JSON.stringify({ page, status, text })}\n`;
}

async function read(
  body: string,
  pages = [1, 2],
): Promise<{ texts: [number, string][]; failure?: string }> {
  const url = await serve((request, response) => {
    request.resume().on('end', () => response.end(body));
  });
  const { texts, failure } = await requestArticleFullTextOcr(
    pdf,
    pages,
    settings(url),
  );
  return { texts: [...texts], failure };
}

describe('Article full-text OCR settings', () => {
  it.each(['', '   ', 'not a url', 'ftp://host', 'http://user:pw@host'])(
    'turns OCR off for %j',
    (url) => {
      expect(() => settings(url)).toThrow('OCR is disabled');
    },
  );
});

describe('Article full-text OCR client', () => {
  it('sends the PDF once and reads one line per page', async () => {
    let received = '';
    let requestUrl = '';
    const url = await serve((request, response) => {
      requestUrl = request.url ?? '';
      request.setEncoding('utf8');
      request.on('data', (data: string) => (received += data));
      request.on('end', () => response.end(row(3, 'ba') + row(7, 'bảy')));
    });
    const result = await requestArticleFullTextOcr(pdf, [3, 7], settings(url));
    expect(result).toEqual({
      texts: new Map([
        [3, 'ba'],
        [7, 'bảy'],
      ]),
      failure: undefined,
    });
    expect(requestUrl).toBe('/v1/ocr?pages=3%2C7&lang=vie%2Beng');
    expect(received).toBe('%PDF-1.7 test');
  });

  it.each([
    ['a timed out page', row(1, 'một') + row(2, '', 'timeout')],
    ['a missing page', row(1, 'một')],
    ['an unrequested page', row(1, 'một') + row(2, 'hai') + row(9, 'x')],
    ['an invalid line', `${row(1, 'một')}not json\n`],
  ])('reports %s as a page failure', async (_name, body) => {
    expect((await read(body)).failure).toBe('ocr_page_failed');
  });

  it('drops the text of a page that has two lines', async () => {
    expect(await read(row(1, 'a') + row(1, 'b') + row(2, 'c'))).toEqual({
      texts: [[2, 'c']],
      failure: 'ocr_page_failed',
    });
  });

  it.each([
    ['an unknown status', row(2, 'x', 'done')],
    ['no text', `${JSON.stringify({ page: 2, status: 'ok' })}\n`],
  ])('drops a page that also has a line with %s', async (_name, bad) => {
    for (const body of [row(2, 'hai') + bad, bad + row(2, 'hai')]) {
      expect(await read(row(1, 'một') + body)).toEqual({
        texts: [[1, 'một']],
        failure: 'ocr_page_failed',
      });
    }
  });

  it('rejects a page text above the cap of the service', async () => {
    const full = 'a'.repeat(100_000);
    expect(await read(row(1, full) + row(2, `${full}a`))).toEqual({
      texts: [[1, full]],
      failure: 'ocr_page_failed',
    });
  });

  it.each(['', 'not the contract\n', row(1, 'x', 'done'), 'x'.repeat(800_000)])(
    'reports a response without usable lines as unavailable',
    async (body) => {
      expect((await read(body)).failure).toBe('ocr_unavailable');
    },
  );

  it.each([503, 429, 500])('reports status %i as unavailable', async (code) => {
    const url = await serve((_request, response) => {
      response.writeHead(code).end();
    });
    const result = await requestArticleFullTextOcr(pdf, [1], settings(url));
    expect(result.failure).toBe('ocr_unavailable');
  });

  it('does not send the PDF to a redirect target', async () => {
    let followed = false;
    const target = await serve((_request, response) => {
      followed = true;
      response.end();
    });
    const url = await serve((_request, response) => {
      response.writeHead(307, { Location: `${target}/v1/ocr` }).end();
    });
    const result = await requestArticleFullTextOcr(pdf, [1], settings(url));
    expect(result.failure).toBe('ocr_unavailable');
    expect(followed).toBe(false);
  });

  it('keeps the pages read before a disconnect', async () => {
    const url = await serve((request, response) => {
      request.resume().on('end', () => {
        response.write(row(1, 'một'), () => response.destroy());
      });
    });
    const result = await requestArticleFullTextOcr(pdf, [1, 2], settings(url));
    expect(result.failure).toBe('ocr_unavailable');
    expect([...result.texts]).toEqual([[1, 'một']]);
  });

  it('reports pages unfinished at the job deadline as failed', async () => {
    const url = await serve((_request, response) => {
      response.write(row(1, 'một'));
    });
    const result = await requestArticleFullTextOcr(
      pdf,
      [1, 2],
      settings(url, 300),
    );
    expect(result.failure).toBe('ocr_page_failed');
    expect([...result.texts]).toEqual([[1, 'một']]);
  });
});

describe('Article full-text OCR merge', () => {
  const parsed = (content: string) => ({
    pageCount: 2,
    characterCount: content.length,
    chunks: content
      ? [
          {
            page_number: 2,
            chunk_no: 1,
            text_source: 'embedded' as const,
            content,
          },
        ]
      : [],
  });
  const text = 'một hai ba bốn năm DRAFT';

  it('replaces embedded text that the OCR text contains', () => {
    expect(
      mergeArticleFullTextOcr(
        parsed('draft'),
        [2],
        { texts: new Map([[2, text]]) },
        false,
      ),
    ).toEqual({
      pageCount: 2,
      characterCount: text.length,
      chunks: [
        { page_number: 2, chunk_no: 1, text_source: 'ocr', content: text },
      ],
      partialReason: undefined,
      unreadPages: [],
    });
  });

  it('keeps embedded words that the OCR text misses', () => {
    expect(
      mergeArticleFullTextOcr(
        parsed('watermark'),
        [2],
        { texts: new Map([[2, text]]) },
        false,
      ),
    ).toMatchObject({
      characterCount: text.length + 'watermark'.length,
      chunks: [
        { chunk_no: 1, text_source: 'ocr', content: text },
        { chunk_no: 2, text_source: 'embedded', content: 'watermark' },
      ],
    });
  });

  it('treats a blank OCR page as unread and keeps its embedded text', () => {
    expect(
      mergeArticleFullTextOcr(
        parsed(text),
        [1, 2],
        {
          texts: new Map([
            [1, ' \n '],
            [2, ''],
          ]),
        },
        false,
      ),
    ).toMatchObject({
      chunks: [{ page_number: 2, text_source: 'embedded', content: text }],
      partialReason: undefined,
      unreadPages: [1, 2],
    });
  });

  it('allows a partial result without text', () => {
    expect(
      mergeArticleFullTextOcr(
        parsed(''),
        [1],
        { texts: new Map(), failure: 'ocr_unavailable' },
        true,
      ),
    ).toMatchObject({
      chunks: [],
      partialReason: 'ocr_unavailable',
      unreadPages: [1],
    });
  });

  it('reports the page limit only without a worse reason', () => {
    expect(
      mergeArticleFullTextOcr(parsed(''), [1], { texts: new Map() }, true),
    ).toMatchObject({ partialReason: 'ocr_page_limit' });
  });

  it('fails a complete result without usable text', () => {
    expect(
      mergeArticleFullTextOcr(
        parsed(''),
        [1],
        { texts: new Map([[1, '']]) },
        false,
      ),
    ).toEqual({ failureCode: 'no_usable_text' });
  });
});
