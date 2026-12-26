import assert from 'node:assert/strict';
import test from 'node:test';
import { benchmark } from './benchmark-assistant-cpu.mjs';
import { holdout } from './assistant-retrieval-holdout.mjs';

const digest = '1'.repeat(64);
const tag = { name: 'qwen3-embedding:0.6b', digest };

await test('uses local synthetic vectors at both scan sizes and probes cache and overload', async (t) => {
  const original = process.env;
  process.env = {
    ASSISTANT_PDF_INDEX: 'true',
    ASSISTANT_PDF_SEMANTIC: 'true',
  };
  t.after(() => {
    process.env = original;
  });
  const texts = holdout.flatMap(({ passages, probes }, id) =>
    [...passages, ...probes.map((p) => p.question)].map((text) => ({
      text,
      id,
    })),
  );
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, 'http://127.0.0.1:11434');
    assert.equal(options.redirect, 'error');
    if (pathname === '/api/tags') return Response.json({ models: [tag] });
    if (pathname === '/api/ps')
      return Response.json({ models: [{ ...tag, size_vram: 20 }] });
    assert.equal(pathname, '/api/embed');
    const { model, input } = JSON.parse(options.body);
    assert.equal(model, tag.name);
    const embeddings = input.map((value) => {
      const match = texts.find(({ text }) => value.endsWith(text));
      assert.ok(match);
      const vector = Array(1024).fill(0);
      vector[match.id] = 1;
      return vector;
    });
    return Response.json({ embeddings });
  });
  const report = await benchmark(AbortSignal.timeout(30_000));
  assert.equal(report.device, 'gpu-offload');
  assert.equal(report.scans[0].windows, report.index.windows);
  assert.ok(report.scans[1].windows > report.index.windows);
  for (const scan of report.scans) {
    assert.ok(scan.samples > 0);
    assert.equal(scan.top1, scan.samples);
    assert.equal(scan.fallback, 0);
    assert.ok(scan.p95Ms >= scan.p50Ms);
  }
  assert.equal(report.overflowFallback, true);
  assert.ok(report.busyRejectedMs >= 0);
  assert.ok(report.passageCache.hits > 0);
  assert.equal(report.passageCache.hits, report.passageCache.misses);
  assert.ok(!JSON.stringify(report).includes(texts[0].text));
});

await test('rejects cloud models before sending any passages', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ models: [{ ...tag, remote_model: 'disallowed' }] }),
  );
  await assert.rejects(
    benchmark(AbortSignal.timeout(2000)),
    /Local model unavailable/,
  );
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(new URL(fetch.mock.calls[0].arguments[0]).pathname, '/api/tags');
});
