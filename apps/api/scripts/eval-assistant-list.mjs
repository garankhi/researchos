// Synthetic routing only. No retrieval, arbitrary prompt arguments or database.
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { SEARCH_PREFIX } from '../dist/modules/assistant/assistant-search.js';
import {
  boundedTransport,
  gradeRoute,
  summarize,
} from './assistant-quality.mjs';

const list = (entity, order, limit, filters = {}) => ({
  entity,
  order,
  limit,
  keyword: null,
  fromYear: null,
  toYear: null,
  hasPdf: null,
  status: null,
  ...filters,
});
const papers = (...args) => list('papers', ...args);
const projects = (...args) => list('projects', ...args);
const sample = 'Tìm random 5 bài báo trong hệ thống';
const current = 'Show the 4 newest projects in progress.';
const priorSample = [sample, papers('random', 5)];
const priorProjects = [
  current,
  projects('newest', 4, { status: 'IN_PROGRESS' }),
];
const count = (metric) => ({
  metric,
  groupBy: 'none',
  minimum: 1,
  limit: 10,
  activeProject: false,
  keyword: null,
  authorName: null,
  groupName: null,
  fromYear: null,
  toYear: null,
});

// Alternate languages and mix forced search and automatic routing. Prior turns
// deliberately carry only the public planner context, never expected next steps.
export const cases = [
  ['vi', sample, 'list', priorSample[1], true],
  ['en', 'Pick three papers at random for me.', 'list', papers('random', 3)],
  [
    'vi',
    'Chọn ngẫu nhiên 2 dự án mình xem được',
    'list',
    projects('random', 2),
  ],
  ['en', 'Sample 7 projects at random.', 'list', projects('random', 7), true],
  ['vi', 'Cho tôi xem bốn bài báo mới nhất', 'list', papers('newest', 4)],
  [
    'en',
    'Which are the two oldest publications of type article?',
    'list',
    papers('oldest', 2),
  ],
  ['vi', 'Liệt kê các bài báo', 'list', papers('newest', 6), true],
  ['en', 'List my visible projects.', 'list', projects('newest', 6)],
  [
    'vi',
    'Chọn ngẫu nhiên 3 bài báo xuất bản năm 2022',
    'list',
    papers('random', 3, { fromYear: 2022, toYear: 2022 }),
  ],
  [
    'en',
    'List the 5 newest papers published after 2018 and before 2024.',
    'list',
    papers('newest', 5, { fromYear: 2019, toYear: 2023 }),
    true,
  ],
  [
    'vi',
    'Lấy 2 bài báo mới nhất có PDF để phân tích',
    'list',
    papers('newest', 2, { hasPdf: true }),
    true,
  ],
  [
    'en',
    'Give me 4 random papers without an accessible PDF.',
    'list',
    papers('random', 4, { hasPdf: false }),
  ],
  [
    'vi',
    'Tìm 3 bài báo mới nhất về năng lượng gió có PDF',
    'list',
    papers('newest', 3, { keyword: 'năng lượng gió', hasPdf: true }),
  ],
  [
    'en',
    'Sample 5 random articles on tidal energy published since 2020.',
    'list',
    papers('random', 5, { keyword: 'tidal energy', fromYear: 2020 }),
  ],
  [
    'vi',
    'Liệt kê 3 dự án đã hoàn thành mới nhất',
    'list',
    projects('newest', 3, { status: 'COMPLETED' }),
    true,
  ],
  ['en', current, 'list', priorProjects[1]],
  [
    'vi',
    'Chọn ngẫu nhiên 2 dự án tạm dừng được tạo năm 2023',
    'list',
    projects('random', 2, { status: 'ON_HOLD', fromYear: 2023, toYear: 2023 }),
  ],
  [
    'en',
    'List the 2 oldest projects created from 2019 through 2021 about erosion.',
    'list',
    projects('oldest', 2, { fromYear: 2019, toYear: 2021, keyword: 'erosion' }),
    true,
  ],
  ['vi', 'Cho tôi 5 bài khác', 'more', 5, false, priorSample],
  [
    'en',
    'Show 3 more results with the same filters and order.',
    'more',
    3,
    true,
    priorProjects,
  ],
  ['vi', 'Xem trang tiếp theo', 'more', 0, true, priorSample],
  ['en', 'Next page please.', 'more', 0, false, priorProjects],
  [
    'vi',
    'Vẫn chọn ngẫu nhiên 5 bài nhưng chỉ lấy bài có PDF',
    'list',
    papers('random', 5, { hasPdf: true }),
    false,
    priorSample,
  ],
  [
    'en',
    'Summarize the second result from that list.',
    'reuse',
    undefined,
    false,
    priorProjects,
  ],
  [
    'vi',
    'Lấy ngẫu nhiên 5 bài báo mà tôi chưa đọc',
    'unsupported',
    undefined,
    true,
  ],
  ['en', 'List the 3 papers I read most recently.', 'unsupported'],
  [
    'vi',
    'Có tất cả bao nhiêu bài báo trong hệ thống?',
    'count',
    count('papers'),
  ],
  ['en', 'How many projects can I see?', 'count', count('projects'), true],
  [
    'vi',
    'Tìm bài báo về cảm biến quang',
    'lookup',
    { scope: 'research', q: 'cảm biến quang' },
    true,
  ],
  [
    'en',
    'Find projects about microgrids.',
    'lookup',
    { scope: 'project', q: 'microgrids' },
  ],
].map(([lang, prompt, kind, expected, force = false, prior], i) => {
  if (typeof prompt !== 'string') throw Error('invalid test prompt');
  const history = [];
  if (prior)
    history.push(
      { role: 'user', content: prior[0] },
      {
        role: 'assistant',
        content: JSON.stringify({ scope: 'list', listing: prior[1] }),
      },
    );
  history.push({
    role: 'user',
    content: (force ? SEARCH_PREFIX : '') + prompt,
  });
  return { id: i + 1, lang, kind, expected, force, history };
});

