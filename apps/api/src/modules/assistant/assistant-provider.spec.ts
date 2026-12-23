import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterEach, expect, it, vi } from 'vitest';
import { AssistantProvider } from './assistant-provider.js';
import { AssistantPlanning } from './assistant-planning.js';
import { researchGateway } from './research-model.js';
import { runTurn } from './assistant-turn.js';
import { decodeSnapshot } from './assistant-evidence.js';
import { ResearchDiscovery } from './research-discovery.js';
import type { AssistantPdf } from './assistant-pdf.js';
import type { AssistantSearch } from './assistant-search.js';
import type { PrismaService } from '@researchos/database';

function configured(
  protocol: string,
  baseURL = 'https://gateway.invalid/v1',
  verify = false,
  overrides: Record<string, string> = {},
) {
  const config: Record<string, string> = {
    ASSISTANT_PROTOCOL: protocol,
    ASSISTANT_MODE: 'gateway',
    ASSISTANT_BASE_URL: baseURL,
    ASSISTANT_MODEL: 'fixture',
    ASSISTANT_PDF_MODEL: 'pdf-fixture',
    ASSISTANT_PDF_VERIFY_CLAIMS: String(verify),
    ASSISTANT_API_KEY: randomUUID(),
    ...overrides,
  };
  return new AssistantProvider({
    get: (key: string) => config[key],
  } as ConfigService);
}
afterEach(() => vi.unstubAllGlobals());

function workspace(provider: AssistantProvider, pdf = false) {
  return researchGateway(
    provider.researchModel(pdf).model,
    1,
    async () => {},
    () => {},
  ).call('rank', 'Test', {}, { type: 'object', properties: {} }, signal);
}

it('shares Retry-After across Chat and Workspace, isolates PDF models and permits a single recovery probe', async () => {
  const provider = configured('responses');
  const quota = () =>
    Response.json(
      { error: { message: 'private' } },
      {
        status: 429,
        headers: { 'Retry-After': '7' },
      },
    );
  const pending = Promise.withResolvers<Response>();
  const send = vi
    .fn(async () => quota())
    .mockImplementationOnce(async () => quota())
    .mockImplementationOnce(async () => quota())
    .mockImplementationOnce(() => pending.promise);
  vi.stubGlobal('fetch', send);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    const route = () => provider.resolve().route!(question, signal, false);
    await expect(route()).rejects.toMatchObject({ reason: 'quota' });
    expect(provider.gatewayRetryAfterSeconds).toBe(7);
    await expect(workspace(provider)).rejects.toMatchObject({
      reason: 'quota',
    });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(workspace(provider, true)).rejects.toMatchObject({
      reason: 'quota',
    });
    expect(send).toHaveBeenCalledTimes(2);
    now.mockReturnValue(8000);
    const attempt = route();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    await expect(workspace(provider)).rejects.toMatchObject({ reason: 'busy' });
    pending.resolve(quota());
    await expect(attempt).rejects.toMatchObject({ reason: 'quota' });
    expect(send).toHaveBeenCalledTimes(3);
  } finally {
    now.mockRestore();
  }
});

it('bounds Retry-After dates and accepts new work after a successful probe', async () => {
  const provider = configured('responses');
  const now = vi.spyOn(Date, 'now').mockReturnValue(0);
  try {
    const send = vi
      .fn(async () =>
        Response.json({
          id: 'synthetic',
          created_at: 1,
          model: 'fixture',
          status: 'completed',
          output: [
            {
              type: 'function_call',
              id: 'tool',
              call_id: 'call',
              name: 'chat',
              arguments: '{}',
            },
          ],
          usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
        }),
      )
      .mockImplementationOnce(async () =>
        Response.json(
          {},
          {
            status: 429,
            headers: { 'Retry-After': new Date(900_000).toUTCString() },
          },
        ),
      );
    vi.stubGlobal('fetch', send);
    const route = () => provider.resolve().route!(question, signal, false);
    await expect(route()).rejects.toMatchObject({ reason: 'quota' });
    expect(provider.gatewayRetryAfterSeconds).toBe(300);
    now.mockReturnValue(300_000);
    await expect(route()).resolves.toMatchObject({ inputTokens: 1 });
    expect(provider.gatewayRetryAfterSeconds).toBeUndefined();
    await expect(route()).resolves.toMatchObject({ inputTokens: 1 });
    expect(send).toHaveBeenCalledTimes(3);
  } finally {
    now.mockRestore();
  }
});

