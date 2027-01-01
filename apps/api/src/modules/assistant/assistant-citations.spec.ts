import { describe, expect, it } from 'vitest';
import { calculate, type CalculationRequest } from './assistant-calculator.js';
import {
  citationConflict,
  citationIssue,
  citeCalculations,
  claimsToVerify,
  fullyCited,
  noteExcerpt,
  quotesNotes,
  sourceFields,
  supportedStart,
  withoutStatement,
  type CitationEvidence,
} from './assistant-citations.js';
import { modelSources } from './assistant-evidence.js';

const evidence: CitationEvidence = {
  sources: modelSources([
    {
      id: 'first',
      kind: 'OUTPUT',
      title: 'Coastal Dynamics',
      excerpt: 'Survey of shorelines',
    },
    {
      id: 'second',
      kind: 'OUTPUT',
      title: 'Mapping Islands',
      excerpt: 'Aerial surveys',
    },
    {
      id: 'call',
      kind: 'OPPORTUNITY',
      title: 'Marine cartographer',
      excerpt: 'Position closed',
    },
    {
      id: 'group',
      kind: 'GROUP',
      title: 'Island Lab',
      excerpt: 'Field research',
    },
  ]),
  details: new Map([
    [
      4,
      { opportunities: [{ title: 'Marine cartographer', status: 'CLOSED' }] },
    ],
  ]),
  pdfPassages: [
    {
      ref: 1,
      page: 2,
      text: 'Glare was a frequent source of errors. Recall was 86.5%.',
    },
    {
      ref: 2,
      page: 7,
      text: 'Recall was 81%. The main cause of errors was fog.',
    },
  ],
};

// Adds what the calculate tool returned earlier in the turn.
function calculated(
  data: CitationEvidence,
  userText: string,
  ...items: Partial<CalculationRequest>[]
): CitationEvidence {
  const earlier = items.map((item) => {
    const result = calculate(
      { expression: '', measures: 'result', refs: [1], constants: [], ...item },
      {
        sources: new Map(
          data.sources.map(({ ref }) => [ref, sourceFields(data, ref)]),
        ),
        totals: (data.catalogueTotals ?? []).map(({ value, ...scope }) => ({
          value,
          scope: JSON.stringify(scope),
        })),
        userText,
        earlier: [],
      },
    );
    if ('error' in result) throw new Error(result.note);
    return result;
  });
  return { ...data, calculations: earlier };
}

