import { expect, it } from 'vitest';
import {
  pdfSubqueries,
  rankPdfAspects,
  rankPdfWindows,
} from './pdf-ranking.js';

it('preserves literal clauses in both languages and handles multi-line lists', () => {
  expect(
    pdfSubqueries(
      'How were sites chosen? Which observations were excluded?',
      4,
    ),
  ).toEqual(['How were sites chosen', 'Which observations were excluded']);
  expect(pdfSubqueries('So sánh phương pháp, dữ liệu và kết quả.', 4)).toEqual([
    'So sánh phương pháp',
    'dữ liệu',
    'kết quả.',
  ]);
  expect(
    pdfSubqueries(
      'Đối chiếu:\r\n1. Mẫu\r\n2) Phương pháp\n- Hạn chế\n• Kết quả',
      4,
    ),
  ).toEqual(['Mẫu', 'Phương pháp', 'Hạn chế', 'Kết quả']);
  expect(pdfSubqueries('Recruitment, enrollment, and exclusions', 4)).toEqual([
    'Recruitment',
    'enrollment',
    'exclusions',
  ]);
  expect(pdfSubqueries('Alpha; beta; ALPHA; gamma; delta; epsilon', 4)).toEqual(
    ['Alpha', 'beta', 'gamma', 'delta'],
  );
});

it('uses localized list boundaries without splitting quoted titles or terms', () => {
  expect(
    pdfSubqueries('Compare “Risk and Safety, 2020” or the control arm?', 4),
  ).toEqual(['Compare “Risk and Safety, 2020”', 'the control arm']);
  expect(pdfSubqueries('Chi phí điều trị hoặc chất lượng sống？', 4)).toEqual([
    'Chi phí điều trị',
    'chất lượng sống',
  ]);
  expect(pdfSubqueries('対象者の人数は？調査の期間は？', 4)).toEqual([
    '対象者の人数は',
    '調査の期間は',
  ]);
});

it.each([
  'Summarize the trial.',
  'What happened to Alpha and Beta?',
  'Who wrote "War and Peace" in this study?',
  'Giải thích thuật ngữ “khoa học và công nghệ” trong bài.',
  'What is the adjusted OR for this outcome?',
  'Sai số có dưới 0,5%?',
  'Lặp lại; lặp lại',
  'Why?',
  '',
])('keeps one retrieval for %j', (question) => {
  expect(pdfSubqueries(question, 4)).toEqual([]);
});

it('keeps the hybrid winner, deduplicates clause nominations and breaks ties in the original order', () => {
  const dense = [0.9, 0.8, 0.7, 0.6, 0.5];
  const lexical = [0, 1, 0, 0, 0];
  expect(rankPdfAspects(dense, lexical, [], 4)).toEqual(
    rankPdfWindows(dense, lexical),
  );
  expect(
    rankPdfAspects(
      dense,
      lexical,
      [
        [0, 0, 0, 1, 1],
        [0, 0, 0, 1, 0],
        [0, 0, 0, 0, 1],
      ],
      4,
    ),
  ).toEqual([1, 3, 4, 0, 2]);
  expect(
    rankPdfAspects(
      dense,
      lexical,
      [
        [1, 0, 0, 0, 0],
        [0, 0, 1, 0, 0],
        [0, 0, 0, 1, 0],
        [0, 0, 0, 0, 1],
      ],
      4,
    ),
  ).toEqual([0, 2, 3, 4, 1]);
});