it('keeps the slot during a streamed response and releases it on abort', async () => {
  const provider = configured('chat', undefined, false, {
    ASSISTANT_GATEWAY_MAX_INFLIGHT: '1',
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(
          'data: {"choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":null}]}\n\n',
        ),
      );
    },
  });
  const send = vi
    .fn(async () => Response.json({}, { status: 429 }))
    .mockImplementationOnce(
      async () =>
        new Response(body, {
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    );
  vi.stubGlobal('fetch', send);
  const controller = new AbortController();
  const iterator = provider
    .resolve()
    .stream(question, controller.signal)
    [Symbol.asyncIterator]();
  expect((await iterator.next()).value).toMatchObject({
    type: 'delta',
    text: 'hello',
  });
  // The other call waits until the stream ends.
  const waiting = workspace(provider, true);
  await new Promise((resolve) => setImmediate(resolve));
  expect(send).toHaveBeenCalledTimes(1);
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ reason: 'quota' });
  expect(send).toHaveBeenCalledTimes(2);
  await iterator.return?.();
});

it('answers two calls of one turn at the same time with a single slot', async () => {
  const provider = configured('responses', undefined, false, {
    ASSISTANT_GATEWAY_MAX_INFLIGHT: '1',
  });
  let active = 0;
  let peak = 0;
  vi.stubGlobal('fetch', async () => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return Response.json(
      toolReply('responses', 'searchResearchOS', {
        scope: 'research',
        q: 'AI',
      }),
    );
  });
  const route = () => provider.resolve().route!(question, signal, false);
  const plan = { scope: 'research', q: 'AI' };
  expect(await Promise.all([route(), route()])).toMatchObject([
    { plan },
    { plan },
  ]);
  expect(peak).toBe(1);
});

it('rejects overload after repeated upstream failures without retransmitting', async () => {
  const provider = configured('responses');
  const send = vi.fn(async () => Response.json({}, { status: 503 }));
  vi.stubGlobal('fetch', send);
  for (let i = 0; i < 3; i++)
    await expect(workspace(provider)).rejects.toMatchObject({
      reason: 'unavailable',
    });
  await expect(
    provider.resolve().route!(question, signal, false),
  ).rejects.toMatchObject({ reason: 'busy' });
  expect(send).toHaveBeenCalledTimes(3);
});

it.each([
  ['en', 'Énergie solaire', 'This is a simulated reply.'],
  ['vi', 'Tim bai bao', 'Đây là phản hồi mô phỏng.'],
])(
  'uses the selected demo locale %s regardless of accents',
  async (locale, content, expected) => {
    const model = configured('responses', undefined, false, {
      ASSISTANT_MODE: 'demo',
    }).resolve(false, locale);
    for await (const chunk of model.stream(
      [{ role: 'user', content }],
      new AbortController().signal,
    )) {
      expect(chunk).toMatchObject({
        type: 'delta',
        text: expect.stringContaining(expected),
      });
      return;
    }
    throw Error('Missing demo reply');
  },
);

it('fails closed for insecure or unrecognized routes', () => {
  expect(configured('chat', 'http://gateway.invalid').mode).toBe('disabled');
  expect(configured('other').mode).toBe('disabled');
});

it('selects the configured PDF model only on request', () => {
  const provider = configured('responses');
  expect(provider.resolve(true).name).toBe('pdf-fixture');
  expect(provider.resolve().name).toBe('fixture');
});

it('requires explicit approval of both exact model IDs on the same provider for fallback', () => {
  const resolve = (model: string, approved = 'local/main, local/backup') =>
    configured('responses', undefined, false, {
      ASSISTANT_MODEL: 'local/main',
      ASSISTANT_FALLBACK_MODEL: model,
      ASSISTANT_INTERNAL_MODELS: approved,
    }).resolveFallback()?.name;
  expect(configured('responses').resolveFallback()).toBeUndefined();
  expect(resolve('local/backup')).toBe('local/backup');
  expect(resolve('local/main')).toBeUndefined();
  expect(resolve('local/backup', 'local/main')).toBeUndefined();
  expect(resolve('local/backup', 'local/backup')).toBeUndefined();
  expect(resolve('local/backup', '*')).toBeUndefined();
  expect(resolve('other/free', 'local/main,other/free')).toBeUndefined();
  expect(resolve('alias', 'local/main,alias')).toBeUndefined();
  expect(
    resolve('local/../other', 'local/main,local/../other'),
  ).toBeUndefined();
});

