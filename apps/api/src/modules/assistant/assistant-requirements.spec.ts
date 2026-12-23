import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantAnalytics } from './assistant-analytics.js';
import { decodeSnapshot } from './assistant-evidence.js';
import { AssistantProvider } from './assistant-provider.js';
import {
  parseInvestigation,
  requiredEvidenceStep,
  type EvidenceNeed,
} from './assistant-requirements.js';
import type { AssistantSearch } from './assistant-search.js';
import { runTurn } from './assistant-turn.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';
import type { ResearchDiscovery } from './research-discovery.js';

const result = (toolName: string, output: unknown) => ({
  toolResults: [{ toolName, output }],
});
const items = (kind: string, pdfAvailable?: boolean) => ({
  items: [{ ref: 1, kind, pdfAvailable }],
});
const pick = (toolName: string) => ({
  toolChoice: { type: 'tool', toolName },
});

describe('bounded investigation evidence', () => {
  it('only accepts a bounded set of needs and a goal', () => {
    const goal = 'Comparer les méthodes des deux études';
    expect(parseInvestigation({ goal, needs: ['paperContent'] })).toEqual({
      investigate: goal,
      needs: ['paperContent'],
    });
    for (const needs of [
      null,
      ['query'],
      ['draft', 'draft'],
      'paperDetails',
      [{ ref: 1 }],
    ])
      expect(parseInvestigation({ goal, needs })).toBeUndefined();
    expect(parseInvestigation({ goal, needs: [], ref: 1 })).toBeUndefined();
  });

  it.each(['paperContent', 'paperDetails'])(
    'keeps unique verbatim titles from the current question for %s',
    (need) => {
      const question =
        'So sánh “Coastal Forests” với 海岸植物 và coastal forests.';
      const route = {
        goal: 'Compare',
        needs: [need],
        paperTitles: ['Coastal Forests', '海岸植物', 'coastal forests'],
      };
      expect(parseInvestigation(route, question)?.paperTitles).toEqual([
        'Coastal Forests',
        '海岸植物',
      ]);
      expect(
        parseInvestigation(route, 'Compare the two studies above')?.paperTitles,
      ).toEqual([]);
      expect(
        parseInvestigation({ ...route, needs: ['groupDetails'] }, question)
          ?.paperTitles,
      ).toEqual([]);
      expect(
        parseInvestigation(
          { ...route, paperTitles: ['Forest Zones', '海岸植物'] },
          question,
        )?.paperTitles,
      ).toEqual(['海岸植物']);
    },
  );

  it('blocks unsafe title arrays, extra fields and over-budget lookups', () => {
    const route = { goal: 'Compare', needs: ['paperContent'] };
    const longest = 'a'.repeat(100);
    const question = 'One Two Three Four ' + longest;
    for (const paperTitles of [
      'One',
      [1],
      [null],
      [{ title: 'One' }],
      ['Two\nThree'],
      ['??!'],
      ['ab'],
      [longest + 'a'],
      ['One', 'Two', 'Three', 'Four'],
      ['person@example.org'],
      ['https://private.invalid'],
    ])
      expect(
        parseInvestigation({ ...route, paperTitles }, question),
      ).toBeUndefined();
    expect(
      parseInvestigation(
        { ...route, paperTitles: ['One'], actor: 'viewer' },
        question,
      ),
    ).toBeUndefined();
    const titles = ['One', 'Two', longest];
    expect(
      parseInvestigation({ ...route, paperTitles: titles }, question)
        ?.paperTitles,
    ).toEqual(titles);
  });

  it.each<[EvidenceNeed, string, boolean | undefined, string]>([
    ['groupDetails', 'GROUP', undefined, 'getGroupDetails'],
    ['itemContent', 'GROUP', undefined, 'getGroupDetails'],
    ['itemContent', 'PROJECT', undefined, 'getProjectDetails'],
    ['projectDetails', 'PROJECT', undefined, 'getProjectDetails'],
    ['itemContent', 'RESEARCH_RECORD', undefined, 'getRecordDetails'],
    ['itemContent', 'OUTPUT', true, 'readPaperPdf'],
    ['itemContent', 'OUTPUT', false, 'getPaperDetails'],
    ['recordDetails', 'RESEARCH_RECORD', undefined, 'getRecordDetails'],
    ['paperDetails', 'OUTPUT', true, 'getPaperDetails'],
    ['paperContent', 'OUTPUT', true, 'readPaperPdf'],
    ['paperContent', 'OUTPUT', false, 'getPaperDetails'],
  ])(
    'selects %s on a matching %s (pdfAvailable=%s) only once',
    (need, kind, available, tool) => {
      const found = result('reuseSources', items(kind, available));
      expect(requiredEvidenceStep([need], [found])).toEqual(pick(tool));
      expect(
        requiredEvidenceStep(
          [need],
          [found, result(tool, { error: 'unavailable' })],
        ),
      ).toBeUndefined();
    },
  );

  it.each([
    [{ recordStatus: 'DRAFT' }, undefined],
    [{ recordStatus: 'DRAFT', leftOut: ['finding'] }, pick('getRecordDetails')],
  ])('opens a listed item only if its fields were cut: %o', (details, next) => {
    const listed = result('listResearchOS', {
      entity: 'records',
      items: [{ ref: 1, kind: 'RESEARCH_RECORD', details }],
    });
    expect(requiredEvidenceStep(['recordDetails'], [listed])).toEqual(next);
  });

  it('looks for a paper if only other items were found', () => {
    const search = {
      toolChoice: 'required',
      activeTools: ['discoverPapers', 'listResearchOS', 'searchResearchOS'],
    };
    const reused = result('reuseSources', items('RESEARCH_RECORD'));
    const listed = (entity: string) =>
      result('listResearchOS', { entity, items: [] });
    const searched = (scope: string) =>
      result('searchResearchOS', { scope, ...items('RESEARCH_RECORD') });
    for (const need of ['paperContent', 'paperDetails'] as const) {
      expect(requiredEvidenceStep([need], [reused])).toEqual(search);
      expect(
        requiredEvidenceStep([need], [reused, searched('record')]),
      ).toEqual(search);
      // It looked and found none, or it had its chances.
      for (const step of [
        listed('papers'),
        searched('research'),
        searched('all'),
        result('discoverPapers', { items: [] }),
      ])
        expect(requiredEvidenceStep([need], [reused, step])).toBeUndefined();
      expect(
        requiredEvidenceStep(
          [need],
          [reused, listed('groups'), listed('groups')],
        ),
      ).toBeUndefined();
    }
    expect(requiredEvidenceStep(['recordDetails'], [reused])).toEqual(
      pick('getRecordDetails'),
    );
  });

  it('still drafts from notes that match items of several kinds', () => {
    const needs: EvidenceNeed[] = ['draft', 'itemContent'];
    const mixed = result('searchResearchOS', {
      items: [
        { ref: 1, kind: 'OUTPUT', pdfAvailable: true },
        { ref: 2, kind: 'RESEARCH_RECORD' },
      ],
    });
    const again = result('listResearchOS', { items: [] });
    const read = result('readPaperPdf', { count: 1 });
    // The model picks what to read. It gets a limited number of steps for it.
    expect(requiredEvidenceStep(needs, [mixed])).toEqual({
      toolChoice: 'required',
    });
    expect(requiredEvidenceStep(needs, [mixed, read])).toEqual(
      pick('proposeRecordDraft'),
    );
    expect(requiredEvidenceStep(needs, [mixed, again, again])).toEqual(
      pick('proposeRecordDraft'),
    );
    expect(requiredEvidenceStep(['itemContent'], [mixed])).toBeUndefined();
  });

  it('reads the one item looked up for a draft before drafting', () => {
    const paper = result('searchResearchOS', items('OUTPUT', true));
    const read = result('readPaperPdf', { count: 1 });
    expect(requiredEvidenceStep(['draft'], [paper])).toEqual(
      pick('readPaperPdf'),
    );
    expect(requiredEvidenceStep(['draft'], [paper], true)).toEqual(
      pick('getPaperDetails'),
    );
    expect(requiredEvidenceStep(['draft'], [paper, read])).toEqual(
      pick('proposeRecordDraft'),
    );
    // Metadata alone has no figures to put in the draft.
    expect(requiredEvidenceStep(['draft', 'paperDetails'], [paper])).toEqual(
      pick('readPaperPdf'),
    );
    expect(
      requiredEvidenceStep(['draft', 'paperDetails'], [paper], true),
    ).toEqual(pick('getPaperDetails'));
    const drafted = result('proposeRecordDraft', { proposed: true });
    expect(requiredEvidenceStep(['draft'], [paper, drafted])).toBeUndefined();
    const closed = result('searchResearchOS', items('OUTPUT', false));
    const details = result('getPaperDetails', { count: 1 });
    expect(requiredEvidenceStep(['draft'], [closed])).toEqual(
      pick('getPaperDetails'),
    );
    expect(requiredEvidenceStep(['draft'], [closed, details])).toEqual(
      pick('proposeRecordDraft'),
    );
    const people = result('searchResearchOS', items('PROFILE'));
    expect(requiredEvidenceStep(['draft'], [people])).toEqual(
      pick('proposeRecordDraft'),
    );
    // Notes alone need no source.
    expect(requiredEvidenceStep(['draft'], [])).toBeUndefined();
  });

  it('defers tool selection for an ambiguous name and honors source limits after resolving its type', () => {
    const paper = result('searchResearchOS', items('OUTPUT', true));
    const record = result('searchResearchOS', items('RESEARCH_RECORD'));
    expect(
      requiredEvidenceStep(['itemContent'], [paper, record]),
    ).toBeUndefined();
    // A failed calculation says nothing about the sources.
    expect(
      requiredEvidenceStep(
        ['itemContent'],
        [
          paper,
          {
            toolResults: [
              { toolName: 'calculate', output: { error: 'unknown_number' } },
            ],
          },
        ],
        true,
      ),
    ).toEqual(requiredEvidenceStep(['itemContent'], [paper], true));
    expect(requiredEvidenceStep(['itemContent'], [paper], true)).toEqual(
      pick('getPaperDetails'),
    );
    expect(requiredEvidenceStep(['itemContent'], [record], true)).toEqual(
      pick('getRecordDetails'),
    );
  });
  it('never treats empty, changed or unrelated results as permission to read', () => {
    for (const output of [
      { changed: true, items: [] },
      { items: [{ kind: 'OUTPUT', pdfAvailable: true }] },
      { error: 'invalid_parameters' },
    ])
      expect(
        requiredEvidenceStep(
          ['paperContent'],
          [result('reuseSources', output)],
        ),
      ).toBeUndefined();
    const lookup = result('discoverPapers', items('OUTPUT', true));
    expect(requiredEvidenceStep([], [lookup])).toBeUndefined();
    expect(
      requiredEvidenceStep(
        ['paperContent'],
        [result('analyzeResearchOS', lookup.toolResults[0].output)],
      ),
    ).toBeUndefined();
  });

  it('prioritizes body and publication evidence before a draft and lets the agent handle gaps', () => {
    const needs: EvidenceNeed[] = ['draft', 'paperDetails', 'paperContent'];
    const found = result('discoverPapers', items('OUTPUT', true));
    const read = result('readPaperPdf', { count: 1 });
    const details = result('getPaperDetails', { count: 1 });
    expect(requiredEvidenceStep(needs, [found])).toEqual(pick('readPaperPdf'));
    expect(requiredEvidenceStep(needs, [found, read])).toEqual(
      pick('getPaperDetails'),
    );
    expect(requiredEvidenceStep(needs, [found, read, details])).toEqual(
      pick('proposeRecordDraft'),
    );
    expect(
      requiredEvidenceStep(needs, [
        found,
        details,
        result('readPaperPdf', { count: 0 }),
      ]),
    ).toBeUndefined();
    expect(
      requiredEvidenceStep(needs, [
        result('searchResearchOS', items('OUTPUT', false)),
        details,
      ]),
    ).toBeUndefined();
  });
});