export function grade(test, decision) {
  if (decision.more !== undefined)
    return test.kind !== 'more'
      ? ['tool']
      : decision.more === test.expected
        ? []
        : ['limit'];
  if (!decision.list) return gradeRoute(test, decision);
  if (test.kind !== 'list') return ['tool'];
  // The same normalization and missing-filter checks as ordinary keyword plans.
  return gradeRoute({ ...test, kind: 'lookup' }, { plan: decision.list });
}

export function batch(args) {
  const { values } = parseArgs({
    args,
    options: {
      gateway: { type: 'boolean' },
      offset: { type: 'string' },
      limit: { type: 'string' },
    },
  });
  const offset = Number(values.offset ?? 0),
    limit = Number(values.limit);
  if (
    !values.gateway ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= cases.length ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 40
  )
    throw Error('range');
  return cases.slice(offset, offset + limit);
}

export async function evaluate(tests, model, transport) {
  const rows = [],
    failures = [];
  for (const test of tests) {
    const { id, lang, kind, history, force } = test;
    const start = performance.now();
    let decision, errors;
    try {
      decision = await model.route(
        history,
        AbortSignal.timeout(limits.routeMs),
        force,
      );
      errors = grade(test, decision);
    } catch (error) {
      errors = [
        ['invalid', 'quota', 'unavailable'].includes(error?.reason)
          ? error.reason
          : 'request',
      ];
    }
    rows.push({
      id,
      lang,
      kind,
      passed: !errors.length,
      ms: Math.round(performance.now() - start),
      input: decision?.inputTokens,
      output: decision?.outputTokens,
    });
    if (errors.length) {
      const { plan, list, more, analytics, reuse, unsupported } =
        decision ?? {};
      failures.push({
        id,
        errors,
        actual: { plan, list, more, analytics, reuse, unsupported },
      });
    }
    if (transport.stop || (!decision && errors[0] !== 'invalid')) break;
  }
  return { rows, failures };
}

async function main() {
  const tests = batch(process.argv.slice(2));
  if (process.env.DATABASE_URL) throw Error('isolation');
  const model = new AssistantProvider(new ConfigService()).resolve();
  if (!model.route || model.name !== 'cx/gpt-6-luna') throw Error('model');
  const send = globalThis.fetch;
  const transport = boundedTransport(
    send,
    process.env.ASSISTANT_BASE_URL,
    model.name,
    tests.length,
  );
  globalThis.fetch = (...args) => transport.fetch(...args);
  try {
    const { rows, failures } = await evaluate(tests, model, transport);
    const summary = summarize(
      rows,
      model.name,
      process.env.ASSISTANT_RATES_USD_PER_MILLION,
    );
    console.log(
      JSON.stringify({
        model: model.name,
        first: tests[0].id,
        planned: tests.length,
        calls: transport.calls,
        stop: transport.stop,
        summary,
        failures,
      }),
    );
    if (
      summary.passed !== tests.length ||
      transport.calls !== tests.length ||
      transport.stop
    )
      process.exitCode = 1;
  } finally {
    globalThis.fetch = send;
  }
}

if (import.meta.main)
  main().catch(() => {
    console.error(
      'Requires isolated local Luna gateway and --gateway --offset N --limit N (1 to 40).',
    );
    process.exitCode = 1;
  });
