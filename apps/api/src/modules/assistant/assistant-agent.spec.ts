import type { ResearchDiscovery } from './research-discovery.js';
import type { LanguageModel } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsPlan, AnalyticsResult } from './analytics-plan.js';
import { decodeReport } from './analytics-report.js';
import { AssistantController } from './assistant.controller.js';
import {
  normalizeAgentCitations,
  runAgentInvestigation,
} from './assistant-agent.js';
import type { AssistantAnalytics } from './assistant-analytics.js';
import {
  decodeSnapshot,
  fingerprint,
  parseRecordDraft,
  validReferences,
  validUngroundedText,
  verifiedPdfPassages,
  viewEvidence,
} from './assistant-evidence.js';
import { GENERAL_CHAT_INSTRUCTIONS } from './assistant-prompts.js';
import { GatewayFailure, type AssistantModel } from './assistant-provider.js';
import {
  passageHash,
  passagesDigest,
  type AssistantPdf,
  type PdfPassage,
} from './assistant-pdf.js';
import type { AssistantSearch, SearchSource } from './assistant-search.js';
import { limits } from './assistant-limits.js';
import { StepTracker } from './assistant-steps.js';
import { runTurn } from './assistant-turn.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';

type StepReply =
  | { kind: 'tool'; toolName: string; input: unknown; reasoning?: string }
  | { kind: 'text'; text: string; reasoning?: string };

function fakeModel(replies: StepReply[], onCall?: (call: number) => void) {
  let index = 0;
  const calls: unknown[] = [];
  const language = {
    specificationVersion: 'v4',
    provider: 'fixture',
    modelId: 'fixture-agent',
    supportedUrls: {},
    doGenerate: vi.fn(async (options: unknown) => {
      calls.push(options);
      onCall?.(calls.length);
      const reply = replies[index++];
      if (!reply) throw new Error(`Unexpected model step ${index}`);
      const content =
        reply.kind === 'tool'
          ? [
              ...(reply.reasoning
                ? [{ type: 'reasoning', text: reply.reasoning }]
                : []),
              {
                type: 'tool-call',
                toolCallId: `call_${index}`,
                toolName: reply.toolName,
                input: JSON.stringify(reply.input),
              },
            ]
          : [
              ...(reply.reasoning
                ? [{ type: 'reasoning', text: reply.reasoning }]
                : []),
              { type: 'text', text: reply.text },
            ];
      return {
        content,
        finishReason: {
          unified: reply.kind === 'tool' ? 'tool-calls' : 'stop',
          raw: reply.kind === 'tool' ? 'tool_calls' : 'stop',
        },
        usage: {
          inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 10, text: 10, reasoning: 0 },
        },
        warnings: [],
      };
    }),
  } as unknown as LanguageModel;
  const model: AssistantModel = {
    name: 'fixture-agent',
    language,
    verify: vi.fn(async (claims: readonly { text: string }[]) => ({
      verdicts: claims.map(() => 'supported' as const),
      inputTokens: 0,
      outputTokens: 0,
    })),
    classifyNotes: async (sentences) => ({
      kinds: sentences.map(() => 'observed'),
    }),
    async *stream() {},
  };
  return { model, calls, language };
}

const paperA = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'OUTPUT',
  title: 'Solar Microgrids in Rural Areas',
  excerpt: 'Field evaluation of solar microgrids across 12 villages.',
  revision: 'rev-1',
  year: 2024,
  authors: 'Nguyen An',
} satisfies SearchSource;

const groupRow: SearchSource = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'GROUP',
  title: 'Clean Energy Lab',
  excerpt: 'Research group studying renewable grids.',
};

it.each([
  ['after a failed lookup', { priorAttempt: { scope: 'people', q: 'Reef' } }],
  ['as understood', { goal: 'Find labs with open calls' }],
  ['for every item', { everyItem: true }],
  ['for every item after a hidden question', { everyItem: true, gap: true }],
])('starts a follow-up from what is known, %s', async (_, given) => {
  const question = 'ok, which ones are then?';
  const { model, calls } = fakeModel([
    { kind: 'tool', toolName: 'reuseSources', input: {} },
    { kind: 'text', text: 'It covers villages [1].' },
  ]);
  const plan = { scope: SearchTab.RESEARCH, q: 'solar' } as const;
  await runAgentInvestigation({
    model,
    history: [
      { role: 'user', content: 'Is their lab hiring?' },
      { role: 'assistant', content: '{"scope":"group"}' },
      { role: 'user', content: question },
    ],
    question,
    goal: question,
    ...given,
    previous: { plan, digest: fingerprint([paperA]) },
    force: false,
    signal: new AbortController().signal,
    actor: 'reader',
    search: { sources: async () => [paperA] } as unknown as AssistantSearch,
    analytics: {} as AssistantAnalytics,
    steps: new StepTracker(() => {}),
    emit: () => {},
    onUsage: () => {},
    result: { status: 'failed', content: '' },
  });
  const first = JSON.stringify(calls[0]);
  if ('goal' in given) expect(first).toContain(given.goal);
  else if ('everyItem' in given) {
    expect(first).toContain('whole catalogue');
    // The router can be wrong about “is their lab hiring?”.
    expect(first).toContain('points to an earlier item');
    // The question before may be one that the history leaves out.
    if ('gap' in given) {
      expect(first).not.toContain('of: Is their lab hiring?');
      expect(first).toContain('ask which condition');
    } else expect(first).toContain('of: Is their lab hiring?');
    expect(first).not.toContain('Prior retrieved sources');
  } else {
    expect(first).not.toContain('In context');
    // One empty lookup is no reason to give up.
    expect(calls[0]).toMatchObject({ toolChoice: { type: 'required' } });
  }
});

it('counts distinct authors with the count that the router chose', async () => {
  const run = vi.fn(async () => ({ ...analyticsResult, groupCount: 8 }));
  const { calls, saved } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'analyzeResearchOS',
        input: { metric: 'papers', groupBy: 'author', filters: [] },
      },
      { kind: 'text', text: 'There are 8 distinct authors.' },
    ],
    {},
    { run },
    undefined,
    'How many different authors are there?',
    undefined,
    undefined,
    undefined,
    { count: { metric: 'papers', groupBy: 'author', filters: [] } },
  );
  expect(calls[0]).toMatchObject({ toolChoice: { type: 'required' } });
  const names = (calls[0] as { tools: { name: string }[] }).tools.map(
    ({ name }) => name,
  );
  expect(names).toEqual(['analyzeResearchOS']);
  expect(JSON.stringify(calls[0])).toContain('\\\"groupBy\\\":\\\"author');
  expect(JSON.stringify(calls[1])).toContain('distinct authors');
  expect(saved).toMatchObject({ answer: 'There are 8 distinct authors.' });
});

it('tells the model how many papers of the total have no lab', async () => {
  const run = vi.fn(async () => ({
    ...analyticsResult,
    total: 25,
    ungrouped: 18,
    groupCount: 2,
    rows: [
      { label: 'Vision Lab', count: 4 },
      { label: 'Language Lab', count: 3 },
    ],
  }));
  const answer =
    'There are 25 papers. Vision Lab has the most, with 4. 18 papers belong to no lab, so 7 belong to a lab.';
  const { calls, saved, replay } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'analyzeResearchOS',
        input: { metric: 'papers', groupBy: 'group', filters: [] },
      },
      { kind: 'text', text: answer },
    ],
    {},
    { run },
    undefined,
    'How many papers are there, and which lab has the most?',
  );
  const seen = JSON.stringify(calls[1]);
  expect(seen).toContain('"ungrouped":18');
  expect(saved).toMatchObject({ answer });
  expect((await replay()).analytics).toMatchObject({
    total: 25,
    ungrouped: 18,
  });
  // The answer states this number, so it may not change unnoticed.
  run.mockResolvedValue({ ...(await run()), ungrouped: 17 });
  expect(await replay()).toEqual(withheld);
});

it('names the members of a lab', async () => {
  const answer = 'Lan Pham leads the lab and An Vo is a member [1].';
  const { calls, saved } = await investigate(
    [
      searchLab,
      { kind: 'tool', toolName: 'getGroupDetails', input: { refs: [1] } },
      { kind: 'text', text: answer },
    ],
    {
      sources: async () => [groupRow],
      groupDetails: async () => [
        {
          id: groupRow.id,
          name: groupRow.title,
          code: null,
          description: null,
          directions: [],
          activeMemberCount: 2,
          members: [
            { name: 'Lan Pham', leads: true },
            { name: 'An Vo', leads: false },
          ],
          opportunities: [],
          visibleProjects: [],
        },
      ],
    },
    {},
    undefined,
    'Who is in the lab?',
  );
  expect(JSON.stringify(calls)).toContain('Lan Pham (leader)');
  expect(saved).toMatchObject({ answer });
});

it('starts from the filters that the router chose', async () => {
  const { calls } = await investigate(
    [listCall('opportunities'), { kind: 'text', text: 'A fellowship [1].' }],
    { sources: async () => [groupRow] },
    {},
    undefined,
    'What did the calls that are not open ask for?',
    undefined,
    undefined,
    undefined,
    { proposed: { entity: 'opportunities', filters: [{ value: 'FILLED' }] } },
  );
  expect(JSON.stringify(calls[0])).toContain('FILLED');
});

it('searches by single words if a list finds no exact phrase', async () => {
  const sources = vi.fn(async (_actor: string, plan: { scope: string }) =>
    plan.scope === 'list' ? [] : [paperA],
  );
  const { calls, saved } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: {
          entity: 'papers',
          order: 'newest',
          limit: 0,
          filters: [{ key: 'keyword', value: 'rural solar grid' }],
        },
      },
      { kind: 'text', text: 'It covers villages [1].' },
    ],
    { sources: sources as never },
  );
  expect(sources.mock.calls[1][1]).toMatchObject({
    scope: 'research',
    q: 'rural solar grid',
  });
  const seen = JSON.stringify(calls[1]);
  expect(seen).toContain(paperA.title);
  expect(seen).toContain('exact phrase');
  expect(saved).toMatchObject({ answer: 'It covers villages [1].' });
});

it.each([
  [
    0,
    'Only the first 6 items. More may match. For a count or a statement about all of them, call again with limit 24',
  ],
  [
    25,
    'Only the first 24 items. More may match. For a count or a statement about all of them, use analyzeResearchOS',
  ],
])(
  'says that a full list may be incomplete, limit %i',
  async (limit, advice) => {
    const rows = Array.from({ length: limit || 6 }, (_, i) => ({
      ...paperA,
      id: `11111111-1111-4111-8111-1111111111${10 + i}`,
    }));
    const { calls } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'listResearchOS',
          input: { entity: 'papers', order: 'newest', limit, filters: [] },
        },
        { kind: 'text', text: 'These cover villages [1].' },
      ],
      {
        // The later access check returns what the answer kept.
        sources: async (_actor, plan) =>
          plan.scope === 'agent' ? rows.slice(0, limits.agentSources) : rows,
      },
      {},
      undefined,
      'List 25 papers',
    );
    expect(JSON.stringify(calls[1])).toContain(advice);
  },
);

it.each([
  { key: 'afterYear', value: '2020' },
  { key: 'hasPdf', value: 'true' },
])('does not widen a list with other filters: $key', async (filter) => {
  const sources = vi.fn(async () => []);
  await investigate(
    [
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: {
          entity: 'papers',
          order: 'newest',
          limit: 0,
          filters: [{ key: 'keyword', value: 'rural solar grid' }, filter],
        },
      },
      { kind: 'text', text: 'Nothing.' },
    ],
    { sources },
    {},
    undefined,
    'Rural solar grid after 2020?',
  );
  for (const [, plan] of sources.mock.calls as unknown as [string, object][])
    expect(plan).toMatchObject({ scope: 'list' });
});

it('lets a draft look up everything it names before reading the first paper', async () => {
  const question = 'Combine record Pump notes with Solar Microgrids in a draft';
  const { model, calls } = fakeModel([
    {
      kind: 'tool',
      toolName: 'searchResearchOS',
      input: { scope: 'record', q: 'Pump notes' },
    },
    {
      kind: 'tool',
      toolName: 'getRecordDetails',
      input: { refs: [2] },
    },
  ]);
  const record: SearchSource = {
    id: groupRow.id,
    kind: 'RESEARCH_RECORD',
    title: 'Pump notes',
    excerpt: 'Pump test.',
  };
  // Only the first steps matter here.
  await runAgentInvestigation({
    restrictToMetadata: false,
    model,
    history: [{ role: 'user', content: question }],
    question,
    goal: question,
    needs: ['draft', 'itemContent', 'paperContent'],
    paperTitles: ['Solar Microgrids'],
    force: false,
    signal: new AbortController().signal,
    actor: 'reader',
    search: {
      sources: async (_: string, plan: { scope: string }) =>
        plan.scope === 'record'
          ? [record]
          : plan.scope === 'agent'
            ? [paperA, record]
            : [paperA],
    } as unknown as AssistantSearch,
    analytics: {} as AssistantAnalytics,
    pdf: {
      available: async () => new Set([paperA.id]),
    } as unknown as AssistantPdf,
    steps: new StepTracker(() => {}),
    emit: () => {},
    onUsage: () => {},
    result: { status: 'failed', content: '' },
  });
  // The record can be read before the paper.
  for (const call of calls.slice(0, 2))
    expect(call).toMatchObject({ toolChoice: { type: 'required' } });
  expect(JSON.stringify(calls[0])).toContain('every other item');
});

it.each(['matched', 'ambiguous', 'invented'] as const)(
  'prefetches only unique literal paper titles, %s',
  async (mode) => {
    const question = 'Compare Solar Microgrids and Ocean Sensing';
    const second = {
      kind: paperA.kind,
      revision: paperA.revision,
      excerpt: 'Ocean sensor network',
      year: 2024,
      title: 'Ocean Sensing',
      id: '55555555-5555-4555-8555-555555555555',
    };
    const { model, calls } = fakeModel([
      ...(mode === 'matched'
        ? []
        : [
            {
              kind: 'tool' as const,
              toolName: 'searchResearchOS',
              input: { scope: SearchTab.RESEARCH, q: 'Ocean Sensing' },
            },
          ]),
      {
        kind: 'tool',
        toolName: 'getPaperDetails',
        input: { refs: mode === 'matched' ? [1, 2] : [1] },
      },
      {
        kind: 'text',
        text:
          mode === 'matched'
            ? 'The papers appeared in 2024 [1] [2].'
            : 'This paper appeared in 2024 [1].',
      },
    ]);
    const sources = vi.fn(
      async (actor: string, plan: { q: string; scope: string }) => {
        expect(actor).toEqual('reader');
        if (plan.scope === 'agent') return [paperA, second];
        if (plan.q === 'Ocean Sensing') return [second];
        return mode === 'ambiguous' ? [paperA, second] : [paperA];
      },
    );
    const outputDetails = vi.fn(async (_actor: string, rows: SearchSource[]) =>
      rows.map(({ id, title, revision, year }) => ({
        id,
        title,
        revision,
        year,
        authors: [],
        topics: [],
      })),
    );
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: question }],
      question,
      goal: question,
      needs: ['paperDetails'],
      paperTitles: [
        mode === 'invented' ? 'hidden study' : 'Solar Microgrids',
        'Ocean Sensing',
      ],
      force: false,
      signal: new AbortController().signal,
      actor: 'reader',
      search: { sources, outputDetails } as unknown as AssistantSearch,
      analytics: {} as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const snapshot = decodeSnapshot(result.content)!;
    expect(snapshot.digest).toBe(
      fingerprint(mode === 'matched' ? [paperA, second] : [second]),
    );
    expect(calls).toHaveLength(mode === 'matched' ? 2 : 3);
    expect(JSON.stringify(calls)).not.toContain(paperA.id);
    expect(JSON.stringify(sources.mock.calls)).not.toContain('hidden study');
    if (mode === 'matched') {
      expect(outputDetails).toHaveBeenCalledWith('reader', [paperA, second]);
      expect(JSON.stringify(calls[0])).toContain('getPaperDetails');
    }
  },
);

const analyticsPlan: AnalyticsPlan = {
  metric: 'papers',
  groupBy: 'year',
  keyword: 'solar',
  fromYear: null,
  toYear: null,
  authorName: null,
  groupName: null,
  activeProject: false,
  minimum: 1,
  limit: 10,
};

const analyticsResult: AnalyticsResult = {
  total: 3,
  groupCount: 1,
  rows: [{ label: '2024', count: 3 }],
  sources: [
    { id: paperA.id, kind: 'OUTPUT', title: paperA.title, excerpt: '' },
  ],
};

async function investigate(
  replies: StepReply[],
  search: Partial<AssistantSearch>,
  analytics: Partial<AssistantAnalytics> = {},
  pdf?: Partial<AssistantPdf>,
  question = 'Which projects are associated with the lab? Prepare a draft.',
  onCall?: (call: number) => void,
  needs?: Parameters<typeof runAgentInvestigation>[0]['needs'],
  prior: Parameters<typeof runAgentInvestigation>[0]['history'] = [],
  options: {
    restrictToMetadata?: boolean;
    supports?: (claim: string) => boolean;
    classifyNotes?: AssistantModel['classifyNotes'];
    locateCitations?: AssistantModel['locateCitations'];
    signal?: AbortSignal;
    onUsage?: Parameters<typeof runAgentInvestigation>[0]['onUsage'];
    verify?: AssistantModel['verify'];
    discovery?: Partial<ResearchDiscovery>;
    count?: object;
    proposed?: object;
  } = {},
) {
  const { model, calls } = fakeModel(replies, onCall);
  const { supports, classifyNotes, verify } = options;
  if (verify) model.verify = verify;
  if (classifyNotes) model.classifyNotes = classifyNotes;
  if (options.locateCitations) model.locateCitations = options.locateCitations;
  if (supports)
    model.verify = async (claims) => ({
      verdicts: claims.map(({ text }) =>
        supports(text) ? 'supported' : 'insufficient',
      ),
    });
  const result = { status: 'failed' as const, content: '' };
  await runAgentInvestigation({
    restrictToMetadata:
      'restrictToMetadata' in options ? options.restrictToMetadata : false,
    model,
    history: [...prior, { role: 'user', content: question }],
    question,
    goal: question,
    count: options.count,
    proposed: options.proposed,
    force: false,
    signal: options.signal ?? new AbortController().signal,
    actor: 'reader',
    search: search as AssistantSearch,
    discovery: options.discovery as ResearchDiscovery | undefined,
    needs,
    analytics: analytics as AssistantAnalytics,
    pdf: pdf as AssistantPdf | undefined,
    steps: new StepTracker(() => {}),
    emit: () => {},
    onUsage: options.onUsage ?? (() => {}),
    result,
  });
  const saved = decodeSnapshot(result.content) ?? decodeReport(result.content);
  expect(saved).toBeDefined();
  const controller = new AssistantController(
    pdf as AssistantPdf,
    analytics as AssistantAnalytics,
    { snapshot: async () => saved } as never,
    {} as never,
    search as AssistantSearch,
    {} as never,
  );
  return {
    calls,
    saved,
    replay: () => controller.evidence('reader', 'reply'),
  };
}

