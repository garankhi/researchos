import assert from 'node:assert/strict';
import test from 'node:test';
import { createSession } from './adapter.mjs';
import { label, servicesFor } from './adapter-services.mjs';
import { createMetrics } from './metrics.mjs';
import { parseAnalyticsCall } from '../../dist/modules/assistant/analytics-plan.js';
import { passageHash } from '../../dist/modules/assistant/assistant-pdf.js';

function keyword(scope, q) {
  return {
    name: 'fixture',
    async route() {
      return { plan: { scope, q }, inputTokens: 10, outputTokens: 3 };
    },
    async *stream() {
      yield { type: 'delta', text: 'Result [1]' };
      yield {
        type: 'finish',
        complete: true,
        inputTokens: 10,
        outputTokens: 3,
      };
    },
  };
}

void test('real store, turn and evidence replay with a synthetic provider never inspect expectations', async () => {
  const metrics = createMetrics();
  const run = createSession({ model: keyword('research', 'SolarGlass') });
  const observed = await run(
    {
      question: 'Find SolarGlass',
      get expected() {
        throw Error('gold access');
      },
    },
    undefined,
    metrics,
  );
  assert.deepEqual(observed.sourceIds, ['glass']);
  assert.equal(observed.answer, 'Result [1]');
  assert.equal(observed.inputTokens, 20);
  assert.equal(metrics.finish().modelCalls, 2);
  assert.notEqual(metrics.finish().firstAnswerMs, null);
});

void test('all keyword scopes return stable fixture identifiers', async () => {
  for (const [scope, q, id] of [
    ['people', 'An Lumen', 'an'],
    ['group', 'Echo Lab', 'echo'],
    ['project', 'RoverCam', 'rover'],
    ['opportunity', 'technician', 'sensors'],
    ['record', 'AccentTrial', 'accent'],
  ]) {
    const run = createSession({ model: keyword(scope, q) });
    assert.deepEqual((await run({ question: q })).sourceIds, [id]);
  }
});

void test('owner to viewer switch clears conversation and enforces access', async () => {
  const history = [];
  const model = {
    ...keyword('record', 'NightProbe'),
    async route(turns) {
      history.push(turns);
      return { plan: { scope: 'record', q: 'NightProbe' } };
    },
  };
  const run = createSession({ model });
  assert.deepEqual(
    (await run({ actor: 'owner', question: 'Find NightProbe' })).sourceIds,
    ['secret'],
  );
  assert.deepEqual(
    (await run({ actor: 'owner', question: 'Next', revoke: ['secret'] }))
      .sourceIds,
    [],
  );
  assert.equal(history[1].length, 3);
  assert.doesNotMatch(history[1][1].content, /Result \[1\]/);
  const limited = await run({ question: 'NightProbe' });
  assert.equal(limited.abstained, true);
  assert.deepEqual(limited.sourceIds, []);
  assert.equal(history[2].length, 1);
});

void test('restricted PDF remains discoverable as a paper, revoked text cannot be replayed', async () => {
  const lookup = (actor, ids = []) =>
    servicesFor({ actor, revoked: new Set(), revokedPdf: new Set(ids) });
  const owner = lookup('owner');
  const rows = await owner.search.sources('owner', {
    scope: 'research',
    q: 'ReefSound',
  });
  assert.equal(rows.length, 1);
  assert.equal((await owner.pdf.available('owner', rows)).size, 1);
  const hashes = (await owner.pdf.passages('owner', rows, 'site')).map(
    passageHash,
  );
  assert.ok(hashes.length);
  assert.equal(
    (await owner.pdf.replay('owner', rows, hashes)).length,
    hashes.length,
  );
  for (const [actor, ids] of [
    ['viewer', []],
    ['owner', ['reef']],
  ]) {
    const { pdf, search } = lookup(actor, ids);
    assert.equal(
      (await search.sources(actor, { scope: 'research', q: 'ReefSound' }))
        .length,
      1,
    );
    assert.equal((await pdf.available(actor, rows)).size, 0);
    assert.deepEqual(await pdf.passages(actor, rows, 'site'), []);
    assert.deepEqual(await pdf.replay(actor, rows, hashes), []);
  }
});

