import { expect, it } from 'vitest';
import {
  parseListAlternatives,
  parseListCall,
  parseStoredList,
  listContext,
} from './list-plan.js';
import { randomUUID } from 'node:crypto';

const input = { entity: 'papers', order: 'random', limit: 5, filters: [] };
const history = [
  { role: 'user' as const, content: 'Tìm random 5 bài báo trong hệ thống' },
];
it('lists without a topic and keeps pagination state server-side', () => {
  const listing = parseListCall(input, history)!;
  expect(listing).toEqual({
    entity: 'papers',
    order: 'random',
    limit: 5,
    keyword: null,
    hasPdf: null,
    status: null,
    fromYear: null,
    toYear: null,
  });
  const saved = { ...listing, seed: randomUUID(), offset: 5 };
  expect(parseStoredList(saved)).toEqual(saved);
  expect(listContext(saved)).toEqual(listing);
  for (const bad of [
    { seed: 'x' },
    { offset: -1 },
    { order: 'sql' },
    { limit: 0 },
    { actor: 'other' },
    { hasPdf: 'true' },
  ])
    expect(parseStoredList({ ...saved, ...bad })).toBeUndefined();
});
it('shares filter provenance and year boundaries with analytics', () => {
  const filters = [
    { key: 'afterYear', value: '2020' },
    { key: 'keyword', value: 'Solar' },
    { key: 'status', value: 'IN_PROGRESS' },
  ];
  const request = { ...input, entity: 'projects', filters };
  expect(parseListCall(request, history)).toBeUndefined();
  expect(
    parseListCall(request, [
      { role: 'user', content: 'Ongoing Solar projects after 2020' },
    ]),
  ).toMatchObject({ keyword: 'Solar', fromYear: 2021, status: 'IN_PROGRESS' });
  expect(
    parseListCall(
      { ...input, filters: [{ key: 'hasPdf', value: 'false' }] },
      history,
    ),
  ).toMatchObject({ hasPdf: false });
});
it('rejects unauthorized constraints, hidden fields, duplicate filters and invalid counts', () => {
  const pdf = { key: 'hasPdf', value: 'true' };
  for (const bad of [
    { seed: 'bad' },
    { limit: 26 },
    { limit: 1.2 },
    { limit: -1 },
    { entity: 'projects', filters: [pdf] },
    { filters: [pdf, pdf] },
    { filters: [{ key: 'status', value: 'ON_HOLD' }] },
    { filters: [{ key: 'unread', value: 'true' }] },
    { entity: 'groups', filters: [{ key: 'status', value: 'OPEN' }] },
    { entity: 'groups', filters: [pdf] },
    { entity: 'opportunities', filters: [pdf] },
    { entity: 'opportunities', filters: [{ key: 'status', value: 'DRAFT' }] },
    {
      entity: 'opportunities',
      filters: [{ key: 'status', value: 'IN_PROGRESS' }],
    },
  ])
    expect(parseListCall({ ...input, ...bad }, history)).toBeUndefined();
});
it.each(['OPEN', 'CLOSED', 'FILLED', 'EXPIRED'])(
  'supports listing active groups and published %s opportunities',
  (status) => {
    expect(
      parseListCall(
        { entity: 'groups', order: 'newest', limit: 0, filters: [] },
        [{ role: 'user', content: 'List all research groups' }],
      ),
    ).toMatchObject({ entity: 'groups', order: 'newest', status: null });
    expect(
      parseListCall(
        {
          entity: 'opportunities',
          order: 'newest',
          limit: 10,
          filters: [{ key: 'status', value: status }],
        },
        [{ role: 'user', content: `Show ${status} opportunities` }],
      ),
    ).toMatchObject({ entity: 'opportunities', status, limit: 10 });
  },
);

it('expands one alternative dimension and keeps all shared limits and permissions', () => {
  const context = [
    {
      role: 'user' as const,
      content:
        'Filled or closed field vacancies after 2021. Ongoing projects about soil or algae.',
    },
  ];
  const request = {
    entity: 'opportunities',
    order: 'newest',
    limit: 0,
    filters: [
      { key: 'status', value: 'FILLED' },
      { key: 'keyword', value: 'field' },
      { key: 'status', value: 'CLOSED' },
      { key: 'afterYear', value: '2021' },
    ],
  };
  expect(parseListCall(request, context)).toBeUndefined();
  expect(parseListAlternatives(request, context)).toMatchObject([
    { status: 'FILLED', keyword: 'field', fromYear: 2022 },
    { status: 'CLOSED', keyword: 'field', fromYear: 2022 },
  ]);
  const keywords = ['soil', 'algae'].map((value) => ({
    key: 'keyword',
    value,
  }));
  expect(
    parseListAlternatives(
      {
        ...request,
        entity: 'projects',
        filters: [...keywords, { key: 'status', value: 'IN_PROGRESS' }],
      },
      context,
    ),
  ).toMatchObject([
    { status: 'IN_PROGRESS', keyword: 'soil' },
    { status: 'IN_PROGRESS', keyword: 'algae' },
  ]);
  for (const patch of [
    { order: 'random' },
    { limit: 3 },
    { actor: 'other' },
    { filters: [...request.filters, { key: 'status', value: 'DRAFT' }] },
    { filters: [...request.filters, ...keywords] },
    { filters: [...keywords, { key: 'keyword', value: 'x\ny' }] },
    { filters: [keywords[0], keywords[0]] },
    { filters: [{ key: 'status', value: 'FILLED' }, null] },
  ])
    expect(
      parseListAlternatives({ ...request, ...patch }, context),
    ).toBeUndefined();
});

it.each([
  ['lab nào làm vật liệu hành tinh?', 'planetary materials'],
  ["the journals of Eva Flare's papers", 'Eva Flare'],
  ['who at Echo Lab does opinion mining?', 'sentiment analysis'],
])('accepts a translated or related keyword for a list: %s', (text, value) => {
  const input = {
    entity: 'groups',
    order: 'newest',
    limit: 0,
    filters: [{ key: 'keyword', value }],
  };
  expect(parseListCall(input, [{ role: 'user', content: text }])).toMatchObject(
    { keyword: value },
  );
});

it('does not let a year in as a keyword unless the user gave it', () => {
  const list = (text: string) =>
    parseListCall(
      {
        entity: 'papers',
        order: 'newest',
        limit: 0,
        filters: [{ key: 'keyword', value: '2024' }],
      },
      [{ role: 'user', content: text }],
    );
  expect(list('show me recent papers')).toBeUndefined();
  expect(list('papers of 2024')).toMatchObject({ keyword: '2024' });
});
