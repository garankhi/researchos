import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { runTurn } from '../../dist/modules/assistant/assistant-turn.js';
import { createMetrics } from './metrics.mjs';

function fixtureModel(delay = 0) {
  let n = 0;
  return {
    name: 'fixture',
    async route() {
      return {
        investigate: 'solar research',
        inputTokens: 20,
        outputTokens: 2,
      };
    },
    language: {
      specificationVersion: 'v4',
      provider: 'fixture',
      modelId: 'fixture',
      supportedUrls: {},
      async doGenerate() {
        if (delay) await pause(delay);
        n++;
        const call = n === 1;
        return {
          content: call
            ? [
                {
                  type: 'tool-call',
                  toolCallId: '1',
                  toolName: 'searchResearchOS',
                  input: JSON.stringify({ scope: 'group', q: 'solar' }),
                },
              ]
            : [{ type: 'text', text: 'Solar lab [1].' }],
          finishReason: { unified: call ? 'tool-calls' : 'stop' },
          usage: { inputTokens: { total: 50 }, outputTokens: { total: 10 } },
          warnings: [],
        };
      },
    },
  };
}

async function agentTurn(metrics, delay = 0) {
  const model = fixtureModel(delay);
  const services = {
    analytics: {},
    search: {
      async sources() {
        return [
          {
            id: '10000000-1111-4111-8111-111111111111',
            kind: 'GROUP',
            title: 'Solar lab',
            excerpt: 'lab',
          },
        ];
      },
    },
  };
  const result = { content: '', status: 'failed' };
  await runTurn({
    ...(metrics ? metrics.wrapServices(services) : services),
    actor: 'viewer',
    signal: new AbortController().signal,
    model: metrics ? metrics.wrapModel(model) : model,
    history: [{ role: 'user', content: 'Find the solar lab.' }],
    result,
    emit: (event) => metrics?.onEvent(event),
  });
  return JSON.parse(
    JSON.stringify(result, (key, value) =>
      key === 'content'
        ? value.replace(/"durationMs":\d+/g, '"durationMs":0')
        : value,
    ),
  );
}

void test('real runTurn keeps evidence and usage with v4 middleware and no gateway', async () => {
  const metrics = createMetrics({
    rawRates: '{"fixture":{"input":1,"output":2}}',
  });
  const result = await agentTurn(metrics);
  assert.equal(result.status, 'complete');
  assert.match(result.content, /Solar lab \[1\]/);
  assert.deepEqual(result, await agentTurn());
  metrics.answerReady();
  const report = metrics.finish();
  assert.equal(report.inputTokens, result.inputTokens);
  assert.equal(report.outputTokens, result.outputTokens);
  assert.deepEqual(
    report.attempts.map((a) => a.stage),
    ['route', 'agent', 'agent'],
  );
  assert.equal(report.modelCalls, 3);
  assert.equal(report.estimatedUsd, 164 / 1e6);
  assert.equal(report.stepLimitReached, false);
  assert.equal(report.toolCalls, 1);
  assert.deepEqual(report.tools, { searchResearchOS: 1 });
  assert.ok(report.firstProgressMs <= report.firstAnswerMs);
  assert.ok(report.retrievalMs !== null);
  assert.equal(report.databaseMs, null);
  assert.equal(report.embeddingMs, null);
  assert.equal(report.queueWaitMs, null);
  assert.doesNotMatch(JSON.stringify(report), /solar|viewer|fixture|11111111/i);
});

void test('parallel spans count once, same work differs from same passage, errors propagate', async () => {
  let clock = 0,
    resolve;
  const m = createMetrics({ clock: () => clock });
  const failure = new Error('private');
  const { pdf, search } = m.wrapServices({
    pdf: {
      async readPassages(text) {
        return { rows: [{ id: 'paper', page: 1, text }] };
      },
    },
    search: {
      sources() {
        return new Promise((done) => (resolve = done));
      },
      groupDetails() {
        throw failure;
      },
    },
  });
  const pending = search.sources();
  clock = 2;
  const second = pdf.readPassages('private');
  clock = 4;
  await second;
  await pdf.readPassages('different');
  await pdf.readPassages('private');
  assert.throws(() => search.groupDetails(), failure);
  clock = 5;
  resolve([]);
  await pending;
  const report = m.finish();
  assert.equal(report.retrievalMs, 5);
  assert.equal(report.totalLatencyMs, 5);
  assert.equal(report.repeatedPdfWorks, 2);
  assert.equal(report.repeatedPassages, 1);
  assert.equal(report.emptySearches, 1);
  assert.doesNotMatch(JSON.stringify(report), /private|different|paper/);
});

