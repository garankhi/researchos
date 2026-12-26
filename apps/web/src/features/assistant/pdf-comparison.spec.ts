import { expect, it } from 'vitest';
import { comparisonRows } from './pdf-comparison';

const first = {
  kind: 'OUTPUT',
  id: 'a',
  title: 'A',
  fileId: 'file-a',
  page: 3,
  excerpt: '',
};
const second = { ...first, id: 'b', title: 'B', fileId: 'file-b' };
const third = { ...first, id: 'c', title: 'C', fileId: 'file-c' };
const sources = [first, second, { ...first, page: 8 }];
const individual = { text: 'A only', refs: [1, 3] };
const shared = { text: 'Comparison', refs: [2, 3] };

it('keeps untagged claims in one row and preserves the original passage numbers', () => {
  expect(comparisonRows(sources, [shared, individual])).toEqual({
    titles: ['A', 'B'],
    criteria: [
      {
        aspect: 'other',
        cells: [[individual], []],
        shared: [{ titles: ['A', 'B'], claim: shared }],
      },
    ],
  });
});

it('groups by criterion and paper with gaps for each missing or entirely unsupported criterion', () => {
  const a = { ...individual, aspect: 'data' };
  const c = { text: 'C used satellite images', refs: [4], aspect: 'method' };
  const b = { text: 'B used six wells', refs: [2], aspect: 'data' };
  const secondB = {
    text: 'B collected samples in winter',
    refs: [2],
    aspect: 'data',
  };
  const result = comparisonRows(
    [...sources, third],
    [b, c, a, secondB],
    ['data', 'limitations', 'limitations'],
  );
  expect(result).toEqual({
    titles: ['A', 'B', 'C'],
    criteria: [
      { aspect: 'method', cells: [[], [], [c]], shared: [] },
      { aspect: 'data', cells: [[a], [b, secondB], []], shared: [] },
      { aspect: 'limitations', cells: [[], [], []], shared: [] },
    ],
  });
});

it('never presents a two-paper finding as shared by all three', () => {
  const all = { text: 'All three', refs: [4, 3, 2, 1] };
  const pair = { text: 'Some', refs: [4, 3, 1] };
  const result = comparisonRows([...sources, third], [shared, pair, all]);
  expect(result?.criteria[0].shared).toEqual([
    { titles: ['A', 'B'], claim: shared },
    { titles: ['A', 'C'], claim: pair },
    { titles: ['A', 'B', 'C'], claim: all },
  ]);
});

it('keeps unknown labels out of localization and does not infer a criterion', () => {
  const claim = { ...individual, aspect: 'unexpected' };
  expect(comparisonRows(sources, [claim], ['unrecognized'])?.criteria).toEqual([
    { aspect: 'other', cells: [[claim], []], shared: [] },
  ]);
});

it('preserves the plain answer with missing evidence or an unsupported number of papers', () => {
  expect(comparisonRows(sources)).toBeUndefined();
  expect(comparisonRows(sources, [])).toBeUndefined();
  expect(comparisonRows([first, first, first], [individual])).toBeUndefined();
  expect(
    comparisonRows([...sources, third, { ...second, id: 'd' }], [individual]),
  ).toBeUndefined();
  expect(
    comparisonRows([first, { ...second, page: undefined }], [shared]),
  ).toBeUndefined();
  expect(
    comparisonRows([first, { ...second, page: -2 }], [shared]),
  ).toBeUndefined();
});

it.each([0, -1, 1.5, 4])(
  'does not misattribute an invalid reference %i',
  (ref) => {
    expect(
      comparisonRows(sources, [individual, { text: 'Other', refs: [ref] }]),
    ).toBeUndefined();
  },
);