describe('claim-level citation conflicts', () => {
  it.each([
    ['Coastal Dynamics has DOI 10.5656/URBAN.2023 [1].', undefined],
    ['Coastal Dynamics [1] has DOI 10.5656/urban.2024.', 'doi_mismatch'],
    ['Coastal Dynamics [1] DOI `10.5656/urban.2024`.', 'doi_mismatch'],
    ['DOI 10.5656/urban.2023 [2].', 'doi_mismatch'],
    ['Coastal Dynamics DOI 10.5656/solar.2024 [1][2].', 'doi_mismatch'],
    ['Mapping Islands [2] DOI 10.5656/solar.2024.', undefined],
    [
      'Coastal Dynamics DOI 10.5656/solar.2024 and Mapping Islands DOI 10.5656/urban.2023 [1][2].',
      'doi_mismatch',
    ],
    [
      'Coastal Dynamics DOI 10.5656/urban.2023 and Mapping Islands DOI 10.5656/solar.2024 [1][2].',
      undefined,
    ],
    [
      'Coastal Dynamics and Mapping Islands have DOIs 10.5656/solar.2024 and 10.5656/urban.2023, respectively [1][2].',
      'doi_mismatch',
    ],
    [
      'Mapping Islands and Coastal Dynamics have DOIs 10.5656/solar.2024 and 10.5656/urban.2023, respectively [1][2].',
      undefined,
    ],
    ['DOI 10.5656/urban.2023 [1], DOI 10.5656/solar.2024 [2].', undefined],
  ] as const)('checks DOI ownership in %s', (answer, issue) => {
    const details = new Map([
      [1, { doi: '10.5656/urban.2023' }],
      [2, { doi: '10.5656/solar.2024' }],
    ]);
    expect(citationConflict(answer, { ...evidence, details })).toBe(issue);
  });

  it('keeps a DOI suffix out of the quantity evidence', () => {
    const details = new Map([[1, { doi: '10.5656/25mm' }]]);
    const data = { ...evidence, details };
    expect(citationIssue('DOI 10.5656/25mm [1].', data)).toBeUndefined();
    expect(citationIssue('Thickness 25 mm [1].', data)).toBe(
      'unsupported_measurement',
    );
  });

  it.each([
    ['Coastal Dynamics [1] (p. 2).', undefined],
    ['Coastal Dynamics [1] (trang **2**).', undefined],
    ['Coastal Dynamics [1] (p. 7).', 'page_mismatch'],
    ['Coastal Dynamics [1](p. 2).', 'invalid_citations'],
    ['Coastal Dynamics [1] (other.md).', 'invalid_citations'],
    ['Coastal Dynamics [1] (https://example.org).', 'invalid_citations'],
    ['Coastal Dynamics [1] reached .81%.', 'unsupported_percentage'],
    ['Coastal Dynamics [1] reached − 86.5%.', 'unsupported_percentage'],
    ['Coastal Dynamics [1] đạt - **86,5**%.', 'unsupported_percentage'],
    ['- 86.5% (p. 2) [1].', undefined],
  ] as const)('checks a measurement after a reference in %s', (text, issue) => {
    expect(citationIssue(text, evidence)).toBe(issue);
  });

  it.each(['(p. 2) [1]', '(trang 2) [1]', '(pp. 2–3) [1]', 'page 2 [1]'])(
    'rejects page evidence that was never read, %s',
    (text) => {
      expect(citationConflict(text, { ...evidence, pdfPassages: [] })).toBe(
        'page_mismatch',
      );
      expect(
        citationConflict(text, { ...evidence, pdfPassages: undefined }),
      ).toBe('page_mismatch');
    },
  );
  it.each([
    ['Coastal Dynamics achieved 86.5% (p. 4) [1]', 'page_mismatch'],
    ['Coastal Dynamics đạt 75% (trang 2) [1]', 'page_mismatch'],
    ['Recall was 86.5% (p. 4) [1][2]', 'page_mismatch'],
    ['Recall was 86.5% (p. 2) [1]', undefined],
    ['Coastal Dynamics đạt 75% (trang 4) [1]', undefined],
    ['86.5% (p. 2) and 75% (p. 4) [1]', undefined],
    ['86.5% (p. 4) and 75% (p. 2) [1]', 'page_mismatch'],
    ['Coastal Dynamics 86.5% (p. 2) and Mapping Islands 81% [1][2]', undefined],
    [
      'Coastal Dynamics đạt 75% (trang 4), Mapping Islands đạt 81% [1][2]',
      undefined,
    ],
    ['Coastal Dynamics 75% and Mapping Islands 81% (p. 7) [1][2]', undefined],
    ['Mapping Islands 81% and Coastal Dynamics 75% (p. 4) [1][2]', undefined],
    [
      'Coastal Dynamics 86.5% (p. 2) and 75% (p. 4), Mapping Islands 81% [1][2]',
      undefined,
    ],
  ] as const)(
    'binds the percentage to its cited page in %s',
    (text, expected) => {
      const source = {
        ...evidence,
        pdfPassages: [
          ...evidence.pdfPassages!,
          { ref: 1, page: 4, text: 'Recall was 75%.' },
        ],
      };
      expect(citationConflict(text, source)).toBe(expected);
    },
  );
  // Only one of two cited works is named. The other goes by its reference.
  it.each([
    ['The map of Mapping Islands shows 81% (p. 7) [2], ours 86.5% (p. 2) [1].'],
    ['Mapping Islands: 81% (p. 7) [2]; bộ kia 86,5% (tr. 2) [1].'],
    ['Mapping Islands: 81% [2] (p. 7); the other set 86.5% [1] (p. 2).'],
    ['Mapping Islands: 81% (p. 7 [2]); the other set 86.5% (p. 2 [1]).'],
    [
      'Mapping Islands: 81% (p. 7) [2]; the other set 86.5% (p. 7) [1].',
      'page_mismatch',
    ],
    [
      'Mapping Islands: 81% (p. 2) [2]; the other set 86.5% (p. 2) [1].',
      'page_mismatch',
    ],
    [
      'Mapping Islands: 81% (p. 2) [1] [2]; the other set 86.5% [1].',
      'page_mismatch',
    ],
    // Here the page can only be meant for the named work.
    ['Mapping Islands [2] reports 86.5% (p. 2) [1].', 'page_mismatch'],
    [
      'Mapping Islands reports 86.5% (p. 2) [1], unlike its earlier 81% [2].',
      'page_mismatch',
    ],
  ])(
    'takes a page from the reference right next to it: %s',
    (text, issue?: string) => {
      expect(citationConflict(text, evidence)).toBe(issue);
    },
  );

  it('requires all pages of a range from the cited work', () => {
    const text = 'Coastal Dynamics (pp. 2–3) [1]';
    expect(citationConflict(text, evidence)).toBe('page_mismatch');
    expect(
      citationConflict(text, {
        ...evidence,
        pdfPassages: [
          ...evidence.pdfPassages!,
          { ref: 1, page: 3, text: 'Field observations' },
        ],
      }),
    ).toBeUndefined();
  });
  it.each([
    [
      'Nhóm **Island Lab** tuyển *Marine cartographer*. [1] [2]',
      'source_title_mismatch',
    ],
    [
      'Island Lab [4]. Cơ hội Marine cartographer [1].',
      'source_title_mismatch',
    ],
    ['Accuracy 81% [1].', 'percentage_mismatch'],
    ['Coastal Dynamics [1] đạt 81%.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] đạt **81**%.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] đạt 81 **%**.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] đạt 81％.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] reached 81\\%.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] reached 81 `%`.', 'percentage_mismatch'],
    ['Coastal Dynamics [1] đạt **81** phần trăm.', 'measurement_mismatch'],
    ['Coastal Dynamics [1] (trang **7**).', 'page_mismatch'],
    [
      '[1] Coastal Dynamics: 81%. [2] Mapping Islands: 86.5%.',
      'percentage_mismatch',
    ],
    ['Coastal Dynamics [1] đạt 91% (trang 5).', 'page_mismatch'],
    ['Coastal Dynamics [1] đạt 91%.', 'unsupported_percentage'],
    [
      'Coastal Dynamics đạt 81%.\nMapping Islands đạt 81% [2].',
      'missing_citation',
    ],
    ['Coastal Dynamics [1].\nRecall đạt 81%.', 'missing_citation'],
    [
      '| Coastal Dynamics [1] | 81% |\n| Mapping Islands [2] | 86.5% |',
      'percentage_mismatch',
    ],
    ['| Coastal Dynamics [1] | 86.5% | p. 7 |', 'page_mismatch'],
    ['Coastal Dynamics đạt 91% [1] [2].', 'unsupported_percentage'],
    ['Coastal Dynamics đạt 81% (p. 2) [1][2].', 'page_mismatch'],
    ['Coastal Dynamics (trang 7) [1] [2].', 'page_mismatch'],
    [
      'Mapping Islands (p. 2) vs Coastal Dynamics (p. 7) [2] [1].',
      'page_mismatch',
    ],
    ['Coastal Dynamics đạt 81% theo PDF. (p. 2) [1].', 'percentage_mismatch'],
    ['Độ đo đạt 86,5% [2].', 'percentage_mismatch'],
    ['Recall (p. 7) [1].', 'page_mismatch'],
  ])('flags %s', (answer, reason) => {
    expect(citationConflict(answer, evidence)).toBe(reason);
  });

  it.each([
    'Island Lab [4] tuyển Marine cartographer [3].',
    'Coastal Dynamics [1] đạt 86,5% (trang 2).',
    'Coastal Dynamics [1] đạt 86,5 **%**.',
    'Coastal Dynamics [1] achieved 86.5%, compared to 81% for Mapping Islands [2].',
    'Coastal Dynamics [1] đạt 86,5%, so với 81% của Mapping Islands [2].',
    'Coastal Dynamics [1] đạt **86,5**% (trang **2**).',
    '[1] Coastal Dynamics: 86.5%. [2] Mapping Islands: 81%.',
    'Coastal Dynamics [1] đạt 86.5%, Mapping Islands [2] đạt 81%.',
    'Coastal Dynamics [1] and Mapping Islands [2] reported 86.5% and 81%, respectively.',
    'Coastal Dynamics [1] đạt 86,5%. Mapping Islands [2] đạt 81%.',
    '| Bài báo | Recall |\n|---|---|\n| Coastal Dynamics [1] | 86,5% |\n| Mapping Islands [2] | 81% |',
    '| Coastal Dynamics [1] | 86.5% | Mapping Islands [2] | 81% |',
    'Coastal Dynamics đạt 86,5% và Mapping Islands 81% [1][2].',
    'Mapping Islands (p. 7) vs Coastal Dynamics (p. 2) [2] [1].',
    'Coastal Dynamics and Mapping Islands had recalls of 86.5% and 81%, respectively [1] [2].',
    'Coastal Dynamics đạt 86,5% (p. 2) [1] [2].',
    'Nhóm Island Lab tuyển Marine cartographer. [3] [4]',
    'Island Lab lists a Marine cartographer opening [4].',
    'Recall was 86,5% (trang 2) [1] and 81% (p. 7) [2].',
    'Glare was frequent [1]. Fog was the primary cause in Mapping Islands [2].',
    'The paper does not establish a primary cause [1].',
    'See `Island Lab [1]` for citation format. Mapping Islands [2].',
  ])('retains %s', (answer) => {
    expect(citationConflict(answer, evidence)).toBeUndefined();
  });

  // The numbers exist in a cited work. Which work owns them, and whether the
  // sentence says the same thing, is decided by the verifier from these quotes.
  it.each([
    'Coastal Dynamics [1] achieved 81%, compared to 86.5% for Mapping Islands [2].',
    'Coastal Dynamics [1] đạt 81%, Mapping Islands [2] đạt 86,5%.',
    'Coastal Dynamics and Mapping Islands reported 81% and 86.5%, respectively [1] [2].',
    'Coastal Dynamics đạt 81% [1] [2].',
    'Coastal Dynamics đạt 81%. Đúng theo báo cáo [1] [2].',
  ])('sends the owner of each value to the verifier in %s', (answer) => {
    expect(citationConflict(answer, evidence)).toBeUndefined();
    const quotes = claimsToVerify(answer, evidence).flatMap((c) => c.evidence);
    for (const { ref, page, text } of evidence.pdfPassages!)
      expect(quotes).toContainEqual({
        page,
        work: ref,
        title: evidence.sources[ref - 1].title,
        quote: text,
      });
  });

  it('does not take a conversion factor as evidence elsewhere', () => {
    const data = {
      ...evidence,
      pdfPassages: [{ ref: 1, page: 2, text: 'There were 86 sites.' }],
    };
    const total = 'In total 86 × 3600 = 309600 [1].';
    const known = calculated(data, '', {
      expression: '86 * 3600',
      constants: [{ value: '3600', meaning: 'seconds in an hour' }],
    });
    expect(citationConflict(total, data)).toBe('unsupported_measurement');
    expect(citationConflict(total, known)).toBeUndefined();
    expect(
      citationConflict(total + ' The study enrolled 3600 patients [1].', known),
    ).toBe('unsupported_measurement');
  });
  it.each([
    ['Accuracy reached 94%.', 'Accuracy was 0.94 [1].'],
    ['The area is 52 km².', 'The area is 52,000,000 m² [1].'],
  ])('lets the verifier judge another spelling of %s', (source, answer) => {
    const data = {
      ...evidence,
      pdfPassages: [
        { ref: 1, page: 2, text: source },
        { ref: 1, page: 3, text: 'Nothing else.' },
      ],
    };
    expect(citationConflict(answer, data)).toBeUndefined();
    const [claim] = claimsToVerify(answer, data);
    expect(claim.evidence.map(({ quote }) => quote)).toContain(source);
  });
  it('shows the verifier the list behind a claim about its oldest item', () => {
    const lists = [
      { refs: [1], complete: true, filters: { keyword: 'Author' } },
      { refs: [9], complete: false, filters: {} },
    ];
    const text = 'The oldest one is from 2024 [1].';
    const quotes = (data: object) =>
      claimsToVerify(text, { ...evidence, pdfPassages: [], ...data }, true)
        .flatMap((claim) => claim.evidence)
        .filter(({ work }) => work === 0)
        .map(({ quote }) => quote);
    expect(quotes({ lists })).toEqual([expect.stringContaining('Complete')]);
    expect(quotes({ lists: [{ ...lists[0], complete: false }] })[0]).toContain(
      'More items match',
    );
    expect(quotes({})).toEqual([]);
  });
  it.each([
    ['oldest', 'more recent', 'older, newer'],
    ['newest', 'older', 'older, newer'],
  ])(
    'says which items the first part of a list sorted by %s can miss',
    (order, missing, vague) => {
      const [claim] = claimsToVerify(
        'The first one is from 2024 [1].',
        {
          ...evidence,
          pdfPassages: [],
          lists: [
            {
              refs: [1],
              complete: false,
              filters: { entity: 'papers', order },
            },
          ],
        },
        true,
      );
      const { quote } = claim.evidence.find(({ work }) => work === 0)!;
      expect(quote).toContain(missing);
      expect(quote).not.toContain(vague);
    },
  );
  it('makes no promise about a sorted list with skipped items', () => {
    const [claim] = claimsToVerify(
      'The newest one is from 2024 [1].',
      {
        ...evidence,
        pdfPassages: [],
        lists: [
          {
            refs: [1],
            complete: false,
            skipped: true,
            filters: { entity: 'papers', order: 'newest' },
          },
        ],
      },
      true,
    );
    expect(claim.evidence.at(-1)?.quote).toContain('may be older, newer');
  });
  it('keeps the page in a claim and in its quote', () => {
    const [claim] = claimsToVerify(
      'Cite page 2 for the 60 speakers (p. 2) [1].',
      {
        ...evidence,
        pdfPassages: [{ ref: 1, page: 2, text: 'Speech from 60 speakers.' }],
      },
    );
    expect(claim.text).toContain('page 2');
    expect(claim.evidence.filter(({ page }) => page)).toMatchObject([
      { page: 2, quote: 'Speech from 60 speakers.' },
    ]);
  });
  it('treats a reference after the end of a sentence as one for all of it', () => {
    const labs = {
      details: new Map(),
      sources: [
        { kind: 'OUTPUT', title: 'ToneMap', excerpt: 'Speech.' },
        { kind: 'GROUP', title: 'Tide Lab', excerpt: 'Coral.' },
      ].map((row, i) => ({
        ...row,
        ref: i + 1,
        authors: undefined,
        year: undefined,
        outputGroup: undefined,
      })),
    };
    const issue = (text: string) => citationConflict(text, labs);
    expect(
      issue('**Tide Lab** studies coral, but is not the lab of ToneMap. [2]'),
    ).toBeUndefined();
    expect(issue('Tide Lab studies coral, unlike ToneMap [2].')).toBe(
      'source_title_mismatch',
    );
    expect(issue('**ToneMap**. [2]')).toBe('source_title_mismatch');
  });
  it('shows the verifier the draft that a statement describes', () => {
    const [claim] = claimsToVerify(
      'The draft keeps the method of the paper [1].',
      { ...evidence, draft: { methodology: 'Repeat the survey.' } },
      true,
    );
    expect(claim.evidence.at(-1)?.quote).toContain('Repeat the survey.');
  });
  it('keeps a passage that spells a small count as a word', () => {
    const [claim] = claimsToVerify('2 ÷ 14 ≈ 14.3% of the nodes failed [1].', {
      ...evidence,
      pdfPassages: [
        { ref: 1, page: 2, text: 'The authors deployed 14 sensors.' },
        { ref: 1, page: 7, text: 'Two nodes suffered battery failures.' },
      ],
    });
    const quotes = claim.evidence.map(({ quote }) => quote);
    expect(quotes).toContain('The authors deployed 14 sensors.');
    expect(quotes).toContain('Two nodes suffered battery failures.');
  });
  it('verifies an unnumbered claim about a paper whose PDF was read', () => {
    const [claim, ...rest] = claimsToVerify(
      'Glare was the primary cause of errors [1].',
      evidence,
    );
    expect(rest).toEqual([]);
    expect(claim.text).toBe('Glare was the primary cause of errors .');
    expect(claim.evidence.every((e) => e.work === 1)).toBe(true);
    expect(claim.evidence.map((e) => e.quote)).toContain(
      evidence.pdfPassages![0].text,
    );
  });

  it('only quotes the page given for the work that owns it', () => {
    const text = 'Coastal Dynamics 86.5% (p. 4), Mapping Islands 81% [1][2]';
    const pdfPassages = [
      ...evidence.pdfPassages!,
      { ref: 1, page: 4, text: 'Recall was 75%.' },
    ];
    const [claim] = claimsToVerify(text, { ...evidence, pdfPassages });
    expect(
      claim.evidence.filter((e) => e.work === 1 && e.page).map((e) => e.quote),
    ).toEqual(['Recall was 75%.']);
  });

  it('checks a table row with its header and rejects a missing number', () => {
    const table = (value: string) =>
      `| Paper | Recall |\n|---|---|\n| Coastal Dynamics [1] | ${value} |`;
    expect(citationConflict(table('91%'), evidence)).toBe(
      'unsupported_percentage',
    );
    const [claim] = claimsToVerify(table('86.5%'), evidence);
    expect(claim.text).toContain('Recall');
    expect(claim.text).toContain('86.5%');
  });

  it.each([
    [
      'Yes, the study had 500 participants.\n\nSee Coastal Dynamics [1].',
      'Did the study have 500 participants?',
    ],
    ['Only 2 people finished.\n\nMore in Coastal Dynamics [1].', 'Results?'],
  ])(
    'verifies a number whose reference is elsewhere: %s',
    (answer, question) => {
      expect(citationIssue(answer, evidence, [], question)).toBeUndefined();
      const [claim] = claimsToVerify(answer, evidence);
      expect(claim.text).toMatch(/^(Yes|Only)/);
      expect(claim.evidence.map((e) => e.quote)).toEqual(
        expect.arrayContaining([
          evidence.pdfPassages![0].text,
          JSON.stringify({ resultCount: 4 }),
        ]),
      );
      expect(claim.evidence.some((e) => e.work === 2)).toBe(false);
    },
  );

  it.each(['该研究有999名参与者 [2]。', 'The study had ５００ people [2].'])(
    'reads numbers in any script: %s',
    (answer) => {
      expect(citationConflict(answer, evidence)).toBe(
        'unsupported_measurement',
      );
    },
  );

  it('adds catalogue totals to the quotes for a count', () => {
    const catalogueTotals = [{ unit: 'papers', value: 3, keyword: 'solar' }];
    const data = { ...evidence, pdfPassages: [], catalogueTotals };
    const text = 'There are 3 wind papers, such as Coastal Dynamics [1].';
    expect(citationConflict(text, data)).toBeUndefined();
    expect(claimsToVerify(text, data)[0].evidence).toContainEqual({
      work: 0,
      title: 'ResearchOS catalogue totals',
      quote: expect.stringContaining('"value":3,"keyword":"solar"') as string,
    });
  });

  it('leaves plain catalogue statements without a number unverified', () => {
    const data = { ...evidence, pdfPassages: [] };
    expect(claimsToVerify('Coastal Dynamics [1].', data)).toEqual([]);
    expect(claimsToVerify('Coastal Dynamics [1].', data, true)).toHaveLength(1);
  });
});

