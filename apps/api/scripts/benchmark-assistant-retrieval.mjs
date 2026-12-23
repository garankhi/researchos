// Synthetic fixtures only. Gateway access requires explicit --rewrite.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PdfEmbeddings } from '@researchos/database';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { rankPdfWindows } from '../dist/modules/assistant/pdf-ranking.js';

const args = process.argv.slice(2);
assert.ok(
  args.length === 0 ||
    (args.length === 1 &&
      ['--rewrite', '--holdout', '--confirmation'].includes(args[0])),
  'Use --holdout, --confirmation or --rewrite separately. Both evaluation sets are local only.',
);
const isHoldout = args[0] === '--holdout' || args[0] === '--confirmation';

// One short passage per page. Each marked page has three independently worded
// queries. Distractors come from the same paper, as in selected-PDF analysis.
const development = [
  [
    [
      'We photographed photovoltaic cells in darkness using electroluminescence.',
    ],
    [
      'The train and test split was grouped by factory to avoid leakage between production lines.',
      'train and test split grouped by factory',
      'How did the authors prevent contamination across manufacturing sites?',
      'Comment les auteurs ont-ils séparé les usines pour éviter la fuite des données ?',
    ],
    ['A convolutional network localized microcracks with bounding boxes.'],
    [
      'The annotation protocol required two independent raters to agree before a label was accepted.',
      'annotation protocol independent raters',
      'Who had to reach consensus to validate each tag?',
      'Cần bao nhiêu người đồng ý để nhãn được chấp nhận?',
    ],
    [
      'Image augmentation included horizontal flips and random rotations.',
      'image augmentation random rotations',
      'How were artificial views created by turning or mirroring photographs?',
      'Comment les auteurs ont-ils augmenté les images par symétrie et rotation ?',
    ],
    [
      'The model detected defects with a precision of 93 percent on the held-out production line.',
    ],
    [
      'Inference on an inexpensive edge processor took 48 milliseconds per cell.',
      'inference edge processor milliseconds',
      'What was the prediction latency on low-cost hardware?',
      'Bộ xử lý giá rẻ mất bao lâu để dự đoán cho một tế bào quang điện?',
    ],
    ['The training server used four accelerators for twelve hours.'],
  ],
  [
    [
      'Les capteurs ont enregistré la température de surface toutes les dix minutes.',
      'capteurs température de surface',
      'À quelle fréquence la chaleur du sol a-t-elle été mesurée ?',
      'How often did sensors measure ground temperature?',
    ],
    ['Les relevés nocturnes montrent un îlot de chaleur au centre-ville.'],
    [
      'Les arbres ont réduit la température maximale dans les rues ombragées.',
      'arbres température maximale rues ombragées',
      'Quel effet la végétation a-t-elle eu sur le pic thermique des voies couvertes ?',
      'Cây xanh làm thay đổi nhiệt độ cao nhất trên đường phố như thế nào?',
    ],
    [
      'Le satellite a estimé la couverture végétale à partir des bandes infrarouges.',
    ],
    [
      'Les données manquantes ont été remplacées par la médiane des stations voisines.',
    ],
    [
      'Les sondes ont été étalonnées dans un bain de glace avant le déploiement.',
      'sondes bain de glace',
      'Comment a-t-on vérifié la justesse des instruments avant leur installation ?',
      'How were the instruments calibrated before installation?',
    ],
    [
      'Le vent et la pluie expliquent une partie des variations entre quartiers.',
    ],
    [
      'La limite principale est une seule saison estivale sans suivi en hiver.',
      'limite saison estivale hiver',
      'Quelles périodes de l’année échappent au suivi ?',
      'Nhóm nghiên cứu thiếu quan sát vào mùa nào trong năm?',
    ],
  ],
  [
    ['Nhóm khảo sát người đi xe buýt tại các bến trung tâm vào giờ cao điểm.'],
    [
      'Thời gian chờ được tính từ lúc hành khách tới trạm đến khi lên xe.',
      'thời gian chờ hành khách',
      'Hai thời điểm nào giới hạn khoảng đợi ở bến?',
      'How did the authors define passenger waiting time?',
    ],
    [
      'Giá vé giảm cho sinh viên làm tăng số lượt sử dụng cuối tuần.',
      'giá vé giảm sinh viên cuối tuần',
      'Chính sách ưu đãi cho người học ảnh hưởng lượng đi lại ngày nghỉ ra sao?',
      'Quel effet le tarif étudiant a-t-il eu sur la fréquentation du week-end ?',
    ],
    ['Chi phí vận hành tăng vì giá nhiên liệu cao hơn dự kiến.'],
    ['Các tuyến ngoại ô bị loại vì thiết bị định vị thường mất tín hiệu.'],
    [
      'Tọa độ được làm tròn đến ô lưới một kilômét để bảo vệ quyền riêng tư.',
      'tọa độ ô lưới quyền riêng tư',
      'Nhóm đã giảm độ chính xác vị trí nhằm tránh nhận dạng cá nhân bằng cách nào?',
      'How was location precision reduced to protect privacy?',
    ],
    ['Tài xế trả lời phỏng vấn về tình trạng ùn tắc gần trường học.'],
    [
      'Sai số dự báo được đo bằng độ lệch tuyệt đối trung bình trên bảy ngày.',
      'sai số dự báo độ lệch tuyệt đối',
      'Đại lượng nào đánh giá chênh lệch giữa ước tính và thực tế trong một tuần?',
      'Quelle métrique mesure l’erreur de prévision sur sept jours ?',
    ],
  ],
];
const groups = ['literal', 'paraphrase', 'crossLanguage'];
const dataset =
  args[0] === '--confirmation'
    ? (await import('./assistant-retrieval-confirmation.mjs')).holdout
    : isHoldout
      ? (await import('./assistant-retrieval-holdout.mjs')).holdout
      : development.map((paper) => ({
          passages: paper.map(([text]) => text),
          probes: paper.flatMap(([, ...questions], target) =>
            questions.map((question, i) => ({
              question,
              target,
              group: groups[i],
            })),
          ),
        }));