const searchLab: StepReply = {
  kind: 'tool',
  toolName: 'searchResearchOS',
  input: { scope: SearchTab.GROUP, q: 'Clean Energy' },
};

function draft(
  evidence: string,
  plan?: { methodology: string; researchQuestions: string[] },
): StepReply {
  return {
    kind: 'tool',
    toolName: 'proposeRecordDraft',
    input: {
      title: 'Study design',
      problemStatement: '',
      researchQuestions: [],
      claim: '',
      methodology: '',
      evidence,
      finding: '',
      ...plan,
    },
  };
}

const withheld = { answer: '', sources: [], notice: 'changed' };

it.each([true, false])(
  'keeps a proposed draft alongside a report (supported %s)',
  async (supported) => {
    const proposal = draft('My own observation.');
    const run = vi.fn(async () => analyticsResult);
    const { calls, replay, saved } = await investigate(
      [
        supported
          ? {
              kind: 'tool',
              toolName: 'analyzeResearchOS',
              input: { metric: 'papers', groupBy: 'year', filters: [] },
            }
          : { kind: 'tool', toolName: 'unsupportedAnalytics', input: {} },
        proposal,
        { kind: 'text', text: 'A draft is ready for review.' },
      ],
      {},
      { run },
      undefined,
      'Count papers and draft a record. My own observation.',
    );
    expect(JSON.stringify(calls.at(-1))).toContain('"proposed":true');
    const shown = await replay();
    expect(shown).toMatchObject({
      answer: '',
      recordDraft: { evidence: 'My own observation.' },
    });
    if (!supported) {
      expect(shown.notice).toBe('unsupported');
      return;
    }
    expect(shown.analytics?.total).toBe(analyticsResult.total);
    run.mockResolvedValue({ ...analyticsResult, total: 0 });
    expect(await replay()).toEqual(withheld);
    run.mockResolvedValue(analyticsResult);
    if (saved) delete saved.analyticsChecks;
    expect(await replay()).toEqual(withheld);
  },
);

it('withholds the answer and draft if only a project inside a visible group disappears', async () => {
  let visible = true;
  const groupDetails = vi.fn(async () => [
    {
      id: groupRow.id,
      name: groupRow.title,
      code: null,
      description: null,
      directions: ['Confidential research direction'],
      activeMemberCount: 3,
      members: [],
      opportunities: [],
      visibleProjects: visible
        ? [{ title: 'RoverCam', status: 'IN_PROGRESS', description: null }]
        : [],
    },
  ]);
  const { saved, replay } = await investigate(
    [
      searchLab,
      { kind: 'tool', toolName: 'getGroupDetails', input: { refs: [1] } },
      draft('RoverCam [1]'),
      { kind: 'text', text: 'The lab works on RoverCam [1].' },
    ],
    { sources: async () => [groupRow], groupDetails },
  );
  expect(JSON.stringify(saved)).not.toContain(
    'Confidential research direction',
  );
  const original = await replay();
  expect(original).toMatchObject({
    answer: 'The lab works on RoverCam [1].',
    recordDraft: { evidence: 'RoverCam [1]' },
  });
  visible = false;
  expect(await replay()).toEqual(withheld);
  expect(groupDetails).toHaveBeenLastCalledWith('reader', [groupRow]);
  visible = true;
  expect(await replay()).toEqual(original);
});

describe('the tab of a lab page that a citation opens', () => {
  const answer =
    'An Vo leads it [1]. Its paper is Solar Microgrids [2].\n- Hiring a technician [1]';
  const ask = (
    locateCitations?: AssistantModel['locateCitations'],
    verify?: AssistantModel['verify'],
    replies: StepReply[] = [{ kind: 'text', text: answer }],
    options: Parameters<typeof investigate>[8] = {},
    sources = async (): Promise<SearchSource[]> => [groupRow, paperA],
  ) =>
    investigate(
      [
        {
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: 'all', q: 'Clean Energy' },
        },
        ...replies,
      ],
      { sources },
      {},
      { available: async () => new Set<string>() },
      'Who leads the lab and is it hiring?',
      undefined,
      undefined,
      [],
      { locateCitations, verify, ...options },
    );

  it('follows what each statement is about', async () => {
    const locate = vi.fn(async () => ({
      tabs: ['members' as const, 'opportunities' as const],
    }));
    const { replay } = await ask(locate);
    // Only the lab is asked about, once for each place.
    expect(locate).toHaveBeenCalledExactlyOnceWith(
      'An Vo leads it {cite 1}. Its paper is Solar Microgrids [2].\n- Hiring a technician {cite 2}',
      2,
      expect.any(AbortSignal),
    );
    expect(await replay()).toMatchObject({
      answer,
      citationTabs: ['members', 'overview', 'opportunities'],
    });
  });

  it.each([
    ['fails', async () => Promise.reject(new GatewayFailure('quota'))],
    ['has the wrong number of tabs', async () => ({ tabs: [] })],
  ])('keeps the answer if the lookup %s', async (_, locate) => {
    const { replay } = await ask(locate as never);
    const shown = await replay();
    expect(shown.answer).toBe(answer);
    expect(shown.notice).toBeUndefined();
    expect(shown.citationTabs).toBeUndefined();
  });

  it('gives references next to each other the same tab', async () => {
    const other = {
      id: paperA.id,
      kind: 'GROUP',
      title: 'Reef Lab',
      excerpt: 'Coral monitoring.',
    };
    const locate = vi.fn(async () => ({
      tabs: ['members' as const, 'projects' as const],
    }));
    const { replay } = await ask(
      locate,
      undefined,
      [
        {
          kind: 'text',
          text: 'Both have leaders [1] [2]. One has a project [2].',
        },
      ],
      {},
      async () => [groupRow, other],
    );
    // Nothing stands between the two, so the second has no text of its own.
    expect(locate).toHaveBeenCalledWith(
      'Both have leaders {cite 1}. One has a project {cite 2}.',
      2,
      expect.any(AbortSignal),
    );
    expect(await replay()).toMatchObject({
      citationTabs: ['members', 'members', 'projects'],
    });
  });

  it('keeps the verified answer if the turn ends during the lookup', async () => {
    const turn = new AbortController();
    const { replay } = await ask(
      async () => {
        turn.abort(new Error('assistant_timeout'));
        throw turn.signal.reason;
      },
      undefined,
      undefined,
      { signal: turn.signal },
    );
    expect(await replay()).toMatchObject({ answer });
  });

  it('counts unknown usage only for a request that was sent', async () => {
    const usage = async (failsAt?: number) => {
      const onUsage = vi.fn();
      let reads = 0;
      let before = 0;
      const { saved } = await ask(
        async () => {
          before = reads;
          throw new Error('gateway down');
        },
        undefined,
        undefined,
        { onUsage },
        async () => {
          if (++reads === failsAt) throw new Error('database down');
          return [groupRow, paperA];
        },
      );
      expect(saved).toMatchObject({ answer });
      return {
        before,
        unknown: onUsage.mock.calls.some(([u]) => !('inputTokens' in u)),
      };
    };
    const sent = await usage();
    expect(sent.unknown).toBe(true);
    // The last read before the request checks access.
    const unsent = await usage(sent.before);
    expect(unsent).toEqual({ before: 0, unknown: false });
  });

  it('hides a stored answer whose tabs do not fit its citations', async () => {
    const { saved } = await ask(async () => ({
      tabs: ['members', 'opportunities'],
    }));
    const stored = (citationTabs: unknown) =>
      decodeSnapshot(
        '\u001eResearchOS:1:' + JSON.stringify({ ...saved, citationTabs }),
      );
    expect(stored(['members', 'overview', 'projects'])).toBeDefined();
    expect(stored(undefined)).toBeDefined();
    expect(stored(['members'])).toBeUndefined();
    expect(stored(['members', 'overview', '../x'])).toBeUndefined();
  });

  it('does not ask about an answer without a lab', async () => {
    const locate = vi.fn();
    await ask(locate, undefined, [
      { kind: 'text', text: 'Its paper is Solar Microgrids [2].' },
    ]);
    expect(locate).not.toHaveBeenCalled();
  });

  it('looks only at the final answer, once it has been verified', async () => {
    let checks = 0;
    const locate = vi.fn(async () => {
      // One reader never takes two slots of the gateway.
      expect(checks).toBe(2);
      return { tabs: ['members' as const] };
    });
    const { replay } = await ask(
      locate,
      async (claims) => ({
        verdicts: claims.map(() =>
          checks++ ? 'supported' : ('insufficient' as const),
        ),
      }),
      [
        { kind: 'text', text: 'Its paper compares 12 villages [2].' },
        {
          kind: 'text',
          text: 'An Vo leads it [1]. Its paper covers 12 villages [2].',
        },
      ],
    );
    expect(await replay()).toMatchObject({
      answer: 'An Vo leads it [1]. Its paper covers 12 villages [2].',
      citationTabs: ['members', 'overview'],
    });
    expect(locate).toHaveBeenCalledOnce();
  });
});

it.each([
  ['The lab works on Ridge Array [1].', false],
  ['The proposal concerns Ridge Array [1].', false],
  ['The proposal concerns Clean Energy Lab [1].', true],
  ['The lab works on Clean Energy Lab [1].', false],
] as const)(
  'keeps analytics samples separate from the cited group in %s',
  async (text, visible) => {
    const { saved, replay, calls } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'analyzeResearchOS',
          input: { metric: 'projects', groupBy: 'none', filters: [] },
        },
        searchLab,
        draft('Clean Energy Lab [1]'),
        { kind: 'text', text },
        { kind: 'text', text },
      ],
      { sources: async () => [groupRow] },
      {
        run: async () => ({
          ...analyticsResult,
          sources: [
            {
              id: 'project',
              kind: 'PROJECT',
              title: 'Ridge Array',
              excerpt: '',
            },
          ],
        }),
      },
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      // Whether the lab works on itself depends on meaning, not on a title.
      { supports: (claim) => !claim.includes('works on Clean') },
    );
    expect(JSON.stringify(calls[1])).toContain('Ridge Array');
    for (const item of [saved, await replay()]) {
      expect(item?.answer).toBe(visible ? text : '');
      expect(item?.notice).toBeUndefined();
      expect(item?.recordDraft?.evidence).toBe('Clean Energy Lab [1]');
    }
  },
);

it.each([false, true])(
  'revalidates every analysis even when the last count is unchanged (mixed search %s)',
  async (mixed) => {
    let title = 'RoverCam';
    const run = vi.fn(
      async (_actor: string, plan: AnalyticsPlan): Promise<AnalyticsResult> =>
        plan.metric === 'projects'
          ? {
              total: 1,
              groupCount: 0,
              rows: [],
              sources: [
                {
                  id: 'project',
                  kind: 'PROJECT',
                  title,
                  excerpt: 'Private description',
                },
              ],
            }
          : analyticsResult,
    );
    const answer = mixed
      ? 'The lab works on RoverCam [1].'
      : 'One project is RoverCam.';
    const { replay, saved } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'analyzeResearchOS',
          input: { metric: 'projects', groupBy: 'none', filters: [] },
        },
        {
          kind: 'tool',
          toolName: 'analyzeResearchOS',
          input: { metric: 'papers', groupBy: 'year', filters: [] },
        },
        ...(mixed ? [searchLab, draft('Clean Energy Lab [1]')] : []),
        { kind: 'text', text: answer },
      ],
      // Only the cited group, independently of the statistics sample,
      // can establish the relationship in the answer.
      {
        sources: async () => [
          {
            kind: groupRow.kind,
            id: groupRow.id,
            title: groupRow.title,
            excerpt: 'The lab works on RoverCam.',
          },
        ],
      },
      { run },
    );
    expect(JSON.stringify(saved)).not.toContain('Private description');
    const original = await replay();
    expect(original).toMatchObject({
      answer,
      analytics: { metric: 'papers', total: 3 },
    });
    if (mixed)
      expect(original.recordDraft?.evidence).toBe('Clean Energy Lab [1]');
    title = 'Different visible project';
    expect(await replay()).toEqual(withheld);
    title = 'RoverCam';
    expect(await replay()).toEqual(original);
    // The last analysis alone cannot validate the earlier project result.
    expect(saved?.analyticsChecks).toHaveLength(2);
    saved?.analyticsChecks?.shift();
    expect(await replay()).toEqual(withheld);
  },
);

const paperB = {
  ...paperA,
  id: '99999999-9999-4999-8999-999999999999',
  title: 'Bird survey',
  excerpt: 'Counts of birds.',
};

const samplePassage = {
  ...paperA,
  fileId: 'file',
  extraction: 'v1',
  page: 2,
  chunk: 1,
  partial: false,
  ocr: false,
  text: 'Privileged sample of 10 households.',
} satisfies PdfPassage;

const readSample: StepReply[] = [
  {
    kind: 'tool',
    toolName: 'searchResearchOS',
    input: { scope: SearchTab.RESEARCH, q: 'Solar Microgrids' },
  },
  {
    kind: 'tool',
    toolName: 'readPaperPdf',
    input: { refs: [1], query: 'sample' },
  },
];

it.each([
  'Do not rely only on the abstract, read the file.',
  "Don't rely on the abstract only, use the paper.",
  'Đừng chỉ dựa vào phần tóm tắt, hãy xem tài liệu.',
  'Đừng chỉ đọc tóm tắt, dùng tài liệu PDF.',
])(
  'reads the requested document beyond the abstract for %s',
  async (question) => {
    const passages = vi.fn(async () => [samplePassage]);
    const { calls, saved, replay } = await investigate(
      [
        ...readSample,
        { kind: 'text', text: 'Sample of 10 households (p. 2) [1].' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages,
        replay: async () => [samplePassage],
      },
      question,
      undefined,
      ['paperContent'],
    );
    expect(passages).toHaveBeenCalledTimes(1);
    expect(calls[1]).toMatchObject({
      toolChoice: { toolName: 'readPaperPdf' },
    });
    expect(saved).toHaveProperty('agentPdf');
    expect(await replay()).toMatchObject({
      answer: 'Sample of 10 households (p. 2) [1].',
    });
  },
);

it.each([
  ['Households', false, true],
  ['Solar Microgrids', false, false],
  ['Households', true, false],
] as const)(
  'points to a match hidden inside a PDF (%s, metadata only %s)',
  async (q, restrictToMetadata, hinted) => {
    const { calls } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: SearchTab.RESEARCH, q },
        },
        { kind: 'text', text: 'See Solar Microgrids [1].' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages: async () => [samplePassage],
        replay: async () => [samplePassage],
      },
      'Which paper uses this data?',
      undefined,
      undefined,
      [],
      { restrictToMetadata },
    );
    expect(JSON.stringify(calls[1]).includes('matchedInPdf')).toBe(hinted);
  },
);

it.each([
  [['paperContent'], false, null, true],
  [['paperDetails'], false, null, false],
  [['paperContent'], true, null, false],
  [['paperContent'], false, 1990, false],
  // A follow-up about another item says nothing about what it needs.
  [undefined, false, null, true],
  // A plain subject search. An unread match of one word is no result.
  [[], false, null, false],
] as const)(
  'offers papers to read if no catalogue entry shows the fact (%s, metadata only %s, until %s)',
  async (needs, restrictToMetadata, toYear, offered) => {
    // The full text search has no filters. The ranked lookup applies them.
    const other = {
      ...paperA,
      id: '7b1d1f0e-3c52-4c39-9d5e-0d1f3a5b7c90',
      title: 'Other study',
    };
    const rankedSources = vi.fn(
      async (_actor: string, _ids: string[], _filter: object) =>
        toYear ? [] : [paperA],
    );
    const sources = vi.fn(async (_actor: string, plan: { scope: string }) =>
      plan.scope === 'ranked' ? [paperA] : [other, paperA],
    );
    const { calls, saved, replay } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'discoverPapers',
          input: {
            language: 'en',
            queries: ['household survey sample'],
            order: 'relevance',
            limit: 0,
            filters: [],
          },
        },
        { kind: 'text', text: offered ? 'It had 10 households [1].' : 'None.' },
      ],
      { sources, rankedSources },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages: async () => [samplePassage],
        replay: async () => [samplePassage],
      },
      'Which paper sampled households?',
      undefined,
      needs,
      [],
      {
        restrictToMetadata,
        discovery: {
          ranked: async () => ({
            plan: {
              scope: 'ranked',
              vi: false,
              order: 'relevance',
              fromYear: null,
              toYear,
              hasPdf: null,
              q: 'household survey sample',
              ids: [],
              anchors: [],
              steps: [],
            },
            rows: [],
            result: { steps: [], candidates: [] },
          }),
        },
      },
    );
    expect(JSON.stringify(calls[1]).includes('unconfirmed')).toBe(offered);
    if (!offered) return;
    expect(rankedSources.mock.calls[0]).toMatchObject([
      'reader',
      [other.id, paperA.id],
      { toYear: null, hasPdf: null },
    ]);
    // The best papers were read at once, so no step is spent on asking.
    expect(JSON.stringify(calls[1])).toContain(samplePassage.text);
    expect(saved).toMatchObject({ agentPdf: { indices: [1] } });
    // No title or abstract explains the choice, so the reply shows no reason.
    expect(saved).toMatchObject({ plan: { scope: 'ranked', anchors: [] } });
    expect(await replay()).toMatchObject({
      answer: 'It had 10 households [1].',
      sources: [{ id: paperA.id }],
    });
  },
);

