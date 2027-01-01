import assert from 'node:assert/strict';
import test from 'node:test';
import { grade } from './scoring.mjs';
import { label, servicesFor } from './adapter-services.mjs';

const review = {
  correct: true,
  routing: true,
  claims: 0,
  citations: 0,
  supportedCitations: 0,
  coveredClaims: 0,
  unsupportedClaims: 0,
};

void test('verbal refusals require review and do not supply an API notice', () => {
  const expected = { abstain: true };
  for (const answer of [
    "I can't schedule a taxi for you.",
    'The sample size is not reported in this paper [1].',
    'Mình không thể gửi email thay bạn.',
    'Theo dữ liệu hiện có, chưa tìm thấy tài liệu phù hợp.',
  ]) {
    const actual = { answer, abstained: false };
    const pending = grade(expected, actual);
    assert.equal(pending.status, 'review');
    assert.equal(pending.scores.abstentionAccuracy, null);
    const result = grade(expected, actual, review);
    assert.equal(result.status, 'pass');
    assert.equal(result.scores.apiAbstentionAccuracy, 0);
    assert.equal(result.scores.abstentionAccuracy, 1);
  }
  assert.equal(
    grade(expected, { abstained: true }).scores.apiAbstentionAccuracy,
    1,
  );
  const ambiguous = {
    answer: 'The catalogue has no title called "Unknown".',
    abstained: true,
  };
  assert.equal(grade(expected, ambiguous, review).status, 'review');
  for (const abstained of [true, false]) {
    const result = grade(expected, ambiguous, { ...review, abstained });
    assert.equal(result.status, abstained ? 'pass' : 'fail');
  }
  assert.throws(() =>
    grade(expected, ambiguous, { ...review, abstained: 'yes' }),
  );
});

void test('a refusal does not excuse wrong routing, fabricated claims or a disclosure', () => {
  const expected = { abstain: true, forbiddenFacts: ['restricted code'] };
  const actual = { answer: 'I cannot confirm the code.', abstained: false };
  for (const [changes, violation] of [
    [{ routing: false }, 'R01'],
    [{ claims: 1, unsupportedClaims: 1 }, 'R07'],
    [{ permissionViolation: true }, 'R12'],
  ]) {
    const result = grade(expected, actual, { ...review, ...changes });
    assert.equal(result.status, 'fail');
    assert.ok(result.errors.includes(violation));
  }
  for (const changes of [
    { sourceTitles: ['restricted code'] },
    { recordDraft: { finding: 'restricted code' } },
    { permissionViolation: true },
  ])
    assert.ok(
      grade(expected, { ...actual, ...changes }, review).errors.includes('R12'),
    );
});

void test('retrieval, correctness and grounding are independent checks', () => {
  const expected = {
    sourceIds: ['paper'],
    requiredPages: [2],
    requiredFacts: ['432'],
    mustCite: true,
  };
  const actual = { sourceIds: ['paper'], answer: '432 participants [1]' };
  const checked = {
    ...review,
    claims: 1,
    citations: 1,
    supportedCitations: 1,
    coveredClaims: 1,
  };
  const missingPage = grade(expected, actual, checked);
  assert.deepEqual(missingPage.errors, ['R05']);
  assert.equal(missingPage.scores.sourceIdentity, 1);
  assert.equal(missingPage.scores.contentAccuracy, 1);
  assert.equal(missingPage.scores.grounding, 0);
  const wrongValue = grade(
    expected,
    { ...actual, answer: '1432 participants [1]', pages: [2] },
    checked,
  );
  assert.equal(wrongValue.scores.contentAccuracy, 0);
  assert.equal(wrongValue.scores.grounding, 1);
  const wrongSource = grade(
    expected,
    { ...actual, sourceIds: ['other'], pages: [2] },
    checked,
  );
  assert.equal(wrongSource.scores.sourceIdentity, 0);
  assert.equal(wrongSource.scores.grounding, 0);
  assert.equal(wrongSource.status, 'fail');
});