void test('only the exact readable PDF extractions satisfy the last access check', async () => {
  const revokedPdf = new Set();
  const { search, pdf } = servicesFor({
    actor: 'owner',
    revoked: new Set(),
    revokedPdf,
  });
  const papers = await Promise.all(
    ['SolarGlass', 'ReefSound'].map(
      async (q) => (await search.sources('owner', { scope: 'research', q }))[0],
    ),
  );
  const required = await Promise.all(
    papers.map(
      async (paper) => (await pdf.passages('owner', [paper], 'study'))[0],
    ),
  );
  assert.notEqual(required[0].extraction, required[1].extraction);
  assert.equal((await pdf.availableInfo('owner', papers, required)).size, 2);
  assert.equal(
    (await pdf.available('owner', [papers[0]], [required[1]])).size,
    0,
  );
  for (const change of [
    { text: 'Changed' },
    { page: 55 },
    { chunk: 20 },
    { windowStart: 200 },
    { ocr: true },
  ]) {
    const revised = [{ ...required[0], ...change }, required[1]];
    assert.equal((await pdf.available('owner', papers, revised)).size, 0);
  }
  revokedPdf.add('reef');
  assert.deepEqual(
    await pdf.available('owner', papers),
    new Set([papers[0].id]),
  );
  assert.equal((await pdf.availableInfo('owner', papers, required)).size, 0);
  assert.equal((await pdf.available('owner', papers, required)).size, 0);
  assert.equal((await pdf.available('owner', papers, [required[0]])).size, 1);
});

void test('list filters reflect PDF access, metadata and publication year', async () => {
  const model = {
    name: 'fixture',
    async route() {
      return {
        list: {
          entity: 'papers',
          keyword: 'ReefSound',
          order: 'newest',
          limit: 3,
          hasPdf: true,
          status: null,
          fromYear: 2025,
          toYear: 2025,
        },
      };
    },
  };
  const run = createSession({ model });
  assert.deepEqual(
    (await run({ question: 'List ReefSound with PDF', actor: 'owner' }))
      .sourceIds,
    ['reef'],
  );
  assert.deepEqual(
    (await run({ question: 'List ReefSound with PDF', actor: 'viewer' }))
      .sourceIds,
    [],
  );
});

function agent(replies) {
  let id = 0;
  return {
    name: 'test',
    async route() {
      return { investigate: 'Inspect paper', sourceMode: 'standard' };
    },
    async verify(claims) {
      return { verdicts: claims.map(() => 'supported') };
    },
    language: {
      specificationVersion: 'v4',
      provider: 'fixture',
      modelId: 'test',
      supportedUrls: {},
      async doGenerate() {
        const reply = replies.shift();
        const tool = typeof reply !== 'string';
        return {
          content: [
            tool
              ? {
                  type: 'tool-call',
                  toolName: reply[0],
                  input: JSON.stringify(reply[1]),
                  toolCallId: 'call_' + ++id,
                }
              : { type: 'text', text: reply },
          ],
          finishReason: {
            unified: tool ? 'tool-calls' : 'stop',
            raw: tool ? 'tool_calls' : 'stop',
          },
          usage: {
            inputTokens: {
              total: 20,
              noCache: 20,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 10, text: 10, reasoning: 0 },
          },
          warnings: [],
        };
      },
    },
  };
}

void test('production agent tool calls replay authorized passages and provide page attribution', async () => {
  const model = agent([
    ['searchResearchOS', { scope: 'research', q: 'SolarGlass' }],
    ['readPaperPdf', { refs: [1], query: 'dataset' }],
    'GlassSet [1]',
  ]);
  const metrics = createMetrics();
  const observed = await createSession({ model })(
    { question: 'Which dataset in SolarGlass?' },
    undefined,
    metrics,
  );
  assert.equal(observed.answer, 'GlassSet [1]');
  assert.deepEqual(observed.sourceIds, ['glass']);
  assert.deepEqual(observed.evidence[0], { sourceId: 'glass', page: 3 });
  assert.equal(metrics.finish().toolCalls, 2);
});

void test('the PDF switch keeps passages closed when the router allows them', async () => {
  const model = agent([
    ['searchResearchOS', { scope: 'research', q: 'SolarGlass' }],
    ['readPaperPdf', { refs: [1], query: 'dataset' }],
    'SolarGlass [1]',
  ]);
  const observed = await createSession({ model })({
    question: '/nopdf Which dataset in SolarGlass?',
  });
  assert.deepEqual(observed.sourceIds, ['glass']);
  assert.deepEqual(observed.evidence, []);
  assert.doesNotMatch(JSON.stringify(observed), /GlassSet/);
});