const papers = dataset.map(({ passages }) => passages);
const cases = dataset.flatMap(({ probes, passages }, doc) =>
  probes.map(({ question, target, group }) => {
    assert.ok(
      Number.isInteger(target) && target >= 0 && target < passages.length,
    );
    return {
      question,
      target,
      doc,
      group: group === 'cross' ? 'crossLanguage' : group,
    };
  }),
);
assert.ok(cases.every(({ group }) => groups.includes(group)));
assert.ok(groups.every((group) => cases.some((c) => c.group === group)));
// Choose weights using development results before running the unseen papers.
const candidateWeights = isHoldout ? [] : [0, 0.1, 0.25, 0.5, 0.75, 1];
const methods = new Map([
  ['production', undefined],
  ...candidateWeights.map((w) => ['lexicalWeight' + w, w]),
]);
const model = 'qwen3-embedding:0.6b';
const baseURL = 'http://127.0.0.1:11434';
const local = new PdfEmbeddings({ baseURL, model });
const k = limits.pdfPages;
const round = (n) => Number(n.toFixed(3));

function lexical(inputs = cases) {
  // This is the single-snippet case of AssistantPdf, without the optional
  // gateway rewrite. Use an isolated read-only connection to the postgres DB.
  const literal = (text) =>
    "convert_from(decode('" +
    Buffer.from(text).toString('base64') +
    "','base64'),'UTF8')";
  const statements = inputs.map(({ question, doc }) => {
    const tokens = question
      .toLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu);
    const terms = [...new Set(tokens)].slice(0, limits.pdfTerms).join(' | ');
    const pages = papers[doc]
      .map((text, page) => '(' + page + ',' + literal(text) + ')')
      .join(',');
    return `WITH pages(page, content) AS (VALUES ${pages}),
      words AS (SELECT page, to_tsvector('simple',content) AS doc,
        to_tsquery('simple',${literal(terms)}) AS q FROM pages),
      bands AS (SELECT page, ntile(${k}) OVER (ORDER BY page) AS band,
        ts_rank(doc,q) AS score, ts_rank('{1,1,1,1}'::real[],doc,q) AS unit_score FROM words),
      ranked AS (SELECT *, row_number() OVER (PARTITION BY band ORDER BY score DESC,page) AS pos FROM bands)
      SELECT json_agg(json_build_array(page,score,unit_score) ORDER BY score DESC,pos,band) FROM ranked;`;
  });
  const input = [
    'BEGIN READ ONLY;',
    "SET LOCAL statement_timeout='3s';",
    '\\timing on',
    ...statements,
    '\\timing off',
    'ROLLBACK;',
  ].join('\n');
  const p = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      'researchos-postgres-1',
      'psql',
      '-X',
      '-qAt',
      '-w',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'postgres',
    ],
    { input, encoding: 'utf8', timeout: 20000 },
  );
  assert.equal(p.status, 0, 'Local read-only PostgreSQL benchmark unavailable');
  const lines = p.stdout.trim().split(/\r?\n/);
  const ranks = lines
    .filter((s) => s.startsWith('['))
    .map((s) => JSON.parse(s));
  const ms = lines.flatMap((s) =>
    s.startsWith('Time:') ? [parseFloat(s.split(':')[1])] : [],
  );
  assert.equal(ranks.length, cases.length);
  assert.equal(ms.length, cases.length);
  return { ranks, ms };
}