describe('calculated numbers', () => {
  // Work 1 reports a recall of 86.5% and work 2 one of 81%.
  const gap = calculated(evidence, '', {
    expression: '86.5 - 81',
    refs: [1, 2],
  });
  it.each([
    ['The gap is 86.5 − 81 = 5.5 points [1] [2].', undefined],
    ['`86.5% − 81% = 5.5` points [1] [2].', undefined],
    ['86.5 [1] − 81 [2] = 5.5 points.', undefined],
    ['The gap is 5.5 points [1] [2].', undefined],
    ['86.5 − 81 = 5.5 [1] [2].\nSo the first leads by 5.5.', undefined],
    ['81 − 86.5 = −5.5 [1] [2], so the second is 5.5 points lower.', undefined],
    ['The gap is 86.5 − 81 = 6.5 [1] [2].', 'unsupported_measurement'],
    ['The gap is 86.5 − 81 = 5.5 points [1].', 'unsupported_measurement'],
    ['86.5 − 80 = 6.5 points [1].', 'unsupported_measurement'],
    // Points or a relative change: only the verifier can tell.
    ['Recall improved by 5.5% [1] [2].', undefined],
    ['Recall improved by 6.5% [1] [2].', 'unsupported_percentage'],
    [
      '86.5 − 81 = 5.5 [1] [2].\nThe first reports 5.5 [1].',
      'unsupported_measurement',
    ],
  ])('%s', (text, issue) => {
    expect(citationIssue(text, gap)).toBe(issue);
    // Without the calculator, a computed number has no source.
    expect(citationIssue(text, evidence)).toBeTruthy();
  });

  const pages = {
    ...evidence,
    pdfPassages: [
      { ref: 1, page: 2, text: 'Method A reached 86.' },
      { ref: 1, page: 3, text: 'Method B reached 81. A device weighs 1.5 kg.' },
    ],
  };
  it.each([
    [
      'A reached 86 (p. 2) and B 81 (p. 3), a gap of 86 − 81 = 5 [1].',
      undefined,
    ],
    ['A gap of 86 − 81 = 5 (p. 3) [1].', 'page_mismatch'],
    ['1.5 kg × 1000 = 1,500 g [1].', undefined],
    ['1.5 × 1000 = 1,500 g [1].\nThe device costs 1.5 [1].', undefined],
  ])('keeps pages apart: %s', (text, issue) => {
    const data = calculated(
      pages,
      '',
      { expression: '86 - 81' },
      {
        expression: '1.5 * 1000',
        constants: [{ value: '1000', meaning: 'g in a kg' }],
      },
    );
    expect(citationIssue(text, data)).toBe(issue);
  });

  // Correct answers of the last measurement that the old rules rejected.
  const facts = {
    ...evidence,
    pdfPassages: [
      { ref: 1, page: 3, text: '2,400 images, 20% for testing, over 52 km².' },
      { ref: 1, page: 5, text: 'Mean latency was 18 ms. Recall was 82%.' },
      { ref: 1, page: 7, text: 'The median lead time was 26 minutes.' },
    ],
  };
  it.each([
    [
      '2400 * (1 - 0.20)',
      '',
      'Số ảnh không nằm trong test là `2.400 × (1 − 0,20) = 1.920` ảnh. (p. 3) [1]',
    ],
    [
      '150 * (1 - 0.82)',
      'Of 150 corals, how many are missed?',
      'At 82% recall it would miss `150 × (1 − 0.82) = 27` corals (p. 5) [1].',
    ],
    [
      '03:50 + 26min',
      'If the alert goes out at 03:50?',
      'The lead time is 26 minutes, so 03:50 + 26 minutes = **04:16** (p. 7) [1].',
    ],
    [
      '1 / 0.018',
      '',
      'At 18 ms per frame that is `1 ÷ 0.018 ≈ 55.6` frames per second (p. 5) [1].',
    ],
    ['sqrt(52)', '', 'Mỗi cạnh dài khoảng **7,2 km**: √52 km² ≈ 7,2 km. [1]'],
  ])('accepts %s', (expression, question, text) => {
    const data = calculated(facts, question, { expression });
    expect(citationIssue(text, data, [], question)).toBeUndefined();
    expect(claimsToVerify(text, data)[0].evidence).toContainEqual(
      expect.objectContaining({ title: 'Calculation done by ResearchOS' }),
    );
  });

  it('says which statement and number broke a rule', () => {
    const at = (text: string) => {
      const place = {};
      const issue = citationConflict(text, facts, [], '', place);
      return { issue, ...place };
    };
    expect(at('Recall was 82% [1]. It takes 43.2 seconds [1].')).toMatchObject({
      issue: 'unsupported_measurement',
      statement: expect.stringContaining('It takes 43.2 seconds'),
      number: '43.2',
    });
    expect(at('Recall was 82% [1].\nSo 50% are open.')).toMatchObject({
      issue: 'missing_citation',
      statement: expect.stringContaining('50% are open'),
      number: '50%',
    });
    expect(at('Recall was 82% [1].')).toEqual({ issue: undefined });
  });

  it('tells the verifier what a total in a calculation counts', () => {
    const data = calculated(
      {
        ...facts,
        catalogueTotals: [{ unit: 'opportunities', value: 4, status: 'any' }],
      },
      'What share is open?',
      { expression: '4 / 4 * 100', refs: [], measures: 'share still open' },
    );
    const [claim] = claimsToVerify('100% are open: 4 of 4.', data);
    const { quote } = claim.evidence.find(({ title }) =>
      title.startsWith('Calculation'),
    )!;
    expect(JSON.parse(quote).inputs[0]).toEqual({
      number: '4',
      from: 'ResearchOS catalogue totals, which count what this user can see',
      note: '{"unit":"opportunities","status":"any"}',
    });
  });

  it('does not excuse the source figures of a calculation from citation', () => {
    const question = 'Of 150 corals, how many are missed?';
    const data = calculated(facts, question, { expression: '150 * (1 - 82%)' });
    const check = (text: string) => citationIssue(text, data, [], question);
    expect(
      check('Fog was common [2].\nRecall was 82%, so 27 are missed.'),
    ).toBe('missing_citation');
    expect(check('Fog was common [2].\nSo 27 are missed.')).toBe(
      'missing_citation',
    );
    const text = 'Recall was 82% [1].\nSo 27 are missed.';
    expect(check(text)).toBeUndefined();
    expect(
      claimsToVerify(text, data)[1].evidence.map(({ quote }) => quote),
    ).toContain('Mean latency was 18 ms. Recall was 82%.');
  });

  it('checks a part of a total with the verifier, but not another total', () => {
    const counted = calculated(
      { ...facts, catalogueTotals: [{ unit: 'opportunities', value: 4 }] },
      '',
      { expression: '2 / 4', refs: [1, 2] },
    );
    const text = '2 of the 4 openings are open: `2 ÷ 4 × 100 = 50%` [1] [2].';
    expect(citationIssue(text, counted)).toBe('unsupported_measurement');
    const plain = '2 of the 4 openings are open, `2 ÷ 4 = 50%` [1] [2].';
    expect(citationIssue(plain, counted)).toBeUndefined();
    expect(claimsToVerify(plain, counted)[0].evidence).toContainEqual(
      expect.objectContaining({ title: 'ResearchOS catalogue totals' }),
    );
    expect(citationIssue('There are 5 openings [1].', counted)).toBe(
      'unsupported_measurement',
    );
  });

  it.each([
    ['Đúng. Độ phủ đạt 86.5% [1].', true],
    ['**Yes**, recall reached 86.5% [1].', true],
    ['Coastal Dynamics: recall 86.5% [1].', false],
    ['The recall of the model reached 86.5% [1].', false],
  ])('gives the verifier the question for a reply: %s', (text, reply) => {
    const question = 'Was recall always 86.5%?';
    const [claim] = claimsToVerify(text, evidence, false, question);
    expect(claim.question).toBe(reply ? question : undefined);
  });

  it('lets a sentence name a second item and shows its facts to the verifier', () => {
    const text = 'Unlike Mapping Islands, Coastal Dynamics is coastal [1].';
    expect(citationIssue(text, evidence)).toBeUndefined();
    const [claim] = claimsToVerify(text, { ...evidence, pdfPassages: [] });
    expect(claim.evidence.map(({ work }) => work)).toEqual(
      expect.arrayContaining([1, 2]),
    );
    for (const wrong of [
      'Mapping Islands [1] differs from Coastal Dynamics [1].',
      'Mapping Islands is coastal [1].',
      'Mapping Islands [1] differs from Coastal Dynamics.'.normalize('NFD'),
      'Unlike Mapping Islands, Coastal Dynamics reached 81% [1].',
    ])
      expect(citationIssue(wrong, evidence)).toBeTruthy();
  });

  it('keeps a passage without numbers for a claim that joins two pages', () => {
    const [claim] = claimsToVerify(
      'It has 850 samples and is untested elsewhere [1].',
      {
        ...evidence,
        pdfPassages: [
          { ref: 1, page: 1, text: 'CoilX has 850 samples.' },
          { ref: 1, page: 9, text: 'Use outside the mill is untested.' },
        ],
      },
    );
    expect(claim.evidence.map(({ quote }) => quote)).toContain(
      'Use outside the mill is untested.',
    );
  });

  it('may say that the page asked about was not read', () => {
    const question = 'Trang 3 viết gì?';
    const text = 'Mình chưa đọc được trang 3 của bài này [1].';
    const unread = { ...evidence, pdfPassages: undefined };
    expect(citationIssue(text, unread, [], question)).toBeUndefined();
    // The meaning is checked, because it could also invent what the page says.
    const [claim] = claimsToVerify(text, unread, false, question);
    expect(claim.evidence).toContainEqual({
      work: 1,
      title: 'Coastal Dynamics',
      quote: 'ResearchOS read no page of this item for this answer.',
    });
    // Pages of another paper do not make this one read.
    const other = {
      ...evidence,
      pdfPassages: evidence.pdfPassages?.filter(({ ref }) => ref === 2),
    };
    expect(claimsToVerify(text, other, false, question)).toHaveLength(1);
    // Not for another page, for a value on it, or once pages were read.
    for (const [wrong, data] of [
      ['Mình chưa đọc được trang 4 [1].', unread],
      ['Trang 3 ghi 86.5% [1].', unread],
      ['Trang 3 nói về sóng.', unread],
      [text, evidence],
    ] as const)
      expect(citationIssue(wrong, data, [], question)).toBeDefined();
  });

  it('shows the verifier what an item is and whether its text can be opened', () => {
    const quoted = (ref: number, pdfAvailable?: boolean) =>
      claimsToVerify(`It has 2 parts [${ref}].`, {
        ...evidence,
        pdfPassages: undefined,
        sources: evidence.sources.map((row) => ({ ...row, pdfAvailable })),
      })[0].evidence[0].quote;
    expect(quoted(1, false)).toContain('"fullText":"not available');
    expect(quoted(1, true)).toContain('"fullText":"available');
    expect(quoted(1)).not.toContain('fullText');
    expect(quoted(4, false)).toContain('"type":"lab"');
    expect(quoted(4, false)).not.toContain('fullText');
  });

  it('says how much of a list was shown', () => {
    const [claim] = claimsToVerify('I can show 2 papers [1] [2].', {
      ...evidence,
      lists: [{ refs: [1, 2], complete: false, filters: {} }],
    });
    expect(
      claim.evidence.find(({ title }) => title === 'ResearchOS list')?.quote,
    ).toContain('Shows only 2 items. The total number is not known.');
  });

  it('shows the size of every listed lab for a superlative', () => {
    const [claim] = claimsToVerify('Coastal Dynamics is the largest [1].', {
      ...evidence,
      lists: [{ refs: [1, 2], complete: true, filters: {} }],
      details: new Map([
        [
          1,
          {
            activeMemberCount: 11,
            members: Array.from(
              { length: 9 },
              (_, i) => `Long Family Name ${i}`,
            ),
          },
        ],
        [2, { activeMemberCount: 5 }],
      ]),
    });
    const list = claim.evidence.find(
      ({ title }) => title === 'ResearchOS list',
    );
    expect(list?.quote).toContain('"activeMemberCount":11');
    // Not “9 entries”, which would contradict the count.
    expect(list?.quote).not.toContain('9 entries');
    expect(list?.quote).toContain('"activeMemberCount":5');
  });

  it('shows the verifier where each input comes from', () => {
    const question = 'How many of my 200 cases?';
    const data = calculated(evidence, question, {
      expression: '200 * 81%',
      measures: 'expected detections',
      refs: [2],
    });
    // The result alone still brings the quote of its input.
    const [claim] = claimsToVerify('I expect 162 detections [2].', data);
    const quotes = claim.evidence.map(({ quote }) => quote);
    expect(quotes).toContain(
      'Recall was 81%. The main cause of errors was fog.',
    );
    expect(quotes).toContain(question);
    expect(
      JSON.parse(
        claim.evidence.find(({ title }) => title.startsWith('Calculation'))!
          .quote,
      ),
    ).toEqual({
      calculation: '200 × 81% = 162',
      measures: 'expected detections',
      inputs: [
        { number: '200', from: 'the user' },
        { number: '81%', from: 'a cited source' },
      ],
    });
  });
});

