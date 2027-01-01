import { parseAnalyticsCall } from './analytics-plan.js';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { EVIDENCE_PREFIX, fingerprint } from './assistant-evidence.js';
import { encodeReport } from './analytics-report.js';
import { AssistantStore } from './assistant-store.js';
import { SystemLimitException } from './assistant-reservations.js';

function setup() {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ archived: false }]),
    assistant_conversations: {
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    assistant_messages: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'answer' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    assistant_usage: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn(),
    },
  };
  const db = {
    ...tx,
    $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return {
    store: new AssistantStore(db as unknown as PrismaService),
    query: tx.$queryRaw,
    messages: tx.assistant_messages,
    conversations: tx.assistant_conversations,
    usage: tx.assistant_usage,
  };
}

const send = { content: 'new question', requestId: 'nonce' };

it.each([
  ['Quay lại bài đầu tiên. Ai viết?', false, 'rain'],
  ['Back to the article. Who wrote it?', false, 'rain'],
  ['Quay lại bài trước.', true, undefined],
  ['Back to the papers', false, 'rain'],
  ['Back to the researchers', false, 'Ada'],
  ['Go back to the opportunity', false, 'jobs'],
  ['Go back to the opportunities', false, 'jobs'],
  ['Quay lại các tin tuyển dụng', false, 'jobs'],
  ['Back to the projects and papers', false, undefined],
  ['Back to the groups', false, undefined],
  ['Back to the publications', true, undefined],
  ['What was its purpose?', false, 'buoy'],
] as const)(
  'selects a bounded topic for %s without reusing answer text',
  async (content, ambiguous, selected) => {
    const { store, messages } = setup();
    function pair(scope: string, q: string) {
      return {
        content:
          EVIDENCE_PREFIX +
          JSON.stringify({
            plan: { scope, q },
            digest: q[0].charCodeAt(0).toString(16).repeat(32),
            answer: 'Restricted evidence',
          }),
        reply_to: { content: 'Find ' + q },
      };
    }
    messages.findMany.mockResolvedValueOnce([
      pair('project', 'buoy'),
      pair('research', 'rain'),
      pair('people', 'Ada'),
      pair('opportunity', 'jobs'),
      ...(ambiguous ? [pair('research', 'heat')] : []),
    ]);
    messages.create.mockResolvedValue({ id: 'question', content });
    const turn = await store.start(
      'reader',
      'thread',
      { ...send, content },
      'model',
    );
    expect(turn.previous?.plan.q).toBe(selected);
    expect(JSON.stringify(turn)).not.toContain('Restricted evidence');
  },
);

it.each([
  ['analytics', 'Quay lại bài báo đầu tiên. Ai viết bài này?', false, 'wind'],
  ['unsupported', 'Back to the paper. Who wrote it?', false, 'wind'],
  ['analytics', 'Who wrote it?', false, undefined],
  ['unsupported', 'Quay lại bài báo đầu tiên.', true, undefined],
  ['analytics', 'Back to the paper.', true, undefined],
] as const)(
  'only crosses %s for an explicit, unambiguous topic: %s',
  async (kind, content, multiple, expected) => {
    const { store, messages } = setup();
    const paper = (q: string) => ({
      content:
        EVIDENCE_PREFIX +
        JSON.stringify({
          plan: { scope: 'research', q },
          digest: fingerprint([
            { id: q, kind: 'OUTPUT', title: q, excerpt: '' },
          ]),
          answer: 'Restricted answer',
        }),
      reply_to: { content: 'Find ' + q },
    });
    const question = 'Count projects';
    const report = {
      content: encodeReport({
        question,
        analytics:
          kind === 'analytics'
            ? {
                metric: 'projects',
                groupBy: 'none',
                minimum: 1,
                limit: 10,
                keyword: null,
                fromYear: null,
                toYear: null,
                authorName: null,
                groupName: null,
                activeProject: false,
              }
            : null,
      }),
      reply_to: { content: question },
    };
    messages.create.mockResolvedValue({ id: 'user', content });
    messages.findMany.mockResolvedValueOnce([
      ...(multiple ? [paper('solar')] : []),
      report,
      paper('wind'),
    ]);
    const turn = await store.start(
      'reader',
      'thread',
      { ...send, content },
      'model',
    );
    expect(turn.previous?.plan.q).toBe(expected);
    expect(JSON.stringify(turn.history)).not.toContain('Restricted answer');
  },
);