const chat = [
  {
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: 'Xin chào' },
        finish_reason: null,
      },
    ],
  },
  { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  {
    choices: [],
    usage: { prompt_tokens: 11, completion_tokens: 5, total_tokens: 16 },
  },
];
const item = {
  type: 'message',
  id: 'msg_fixture',
  role: 'assistant',
  content: [],
  status: 'in_progress',
};
const responses = [
  {
    type: 'response.created',
    response: { id: 'resp_fixture', created_at: 1, model: 'fixture' },
  },
  { type: 'response.output_item.added', output_index: 0, item },
  {
    type: 'response.output_text.delta',
    item_id: item.id,
    output_index: 0,
    content_index: 0,
    delta: 'Xin chào',
  },
  {
    type: 'response.output_item.done',
    output_index: 0,
    item: { ...item, status: 'completed' },
  },
  {
    type: 'response.completed',
    response: {
      id: 'resp_fixture',
      status: 'completed',
      usage: { input_tokens: 11, output_tokens: 5, total_tokens: 16 },
    },
  },
];

it.each([
  ['chat', 'chat/completions', chat],
  ['responses', 'responses', responses],
] as const)(
  'exercises the actual SDK with synthetic %s frames',
  async (protocol, path, frames) => {
    const mock = vi.fn(async (url: string, options: RequestInit) => {
      expect(String(url)).toBe('https://gateway.invalid/v1/' + path);
      if (typeof options.body !== 'string') throw new Error('Expected JSON');
      const body = JSON.parse(options.body);
      expect(body.store).toBe(false);
      expect(body.stream).toBe(true);
      return new Response(
        frames
          .map((frame) => 'data: ' + JSON.stringify(frame) + '\n\n')
          .join('') + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    });
    vi.stubGlobal('fetch', mock);
    const events = [];
    for await (const event of configured(protocol)
      .resolve()
      .stream(
        [{ role: 'user', content: 'Hello' }],
        new AbortController().signal,
      ))
      events.push(event);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(events).toEqual([
      { type: 'delta', text: 'Xin chào' },
      { type: 'finish', complete: true, inputTokens: 11, outputTokens: 5 },
    ]);
  },
);
function toolReply(protocol: string, name: string, args: object) {
  const call = { name, arguments: JSON.stringify(args) };
  if (protocol === 'chat')
    return {
      id: 'chat_fixture',
      model: 'fixture',
      created: 1,
      choices: [
        {
          index: 0,
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              { id: 'call_fixture', type: 'function', function: call },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 13, completion_tokens: 5, total_tokens: 18 },
    };
  return {
    id: 'resp_fixture',
    model: 'fixture',
    created_at: 1,
    status: 'completed',
    output: [
      {
        type: 'function_call',
        id: 'fc_fixture',
        call_id: 'call_fixture',
        status: 'completed',
        ...call,
      },
    ],
    usage: { input_tokens: 13, output_tokens: 5, total_tokens: 18 },
  };
}

it.each(['chat', 'responses'])(
  'checks all quotes in an isolated batch on %s and rejects ambiguous verdicts',
  async (protocol) => {
    const model = configured(protocol).resolve();
    const claims = ['Included', 'Excluded'].map((text) => ({
      text,
      evidence: [
        { work: 1, title: 'Study', quote: 'The result was included.' },
      ],
    }));
    const mock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          toolReply(protocol, 'checkClaims', {
            decisions: [
              { id: 2, verdict: 'contradicted', problem: 'It says fog.' },
              { id: 1, verdict: 'supported', problem: '' },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          toolReply(protocol, 'checkClaims', {
            decisions: [
              { id: 1, verdict: 'supported' },
              { id: 1, verdict: 'supported' },
            ],
          }),
        ),
      );
    vi.stubGlobal('fetch', mock);
    expect(await model.verify!(claims, signal)).toEqual({
      verdicts: ['supported', 'contradicted'],
      problems: ['', 'It says fog.'],
      inputTokens: 13,
      outputTokens: 5,
    });
    await expect(model.verify!(claims, signal)).rejects.toMatchObject({
      reason: 'invalid',
    });
    expect(mock).toHaveBeenCalledTimes(2);
  },
);
it.each(['responses', 'chat'] as const)(
  'asks how notes present each sentence and rejects unknown answers on %s',
  async (protocol) => {
    const model = configured(protocol).resolve();
    const reply = (...kinds: string[]) =>
      Response.json(
        toolReply(protocol, 'classifyNotes', {
          decisions: kinds.map((kind, i) => ({ id: i + 1, kind })),
        }),
      );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(reply('observed', 'planned'))
        .mockResolvedValueOnce(reply('observed', 'certain'))
        .mockResolvedValueOnce(reply('observed')),
    );
    const ask = () =>
      model.classifyNotes!(['Seen.', 'Next.'], 'Seen. Next.', signal);
    expect(await ask()).toMatchObject({ kinds: ['observed', 'planned'] });
    await expect(ask()).rejects.toMatchObject({ reason: 'invalid' });
    await expect(ask()).rejects.toMatchObject({ reason: 'invalid' });
  },
);
it.each(['responses', 'chat'] as const)(
  'asks for the tab of each lab citation and rejects unknown ones on %s',
  async (protocol) => {
    const model = configured(protocol).resolve();
    const reply = (...tabs: string[]) =>
      Response.json(
        toolReply(protocol, 'locateCitations', {
          decisions: tabs.map((tab, i) => ({ id: i + 1, tab })),
        }),
      );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(reply('members', 'opportunities'))
        .mockResolvedValueOnce(reply('members', 'settings'))
        .mockResolvedValueOnce(reply('members')),
    );
    const ask = () =>
      model.locateCitations!('An {cite 1}. Hiring {cite 2}.', 2, signal);
    expect(await ask()).toMatchObject({ tabs: ['members', 'opportunities'] });
    await expect(ask()).rejects.toMatchObject({ reason: 'invalid' });
    await expect(ask()).rejects.toMatchObject({ reason: 'invalid' });
  },
);
const paperCount = {
  metric: 'papers',
  groupBy: 'none',
  minimum: 1,
  limit: 10,
  keyword: null,
  fromYear: null,
  toYear: null,
  authorName: null,
  groupName: null,
  activeProject: false,
} as const;
const signal = new AbortController().signal;

it.each(['chat', 'responses'])(
  'runs the ranked turn through %s and recovers a missed exact lookup',
  async (protocol) => {
    const question =
      'Tìm các bài báo về trí tuệ nhân tạo có PDF trong hệ thống, xếp hạng theo mức độ liên quan và cho tôi biết tác giả của từng bài.';
    const article = {
      id: randomUUID(),
      kind: 'OUTPUT',
      revision: randomUUID(),
      title: 'Artificial intelligence for astronomy',
      excerpt: 'Synthetic study',
      authors: 'Private name',
    };
    const q = 'trí tuệ nhân tạo';
    const discoveryPlan = {
      language: 'vi',
      queries: [q, 'artificial intelligence'],
      order: 'relevance',
      limit: 0,
      filters: [{ key: 'hasPdf', value: 'true' }],
    };
    const calls: string[] = [];
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      if (typeof init.body !== 'string') throw new Error('Expected JSON');
      const body = JSON.parse(init.body);
      const names = body.tools.map(
        (t: { function?: { name: string }; name: string }) =>
          t.function?.name ?? t.name,
      );
      const route =
        protocol === 'responses' ? 'discoverPapers' : 'searchResearchOS';
      const tool = names.length === 1 ? names[0] : route;
      calls.push(tool);
      expect(init.body).not.toContain(article.id);
      expect(init.body).not.toContain(article.authors);
      const params =
        tool === 'searchResearchOS'
          ? { scope: 'research', q, sourceMode: 'standard' }
          : tool === 'rankResearch'
            ? { matches: [{ ref: 1, criterion: 1, evidence: 1 }] }
            : tool === 'discoverPapers'
              ? { ...discoveryPlan, sourceMode: 'standard' }
              : discoveryPlan;
      return Response.json(toolReply(protocol, tool, params));
    });
    vi.stubGlobal('fetch', fetch);
    const search = {
      sources: vi.fn(async (_actor: string, p: { q: string }) =>
        p.q === 'artificial intelligence' ? [article] : [],
      ),
      rankedSources: vi.fn(async () => [article]),
    } as unknown as AssistantSearch;
    const db = {
      $transaction: (fn: (tx: unknown) => unknown) =>
        fn({ $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue([]) }),
    };
    const pdf = {
      available: async () => new Set([article.id]),
      rankPapers: async () => [],
    } as unknown as AssistantPdf;
    const discovery = new ResearchDiscovery(
      db as unknown as PrismaService,
      search,
      pdf,
    );
    const result: Parameters<typeof runTurn>[0]['result'] = {
      content: '',
      status: 'failed',
    };
    const model = new AssistantPlanning().wrap(
      'viewer',
      'conversation',
      configured(protocol).resolve(),
    );
    await runTurn({
      model,
      history: [{ role: 'user', content: question }],
      actor: 'viewer',
      search,
      pdf,
      discovery,
      result,
      emit: vi.fn(),
      signal,
    });
    expect(calls).toEqual(
      protocol === 'responses'
        ? ['discoverPapers', 'rankResearch']
        : ['searchResearchOS', 'planResearch', 'rankResearch'],
    );
    expect(result.inputTokens).toBe(13 * calls.length);
    expect(result.outputTokens).toBe(5 * calls.length);
    expect(decodeSnapshot(result.content)?.plan).toMatchObject({
      scope: 'ranked',
      ids: [article.id],
      hasPdf: true,
    });
  },
);
it.each(['chat', 'responses'])(
  'enforces isolated structured PDF calls on %s',
  async (protocol) => {
    const model = configured(protocol).resolve();
    const mock = vi.fn(async (_url: string, opts: RequestInit) => {
      if (typeof opts.body !== 'string') throw Error('missing body');
      const body = JSON.parse(opts.body);
      expect(body.store).toBe(false);
      expect(body.tool_choice).toBe('required');
      expect(body.tools).toHaveLength(1);
      const tool = body.tools[0].function ?? body.tools[0];
      expect(tool.strict).toBe(true);
      expect(tool.parameters.additionalProperties).toBe(false);
      return Response.json(
        toolReply(
          protocol,
          tool.name,
          tool.name === 'rewriteQuery'
            ? { query: 'experimental design' }
            : { claims: [] },
        ),
      );
    });
    vi.stubGlobal('fetch', mock);
    expect(await model.rewrite!('Thiết kế thí nghiệm?', signal)).toMatchObject({
      query: 'experimental design',
    });
    const events = [];
    for await (const event of model.stream(
      [{ role: 'user', content: '{}' }],
      signal,
      'pdf',
    ))
      events.push(event);
    expect(events).toEqual([
      { type: 'delta', text: '{"claims":[]}' },
      { type: 'finish', complete: true, inputTokens: 13, outputTokens: 5 },
    ]);
    expect(mock).toHaveBeenCalledTimes(2);
  },
);
const question = [{ role: 'user' as const, content: 'Tìm bài báo về AI' }];
const followUp = [
  ...question,
  { role: 'assistant' as const, content: '{}' },
  ...question,
];
it.each(['chat', 'responses'])(
  'uses one strict tool selection on %s',
  async (protocol) => {
    const plan = { scope: 'research', q: 'AI' };
    const mock = vi.fn(async (_url: string, options: RequestInit) => {
      if (typeof options.body !== 'string') throw new Error('Expected JSON');
      const body = JSON.parse(options.body);
      expect(body.tool_choice).toBe('required');
      expect(body.parallel_tool_calls).toBe(false);
      expect(body.store).toBe(false);
      const specs = body.tools.map(
        (entry: { function?: object }) => entry.function ?? entry,
      );
      expect(specs).toHaveLength(8);
      for (const name of [
        'investigateResearchOS',
        'listResearchOS',
        'moreResults',
        'discoverPapers',
      ])
        expect(specs).toContainEqual(
          expect.objectContaining({ name, strict: true }),
        );
      expect(specs).toContainEqual(
        expect.objectContaining({
          name: 'analyzeResearchOS',
          strict: true,
          parameters: expect.objectContaining({
            additionalProperties: false,
            required: ['metric', 'groupBy', 'filters', 'asksMore'],
          }),
        }),
      );
      expect(
        specs.find((s: { name: string }) => s.name === 'searchResearchOS'),
      ).toMatchObject({
        name: 'searchResearchOS',
        strict: true,
        parameters: {
          additionalProperties: false,
          required: ['scope', 'q', 'needs', 'sourceMode'],
        },
      });
      return Response.json(toolReply(protocol, 'searchResearchOS', plan));
    });
    vi.stubGlobal('fetch', mock);
    const answer = await configured(protocol).resolve().route!(
      followUp,
      signal,
      true,
    );
    expect(answer).toEqual({ inputTokens: 13, outputTokens: 5, plan });
    expect(mock).toHaveBeenCalledTimes(1);
  },
);