describe('the user’s own sentences behind a reworded result', () => {
  it.each([
    [
      'soan record nhap: gan nhan 500 review quan an, 2 nguoi gan, dong y 88%, nhan gia hay bi nham',
      '2 người gán nhãn 500 đánh giá, đồng ý 88%.',
      'gan nhan 500 review quan an, 2 nguoi gan, dong y 88%, nhan gia hay bi nham',
    ],
    // A number written as a word looks left out. The verifier compares it then.
    [
      'gan nhan 500 review quan an, 2 nguoi gan, dong y 88%',
      'Hai người gán nhãn 500 đánh giá, đồng ý 88%.',
      undefined,
    ],
    [
      'Draft it:\n- 3 nights\n- 27 hours in total\n- 48 kHz audio',
      'The recordings lasted 27 hours at 48 kHz.',
      '27 hours in total; 48 kHz audio',
    ],
    // The user's sentence also has a figure that the draft left out.
    [
      '30 flagged, 14 confirmed, so 45%.',
      '30 flagged, 14 confirmed.',
      undefined,
    ],
    // So does this one, even though that figure is small.
    [
      'We recorded 10 speakers, 15 minutes each, so we have 3 hours of data.',
      'We recorded 10 speakers for 15 minutes each.',
      undefined,
    ],
    ['We saw 118 cases.', 'We saw 18 cases.', undefined],
    ['The filter helped.', 'The filter improved it.', undefined],
    // A small count alone does not identify a sentence, and a question is no
    // result.
    [
      'We used 2 cameras. Both flooded.',
      '2 sites showed bleaching.',
      undefined,
    ],
    ['Did the paper report 82% recall?', 'Recall was 82%.', undefined],
    [
      'Draft it. Target: alarms fall from 18 to 7.',
      'Alarms fell from 18 to 7.',
      'Target: alarms fall from 18 to 7.',
    ],
    // Quick notes start sentences in lower case.
    [
      'note: rạn của mình đếm được 22 cuộc gọi mỗi giờ, ghi trong 12 giờ. soạn record nháp so với ReefSound giúp',
      'Đếm được 22 cuộc gọi mỗi giờ trong 12 giờ.',
      'rạn của mình đếm được 22 cuộc gọi mỗi giờ, ghi trong 12 giờ.',
    ],
    [
      'we lost no more than approx. twenty of 340 buoys last winter',
      'About twenty of 340 buoys were lost.',
      'we lost no more than approx. twenty of 340 buoys last winter',
    ],
  ])('%s', (note, text, expected) => {
    expect(noteExcerpt([note], text)).toBe(expected);
  });
});