it('keeps user notes but never selects a source-free draft for reuse', async () => {
  const { store, messages } = setup();
  const content = 'Reuse my previous sources';
  messages.create.mockResolvedValue({ id: 'question', content });
  messages.findMany.mockResolvedValueOnce([
    {
      content:
        EVIDENCE_PREFIX +
        JSON.stringify({
          plan: { scope: 'agent', q: 'propose', subPlans: [] },
          digest: fingerprint([]),
          answer: 'Private reply',
          recordDraft: { title: 'Private proposal' },
        }),
      reply_to: { content: 'Draft from my notes' },
    },
  ]);
  const turn = await store.start(
    'reader',
    'thread',
    { ...send, content },
    'model',
  );
  expect(turn.previous).toBeUndefined();
  expect(turn.history[0].content).toBe('Draft from my notes');
  expect(JSON.stringify(turn)).not.toContain('Private');
});

it.each(['ranked', 'research', 'agent'])(
  'keeps generated %s queries private on changed sources but retains the server replay plan',
  async (scope) => {
    const { store, messages } = setup();
    const secret = 'Synthetic Indigo phrase';
    const plan = {
      scope,
      q: secret,
      ...(scope === 'ranked'
        ? {
            ids: [],
            vi: false,
            order: 'relevance',
            fromYear: null,
            toYear: null,
            hasPdf: null,
            steps: [],
            anchors: [],
          }
        : scope === 'agent'
          ? { subPlans: [{ scope: 'research', q: secret }] }
          : {}),
    };
    const prompt = 'Show me the papers from last year.';
    const content =
      EVIDENCE_PREFIX +
      JSON.stringify({
        plan,
        digest: fingerprint([]),
        answer: '',
        notice: 'changed',
      });
    messages.findMany.mockResolvedValueOnce([
      { role: 'user', id: 'q', content: prompt, status: 'complete' },
      {
        role: 'assistant',
        id: 'reply',
        content,
        status: 'complete',
        reply_to_id: 'q',
      },
    ]);
    const history = await store.messages('reader', 'thread');
    messages.findMany.mockResolvedValueOnce([
      { content, reply_to: { content: prompt } },
    ]);
    messages.create.mockResolvedValueOnce({
      id: 'q2',
      content: 'Who wrote them?',
    });
    const next = await store.start('reader', 'thread', send, 'model');
    expect(next.previous?.plan).toEqual(plan);
    expect(history[1]).toMatchObject({ searchScope: scope, evidence: true });
    expect(JSON.stringify([history, next.history])).not.toContain(secret);
    // The model must know that “them” can refer to items on the screen.
    expect(JSON.parse(next.history.at(-2)!.content).itemsShown).toBe(false);
  },
);

it.each(['research', 'ranked'])(
  'tells the model that a %s turn displayed items, without their titles',
  async (scope) => {
    const { store, messages } = setup();
    const source = { id: 'p', kind: 'OUTPUT', title: 'Hidden', excerpt: '' };
    const plan = {
      scope,
      q: 'wetlands',
      ...(scope === 'ranked' && {
        ids: ['ba6b62d8-1757-4ac1-8eea-64954b61a900'],
        vi: false,
        order: 'relevance',
        fromYear: 2020,
        toYear: 2024,
        hasPdf: null,
        steps: [],
        anchors: [
          { criterion: 'wetlands', field: 'title', start: 0, length: 6 },
        ],
      }),
    };
    messages.create.mockResolvedValue({ id: 'next', content: send.content });
    messages.findMany.mockResolvedValueOnce([
      {
        content:
          EVIDENCE_PREFIX +
          JSON.stringify({ plan, digest: fingerprint([source]), answer: '' }),
        reply_to: { content: 'Find recent wetlands papers' },
      },
    ]);
    const { history } = await store.start('reader', 'thread', send, 'model');
    expect(JSON.parse(history[1].content)).toMatchObject({
      scope,
      itemsShown: true,
    });
    expect(JSON.stringify(history)).not.toContain('Hidden');
    // A follow-up still inherits the years of the ranked turn.
    if (scope === 'ranked')
      expect(
        parseAnalyticsCall(
          {
            metric: 'papers',
            groupBy: 'none',
            filters: [
              { key: 'fromYear', value: '2020' },
              { key: 'toYear', value: '2024' },
            ],
          },
          [...history.slice(0, 2), { role: 'user', content: 'How many?' }],
        ),
      ).toMatchObject({ fromYear: 2020, toYear: 2024 });
  },
);