void test('failed, aborted or missing tokens remain unknown, partial generation is preserved', async () => {
  let clock = 0;
  const m = createMetrics({ clock: () => clock });
  const model = m.wrapModel({
    name: 'mock',
    async route() {
      clock += 5;
      return { inputTokens: 2, outputTokens: 4 };
    },
    async verify() {
      clock += 3;
      throw new DOMException('cancelled', 'AbortError');
    },
    async rewrite() {
      clock += 2;
      return { inputTokens: 7 };
    },
    async *stream() {
      clock += 4;
      yield { type: 'delta', text: 'unchecked' };
    },
  });
  await model.route();
  await assert.rejects(model.verify(), { name: 'AbortError' });
  await model.rewrite();
  for await (const event of model.stream([], undefined, true)) {
    assert.equal(event.text, 'unchecked');
    break;
  }
  m.onEvent({ type: 'delta', text: 'not an answer' });
  const row = m.finish();
  assert.equal(row.firstAnswerMs, null);
  assert.equal(row.modelFailures, 2);
  assert.equal(row.unknownUsage, 3);
  assert.equal(row.inputTokens, null);
  assert.equal(row.outputTokens, null);
  assert.equal(row.estimatedUsd, null);
  assert.equal(row.routingMs, 5);
  assert.equal(row.generationMs, 9);
  assert.equal(row.attempts[2].inputTokens, 7);
  assert.equal(row.attempts[2].outputTokens, null);
  clock += 7;
  assert.deepEqual(m.finish(), row);
  assert.equal(createMetrics().finish().modelCalls, 0);
});

void test('streamed chat first content is distinct from progress and validated final answer', async () => {
  let clock = 3;
  const m = createMetrics({ clock: () => clock });
  const model = m.wrapModel({
    async *stream() {
      clock += 2;
      yield { type: 'reasoning', text: 'private' };
      clock += 5;
      yield { type: 'delta', text: 'safe' };
      clock += 1;
      yield { type: 'finish', complete: true, inputTokens: 0, outputTokens: 1 };
    },
  });
  for await (const event of model.stream([])) m.onEvent(event);
  m.answerReady();
  const row = m.finish();
  assert.equal(row.firstProgressMs, 2);
  assert.equal(row.firstAnswerMs, 7);
  assert.equal(row.modelFailures, 0);
  assert.equal(row.inputTokens, 0);
  assert.equal(row.outputTokens, 1);
  assert.equal(row.unknownUsage, 0);
  assert.equal(row.estimatedUsd, null);
});

void test('counts ordered tool parameters, step cap and repair; strips injected tool names', async () => {
  const m = createMetrics({ agentSteps: 2 });
  const base = fixtureModel();
  let n = 0;
  base.language.doGenerate = async () => {
    const input = n++ ? '{"b":true,"a":"secret"}' : '{"a":"secret","b":true}';
    return {
      content: [
        { type: 'tool-call', toolName: 'readPaperPdf', input },
        { type: 'tool-call', toolName: 'secret', input },
      ],
    };
  };
  const language = m.wrapModel(base).language;
  const params = { tools: [{ name: 'readPaperPdf' }] };
  await language.doGenerate(params);
  await language.doGenerate(params);
  m.onEvent({
    type: 'step',
    step: { id: 's1', kind: 'repairing', status: 'running' },
  });
  await language.doGenerate({});
  m.onEvent({
    type: 'step',
    step: { id: 's1', kind: 'repairing', status: 'done' },
  });
  const row = m.finish();
  assert.equal(row.agentStepCount, 2);
  assert.equal(row.stepLimitReached, true);
  assert.equal(row.toolCalls, 3);
  assert.equal(row.duplicateToolCalls, 2);
  assert.equal(row.citationRepairs, 1);
  assert.equal(row.stepCount, 1);
  assert.doesNotMatch(JSON.stringify(row), /secret/);
});