afterEach(() => vi.unstubAllGlobals());

it('does not replace an inaccessible DOI with similar papers', async () => {
  const q = 'doi:10.1234/XYZ';
  const saved: Parameters<typeof runTurn>[0]['result'] = {
    status: 'failed',
    content: '',
  };
  const ranked = vi.fn();
  await runTurn({
    model: {
      name: 'fixture',
      language: 'fixture/model',
      route: async () => ({ plan: { scope: SearchTab.RESEARCH, q } }),
      async *stream() {},
    },
    history: [{ role: 'user', content: q }],
    signal: new AbortController().signal,
    actor: 'reader',
    search: { sources: async () => [] } as unknown as AssistantSearch,
    discovery: { ranked } as unknown as ResearchDiscovery,
    analytics: {} as AssistantAnalytics,
    emit: vi.fn(),
    result: saved,
  });
  expect(decodeSnapshot(saved.content)?.notice).toBe('empty');
  expect(ranked).not.toHaveBeenCalled();
});

it('rechecks the lab before sending its details and around verification', async () => {
  const config: Record<string, string> = {
    ASSISTANT_PROTOCOL: 'chat',
    ASSISTANT_MODE: 'gateway',
    ASSISTANT_BASE_URL: 'https://gateway.invalid/v1',
    ASSISTANT_MODEL: 'fixture',
    ASSISTANT_API_KEY: randomUUID(),
  };
  const model = new AssistantProvider({
    get: (key: string) => config[key],
  } as ConfigService).resolve();
  const group = {
    id: randomUUID(),
    title: 'Marine Ecology Lab',
    kind: 'GROUP',
    excerpt: 'Coral monitoring',
  };
  const search = {
    sources: vi.fn(async () => [group]),
    groupDetails: vi.fn(async () => [
      {
        id: group.id,
        name: group.title,
        activeMemberCount: 17,
        members: [],
        directions: [],
        opportunities: [],
        visibleProjects: [],
      },
    ]),
  };
  const calls: unknown[] = [];
  const answer = 'Nhóm có 17 thành viên đang hoạt động [1].';
  const route = {
    goal: 'Số thành viên đang hoạt động',
    needs: ['groupDetails'],
  };
  const fakeCalls = [
    ['investigateResearchOS', route],
    ['searchResearchOS', { scope: 'group', q: group.title }],
    ['getGroupDetails', { refs: [1] }],
  ] as const;
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    if (typeof options.body !== 'string') throw Error('Expected JSON');
    const body = JSON.parse(options.body) as { tool_choice?: unknown };
    const checking = options.body.includes('"checkClaims"');
    const call = checking
      ? ([
          'checkClaims',
          { decisions: [{ id: 1, verdict: 'supported' }] },
        ] as const)
      : options.body.includes('"locateCitations"')
        ? ([
            'locateCitations',
            { decisions: [{ id: 1, tab: 'members' }] },
          ] as const)
        : fakeCalls[calls.length];
    calls.push(body.tool_choice);
    return Response.json({
      id: 'chat_fixture',
      model: 'fixture',
      created: 1,
      choices: [
        {
          index: 0,
          finish_reason: call ? 'tool_calls' : 'stop',
          message: call
            ? {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_' + calls.length,
                    type: 'function',
                    function: {
                      name: call[0],
                      arguments: JSON.stringify(call[1]),
                    },
                  },
                ],
              }
            : { role: 'assistant', content: answer },
        },
      ],
      usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
    });
  });
  const saved: Parameters<typeof runTurn>[0]['result'] = {
    content: '',
    status: 'failed',
  };
  await runTurn({
    model,
    history: [
      {
        role: 'user',
        content: 'Marine Ecology Lab có bao nhiêu thành viên?',
      },
    ],
    signal: new AbortController().signal,
    actor: 'reader',
    search: search as unknown as AssistantSearch,
    analytics: {} as AssistantAnalytics,
    emit: vi.fn(),
    result: saved,
  });
  expect(calls).toHaveLength(6);
  expect(calls[1]).toBe('required');
  expect(calls.at(-4)).toEqual({
    type: 'function',
    function: { name: 'getGroupDetails' },
  });
  // One more than the checks: the people of the lab.
  expect(search.sources).toHaveBeenCalledTimes(7);
  expect(search.sources.mock.calls[1]).toEqual(search.sources.mock.calls[0]);
  expect(search.groupDetails).toHaveBeenCalledWith('reader', [group]);
  expect(decodeSnapshot(saved.content)).toMatchObject({
    answer,
    citationTabs: ['members'],
  });
});