describe('text copied from the user', () => {
  const notes = [
    'Draft a record. Recall was 81% in the pilot only. We did not observe 18 cases.',
    'Kết quả:\n- Độ ẩm đạt 61%.',
    'Our finding: the filter cut latency by 30%.',
    'Accuracy reached 90%\nonly in simulation.',
  ];
  it.each([
    ['Recall was 81% in the pilot only.', true],
    ['Độ ẩm đạt 61%.', true],
    ['Recall was 81% in the pilot only. Độ ẩm đạt 61%.', true],
    ['Recall was 81% in the pilot only, độ ẩm đạt 61%.', true],
    ['Recall was 81%, độ ẩm đạt 61%.', false],
    ['recall was 81% in the pilot only', true],
    ['The filter cut latency by 30%.', true],
    ['Accuracy reached 90%', false],
    ['Accuracy reached 90% only in simulation.', true],
    ['Recall was 81%', false],
    ['Recall was 81%.', false],
    ['18 cases', false],
    ['observe 18 cases.', false],
    ['Recall was 82% in the pilot only.', false],
    ['', false],
  ] as const)('accepts complete sentences only: %s', (text, accepted) => {
    expect(quotesNotes(notes, text)).toBe(accepted);
  });

  it.each([
    ['we did not find any Acropora sp.', 'in the northern transects'],
    ['the alarms did not fall, e.g.', 'in the two winter trials we ran'],
    ['our results do not agree with Reyes et al.', 'on the night counts'],
    ['we did not count 22 calls per hour etc.', 'in the control site'],
    ['không thấy san hô chết ở các điểm vd.', 'rạn phía bắc'],
  ])('does not end a sentence at an abbreviation: %s', (start, rest) => {
    const note = `${start} ${rest}`;
    expect(quotesNotes([note], start)).toBe(false);
    expect(quotesNotes([note], note)).toBe(true);
  });

  it.each([
    'I tested 25 panels.',
    'I tested 25 panels. False alarms fell from 18 to 7.',
    '“I tested 25 panels.”',
    'Each panel was photographed twice.',
  ])('accepts sentences from notes pasted in quotation marks: %s', (text) => {
    for (const [open, close] of ['""', '“”', '«»'])
      expect(
        quotesNotes(
          [
            `My notes: ${open}I tested 25 panels. False alarms fell from 18 to 7. Each panel was photographed twice.${close} Draft a record.`,
          ],
          text,
        ),
      ).toBe(true);
  });

  it('requires a reference for every statement beside a draft', () => {
    expect(fullyCited('Coastal Dynamics [1]. Mapping Islands [2].')).toBe(true);
    expect(fullyCited('Coastal Dynamics [1].\nThe draft is ready.')).toBe(
      false,
    );
    expect(fullyCited('')).toBe(false);
  });
});