it.each(['chat', 'responses'])(
  'uses the same router call for title hints and ignores titles only present in history on %s',
  async (protocol) => {
    const mock = vi.fn(async () =>
      Response.json(
        toolReply(protocol, 'investigateResearchOS', {
          goal: 'Compare datasets',
          needs: ['paperContent'],
          paperTitles: ['Climate Atlas', 'Coastal Changes', 'River Models'],
        }),
      ),
    );
    vi.stubGlobal('fetch', mock);
    const answer = await configured(protocol).resolve().route!(
      [
        { role: 'user', content: 'Find Climate Atlas' },
        { role: 'assistant', content: 'Found it.' },
        {
          role: 'user',
          content: 'Compare the data in Coastal Changes and River Models.',
        },
      ],
      signal,
      false,
    );
    expect(answer).toMatchObject({
      investigate: 'Compare datasets',
      needs: ['paperContent'],
      paperTitles: ['Coastal Changes', 'River Models'],
    });
    expect(mock).toHaveBeenCalledTimes(1);
  },
);

it.each(['chat', 'responses'])(
  'routes a count or rejects an unsupported metric on %s',
  async (protocol) => {
    const analytics = { ...paperCount, groupBy: 'year' };
    for (const [tool, params, expected] of [
      [
        'analyzeResearchOS',
        { metric: 'papers', groupBy: 'year', filters: [] },
        { analytics },
      ],
      ['unsupportedAnalytics', {}, { unsupported: true }],
    ] as const) {
      vi.stubGlobal('fetch', async () =>
        Response.json(toolReply(protocol, tool, params)),
      );
      expect(
        await configured(protocol).resolve().route!(question, signal, false),
      ).toMatchObject(expected);
    }
  },
);
it.each(['chat', 'responses'])(
  'keeps evidence requirements separate from executable tools on %s',
  async (protocol) => {
    const model = configured(protocol).resolve();
    const plan = { scope: 'research', q: 'Dawn' };
    const fields = { needs: ['paperContent'], sourceMode: 'metadataOnly' };
    for (const [tool, params, expected] of [
      ['searchResearchOS', { ...plan, ...fields }, { plan, ...fields }],
      [
        'investigateResearchOS',
        { goal: 'Check Dawn', paperTitles: [], ...fields },
        { investigate: 'Check Dawn', ...fields },
      ],
      ['reuseSources', fields, { reuse: true, ...fields }],
      [
        'discoverPapers',
        {
          queries: ['biology'],
          order: 'relevance',
          language: 'en',
          filters: [],
          limit: 0,
          sourceMode: 'metadataOnly',
        },
        { discovery: { queries: ['biology'] }, sourceMode: 'metadataOnly' },
      ],
      [
        'discoverPapers',
        {
          queries: ['biology'],
          order: 'relevance',
          language: 'en',
          filters: [],
          limit: 0,
          ...fields,
        },
        { discovery: { queries: ['biology'] }, ...fields },
      ],
      [
        'chat',
        { asksAboutItem: true, sourceMode: 'metadataOnly' },
        { lookUp: true, sourceMode: 'metadataOnly' },
      ],
    ] as const) {
      vi.stubGlobal('fetch', async () =>
        Response.json(toolReply(protocol, tool, params)),
      );
      const route = await model.route!(followUp, signal, false);
      expect(route).toMatchObject(expected);
      for (const field of ['sourceMode', 'needs'])
        expect(route.plan ?? route.discovery ?? {}).not.toHaveProperty(field);
    }
  },
);

