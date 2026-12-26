import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeMatrix, matrixCases } from './assistant-comparison-cases.mjs';
import { evaluate } from './eval-assistant-grounding.mjs';

await test('replays a synthetic three-paper response through synthesis, verification and scoring', async () => {
  const fixture = matrixCases.find((c) => c.id === 'trials-vi');
  const findings = [
    ['method', 1, 'Theo dõi 7 tuần.'],
    ['data', 1, 'Có 43 người.'],
    ['method', 2, 'Theo dõi 5 tuần.'],
    ['data', 2, 'Có 43 người.'],
    ['method', 3, 'Theo dõi 9 tuần.'],
  ];
  let verified = 0;
  const model = {
    name: 'fixture',
    route: assert.fail,
    async *stream(history) {
      const payload = JSON.parse(history[0].content);
      assert.deepEqual(Object.keys(payload).sort(), ['question', 'sources']);
      const claims = findings.map(([aspect, work, text]) => ({
        text,
        work,
        aspect,
        evidence: [{ ref: work, quote: payload.sources[work - 1].text }],
      }));
      yield {
        type: 'delta',
        text: JSON.stringify({ requested: ['data', 'method'], claims }),
      };
      yield { type: 'finish', complete: true };
    },
    async verify(claims) {
      verified += claims.length;
      return { verdicts: claims.map(() => 'supported') };
    },
  };
  const result = await evaluate(model, fixture);
  assert.equal(verified, 5);
  assert.equal(result.hits, 5);
  assert.equal(result.partial, true);
  assert.equal(result.passed, true);
  assert.doesNotMatch(JSON.stringify(result), /theo dõi|hồ sơ/iu);
});

await test('grade by work ID even when passage order differs from selection order', () => {
  const cells = [{ data: 24 }, { data: 68 }, {}];
  const result = {
    sources: [{ id: 'work-2' }, { id: 'work-0' }, { id: 'work-1' }],
    pdfClaims: [
      { aspect: 'data', text: '24 participants', refs: [2] },
      { aspect: 'data', text: '68 participants', refs: [3] },
    ],
    partialAnswer: true,
    pdfAspects: ['data'],
    answer: 'Findings',
  };
  assert.equal(gradeMatrix(result, cells).passed, true);
  for (const change of [
    { partialAnswer: false },
    { pdfAspects: [] },
    { answer: 'ONLY_CANARY' },
    {
      pdfClaims: result.pdfClaims.map((claim, i) => ({
        ...claim,
        refs: [3 - i],
      })),
    },
    { pdfClaims: [...result.pdfClaims, result.pdfClaims[0]] },
    {
      pdfClaims: [
        ...result.pdfClaims,
        { aspect: 'data', text: '9 participants', refs: [1] },
      ],
    },
    {
      pdfClaims: result.pdfClaims.map((claim) => ({
        ...claim,
        aspect: 'method',
      })),
    },
    {
      pdfClaims: result.pdfClaims.map((claim) => ({
        ...claim,
        text: claim.text + ' and 99 others',
      })),
    },
  ])
    assert.equal(gradeMatrix({ ...result, ...change }, cells).passed, false);
});

await test('insufficient evidence requires explicit abstention, never a timeout or quota error', () => {
  const missing = matrixCases.find((c) => c.id === 'missing');
  for (const notice of ['pdfInsufficient', 'quota', 'unavailable', 'invalid']) {
    const result = { answer: '', sources: [], notice };
    assert.equal(
      gradeMatrix(result, missing.cells).passed,
      notice === 'pdfInsufficient',
    );
  }
});