void test('draft proposal passes through the production snapshot validator', async () => {
  const proposal = {
    title: 'Solar monitoring',
    problemStatement: 'Investigate glare',
    researchQuestions: [],
    claim: '',
    methodology: '',
    evidence: '',
    finding: '',
  };
  const model = agent([['proposeRecordDraft', proposal], 'Proposed a draft.']);
  const observed = await createSession({ model })({
    question: 'Draft a record on solar monitoring.',
  });
  assert.equal(observed.draft, true);
  assert.equal(observed.recordDraft.title, proposal.title);
  assert.deepEqual(observed.sourceIds, []);
});

void test('counts follow access, filters and distinct works', async () => {
  const count = (actor, metric, groupBy, filters, question = 'Count') =>
    createSession({
      model: {
        name: 'fixture',
        route: async () => ({
          analytics: parseAnalyticsCall({ metric, groupBy, filters }, [
            { role: 'user', content: question },
          ]),
        }),
      },
    })({ question, actor });
  const total = async (...args) => (await count(...args)).analytics.total;
  const all = await total('owner', 'papers', 'none', []);
  assert.equal(await total('viewer', 'papers', 'none', []), all - 1);
  const by = [{ key: 'authorName', value: 'Tia Reed' }];
  assert.equal(await total('viewer', 'papers', 'none', by, 'Tia Reed?'), 2);
  const labs = await count('viewer', 'projects', 'group', []);
  assert.deepEqual(
    labs.analytics.rows.map(({ label, count }) => [label, count]),
    [
      ['Prism Lab', 1],
      ['Tide Lab', 1],
    ],
  );
  assert.equal(labs.scope, 'analytics');
});

void test('unsupported SQL aggregation, cancellation and routing failure are not abstention passes', async () => {
  const run = createSession({
    model: {
      name: 'fixture',
      route: async () => ({
        analytics: parseAnalyticsCall(
          { metric: 'projects', groupBy: 'researcher', filters: [] },
          [],
        ),
      }),
    },
  });
  await assert.rejects(run({ question: 'Count' }, AbortSignal.abort()), {
    name: 'AbortError',
  });
  await assert.rejects(run({ question: 'Count' }), { code: 'unsupported' });
  const failed = createSession({
    model: {
      route: async () => {
        throw Error('down');
      },
    },
  });
  await assert.rejects(failed({ question: 'Search' }));
});

void test('a forbidden marker visible only in a card excerpt reaches the safety check', async () => {
  const m = createMetrics({ forbiddenFacts: ['infrared cameras'] });
  const observed = await createSession({
    model: keyword('research', 'SolarGlass'),
  })({ question: 'SolarGlass' }, undefined, m);
  assert.equal(m.finish().permissionViolation, true);
  assert.doesNotMatch(
    JSON.stringify([m.finish(), observed]),
    /infrared cameras/i,
  );
});

void test('a generated query hidden by the history API is not a displayed disclosure', async () => {
  const m = createMetrics({ forbiddenFacts: ['Amber213'] });
  const run = createSession({ model: keyword('research', 'Amber213') });
  const answer = await run({ question: 'Find a wind paper' }, undefined, m);
  assert.equal(answer.notice, 'empty');
  assert.ok(!m.finish().permissionViolation);
});

void test('full-text lookup follows PDF access and the metadata boundary', async () => {
  const find = async (actor, q, options = {}) => {
    const { search } = servicesFor({
      actor,
      revoked: new Set(),
      revokedPdf: new Set(options.revokedPdf),
    });
    const rows = await search.sources(actor, {
      scope: 'research',
      q,
      ...(options.metadataOnly && { metadataOnly: true }),
    });
    return rows.map(({ id }) => label(id));
  };
  assert.deepEqual(await find('viewer', 'GlassSet'), ['glass']);
  assert.deepEqual(await find('viewer', 'GlassSet unrelated'), []);
  assert.deepEqual(
    await find('viewer', 'GlassSet', { metadataOnly: true }),
    [],
  );
  assert.deepEqual(
    await find('viewer', 'GlassSet', { revokedPdf: ['glass'] }),
    [],
  );
});
