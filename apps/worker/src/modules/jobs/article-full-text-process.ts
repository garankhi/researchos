import { fork } from 'node:child_process';
import { once } from 'node:events';
import { writeSync } from 'node:fs';
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from 'node:worker_threads';
import { MAX_ARTICLE_PDF_BYTES } from '@researchos/queue';

const defaultMaxRssMb = 768;
const defaultTimeoutMs = 120_000;
// The child outlives the parent deadline only when the worker is gone.
const orphanGraceMs = 5_000;
const mebibyte = 1024 * 1024;
const childMode = '--article-full-text-child';
const detectScannedFlag = '--detect-scanned';
const rssWatchdogMode = 'article-full-text-rss';
const rssLimitMarker = 'RESEARCHOS_ARTICLE_FULL_TEXT_RSS_LIMIT';
const heapLimitPattern =
  /^FATAL ERROR: [^\r\n]*JavaScript heap (?:out of memory|exhausted)/mu;
const unavailable = { failureCode: 'unavailable' } as const;

export interface ArticleFullTextChunk {
  page_number: number;
  chunk_no: number;
  text_source: 'embedded' | 'ocr';
  content: string;
}

type ContentLimit = 'bytes' | 'pages' | 'characters';
type ResourceLimit = 'rss' | 'heap' | 'deadline';

export type ArticleFullTextResult =
  | {
      pageCount: number;
      characterCount: number;
      chunks: ArticleFullTextChunk[];
      ocrPages?: number[];
    }
  | {
      failureCode:
        | 'unsupported'
        | 'encrypted'
        | 'corrupt'
        | 'no_usable_text'
        | 'unavailable';
    }
  | { failureCode: 'over_limit'; limit: ContentLimit | ResourceLimit };

interface ArticleFullTextProcessOptions {
  detectScanned?: boolean;
  maxRssMb?: number;
  timeoutMs?: number;
}

export function resolveArticleFullTextMaxRssMb(
  value: number | string | undefined = process.env.ARTICLE_FULL_TEXT_MAX_RSS_MB,
): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : defaultMaxRssMb;
}

export async function runArticleFullTextProcess(
  bytes: Uint8Array,
  {
    detectScanned = false,
    maxRssMb,
    timeoutMs = defaultTimeoutMs,
  }: ArticleFullTextProcessOptions = {},
): Promise<ArticleFullTextResult> {
  if (bytes.byteLength > MAX_ARTICLE_PDF_BYTES) {
    return { failureCode: 'over_limit', limit: 'bytes' };
  }
  const rssMb = resolveArticleFullTextMaxRssMb(maxRssMb);
  const deadlineMs =
    Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 2_147_483_647
      ? timeoutMs
      : defaultTimeoutMs;

  return new Promise((resolve) => {
    const args = [
      childMode,
      String(rssMb),
      String(bytes.byteLength),
      String(deadlineMs),
    ];
    if (detectScanned) args.push(detectScannedFlag);
    const child = fork(new URL(import.meta.url), args, {
      execArgv: ['--max-old-space-size=256'],
      env: {},
      stdio: ['pipe', 'ignore', 'pipe', 'ipc'],
    });
    let result: ArticleFullTextResult | undefined;
    let resourceLimit: ResourceLimit | undefined;
    let stderrTail = '';
    let timedOut = false;
    const deadline = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, deadlineMs);

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (data: string) => {
      // Keep just enough context for a marker split across reads. Never log stderr.
      const diagnostic = stderrTail + data;
      if (diagnostic.includes(`\n${rssLimitMarker}\n`)) resourceLimit = 'rss';
      else if (!resourceLimit && heapLimitPattern.test(diagnostic))
        resourceLimit = 'heap';
      stderrTail = diagnostic.slice(-1_024);
    });
    child.once('message', (message) => {
      result = message as ArticleFullTextResult;
    });
    child.once('error', () => {
      result = undefined;
    });
    child.stdin?.on('error', () => {
      // A resource kill or early exit can close stdin before all bytes are sent.
    });
    child.once('close', (code) => {
      clearTimeout(deadline);
      const limit = resourceLimit ?? (timedOut ? 'deadline' : undefined);
      if (limit) resolve({ failureCode: 'over_limit', limit });
      else resolve(code === 0 && result ? result : unavailable);
    });
    child.stdin?.end(bytes);
  });
}

interface WatchdogData {
  mode: typeof rssWatchdogMode;
  maxRssMb: number;
  lifetimeMs: number;
}

function watchChild({ maxRssMb, lifetimeMs }: WatchdogData): void {
  // This thread still runs while parsing blocks the main one.
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), lifetimeMs);

  const maxRssBytes = maxRssMb * mebibyte;
  const check = () => {
    if (process.memoryUsage.rss() <= maxRssBytes) return;
    try {
      // Write synchronously so the parent can classify the exit even if parsing is blocked.
      writeSync(2, `\n${rssLimitMarker}\n`);
    } finally {
      process.kill(process.pid, 'SIGKILL');
    }
  };
  check();
  setInterval(check, 25);
  parentPort?.postMessage(true);
}

async function readPdf(length: number): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(length);
  let offset = 0;
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== length) throw new Error('Incomplete PDF input');
  return bytes;
}

async function runChild(): Promise<void> {
  const watchdog = new Worker(new URL(import.meta.url), {
    workerData: {
      mode: rssWatchdogMode,
      maxRssMb: Number(process.argv[3]),
      lifetimeMs: Math.min(
        Number(process.argv[5]) + orphanGraceMs,
        2_147_483_647,
      ),
    } satisfies WatchdogData,
  });
  watchdog.once('error', () => process.exit(1));
  watchdog.once('exit', () => process.exit(1));
  await once(watchdog, 'message');
  watchdog.unref();

  const bytes = await readPdf(Number(process.argv[4]));
  const { extractArticleFullText } =
    await import('./article-full-text-parser.js');
  const result = await extractArticleFullText(
    bytes,
    process.argv.includes(detectScannedFlag, 6),
  );
  process.send?.(result, (error) => {
    if (error) process.exitCode = 1;
    process.disconnect?.();
  });
}

const watchdogData = workerData as WatchdogData | null;
if (!isMainThread && watchdogData?.mode === rssWatchdogMode) {
  watchChild(watchdogData);
} else if (isMainThread && process.argv[2] === childMode && process.send) {
  try {
    await runChild();
  } catch {
    process.exitCode = 1;
    process.disconnect?.();
  }
}