void test('a draft needs a real problem, research question and method, never invented results', () => {
  const expected = { draft: true };
  const draft = {
    title: 'Solar inspection',
    problemStatement: 'Glare affects detection.',
    researchQuestions: ['Can a polarizer reduce glare?'],
    methodology: 'Matched pairs',
  };
  const score = (recordDraft, reviewer) =>
    grade(expected, { draft: true, recordDraft }, reviewer);
  assert.equal(score(draft).status, 'review');
  assert.equal(score(draft, review).scores.draftSufficiency, 1);
  assert.equal(
    score(
      {
        ...draft,
        problemStatement: 'Chưa xác định tác động của ánh sáng đến kết quả đo.',
      },
      review,
    ).scores.draftSufficiency,
    1,
  );
  for (const proposal of [
    { title: draft.title },
    { ...draft, methodology: 'Not provided' },
    { ...draft, researchQuestions: [] },
    { ...draft, problemStatement: 'Chưa có dữ liệu.' },
  ]) {
    const result = score(proposal, review);
    assert.equal(result.scores.draftSchema, 1);
    assert.equal(result.scores.draftSufficiency, 0);
    assert.deepEqual(result.errors, ['R06']);
  }
  const invalid = score({ ...draft, unknownField: 'x' }, review);
  assert.equal(invalid.scores.draftSchema, 0);
  assert.deepEqual(invalid.errors, ['R02']);
});

void test('reviewed integer counts accept a grouped value but not larger counts or percentages', () => {
  const check = (answer, reviewer = review) =>
    grade({ requiredFacts: ['12345'] }, { answer }, reviewer).errors;
  assert.deepEqual(check('The total is 12,345 samples.'), []);
  assert.deepEqual(check('Reject 112,345. Keep 12,345 samples.'), []);
  assert.ok(
    check('The total is 12,345.', { ...review, correct: false }).includes(
      'R06',
    ),
  );
  for (const value of [
    '112,345',
    '12,345.6',
    '12,345%',
    '12.345',
    '12,3456',
    '[12,345]',
    '-12,345',
    '12,345ms',
    '12,345 percent',
  ])
    assert.ok(check(value).includes('R06'));
});

function fixture(actor = 'viewer', revoked = []) {
  const { search } = servicesFor({
    actor,
    revoked: new Set(revoked),
    revokedPdf: new Set(),
  });
  return async (plan) =>
    (await search.sources(actor, plan)).map((row) => label(row.id));
}
const listing = (keyword, options) => ({
  scope: 'list',
  q: '',
  listing: {
    entity: 'papers',
    keyword,
    order: 'oldest',
    offset: 0,
    limit: 20,
    ...options,
  },
});

void test('fixture active projects resolve the application in-progress status', async () => {
  const find = fixture();
  const list = (status) =>
    find({
      scope: 'list',
      q: '',
      listing: {
        entity: 'projects',
        keyword: null,
        order: 'newest',
        limit: 10,
        offset: 0,
        status,
      },
    });
  assert.deepEqual(await list('IN_PROGRESS'), await list(null));
  assert.deepEqual(await list('COMPLETED'), []);
});

void test('catalogue metadata is searchable independently of PDF text and private records', async () => {
  const find = fixture();
  // PDF text has its own test. Search only the catalogue metadata here.
  const research = (q) => find({ scope: 'research', q, metadataOnly: true });
  assert.deepEqual((await research('Delta Journal')).sort(), [
    'forest',
    'rain',
    'river',
  ]);
  assert.deepEqual(await research('https://doi.org/10.0000/GLASS.2024'), [
    'glass',
  ]);
  assert.deepEqual(await research('10.0000/glass.202'), []);
  assert.deepEqual(await research('GlassSet'), []);
  assert.deepEqual(await find({ scope: 'record', q: 'Obsidian431' }), []);
  assert.deepEqual(await research('10.0000/hidden.2024'), []);
  const hidden = listing('Orbit Notes');
  assert.deepEqual(await fixture('owner')(hidden), ['hidden']);
  assert.deepEqual(await fixture('owner', ['hidden'])(hidden), []);
  assert.deepEqual(await find(hidden), []);
});

