import { describe, expect, it } from 'vitest';
import { checkMatches, rankingInput } from './discovery-evidence.js';

describe('Discovery evidence selection', () => {
  const question =
    'Rank coral reef restoration papers with a PDF and include authors.';
  const papers = [
    {
      ref: 1,
      title: 'Phục hồi rạn san hô',
      excerpt: 'Thử nghiệm ghép cành san hô trên hai vùng biển.',
    },
    { ref: 2, title: 'Unrelated paper', excerpt: '' },
  ];
  const input = rankingInput(question, papers);

  it('reconstructs exact bilingual text without trusting a copied or translated quote', () => {
    const match = { ref: 1, criterion: 1, evidence: 1 };
    expect(checkMatches({ matches: [match, match] }, input)).toEqual([
      { ref: 1, criterion: question, quote: papers[0].title },
    ]);
    expect(
      checkMatches(
        {
          matches: [
            { ...match, quote: 'Coral reef restoration' },
            { ...match, criterion: 2 },
            { ...match, ref: 2, evidence: 2 },
            { ...match, ref: 0 },
            { ...match, ref: 1.5 },
            { ...match, evidence: '1' },
          ],
        },
        input,
      ),
    ).toEqual([]);
  });

  it('resolves criteria and evidence against the source even for long fields and redactions', () => {
    const prompt = 'Tổng hợp các kết quả. '.repeat(11) + 'So sánh hạn chế.';
    const excerpt =
      'Nghiên cứu thử nghiệm. '.repeat(16) +
      '[redacted] Tổng kết các phát hiện.';
    const long = rankingInput(prompt, [{ ref: 1, title: '', excerpt }]);
    const options = long.papers[0].evidence;
    expect(options.length).toBeGreaterThan(2);
    for (const span of options) {
      expect(excerpt).toContain(span.text);
      expect(span.text).not.toContain('[redacted]');
      expect(span.text.length).toBeLessThanOrEqual(180);
    }
    for (const span of long.criteria) {
      expect(prompt).toContain(span.text);
      expect(span.text.length).toBeLessThanOrEqual(120);
    }
    const last = checkMatches(
      {
        matches: [
          { ref: 1, criterion: long.criteria.length, evidence: options.length },
        ],
      },
      long,
    );
    expect(last[0].quote).toBe('Tổng kết các phát hiện.');
  });
});