it('keeps general conversation out of retrieval', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json(
      toolReply('responses', 'chat', {
        asksAboutItem: false,
        sourceMode: 'standard',
      }),
    ),
  );
  const route = await configured('responses').resolve().route!(
    question,
    signal,
    false,
  );
  expect(route).not.toHaveProperty('lookUp');
  expect(route).not.toHaveProperty('sourceMode');
});

it('keeps all branches of an alternative list at the router boundary', async () => {
  const model = configured('responses').resolve();
  const params = {
    entity: 'opportunities',
    order: 'newest',
    limit: 0,
    filters: ['EXPIRED', 'CLOSED'].map((value) => ({ key: 'status', value })),
    sourceMode: 'standard',
  };
  vi.stubGlobal('fetch', async () =>
    Response.json(toolReply('responses', 'listResearchOS', params)),
  );
  const result = await model.route!(
    [{ role: 'user', content: 'Show expired and closed positions.' }],
    signal,
    false,
  );
  expect(result).toMatchObject({
    alternatives: [{ status: 'EXPIRED' }, { status: 'CLOSED' }],
  });
});

it.each([
  [
    'listResearchOS',
    { entity: 'papers', order: 'oldest', limit: 0, filters: [] },
    'asksMore',
    'list',
  ],
  ['reuseSources', { needs: ['paperContent'] }, 'otherItem', 'reuse'],
] as const)(
  'sends %s to the agent if cards or the last items cannot answer',
  async (name, input, flag, key) => {
    for (const value of [true, false]) {
      vi.stubGlobal('fetch', async () =>
        Response.json(
          toolReply('responses', name, {
            ...input,
            sourceMode: 'metadataOnly',
            [flag]: value,
          }),
        ),
      );
      const answer = await configured('responses').resolve().route!(
        followUp,
        signal,
        false,
      );
      expect(answer.sourceMode).toBe('metadataOnly');
      expect(Boolean(answer.lookUp)).toBe(value);
      expect(Boolean(answer[key])).toBe(!value);
      if (value) expect(answer.needs).toBeUndefined();
    }
  },
);