let tokens = 0;
async function embed(input) {
  const res = await fetch(new URL('/api/embed', baseURL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify({ model, input, truncate: false }),
    signal: AbortSignal.timeout(60000),
  });
  assert.ok(res.ok, 'Local Ollama model unavailable: ' + model);
  const data = await res.json();
  assert.equal(data.embeddings.length, input.length);
  tokens += data.prompt_eval_count;
  return data.embeddings.map((v) => {
    const norm = Math.hypot(...v);
    assert.ok(norm > 0);
    assert.equal(v.length, 1024);
    return Float32Array.from(v, (x) => x / norm);
  });
}

function percentile(times, p) {
  return round(
    [...times].sort((a, b) => a - b)[Math.ceil(p * times.length) - 1],
  );
}

async function measureRewrite() {
  await import('reflect-metadata');
  const { ConfigService } = await import('@nestjs/config');
  const { AssistantProvider } =
    await import('../dist/modules/assistant/assistant-provider.js');
  const provider = new AssistantProvider(new ConfigService());
  assert.equal(provider.mode, 'gateway');
  const gateway = provider.resolve(true);
  const inputs = [],
    elapsed = [];
  let fallback = 0,
    tokens = 0,
    unknown = 0;
  for (const c of cases) {
    const start = performance.now();
    const r = await gateway
      .rewrite(c.question, AbortSignal.timeout(limits.routeMs))
      .catch((error) => {
        console.error(
          JSON.stringify({
            rewrite: error.reason === 'quota' ? 'quota' : 'unavailable',
            completed: inputs.length,
            total: cases.length,
          }),
        );
        process.exitCode = 1;
        return undefined;
      });
    if (!r) return;
    elapsed.push(performance.now() - start);
    if (!r.query) fallback++;
    if (r.inputTokens == null || r.outputTokens == null) unknown++;
    else tokens += r.inputTokens + r.outputTokens;
    inputs.push({ ...c, question: r.query ?? c.question });
  }
  const result = lexical(inputs);
  return {
    ...result,
    elapsed,
    summary: { model: gateway.name, fallback, tokens, unknown },
  };
}
const { ranks, ms } = lexical();
const rewrite = args[0] === '--rewrite' ? await measureRewrite() : undefined;
const digest = await local.digest(AbortSignal.timeout(5000));
const vectors = [];
const start = performance.now();
for (const paper of papers) vectors.push(await embed(paper));
const indexMs = round(performance.now() - start);
const indexTokens = tokens;
const measurements = [];
for (const [i, { question, doc, target, group }] of cases.entries()) {
  const timer = performance.now();
  const [query] = await embed([
    'Instruct: Given a scientific question, retrieve a passage that answers it.\nQuery: ' +
      question,
  ]);
  const rank = (values) =>
    values.map((_, j) => j).sort((a, b) => values[b] - values[a] || a - b);
  const scores = vectors[doc].map((v) =>
    Math.max(
      -1,
      Math.min(
        1,
        v.reduce((sum, x, j) => sum + x * query[j], 0),
      ),
    ),
  );
  const scoringMs = performance.now() - timer;
  const dense = rank(scores);
  const denseMs = performance.now() - timer;
  const lexicalScores = new Array(scores.length);
  // Compute both in SQL. Rescaling floating-point results can change ties in Phase 7.
  const legacyScores = new Array(scores.length);
  for (const [page, score, unitScore] of ranks[i]) {
    legacyScores[page] = score;
    lexicalScores[page] = unitScore;
  }
  const lexicalHits = ranks[i]
    .filter(([, score]) => score > 0)
    .map(([page]) => page);
  const lexicalOrder = ranks[i].map(([page]) => page);
  // Retain the original Phase 5 baseline, which breaks lexical ties by page band.
  const rrf = rank(
    papers[doc].map((_, page) => {
      const j = lexicalHits.indexOf(page);
      return 1 / (61 + dense.indexOf(page)) + (j < 0 ? 0 : 1 / (61 + j));
    }),
  );
  const rrfMs = ms[i] + performance.now() - timer;
  // Phase 7 broke lexical and fused ties in semantic rank order.
  const startLegacy = performance.now();
  const literal = dense
    .filter((page) => legacyScores[page] > 0)
    .sort((a, b) => legacyScores[b] - legacyScores[a]);
  const legacy = dense.map((page, index) => {
    const j = literal.indexOf(page);
    return { page, score: 1 / (61 + index) + (j < 0 ? 0 : 1 / (61 + j)) };
  });
  legacy.sort((a, b) => b.score - a.score);
  const legacyMs = ms[i] + denseMs + performance.now() - startLegacy;
  const ranked = {};
  for (const [method, weight] of methods) {
    const started = performance.now();
    const order = rankPdfWindows(scores, lexicalScores, weight);
    ranked[method + 'Ms'] = ms[i] + scoringMs + performance.now() - started;
    ranked[method] = order.indexOf(target) + 1;
  }
  measurements.push({
    group,
    ...ranked,
    ...(rewrite && {
      rewrite: rewrite.ranks[i].findIndex(([page]) => page === target) + 1,
      rewriteMs: rewrite.elapsed[i] + rewrite.ms[i],
    }),
    lexical: lexicalOrder.indexOf(target) + 1,
    dense: dense.indexOf(target) + 1,
    rrf: rrf.indexOf(target) + 1,
    rrfPhase7: legacy.findIndex(({ page }) => page === target) + 1,
    lexicalMs: ms[i],
    denseMs,
    rrfMs,
    rrfPhase7Ms: legacyMs,
  });
}
assert.equal(
  await local.digest(AbortSignal.timeout(5000)),
  digest,
  'Model changed',
);
const report = {
  dataset: isHoldout ? args[0].slice(2) : 'development',
  model,
  digest,
  rewrite: rewrite?.summary,
  passages: papers.flat().length,
  queries: cases.length,
  dimensions: vectors[0][0].length,
  k,
  indexMs,
  indexTokens,
  queryTokens: tokens - indexTokens,
  quality: {},
  latency: {},
};
for (const method of [
  'lexical',
  'dense',
  'rrf',
  'rrfPhase7',
  ...methods.keys(),
  ...(rewrite ? ['rewrite'] : []),
]) {
  const times = measurements.map((m) => m[method + 'Ms']);
  report.latency[method] = {
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
  };
  report.quality[method] = {};
  for (const group of ['all', ...groups]) {
    const subset = measurements.filter(
      (m) => group === 'all' || m.group === group,
    );
    const positions = subset.map((m) => m[method]);
    const groupTimes = subset.map((m) => m[method + 'Ms']);
    assert.ok(positions.every((n) => n > 0));
    report.quality[method][group] = {
      total: positions.length,
      first: positions.filter((n) => n === 1).length,
      inTopK: positions.filter((n) => n <= k).length,
      p50Ms: percentile(groupTimes, 0.5),
      p95Ms: percentile(groupTimes, 0.95),
      mrr: round(
        positions.reduce((sum, n) => sum + 1 / n, 0) / positions.length,
      ),
    };
  }
}
console.log(JSON.stringify(report, null, 2));