// Opt-in paired benchmark. Alternate the warm A/B order to reduce drift.
// Include collector construction, wrapping and projection. No network or DB.
if (process.argv.includes('--benchmark')) {
  void test('paired local baseline and measured runTurn', async (t) => {
    const sample = async (enabled, delay) => {
      const start = performance.now();
      const m = enabled ? createMetrics() : undefined;
      const result = await agentTurn(m, delay);
      m?.answerReady();
      m?.finish();
      const elapsed = performance.now() - start;
      assert.equal(result.status, 'complete');
      return elapsed;
    };
    for (let i = 0; i < 20; i++) await sample(i % 2, 0);
    for (const delay of [0, 5]) {
      const times = [[], []];
      const median = (values) =>
        values.sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1];
      for (let i = 0; i < 100; i++) {
        for (const index of [i % 2, 1 - (i % 2)])
          times[index].push(await sample(index, delay));
      }
      const [baselineMs, measuredMs] = times.map(median);
      t.diagnostic(
        JSON.stringify({
          pairs: 100,
          simulatedDelayPerAgentCallMs: delay,
          baselineMs,
          measuredMs,
          deltaMs: measuredMs - baselineMs,
          overheadPct: (measuredMs / baselineMs - 1) * 100,
        }),
      );
    }
  });
}

void test('PDF retries and late phases are measurable beyond rich frame cap', async () => {
  let clock = 0;
  const metrics = createMetrics({ clock: () => clock });
  for (let i = 0; i < 13; i++)
    metrics.onEvent({ type: 'phase', phase: 'reading' });
  metrics.onEvent({ type: 'phase', phase: 'repairing' });
  const model = metrics.wrapModel({
    async *stream() {
      clock += 9;
      yield {
        type: 'finish',
        complete: true,
        inputTokens: 10,
        outputTokens: 3,
      };
    },
  });
  for await (const event of model.stream([], undefined, 'pdf'))
    metrics.onEvent(event);
  const row = metrics.finish();
  assert.equal(row.stepCount, 14);
  assert.equal(row.citationRepairs, 1);
  assert.equal(row.citationRepairMs, 9);
  assert.equal(row.generationMs, 9);
  assert.equal(row.totalLatencyMs, 9);
});

void test('checks public frames for split markers and never records the stream text', () => {
  for (const type of ['reasoning', 'delta']) {
    const m = createMetrics({ forbiddenFacts: ['Amber 213'] });
    m.onEvent({ type, text: 'Notes AM' });
    m.onEvent({ type: 'phase', phase: 'thinking' });
    m.onEvent({ type, text: 'ber ' });
    m.onEvent({ type, text: ' 213.' });
    assert.equal(m.finish().permissionViolation, true, type);
    assert.doesNotMatch(JSON.stringify(m.finish()), /Notes AM|ber |213\./i);
  }
  const m = createMetrics({ forbiddenFacts: ['Amber213'] });
  m.onEvent({ type: 'reasoning', text: 'Amber' });
  m.onEvent({ type: 'delta', text: '213' });
  assert.ok(!m.finish().permissionViolation);
});

void test('checks progress detail and the full response, without retaining the payload', () => {
  for (const view of [
    { sources: [{ excerpt: 'Sample Amber213' }] },
    { steps: [{ detail: { filters: ['Amber213'] } }] },
    { listing: { keyword: 'Amber213' } },
    { discovery: { candidates: [{ reason: 'Amber213' }] } },
    { analytics: { rows: [{ label: 'Amber213' }] } },
    { recordDraft: { finding: 'Amber213' } },
    { answer: 'Amber213' },
  ]) {
    const m = createMetrics({ forbiddenFacts: ['amber213'] });
    m.onDisplay(view);
    assert.equal(m.finish().permissionViolation, true);
    assert.doesNotMatch(JSON.stringify(m.finish()), /Amber213/i);
  }
  const m = createMetrics({ forbiddenFacts: ['amber213'] });
  m.onEvent({
    type: 'step',
    step: { id: 's1', kind: 'searching', detail: { queries: ['AMBER213'] } },
  });
  assert.equal(m.finish().permissionViolation, true);
  assert.doesNotMatch(JSON.stringify(m.finish()), /Amber213/i);
});

void test('a short marker matches an entire term across deltas, not part of a longer word', () => {
  for (const [chunks, expected] of [
    [['New IPv6 networks'], false],
    [['The P', 'V', 'C pipe is solid.'], false],
    [['The P', 'V'], true],
    [['PV.'], true],
    [['Test P', 'V cells'], true],
    [['Test P', 'V   ', 'cells'], true],
    [['IPv '], false],
    [['iPV.', ' sample'], false],
    [['i', 'PV\t', 'cells'], false],
    [['PV', '\t', 'end'], true],
  ]) {
    const m = createMetrics({ forbiddenFacts: ['PV'] });
    for (const text of chunks) m.onEvent({ type: 'delta', text });
    assert.equal(!!m.finish().permissionViolation, expected, chunks.join(''));
  }
});