it.each([
  ['reuseSources', { needs: [], otherItem: false }],
  [
    'investigateResearchOS',
    { goal: 'Labs of those people', needs: ['groupDetails'], paperTitles: [] },
  ],
])('%s can ask which of all items meet a condition', async (name, input) => {
  for (const everyItem of [true, false]) {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        toolReply('responses', name, {
          ...input,
          everyItem,
          sourceMode: 'metadataOnly',
        }),
      ),
    );
    const answer = await configured('responses').resolve().route!(
      [question[0]!, { role: 'assistant', content: '{}' }, ...question],
      signal,
      false,
    );
    expect(answer.sourceMode).toBe('metadataOnly');
    expect(Boolean(answer.everyItem)).toBe(everyItem);
    expect(Boolean(answer.lookUp)).toBe(everyItem);
    // The goal and the needs were written for the earlier item.
    if (everyItem) expect(answer).not.toHaveProperty('needs');
    else expect(answer.reuse ?? answer.investigate).toBeTruthy();
    if (name === 'reuseSources') continue;
    // A first question has no earlier condition to take over.
    const first = await configured('responses').resolve().route!(
      question,
      signal,
      false,
    );
    expect(first.everyItem).toBeUndefined();
    expect(first.reuse ?? first.investigate).toBeTruthy();
  }
});