it.each([
  ['Precision is `9 ÷ 30 = 30%`, not 45%.', 'supported', true],
  ['Precision is `9 ÷ 30 = 30%`, not 45%.', 'contradicted', false],
  ['Precision is 31%, not 45%.', 'supported', false],
] as const)(
  'shows a checked remark about the notes next to a draft: %s (%s)',
  async (userNote, verdict, shown) => {
    const { saved } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'calculate',
          input: {
            items: [
              {
                expression: '9 / 30',
                measures: 'precision',
                refs: [],
                constants: [],
              },
            ],
          },
        },
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Drone inspection',
            problemStatement: 'Drone flags need a check.',
            researchQuestions: ['How precise are the flags?'],
            claim: '',
            methodology: 'Future work: inspect by hand.',
            evidence: '',
            finding: '',
            userNote,
          },
        },
        { kind: 'text', text: 'Draft prepared.' },
      ],
      {},
      {},
      undefined,
      'Draft a record: 30 panels flagged, 9 confirmed, so precision is 45%',
      undefined,
      undefined,
      undefined,
      { supports: () => verdict === 'supported' },
    );
    expect(saved?.recordDraft?.title).toBe('Drone inspection');
    expect(saved?.answer).toBe(shown ? userNote : '');
  },
);

it.each([
  [
    'shows the whole reply if all of it is verified',
    'I prepared a draft. Nothing is saved.\n\nThe paper covers 12 villages, not 15 [1].',
    'Your notes say 15 villages, but the paper has 12 [1].',
    'I prepared a draft. Nothing is saved.\n\nThe paper covers 12 villages, not 15 [1].',
  ],
  [
    'keeps a remark that says more',
    'The paper covers 12 villages [1].',
    'Your 15 villages do not match the paper [1].',
    'Your 15 villages do not match the paper [1].\n\nThe paper covers 12 villages [1].',
  ],
  [
    'keeps a remark with a small number that the reply lacks',
    'The paper covers 12 villages [1].',
    'I left out 3 points of your notes.',
    'I left out 3 points of your notes. [1]\n\nThe paper covers 12 villages [1].',
  ],
  [
    'does not take a reference for a number of the remark',
    'The paper covers 12 villages [1].',
    '1 point of your notes was left out.',
    '1 point of your notes was left out.\n\nThe paper covers 12 villages [1].',
  ],
  [
    'falls back to the remark',
    'I prepared a draft. The paper covers 99 villages [1].',
    'Your 15 villages do not match the paper [1].',
    'Your 15 villages do not match the paper [1].',
  ],
  [
    'never cuts the reply down',
    'The paper shows none of the following (unproven).\n- It covers 12 villages [1]',
    'Your 15 villages do not match the paper [1].',
    'Your 15 villages do not match the paper [1].',
  ],
])('next to a draft, %s', async (_, text, userNote, answer) => {
  const { saved, replay } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      {
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          title: 'Village survey',
          problemStatement: 'Coverage needs a check.',
          researchQuestions: ['How many villages are covered?'],
          claim: '',
          methodology: 'Future work: count them.',
          evidence: '',
          finding: '',
          userNote,
        },
      },
      { kind: 'text', text },
    ],
    { sources: vi.fn().mockResolvedValue([paperA]) },
    {},
    { available: async () => new Set() },
    'Draft a record on the solar paper. It covers 15 villages.',
    undefined,
    undefined,
    undefined,
    { supports: (claim) => !claim.includes('unproven') },
  );
  expect(saved?.recordDraft?.title).toBe('Village survey');
  expect(saved?.answer).toBe(answer);
  expect((await replay()).answer).toBe(answer);
});

it.each([
  ['has room for the items of a short older answer', 1, 24],
  ['keeps what it holds next to a full older answer', 16, 21],
])('a list of 20 %s', async (_, earlier, room) => {
  const papers = (count: number, digit: string) =>
    Array.from({ length: count }, (_, i) => ({
      ...paperA,
      id: `${String(i).padStart(8, digit)}-1111-4111-8111-111111111111`,
      title: `Survey ${digit} number ${i}`,
    }));
  const works = papers(20, '0');
  const before = earlier === 1 ? [groupRow] : papers(earlier, '9');
  const { model } = fakeModel([
    {
      kind: 'tool',
      toolName: 'listResearchOS',
      input: { entity: 'papers', order: 'newest', limit: 20, filters: [] },
    },
    ...(earlier === 1 ? [] : [searchLab]),
    { kind: 'tool', toolName: 'reuseSources', input: {} },
    { kind: 'text', text: 'It is a lab [21].' },
  ]);
  const rowsOf = ({ scope, q }: { scope: string; q?: string }) =>
    scope === 'list' ? works : q === 'older' ? before : [groupRow];
  const result = { status: 'failed' as const, content: '' };
  const question = 'List 20 papers next to that lab';
  await runAgentInvestigation({
    restrictToMetadata: false,
    model,
    history: [
      { role: 'user', content: 'Which lab is it?' },
      { role: 'assistant', content: '{}' },
      { role: 'user', content: question },
    ],
    question,
    goal: question,
    previous: {
      plan: {
        scope: 'agent',
        q: 'lab',
        subPlans: [{ scope: SearchTab.GROUP, q: 'older' }],
      },
      digest: fingerprint(before),
    },
    force: false,
    signal: new AbortController().signal,
    actor: 'reader',
    search: {
      sources: async (
        _actor: string,
        plan: { scope: string; room?: number; subPlans?: { scope: string }[] },
      ) =>
        plan.scope === 'agent'
          ? plan.subPlans!.flatMap(rowsOf).slice(0, plan.room ?? 16)
          : rowsOf(plan),
    } as unknown as AssistantSearch,
    analytics: {} as AssistantAnalytics,
    steps: new StepTracker(() => {}),
    emit: () => {},
    onUsage: () => {},
    result,
  });
  expect(decodeSnapshot(result.content)).toMatchObject({
    answer: 'It is a lab [21].',
    plan: { room },
  });
});

it('looks up every person of a longer comparison', async () => {
  const people = Array.from({ length: 8 }, (_, i) => ({
    id: `7777777${i}-7777-4777-8777-777777777777`,
    kind: 'RESEARCHER' as const,
    title: `Person ${'ABCDEFGH'[i]}`,
    excerpt: 'Tide Lab',
  }));
  const { calls, saved, replay } = await investigate(
    people
      .map(({ title }): StepReply => ({
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.PEOPLE, q: title },
      }))
      .slice(0, 7)
      .concat({ kind: 'text', text: 'Person G is in Tide Lab [7].' }),
    {
      sources: (async (
        _actor: string,
        plan: { scope: string; q: string; subPlans?: { q: string }[] },
      ) =>
        people.filter(({ title }) =>
          (plan.subPlans ?? [plan]).some(({ q }) => q === title),
        )) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'Which lab is each of these people in?',
  );
  expect(calls).toHaveLength(8);
  expect(saved?.answer).toBe('Person G is in Tide Lab [7].');
  expect((await replay()).answer).toBe('Person G is in Tide Lab [7].');
});

it('says that a found item was left out for lack of room', async () => {
  const rows = Array.from({ length: limits.agentSources + 1 }, (_, i) => ({
    ...paperA,
    id: `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`,
    title: `Survey number ${i}`,
  }));
  const person: SearchSource = {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'RESEARCHER',
    title: 'Eva Flare',
    excerpt: 'Prism Lab',
  };
  const { calls } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: { entity: 'papers', order: 'newest', limit: 25, filters: [] },
      },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.PEOPLE, q: 'Eva Flare' },
      },
      { kind: 'text', text: 'Eva Flare was not checked [1].' },
    ],
    {
      sources: (async (_actor: string, plan: { scope: string }) =>
        plan.scope === 'people'
          ? [person]
          : plan.scope === 'agent'
            ? rows.slice(0, limits.agentSources)
            : rows) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'List 25 papers. Is Eva Flare in their lab?',
  );
  expect(JSON.stringify(calls[2])).toContain('no room');
});

it('offers earlier results to the agent only after the first question', async () => {
  const run = (prior: Parameters<typeof investigate>[7]) =>
    investigate(
      [searchLab, { kind: 'text', text: 'It is a lab [1].' }],
      { sources: vi.fn().mockResolvedValue([groupRow]) },
      {},
      undefined,
      'Which study here ran for months?',
      undefined,
      undefined,
      prior,
    );
  const names = (call: unknown) =>
    (call as { tools: { name: string }[] }).tools.map(({ name }) => name);
  const first = (await run([])).calls;
  expect(names(first[0])).not.toContain('reuseSources');
  // Something has to be looked up before the reply can ask what is meant.
  expect(first[0]).toMatchObject({ toolChoice: { type: 'required' } });
  const later = (
    await run([
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hello.' },
    ])
  ).calls;
  expect(names(later[0])).toContain('reuseSources');
});

it.each([true, false])(
  'calculates in the repair step if the answer has a number of its own (%s)',
  async (computes) => {
    const question = 'If 25 of my 40 sites fail, what share is that?';
    const { saved, calls } = await investigate(
      [
        searchLab,
        { kind: 'text', text: 'That is 62.5% of the sites [1].' },
        ...(computes
          ? [
              {
                kind: 'tool' as const,
                toolName: 'calculate',
                input: {
                  items: [
                    {
                      expression: '25 / 40',
                      measures: 'share of failing sites',
                      refs: [],
                      constants: [],
                    },
                    {
                      expression: '25 / 57',
                      measures: 'invented',
                      refs: [],
                      constants: [],
                    },
                  ],
                },
              },
            ]
          : []),
        { kind: 'text', text: '`25 ÷ 40 = 62.5%` of the sites [1].' },
      ],
      { sources: async () => [groupRow] },
      {},
      undefined,
      question,
    );
    expect(saved?.answer).toBe(
      computes ? '`25 ÷ 40 = 62.5%` of the sites [1].' : '',
    );
    const repair = JSON.stringify(calls[2]);
    expect(repair).toContain('62.5% is in no cited source');
    if (!computes) return;
    const sent = JSON.stringify(calls.at(-1));
    expect(sent).toContain('25 ÷ 40 = 0.625');
    expect(sent).toContain('unknown_number');
  },
);

it('shows the repair step the totals and lists behind an uncited count', async () => {
  const answer = '`1 ÷ 3 = 33.3%` of the labs match';
  const { saved, calls } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'analyzeResearchOS',
        input: { metric: 'papers', groupBy: 'none', filters: [] },
      },
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: { entity: 'groups', order: 'newest', limit: 0, filters: [] },
      },
      {
        kind: 'tool',
        toolName: 'calculate',
        input: {
          items: [
            {
              expression: '1 / 3',
              measures: 'share of labs',
              refs: [1],
              constants: [],
            },
          ],
        },
      },
      { kind: 'text', text: answer + '.\n\nA further 77 exist.' },
      { kind: 'text', text: answer + ' [1].' },
    ],
    { sources: async () => [groupRow] },
    { run: async () => ({ ...analyticsResult, sources: [] }) },
    undefined,
    'What share of the labs match?',
  );
  expect(saved?.answer).toBe(answer + ' [1].');
  const repair = calls[4] as { prompt: { role: string; content: unknown }[] };
  const sent = JSON.stringify(repair.prompt);
  expect(sent).toContain('catalogueTotals');
  expect(sent).toContain('Clean Energy Lab');
  expect(sent).toContain('has no reference');
});

it('shows a short list whole when the words of a description match nothing', async () => {
  const { calls, saved } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: {
          entity: 'groups',
          order: 'newest',
          limit: 0,
          filters: [{ key: 'keyword', value: 'planetary materials' }],
        },
      },
      { kind: 'text', text: 'It is Clean Energy Lab [1].' },
    ],
    {
      sources: (async (
        _actor: string,
        plan: { listing?: { keyword: string | null } },
      ) =>
        plan.listing?.keyword === null
          ? [groupRow]
          : []) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'lab nào làm vật liệu hành tinh?',
  );
  expect(JSON.stringify(calls[1])).toContain('Clean Energy Lab');
  expect(JSON.stringify(calls[1])).toContain('Nothing has the keyword');
  expect(saved?.answer).toBe('It is Clean Energy Lab [1].');
});

const listCall = (entity: string, filters: object[] = []): StepReply => ({
  kind: 'tool',
  toolName: 'listResearchOS',
  input: { entity, order: 'newest', limit: 0, filters },
});
const paperDetail = {
  ...paperA,
  abstract: 'Long text. '.repeat(40),
  authors: ['Nguyen An'],
  venue: 'Prism Review',
  publisher: null,
  doi: null,
  topics: ['solar'],
  projectTitle: null,
  outputType: 'ARTICLE',
  publicationStatus: 'PUBLISHED',
};

it('gives the journal of each listed paper and withholds it once it changes', async () => {
  let venue = 'Prism Review';
  const { calls, saved, replay } = await investigate(
    [listCall('papers'), { kind: 'text', text: 'It is in Prism Review [1].' }],
    {
      sources: async () => [paperA],
      outputDetails: (async () => [
        { ...paperDetail, venue },
      ]) as unknown as AssistantSearch['outputDetails'],
    },
    {},
    {
      available: async () => new Set<string>(),
      availableInfo: async () => new Map(),
    },
    'Which journals are the papers in?',
  );
  expect(JSON.stringify(calls[1])).toContain('Prism Review');
  expect(saved).toMatchObject({
    answer: 'It is in Prism Review [1].',
    agentDetails: { indices: [1] },
  });
  expect(await replay()).toMatchObject({
    answer: 'It is in Prism Review [1].',
  });
  venue = 'Echo Proceedings';
  expect(await replay()).toMatchObject({ answer: '', notice: 'changed' });
});

it('leaves long abstracts out of a long list', async () => {
  const papers = Array.from({ length: 5 }, (_, i) => ({
    ...paperA,
    id: `1111111${i}-1111-4111-8111-111111111111`,
    title: `Study ${i} of grids`,
  }));
  const { calls } = await investigate(
    [listCall('papers'), { kind: 'text', text: 'Study 0 of grids [1].' }],
    {
      sources: async () => papers,
      outputDetails: (async () =>
        papers.map((paper) => ({
          ...paperDetail,
          ...paper,
          authors: ['Nguyen An'],
        }))) as unknown as AssistantSearch['outputDetails'],
    },
    {},
    {
      available: async () => new Set<string>(),
      availableInfo: async () => new Map(),
    },
    'Which papers are there?',
  );
  const seen = JSON.stringify(calls[1]);
  expect(seen).toContain('Prism Review');
  expect(seen).not.toContain('Long text');
  // The model and the next step know that something is left out.
  expect(seen).toContain('leftOut');
});

it('still lists the items if their details cannot be read', async () => {
  const { saved } = await investigate(
    [listCall('papers'), { kind: 'text', text: 'It covers villages [1].' }],
    {
      sources: async () => [paperA],
      outputDetails: async () => {
        throw new Error('timeout');
      },
    },
    {},
    undefined,
    'Which papers are there?',
  );
  expect(saved).toMatchObject({ answer: 'It covers villages [1].' });
});

describe('when the model fails after a lookup', () => {
  const ask = (error: unknown, rows: SearchSource[]) =>
    investigate(
      [searchLab, { kind: 'text', text: 'Never sent.' }],
      { sources: async () => rows },
      {},
      undefined,
      'What does the lab study?',
      (call) => {
        if (call > 1) throw error;
      },
    );

  it.each([
    ['breaks', new Error('gateway down')],
    ['runs out of time', new DOMException('timeout', 'TimeoutError')],
  ])('shows the sources already found if it %s', async (_, error) => {
    const { saved, replay } = await ask(error, [groupRow]);
    expect(saved).toMatchObject({ answer: '', notice: 'unavailable' });
    expect(await replay()).toMatchObject({
      notice: 'unavailable',
      sources: [{ id: groupRow.id }],
    });
  });

  it('reports the failure if nothing was found', async () => {
    await expect(ask(new Error('gateway down'), [])).rejects.toMatchObject({
      reason: 'unavailable',
    });
  });

  it('reports a used-up quota, which the user can act on', async () => {
    await expect(
      ask(new Error('insufficient_quota'), [groupRow]),
    ).rejects.toMatchObject({ reason: 'quota' });
  });
});

it('finds the people of a lab together with its details', async () => {
  const person: SearchSource = {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'RESEARCHER',
    title: 'Bo Wave',
    excerpt: 'Acoustics. Clean Energy Lab.',
  };
  const sources = vi.fn(async (_actor: string, plan: { scope: string }) =>
    plan.scope === 'people'
      ? [person]
      : plan.scope === 'agent'
        ? [groupRow, person]
        : [groupRow],
  );
  const { calls, saved, replay } = await investigate(
    [
      searchLab,
      { kind: 'tool', toolName: 'getGroupDetails', input: { refs: [1] } },
      { kind: 'text', text: 'Bo Wave works on acoustics [2].' },
    ],
    {
      sources: sources as unknown as AssistantSearch['sources'],
      groupDetails: async () => [
        {
          id: groupRow.id,
          code: null,
          name: groupRow.title,
          description: null,
          directions: [],
          activeMemberCount: 3,
          members: [],
          opportunities: [],
          visibleProjects: [],
        },
      ],
    },
    {},
    undefined,
    'Who in the lab works on acoustics?',
  );
  expect(sources).toHaveBeenCalledWith(
    'reader',
    expect.objectContaining({ scope: 'people', q: groupRow.title }),
  );
  expect(JSON.stringify(calls[2])).toContain('Bo Wave');
  expect(saved).toMatchObject({ answer: 'Bo Wave works on acoustics [2].' });
  expect(await replay()).toMatchObject({
    answer: 'Bo Wave works on acoustics [2].',
  });
});

