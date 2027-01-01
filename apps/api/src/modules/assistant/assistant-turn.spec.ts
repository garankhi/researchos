import { AssistantPlanning } from './assistant-planning.js';
import { describe, it, expect, vi } from 'vitest';
import { GatewayFailure, type AssistantModel } from './assistant-provider.js';
import {
  decodeSnapshot,
  fingerprint,
  viewEvidence,
  modelSources,
  validReferences,
} from './assistant-evidence.js';
import { decodeReport, reportEvidence } from './analytics-report.js';
import { runTurn } from './assistant-turn.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';
import type { AssistantSearch } from './assistant-search.js';

const plan = { scope: SearchTab.RESEARCH, q: 'AI' };
const rows = [
  {
    kind: 'OUTPUT',
    id: 'internal',
    title: 'Paper',
    excerpt: 'Test',
    revision: 'v1',
    authors: 'Author',
  },
];
const analytics = {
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
const saved = { plan, answer: 'Test [1]', digest: fingerprint(rows) };
const gateway: AssistantModel = {
  name: 'test',
  route: async () => ({
    reuse: true,
    sourceMode: 'standard',
    inputTokens: 10,
    outputTokens: 5,
  }),
  verify: async (claims) => ({ verdicts: claims.map(() => 'supported') }),
  async *stream() {
    yield { type: 'delta', text: 'Test [1]' };
    yield { type: 'finish', complete: true, inputTokens: 25, outputTokens: 6 };
  },
};
function setup() {
  const sources = vi.fn().mockResolvedValue(rows);
  const args: Parameters<typeof runTurn>[0] = {
    model: gateway,
    history: [{ role: 'user', content: 'Ai là tác giả?' }],
    previous: saved,
    actor: 'reader',
    search: { sources } as unknown as AssistantSearch,
    signal: new AbortController().signal,
    emit: vi.fn(),
    result: { status: 'failed', content: '' },
  };
  return { args, sources };
}
describe('grounded turns', () => {
  it.each([
    ['Mapping Islands [1].', false],
    ['Recall 81% [1].', false],
    ['Coastal Dynamics đạt 81% [1] [2].', false, 'contradicted'],
    ['Coastal Dynamics đạt 86,5% [1] [2].', true],
    ['Mapping Islands [2]. Recall 81% [2].', true],
  ] as const)(
    'checks source identity before returning direct answers for %s',
    async (
      text,
      valid,
      verdict: 'supported' | 'contradicted' = 'supported',
    ) => {
      const { args, sources } = setup();
      sources.mockResolvedValue([
        { ...rows[0], title: 'Coastal Dynamics', excerpt: 'Recall 86.5%' },
        {
          ...rows[0],
          id: 'second',
          title: 'Mapping Islands',
          excerpt: 'Recall 81%',
        },
      ]);
      args.model = {
        ...gateway,
        verify: async (claims) => ({ verdicts: claims.map(() => verdict) }),
        route: async () => ({ plan, sourceMode: 'standard' }),
        async *stream() {
          yield { type: 'delta', text };
          yield {
            type: 'finish',
            complete: true,
            inputTokens: 25,
            outputTokens: 6,
          };
        },
      };
      await runTurn(args);
      const answer = decodeSnapshot(args.result.content)!;
      expect(answer.answer).toBe(valid ? text : '');
      expect(answer.notice).toBe(valid ? undefined : 'invalid');
    },
  );
  it.each([true, false])(
    'persists router restrictions through fresh and reused lookups (reuse %s)',
    async (reuse) => {
      const { args, sources } = setup();
      args.history = [
        {
          role: 'user',
          content: 'Work within the scope of the catalogue entry.',
        },
      ];
      args.model = {
        ...gateway,
        route: async () => ({
          ...(reuse ? { reuse: true } : { plan }),
          sourceMode: 'metadataOnly' as const,
        }),
      };
      await runTurn(args);
      const expected = { ...plan, metadataOnly: true };
      expect(sources).toHaveBeenCalledWith('reader', expected);
      expect(decodeSnapshot(args.result.content)?.plan).toEqual(expected);
      expect(plan).not.toHaveProperty('metadataOnly');
    },
  );
  it.each(['fresh', 'reuse', 'merged'] as const)(
    'keeps PDFs closed without a clear router decision on %s turns',
    async (mode) => {
      const { args, sources } = setup();
      args.history = [
        { role: 'user', content: 'Which papers describe the atlas?' },
      ];
      const all = { scope: 'all', q: 'Atlas' } as const;
      args.model = {
        ...gateway,
        route: async () => (mode === 'fresh' ? { plan } : { reuse: true }),
      };
      if (mode === 'merged')
        args.previous = {
          ...saved,
          plan: { scope: 'agent', q: 'prior', subPlans: [plan, all] },
        };
      await runTurn(args);
      const expected =
        mode === 'merged'
          ? {
              scope: 'agent',
              q: 'prior',
              subPlans: [plan, all].map((p) => ({ ...p, metadataOnly: true })),
            }
          : { ...plan, metadataOnly: true };
      expect(sources).toHaveBeenCalledWith('reader', expected);
      expect(decodeSnapshot(args.result.content)?.plan).toEqual(expected);
      expect(plan).not.toHaveProperty('metadataOnly');
    },
  );
  it.each([false, true])(
    'lets the PDF switch override the router, noPdf %s',
    async (noPdf) => {
      const { args, sources } = setup();
      args.noPdf = noPdf;
      args.model = {
        ...gateway,
        route: async () => ({ plan, sourceMode: 'standard' }),
      };
      await runTurn(args);
      expect(sources).toHaveBeenCalledWith(
        'reader',
        noPdf ? { ...plan, metadataOnly: true } : plan,
      );
    },
  );
  it.each(['missing', 'failed', 'contradicted'] as const)(
    'shows sources without an answer when verification is %s',
    async (mode) => {
      const { args, sources } = setup();
      sources.mockResolvedValue([{ ...rows[0], excerpt: 'Recall 81%' }]);
      args.model = {
        ...gateway,
        route: async () => ({ plan, sourceMode: 'standard' }),
        async *stream() {
          yield { type: 'delta', text: 'Recall 81% [1].' };
          yield { type: 'finish', complete: true };
        },
        verify:
          mode === 'missing'
            ? undefined
            : async (claims) => {
                if (mode === 'failed') throw new GatewayFailure('unavailable');
                return { verdicts: claims.map(() => 'contradicted') };
              },
      };
      await runTurn(args);
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        plan,
        answer: '',
        notice: mode === 'contradicted' ? 'invalid' : 'unavailable',
      });
      expect(JSON.stringify(vi.mocked(args.emit).mock.calls)).not.toContain(
        '81%',
      );
    },
  );
  it.each(['writing', 'verifying'] as const)(
    'withholds the answer if access changes while %s',
    async (moment) => {
      const { args, sources } = setup();
      sources.mockResolvedValue([{ ...rows[0], excerpt: 'Recall 81%' }]);
      const verify = vi.fn<NonNullable<AssistantModel['verify']>>(
        async (claims) => {
          sources.mockResolvedValue([]);
          return { verdicts: claims.map(() => 'supported') };
        },
      );
      args.model = {
        ...gateway,
        route: async () => ({ plan, sourceMode: 'standard' }),
        async *stream() {
          if (moment === 'writing') sources.mockResolvedValue([]);
          yield { type: 'delta', text: 'Recall 81% [1].' };
          yield { type: 'finish', complete: true };
        },
        verify,
      };
      await runTurn(args);
      expect(verify).toHaveBeenCalledTimes(moment === 'writing' ? 0 : 1);
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        answer: '',
        notice: 'changed',
      });
    },
  );
  it('rechecks visibility on a cached route without replaying the previous answer', async () => {
    const { args, sources } = setup();
    const route = vi.fn(async () => ({
      plan,
      inputTokens: 10,
      outputTokens: 5,
    }));
    args.model = new AssistantPlanning().wrap(args.actor, 'thread', {
      ...gateway,
      route,
    });
    await runTurn(args);
    expect(decodeSnapshot(args.result.content)?.answer).toBe('Test [1]');
    sources.mockResolvedValue([]);
    args.result = { status: 'failed', content: '' };
    await runTurn(args);
    expect(route).toHaveBeenCalledTimes(1);
    expect(sources).toHaveBeenCalledTimes(2);
    expect(decodeSnapshot(args.result.content)).toMatchObject({
      notice: 'empty',
      answer: '',
    });
    expect(args.result.inputTokens).toBe(0);
  });
  it.each([
    ['Tìm bài báo về thống kê Bayes', 'thống kê Bayes'],
    ['Show me publications about population count', 'population count'],
    ['/search Tìm công trình về phân bố xác suất', 'phân bố xác suất'],
    [
      'Trouve les articles sur les statistiques de santé',
      'statistiques de santé',
    ],
  ])(
    'honors the search tool when the topic resembles an operation: %s',
    async (content, q) => {
      const { args, sources } = setup();
      args.history = [{ role: 'user', content }];
      const selected = { scope: SearchTab.RESEARCH, q };
      args.model = {
        ...gateway,
        route: async () => ({ plan: selected, sourceMode: 'standard' }),
      };
      await runTurn(args);
      expect(sources).toHaveBeenCalledWith('reader', selected);
      expect(decodeSnapshot(args.result.content)?.plan).toEqual(selected);
    },
  );
  it.each([
    'Có bao nhiêu bài báo?',
    'Có tất cả bao nhiêu bài báo?',
    'Combien de publications sont parues ?',
    'How large is the published article collection?',
  ])(
    'executes a validated analytic decision regardless of phrasing: %s',
    async (content) => {
      const { args, sources } = setup();
      args.history = [{ role: 'user', content }];
      args.model = { ...gateway, route: async () => ({ analytics }) };
      await runTurn(args);
      expect(decodeReport(args.result.content)?.analytics).toEqual(analytics);
      expect(sources).not.toHaveBeenCalled();
    },
  );
  it('lets the agent look at the items when no single count fits', async () => {
    const { args } = setup();
    args.analytics = {} as NonNullable<typeof args.analytics>;
    const generate = vi.fn(async () => {
      throw new Error('stop');
    });
    args.model = {
      ...gateway,
      route: async () => ({ unsupported: true }),
      language: {
        specificationVersion: 'v4',
        provider: 'fixture',
        modelId: 'fixture',
        supportedUrls: {},
        doGenerate: generate,
      } as unknown as AssistantModel['language'],
    };
    await runTurn(args).catch(() => undefined);
    expect(generate).toHaveBeenCalledOnce();
  });
  it('does not override an explicit unsupported decision', async () => {
    const { args, sources } = setup();
    args.model = { ...gateway, route: async () => ({ unsupported: true }) };
    await runTurn(args);
    expect(decodeReport(args.result.content)?.analytics).toBeNull();
    expect(sources).not.toHaveBeenCalled();
  });
  it.each(['Có bao nhiêu bài báo?', 'Ai là tác giả?', 'Tìm dự án solar'])(
    'does not guess intent or silently reuse a prior search after failure: %s',
    async (content) => {
      const { args, sources } = setup();
      args.history = [{ role: 'user', content }];
      const stream = vi.fn(gateway.stream);
      args.model = {
        ...gateway,
        stream,
        route: async () => {
          throw new GatewayFailure('quota');
        },
      };
      await expect(runTurn(args)).rejects.toMatchObject({ reason: 'quota' });
      expect(stream).not.toHaveBeenCalled();
      expect(sources).not.toHaveBeenCalled();
    },
  );
  it.each(['quota', 'unavailable', 'busy'] as const)(
    'uses raw search terms only on explicit /search after %s',
    async (reason) => {
      const { args, sources } = setup();
      const q = 'Find papers about Bayesian statistics?';
      args.history = [{ role: 'user', content: '/search ' + q }];
      const stream = vi.fn(gateway.stream);
      args.model = {
        ...gateway,
        stream,
        route: async () => {
          throw new GatewayFailure(reason);
        },
      };
      await runTurn(args);
      expect(sources).toHaveBeenCalledWith('reader', {
        scope: 'all',
        q,
        metadataOnly: true,
      });
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        notice: reason === 'busy' ? 'unavailable' : reason,
        answer: '',
      });
      expect(stream).not.toHaveBeenCalled();
    },
  );
  it('leaves chat and reuse decisions alone even in the presence of count keywords', async () => {
    const { args, sources } = setup();
    args.history = [{ role: 'user', content: 'Explain the term count' }];
    args.model = { ...gateway, route: async () => ({}) };
    await runTurn(args);
    expect(sources).not.toHaveBeenCalled();
    expect(args.result.content).toBe('Test [1]');
    args.model = gateway;
    await runTurn(args);
    expect(sources).toHaveBeenCalledWith('reader', plan);
  });
  it.each([
    ['a follow-up', { reuse: true, sourceMode: 'standard' }],
    ['general chat', { lookUp: true, sourceMode: 'standard' }],
    [
      'a request for papers only',
      {
        discovery: { queries: ['Paper'] },
        needs: ['paperDetails'],
        sourceMode: 'standard',
      },
    ],
  ] as const)(
    'looks up a named item that the router takes for %s',
    async (_, decision) => {
      const { args, sources } = setup();
      args.previous = undefined;
      args.history = [{ role: 'user', content: 'Who wrote Paper?' }];
      args.analytics = {} as NonNullable<typeof args.analytics>;
      const replies = [
        {
          toolName: 'searchResearchOS',
          input: { scope: 'research', q: 'Paper' },
        },
        ...('needs' in decision
          ? [{ toolName: 'getPaperDetails', input: { refs: [1] } }]
          : []),
        { text: 'Paper was written by Author [1].' },
      ];
      const prompts: unknown[] = [];
      args.model = {
        ...gateway,
        route: async () =>
          ({ ...decision, inputTokens: 1, outputTokens: 1 }) as never,
        language: {
          specificationVersion: 'v4',
          provider: 'fixture',
          modelId: 'fixture',
          supportedUrls: {},
          doGenerate: async (options: unknown) => {
            prompts.push(options);
            const reply = replies.shift()!;
            return {
              content: reply.toolName
                ? [
                    {
                      type: 'tool-call',
                      toolCallId: 'call',
                      toolName: reply.toolName,
                      input: JSON.stringify(reply.input),
                    },
                  ]
                : [{ type: 'text', text: reply.text }],
              finishReason: {
                unified: reply.toolName ? 'tool-calls' : 'stop',
                raw: undefined,
              },
              usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
              warnings: [],
            };
          },
        } as unknown as AssistantModel['language'],
      };
      await runTurn(args);
      expect(JSON.stringify(prompts[0])).toContain(
        'has no earlier search results',
      );
      // The agent cannot answer an item question from memory either.
      if ('lookUp' in decision)
        expect(prompts[0]).toMatchObject({ toolChoice: { type: 'required' } });
      expect(sources).toHaveBeenCalled();
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        answer: 'Paper was written by Author [1].',
      });
    },
  );
  it.each([true, false])(
    'lets the agent calculate if a single answer computes a number (%s)',
    async (computes) => {
      const { args } = setup();
      const question = 'If Paper has 3 authors out of 40, what share is that?';
      args.history = [{ role: 'user', content: question }];
      args.analytics = {} as NonNullable<typeof args.analytics>;
      const replies = [
        {
          type: 'tool-call',
          toolCallId: 'call',
          toolName: 'calculate',
          input: JSON.stringify({
            items: [
              {
                expression: '3 / 40',
                measures: 'share of authors',
                refs: [1],
                constants: [],
              },
            ],
          }),
        },
        { type: 'text', text: 'That is `3 ÷ 40 = 7.5%` [1].' },
      ];
      const generate = vi.fn(async () => {
        const reply = replies.shift()!;
        const unified = reply.type === 'text' ? 'stop' : 'tool-calls';
        return {
          content: [reply],
          finishReason: { unified, raw: undefined },
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      });
      args.model = {
        ...gateway,
        route: async () => ({ plan }),
        verify: async (claims) => ({
          verdicts: claims.map(() => 'supported' as const),
        }),
        async *stream() {
          yield {
            type: 'delta' as const,
            text: computes ? 'That is 7.5% [1].' : 'Paper exists [1].',
          };
          yield { type: 'finish' as const, complete: true };
        },
        language: {
          specificationVersion: 'v4',
          provider: 'fixture',
          modelId: 'fixture',
          supportedUrls: {},
          doGenerate: generate,
        } as unknown as AssistantModel['language'],
      } as AssistantModel;
      await runTurn(args);
      expect(generate).toHaveBeenCalledTimes(computes ? 2 : 0);
      const shown = decodeSnapshot(args.result.content);
      expect(shown?.notice).toBeUndefined();
      expect(shown?.answer).toBe(
        computes ? 'That is `3 ÷ 40 = 7.5%` [1].' : 'Paper exists [1].',
      );
    },
  );
  // The single answer is rejected, so the agent writes it again.
  async function rejectedTurn(question: string, texts: (string | null)[]) {
    const { args, sources } = setup();
    sources.mockResolvedValue([{ ...rows[0], excerpt: 'Recall 81%' }]);
    args.history = [{ role: 'user', content: question }];
    args.analytics = {} as NonNullable<typeof args.analytics>;
    const [single, ...replies] = texts;
    const payloads: string[] = [];
    const prompts: Array<Array<{ role: string; content: unknown }>> = [];
    let checks = 0;
    const generate = vi.fn(
      async (options: { prompt: (typeof prompts)[number] }) => {
        prompts.push(options.prompt);
        const text = replies.shift();
        // null stands for a gateway that fails.
        if (!text) throw new Error('gateway');
        return {
          content: [{ type: 'text', text }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      },
    );
    args.model = {
      ...gateway,
      route: async () => ({ plan, sourceMode: 'standard' }),
      // Every text but the last one is contradicted.
      verify: async (claims) => {
        const verdict = ++checks < texts.length ? 'contradicted' : 'supported';
        return { verdicts: claims.map(() => verdict) };
      },
      async *stream(history) {
        payloads.push(history[0]!.content);
        yield { type: 'delta', text: single! };
        yield { type: 'finish', complete: true };
      },
      language: {
        specificationVersion: 'v4',
        provider: 'fixture',
        modelId: 'fixture',
        supportedUrls: {},
        doGenerate: generate,
      } as unknown as AssistantModel['language'],
    } as AssistantModel;
    await runTurn(args);
    return { shown: decodeSnapshot(args.result.content), payloads, prompts };
  }
  it('shows the answer of the agent when the single answer is rejected', async () => {
    const { shown } = await rejectedTurn('What recall does Paper report?', [
      'Paper reports a recall of 81% [1].',
      'The recall of Paper is 81% [1].',
    ]);
    expect(shown?.notice).toBeUndefined();
    expect(shown?.answer).toBe('The recall of Paper is 81% [1].');
  });
  it('keeps the sources and says that AI is unavailable if the agent fails', async () => {
    const { shown } = await rejectedTurn('What recall does Paper report?', [
      'Paper reports a recall of 81% [1].',
      null,
    ]);
    expect(shown).toMatchObject({ plan, answer: '', notice: 'unavailable' });
  });
  it('names Vietnamese to every writer of a Vietnamese question', async () => {
    const { shown, payloads, prompts } = await rejectedTurn(
      'Bài Paper đạt độ chính xác bao nhiêu?',
      [
        'Paper đạt recall 81% [1].',
        'Paper báo cáo recall 81% [1].',
        'Recall của Paper là 81% [1].',
      ],
    );
    expect(shown?.answer).toBe('Recall của Paper là 81% [1].');
    expect(JSON.parse(payloads[0]!)).toMatchObject({
      answerLanguage: 'Vietnamese',
    });
    const [agent, repair] = prompts;
    expect(agent!.find((m) => m.role === 'system')?.content).toContain(
      'in Vietnamese',
    );
    expect(JSON.stringify(repair)).toContain('answerLanguage\\":\\"Vietnamese');
  });
  it.each([
    ['groupName', 0, 0, true],
    ['groupName', 3, 3, false],
    // The lab has papers, but none in that year.
    ['groupName', 0, 3, false],
    ['keyword', 0, 0, false],
  ])(
    'does not report an unknown name as zero: %s with %i of %i',
    async (field, total, all, looks) => {
      const { args } = setup();
      args.history = [{ role: 'user', content: 'Count Marine Methods papers' }];
      args.analytics = {
        run: async (_actor: string, plan: { fromYear: number | null }) => ({
          total: plan.fromYear === null ? all : total,
          groupCount: 0,
          rows: [],
          sources: [],
        }),
      } as unknown as NonNullable<typeof args.analytics>;
      const generate = vi.fn(async () => {
        throw new Error('stop');
      });
      args.model = {
        ...gateway,
        route: async () => ({
          analytics: {
            metric: 'papers',
            groupBy: 'none',
            keyword: null,
            authorName: null,
            groupName: null,
            activeProject: false,
            fromYear: 2019,
            toYear: 2019,
            minimum: 1,
            limit: 10,
            [field]: 'Marine Methods',
          },
        }),
        language: {
          specificationVersion: 'v4',
          provider: 'fixture',
          modelId: 'fixture',
          supportedUrls: {},
          doGenerate: generate,
          doStream: generate,
        } as unknown as AssistantModel['language'],
      };
      await runTurn(args).catch(() => undefined);
      expect(generate.mock.calls.length > 0).toBe(looks);
    },
  );
  it('investigates an explicit search that cards cannot answer', async () => {
    const { args, sources } = setup();
    args.history = [
      { role: 'user', content: '/search which Paper is the oldest?' },
    ];
    args.analytics = {} as NonNullable<typeof args.analytics>;
    const generate = vi.fn(async () => {
      throw new Error('stop');
    });
    args.model = {
      ...gateway,
      route: async () => ({ lookUp: true, sourceMode: 'standard' }),
      language: {
        specificationVersion: 'v4',
        provider: 'fixture',
        modelId: 'fixture',
        supportedUrls: {},
        doGenerate: generate,
        doStream: generate,
      } as unknown as AssistantModel['language'],
    };
    await runTurn(args).catch(() => undefined);
    expect(generate).toHaveBeenCalled();
    expect(sources).not.toHaveBeenCalledWith(
      'reader',
      expect.objectContaining({ q: 'which Paper is the oldest?' }),
    );
  });
  it('keeps showing papers for an explicit search with requested details', async () => {
    const { args } = setup();
    const ranked = vi.fn().mockResolvedValue({
      plan: { scope: 'ranked', q: 'graphs', papers: [], steps: [] },
      rows: [],
    });
    args.previous = undefined;
    args.history = [{ role: 'user', content: '/search graph networks' }];
    args.analytics = {} as NonNullable<typeof args.analytics>;
    args.discovery = { ranked } as unknown as typeof args.discovery;
    args.model = {
      ...gateway,
      language: {} as AssistantModel['language'],
      route: async () => ({
        discovery: { queries: ['graphs'] },
        needs: ['paperDetails'],
        sourceMode: 'standard',
      }),
    };
    await runTurn(args);
    expect(ranked).toHaveBeenCalledOnce();
  });
  it.each(['unknown', 'draft'] as const)(
    'gives a usable notice instead of reusing %s sources',
    async (mode) => {
      const { args, sources } = setup();
      const stream = vi.fn(gateway.stream);
      args.model = { ...gateway, stream };
      args.previous =
        mode === 'draft'
          ? {
              plan: { scope: 'agent', q: 'draft', subPlans: [] },
              digest: fingerprint([]),
            }
          : undefined;
      await runTurn(args);
      expect(args.result.status).toBe('complete');
      const report = decodeReport(args.result.content)!;
      expect(report).toMatchObject({ notice: 'noPrevious', analytics: null });
      expect(await reportEvidence(report, vi.fn())).toMatchObject({
        notice: 'noPrevious',
        answer: '',
        sources: [],
      });
      expect(stream).not.toHaveBeenCalled();
      expect(sources).not.toHaveBeenCalled();
    },
  );

  it('rechecks the same sources before a follow-up and sums both calls', async () => {
    const { args, sources } = setup();
    await runTurn(args);
    expect(sources).toHaveBeenCalledWith('reader', plan);
    expect(args.result).toMatchObject({
      status: 'complete',
      inputTokens: 35,
      outputTokens: 11,
    });
    expect(decodeSnapshot(args.result.content)).toMatchObject(saved);
    expect(
      decodeSnapshot(args.result.content)?.steps?.map((s) => s.kind),
    ).toEqual(['thinking', 'searching', 'synthesizing']);
    expect(JSON.stringify(vi.mocked(args.emit).mock.calls)).not.toContain(
      'Test [1]',
    );
  });
  it('does not send a replaced source to synthesis after access changes', async () => {
    const { args, sources } = setup();
    sources.mockResolvedValue([]);
    const stream = vi.fn(gateway.stream);
    args.model = { ...gateway, stream };
    await runTurn(args);
    expect(stream).not.toHaveBeenCalled();
    expect(decodeSnapshot(args.result.content)?.notice).toBe('changed');
  });
  it('hides old claims for revoked, edited, reordered and revised sources', () => {
    const other = { ...rows[0], id: 'second' };
    for (const updated of [
      [],
      [{ ...rows[0], revision: 'v2' }],
      [{ ...rows[0], authors: 'different' }],
      [other],
    ]) {
      expect(viewEvidence(saved, updated)).toEqual({
        answer: '',
        sources: [],
        notice: 'changed',
      });
    }
    expect(
      viewEvidence({ ...saved, digest: fingerprint([...rows, other]) }, [
        other,
        ...rows,
      ]).notice,
    ).toBe('changed');
    expect(viewEvidence(saved, rows).answer).toBe(saved.answer);
  });
  it('removes identifiers, signed URLs and email from model context', () => {
    const payload = JSON.stringify(
      modelSources([
        {
          ...rows[0],
          excerpt:
            'abc@example.com https://example.org/secret 12345678-1234-1234-1234-123456789000',
        },
      ]),
    );
    expect(payload).not.toMatch(/example|secret|internal|12345678|v1/);
  });
  it.each([
    'No citation',
    'Wrong [2]',
    'Wrong [0]',
    '[1](https://other)',
    '[1] [99]',
  ])('withholds invalid citations %s', (text) =>
    expect(validReferences(text, 1)).toBe(false),
  );
  it('falls back after quota interrupts synthesis and discards partial text', async () => {
    const { args } = setup();
    args.model = {
      ...gateway,
      async *stream() {
        yield { type: 'reasoning', text: 'Sensitive excerpt' };
        yield { type: 'delta', text: 'Sensitive [1]' };
        throw new GatewayFailure('quota');
      },
    };
    await runTurn(args);
    expect(JSON.stringify(vi.mocked(args.emit).mock.calls)).not.toContain(
      'Sensitive',
    );
    expect(decodeSnapshot(args.result.content)).toMatchObject({
      answer: '',
      notice: 'quota',
    });
  });
  it('does not call generation for an empty search', async () => {
    const { args, sources } = setup();
    sources.mockResolvedValue([]);
    const stream = vi.fn(gateway.stream);
    args.model = {
      ...gateway,
      stream,
      route: async () => ({ plan, sourceMode: 'standard' }),
    };
    await runTurn(args);
    expect(stream).not.toHaveBeenCalled();
    expect(decodeSnapshot(args.result.content)?.notice).toBe('empty');
  });
  it.each([
    '10.5656/FOO.1',
    'https://doi.org/10.5656/FOO.1',
    'Bài nào có DOI 10.5656/FOO.1?',
  ])(
    'preserves the requested DOI even if routing tries a related title for %s',
    async (content) => {
      const { args, sources } = setup();
      args.history = [{ role: 'user', content }];
      args.model = {
        ...gateway,
        route: async () => ({ plan, sourceMode: 'standard' }),
      };
      sources.mockResolvedValue([]);
      await runTurn(args);
      expect(sources).toHaveBeenCalledExactlyOnceWith(
        'reader',
        expect.objectContaining({
          scope: SearchTab.RESEARCH,
          q: '10.5656/foo.1',
        }),
      );
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        notice: 'empty',
        answer: '',
      });
    },
  );

  it.each([true, false])(
    'keeps an explicit DOI literal and never broadens an absent release (gateway %s)',
    async (online) => {
      const { args, sources } = setup();
      const q = '10.5656/foo.1';
      args.history = [{ role: 'user', content: '/search ' + q }];
      const route = vi.fn(async () => ({
        plan: { scope: 'all' as const, q: 'foo' },
      }));
      args.model = { ...gateway, route: online ? route : undefined };
      sources.mockResolvedValue([]);
      await runTurn(args);
      expect(sources).toHaveBeenCalledWith('reader', {
        scope: SearchTab.RESEARCH,
        q,
        metadataOnly: true,
      });
      expect(sources).toHaveBeenCalledOnce();
      expect(route).not.toHaveBeenCalled();
      expect(decodeSnapshot(args.result.content)?.notice).toBe('empty');
    },
  );

  it.each([
    'chat',
    'reuse',
    'unsupported',
    'analytics',
    'forced',
    'offline',
    'resolver',
  ])(
    'checks an identifier in the question even with a %s route',
    async (mode) => {
      const { args, sources } = setup();
      args.previous = undefined;
      args.history = [
        {
          role: 'user',
          content:
            (mode === 'forced' ? '/search ' : '') +
            'Who wrote the paper with DOI ' +
            (mode === 'resolver'
              ? 'https://doi.org/10.5656%2Ffoo.1'
              : '10.5656/foo.1') +
            '?',
        },
      ];
      const stream = vi.fn(gateway.stream);
      args.model = {
        ...gateway,
        stream,
        route:
          mode === 'offline'
            ? undefined
            : async () =>
                mode === 'analytics'
                  ? { analytics }
                  : mode === 'reuse'
                    ? { reuse: true }
                    : mode === 'unsupported'
                      ? { unsupported: true }
                      : {},
      };
      sources.mockResolvedValue([]);
      await runTurn(args);
      expect(sources).toHaveBeenCalledExactlyOnceWith('reader', {
        scope: SearchTab.RESEARCH,
        q: '10.5656/foo.1',
        metadataOnly: true,
      });
      expect(stream).not.toHaveBeenCalled();
      expect(decodeSnapshot(args.result.content)).toMatchObject({
        answer: '',
        notice: 'empty',
      });
    },
  );

  it('shows local matches without asking the demo stream for a DOI summary', async () => {
    const { args, sources } = setup();
    const doi = '10.5656/urban.2023';
    args.history = [{ role: 'user', content: 'Bài nào có DOI ' + doi + '?' }];
    const stream = vi.fn(gateway.stream);
    args.model = { name: 'local-demo', stream };
    sources.mockResolvedValue([{ ...rows[0], doi }]);
    await runTurn(args);
    expect(stream).not.toHaveBeenCalled();
    expect(decodeSnapshot(args.result.content)).toMatchObject({
      plan: { scope: 'research', q: doi },
      notice: 'local',
      answer: '',
    });
  });

  it.each([',', ';'])(
    'keeps both requested DOIs separated by %s when only the second is visible',
    async (separator) => {
      const { args, sources } = setup();
      const dois = ['10.5656/aa(b);1', '10.5656/b'];
      args.history = [
        { role: 'user', content: 'Compare ' + dois.join(separator) + '.' },
      ];
      const visible = [{ ...rows[0], doi: dois[1] }];
      sources.mockResolvedValue(visible);
      const stream = vi.fn(gateway.stream);
      args.model = { ...gateway, stream };
      await runTurn(args);
      const snapshot = decodeSnapshot(args.result.content)!;
      expect(snapshot.plan).toMatchObject({
        scope: 'agent',
        subPlans: dois.map((q) => ({ scope: SearchTab.RESEARCH, q })),
      });
      expect(stream).not.toHaveBeenCalled();
      expect(viewEvidence(snapshot, visible)).toMatchObject({
        notice: 'empty',
        answer: '',
        sources: [{ id: rows[0].id }],
      });
    },
  );

  it.each([false, true])(
    'keeps distinct DOI refs for a comparison (complete %s)',
    async (complete) => {
      const { args, sources } = setup();
      const dois = ['10.5656/a', '10.5656/b'];
      args.history = [
        { role: 'user', content: 'Compare ' + dois.join(' and ') + '.' },
      ];
      sources.mockResolvedValue(
        dois.map((doi, index) => ({ ...rows[0], id: String(index), doi })),
      );
      args.model = {
        ...gateway,
        route: async () => ({ plan, sourceMode: 'standard' }),
        async *stream() {
          yield {
            type: 'delta',
            text: complete ? 'First [1], second [2].' : 'First [1].',
          };
          yield { type: 'finish', complete: true };
        },
      };
      await runTurn(args);
      expect(sources).toHaveBeenCalledWith(
        'reader',
        expect.objectContaining({
          scope: 'agent',
          subPlans: dois.map((q) => ({ scope: SearchTab.RESEARCH, q })),
        }),
      );
      expect(decodeSnapshot(args.result.content)).toMatchObject(
        complete
          ? { answer: 'First [1], second [2].' }
          : { notice: 'invalid', answer: '' },
      );
    },
  );

  it('never converts a user cancellation into local fallback', async () => {
    const { args, sources } = setup();
    args.signal = AbortSignal.abort();
    await expect(runTurn(args)).rejects.toThrow();
    expect(sources).not.toHaveBeenCalled();
  });
});
describe('list turns', () => {
  const list = {
    entity: 'papers',
    order: 'random',
    limit: 5,
    fromYear: null,
    toYear: null,
    keyword: null,
    hasPdf: null,
    status: null,
  } as const;
  const prompt = 'Tìm random 5 bài báo trong hệ thống';
  const id = 'ba6b62d8-1757-4ac1-8eea-64954b61a900';
  const prior = {
    plan: { scope: 'list', q: '', listing: { ...list, seed: id, offset: 0 } },
    digest: fingerprint(rows),
  } as const;
  it('rechecks every branch of a grouped result without exposing pagination state', async () => {
    const { args, sources } = setup();
    const alternatives = ['FILLED', 'CLOSED'].map((status) => ({
      ...list,
      entity: 'opportunities' as const,
      order: 'newest' as const,
      status,
    }));
    const stream = vi.fn(gateway.stream);
    args.history = [
      { role: 'user', content: 'Which opportunities were filled or closed?' },
    ];
    args.model = { ...gateway, route: async () => ({ alternatives }), stream };
    await runTurn(args);
    const stored = decodeSnapshot(args.result.content);
    expect(stored?.plan).toMatchObject({
      scope: 'agent',
      subPlans: alternatives.map((listing) => ({
        scope: 'list',
        listing: { ...listing, offset: 0 },
      })),
    });
    expect(sources).toHaveBeenCalledWith('reader', stored?.plan);
    expect(JSON.stringify(stream.mock.calls)).not.toContain('seed');
    expect(viewEvidence(stored!, []).notice).toBe('changed');
  });
  it('picks a fresh seed after a cached route, never synthesizes a page or reveals its seed', async () => {
    const { args } = setup();
    const route = vi.fn(async () => ({ list }));
    const stream = vi.fn(gateway.stream);
    args.history = [{ role: 'user', content: '/search ' + prompt }];
    args.model = new AssistantPlanning().wrap(args.actor, 'thread', {
      ...gateway,
      route,
      stream,
    });
    await runTurn(args);
    const first = decodeSnapshot(args.result.content)!;
    expect(first.plan).toMatchObject({
      scope: 'list',
      q: '',
      listing: { ...list, offset: 0 },
    });
    const view = viewEvidence(first, rows);
    expect(view.listing).toMatchObject({ order: 'random', limit: 5 });
    expect(view.listing).not.toHaveProperty('seed');
    expect(viewEvidence(first, [])).toEqual({
      answer: '',
      notice: 'changed',
      sources: [],
    });
    await runTurn(args);
    expect(decodeSnapshot(args.result.content)!.plan).not.toEqual(first.plan);
    expect(route).toHaveBeenCalledTimes(1);
    expect(stream).not.toHaveBeenCalled();
  });
  it.each([
    ['5 bài khác', 5],
    ['Show three more', 3],
    ['/more ' + id + ' Xem thêm', 5],
  ] as const)('rechecks and advances %s', async (text, size) => {
    const { args, sources } = setup();
    const route = vi.fn(async () => ({ more: size }));
    args.previous = prior;
    args.model = { ...gateway, route };
    args.history = [{ role: 'user', content: text }];
    sources.mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
    await runTurn(args);
    expect(route).toHaveBeenCalledTimes(text.startsWith('/') ? 0 : 1);
    expect(sources).toHaveBeenNthCalledWith(1, args.actor, prior.plan);
    expect(sources).toHaveBeenNthCalledWith(2, args.actor, {
      ...prior.plan,
      listing: { ...prior.plan.listing, offset: 5, limit: size },
    });
    expect(decodeSnapshot(args.result.content)).toMatchObject({
      notice: 'empty',
    });
  });
  it('stops on a revoked page, refuses continuation without a list', async () => {
    const { args, sources } = setup();
    args.previous = prior;
    args.model = { ...gateway, route: async () => ({ more: 0 }) };
    sources.mockResolvedValue([]);
    await runTurn(args);
    expect(decodeSnapshot(args.result.content)?.notice).toBe('changed');
    args.previous = saved;
    await runTurn(args);
    expect(decodeReport(args.result.content)?.analytics).toBeNull();
    expect(sources).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 16B routing, steps and escalation', () => {
  it('persists structured steps on analytics and search snapshots', async () => {
    const { args, sources } = setup();
    args.history = [{ role: 'user', content: 'Find paper' }];
    args.model = {
      ...gateway,
      route: async () => ({ plan, sourceMode: 'standard' }),
    };
    await runTurn(args);
    const snapshot = decodeSnapshot(args.result.content)!;
    expect(sources).toHaveBeenCalledWith('reader', plan);
    expect(snapshot.steps?.map((s) => s.kind)).toEqual([
      'thinking',
      'searching',
      'synthesizing',
    ]);
    expect(viewEvidence(snapshot, rows).steps).toEqual(snapshot.steps);
  });

  it('routes investigateResearchOS through the bounded agent and preserves legacy errors when unconfigured', async () => {
    const { args } = setup();
    args.model = {
      ...gateway,
      route: async () => ({ investigate: 'compare labs and papers' }),
    };
    await expect(runTurn(args)).rejects.toMatchObject({ reason: 'invalid' });
  });
});