describe('repair without the model', () => {
  const [seconds] = [
    calculate(
      {
        expression: '70 * 100',
        measures: 'training time',
        refs: [1],
        constants: [],
      },
      {
        sources: new Map([[1, ['It ran 70 rounds of 100 s.']]]),
        totals: [],
        userText: '',
        earlier: [],
      },
    ),
  ];
  if ('error' in seconds) throw new Error(seconds.error);
  const known = { ...evidence, calculations: [seconds] };

  it.each([
    ['Training took 7,000 s.', 'Training took 7,000 s [1].'],
    ['**7,000 s**', '**7,000 s** [1]'],
    ['| Total |\n| --- |\n| 7,000 s |', '| Total |\n| --- |\n| 7,000 s [1] |'],
    // Nothing is guessed for a number that the app did not compute.
    ['Training took 7,100 s.', 'Training took 7,100 s.'],
    ['Training took 7,000 s [1].', 'Training took 7,000 s [1].'],
  ])('cites the inputs of a result: %s', (text, cited) => {
    expect(citeCalculations(text, known)).toBe(cited);
  });

  it('accepts a result in larger units, but not a wrong one', () => {
    const say = (time: string) =>
      citationIssue(`Training took 7,000 s, or ${time} [1].`, known);
    expect(say('1 hour 57 minutes')).toBeUndefined();
    expect(say('1 hour 47 minutes')).toBe('unsupported_measurement');
    expect(say('1 giờ 57 phút')).toBeUndefined();
    expect(say('1 hour 56 minutes 40 seconds')).toBeUndefined();
    expect(say('116 minutes 40 seconds')).toBeUndefined();
    expect(say('1 hour 56 minutes 20 seconds')).toBe('unsupported_measurement');
    // 1 × 60 + 57 = 117 minutes, but these are no units of time.
    expect(say('1 site and 57 wards')).toBe('unsupported_measurement');
  });

  it.each([
    ['A is red [1]. B is blue [2].', 'B is blue [2].', 'A is red [1].'],
    // “They” would point to nothing, so the rest of the paragraph goes too.
    [
      'It is new [2].\n\nA lists cars [1]. They are red [1].',
      'A lists cars [1].',
      'It is new [2].',
    ],
    ['A is red. [1] B is blue. [2]', 'A is red. [1]', ''],
    ['- A is red [1]\n- B is blue [2]', '- A is red [1]', '- B is blue [2]'],
    ['1. A is red [1]\n2. B is blue [2]', 'B is blue [2]', '1. A is red [1]'],
    [
      '| Lab | Size |\n| --- | --- |\n| A | 3 [1] |\n| B | 4 [2] |',
      '| Lab | Size |\n| B | 4 [2] |',
      '| Lab | Size |\n| --- | --- |\n| A | 3 [1] |',
    ],
    [
      'A is red [1].\n\n| Lab | Size |\n| --- | --- |\n| B | 4 [2] |',
      '| Lab | Size |\n| B | 4 [2] |',
      'A is red [1].',
    ],
    ['A is red [1].', 'C is green [1].', undefined],
    // What follows would mean something else without its lead.
    [
      'Not hiring: [1] [2]\n- A Lab [1]\n- B Lab [2]',
      'Not hiring: [1] [2]',
      undefined,
    ],
    [
      '**Not hiring:** [1] [2]\n- A Lab [1]\n- B Lab [2]',
      '**Not hiring:** [1] [2]',
      undefined,
    ],
    [
      'A has 9 staff [1]. Not hiring: [1] [2]\n- A Lab [1]\n- B Lab [2]',
      'A has 9 staff [1].',
      undefined,
    ],
    [
      '- A has 3 [1]\n- B has 7 [2]\n  - it reached 90% [2]',
      '- B has 7 [2]',
      undefined,
    ],
  ])('removes exactly one statement: %s', (text, statement, rest) => {
    expect(withoutStatement(text, statement)).toBe(rest);
  });
});