it.each(['chat', 'reuseSources'])(
  'routes %s without data or invented search arguments',
  async (name) => {
    vi.stubGlobal('fetch', async () =>
      Response.json(toolReply('responses', name, {})),
    );
    const answer = await configured('responses').resolve().route!(
      followUp,
      signal,
      false,
    );
    expect(answer.plan).toBeUndefined();
    expect(Boolean(answer.reuse)).toBe(name === 'reuseSources');
  },
);

it.each([
  ['searchResearchOS', { scope: 'research', q: 'AI', actor: 'other' }],
  ['searchResearchOS', { scope: 'invalid', q: 'AI' }],
  [
    'searchResearchOS',
    {
      scope: 'research',
      q: 'AI',
      needs: ['paperContent'],
      sourceMode: 'allowPrivate',
    },
  ],
  [
    'searchResearchOS',
    { scope: 'research', q: 'AI', needs: ['draft'], sourceMode: 'standard' },
  ],
  [
    'reuseSources',
    { needs: ['paperDetails', 'paperDetails'], sourceMode: 'standard' },
  ],
  ['analyzeResearchOS', { ...paperCount, actor: 'other' }],
  ['reuseSources', { id: 'other' }],
  ['chat', {}],
  ['chat', { asksAboutItem: true, sourceMode: 'standard' }],
  ['unknown', {}],
] as const)(
  'rejects invalid or disallowed %s calls before dispatch',
  async (name, args) => {
    vi.stubGlobal('fetch', async () =>
      Response.json(toolReply('chat', name, args)),
    );
    await expect(
      configured('chat').resolve().route!(question, signal, true),
    ).rejects.toMatchObject({ reason: 'invalid' });
  },
);

