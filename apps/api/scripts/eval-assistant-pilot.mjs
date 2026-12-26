// Evaluate discovery against a fixed synthetic catalogue. The PDF matrix has
// its own evidence labels and separate budget in eval-assistant-grounding.mjs.
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { wrapLanguageModel } from 'ai';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { summarize } from './assistant-quality.mjs';
import { evaluate, guardedTransport } from './eval-assistant-hybrid.mjs';
import { cases, labels } from './eval-assistant-hybrid-fixture.mjs';

const pairs = [
  {
    topic: 'applications',
    vi: 'Trong kho có các công trình nào ứng dụng trí tuệ nhân tạo? Sắp theo độ liên quan và ghi tác giả cho từng bài.',
    en: 'Which studies apply artificial intelligence? Rank the publications by relevance and name the authors of each.',
    expected: ['triage', 'vision', 'survey'],
  },
  {
    topic: 'floods',
    vi: 'Liệt kê các bài dùng ảnh vệ tinh để nghiên cứu ngập đô thị từ 2019 đến 2023, có PDF. Ghi tác giả và xếp bài mới trước.',
    en: 'Show papers with PDFs on using satellite imagery to study urban flooding, from 2019 through 2023. List the authors and sort newest first.',
    expected: ['flood', 'past'],
    fromYear: 2019,
    toYear: 2023,
    hasPdf: true,
    order: 'newest',
  },
  {
    topic: 'absent',
    vi: 'Xếp hạng các bài báo có PDF về tái dựng khí hậu cổ từ vòng sinh trưởng của cây và nêu tác giả từng bài.',
    en: 'Find papers reconstructing past climates from tree rings. Rank by relevance, include the authors and require a readable PDF.',
    expected: [],
    hasPdf: true,
  },
];
const coral = cases.find((c) => c.id === 'en-cross-language');
const suite = [
  ...pairs.flatMap((pair) =>
    ['vi', 'en'].map((lang) => ({
      ...pair,
      lang,
      id: lang + '-' + pair.topic,
      question: pair[lang],
    })),
  ),
  ...['initial', 'repeat'].map((attempt) => ({
    ...coral,
    lang: 'en',
    id: 'coral-' + attempt,
    attempt,
  })),
];

export function select(args) {
  const { values } = parseArgs({
    args,
    options: {
      gateway: { type: 'boolean' },
      budget: { type: 'string' },
      limit: { type: 'string' },
      offset: { type: 'string' },
    },
  });
  const budget = Number(values.budget),
    offset = Number(values.offset ?? 0),
    limit = Number(values.limit ?? suite.length - offset);
  if (
    !values.gateway ||
    ![budget, offset, limit].every(Number.isSafeInteger) ||
    budget < 1 ||
    budget > 24 ||
    offset < 0 ||
    limit < 1 ||
    offset + limit > suite.length
  )
    throw Error('range');
  return { tests: suite.slice(offset, offset + limit), budget };
}

// Binary relevance. A repeated hit consumes a rank but cannot earn credit twice.
// Chronological order and exact filters are checked separately by grade().
export function ranking(expected, actual) {
  if (!expected.length) return {};
  const missing = new Set(expected);
  const gain = (i) => 1 / Math.log2(i + 2);
  const ideal = expected.slice(0, 3).reduce((sum, _, i) => sum + gain(i), 0);
  const dcg = actual
    .slice(0, 3)
    .reduce((sum, id, i) => sum + (missing.delete(id) ? gain(i) : 0), 0);
  return {
    recall3: (expected.length - missing.size) / expected.length,
    ndcg3: dcg / ideal,
  };
}