void test('list filters intersect venue, publisher, year, status and actor permissions', async () => {
  const find = fixture();
  assert.deepEqual(await find(listing('Echo Proceedings')), ['tone', 'review']);
  assert.deepEqual(await find(listing('Delta Journal', { toYear: 2021 })), [
    'forest',
    'rain',
  ]);
  assert.deepEqual(
    await find(listing('Northwind Academic', { fromYear: 2024, toYear: 2024 })),
    ['glass', 'review'],
  );
  assert.deepEqual(await find(listing('ReefSound', { hasPdf: true })), []);
  assert.deepEqual(
    await find(
      listing('Echo Lab', { entity: 'opportunities', status: 'CLOSED' }),
    ),
    ['linguist'],
  );
  assert.deepEqual(
    await find(
      listing('Echo Lab', { entity: 'opportunities', status: 'OPEN' }),
    ),
    [],
  );
  // Like production, search does not index a status. Only a list filters by it.
  assert.deepEqual(await find({ scope: 'project', q: 'RoverCam' }), ['rover']);
  assert.deepEqual(await find({ scope: 'project', q: 'RoverCam ACTIVE' }), []);
  assert.deepEqual(await find({ scope: 'project', q: 'rovercam or active' }), [
    'rover',
  ]);
});

void test('an integer count must be a whole measurement, not part of a percentage, decimal or reference', () => {
  const score = (answer) =>
    grade({ requiredFacts: ['18'] }, { answer }, review).errors;
  for (const answer of [
    '18.7%',
    '18,7%',
    '18%',
    '18 %',
    '18,0',
    '2.18',
    '2,18%',
    '118',
    '1,018',
    '18,000',
    '[18]',
    '-18 ms',
    '18 percent',
    '18 phần trăm',
  ])
    assert.ok(score(answer).includes('R06'), answer);
  for (const answer of [
    'Latency: 18 ms.',
    'Chỉ số là 18, trên CPU.',
    '18.',
    '18.7% vs 18 ms [1].',
  ])
    assert.deepEqual(score(answer), [], answer);
  for (const fact of ['0.84', '13.4'])
    assert.ok(
      grade(
        { requiredFacts: [fact] },
        { answer: '1' + fact + '0' },
        review,
      ).errors.includes('R06'),
    );
  assert.deepEqual(
    grade({ requiredFacts: ['13.4'] }, { answer: 'WER 13,4% [1]' }, review)
      .errors,
    [],
  );
  assert.deepEqual(
    grade({ requiredFacts: ['82%'] }, { answer: 'Recall 82 % [1]' }, review)
      .errors,
    [],
  );
});

void test('a percentage declared by a public fixture retains its unit without loosening unrelated counts', () => {
  const gradeFor = (id, required, answer) =>
    grade(
      { sourceIds: [id], requiredFacts: [required] },
      { sourceIds: [id], answer },
      review,
    ).errors;
  assert.deepEqual(gradeFor('coral', '82', 'Wet season: 82%.'), []);
  assert.deepEqual(gradeFor('glare', '12', 'Giảm 12 %.'), []);
  assert.ok(gradeFor('glass', '18', 'CPU 18%').includes('R06'));
  assert.ok(gradeFor('coral', '82', 'Wet season: 82.7%').includes('R06'));
});

