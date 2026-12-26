// Exact retry with the same history. Timer latency represents a synthetic
// gateway, not a prediction of how often real users repeat a request.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { AssistantPlanning } from '../dist/modules/assistant/assistant-planning.js';
import { mockModel } from './assistant-eval/runner.mjs';
import { createSession } from './assistant-eval/adapter.mjs';
import { catalogue } from './assistant-eval/fixtures.mjs';

export async function planningPairs(count, delayMs) {
  assert.ok(Number.isInteger(count) && count > 0 && count <= 100);
  const paper = catalogue.find((c) => c.kind === 'OUTPUT' && !c.access);
  const question = 'Find ' + paper.title;
  const input = { question };
  const planning = new AssistantPlanning();
  let routes = 0,
    streams = 0;
  const model = {
    ...mockModel,
    async route(...args) {
      routes++;
      await wait(delayMs);
      return mockModel.route(...args);
    },
    async *stream(...args) {
      streams++;
      await wait(delayMs);
      yield* mockModel.stream(...args);
    },
  };
  const measure = async (id, request, actor = 'viewer') => {
    const session = createSession({ model: planning.wrap(actor, id, model) });
    const start = performance.now();
    const actual = await session({ ...request, actor });
    return { ms: performance.now() - start, actual };
  };
  const times = { cold: [], warm: [] };
  for (let i = 0; i < count; i++) {
    const cold = 'cold-' + i,
      warm = 'warm-' + i;
    const primed = await measure(warm, input);
    assert.deepEqual(primed.actual.sourceIds, [paper.id]);
    for (const mode of i % 2 ? ['warm', 'cold'] : ['cold', 'warm']) {
      const before = routes;
      const { ms, actual } = await measure(
        mode === 'warm' ? warm : cold,
        input,
      );
      assert.deepEqual(actual.sourceIds, primed.actual.sourceIds);
      assert.equal(actual.answer, primed.actual.answer);
      assert.equal(routes - before, mode === 'cold' ? 1 : 0);
      times[mode].push(ms);
    }
  }
  assert.equal(streams, 3 * count);
  const before = routes;
  const { actual } = await measure('warm-0', { question, revoke: [paper.id] });
  assert.deepEqual(actual.sourceIds, []);
  assert.equal(actual.answer, '');
  assert.equal(routes, before);
  await measure('warm-0', input, 'owner');
  assert.equal(routes, before + 1);
  const summary = (xs) => {
    xs.sort((a, b) => a - b);
    const p = (q) => Number(xs[Math.ceil(q * xs.length) - 1].toFixed(2));
    return { p50Ms: p(0.5), p95Ms: p(0.95) };
  };
  return {
    count,
    delayMs,
    cold: summary(times.cold),
    warm: summary(times.warm),
    coldRoutes: count,
    warmRoutes: 0,
    regenerated: count,
    revoked: true,
    isolated: true,
  };
}
if (import.meta.main) console.log(JSON.stringify(await planningPairs(50, 25)));
