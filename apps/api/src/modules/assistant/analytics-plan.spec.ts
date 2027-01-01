import { limits } from './assistant-limits.js';
import { it, expect, vi } from 'vitest';
import {
  parseAnalytics,
  parseAnalyticsCall,
  type AnalyticsPlan,
} from './analytics-plan.js';
import {
  encodeReport,
  decodeReport,
  reportEvidence,
} from './analytics-report.js';

const base: AnalyticsPlan = {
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
const count = { metric: 'papers', groupBy: 'none', filters: [] };
const history = [
  {
    role: 'user',
    content: 'Count from 2020 to 2024 on MƯA by Taylor Example in Sample Lab',
  },
] as const;
it('requires whole phrases from the conversation for literal filters', () => {
  const call = { ...count, filters: [{ key: 'keyword', value: 'all' }] };
  expect(
    parseAnalyticsCall(call, [
      { role: 'user', content: 'How many groups are there altogether?' },
    ]),
  ).toBeUndefined();
  expect(
    parseAnalyticsCall(call, [
      { role: 'user', content: 'Count titles containing “all”' },
    ])?.keyword,
  ).toBe('all');
  expect(
    parseAnalyticsCall(
      { ...count, filters: [{ key: 'authorName', value: 'Taylor' }] },
      [{ role: 'assistant', content: 'Taylor' }],
    ),
  ).toBeUndefined();
  const saved = { ...base, keyword: 'all' };
  expect(
    parseAnalyticsCall(call, [
      { role: 'assistant', content: JSON.stringify(saved) },
    ]),
  ).toEqual(saved);
});
it('expands only explicitly requested filters and keeps stored reports compatible', () => {
  expect(parseAnalyticsCall(count, history)).toEqual(base);
  expect(
    parseAnalyticsCall(
      {
        ...count,
        groupBy: 'author',
        filters: [
          { key: 'fromYear', value: '2020' },
          { key: 'toYear', value: '2024' },
          { key: 'minimum', value: '2' },
          { key: 'activeProject', value: 'true' },
          { key: 'limit', value: '4' },
          { key: 'keyword', value: 'mưa' },
          { key: 'authorName', value: 'Taylor Example' },
          { key: 'groupName', value: 'Sample Lab' },
        ],
      },
      history,
    ),
  ).toEqual({
    ...base,
    groupBy: 'author',
    fromYear: 2020,
    toYear: 2024,
    minimum: 2,
    activeProject: true,
    limit: 4,
    keyword: 'mưa',
    authorName: 'Taylor Example',
    groupName: 'Sample Lab',
  });
  expect(parseAnalytics(count)).toBeUndefined();
  expect(parseAnalyticsCall(base, history)).toBeUndefined();
  const report = { question: 'Count?', analytics: base };
  expect(decodeReport(encodeReport(report))).toEqual(report);
});
const year = { key: 'fromYear', value: '2024' };
it('converts literal exclusive years without changing saved report filters', () => {
  const before = { key: 'beforeYear', value: '2019' };
  const after = { key: 'afterYear', value: '2012' };
  const turns = [{ role: 'user', content: 'Sau 2012 và trước 2019' }] as const;
  const saved = { ...base, fromYear: 2013, toYear: 2018 };
  expect(
    parseAnalyticsCall({ ...count, filters: [before, after] }, turns),
  ).toEqual(saved);
  expect(parseAnalyticsCall({ ...count, filters: [before] }, turns)).toEqual({
    ...base,
    toYear: 2018,
  });
  expect(parseAnalyticsCall({ ...count, filters: [after] }, turns)).toEqual({
    ...base,
    fromYear: 2013,
  });
  expect(parseAnalytics(saved)).toEqual(saved);
  expect(parseAnalytics({ ...saved, beforeYear: 2019 })).toBeUndefined();
  for (const filters of [
    [before, before],
    [before, { key: 'toYear', value: '2019' }],
    [after, { key: 'fromYear', value: '2012' }],
    [{ key: 'toYear', value: '2018' }],
    [before, { key: 'fromYear', value: '2016' }],
    [
      { ...after, value: '2019' },
      { ...before, value: '2012' },
    ],
    [{ ...before, value: '2017' }],
  ])
    expect(parseAnalyticsCall({ ...count, filters }, turns)).toBeUndefined();
  for (const [key, value] of [
    ['beforeYear', '1000'],
    ['afterYear', '9999'],
  ]) {
    expect(
      parseAnalyticsCall({ ...count, filters: [{ key, value }] }, [
        { role: 'user', content: value },
      ]),
    ).toBeUndefined();
  }
  expect(
    parseAnalyticsCall({ ...count, filters: [before] }, [
      { role: 'assistant', content: 'before 2019' },
    ]),
  ).toBeUndefined();
});
it('rejects invented years, accepts prior plans and requires a user quote for relative dates', () => {
  const call = { ...count, filters: [year, { key: 'toYear', value: '2026' }] };
  const turns = [
    { role: 'user', content: 'Có tất cả bao nhiêu bài báo?' },
  ] as const;
  expect(parseAnalyticsCall(call, turns)).toBeUndefined();
  expect(
    parseAnalyticsCall(call, [
      { role: 'assistant', content: '2024-2026' },
      ...turns,
    ]),
  ).toBeUndefined();
  expect(
    parseAnalyticsCall(call, [{ role: 'user', content: '12024 to 2026' }]),
  ).toBeUndefined();
  const analytics = { ...base, fromYear: 2024, toYear: 2026 };
  expect(
    parseAnalyticsCall(call, [
      { role: 'assistant', content: JSON.stringify(analytics) },
      ...turns,
    ]),
  ).toEqual(analytics);
  const period = { key: 'period', value: '3 năm gần đây' };
  const relative = { ...call, filters: [...call.filters, period] };
  expect(parseAnalyticsCall(relative, turns)).toBeUndefined();
  const window = [{ role: 'user', content: 'Thống kê 3 năm gần đây' }] as const;
  expect(parseAnalyticsCall(relative, window)).toEqual(analytics);
  expect(
    parseAnalyticsCall({ ...count, filters: [period] }, window),
  ).toBeUndefined();
});
it.each([
  { filters: undefined },
  { filters: null },
  { filters: [null] },
  { actor: 'other' },
  { filters: [year, year] },
  { filters: [{ ...year, actor: 'other' }] },
  { filters: [{ key: '__proto__', value: 'bad' }] },
  { filters: [{ key: 'activeProject', value: 'yes' }] },
  { filters: [{ key: 'keyword', value: ' NULL ' }] },
  { filters: [{ key: 'keyword', value: '' }] },
  { filters: [{ key: 'minimum', value: '2' }] },
  { filters: [{ key: 'limit', value: '1000' }] },
  { filters: [year, { key: 'toYear', value: '2021' }] },
  ...[null, 2024, '2024.5', '0', '1e3', '02024', '2024x'].map((value) => ({
    filters: [{ ...year, value }],
  })),
])(
  'rejects malformed tool filters without silently broadening the query %j',
  (override) => {
    expect(
      parseAnalyticsCall({ ...count, ...override }, history),
    ).toBeUndefined();
  },
);
it.each([
  { keyword: 'thống kê Bayes', groupBy: 'year' },
  { keyword: 'solar', fromYear: 2024, toYear: 2024 },
  { metric: 'projects', groupBy: 'researcher', limit: 5 },
  { metric: 'outputs', groupBy: 'year', fromYear: 2022, toYear: 2024 },
  { metric: 'records', keyword: 'observations' },
])('preserves the supplied validated tool plan: %j', (override) => {
  const plan = { ...base, ...override };
  expect(parseAnalytics(plan)).toEqual(plan);
});
it.each([
  { actor: 'spoof' },
  { keyword: 'x; SELECT' },
  { groupBy: 'researcher' },
  { limit: limits.analyticsRows + 1 },
  { metric: 'projects', groupBy: 'author' },
  { metric: 'projects', fromYear: 2025 },
  { minimum: 2 },
  { fromYear: 2025, toYear: 2024 },
  { activeProject: true },
  { metric: 'groups', authorName: 'Alice' },
  { keyword: undefined },
  { metric: 'users' },
])('rejects invalid plan %j', (override) => {
  const analytics = { ...base, ...override };
  expect(parseAnalytics(analytics)).toBeUndefined();
  expect(
    decodeReport(
      encodeReport({ question: 'test', analytics: analytics as AnalyticsPlan }),
    ),
  ).toBeUndefined();
});
it('supports a bounded author ranking with a project membership condition', () => {
  const analytics = {
    ...base,
    groupBy: 'author',
    minimum: 2,
    activeProject: true,
    limit: 5,
  };
  expect(parseAnalytics(analytics)).toEqual(analytics);
});
it('does not query for unsupported metrics', async () => {
  const execute = vi.fn();
  expect(
    await reportEvidence({ question: 'average?', analytics: null }, execute),
  ).toMatchObject({ notice: 'unsupported' });
  expect(execute).not.toHaveBeenCalled();
});

it('takes a counted name only from the user or whole retrieved names', () => {
  const call = (
    text: string,
    key: string,
    value: string,
    shown?: Parameters<typeof parseAnalyticsCall>[2],
    before: Parameters<typeof parseAnalyticsCall>[1] = [],
  ) =>
    parseAnalyticsCall(
      { metric: 'papers', groupBy: 'none', filters: [{ key, value }] },
      [...before, { role: 'user', content: text }],
      shown,
    );
  const ask = 'How many papers does the author have?';
  const shown = { authorName: ['Eva Flare', ' An Lumen'], groupName: ['Lab'] };
  expect(call(ask, 'authorName', 'Eva Flare')).toBeUndefined();
  expect(call(ask, 'authorName', 'Eva Flare', shown)).toBeTruthy();
  expect(call(ask, 'authorName', 'An Lumen', shown)).toBeTruthy();
  expect(call(ask, 'authorName', 'Eva', shown)).toBeUndefined();
  expect(call(ask, 'keyword', 'Eva Flare', shown)).toBeUndefined();
  expect(call("Eva Flare's papers", 'authorName', 'Eva Flare')).toBeTruthy();
  expect(call('Eva Flareson', 'authorName', 'Eva Flare')).toBeUndefined();
  expect(call("don't count", 'keyword', 'don')).toBeUndefined();
  // The model chose this list keyword, not the user.
  const listed = (content: string) => [
    { role: 'user' as const, content },
    {
      role: 'assistant' as const,
      content: JSON.stringify({
        scope: 'list',
        listing: { keyword: 'quantum', fromYear: null, toYear: null },
      }),
    },
  ];
  const total = 'How many papers are there in total?';
  expect(
    call(total, 'keyword', 'quantum', {}, listed('show some papers')),
  ).toBeUndefined();
  expect(
    call(total, 'keyword', 'quantum', {}, listed('quantum papers')),
  ).toBeTruthy();
});