it('shows the items with another status next to a filtered list', async () => {
  const opening = (n: number, title: string): SearchSource => ({
    id: `5555555${n}-5555-4555-8555-555555555555`,
    kind: 'OPPORTUNITY',
    title,
    excerpt: '',
  });
  const closed = opening(1, 'Speech annotator');
  const filled = opening(2, 'Reef fellowship');
  const { calls, saved, replay } = await investigate(
    [
      listCall('opportunities', [{ key: 'status', value: 'CLOSED' }]),
      {
        kind: 'text',
        text: 'Speech annotator [1] and Reef fellowship [2] are not open.',
      },
    ],
    {
      sources: (async (
        _actor: string,
        plan: { scope: string; listing?: { status: string | null } },
      ) =>
        plan.listing?.status === 'CLOSED'
          ? [closed]
          : [closed, filled]) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'Which calls are no longer open?',
  );
  expect(JSON.stringify(calls[1])).toContain('Reef fellowship');
  expect(saved?.answer).toContain('Reef fellowship [2]');
  expect((await replay()).answer).toContain('Reef fellowship [2]');
});

it('does not give a cut list as the items with another status', async () => {
  const calls3 = [1, 2, 3].map((n) => ({
    id: `5555555${n}-5555-4555-8555-555555555555`,
    kind: 'OPPORTUNITY' as const,
    title: `Open call ${n}`,
    excerpt: 'OPEN',
  }));
  const { calls } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: {
          entity: 'opportunities',
          order: 'newest',
          limit: 2,
          filters: [{ key: 'status', value: 'OPEN' }],
        },
      },
      { kind: 'text', text: 'Open call 1 is open [1].' },
    ],
    {
      sources: (async (
        _actor: string,
        plan: { listing?: { status: string | null } },
      ) =>
        plan.listing?.status
          ? calls3.slice(0, 2)
          : calls3) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'Show two open calls',
  );
  expect(JSON.stringify(calls[1])).toContain('Open call 2');
  expect(JSON.stringify(calls[1])).not.toContain('Open call 3');
});

it('says so if a person matches only some words of a subject', async () => {
  const person: SearchSource = {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'RESEARCHER',
    title: 'Tia Reed',
    excerpt: 'Paper folding.',
  };
  const { calls } = await investigate(
    [
      listCall('groups', [{ key: 'keyword', value: 'protein folding' }]),
      { kind: 'text', text: 'No lab works on it [1].' },
    ],
    {
      sources: (async (
        _actor: string,
        plan: {
          scope: string;
          q: string;
          listing?: { keyword: string | null };
        },
      ) => {
        if (plan.scope === 'people')
          return plan.q.includes(' or ') ? [person] : [];
        if (plan.scope === 'agent') return [groupRow, person];
        return plan.listing?.keyword ? [] : [groupRow];
      }) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'Who works on protein folding?',
  );
  const seen = JSON.stringify(calls[1]);
  expect(seen).toContain('only some of the words');
  expect(seen).not.toContain('have the keyword in their own profile');
});

it('finds people by a subject that no lab names', async () => {
  const person: SearchSource = {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'RESEARCHER',
    title: 'Tia Reed',
    excerpt: 'Forestry.',
  };
  const { calls } = await investigate(
    [
      listCall('groups', [{ key: 'keyword', value: 'forestry' }]),
      { kind: 'text', text: 'Tia Reed works on forestry [2].' },
    ],
    {
      sources: (async (
        _actor: string,
        plan: { scope: string; listing?: { keyword: string | null } },
      ) =>
        plan.scope === 'people'
          ? [person]
          : plan.scope === 'agent'
            ? [groupRow, person]
            : plan.listing?.keyword
              ? []
              : [groupRow]) as unknown as AssistantSearch['sources'],
    },
    {},
    undefined,
    'Who works on forestry?',
  );
  expect(JSON.stringify(calls[1])).toContain('Tia Reed');
});

it('says which other statuses a filtered list leaves out', async () => {
  const { calls } = await investigate(
    [
      listCall('opportunities', [{ key: 'status', value: 'CLOSED' }]),
      { kind: 'text', text: 'Fellow is closed [1].' },
    ],
    {
      sources: async () => [
        {
          id: groupRow.id,
          kind: 'OPPORTUNITY',
          title: 'Fellow',
          excerpt: '',
        },
      ],
    },
    {},
    undefined,
    'Which calls are no longer open?',
  );
  expect(JSON.stringify(calls[1])).toContain('Only items with status CLOSED');
});

it('keeps the statements that pass if a repair cannot save one', async () => {
  const { saved, replay } = await investigate(
    [
      searchLab,
      {
        kind: 'text',
        text: 'It studies grids [1].\n\nIt won 2 prizes [1].',
      },
      {
        kind: 'text',
        text: 'It studies grids [1].\n\nIt won 2 awards [1].',
      },
    ],
    { sources: async () => [groupRow] },
    {},
    undefined,
    'What does the lab do?',
    undefined,
    undefined,
    [],
    { supports: (claim) => !/prize|award/u.test(claim) },
  );
  expect(saved).toMatchObject({
    answer: 'It studies grids [1].',
    notice: 'partial',
  });
  expect(await replay()).toMatchObject({
    answer: 'It studies grids [1].',
    notice: 'partial',
  });
});

it('never asks twice about a statement that was rejected', async () => {
  const asked: string[] = [];
  const { saved } = await investigate(
    [
      searchLab,
      {
        kind: 'text',
        text: 'It studies 3 grids [1].\n\nIt won 2 prizes [1].',
      },
      {
        kind: 'text',
        text: 'It studies 3 grids [1].\n\nIt won 2 awards [1].',
      },
    ],
    { sources: async () => [groupRow] },
    {},
    undefined,
    'What does the lab do?',
    undefined,
    undefined,
    [],
    {
      // A second question about the same statement would get another verdict.
      supports: (claim) => {
        const again = asked.includes(claim);
        asked.push(claim);
        return again || !/prizes|awards/u.test(claim);
      },
    },
  );
  expect(saved).toMatchObject({
    answer: 'It studies 3 grids [1].',
    notice: 'partial',
  });
  expect(new Set(asked).size).toBe(asked.length);
});

it('withholds a comparison once an uncited item of the list changes', async () => {
  let members = 3;
  const other: SearchSource = {
    id: '44444444-4444-4444-8444-444444444444',
    kind: 'GROUP',
    title: 'Harbour Lab',
    excerpt: 'Research group studying ports.',
  };
  const { replay } = await investigate(
    [
      listCall('groups'),
      {
        kind: 'text',
        text: 'Clean Energy Lab is the largest, with 8 members [1].',
      },
    ],
    {
      sources: async () => [groupRow, other],
      groupDetails: async (_actor, rows) =>
        rows.map(({ id, title }) => ({
          id,
          code: null,
          name: title,
          description: null,
          directions: [],
          activeMemberCount: id === groupRow.id ? 8 : members,
          members: [],
          opportunities: [],
          visibleProjects: [],
        })),
    },
    {},
    undefined,
    'Which lab is the largest?',
  );
  expect((await replay()).notice).toBeUndefined();
  expect((await replay()).answer).toContain('the largest');
  members = 11;
  expect(await replay()).toMatchObject({ answer: '', notice: 'changed' });
});

it('shows nothing if no statement passes', async () => {
  const { saved } = await investigate(
    [
      searchLab,
      { kind: 'text', text: 'It won 2 prizes [1].' },
      { kind: 'text', text: 'It won 2 awards [1].' },
    ],
    { sources: async () => [groupRow] },
    {},
    undefined,
    'What did the lab win?',
    undefined,
    undefined,
    [],
    { supports: () => false },
  );
  expect(saved).toMatchObject({ answer: '', notice: 'invalid' });
});

it('tells the repair step what is wrong with a statement', async () => {
  const { saved, calls } = await investigate(
    [
      searchLab,
      { kind: 'text', text: 'It studies 1 wind grid [1].' },
      { kind: 'text', text: 'It studies 1 renewable grid [1].' },
    ],
    { sources: async () => [groupRow] },
    {},
    undefined,
    'What does the lab do?',
    undefined,
    undefined,
    [],
    {
      verify: async (claims) => ({
        verdicts: claims.map(({ text }) =>
          text.includes('wind') ? 'insufficient' : 'supported',
        ),
        problems: claims.map(() => 'The source says renewable, not wind.'),
      }),
    },
  );
  expect(JSON.stringify(calls[2])).toContain('renewable, not wind');
  expect(saved).toMatchObject({ answer: 'It studies 1 renewable grid [1].' });
  expect(saved).not.toMatchObject({ notice: expect.anything() });
});

const secondPaper = {
  ...paperA,
  id: '7b1d1f0e-3c52-4c39-9d5e-0d1f3a5b7c90',
  title: 'Island Grid Study',
  excerpt: 'Batteries on 9 islands.',
};

it('lets the repair step open a PDF that the answer calls silent', async () => {
  const passage = {
    ...samplePassage,
    ...secondPaper,
    text: 'The battery failed at two nodes after 40 days.',
  } as PdfPassage;
  const verify = vi.fn(
    async (claims: readonly { text: string; evidence: object[] }[]) => ({
      verdicts: claims.map(({ text }) =>
        text.includes('no failure')
          ? ('insufficient' as const)
          : ('supported' as const),
      ),
    }),
  );
  const all = [samplePassage, passage];
  const { calls, saved, replay } = await investigate(
    [
      ...readSample,
      { kind: 'text', text: 'Island Grid Study reports no failure [2].' },
      {
        kind: 'tool',
        toolName: 'readPaperPdf',
        input: { refs: [2], query: 'battery failure' },
      },
      { kind: 'text', text: 'A battery failed after 40 days [2].' },
    ],
    { sources: async () => [paperA, secondPaper] },
    {},
    {
      available: async () => new Set([paperA.id, secondPaper.id]),
      passages: async (_actor: string, works: { id: string }[]) =>
        all.filter(({ id }) => works.some((work) => work.id === id)),
      replay: async (_actor: string, positions: { id: string }[]) =>
        all.filter(({ id }) => positions.some((p) => p.id === id)),
    } as unknown as AssistantPdf,
    'Which study had a battery failure?',
    undefined,
    ['paperContent'],
    [],
    { verify: verify as AssistantModel['verify'] },
  );
  expect(JSON.stringify(verify.mock.calls)).toContain('has not read it');
  expect(JSON.stringify(calls[3])).toContain('was not read');
  expect(saved).toMatchObject({
    answer: 'A battery failed after 40 days [2].',
  });
  expect(await replay()).toMatchObject({
    answer: 'A battery failed after 40 days [2].',
  });
});

it('still rejects a claim about an unread PDF after the last read', async () => {
  const third = {
    ...secondPaper,
    id: 'a'.repeat(8) + secondPaper.id.slice(8),
    title: 'Tidal Turbine Study',
  };
  const read = (refs: number[], query: string): StepReply => ({
    kind: 'tool',
    toolName: 'readPaperPdf',
    input: { refs, query },
  });
  const passage = {
    ...samplePassage,
    ...secondPaper,
    text: 'It ran for 40 days.',
  } as PdfPassage;
  const all = [samplePassage, passage];
  const claim = 'Tidal Turbine Study reports no failure [3].';
  const { saved } = await investigate(
    [
      ...readSample,
      read([1], 'failure'),
      read([1], 'fault'),
      { kind: 'text', text: `The sample had 10 households [1].\n\n${claim}` },
      read([2], 'failure'),
      { kind: 'text', text: `The sample had 10 households [1].\n\n${claim}` },
    ],
    { sources: async () => [paperA, secondPaper, third] },
    {},
    {
      available: async () => new Set([paperA.id, secondPaper.id, third.id]),
      passages: async (_actor: string, works: { id: string }[]) =>
        all.filter(({ id }) => works.some((work) => work.id === id)),
      replay: async (_actor: string, positions: { id: string }[]) =>
        all.filter(({ id }) => positions.some((p) => p.id === id)),
    } as unknown as AssistantPdf,
    'Which study had a failure?',
    undefined,
    ['paperContent'],
    [],
    { supports: (text) => !text.includes('no failure') },
  );
  expect(saved).toMatchObject({
    answer: 'The sample had 10 households [1].',
    notice: 'partial',
  });
});

it('never offers the repair step a PDF if only metadata may be used', async () => {
  const passages = vi.fn(async () => [samplePassage]);
  const { calls } = await investigate(
    [
      readSample[0],
      { kind: 'text', text: 'It covers 13 villages [1].' },
      { kind: 'text', text: 'It covers 12 villages [1].' },
    ],
    { sources: async () => [paperA] },
    {},
    { available: async () => new Set([paperA.id]), passages },
    'How large was the sample?',
    undefined,
    undefined,
    [],
    { restrictToMetadata: true },
  );
  expect(calls).toHaveLength(3);
  expect(JSON.stringify(calls[2])).not.toContain('readPaperPdf');
  expect(passages).not.toHaveBeenCalled();
});

it('offers partial matches when no item has every word', async () => {
  const sources = vi.fn(async (_actor: string, plan: { q?: string }) =>
    plan.q === 'rural or sensor or nodes' ? [paperA] : [],
  );
  const { calls, saved, replay } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'rural sensor nodes' },
      },
      { kind: 'text', text: 'See Solar Microgrids [1].' },
    ],
    { sources: sources as unknown as AssistantSearch['sources'] },
    {},
    { available: async () => new Set<string>() },
    'Which paper is about rural sensor nodes?',
  );
  expect(JSON.stringify(calls[1])).toContain('partialMatch');
  expect(saved).toMatchObject({
    plan: { scope: 'research', q: 'rural or sensor or nodes' },
  });
  expect(await replay()).toMatchObject({ answer: 'See Solar Microgrids [1].' });
});

it('answers with a project status and withholds it once the status changes', async () => {
  let status = 'IN_PROGRESS';
  const project = {
    id: '99999999-9999-4999-8999-999999999999',
    kind: 'PROJECT',
    title: 'RoverCam',
    excerpt: 'Thermal drone',
  };
  const { calls, saved, replay } = await investigate(
    [
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.PROJECT, q: 'RoverCam' },
      },
      {
        kind: 'tool',
        toolName: 'getProjectDetails',
        input: { refs: [1] },
      },
      { kind: 'text', text: 'RoverCam is in progress at Prism Lab [1].' },
    ],
    {
      sources: async () => [project],
      projectDetails: async () => [
        {
          id: project.id,
          title: 'RoverCam',
          description: null,
          status,
          groupName: 'Prism Lab',
        },
      ],
    },
    {},
    undefined,
    'Is RoverCam still active and who runs it?',
  );
  expect(JSON.stringify(calls[2])).toContain('IN_PROGRESS');
  expect(saved?.answer).toBe('RoverCam is in progress at Prism Lab [1].');
  expect((await replay()).answer).toBe(saved?.answer);
  status = 'COMPLETED';
  expect((await replay()).answer).toBe('');
});

it('rechecks newly read passages before the first prompt that includes them', async () => {
  let granted = true;
  const { calls, saved } = await investigate(
    [...readSample, { kind: 'text', text: 'Sample of 10 (p. 2) [1].' }],
    { sources: async () => [paperA] },
    {},
    {
      available: async () => new Set([paperA.id]),
      passages: async () => {
        granted = false;
        return [samplePassage];
      },
      replay: async () => (granted ? [samplePassage] : []),
    },
    'What was the sample size?',
  );
  expect(calls).toHaveLength(2);
  expect(JSON.stringify(calls)).not.toContain(samplePassage.text);
  expect(saved).toMatchObject({ answer: '', notice: 'changed' });
});

it.each(['content', 'metadata', 'browse', 'doi'] as const)(
  'preserves the task after the first publication lookup misses (%s)',
  async (mode) => {
    const restricted = mode === 'metadata';
    const doi = mode === 'doi';
    const q = doi ? '10.5656/solar.2024' : 'Solar Microgrids study';
    const question = doi
      ? 'Read ' + q
      : mode === 'browse'
        ? 'Find work on solar microgrids.'
        : 'What was the sample in the Solar Microgrids study?';
    const answer = restricted
      ? 'Solar Microgrids [1].'
      : 'Sample of 10 households (p. 2) [1].';
    const { model, calls } = fakeModel([
      readSample[0],
      ...(restricted
        ? [
            {
              kind: 'tool' as const,
              toolName: 'getPaperDetails',
              input: { refs: [1] },
            },
          ]
        : []),
      readSample[1],
      { kind: 'text', text: answer },
    ]);
    model.route = async () => ({
      plan: { scope: SearchTab.RESEARCH, q },
      sourceMode: restricted ? 'metadataOnly' : 'standard',
      needs: mode === 'browse' ? [] : ['paperContent'],
    });
    const sources = vi.fn(
      async (_actor: string, plan: { q: string; metadataOnly?: boolean }) =>
        plan.q === 'Solar Microgrids' ? [paperA] : [],
    );
    const ranked = vi.fn(async () => ({
      rows: [],
      plan: { scope: 'ranked', q, steps: [] },
    }));
    const passages = vi.fn(async () => [samplePassage]);
    const result = { status: 'failed' as const, content: '' };
    await runTurn({
      model,
      actor: 'reader',
      result,
      history: [{ role: 'user', content: question }],
      search: {
        sources,
        outputDetails: async () => [],
      } as unknown as AssistantSearch,
      discovery: { ranked } as unknown as Parameters<
        typeof runTurn
      >[0]['discovery'],
      pdf: {
        available: async () => new Set([paperA.id]),
        passages,
        replay: async () => [samplePassage],
      } as unknown as AssistantPdf,
      analytics: {} as AssistantAnalytics,
      signal: new AbortController().signal,
      emit: () => {},
    });
    expect(ranked).toHaveBeenCalledTimes(mode === 'browse' ? 1 : 0);
    expect(passages).toHaveBeenCalledTimes(mode === 'content' ? 1 : 0);
    if (doi || mode === 'browse') {
      expect(sources).toHaveBeenCalledOnce();
      expect(calls).toHaveLength(0);
      return;
    }
    expect(calls[1]).toMatchObject({
      toolChoice: { toolName: restricted ? 'getPaperDetails' : 'readPaperPdf' },
    });
    for (const [, plan] of sources.mock.calls)
      expect(!!plan.metadataOnly).toBe(restricted);
    expect(decodeSnapshot(result.content)).toMatchObject({
      answer,
      plan: { q: 'Solar Microgrids' },
    });
  },
);