describe('the start of a text that is supported', () => {
  const table = '| Rank | Paper |\n|---|---|\n| 1 | Coastal wins [1] |';
  it.each([
    [
      'Accuracy rose by < 5% [1].\nAccuracy rose by > 5% [1].',
      [1],
      'Accuracy rose by < 5% [1].',
    ],
    [
      'Glare caused errors [2].\nGlare caused errors [1].',
      [1],
      'Glare caused errors [2].',
    ],
    ['Glare caused errors [2].\nGlare caused errors [1].', [0], undefined],
    [table + '\n| 2 | Islands wins [2] |\n| 3 | Lab wins [4] |', [1], table],
    [
      table + '\n| 2 | Islands wins [2] |\n| 3 | Lab wins [4] |',
      [0, 1],
      undefined,
    ],
    // What follows would lose its limits or the word it refers to.
    [
      'The method failed on fog [1].\nIt still reached 86.5% [1].',
      [0],
      undefined,
    ],
    [
      'It is a survey [1].\n\nOnly from the simulation [1].\n- Recall was 86.5% [1].',
      [1],
      'It is a survey [1].',
    ],
    [
      'It is a survey [1] [2]. It was cloudy [1].',
      [1],
      'It is a survey [1] [2].',
    ],
  ])('%s without %s', (text, failed, expected) => {
    const data = {
      ...evidence,
      pdfPassages: [
        ...evidence.pdfPassages!,
        { ref: 1, page: 3, text: 'Accuracy rose by 5%.' },
      ],
    };
    const claims = claimsToVerify(text, data, true);
    expect(claims.length).toBeGreaterThan(Math.max(...failed));
    const rejected = failed.map((i) => claims[i]);
    expect(supportedStart(text, data, claims, rejected)).toBe(expected);
  });
});

it('shows the author next to the cited page, but not the abstract', () => {
  const data: CitationEvidence = {
    ...evidence,
    sources: evidence.sources.map((row) =>
      row.ref === 1 ? { ...row, authors: 'Min Finch' } : row,
    ),
    details: new Map([[1, { venue: 'Echo Proceedings', abstract: 'Waves.' }]]),
  };
  const [claim] = claimsToVerify(
    'Min Finch reports a recall of 86.5% (p. 2) [1].',
    data,
  );
  const quotes = claim.evidence.map(({ quote }) => quote).join(' ');
  expect(quotes).toContain('Min Finch');
  expect(quotes).toContain('Echo Proceedings');
  expect(quotes).toContain('Recall was 86.5%');
  expect(quotes).not.toMatch(/Survey of shorelines|Waves/u);
});