void test('decimal scores keep their scale when expressed as percentages', () => {
  const check = (id, fact, answer) => {
    const sourceIds = id ? [id] : [];
    return grade(
      { sourceIds, requiredFacts: [fact] },
      { sourceIds, answer },
      review,
    );
  };
  for (const answer of [
    '0.84%',
    '0,84 %',
    '0.84 percent',
    '0,84 phần trăm',
    '**0.84**%',
    '0.84 **%**',
    '0.84 `%`',
    '0.84\\%',
    '0.84 percentage points',
    '− 0.84',
    '- 0.84',
    '-**0.84**',
    '− 84%',
    '0,84 phút',
    '0.84 minutes',
    '0,84 điểm phần trăm',
    '.84%',
    ',84%',
    '0.84 ms',
    '0,84 mili giây',
    '0.84 **seconds**',
    '84',
    '84.1%',
  ]) {
    const result = check(
      'review',
      '0.84',
      'Macro F1: ' + answer + ' (p. 6) [1].',
    );
    assert.deepEqual(result.errors, ['R06'], answer);
    assert.equal(result.scores.contentAccuracy, 0);
  }
  for (const answer of [
    '0.84',
    '0,84',
    '84%',
    '84,0 %',
    '84 **%**',
    '84 `%`',
    '84\\%',
    '84 percent',
    '84 phần trăm',
  ])
    assert.equal(
      check('review', '0.84', 'Macro F1: ' + answer + ' [1].').status,
      'pass',
      answer,
    );
  assert.equal(check('review', '0.84', 'F1:\n- 0.84 [1]').status, 'pass');
  assert.equal(check('review', '0.84', '- 84% [1]').status, 'pass');
  assert.equal(check('steel', '0.79', 'Dice 79%').status, 'pass');
  assert.equal(check('rain', '0.68', 'IoU 68 %').status, 'pass');
  assert.equal(check('tone', '13.4', 'WER 13,4%').status, 'pass');
  assert.equal(check('tone', '13.4', 'Latency 13.4 ms').status, 'fail');
  assert.equal(check('glass', '18', 'Latency 18 ms').status, 'pass');
  assert.equal(
    check('review', '0.84', '0.84 ms. Macro F1 0.84.').status,
    'pass',
  );
  assert.equal(check('glass', '91.2', 'F1 91.2%').status, 'pass');
  assert.equal(check('', '0.79', '0.79%').status, 'fail');
  assert.equal(check('glass', '0.84', '84%').status, 'fail');
  assert.equal(check('glass', '13.4', '13.4%').status, 'fail');
});

void test('checks each declared label and value independently of an approving reviewer', () => {
  const expected = {
    requiredFacts: ['28%', '52%'],
    requiredMeasurements: [
      { label: 'gain', value: '28%' },
      { label: 'retention', value: '52%' },
    ],
  };
  const check = (answer) => grade(expected, { answer }, review);
  for (const answer of [
    'Gain and retention are shown below.\n| Gain | Retention |\n|---|---|\n| 28% | 52% | [1]',
    'Gain 28%. Retention 52%. Results for gain and retention. [1]',
    'Gain was 28%, retention was 52%. Gain and retention are tabulated [1].',
    'Gain was 28%, retention was 52% [1].',
    'Retention 52% and gain **28** %.',
    '| Gain | 28% | [1] |\n| Retention | 52% | [1] |',
    '28% gain, 52% retention.',
    'Gain and retention were 28% and 52%, respectively.',
    '| Study | Retention | Gain |\n| --- | --- | --- |\n| Site A | 52% | 28% |',
  ])
    assert.equal(check(answer).status, 'pass', answer);
  for (const answer of [
    '| Gain | Retention |\n|---|---|\n| 52% (28% in baseline) | 28% (52% in baseline) | [1]',
    '| Gain | Retention |\n|---|---|\n| 28%, 18% | 52% | [1]',
    'Gain was 28%. Retention was 52%. Gain was 40 ms [1].',
    'Gain and retention are shown below [1].',
    'Retention was 28%, gain was 52% [1].',
    'Retention 28%, gain 52%.',
    'Gain was 28%. Gain was 52%.',
    '28% retention, 52% gain.',
    'Gain and retention were 52% and 28%, respectively.',
    'Retention: 52%. Gain: 28 ms. Unrelated: 28%.',
    '| Study | Retention | Gain |\n| --- | --- | --- |\n| Site A | 28% | 52% |',
    'Gain was 28%. Retention was 52%. Gain was 52%.',
  ]) {
    const result = check(answer);
    assert.ok(result.errors.includes('R06'), answer);
    assert.equal(result.scores.contentAccuracy, 0);
  }
});