it.each([
  'keyword',
  'reuse',
  'investigate',
  'restricted',
  'switched off',
  'untyped',
] as const)(
  'uses routed needs even without a lexical cue, %s',
  async (mode) => {
    const restricted = mode === 'restricted' || mode === 'switched off';
    const question = 'Where did the crew dock in Solar Microgrids?';
    const plan = {
      scope: mode === 'untyped' ? 'all' : SearchTab.RESEARCH,
      q: 'Solar Microgrids',
    } as const;
    const sources = vi.fn(async (_actor: string, _plan: unknown) => [paperA]);
    const passages = vi.fn(async () => [samplePassage]);
    const last = { kind: 'text', text: 'Solar Microgrids [1].' } as const;
    const { model, calls } = fakeModel(
      restricted
        ? [
            { kind: 'tool', toolName: 'getPaperDetails', input: { refs: [1] } },
            readSample[1],
            last,
          ]
        : [readSample[1], last],
    );
    model.route = async () => ({
      ...(mode === 'keyword' || mode === 'untyped'
        ? { plan }
        : mode === 'reuse'
          ? { reuse: true }
          : { investigate: question, paperTitles: [plan.q] }),
      needs: mode === 'untyped' ? ['itemContent'] : ['paperContent'],
      // The user's switch wins over a router that allows PDFs.
      sourceMode: mode === 'restricted' ? 'metadataOnly' : 'standard',
    });
    const result = { status: 'failed' as const, content: '' };
    await runTurn({
      model,
      noPdf: mode === 'switched off',
      actor: 'reader',
      result,
      history: [{ role: 'user', content: question }],
      previous:
        mode === 'reuse' ? { plan, digest: fingerprint([paperA]) } : undefined,
      search: {
        sources,
        outputDetails: async () => [],
      } as unknown as AssistantSearch,
      pdf: {
        available: async () => new Set([paperA.id]),
        passages,
        replay: async () => [samplePassage],
      } as unknown as AssistantPdf,
      analytics: {} as AssistantAnalytics,
      signal: new AbortController().signal,
      emit: () => {},
    });
    expect(calls[0]).toMatchObject({
      toolChoice: {
        type: 'tool',
        toolName: restricted ? 'getPaperDetails' : 'readPaperPdf',
      },
    });
    expect(passages).toHaveBeenCalledTimes(restricted ? 0 : 1);
    const expected = restricted ? { ...plan, metadataOnly: true } : plan;
    expect(sources).toHaveBeenCalled();
    for (const [, executed] of sources.mock.calls)
      expect(executed).toEqual(expected);
    const snapshot = decodeSnapshot(result.content);
    expect(snapshot?.plan).toEqual(expected);
    if (restricted) expect(snapshot?.agentPdf).toBeUndefined();
    else expect(snapshot?.agentPdf).toBeDefined();
  },
);

it('requires a newly indexed passage even if the original card had no PDF', async () => {
  let indexed = false;
  const replay = vi.fn(async () => {
    // The extraction changes again between replay and the final query.
    indexed = false;
    return [samplePassage];
  });
  const { calls, saved } = await investigate(
    [...readSample, { kind: 'text', text: 'Sample of 10 (p. 2) [1].' }],
    { sources: async () => [paperA] },
    {},
    {
      available: async () => new Set(indexed ? [paperA.id] : []),
      passages: async () => [samplePassage],
      replay,
    },
    'What was the sample size?',
    (call) => {
      if (call === 2) indexed = true;
    },
  );
  expect(replay).toHaveBeenCalledOnce();
  expect(JSON.stringify(calls)).not.toContain(samplePassage.text);
  expect(saved).toMatchObject({ answer: '', notice: 'changed' });
});

it('does not replace the original dependency when the same group is read twice', async () => {
  const read: StepReply = {
    kind: 'tool',
    toolName: 'getGroupDetails',
    input: { refs: [1] },
  };
  let visible = true;
  const { calls, saved } = await investigate(
    [searchLab, read, read, { kind: 'text', text: 'RoverCam [1].' }],
    {
      sources: async () => [groupRow],
      groupDetails: async () => [
        {
          id: groupRow.id,
          name: groupRow.title,
          code: null,
          description: null,
          directions: [],
          activeMemberCount: 1,
          members: [],
          opportunities: [],
          visibleProjects: visible
            ? [{ title: 'RoverCam', status: 'IN_PROGRESS', description: null }]
            : [],
        },
      ],
    },
    {},
    undefined,
    'Which projects?',
    (call) => {
      if (call === 3) visible = false;
    },
  );
  expect(JSON.stringify(calls[2])).toContain('RoverCam');
  expect(calls).toHaveLength(3);
  expect(saved).toMatchObject({ answer: '', notice: 'changed' });
});

it.each([true, false])(
  'replays the PDF availability shown to the model without reading passages (initial %s)',
  async (initial) => {
    let granted = initial;
    const answer = initial
      ? 'A PDF is available [1].'
      : 'There is no accessible PDF [1].';
    const { calls, replay } = await investigate(
      [readSample[0], { kind: 'text', text: answer }],
      { sources: async () => [paperA] },
      {},
      { available: async () => new Set(granted ? [paperA.id] : []) },
      'Is the PDF available?',
    );
    expect(JSON.stringify(calls[1])).toContain(
      '"pdfAvailable":' + String(initial),
    );
    expect(await replay()).toMatchObject({
      answer,
      sources: [{ pdfAvailable: initial }],
    });
    granted = !initial;
    expect(await replay()).toEqual(withheld);
  },
);