describe('AssistantStore', () => {
  it('locks the owner then the system and rejects a full month before creating messages', async () => {
    const { store, query, messages, usage } = setup();
    query
      .mockResolvedValueOnce([{ archived: false }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ used: 1n }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ reached: true }]);
    await expect(
      store.start('owner', 'thread', send, 'model', 'pdf', 2, 12),
    ).rejects.toBeInstanceOf(SystemLimitException);
    const [, owner, , system, threshold] = query.mock.calls;
    expect(owner[1]).toBe('owner');
    expect(system[0].join('')).toContain("hashtextextended('assistant:system'");
    expect(threshold[0].join('')).toContain("AT TIME ZONE 'UTC'");
    expect(threshold[0].join('')).not.toContain('owner_id');
    expect(threshold[1]).toBe(11);
    expect(messages.create).not.toHaveBeenCalled();
    expect(usage.createMany).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    'exposes only the shared limit flag (%s)',
    async (reached) => {
      const { store, query } = setup();
      query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ reached }]);
      expect(await store.usage('owner', undefined, 9)).toStrictEqual({
        inputTokens: 0,
        outputTokens: 0,
        unknownCalls: 0,
        unpricedCalls: 0,
        systemLimitReached: reached,
      });
    },
  );
  it.each([send, { retryOf: 'failed', requestId: 'retry' }])(
    'checks the owner-wide limit before creating a turn or retry',
    async (body) => {
      const { store, query, messages, usage } = setup();
      query
        .mockResolvedValueOnce([{ archived: false }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ used: 3n }]);
      await expect(
        store.start('owner', 'thread', body, 'model', 'pdf', 3),
      ).rejects.toMatchObject({ status: 429 });
      const [, lock, count] = query.mock.calls;
      expect(lock[0].join('')).toContain('pg_advisory_xact_lock');
      expect(lock[1]).toBe('owner');
      expect(count[1]).toBe('owner');
      expect(count[0].join('')).toContain("AT TIME ZONE 'UTC'");
      expect(messages.create).not.toHaveBeenCalled();
      expect(usage.createMany).not.toHaveBeenCalled();
    },
  );
  it('admits the last slot and counts incomplete and unpriced requests', async () => {
    const { store, query, messages, usage } = setup();
    query
      .mockResolvedValueOnce([{ archived: false }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ used: 1n }]);
    messages.create.mockResolvedValueOnce({
      id: 'test',
      content: send.content,
    });
    await store.start('owner', 'thread', send, 'model', 'pdf', 2);
    expect(usage.createMany).toHaveBeenCalledTimes(1);
    query.mockResolvedValueOnce(
      [true, false].map((incomplete) => ({
        model: 'fixture',
        incomplete,
        calls: 1n,
        inputTokens: 1n,
        outputTokens: 0n,
        meteredCalls: 1n,
      })),
    );
    expect(await store.usage('owner', 2)).toMatchObject({
      monthlyLimit: 2,
      monthlyUsed: 2,
      unknownCalls: 1,
    });
  });
  it('rejects a PDF selection when another tab has replaced the search and omits PDF evidence from later model context', async () => {
    const { store, messages, usage } = setup();
    const plan = { scope: 'research', q: 'AI' },
      digest = fingerprint([]);
    const search = {
      id: 'latest',
      content:
        EVIDENCE_PREFIX + JSON.stringify({ plan, digest, answer: 'summary' }),
      reply_to: { content: 'find AI papers' },
    };
    const prompt = '/pdf ba6b62d8-1757-4ac1-8eea-64954b61a900 [1] Summarize';
    messages.create.mockResolvedValueOnce({ id: 'x', content: prompt });
    messages.findMany.mockResolvedValueOnce([search]);
    await expect(
      store.start('reader', 'thread', { ...send, content: prompt }, 'model'),
    ).rejects.toThrow(ConflictException);
    messages.create.mockResolvedValueOnce({ id: 'pdf', content: prompt });
    messages.findMany.mockResolvedValueOnce([
      { ...search, id: 'ba6b62d8-1757-4ac1-8eea-64954b61a900' },
    ]);
    const pdf = await store.start(
      'reader',
      'thread',
      { ...send, content: prompt },
      'default',
      'special',
    );
    expect(pdf.usePdf).toBe(true);
    expect(usage.createMany.mock.calls.at(-1)?.[0].data).toMatchObject([
      { model: 'special' },
    ]);
    const previousPdf = {
      content:
        EVIDENCE_PREFIX +
        JSON.stringify({
          plan,
          digest,
          answer: 'Hidden result',
          pdf: { question: 'Summarize', indices: [1], passageDigest: digest },
        }),
      reply_to: { content: prompt },
    };
    for (const position of [1, 2]) {
      const follow = prompt.replace('[1] Summarize', '[' + position + '] Why?');
      messages.create.mockResolvedValueOnce({ id: 'follow', content: follow });
      messages.findMany.mockResolvedValueOnce([
        previousPdf,
        { ...search, id: 'ba6b62d8-1757-4ac1-8eea-64954b61a900' },
      ]);
      const continued = await store.start(
        'reader',
        'thread',
        { ...send, content: follow },
        'model',
      );
      expect(continued.previousQuestion).toBe(
        position === 1 ? 'Summarize' : undefined,
      );
      expect(JSON.stringify(continued)).not.toContain('Hidden result');
    }
    messages.create.mockResolvedValueOnce({ id: 'next', content: 'Hello' });
    messages.findMany.mockResolvedValueOnce([previousPdf, search]);
    const next = await store.start('reader', 'thread', send, 'model');
    // The PDF question stays out, so the history has a gap at the end.
    expect(next.gap).toBe(true);
    expect(JSON.stringify(next)).not.toMatch(
      /Hidden result|ba6b62d8|Summarize/,
    );
    expect(next.previous).toEqual({ plan, digest });
  });
  it('exposes only the question to the client and the validated plan to subsequent turns', async () => {
    const { store, messages } = setup();
    const question = 'Count papers',
      analytics = {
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
    const content = encodeReport({ question, analytics });
    messages.findMany.mockResolvedValueOnce([
      { id: 'reply', role: 'assistant', status: 'complete', content },
    ]);
    expect((await store.messages('owner', 'thread'))[0]).toMatchObject({
      content: question,
      analytics: true,
      evidence: true,
    });
    messages.create.mockResolvedValueOnce({ id: 'new', content: send.content });
    messages.findMany.mockResolvedValueOnce([
      { content, reply_to: { content: question } },
    ]);
    const { history, previous } = await store.start(
      'owner',
      'thread',
      send,
      'model',
    );
    expect(previous).toBeUndefined();
    expect(history[1]).toEqual({
      role: 'assistant',
      content: JSON.stringify(analytics),
    });
  });
  it('restricts searches to owned, complete replies and keeps only query context for follow-ups', async () => {
    const { store, messages } = setup();
    await expect(store.searchPlan('other', 'reply')).rejects.toThrow(
      NotFoundException,
    );
    expect(messages.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'reply',
          conversation: { owner_id: 'other' },
          role: 'assistant',
          status: 'complete',
          reply_to: { content: { startsWith: '/search ' } },
        },
      }),
    );
    const content = '{"scope":"project","q":"solar"}';
    messages.findMany.mockResolvedValueOnce([
      { id: 'prompt', role: 'user', content: '/search solar' },
      {
        id: 'reply',
        role: 'assistant',
        reply_to_id: 'prompt',
        status: 'complete',
        content,
      },
    ]);
    expect((await store.messages('owner', 'thread'))[1]).toMatchObject({
      content: 'solar',
      searchScope: 'project',
    });
    messages.create.mockResolvedValueOnce({ id: 'new', content: 'hello' });
    messages.findMany.mockResolvedValueOnce([
      { content, reply_to: { content: '/search solar' } },
    ]);
    expect(
      (await store.start('owner', 'thread', send, 'model')).history,
    ).toEqual([
      { role: 'user', content: '/search solar' },
      { role: 'assistant', content },
      { role: 'user', content: 'hello' },
    ]);
  });

  it('applies the session owner before reading history or modifying a conversation', async () => {
    const { store, query, messages, conversations } = setup();
    await store.list('other');
    expect(conversations.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { owner_id: 'other' } }),
    );
    query.mockResolvedValue([]);
    for (const call of [
      () => store.messages('other', 'thread'),
      () => store.start('other', 'thread', send, 'model'),
      () => store.update('other', 'thread', { archived: true }),
      () => store.remove('other', 'thread'),
    ])
      await expect(call()).rejects.toThrow(NotFoundException);
    expect(query).toHaveBeenCalledWith(expect.any(Array), 'thread', 'other');
    expect(messages.findFirst).not.toHaveBeenCalled();
    expect(conversations.update).not.toHaveBeenCalled();
    expect(conversations.delete).not.toHaveBeenCalled();
  });

  it('refuses archived threads, concurrent sends and deletion during a live stream', async () => {
    const { store, messages, query } = setup();
    query.mockResolvedValueOnce([{ archived: true }]);
    await expect(store.start('owner', 'thread', send, 'model')).rejects.toThrow(
      ConflictException,
    );
    messages.findFirst.mockResolvedValue({
      id: 'running',
      created_at: new Date(),
    });
    await expect(store.start('owner', 'thread', send, 'model')).rejects.toThrow(
      ConflictException,
    );
    await expect(store.remove('owner', 'thread')).rejects.toThrow(
      ConflictException,
    );
    expect(messages.create).not.toHaveBeenCalled();
    expect(messages.updateMany).not.toHaveBeenCalled();
  });

  it('converts an orphan stream to a retryable failure when history is reopened', async () => {
    const { store, messages } = setup();
    messages.findFirst.mockResolvedValue({
      id: 'stale',
      created_at: new Date(0),
    });
    await store.messages('owner', 'thread');
    expect(messages.updateMany).toHaveBeenCalledWith({
      where: { id: 'stale', status: 'streaming' },
      data: { status: 'failed' },
    });
    expect(messages.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { conversation_id: 'thread' },
        orderBy: { position: 'asc' },
      }),
    );
  });

  it('returns only complete pairs in chronological order, trimming whole pairs at the context limit', async () => {
    const { store, messages, usage } = setup();
    messages.create.mockResolvedValueOnce({
      id: 'prompt',
      content: send.content,
    });
    messages.findMany.mockResolvedValue([
      { content: 'B', reply_to: { content: 'b' } },
      { content: 'A', reply_to: { content: 'a' } },
      { content: 'X'.repeat(24000), reply_to: { content: 'x' } },
    ]);
    const turn = await store.start('owner', 'thread', send, 'model');
    expect(turn.gap).toBe(false);
    expect(turn.history.map((t) => t.content)).toEqual([
      'a',
      'A',
      'b',
      'B',
      'new question',
    ]);
    expect(messages.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversation_id: 'thread',
          role: 'assistant',
          status: 'complete',
        },
        take: 10,
      }),
    );
    expect(usage.createMany).toHaveBeenCalledWith({
      data: [
        {
          owner_id: 'owner',
          request_id: 'nonce',
          message_id: 'answer',
          model: 'model',
        },
      ],
      skipDuplicates: true,
    });
  });

  it.each([
    [true, 'New conversation', 'Tìm bài báo về AI'],
    [true, 'Hội thoại mới', 'Tìm bài báo về AI'],
    [true, 'Research notes', undefined],
    [false, 'New conversation', undefined],
  ])(
    'titles only untouched first turns (%s, %s)',
    async (first, title, expected) => {
      const { store, query, messages, conversations } = setup();
      query.mockResolvedValueOnce([{ archived: false, first, title }]);
      const content = '/search Tìm bài báo về AI';
      messages.create.mockResolvedValueOnce({ id: 'prompt', content });
      await store.start('owner', 'thread', { ...send, content }, 'model');
      expect(conversations.update.mock.calls[0][0].data.title).toBe(expected);
    },
  );

  it('keeps source-dependent text out of history, model context and other accounts', async () => {
    const { store, messages } = setup();
    const plan = { scope: 'research', q: 'AI' };
    const digest = fingerprint([]);
    const content =
      EVIDENCE_PREFIX +
      JSON.stringify({ plan, digest, answer: 'Protected [1]' });
    await expect(store.snapshot('other', 'reply')).rejects.toThrow(
      NotFoundException,
    );
    expect(messages.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'reply',
          role: 'assistant',
          status: 'complete',
          conversation: { owner_id: 'other' },
        },
      }),
    );
    messages.findMany.mockResolvedValueOnce([
      {
        role: 'user',
        id: 'q',
        content: 'Find papers about AI',
        status: 'complete',
      },
      {
        role: 'assistant',
        id: 'reply',
        status: 'complete',
        content,
        reply_to_id: 'q',
      },
    ]);
    const history = await store.messages('reader', 'thread');
    expect(history[1]).toMatchObject({
      content: 'AI',
      searchScope: 'research',
      evidence: true,
    });
    messages.findMany.mockResolvedValueOnce([
      { content, reply_to: { content: 'Find papers about AI' } },
    ]);
    messages.create.mockResolvedValueOnce({
      id: 'q2',
      content: 'Who wrote them?',
    });
    const next = await store.start('reader', 'thread', send, 'model');
    // Only the cited numbers survive, never the text.
    expect(next.previous).toEqual({ plan, digest, cited: [1] });
    expect(JSON.stringify([history, next])).not.toContain('Protected');
  });

  it.each([
    ['which of them is newest?', 'unavailable', 'flood'],
    ['which of them is newest?', 'invalid', 'flood'],
    // Another question may be about the sources that are shown.
    ['Who wrote them?', 'unavailable', 'other'],
    // An answered question asked twice is an ordinary follow-up.
    ['which of them is newest?', undefined, 'other'],
  ])(
    'asked %s after a reply with notice %s, reads “them” as the items of %s',
    async (content, notice, q) => {
      const { store, messages } = setup();
      const reply = (topic: string, question: string, rest: object) => ({
        content:
          EVIDENCE_PREFIX +
          JSON.stringify({
            plan: { scope: 'research', q: topic },
            digest: 'a'.repeat(64),
            ...rest,
          }),
        reply_to: { content: question },
      });
      messages.findMany.mockResolvedValueOnce([
        reply('other', 'which of them is newest?', { answer: '', notice }),
        reply('flood', 'Find flood papers', { answer: 'Ten papers [1]' }),
      ]);
      messages.create.mockResolvedValueOnce({ id: 'q3', content });
      const turn = await store.start('reader', 'thread', send, 'model');
      expect(turn.previous?.plan).toMatchObject({ q });
    },
  );

  it('rejects a replayed nonce before the transaction can commit', async () => {
    const { store, usage, conversations, messages } = setup();
    messages.create.mockResolvedValueOnce({
      id: 'prompt',
      content: send.content,
    });
    usage.createMany.mockResolvedValue({ count: 0 });
    await expect(store.start('owner', 'thread', send, 'model')).rejects.toThrow(
      ConflictException,
    );
    expect(conversations.update).not.toHaveBeenCalled();
  });

  it.each(['failed', 'cancelled'])(
    'reuses the prompt for the latest %s reply only',
    async (status) => {
      const { store, messages } = setup();
      const retry = { retryOf: 'old', requestId: 'retry' };
      const pair = {
        id: 'old',
        status,
        reply_to: { id: 'original', content: 'question' },
      };
      messages.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(pair);
      const turn = await store.start('owner', 'thread', retry, 'model');
      expect(turn.history).toEqual([{ role: 'user', content: 'question' }]);
      expect(messages.create).toHaveBeenCalledTimes(1);
      expect(messages.create.mock.calls[0][0].data.reply_to_id).toBe(
        'original',
      );
      messages.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...pair, id: 'newer' });
      await expect(
        store.start('owner', 'thread', retry, 'model'),
      ).rejects.toThrow(ConflictException);
    },
  );

  it.each(['new', 'retry'] as const)(
    'keeps PDFs off for a %s turn without passing the switch to the model',
    async (mode) => {
      const { store, messages } = setup();
      const content = '/nopdf /search Tide gauges';
      messages.create.mockResolvedValue({ id: 'original', content });
      messages.findFirst.mockResolvedValueOnce(null);
      if (mode === 'retry')
        messages.findFirst.mockResolvedValueOnce({
          id: 'old',
          status: 'failed',
          reply_to: { id: 'original', content },
        });
      const turn = await store.start(
        'owner',
        'thread',
        mode === 'retry'
          ? { retryOf: 'old', requestId: 'retry' }
          : { content, requestId: 'new' },
        'model',
      );
      expect(turn.noPdf).toBe(true);
      expect(turn.history).toEqual([
        { role: 'user', content: '/search Tide gauges' },
      ]);
    },
  );

  it('applies the PDF switch to one turn and rejects it without a question', async () => {
    const { store, messages } = setup();
    messages.create.mockResolvedValueOnce({ id: 'q', content: 'And now?' });
    messages.findMany.mockResolvedValueOnce([
      {
        id: 'prior',
        content: 'Prior answer',
        reply_to: { content: '/nopdf Tide gauges' },
      },
    ]);
    const turn = await store.start('owner', 'thread', send, 'model');
    expect(turn.noPdf).toBe(false);
    expect(turn.history).toContainEqual({
      role: 'user',
      content: 'Tide gauges',
    });
    expect(JSON.stringify(turn)).not.toContain('/nopdf');
    messages.create.mockResolvedValueOnce({ id: 'q', content: '/nopdf  ' });
    await expect(
      store.start('owner', 'thread', send, 'model'),
    ).rejects.toThrow();
  });

  it('finalizes a stream only once and distinguishes unreported usage from zero', async () => {
    const { store, usage, messages } = setup();
    const result = {
      status: 'cancelled' as const,
      content: 'partial',
      inputTokens: 0,
    };
    await store.finish('owner', 'answer', result);
    expect(messages.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'answer',
        conversation: { owner_id: 'owner' },
        status: 'streaming',
      },
      data: { status: 'cancelled', content: 'partial' },
    });
    expect(usage.update).toHaveBeenCalledWith({
      where: { message_id: 'answer', owner_id: 'owner' },
      data: { input_tokens: 0, output_tokens: null },
    });
    messages.updateMany.mockResolvedValue({ count: 0 });
    await store.finish('owner', 'answer', {
      status: 'complete',
      content: 'late',
    });
    expect(usage.update).toHaveBeenCalledTimes(1);
  });

  it('attributes backup tokens to the same reserved turn only once', async () => {
    const { store, usage } = setup();
    await store.finish('owner', 'answer', {
      status: 'complete',
      content: 'answer',
      model: 'backup',
      inputTokens: 7,
      outputTokens: 4,
    });
    expect(usage.update).toHaveBeenCalledExactlyOnceWith({
      where: { message_id: 'answer', owner_id: 'owner' },
      data: { model: 'backup', input_tokens: 7, output_tokens: 4 },
    });
    expect(usage.createMany).not.toHaveBeenCalled();
  });

  it('uses UTC month boundaries and the caller for usage accounting', async () => {
    const { store, query } = setup();
    query.mockResolvedValue([
      {
        model: 'model',
        incomplete: true,
        inputTokens: 20n,
        outputTokens: 0n,
        calls: 2n,
        meteredCalls: 1n,
      },
    ]);
    expect(await store.usage('owner')).toEqual({
      inputTokens: 20,
      outputTokens: 0,
      unknownCalls: 2,
      unpricedCalls: 0,
    });
    const [, actor, start, end] = query.mock.calls[0];
    expect(actor).toBe('owner');
    expect(start.toISOString()).toMatch(/-01T00:00:00.000Z$/);
    expect(end.getTime()).toBe(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
    );
  });

  it('separates partial usage, missing prices and zero-token requests across models', async () => {
    const { store, query } = setup();
    const group = {
      model: 'a',
      inputTokens: 100n,
      outputTokens: 20n,
      incomplete: false,
      calls: 1n,
      meteredCalls: 1n,
    };
    query.mockResolvedValue([
      group,
      { ...group, model: 'b' },
      { ...group, model: 'unpriced', calls: 3n, meteredCalls: 2n },
      { ...group, incomplete: true, outputTokens: 0n },
    ]);
    const key = 'ASSISTANT_RATES_USD_PER_MILLION';
    try {
      vi.stubEnv(key, undefined);
      const totals = {
        inputTokens: 400,
        outputTokens: 60,
        unknownCalls: 1,
        unpricedCalls: 4,
      };
      expect(await store.usage('owner')).toStrictEqual(totals);
      vi.stubEnv(
        key,
        '{"a":{"input":1,"output":2},"b":{"input":2,"output":3}}',
      );
      expect(await store.usage('owner')).toStrictEqual({
        ...totals,
        unpricedCalls: 2,
        estimatedUsd: 140 / 1_000_000 + 260 / 1_000_000,
      });
      query.mockResolvedValue([]);
      expect(await store.usage('owner')).toStrictEqual({
        inputTokens: 0,
        outputTokens: 0,
        unknownCalls: 0,
        unpricedCalls: 0,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
it.each(['research', 'all'])(
  'keeps metadataOnly on %s replay without extending model tool arguments',
  async (scope) => {
    const { store, messages } = setup();
    const keyword = { scope, q: 'wetlands' };
    const plan = { ...keyword, metadataOnly: true };
    messages.create.mockResolvedValue({ id: 'next', content: send.content });
    messages.findMany.mockResolvedValueOnce([
      {
        content:
          EVIDENCE_PREFIX +
          JSON.stringify({ plan, digest: fingerprint([]), answer: '' }),
        reply_to: { content: 'Find wetlands, metadata only' },
      },
    ]);
    const turn = await store.start('reader', 'thread', send, 'model');
    expect(turn.previous?.plan).toEqual(plan);
    expect(turn.history[1]).toEqual({
      role: 'assistant',
      content: JSON.stringify({ ...keyword, itemsShown: false }),
    });
  },
);

it('pins list continuation and omits internal state from subsequent model history', async () => {
  const { store, messages } = setup();
  const seed = 'b574f42c-c5e7-43ff-b1ed-edeb20306188';
  const id = 'ba6b62d8-1757-4ac1-8eea-64954b61a900';
  const listing = {
    entity: 'papers',
    order: 'random',
    limit: 5,
    offset: 0,
    seed,
    keyword: null,
    hasPdf: null,
    status: null,
    fromYear: null,
    toYear: null,
  };
  const plan = { scope: 'list', q: '', listing };
  const row = {
    id,
    content:
      EVIDENCE_PREFIX +
      JSON.stringify({
        plan,
        digest: fingerprint([]),
        answer: 'private summary',
      }),
    reply_to: { content: '/more ' + id + ' Xem thêm' },
  };
  const content = '/more ' + id + ' Xem thêm';
  messages.create.mockResolvedValue({ id: 'next', content });
  messages.findMany.mockResolvedValueOnce([{ ...row, id: 'another' }]);
  await expect(
    store.start('reader', 'thread', { ...send, content }, 'model'),
  ).rejects.toThrow(ConflictException);
  messages.findMany.mockResolvedValueOnce([row]);
  const reply = await store.start(
    'reader',
    'thread',
    { ...send, content },
    'model',
  );
  expect(reply.previous?.plan).toEqual(plan);
  const prior = JSON.stringify(reply.history.slice(0, -1));
  expect(prior).toContain('random');
  expect(prior).not.toContain(id);
  expect(prior).not.toContain(seed);
  expect(prior).not.toContain('offset');
  expect(prior).not.toContain('private summary');
});

it('follows up on the last page with items, not on an empty page past the end', async () => {
  const { store, messages } = setup();
  const listing = {
    entity: 'papers',
    order: 'newest',
    limit: 6,
    offset: 0,
    seed: 'b574f42c-c5e7-43ff-b1ed-edeb20306188',
    keyword: 'Prism Lab',
    hasPdf: true,
    status: null,
    fromYear: null,
    toYear: null,
  };
  const shown = { scope: 'list', q: '', listing };
  const pastEnd = {
    scope: 'list',
    q: '',
    listing: { ...listing, offset: 6 },
  };
  const page = (id: string, plan: object, digest: string) => ({
    id,
    content: EVIDENCE_PREFIX + JSON.stringify({ plan, digest, answer: '' }),
    reply_to: { content: 'Tìm bài của Prism Lab có PDF.' },
  });
  messages.create.mockResolvedValue({ id: 'next', content: send.content });
  // Newest first: "show more" found nothing after the first page.
  messages.findMany.mockResolvedValueOnce([
    page('empty', pastEnd, fingerprint([])),
    page('first', shown, 'a'.repeat(64)),
  ]);

  const turn = await store.start('reader', 'thread', send, 'model');

  expect(turn.previous).toMatchObject({ plan: shown, digest: 'a'.repeat(64) });
});

it('keeps ranked filters but never forwards identifiers or evidence to follow-up planning', async () => {
  const { store, messages } = setup();
  const id = 'ba6b62d8-1757-4ac1-8eea-64954b61a900';
  const plan = {
    scope: 'ranked',
    q: 'coastal wetlands',
    ids: [id],
    vi: false,
    fromYear: 2021,
    toYear: null,
    order: 'relevance',
    hasPdf: true,
    steps: ['sensitive step'],
    anchors: [
      {
        criterion: 'sensitive criterion',
        field: 'title',
        start: 0,
        length: 14,
      },
    ],
  };
  messages.create.mockResolvedValue({
    id: 'next',
    content: 'Who wrote the first one?',
  });
  messages.findMany.mockResolvedValueOnce([
    {
      id: 'prior',
      content:
        EVIDENCE_PREFIX +
        JSON.stringify({
          plan,
          digest: fingerprint([]),
          answer: 'sensitive answer',
        }),
      reply_to: { content: 'Papers about wetlands after 2020 with PDFs' },
    },
  ]);
  const turn = await store.start('reader', 'thread', send, 'model');
  expect(turn.previous?.plan).toEqual(plan);
  const history = JSON.stringify(turn.history);
  expect(history).not.toContain(id);
  expect(history).not.toContain('sensitive');
  expect(history).toContain('2021');
  expect(history).toContain('hasPdf');
});