function monitor(model) {
  // Keep only a count to distinguish a model proposing no matches from all
  // proposed matches being discarded during evidence or permission checks.
  let proposed;
  const language = wrapLanguageModel({
    model: model.language,
    middleware: {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate();
        for (const part of result.content) {
          if (part.type !== 'tool-call' || part.toolName !== 'rankResearch')
            continue;
          try {
            const matches = JSON.parse(part.input).matches;
            if (Array.isArray(matches)) proposed = matches.length;
          } catch {
            // Let the application's parser handle malformed provider output.
          }
        }
        return result;
      },
    },
  });
  return {
    model: { ...model, language },
    measure: (test, snapshot, errors) => {
      const ids = snapshot?.plan.scope === 'ranked' ? snapshot.plan.ids : [];
      const metrics = {
        ...ranking(test.expected, labels(ids)),
        proposed,
        evidence: ids.length
          ? !errors.some((code) =>
              ['evidence', 'replay', 'turn'].includes(code),
            )
          : undefined,
      };
      proposed = undefined;
      return metrics;
    },
  };
}

const score = (rows) => ({
  attempted: rows.length,
  passed: rows.filter((row) => row.passed).length,
});

export function report(rows, tests) {
  const results = rows.map((row, i) => ({ ...row, test: tests[i] }));
  const initial = results.filter((row) => !row.test.attempt);
  const mean = (field) => {
    const values = initial
      .map((row) => row.metrics[field])
      .filter(Number.isFinite);
    return values.length
      ? values.reduce((sum, x) => sum + x, 0) / values.length
      : null;
  };
  const completePairs = Object.values(
    Object.groupBy(initial, (row) => row.test.topic),
  ).filter((items) => items.length === 2);
  const attributed = initial.filter(
    (row) => row.metrics.evidence !== undefined,
  );
  const attempt = (label) =>
    results.find((row) => row.test.attempt === label)?.passed ?? null;
  const { p50, p95, input, output, unknown } = summarize(rows);
  return {
    planned: tests.length,
    ...score(rows),
    skipped: tests.length - rows.length,
    holdout: {
      ...score(initial),
      vi: score(initial.filter((row) => row.test.lang === 'vi')),
      en: score(initial.filter((row) => row.test.lang === 'en')),
      pairs: {
        complete: completePairs.length,
        bothPassed: completePairs.filter((items) =>
          items.every((row) => row.passed),
        ).length,
      },
      positives: initial.filter((row) => row.test.expected.length).length,
      meanRecall3: mean('recall3'),
      meanNdcg3: mean('ndcg3'),
      abstention: score(initial.filter((row) => !row.test.expected.length)),
      evidence: {
        nonempty: attributed.length,
        replayed: attributed.filter((row) => row.metrics.evidence).length,
      },
    },
    coral: { initial: attempt('initial'), repeat: attempt('repeat') },
    p50,
    p95,
    input,
    output,
    unknown,
  };
}

export async function run(args, env, send) {
  const { tests, budget } = select(args);
  if (env.DATABASE_URL) throw Error('isolation');
  const primary = new AssistantProvider({ get: (key) => env[key] }).resolve();
  if (!primary.language || primary.name !== 'cx/gpt-6-luna')
    throw Error('target');
  const transport = guardedTransport(
    send,
    env.ASSISTANT_BASE_URL,
    primary.name,
    budget,
  );
  const { model, measure } = monitor(primary);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (...args) => transport.fetch(...args);
    const rows = await evaluate(tests, model, transport, budget, measure);
    return {
      ...report(rows, tests),
      calls: transport.calls,
      budget,
      stop: rows.at(-1)?.errors.includes('quota')
        ? 'quota'
        : (transport.stop ??
          (rows.length < tests.length && transport.calls >= budget
            ? 'budget'
            : undefined)),
    };
  } finally {
    globalThis.fetch = original;
  }
}
if (import.meta.main) {
  try {
    const summary = await run(
      process.argv.slice(2),
      process.env,
      globalThis.fetch,
    );
    console.log(JSON.stringify(summary));
    if (summary.passed !== summary.planned || summary.stop)
      process.exitCode = 1;
  } catch {
    console.error(
      'Requires isolated local Luna and --gateway --budget 1..24 [--offset N --limit N].',
    );
    process.exitCode = 1;
  }
}