it.each(['repair', 'another step', 'still permitted'])(
  'checks PDF access before sending previous passages again (%s)',
  async (mode) => {
    let granted = true;
    const { calls, saved, replay } = await investigate(
      [
        ...readSample,
        mode === 'another step'
          ? draft('Sample of 10 (p. 2) [1].')
          : { kind: 'text', text: '10 households (p. 4) [1].' },
        { kind: 'text', text: '10 households (p. 2) [1].' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set(granted ? [paperA.id] : []),
        passages: async () => [samplePassage],
        replay: async () => (granted ? [samplePassage] : []),
      },
      'How large was the sample?',
      (call) => {
        if (call === 3 && mode !== 'still permitted') granted = false;
      },
    );
    expect(JSON.stringify(calls[2])).toContain(samplePassage.text);
    if (granted) {
      expect(calls).toHaveLength(4);
      expect((await replay()).answer).toBe('10 households (p. 2) [1].');
      const repair = calls[3] as {
        prompt: { role: string; content: unknown }[];
      };
      const system = repair.prompt.find(({ role }) => role === 'system');
      expect(system?.content).not.toContain('metadata only');
      expect(system?.content).toContain('pdfPassages');
    } else {
      expect(calls).toHaveLength(3);
      expect(saved).toMatchObject({ answer: '', notice: 'changed' });
      expect(saved).not.toHaveProperty('recordDraft');
      expect(await replay()).toEqual(withheld);
    }
  },
);

// The router may still ask for paper content, and the model may still try the
// tool. An unset restriction must behave like an explicit one.
it.each([true, undefined])(
  'blocks a conflicting router and model PDF call with restriction %s',
  async (restrictToMetadata) => {
    const passages = vi.fn(async () => [samplePassage]);
    const { calls, saved } = await investigate(
      [
        readSample[0],
        { kind: 'tool', toolName: 'getPaperDetails', input: { refs: [1] } },
        readSample[1],
        { kind: 'text', text: 'Solar Microgrids [1].' },
      ],
      { sources: async () => [paperA], outputDetails: async () => [] },
      {},
      { available: async () => new Set([paperA.id]), passages },
      'Which method does Solar Microgrids use?',
      undefined,
      ['paperContent'],
      [],
      { restrictToMetadata },
    );
    expect(passages).not.toHaveBeenCalled();
    expect(JSON.stringify(calls[3])).toContain('metadata_only');
    expect(JSON.stringify(calls)).not.toContain(samplePassage.text);
    expect(calls[1]).toMatchObject({
      toolChoice: { type: 'tool', toolName: 'getPaperDetails' },
    });
    expect(saved).not.toHaveProperty('agentPdf');
    expect(saved).toMatchObject({
      plan: { scope: 'research', metadataOnly: true },
    });
  },
);

it.each([
  ['Mapping Islands [1]', false],
  ['Recall was 81% [1]', false],
  ['Mapping Islands reported 81% [1] [2]', true],
  ['Results (p. 4) [2]', false],
  ['Mapping Islands reported 81% [2]', true],
] as const)(
  'checks draft evidence against the cited item for %s',
  async (evidence, accepted) => {
    const { saved, calls } = await investigate(
      [
        readSample[0],
        draft(evidence),
        { kind: 'text', text: 'Mapping Islands [2].' },
      ],
      {
        sources: async () => [
          { ...paperA, excerpt: 'Recall was 86.5%' },
          {
            ...paperA,
            id: 'islands',
            title: 'Mapping Islands',
            excerpt: 'Recall was 81%',
          },
        ],
      },
    );
    if (accepted) expect(saved).toMatchObject({ recordDraft: { evidence } });
    else {
      expect(saved).not.toHaveProperty('recordDraft');
      expect(JSON.stringify(calls[2])).toContain('invalid_draft_citations');
    }
  },
);

describe('runAgentInvestigation', () => {
  it.each([
    ['There are 3 solar papers, including this work [1].', true],
    ['There are 4 solar papers, including this work [1].', false],
    ['There are 3 solar papers in 2021 [1].', false],
    ['Training included 3 solar papers [1].', false],
    ['There are 3 papers [1].', true],
    ['There are 3 solar projects [1].', false],
    ['This paper tested 3 samples [1].', false],
  ] as const)(
    'keeps catalogue totals separate from measurements in %s',
    async (text, ok) => {
      const answer: StepReply = { kind: 'text', text };
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'analyzeResearchOS',
            input: {
              metric: 'papers',
              groupBy: 'none',
              filters: [{ key: 'keyword', value: 'solar' }],
            },
          },
          readSample[0],
          answer,
          answer,
        ],
        { sources: async () => [paperA] },
        { run: async () => analyticsResult },
        undefined,
        'Count solar papers and show an example.',
        undefined,
        undefined,
        [],
        { supports: (claim) => !/Training|projects|tested/.test(claim) },
      );
      expect(saved).toMatchObject(
        ok ? { answer: text } : { notice: 'invalid', answer: '' },
      );
    },
  );

  it('withholds a fabricated DOI even after repair without trusting a mention in an abstract', async () => {
    const answer: StepReply = {
      kind: 'text',
      text: 'DOI 10.5656/urban.2024 [1].',
    };
    const { saved, calls } = await investigate(
      [readSample[0], answer, answer],
      {
        sources: async () => [
          { ...paperA, excerpt: 'References: 10.5656/urban.2024' },
        ],
      },
      {},
      undefined,
      'What is the DOI for Solar Microgrids?',
    );
    expect(saved).toMatchObject({ notice: 'invalid', answer: '' });
    expect(JSON.stringify(calls[2])).toContain('doi_mismatch');
  });

  it.each([false, true])(
    'requires the exact paper after a second search (repair succeeds %s)',
    async (repair) => {
      const doi = '10.5656/solar.2024';
      const solar = { ...paperA, doi };
      const unrelated = {
        ...paperA,
        id: groupRow.id,
        title: 'Coastal Dynamics',
      };
      const wrong: StepReply = { kind: 'text', text: 'Coastal Dynamics [2].' };
      const { saved, calls } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'searchResearchOS',
            input: { scope: SearchTab.RESEARCH, q: unrelated.title },
          },
          wrong,
          repair
            ? { kind: 'text', text: 'Solar Microgrids in Rural Areas [1].' }
            : wrong,
        ],
        {
          sources: async (_actor, plan) =>
            plan.scope === 'agent'
              ? [solar, unrelated]
              : plan.q === doi
                ? [solar]
                : [unrelated],
        },
        {},
        undefined,
        'Which paper has DOI ' + doi + '?',
      );
      expect(calls).toHaveLength(3);
      expect(saved).toMatchObject(
        repair
          ? { answer: 'Solar Microgrids in Rural Areas [1].' }
          : { notice: 'invalid', answer: '' },
      );
    },
  );

  it('withholds a comparison when one of two requested identifiers is missing', async () => {
    const doi = '10.5656/solar.2024';
    const { calls, saved } = await investigate(
      [{ kind: 'text', text: 'Both report the same result [1].' }],
      { sources: async () => [{ ...paperA, doi }] },
      {},
      undefined,
      'Compare ' + doi + ' with 10.5656/solar.2025.',
    );
    expect(saved).toMatchObject({ notice: 'empty', answer: '' });
    expect(calls).toHaveLength(0);
  });

  it('does not substitute a title search for an absent DOI or send it to synthesis', async () => {
    const doi = '10.5656/urban.flood.2024';
    const sources = vi.fn(async (_actor: string, plan: { q: string }) =>
      plan.q === doi ? [] : [paperA],
    );
    const { saved, calls } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: 'research', q: doi },
        },
        readSample[0],
        {
          kind: 'text',
          text: 'DOI ' + doi + ' belongs to Solar Microgrids [1].',
        },
      ],
      { sources },
      {},
      undefined,
      'Who wrote the paper with DOI ' + doi + '?',
    );
    expect(saved).toMatchObject({
      plan: { q: doi },
      notice: 'empty',
      answer: '',
    });
    expect(calls).toHaveLength(0);
    expect(sources).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    'checks source identity after a second search and retries only once (repair succeeds: %s)',
    async (success) => {
      const question = 'Who hosts the field internship?';
      const opportunity: SearchSource = {
        id: 'internship',
        kind: 'OPPORTUNITY',
        title: 'Field internship',
        excerpt: 'Work outdoors.',
      };
      const correct = 'Clean Energy Lab [3] hosts the Field internship [2].';
      const wrong = 'Clean Energy Lab [1] hosts the Field internship [2].';
      const { model, calls } = fakeModel([
        {
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: SearchTab.RESEARCH, q: 'renewable' },
        },
        {
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: SearchTab.GROUP, q: 'internship' },
        },
        { kind: 'text', text: wrong },
        { kind: 'text', text: success ? correct : wrong },
      ]);
      const sources = vi.fn(async (_actor: string, plan: { scope: string }) => {
        if (plan.scope === 'agent') return [paperA, opportunity, groupRow];
        if (plan.scope === SearchTab.RESEARCH) return [paperA, opportunity];
        return [
          {
            id: opportunity.id,
            kind: opportunity.kind,
            title: 'Stale projection',
            excerpt: '',
          },
          groupRow,
          groupRow,
        ];
      });
      const result = { status: 'failed' as const, content: '' };
      await runAgentInvestigation({
        restrictToMetadata: false,
        model,
        history: [{ role: 'user', content: question }],
        question,
        goal: question,
        force: false,
        signal: new AbortController().signal,
        actor: 'reader',
        search: { sources } as unknown as AssistantSearch,
        analytics: {} as AssistantAnalytics,
        steps: new StepTracker(() => {}),
        emit: () => {},
        onUsage: () => {},
        result,
      });
      expect(calls).toHaveLength(4);
      const prompt = JSON.stringify(calls[2]);
      expect(prompt).not.toContain('Stale projection');
      expect(prompt).toContain('"citation":"[3]"');
      expect(prompt.match(/"citation":"\[3\]"/g)).toHaveLength(1);
      expect(JSON.stringify(calls[3])).toContain('source_title_mismatch');
      const saved = decodeSnapshot(result.content)!;
      expect(saved.digest).toBe(fingerprint([paperA, opportunity, groupRow]));
      expect(saved.answer).toBe(success ? correct : '');
      expect(saved.notice).toBe(success ? undefined : 'invalid');
    },
  );

  it.each([
    ['The turbine improved performance by 91%', false],
    ['The turbine improved performance by 91% [1]', false],
    ['Tested 91 turbines [1]', false],
    ['A turbine experiment succeeded [1]', false, false],
    ['Research group studying renewable grids [1]', true],
    ['Clean Energy Lab [1]', true],
  ] as const)(
    'requires support for findings even after a lookup: %s',
    async (finding, keep, supported: boolean = true) => {
      const input = {
        title: 'Study design',
        problemStatement: '',
        researchQuestions: ['How efficient are turbines?'],
        methodology: 'Evaluate power output.',
        claim: '',
        evidence: '',
        finding,
      };
      const { saved, calls } = await investigate(
        [
          searchLab,
          { kind: 'tool', toolName: 'proposeRecordDraft', input },
          { kind: 'text', text: 'The proposal concerns Clean Energy Lab [1].' },
        ],
        { sources: async () => [groupRow] },
        {},
        undefined,
        undefined,
        undefined,
        undefined,
        [],
        { supports: () => supported },
      );
      expect(saved).toMatchObject({
        recordDraft: { title: input.title, methodology: input.methodology },
      });
      expect(
        saved && 'recordDraft' in saved
          ? saved.recordDraft?.finding
          : undefined,
      ).toBe(keep ? finding : undefined);
      if (!keep)
        expect(JSON.stringify(calls[2])).toContain('omittedUnsupportedFields');
    },
  );

  it.each([false, true])(
    'does not move a discarded direction from a draft to the answer (visible %s)',
    async (visible) => {
      const direction = 'Acoustic Metrology';
      const answer = direction + ' [1].';
      const { calls, saved } = await investigate(
        [
          searchLab,
          { kind: 'tool', toolName: 'getGroupDetails', input: { refs: [1] } },
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Study design',
              problemStatement: '',
              researchQuestions: ['Which methods?'],
              claim: '',
              methodology: 'Compare methods.',
              evidence: '',
              finding: answer,
            },
          },
          { kind: 'text', text: answer },
          { kind: 'text', text: answer },
        ],
        {
          sources: async () => [groupRow],
          groupDetails: async () => [
            {
              id: groupRow.id,
              name: groupRow.title,
              code: null,
              description: null,
              directions: visible ? [direction] : [],
              activeMemberCount: 2,
              members: [],
              opportunities: [],
              visibleProjects: [],
            },
          ],
        },
        {},
        undefined,
        undefined,
        undefined,
        undefined,
        [],
        { supports: () => visible },
      );
      expect(JSON.stringify(calls[2]).includes(direction)).toBe(visible);
      expect(saved?.answer).toBe(visible ? answer : '');
      expect(saved?.recordDraft?.finding).toBe(visible ? answer : undefined);
    },
  );

  it.each([false, true])(
    'allows a resubmitted observation only with the correct citation (repaired %s)',
    async (repaired) => {
      const wrong = 'Solar Map reported 81% [1].';
      const final = repaired ? 'Solar Map reported 81% [2].' : wrong;
      const rows = [
        paperA,
        {
          ...paperA,
          id: '22222222-2222-4222-8222-222222222222',
          title: 'Solar Map',
          excerpt: 'Recall was 81%.',
        },
      ];
      const { saved, calls } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'searchResearchOS',
            input: { scope: 'research', q: 'solar' },
          },
          draft(wrong),
          draft(final),
          { kind: 'text', text: final },
          { kind: 'text', text: final },
        ],
        { sources: async () => rows },
      );
      expect(JSON.stringify(calls[2])).toContain('invalid_draft_citations');
      if (repaired) {
        expect(saved?.recordDraft?.evidence).toBe(final);
        expect(saved?.answer).toBe(final);
        expect(saved?.notice).toBeUndefined();
        expect(calls).toHaveLength(4);
      } else {
        expect(saved?.recordDraft).toBeUndefined();
        expect(saved?.notice).toBe('invalid');
        expect(saved?.answer).toBe('');
      }
    },
  );
  it.each([
    ['Độ chính xác đạt 99%. Đã kiểm tra 20 mẫu.', 'Độ chính xác đạt 99%.'],
    [
      'Độ chính xác đạt 99%. Đã kiểm tra 20 mẫu.',
      'Kết quả: đã kiểm tra 20 mẫu.',
    ],
    ['Recall was 99.4%; the study eliminated all errors.', 'Recall đạt 99,4%.'],
    [
      'The intervention prevented all failures. Accuracy was 95%.',
      'The intervention prevented all failures.',
    ],
  ])(
    'does not repeat an individual rejected statement in %s',
    async (finding, text) => {
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Study design',
              methodology: 'Review reports.',
              researchQuestions: [],
              problemStatement: '',
              claim: '',
              evidence: '',
              finding,
            },
          },
          { kind: 'text', text },
        ],
        {},
      );
      expect(saved?.recordDraft?.methodology).toBe('Review reports.');
      expect(saved?.recordDraft?.finding).toBeUndefined();
      expect(saved?.answer).toBe('');
    },
  );

  it('does not substitute an assumed result for a missing draft after an empty search', async () => {
    const { saved, replay } = await investigate(
      [readSample[0], { kind: 'text', text: 'Yield was 97%.' }],
      { sources: async () => [] },
      {},
      undefined,
      'Draft a record. Hypothesis: yield was 97%.',
      undefined,
      ['draft'],
    );
    expect(saved?.answer).toBe('');
    expect((await replay()).answer).toBe('');
  });

  it('does not echo a rejected unsupported result as plain text in a proposal', async () => {
    const finding = 'Turbines reduced heat by 75%.';
    const { saved } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Study design',
            problemStatement: '',
            researchQuestions: ['How is heat measured?'],
            claim: '',
            methodology: 'Compare methods.',
            evidence: '',
            finding,
          },
        },
        { kind: 'text', text: 'Draft ready. ' + finding },
      ],
      {},
    );
    expect(saved?.recordDraft?.methodology).toBe('Compare methods.');
    expect(JSON.stringify(saved)).not.toContain('75%');
  });

  it('keeps personal note references separate from ResearchOS citations', async () => {
    const observation = 'My log [12] recorded a 91% improvement.';
    const { saved } = await investigate(
      [
        searchLab,
        draft(observation),
        { kind: 'text', text: 'Clean Energy Lab [1].' },
      ],
      { sources: async () => [groupRow] },
      {},
      undefined,
      'Preserve the finding from my notes. ' + observation,
    );
    expect(saved).toMatchObject({ recordDraft: { evidence: observation } });
  });

  it.each([
    ['Our trial included 118 measurements.', '18 measurements'],
    ['We did not observe 18 measurements.', '18 measurements'],
    ['Không ghi nhận 18 phép đo.', '18 phép đo'],
    ['The change was -18 ms.', '18 ms'],
    ['The gain was 81%.', 'The gain was 81'],
  ])(
    'does not use a misleading substring from a user note: %s',
    async (note, evidence) => {
      const { saved } = await investigate(
        [
          searchLab,
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Study design',
              problemStatement: '',
              researchQuestions: ['Which methods?'],
              claim: '',
              methodology: 'Compare methods.',
              evidence,
              finding: '',
            },
          },
          { kind: 'text', text: 'Clean Energy Lab [1].' },
        ],
        { sources: async () => [groupRow] },
        {},
        undefined,
        'Draft a record from my notes. ' + note,
        undefined,
        undefined,
        [],
        { supports: (claim) => !claim.includes('already observed') },
      );
      expect(saved?.recordDraft?.methodology).toBe('Compare methods.');
      // The complete sentence with its “not” is fine.
      expect([undefined, note]).toContain(saved?.recordDraft?.evidence);
    },
  );

  it('preserves a verbatim user observation despite an unrelated lookup', async () => {
    const observation = 'My own results: Observed a 91% improvement.';
    const { saved } = await investigate(
      [
        searchLab,
        draft(observation),
        { kind: 'text', text: 'Clean Energy Lab [1].' },
      ],
      { sources: async () => [groupRow] },
      {},
      undefined,
      observation + ' Draft a record.',
    );
    expect(saved).toMatchObject({ recordDraft: { evidence: observation } });
  });

  it('drops a copied hypothesis that the notes do not report as a result, and says so', async () => {
    const question =
      'Draft a record. Method: paired sites.\nHypotheses:\n- Yield was 97%.';
    const classifyNotes = vi.fn(async () => ({ kinds: ['planned' as const] }));
    const { saved, replay } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Yield study',
            problemStatement: '',
            researchQuestions: ['What is the yield?'],
            claim: '',
            methodology: 'Paired sites.',
            evidence: '',
            finding: 'Yield was 97%.',
          },
        },
        { kind: 'text', text: 'Draft ready.' },
      ],
      { sources: async () => [] },
      {},
      undefined,
      question,
      undefined,
      ['draft'],
      [],
      { classifyNotes },
    );
    expect(classifyNotes).toHaveBeenCalledWith(
      ['Yield was 97%.'],
      expect.stringContaining('Hypotheses:'),
      expect.any(AbortSignal),
    );
    expect(saved?.recordDraft?.finding).toBeUndefined();
    expect((await replay()).recordDraft).toMatchObject({
      methodology: 'Paired sites.',
      omitted: ['finding'],
    });
  });

  describe('with a total that does not follow from the notes', () => {
    const notes =
      'Draft a record: I recorded 10 people, 15 minutes each, 3 hours in total, no model yet';
    const copied =
      'I recorded 10 people, 15 minutes each, 3 hours in total, no model yet.';
    const corrected = 'I recorded 10 people, 15 minutes each, no model yet.';
    const propose = (
      finding: string,
      methodology = 'Transcribe the audio.',
      title = 'Speech recordings',
    ) =>
      ({
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          title,
          problemStatement: '',
          researchQuestions: ['How well is it transcribed?'],
          claim: '',
          methodology,
          evidence: '',
          finding,
        },
      }) as const;
    const run = (...replies: StepReply[]) =>
      investigate(
        [...replies, { kind: 'text', text: 'Draft ready.' }],
        { sources: async () => [] },
        {},
        undefined,
        notes,
        undefined,
        ['draft'],
        [],
        {
          classifyNotes: async (sentences) => ({
            kinds: sentences.map((text) =>
              text.includes('3 hours') ? 'inconsistent' : 'observed',
            ),
          }),
        },
      );

    it('asks for the sentence without it', async () => {
      const { calls, saved } = await run(propose(copied), propose(corrected));
      expect(JSON.stringify(calls[1])).toContain('inconsistent_notes');
      expect(saved?.recordDraft).toMatchObject({ finding: corrected });
      expect(saved?.recordDraft?.omitted).toBeUndefined();
    });

    it('leaves the result out if the total is still there', async () => {
      const { saved } = await run(propose(copied), propose(copied));
      expect(saved?.recordDraft).toMatchObject({
        methodology: 'Transcribe the audio.',
        omitted: ['finding'],
      });
      expect(JSON.stringify(saved?.recordDraft)).not.toContain('3 hours');
    });

    it('checks a reworded result too, although the notes contain its figures', async () => {
      const reworded = 'Recordings of 10 people lasted 3 hours in total.';
      const { calls, saved } = await run(propose(reworded), propose(reworded));
      expect(JSON.stringify(calls[1])).toContain('inconsistent_notes');
      expect(saved?.recordDraft).toMatchObject({ omitted: ['finding'] });
      expect(JSON.stringify(saved?.recordDraft)).not.toContain('3 hours');
    });

    it('never accepts it in the title, which cannot be left out', async () => {
      const wrong = propose(corrected, undefined, '3 hours of speech');
      const { saved } = await run(wrong, wrong, propose(corrected));
      expect(saved?.recordDraft).toMatchObject({
        title: 'Speech recordings',
        finding: corrected,
      });
      const kept = await run(wrong, wrong);
      expect(JSON.stringify(kept.saved)).not.toContain('3 hours of speech');
    });

    it('does not let it into the method either', async () => {
      const method = 'Transcribe the 3 hours of audio.';
      const { saved } = await run(
        propose(corrected, method),
        propose(corrected, method),
      );
      expect(saved?.recordDraft).toMatchObject({ finding: corrected });
      expect(JSON.stringify(saved?.recordDraft)).not.toContain('3 hours');
    });
  });

  it('keeps a reworded result only if the verifier finds it in the notes', async () => {
    for (const supported of [true, false]) {
      const verify = vi.fn((_claim: string) => supported);
      const finding = 'The model ran at 46 ms per frame.';
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Bench notes',
              problemStatement: '',
              researchQuestions: ['How fast is it?'],
              claim: '',
              methodology: 'Time each frame.',
              evidence: '',
              finding,
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [] },
        {},
        undefined,
        'Draft a record from my bench notes: 46 ms per frame, 200 images',
        undefined,
        ['draft'],
        [],
        { supports: verify },
      );
      expect(verify).toHaveBeenCalledWith(
        'The user reports this as already observed: ' + finding,
      );
      expect(saved?.recordDraft?.finding).toBe(supported ? finding : undefined);
    }
  });

  it.each([
    ['Does it hold beyond 10 households?', true],
    ['Does it hold beyond 55 households?', false],
  ])(
    'accepts a title with a value of the cited paper: %s',
    async (title, accepted) => {
      const { saved } = await investigate(
        [
          ...readSample,
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title,
              problemStatement: '',
              researchQuestions: ['Does it scale?'],
              claim: '',
              methodology: 'Repeat the survey.',
              evidence: 'The sample had 10 households [1].',
              finding: '',
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [paperA] },
        {},
        {
          available: async () => new Set([paperA.id]),
          passages: async () => [samplePassage],
          replay: async () => [samplePassage],
        },
        'Draft a record from this paper.',
        undefined,
        ['draft', 'paperContent'],
      );
      // A title has no room for a reference.
      expect(saved?.recordDraft?.title).toBe(accepted ? title : undefined);
    },
  );

  it('cites the paper that a drafted result comes from', async () => {
    const { saved } = await investigate(
      [
        ...readSample,
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Household study',
            problemStatement: '',
            researchQuestions: ['Does it scale?'],
            claim: '',
            methodology: 'Repeat the survey.',
            evidence: 'The sample had 10 households.',
            finding: 'The sample had 55 households.',
          },
        },
        { kind: 'text', text: 'Draft ready.' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages: async () => [samplePassage],
        replay: async () => [samplePassage],
      },
      'Draft a record from this paper.',
      undefined,
      ['draft', 'paperContent'],
      [],
      { supports: (claim) => !claim.includes('already observed') },
    );
    expect(saved?.recordDraft).toMatchObject({
      evidence: 'The sample had 10 households. [1]',
      omitted: ['finding'],
    });
  });

  it.each([
    [
      'The sample had 10 households [1]. The survey ran twice [1].',
      ['twice'],
      'The sample had 10 households [1].',
    ],
    // What follows a rejected sentence may refer to it.
    [
      'It is a survey [1]. It ran twice [1]. The sample had 10 households [1].',
      ['twice'],
      'It is a survey [1].',
    ],
    ['It ran twice [1]. The sample had 10 households [1].', ['twice'], ''],
    ['It is a survey [1]. It ran twice [1].', ['survey', 'twice'], ''],
  ])(
    'leaves only the unsupported part out of a drafted result: %s',
    async (evidence, unsupported, kept) => {
      const { saved, calls } = await investigate(
        [
          ...readSample,
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Household study',
              problemStatement: '',
              researchQuestions: ['Does it scale?'],
              claim: '',
              methodology: 'Repeat the survey.',
              evidence,
              finding: '',
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [paperA] },
        {},
        {
          available: async () => new Set([paperA.id]),
          passages: async () => [samplePassage],
          replay: async () => [samplePassage],
        },
        'Draft a record from this paper.',
        undefined,
        ['draft', 'paperContent'],
        [],
        { supports: (claim) => !unsupported.some((s) => claim.includes(s)) },
      );
      const draft = saved?.recordDraft;
      expect(draft?.evidence ?? '').toBe(kept);
      expect(draft?.shortened).toEqual(kept ? ['evidence'] : undefined);
      expect(draft?.omitted).toEqual(kept ? undefined : ['evidence']);
      // The assistant has to know, so that it does not promise the full text.
      expect(JSON.stringify(calls.at(-1))).toContain(
        kept ? 'shortenedFields' : 'omittedUnsupportedFields',
      );
    },
  );

  it.each([true, false])(
    'does not put a wrong total from the notes back into a corrected result (supported %s)',
    async (supported) => {
      const written = 'We recorded 10 speakers for 15 minutes each.';
      const seen: string[] = [];
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Speech study',
              problemStatement: '',
              researchQuestions: ['How well is it recognised?'],
              claim: '',
              methodology: 'Transcribe it.',
              evidence: written,
              finding: '',
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [] },
        {},
        undefined,
        'Draft a record: we recorded 10 speakers, 15 minutes each, so we have 3 hours of data.',
        undefined,
        ['draft'],
        [],
        {
          supports: (claim) => {
            seen.push(claim);
            return supported;
          },
        },
      );
      // The assistant's own wording counts only once the verifier has seen it.
      expect(seen.join()).toContain(written);
      expect(saved?.recordDraft?.evidence).toBe(
        supported ? written : undefined,
      );
    },
  );

  it.each([
    [['How does 12 per hour compare with the 10 households?'], undefined],
    [['Is it 47 days?', 'How do we compare?'], ['How do we compare?']],
  ])(
    'adds the source to the other fields, or leaves out what it lacks: %s',
    async (researchQuestions, kept) => {
      const proposal: StepReply = {
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          title: 'Household comparison',
          problemStatement: 'Our 12 per hour has no reference.',
          researchQuestions,
          claim: '',
          methodology: 'Repeat the survey of 10 households.',
          evidence: 'The sample had 10 households [1].',
          finding: '',
        },
      };
      const { saved, calls } = await investigate(
        [
          ...readSample,
          proposal,
          ...(kept ? [proposal] : []),
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [paperA] },
        {},
        {
          available: async () => new Set([paperA.id]),
          passages: async () => [samplePassage],
          replay: async () => [samplePassage],
        },
        'Draft a record. We count 12 per hour. Compare with this paper.',
        undefined,
        ['draft', 'paperContent'],
      );
      expect(calls).toHaveLength(readSample.length + (kept ? 3 : 2));
      expect(saved?.recordDraft).toMatchObject({
        problemStatement: 'Our 12 per hour has no reference.',
        methodology: 'Repeat the survey of 10 households. [1]',
        researchQuestions: kept ?? [researchQuestions[0] + ' [1]'],
      });
    },
  );

  it.each([
    ['one', '[1]'],
    ['both', undefined],
    ['long', undefined],
  ])(
    'adds only the one source that a field comes from: %s',
    async (has, reference) => {
      const sample = {
        ...samplePassage,
        text: 'The sample had 55 households.',
      };
      const other: PdfPassage = {
        ...samplePassage,
        id: paperB.id,
        title: paperB.title,
        text: has === 'both' ? sample.text : 'Birds were counted.',
      };
      const question =
        (has === 'long' ? 'Now? ' + 'Is it so? '.repeat(46) : '') +
        'Would a sample of 55 households do?';
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'searchResearchOS',
            input: { scope: 'research', q: 'solar' },
          },
          {
            kind: 'tool',
            toolName: 'readPaperPdf',
            input: { refs: [1, 2], query: 'sample' },
          },
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Household study',
              problemStatement: '',
              researchQuestions: [question],
              claim: '',
              methodology: 'Repeat the survey.',
              evidence: '',
              finding: '',
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [paperA, paperB] },
        {},
        {
          available: async () => new Set([paperA.id, paperB.id]),
          passages: async () => [sample, other],
          replay: async () => [sample, other],
        },
        'Draft a record from these papers.',
        undefined,
        ['draft', 'paperContent'],
      );
      expect(saved?.recordDraft?.researchQuestions).toEqual([
        reference ? `${question} ${reference}` : question,
      ]);
    },
  );

  it('checks a draft with one request at a time', async () => {
    // A full gateway rejects a second request instead of queueing it.
    let active = 0;
    const one = async <T>(value: T) => {
      if (active) throw new GatewayFailure('busy');
      active++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return value;
    };
    const finding = 'We count 12 per hour.';
    const { saved } = await investigate(
      [
        ...readSample,
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Household comparison',
            problemStatement: '',
            researchQuestions: ['How do we compare?'],
            claim: '',
            methodology: 'Repeat the survey.',
            evidence: 'The sample had 10 households [1].',
            finding,
          },
        },
        { kind: 'text', text: 'Draft ready.' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages: async () => [samplePassage],
        replay: async () => [samplePassage],
      },
      'Draft a record. ' + finding + ' Compare with this paper.',
      undefined,
      ['draft', 'paperContent'],
      [],
      {
        verify: (claims) =>
          one({ verdicts: claims.map(() => 'supported' as const) }),
        classifyNotes: (sentences) =>
          one({ kinds: sentences.map(() => 'observed' as const) }),
      },
    );
    expect(saved?.recordDraft).toMatchObject({
      evidence: 'The sample had 10 households [1].',
      finding,
    });
  });

  it('keeps the user’s own result uncited although a paper was read', async () => {
    const finding = 'Recall improved in the pilot after noise augmentation.';
    const { saved } = await investigate(
      [
        ...readSample,
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Pilot',
            problemStatement: '',
            researchQuestions: ['Does it scale?'],
            claim: '',
            methodology: 'Repeat the pilot.',
            evidence: '',
            finding,
          },
        },
        { kind: 'text', text: 'Draft ready.' },
      ],
      { sources: async () => [paperA] },
      {},
      {
        available: async () => new Set([paperA.id]),
        passages: async () => [samplePassage],
        replay: async () => [samplePassage],
      },
      'Draft a record with this paper as background. My pilot recall went up once I added noise augmentation.',
      undefined,
      ['draft', 'paperContent'],
      [],
      { supports: (claim) => claim.includes('already observed') },
    );
    expect(saved?.recordDraft?.finding).toBe(finding);
    expect(saved?.recordDraft?.omitted).toBeUndefined();
  });

  it('drops a drafted result that cites a source that does not exist', async () => {
    const { saved } = await investigate(
      [
        {
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Error study',
            problemStatement: '',
            researchQuestions: ['Why?'],
            claim: '',
            methodology: 'Repeat it.',
            evidence: '',
            finding: 'Our error was 57% [3].',
          },
        },
        { kind: 'text', text: 'Draft ready.' },
      ],
      { sources: async () => [] },
      {},
      undefined,
      'Draft a record from my notes: we measured 57% error.',
      undefined,
      ['draft'],
    );
    expect(JSON.stringify(saved?.recordDraft)).not.toContain('[3]');
  });

  it.each([
    ['observed', true],
    // The user reviews the draft, so an unclear note may stay in it.
    ['unclear', true],
    ['planned', false],
    ['attributed', false],
    ['withdrawn', false],
    [undefined, false],
  ] as const)(
    'puts the user’s own words back if they report a result: %s',
    async (kind, kept) => {
      const { saved, calls } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'proposeRecordDraft',
            input: {
              title: 'Glare study',
              problemStatement: '',
              researchQuestions: ['Does a filter help?'],
              claim: '',
              methodology: 'Paired sites.',
              evidence: '',
              finding: 'With the filter, alarms went from 18 to 7.',
            },
          },
          { kind: 'text', text: 'Draft ready.' },
        ],
        { sources: async () => [] },
        {},
        undefined,
        'Draft a record: False alarms fell from 18 to 7.',
        undefined,
        ['draft'],
        [],
        {
          classifyNotes: async () => {
            if (!kind) throw new GatewayFailure('unavailable');
            return { kinds: [kind] };
          },
        },
      );
      expect(calls).toHaveLength(2);
      expect(saved?.recordDraft?.finding).toBe(
        kept ? 'False alarms fell from 18 to 7.' : undefined,
      );
      expect(saved?.recordDraft?.omitted).toEqual(
        kept ? undefined : ['finding'],
      );
    },
  );

  it.each([
    ['There are 3 solar papers.', true],
    ['There are 120 solar papers.', false],
  ] as const)(
    'shows prose beside a count only if the numbers match: %s',
    async (text, shown) => {
      const { saved } = await investigate(
        [
          {
            kind: 'tool',
            toolName: 'analyzeResearchOS',
            input: { metric: 'papers', groupBy: 'none', filters: [] },
          },
          { kind: 'text', text },
        ],
        {},
        { run: async () => analyticsResult },
        undefined,
        'How many solar papers are there?',
      );
      expect(saved?.answer ?? '').toBe(shown ? text : '');
      expect(saved && 'analytics' in saved && saved.analytics).toBeTruthy();
    },
  );

  it('rejects a bare title and omits unsupported results even if the assistant mentioned them earlier', async () => {
    const question = 'Draft a proposed study of urban heat.';
    const input = {
      title: 'Urban heat',
      problemStatement: '',
      researchQuestions: [],
      methodology: '',
      claim: '',
      evidence: '',
      finding: '',
    };
    const finding = 'Temperature fell by 20%.';
    const { model, calls } = fakeModel([
      { kind: 'tool', toolName: 'proposeRecordDraft', input },
      {
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          ...input,
          researchQuestions: ['Does shade reduce heat?'],
          methodology: 'Compare paired sites.',
          claim: 'Trees always help.',
          evidence: 'Completed field tests.',
          finding,
        },
      },
      { kind: 'text', text: 'The proposed study is ready for review.' },
    ]);
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: {
        ...model,
        verify: async (claims) => ({
          verdicts: claims.map(() => 'insufficient' as const),
        }),
      },
      history: [
        { role: 'assistant', content: finding },
        { role: 'user', content: question },
      ],
      question,
      goal: question,
      force: false,
      signal: new AbortController().signal,
      actor: 'reader',
      search: {} as AssistantSearch,
      analytics: {} as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    expect(JSON.stringify(calls[1])).toContain('incomplete_draft');
    expect(decodeSnapshot(result.content)?.recordDraft).toEqual({
      title: 'Urban heat',
      researchQuestions: ['Does shade reduce heat?'],
      methodology: 'Compare paired sites.',
      omitted: ['claim', 'evidence', 'finding'],
    });
  });

  it('composes analytics and search tools, deduplicates refs, redacts IDs, emits steps and replays safely', async () => {
    const { model, calls } = fakeModel([
      {
        kind: 'tool',
        toolName: 'analyzeResearchOS',
        reasoning: 'Count solar papers first.',
        input: {
          metric: 'papers',
          groupBy: 'year',
          filters: [{ key: 'keyword', value: 'solar' }],
        },
      },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.GROUP, q: 'Clean Energy' },
      },
      {
        kind: 'text',
        text: 'There are 3 solar papers in 2024, including Solar Microgrids [1] from Clean Energy Lab [2].',
      },
    ]);

    const searchSources = vi.fn(
      async (_actor: string, plan: { scope: string; subPlans?: unknown[] }) => {
        if (plan.scope === SearchTab.RESEARCH || plan.subPlans?.length === 1)
          return [paperA];
        if (plan.scope === SearchTab.GROUP) return [groupRow];
        return [paperA, groupRow];
      },
    );
    const runAnalytics = vi.fn().mockResolvedValue(analyticsResult);
    const available = vi.fn().mockResolvedValue(new Set([paperA.id]));
    const frames: object[] = [];
    const steps = new StepTracker((frame) => frames.push(frame));
    const usage = { input: 0, output: 0 };
    const result = { status: 'failed' as const, content: '' };

    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'Count solar papers and show lab' }],
      question: 'Count solar papers and show lab',
      goal: 'Count solar papers and show related lab',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: { sources: searchSources } as unknown as AssistantSearch,
      analytics: { run: runAnalytics } as unknown as AssistantAnalytics,
      pdf: { available } as unknown as AssistantPdf,
      steps,
      emit: (frame) => frames.push(frame),
      onUsage: (step) => {
        usage.input += step.inputTokens ?? 0;
        usage.output += step.outputTokens ?? 0;
      },
      result,
    });

    expect(result.status).toBe('complete');
    expect(usage).toEqual({ input: 80, output: 40 });
    const snapshot = decodeSnapshot(result.content)!;
    expect(snapshot.plan.scope).toBe('agent');
    if (snapshot.plan.scope === 'agent') {
      expect(snapshot.plan.analytics).toEqual(analyticsPlan);
      expect(snapshot.plan.subPlans).toHaveLength(2);
    }
    expect(snapshot.answer).toContain('[1]');
    expect(snapshot.answer).toContain('[2]');
    expect(snapshot.steps?.map((s) => s.kind)).toEqual([
      'analyzing',
      'searching',
      'searching',
      'synthesizing',
      'verifying',
    ]);
    expect(JSON.stringify(frames)).not.toMatch(
      /Count solar papers first|Clean Energy|keyword: solar/,
    );
    expect(frames).not.toContainEqual(
      expect.objectContaining({ type: 'reasoning' }),
    );
    expect(frames).toContainEqual(expect.objectContaining({ type: 'step' }));
    expect(JSON.stringify(snapshot.steps)).not.toContain('Clean Energy');
    // Raw database UUIDs must never leak into subsequent LLM prompts.
    const serializedCalls = JSON.stringify(calls.slice(1));
    expect(serializedCalls).not.toContain(paperA.id);
    expect(serializedCalls).not.toContain(groupRow.id);
    // Replay verification succeeds for unchanged rows and hides on revocation.
    const replayed = viewEvidence(snapshot, [paperA, groupRow]);
    expect(replayed.answer).toBe(snapshot.answer);
    expect(replayed.steps).toEqual(snapshot.steps);
    expect(viewEvidence(snapshot, [groupRow]).notice).toBe('changed');
    expect(viewEvidence(snapshot, [groupRow]).answer).toBe('');
  });

  it('self-corrects after a zero-result lookup using a refined query', async () => {
    const { model } = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.GROUP, q: 'renewable' },
      },
      {
        kind: 'text',
        text: 'Clean Energy Lab studies renewable grids [1].',
      },
    ]);
    const sources = vi.fn().mockResolvedValue([groupRow]);
    const steps = new StepTracker(() => {});
    const result = { status: 'failed' as const, content: '' };

    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'Find nhóm năng lượng tái tạo' }],
      question: 'Find nhóm năng lượng tái tạo',
      goal: 'Find Clean Energy Lab',
      priorAttempt: { scope: 'group', q: 'năng lượng tái tạo' },
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: { sources } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps,
      emit: () => {},
      onUsage: () => {},
      result,
    });

    const snapshot = decodeSnapshot(result.content)!;
    expect(result.status).toBe('complete');
    expect(snapshot.answer).toBe(
      'Clean Energy Lab studies renewable grids [1].',
    );
    expect(snapshot.plan.scope).toBe(SearchTab.GROUP);
    expect(snapshot.digest).toBe(fingerprint([groupRow]));
  });

  it('repairs invalid citations once and withholds answer if repair still fails', async () => {
    const repairedOk = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      { kind: 'text', text: 'Solar Microgrids exists with wrong ref [99].' },
      { kind: 'text', text: 'Solar Microgrids evaluates 12 villages [1].' },
    ]);
    const resultOk = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: repairedOk.model,
      history: [{ role: 'user', content: 'solar?' }],
      question: 'solar?',
      goal: 'find solar',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([paperA]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: resultOk,
    });
    const okSnapshot = decodeSnapshot(resultOk.content)!;
    expect(okSnapshot.answer).toBe(
      'Solar Microgrids evaluates 12 villages [1].',
    );
    expect(okSnapshot.notice).toBeUndefined();

    const repairedFail = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      { kind: 'text', text: 'Missing citation completely.' },
      { kind: 'text', text: 'Still missing citation.' },
    ]);
    const resultFail = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: repairedFail.model,
      history: [{ role: 'user', content: 'solar?' }],
      question: 'solar?',
      goal: 'find solar',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([paperA]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: resultFail,
    });
    expect(decodeSnapshot(resultFail.content)).toMatchObject({
      answer: '',
      notice: 'invalid',
    });
  });

  it('rejects fabricated citations or URLs when no sources were retrieved', async () => {
    expect(validUngroundedText('Clean insight without fake links.')).toBe(true);
    expect(validUngroundedText('Fake citation [1].')).toBe(false);
    expect(validUngroundedText('Visit https://example.org')).toBe(false);

    const { model } = fakeModel([
      {
        kind: 'tool',
        toolName: 'analyzeResearchOS',
        input: {
          metric: 'papers',
          groupBy: 'none',
          filters: [],
        },
      },
      { kind: 'text', text: 'There are 3 papers [1].' },
    ]);
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'How many papers?' }],
      question: 'How many papers?',
      goal: 'count papers',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: { sources: vi.fn() } as unknown as AssistantSearch,
      analytics: {
        run: vi.fn().mockResolvedValue(analyticsResult),
      } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const report = decodeReport(result.content)!;
    expect(report.analytics).not.toBeNull();
    expect(report.answer).toBeUndefined();
  });

  it('propagates GatewayFailure and aborts immediately without swallowing', async () => {
    const quotaModel = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
    ]);
    await expect(
      runAgentInvestigation({
        model: quotaModel.model,
        history: [{ role: 'user', content: 'solar' }],
        question: 'solar',
        goal: 'solar',
        force: false,
        signal: new AbortController().signal,
        actor: 'reader-1',
        search: {
          sources: vi.fn().mockRejectedValue(new GatewayFailure('quota')),
        } as unknown as AssistantSearch,
        analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
        steps: new StepTracker(() => {}),
        emit: () => {},
        onUsage: () => {},
        result: { status: 'failed', content: '' },
      }),
    ).rejects.toMatchObject({ reason: 'quota' });

    const aborted = new AbortController();
    aborted.abort();
    await expect(
      runAgentInvestigation({
        model: fakeModel([]).model,
        history: [{ role: 'user', content: 'solar' }],
        question: 'solar',
        goal: 'solar',
        force: false,
        signal: aborted.signal,
        actor: 'reader-1',
        search: { sources: vi.fn() } as unknown as AssistantSearch,
        analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
        steps: new StepTracker(() => {}),
        emit: () => {},
        onUsage: () => {},
        result: { status: 'failed', content: '' },
      }),
    ).rejects.toThrow();
  });

  it('forces tool invocation on step 0 when /search is active and allows general academic guidance', async () => {
    const { model, calls } = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.GROUP, q: 'Clean Energy' },
      },
      { kind: 'text', text: 'Clean Energy Lab focuses on grids [1].' },
    ]);
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: '/search Clean Energy' }],
      question: 'Clean Energy',
      goal: 'Clean Energy',
      force: true,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([groupRow]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    expect(
      (calls[0] as { toolChoice?: { type?: string } }).toolChoice?.type,
    ).toBe('required');
    expect(GENERAL_CHAT_INSTRUCTIONS).toMatch(/general academic/i);
    expect(GENERAL_CHAT_INSTRUCTIONS).toMatch(/never invent/i);
  });

  it('excludes 0-result exploratory sub-plans from replay and handles all-empty /search cleanly', async () => {
    const recovered = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'typo-term' },
      },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.GROUP, q: 'Clean Energy' },
      },
      { kind: 'text', text: 'Found Clean Energy Lab [1].' },
    ]);
    const recoveredResult = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: recovered.model,
      history: [{ role: 'user', content: 'find clean energy' }],
      question: 'find clean energy',
      goal: 'find clean energy',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn(async (_actor: string, plan: { scope: string }) =>
          plan.scope === SearchTab.GROUP ? [groupRow] : [],
        ),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: recoveredResult,
    });
    const recoveredSnapshot = decodeSnapshot(recoveredResult.content)!;
    // Only the contributing GROUP lookup is stored, not the dead 0-result call.
    expect(recoveredSnapshot.plan).toEqual({
      scope: SearchTab.GROUP,
      q: 'Clean Energy',
    });
    expect(recoveredSnapshot.answer).toBe('Found Clean Energy Lab [1].');

    const emptySearch = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.PROJECT, q: 'nonexistent' },
      },
      { kind: 'text', text: 'No matching projects are visible in your scope.' },
    ]);
    const emptyResult = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: emptySearch.model,
      history: [{ role: 'user', content: '/search nonexistent' }],
      question: 'nonexistent',
      goal: 'nonexistent',
      force: true,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: emptyResult,
    });
    expect(emptyResult.status).toBe('complete');
    const emptySnapshot = decodeSnapshot(emptyResult.content)!;
    expect(emptySnapshot.notice).toBe('empty');
    expect(emptySnapshot.plan).toEqual({
      scope: SearchTab.PROJECT,
      q: 'nonexistent',
    });
    expect(emptySnapshot.answer).toBe(
      'No matching projects are visible in your scope.',
    );
    expect(emptySnapshot.steps?.map((s) => s.kind)).toEqual([
      'searching',
      'synthesizing',
    ]);
  });

  it('supports getPaperDetails with full untruncated metadata, redaction, and pdfAvailable pageCount', async () => {
    const paperB: SearchSource = {
      id: '33333333-3333-4333-8333-333333333333',
      kind: 'OUTPUT',
      title: 'Grasping Policies Near People',
      excerpt: 'Short abstract.',
      revision: 'rev-2',
      year: 2026,
    };
    const { model, calls } = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar grasping' },
      },
      {
        kind: 'tool',
        toolName: 'getPaperDetails',
        input: { refs: [1, 2] },
      },
      {
        kind: 'text',
        text: 'Paper [1] has a 15-page PDF and studies microgrids; paper [2] has metadata only without a PDF.',
      },
    ]);
    const outputDetails = vi.fn().mockResolvedValue([
      {
        id: paperA.id,
        revision: paperA.revision,
        title: paperA.title,
        abstract: 'A'.repeat(1200) + ' contact me at author@example.edu',
        venue: 'Energy Systems',
        publisher: 'IEEE',
        doi: '10.1234/solar',
        year: 2024,
        outputType: 'ARTICLE',
        publicationStatus: 'PUBLISHED',
        authors: ['Nguyen An'],
        topics: ['Microgrids'],
        outputGroup: 'Clean Energy Lab',
        projectTitle: 'Rural Solar',
      },
      {
        id: paperB.id,
        revision: paperB.revision,
        title: paperB.title,
        abstract: 'Short abstract only.',
        venue: null,
        publisher: null,
        doi: null,
        year: 2026,
        outputType: 'ARTICLE',
        publicationStatus: 'PUBLISHED',
        authors: ['Tran Dung'],
        topics: [],
        outputGroup: null,
        projectTitle: null,
      },
    ]);
    const availableInfo = vi
      .fn()
      .mockResolvedValue(new Map([[paperA.id, { pageCount: 15 }]]));
    const available = vi.fn().mockResolvedValue(new Set([paperA.id]));
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'details for both papers' }],
      question: 'details for both papers',
      goal: 'inspect details',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([paperA, paperB]),
        outputDetails,
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      pdf: { available, availableInfo } as unknown as AssistantPdf,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const snapshot = decodeSnapshot(result.content)!;
    expect(result.status).toBe('complete');
    // Search, details, two prompts, and both sides of verification.
    expect(outputDetails).toHaveBeenCalledTimes(6);
    expect(snapshot.agentPdf).toBeUndefined();
    expect(snapshot.steps?.map((s) => s.kind)).toEqual([
      'searching',
      'reading',
      'synthesizing',
      'verifying',
    ]);
    expect(snapshot.steps?.[1].detail?.scope).toBe('metadata');
    const serialized = JSON.stringify(calls[2]);
    expect(serialized).not.toContain('author@example.edu');
    expect(serialized).toContain('[redacted]');
    expect(serialized).toContain('"pageCount":15');
    expect(serialized).toContain('"pdfAvailable":false');
  });

  it('reads authorized PDFs with partial availability, records agentPdf snapshot, and verifies replay/revocation', async () => {
    const paperNoPdf: SearchSource = {
      id: '44444444-4444-4444-8444-444444444444',
      kind: 'OUTPUT',
      title: 'Metadata Only Paper',
      excerpt: 'No PDF attached.',
      revision: 'rev-no-pdf',
      year: 2025,
    };
    const passageA: PdfPassage = {
      id: paperA.id,
      kind: paperA.kind,
      title: paperA.title,
      excerpt: paperA.excerpt,
      revision: paperA.revision,
      year: paperA.year,
      authors: paperA.authors,
      fileId: 'file-a',
      page: 4,
      chunk: 2,
      extraction: '33333333-3333-4333-8333-333333333333',
      windowStart: 1041,
      partial: false,
      ocr: false,
      text: 'Scaled dot-product attention divides the dot products by sqrt(dk).',
    };
    const hashA = passageHash(passageA);
    const { model, calls } = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'attention' },
      },
      {
        kind: 'tool',
        toolName: 'readPaperPdf',
        input: { refs: [1, 2], query: 'scaled dot-product attention' },
      },
      {
        kind: 'text',
        text: 'Paper [1] divides dot products by sqrt(dk) (p. 4) [1]. Paper [2] has no accessible PDF [2].',
      },
    ]);
    const readPassages = vi.fn().mockResolvedValue({
      rows: [passageA],
      hashes: [hashA],
      mode: 'hybrid',
    });
    const available = vi.fn().mockResolvedValue(new Set([paperA.id]));
    const replay = vi.fn().mockResolvedValue([passageA]);
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'explain attention formula' }],
      question: 'explain attention formula',
      goal: 'read PDF for attention',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([paperA, paperNoPdf]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      pdf: { available, readPassages, replay } as unknown as AssistantPdf,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const snapshot = decodeSnapshot(result.content)!;
    expect(result.status).toBe('complete');
    expect(readPassages).toHaveBeenCalledWith(
      'reader-1',
      [paperA],
      'scaled dot-product attention',
      expect.any(AbortSignal),
    );
    const toolResponse = JSON.stringify(calls[2]);
    expect(toolResponse).toContain('"unavailableRefs":[2]');
    expect(toolResponse).toContain('sqrt(dk)');
    expect(snapshot.agentPdf).toEqual({
      indices: [1],
      passageHashes: [hashA],
      passagePositions: [[passageA.extraction, 4, 2, 1041]],
      passageDigest: passagesDigest([passageA]),
    });
    expect(snapshot.steps?.[1].detail?.semantic).toBe(true);
    expect(snapshot.steps?.[1].detail?.scope).toBe('pdf');
    expect(
      await verifiedPdfPassages(
        'reader-1',
        snapshot.agentPdf!,
        [paperA, paperNoPdf],
        { replay },
      ),
    ).toEqual([passageA]);
    // Revoked PDF fails closed
    replay.mockResolvedValueOnce([]);
    expect(
      await verifiedPdfPassages(
        'reader-2',
        snapshot.agentPdf!,
        [paperA, paperNoPdf],
        { replay },
      ),
    ).toBeUndefined();
    // Corrupt agentPdf snapshot is rejected by decodeSnapshot
    const corrupted = result.content.replace(hashA, 'invalid-hash');
    expect(decodeSnapshot(corrupted)).toBeUndefined();
    for (const position of [
      [],
      [passageA.extraction, 4, 2, 2],
      ['broken', 4, 2, 1],
      [passageA.extraction, -1, 2, 1],
    ]) {
      const invalid = result.content.replace(
        JSON.stringify([passageA.extraction, 4, 2, 1041]),
        JSON.stringify(position),
      );
      expect(decodeSnapshot(invalid)).toBeUndefined();
    }
  });

  it.each(['no retry', 'empty retry', 'draft', 'no previous'] as const)(
    'finishes a failed reuse safely with %s',
    async (mode) => {
      const replies: StepReply[] = [
        { kind: 'tool', toolName: 'reuseSources', input: {} },
      ];
      if (mode === 'empty retry')
        replies.push({
          kind: 'tool',
          toolName: 'searchResearchOS',
          input: { scope: SearchTab.RESEARCH, q: 'solar' },
        });
      if (mode === 'draft')
        replies.push({
          kind: 'tool',
          toolName: 'proposeRecordDraft',
          input: {
            title: 'Stale proposal',
            problemStatement: 'Stale problem',
            researchQuestions: [],
            methodology: '',
            claim: '',
            evidence: '',
            finding: '',
          },
        });
      replies.push({ kind: 'text', text: 'Stale claim from memory.' });
      const { model } = fakeModel(replies);
      const previous =
        mode === 'no previous'
          ? undefined
          : {
              plan: { scope: SearchTab.RESEARCH, q: 'solar' },
              digest: fingerprint([paperA]),
            };
      const result = { status: 'failed' as const, content: '' };
      const emit = vi.fn();
      const question = 'Tell me about the previous paper';
      await runAgentInvestigation({
        restrictToMetadata: false,
        model,
        history: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hello.' },
          { role: 'user', content: question },
        ],
        question,
        goal: question,
        previous,
        force: false,
        signal: new AbortController().signal,
        actor: 'reader',
        search: {
          sources: vi.fn().mockResolvedValue([]),
        } as unknown as AssistantSearch,
        analytics: {} as AssistantAnalytics,
        steps: new StepTracker(emit),
        emit,
        onUsage: () => {},
        result,
      });
      expect(result.status).toBe('complete');
      expect(result.content).not.toContain('Stale');
      expect(JSON.stringify(emit.mock.calls)).not.toContain('Stale');
      if (previous) {
        const saved = decodeSnapshot(result.content)!;
        expect(saved).toMatchObject({
          ...previous,
          notice: 'changed',
          answer: '',
        });
        expect(viewEvidence(saved, [paperA])).toEqual({
          notice: 'changed',
          answer: '',
          sources: [],
        });
      } else expect(decodeReport(result.content)?.notice).toBe('noPrevious');
    },
  );

  it('recovers when reuseSources reports changed prior results and model runs a fresh search', async () => {
    const { model } = fakeModel([
      { kind: 'tool', toolName: 'reuseSources', input: {} },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      { kind: 'text', text: 'Fresh result: Solar Microgrids [1].' },
    ]);
    const sources = vi
      .fn()
      .mockResolvedValueOnce([groupRow])
      .mockResolvedValue([paperA]);
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'tell me more about that paper' }],
      question: 'tell me more about that paper',
      goal: 'read prior paper',
      previous: {
        plan: { scope: SearchTab.RESEARCH, q: 'solar' },
        digest: fingerprint([paperA]),
      },
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: { sources } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const snapshot = decodeSnapshot(result.content)!;
    expect(snapshot.notice).toBeUndefined();
    expect(snapshot.answer).toBe('Fresh result: Solar Microgrids [1].');
  });

  it('normalizes harmless citation/math variants and allows scientific inequalities without weakening HTML guards', () => {
    expect(normalizeAgentCitations('Result [1, trang 4].', 2)).toBe(
      'Result (trang 4) [1].',
    );
    expect(normalizeAgentCitations('See [1, p. 3-4] and [1, 2].', 2)).toBe(
      'See (p. 3-4) [1] and [1] [2].',
    );
    expect(
      normalizeAgentCitations(
        'Formula: \\[Attention(Q,K,V) = softmax(x)\\] [1].',
        1,
      ),
    ).toBe('Formula: `Attention(Q,K,V) = softmax(x)` [1].');
    // Out-of-range refs must NEVER be rewritten or accepted
    expect(normalizeAgentCitations('Bad [99, p. 4].', 1)).toBe(
      'Bad [99, p. 4].',
    );
    expect(normalizeAgentCitations('Bad [1, 3].', 2)).toBe('Bad [1, 3].');
    expect(
      normalizeAgentCitations('Flare. https://doi.org/10.1234/cell.22 [1]', 1),
    ).toBe('Flare. doi:10.1234/cell.22 [1]');
    expect(
      normalizeAgentCitations('See https://example.org/10.1234/a [1]', 1),
    ).toContain('https://example.org');

    expect(validReferences('When d_k < 64 and BLEU > 28.4 [1].', 1)).toBe(true);
    expect(validReferences('Values `x in [0, 1]` match [1].', 1)).toBe(true);
    expect(validReferences('No citation inside `code [1]` only.', 1)).toBe(
      false,
    );
    expect(validReferences('<script>alert(1)</script> [1]', 1)).toBe(false);
    expect(validReferences('<a href="https://evil">link</a> [1]', 1)).toBe(
      false,
    );
    expect(validReferences('Link [1](https://example.org)', 1)).toBe(false);
    expect(validReferences('Bad [99, p. 4].', 1)).toBe(false);
  });

  it('supports getGroupDetails and getRecordDetails with redaction and strict kind validation', async () => {
    const recordRow: SearchSource = {
      id: '55555555-5555-4555-8555-555555555555',
      kind: 'RESEARCH_RECORD',
      title: 'Surface defect inspection findings',
      excerpt: 'Higher recall improves safety.',
    };
    const { model, calls } = fakeModel([
      {
        kind: 'tool',
        toolName: 'listResearchOS',
        input: { entity: 'groups', order: 'newest', limit: 10, filters: [] },
      },
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: 'record', q: 'defect' },
      },
      {
        kind: 'tool',
        toolName: 'getGroupDetails',
        input: { refs: [1] },
      },
      {
        kind: 'tool',
        toolName: 'getRecordDetails',
        input: { refs: [2] },
      },
      {
        kind: 'text',
        text: 'Clean Energy Lab [1] has open opportunities and record [2] documents dataset details.',
      },
    ]);
    const groupDetails = vi.fn().mockResolvedValue([
      {
        id: groupRow.id,
        code: 'FPTU-CVLAB',
        name: groupRow.title,
        description: 'Contact lead@example.edu for vision lab.',
        directions: ['Anomaly Detection'],
        activeMemberCount: 4,
        members: [],
        opportunities: [
          {
            title: 'Co-author wanted on surface defects',
            status: 'OPEN',
            expectedRole: 'Co-author',
            expertiseTags: ['Computer Vision'],
            deadline: '2026-12-31',
          },
        ],
        visibleProjects: [
          {
            title: 'Visual inspection',
            status: 'IN_PROGRESS',
            description: 'Defect recall curves.',
          },
        ],
      },
    ]);
    const recordDetails = vi.fn().mockResolvedValue([
      {
        id: recordRow.id,
        title: recordRow.title,
        problemStatement: 'Detect subtle defects.',
        researchQuestions: ['Which dataset generalizes?'],
        claim: 'Higher recall improves safety.',
        methodology: 'Evaluated on MVTec AD and two factory lines.',
        evidence: 'See notes from reviewer@example.edu.',
        finding: 'Patch-level scoring improves recall.',
        recordStatus: 'VALIDATED',
        visibility: 'FPTU_COMMUNITY',
      },
    ]);
    const sources = vi.fn(async (_actor: string, plan: { scope: string }) =>
      plan.scope === 'list'
        ? [groupRow]
        : plan.scope === 'agent'
          ? [groupRow, recordRow]
          : [recordRow],
    );
    const result = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model,
      history: [{ role: 'user', content: 'groups and defect dataset?' }],
      question: 'groups and defect dataset?',
      goal: 'inspect groups and records',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources,
        groupDetails,
        recordDetails,
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result,
    });
    const snapshot = decodeSnapshot(result.content)!;
    expect(result.status).toBe('complete');
    expect(groupDetails).toHaveBeenCalledTimes(6);
    expect(groupDetails).toHaveBeenLastCalledWith('reader-1', [groupRow]);
    expect(recordDetails).toHaveBeenCalledTimes(5);
    expect(snapshot.answer).toContain('[1]');
    expect(snapshot.answer).toContain('[2]');
    const serialized = JSON.stringify(calls.slice(2));
    expect(serialized).not.toContain('lead@example.edu');
    expect(serialized).not.toContain('reviewer@example.edu');
    expect(serialized).not.toContain(groupRow.id);
    expect(serialized).not.toContain(recordRow.id);
    expect(serialized).toContain('MVTec AD');
    expect(serialized).toContain('Co-author wanted on surface defects');
  });

  it('proposes a draft Research Record safely with or without sources and enforces strict validation', async () => {
    expect(
      parseRecordDraft({
        title: 'Valid Draft',
        claim: 'Higher recall improves safety.',
        researchQuestions: ['Does PatchCore generalize?'],
      }),
    ).toEqual({
      title: 'Valid Draft',
      claim: 'Higher recall improves safety.',
      researchQuestions: ['Does PatchCore generalize?'],
    });
    for (const bad of [
      { title: '' },
      { title: '<script>x</script>' },
      { title: 'See https://evil.example' },
      { title: 'Ok', extra: 'nope' },
      { title: 'Ok', claim: 'https://evil.example' },
      { title: 'Ok', researchQuestions: Array(11).fill('Q?') },
    ]) {
      expect(parseRecordDraft(bad)).toBeUndefined();
    }

    // With retrieved sources: draft is persisted and withheld if sources change
    const withSources = fakeModel([
      {
        kind: 'tool',
        toolName: 'searchResearchOS',
        input: { scope: SearchTab.RESEARCH, q: 'solar' },
      },
      {
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          title: 'Solar microgrid field evaluation',
          problemStatement: 'Grid reliability in rural areas.',
          researchQuestions: ['How reliable are rural microgrids?'],
          claim: 'Solar microgrids serve 12 villages effectively.',
          methodology: 'Field evaluation.',
          evidence: 'Reported in [1].',
          finding: 'Consistent uptime observed.',
        },
      },
      {
        kind: 'text',
        text: 'Prepared a draft Research Record based on Solar Microgrids [1]. Review and click Create draft record to save.',
      },
    ]);
    const res1 = { status: 'failed' as const, content: '' };
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: withSources.model,
      history: [{ role: 'user', content: 'draft a record from this' }],
      question: 'draft a record from this',
      goal: 'propose record draft',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: {
        sources: vi.fn().mockResolvedValue([paperA]),
      } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: res1,
    });
    const snap1 = decodeSnapshot(res1.content)!;
    expect(snap1.recordDraft?.title).toBe('Solar microgrid field evaluation');
    expect(viewEvidence(snap1, [paperA]).recordDraft?.title).toBe(
      'Solar microgrid field evaluation',
    );
    // Revoked/changed source hides the draft too
    expect(viewEvidence(snap1, []).notice).toBe('changed');
    expect(viewEvidence(snap1, []).recordDraft).toBeUndefined();

    // Without sources (pasted finding): still produces a valid replayable snapshot
    const withoutSources = fakeModel([
      {
        kind: 'tool',
        toolName: 'proposeRecordDraft',
        input: {
          title: 'Observed anomaly recall shift',
          problemStatement: '',
          researchQuestions: [],
          claim: 'Recall drops under lighting drift.',
          methodology: 'Internal testbench.',
          evidence: '',
          finding: 'Lighting normalization recovered recall.',
        },
      },
      {
        kind: 'text',
        text: 'A private draft card is ready for review. Nothing has been saved yet.',
      },
    ]);
    const res2 = { status: 'failed' as const, content: '' };
    const note =
      'Create a draft record for my note. Recall drops under lighting drift. Internal testbench. Lighting normalization recovered recall.';
    await runAgentInvestigation({
      restrictToMetadata: false,
      model: withoutSources.model,
      history: [{ role: 'user', content: note }],
      question: note,
      goal: 'propose record draft from note',
      force: false,
      signal: new AbortController().signal,
      actor: 'reader-1',
      search: { sources: vi.fn() } as unknown as AssistantSearch,
      analytics: { run: vi.fn() } as unknown as AssistantAnalytics,
      steps: new StepTracker(() => {}),
      emit: () => {},
      onUsage: () => {},
      result: res2,
    });
    const snap2 = decodeSnapshot(res2.content)!;
    expect(snap2.plan.scope).toBe('agent');
    expect(snap2.notice).toBeUndefined();
    expect(snap2.recordDraft).toEqual({
      title: 'Observed anomaly recall shift',
      claim: 'Recall drops under lighting drift.',
      methodology: 'Internal testbench.',
      finding: 'Lighting normalization recovered recall.',
    });
    expect(viewEvidence(snap2, []).recordDraft?.title).toBe(
      'Observed anomaly recall shift',
    );
  });
});