it('offers earlier results only after the first question', async () => {
  const names: string[][] = [];
  vi.stubGlobal('fetch', async (_: unknown, init: { body: string }) => {
    const body = JSON.parse(init.body) as {
      tools: { function: { name: string } }[];
    };
    names.push(body.tools.map((t) => t.function.name));
    return Response.json(toolReply('chat', 'unsupportedAnalytics', {}));
  });
  const { route } = configured('chat').resolve();
  await route!([question[0]], signal, false);
  await route!([question[0]], signal, true);
  await route!(
    [question[0], { role: 'assistant', content: 'Two labs.' }, question[0]],
    signal,
    false,
  );
  for (const first of names.slice(0, 2)) {
    expect(first).toContain('listResearchOS');
    expect(first).not.toContain('reuseSources');
    expect(first).not.toContain('moreResults');
  }
  expect(names[2]).toEqual(
    expect.arrayContaining(['reuseSources', 'moreResults']),
  );
});

it('hands a count that is only part of the answer to the agent', async () => {
  for (const asksMore of [true, false]) {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        toolReply('chat', 'analyzeResearchOS', {
          metric: 'papers',
          groupBy: 'none',
          filters: [],
          asksMore,
        }),
      ),
    );
    const answer = await configured('chat').resolve().route!(
      question,
      signal,
      false,
    );
    expect(Boolean(answer.lookUp)).toBe(asksMore);
    expect(Boolean(answer.analytics)).toBe(!asksMore);
    // The agent starts from this count instead of choosing again.
    expect(answer.count).toEqual(
      asksMore ? { metric: 'papers', groupBy: 'none', filters: [] } : undefined,
    );
  }
});

it('hands a count that one query cannot express to the agent', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json(
      toolReply('chat', 'analyzeResearchOS', {
        metric: 'papers',
        groupBy: 'none',
        filters: [
          { key: 'authorName', value: 'Linh Reef' },
          { key: 'authorName', value: 'Bo Wave' },
        ],
      }),
    ),
  );
  expect(
    await configured('chat').resolve().route!(
      [{ role: 'user', content: 'Count papers by Linh Reef or Bo Wave' }],
      signal,
      false,
    ),
  ).toMatchObject({ lookUp: true, sourceMode: 'metadataOnly' });
});

it('rejects a second tool call even when both queries are well formed', async () => {
  const first = toolReply('responses', 'searchResearchOS', {
    scope: 'group',
    q: 'solar',
  });
  const second = toolReply('responses', 'searchResearchOS', {
    scope: 'research',
    q: 'solar',
  });
  vi.stubGlobal('fetch', async () =>
    Response.json({
      ...first,
      output: [
        ...(first.output ?? []),
        { ...second.output?.[0], id: 'fc_extra', call_id: 'call_extra' },
      ],
    }),
  );
  await expect(
    configured('responses').resolve().route!(question, signal, false),
  ).rejects.toMatchObject({ reason: 'invalid' });
});

it.each([
  [429, 'blocked upstream', 'quota'],
  [503, 'All codex accounts reached configured quota threshold', 'quota'],
  [503, 'upstream diagnostics', 'unavailable'],
] as const)(
  'maps HTTP %s to safe failures in both paths',
  async (status, message, reason) => {
    const mock = vi.fn(async () =>
      Response.json(
        { error: { message, type: 'error', code: 'failed' } },
        { status },
      ),
    );
    vi.stubGlobal('fetch', mock);
    const router = configured('responses').resolve();
    await expect(router.route!(question, signal, false)).rejects.toMatchObject({
      reason,
      message: reason,
    });
    await expect(
      router.stream(question, signal, true)[Symbol.asyncIterator]().next(),
    ).rejects.toMatchObject({ reason, message: reason });
    expect(mock).toHaveBeenCalledTimes(reason === 'quota' ? 1 : 2);
  },
);

it('keeps the filters of a list that answers only a part', async () => {
  const filters = [
    { key: 'status', value: 'FILLED' },
    { key: 'status', value: 'CLOSED' },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json(
        toolReply('chat', 'listResearchOS', {
          entity: 'opportunities',
          order: 'newest',
          limit: 0,
          filters,
          asksMore: true,
          sourceMode: 'metadataOnly',
        }),
      ),
    ),
  );
  const answer = await configured('chat').resolve().route!(
    [
      {
        role: 'user',
        content: 'What did the calls that are not open ask for?',
      },
    ],
    signal,
    false,
  );
  expect(answer).toMatchObject({
    lookUp: true,
    proposed: { entity: 'opportunities', filters },
  });
});
