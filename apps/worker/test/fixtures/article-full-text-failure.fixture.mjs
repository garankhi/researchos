import process from 'node:process';

const mib = 1024 * 1024;

export async function extractArticleFullText(bytes) {
  const mode = bytes.length <= 8 ? Buffer.from(bytes).toString('ascii') : '';
  if (mode === 'deadline') {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000);
  }
  if (mode === 'rss') {
    const resident = Buffer.alloc(160 * mib, 0x61);
    // Load native memory and hold the parser thread so only the watchdog can react.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000);
    return { pageCount: 1, characterCount: resident[0], chunks: [] };
  }
  if (mode === 'heap') {
    const retained = [];
    for (;;) retained.push(Array.from({ length: 512 * 1024 }, () => 42));
  }
  if (mode === 'env') {
    if (
      process.env.RESEARCHOS_FULL_TEXT_TEST_SECRET ||
      process.env.NODE_OPTIONS
    ) {
      process.exit(17);
    }
    return { failureCode: 'unsupported' };
  }
  if (mode === 'crash') process.exit(17);

  const parser = await import('./article-full-text-parser-implementation.js');
  return parser.extractArticleFullText(bytes);
}