it('says that a paper was read if its passages are given', () => {
  const data: CitationEvidence = {
    ...evidence,
    sources: evidence.sources.map((row) => ({ ...row, pdfAvailable: true })),
  };
  const [claim] = claimsToVerify('It names no failure [1].', data);
  expect(claim.evidence[0].quote).toContain('was read');
});

describe('code blocks', () => {
  const works: CitationEvidence = {
    ...evidence,
    pdfPassages: [],
    sources: evidence.sources.map((row) =>
      row.ref === 1 ? { ...row, authors: 'Min Finch', year: 2018 } : row,
    ),
    details: new Map([[1, { doi: '10.0000/coast.2018' }]]),
  };
  const entry = (year = 2018) =>
    `\`\`\`bibtex\n@article{finch,\n  title = {Coastal Dynamics},\n  year = {${year}},\n  doi = {10.0000/coast.2018}\n}\n\`\`\``;

  it.each([
    ['before', `The entry of the paper [1]:\n\n${entry()}`],
    ['after', `The entry:\n${entry()}\n[1]`],
  ])('takes the reference from the line %s the block', (_, text) => {
    expect(citationIssue(text, works)).toBeUndefined();
    // One claim, so that a line such as “year = 2018” is not judged alone.
    const claims = claimsToVerify(text, works);
    expect(claims).toHaveLength(1);
    expect(claims[0].text).toContain('2018');
    expect(claims[0].evidence[0]).toMatchObject({ work: 1 });
  });

  it('still rejects a wrong value or a block without any reference', () => {
    expect(citationIssue(`The entry [1]:\n${entry(2017)}`, works)).toBe(
      'unsupported_measurement',
    );
    expect(citationIssue(`The entry:\n${entry()}`, works)).toBeDefined();
  });

  it.each(['```[1]', '``` (BibTeX) [1]'])(
    'does not take the text after a badly closed block for code: %s',
    (close) => {
      const text = `\`\`\`\na = b\n${close}\n\nThe device is certified [1].\n\n\`\`\`\nc = d\n\`\`\``;
      expect(
        claimsToVerify(text, works, true).map((claim) => claim.text),
      ).toContain('The device is certified .');
    },
  );

  it.each([
    'Recall was 86.5% [1]. `The device is approved`.',
    'Recall was 86.5% [1]. ```The device is approved```',
    '```\nThe device is approved```\nRecall was 86.5% [1].',
  ])('shows the verifier prose that is written as code: %s', (text) => {
    expect(
      claimsToVerify(text, works, true)
        .map((claim) => claim.text)
        .join(),
    ).toContain('The device is approved');
  });

  it('checks a block without numbers', () => {
    const text = 'The code [1]:\n```\nThe device cures diabetes\n```';
    expect(claimsToVerify(text, works, true).at(-1)?.text).toBe(
      'The device cures diabetes',
    );
  });

  it('keeps a long block together', () => {
    const long = entry(2017).replace(
      '  year',
      `  abstract = {${'word '.repeat(300)}},\n  year`,
    );
    const text = `Coastal Dynamics is a survey [1].\n\n${long}`;
    const place: { statement?: string } = {};
    expect(citationIssue(text, works, [], '', place)).toBeDefined();
    expect(withoutStatement(text, place.statement!)).toBe(
      'Coastal Dynamics is a survey [1].',
    );
  });

  it('accepts private-use characters, which text from a PDF can contain', () => {
    expect(() => claimsToVerify('\uE0009\n\uE000', works, true)).not.toThrow();
  });

  it('leaves out a whole block, never one of its lines', () => {
    const text = `Coastal Dynamics is a survey [1].\n\n${entry(2017)}\n\nIt covers shorelines [1].`;
    const place: { statement?: string } = {};
    expect(citationIssue(text, works, [], '', place)).toBeDefined();
    const rest = withoutStatement(text, place.statement!);
    expect(rest).toBe(
      'Coastal Dynamics is a survey [1].\n\nIt covers shorelines [1].',
    );
    // “The entry:” alone would promise something that is gone.
    expect(
      withoutStatement(`The entry [1]:\n${entry(2017)}`, place.statement!),
    ).toBeUndefined();
  });
});

describe('evidence from lookups', () => {
  const lab = (projects: object[]) => ({
    activeMemberCount: 6,
    visibleProjects: projects,
  });
  const quotesOf = (text: string, data: CitationEvidence) =>
    claimsToVerify(text, data)[0].evidence.map(({ quote }) => quote);

  it('shows which listed labs have projects, and which have none', () => {
    const quotes = quotesOf('It is the smallest with a project: 6 [1].', {
      ...evidence,
      pdfPassages: [],
      lists: [{ refs: [1, 2], complete: true, filters: {} }],
      details: new Map([
        [1, lab([{ title: 'BlueBuoy', status: 'ACTIVE' }])],
        [2, lab([])],
      ]),
    }).join();
    expect(quotes).toContain('"visibleProjects":"BlueBuoy (ACTIVE)"');
    expect(quotes).toContain('"visibleProjects":"none"');
  });

  it('shows complete lookups that the claim does not cite', () => {
    const data: CitationEvidence = {
      ...evidence,
      pdfPassages: [],
      lists: [
        { refs: [], complete: true, filters: { keyword: 'Nox Ember' } },
        { refs: [1, 2], complete: true, filters: { entity: 'papers' } },
        { refs: [3], complete: false, filters: { entity: 'opportunities' } },
      ],
    };
    const quotes = quotesOf('It has 2 parts [4].', data);
    const search = quotes.find((q) => q.includes('Nox Ember'));
    expect(search).toContain('"items":[]');
    // Words that stand apart, or only in a PDF, are not covered by it.
    expect(search).toContain('exact phrase');
    expect(search).not.toContain('Nothing else');
    expect(quotes.find((q) => q.includes('"entity":"papers"'))).toContain(
      'Mapping Islands',
    );
    // A cut list cannot show that something is missing.
    expect(quotes.join()).not.toContain('"entity":"opportunities"');
  });

  it('says that a total counts what the user can see', () => {
    const data = {
      ...evidence,
      pdfPassages: [],
      catalogueTotals: [{ unit: 'papers', value: 11 }],
    };
    expect(quotesOf('You can see 11 papers [1].', data).join()).toContain(
      'this user can see',
    );
  });

  it('says that the text was read if the claim names a page', () => {
    expect(
      quotesOf('Page 2 gives no depth (p. 2) [1].', evidence)[0],
    ).toContain('was read for this answer');
  });

  it('shows every counted name without a number in the claim', () => {
    const quotes = quotesOf('Island Lab is behind Coastal Dynamics [1].', {
      ...evidence,
      catalogueTotals: [
        {
          unit: 'distinct author values',
          value: 12,
          all: 'Min Finch; Io Vale',
        },
      ],
    });
    expect(quotes.join()).toContain('Min Finch; Io Vale');
  });
});
