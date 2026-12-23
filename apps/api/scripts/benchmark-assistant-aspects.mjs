// Synthetic fixtures, one passage per page. Isolate semantic coverage by
// setting lexical contributions to zero in both arms. No PostgreSQL or gateway.
import assert from 'node:assert/strict';
import { PdfEmbeddings, encodePdfVector } from '@researchos/database';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import {
  pdfSubqueries,
  rankPdfAspects,
  rankPdfWindows,
} from '../dist/modules/assistant/pdf-ranking.js';

// Each pair asks for the same evidence with different phrasing. Page numbers
// are one-based. The distractors concern the same topic but other measurements.
const papers = [
  {
    pages: [
      'The participants completed a screening survey in their first language.',
      'A computer lottery assigned each clinic to a treatment arm.',
      'At enrollment the mean patient age was 53 years.',
      'Clinic staff were trained for two weeks before enrollment.',
      'Mean systolic blood pressure fell by 7 mmHg after treatment.',
      'The control arm received an information leaflet.',
      'Home care records were held on an encrypted server.',
      'Rural hospitals were excluded, limiting generalization beyond urban clinics.',
    ],
    targets: [2, 5, 8],
    en: 'How were clinics allocated to groups? What change in blood pressure was observed? Why might the findings not transfer to the countryside?',
    vi: 'Cơ sở y tế được chia nhóm ra sao? Huyết áp thay đổi thế nào? Vì sao khó áp dụng kết quả ở nông thôn?',
  },
  {
    pages: [
      'News stories were collected from nine regional newspapers.',
      'Headlines and bylines were removed before preprocessing.',
      'Each news topic was labeled by a pair of independent linguists.',
      'All newspaper URLs were replaced by placeholders.',
      'The corpus contains five distinct news categories.',
      'Agreement between annotators reached a Cohen kappa of 0.81.',
      'Accuracy on held-out articles was 78 percent.',
      'After release a publisher requested deletion of two stories.',
    ],
    targets: [1, 3, 6],
    en: 'Describe the origin of the text collection, who assigned the labels, and how consistently the reviewers agreed.',
    vi: 'Văn bản lấy từ nguồn nào, ai thực hiện gán nhãn và độ đồng thuận giữa các chuyên gia là bao nhiêu?',
  },
  {
    pages: [
      'The field plots received equal doses of potassium.',
      'Weather sensors recorded sunlight intensity every hour.',
      'A late frost suppressed early root development.',
      'We provided water through buried drip lines.',
      'Plants were harvested after four months of growth.',
      'There were six plots in each treatment group.',
      'The experimental rows produced 16 percent more grain than controls.',
      'Leaf moisture was measured using a portable probe.',
    ],
    targets: [3, 4, 7],
    en: 'What hampered root growth; how were the crops irrigated; what was the relative gain in yield?',
    vi: 'Yếu tố nào cản trở rễ phát triển; cây được tưới bằng cách nào; năng suất tăng tương đối bao nhiêu?',
  },
  {
    pages: [
      'Engineers mounted the microphones above the train doors.',
      'We discarded recordings made while the vehicle was moving.',
      'No personally identifying speech was retained.',
      'Only a single railway operator granted access to its fleet.',
      'At a sampling frequency of 48 kHz the recorder captured transient clicks.',
      'The maintenance team performed a manual inspection each Friday.',
      'Signals from two channels were processed separately.',
      'The classifier issued four false alarms over the observation period.',
    ],
    targets: [1, 2, 5, 8],
    en: 'Where were audio sensors installed? Which sound samples were rejected? At what rate was audio digitized? How often did the system raise a spurious alert?',
    vi: 'Cảm biến âm thanh được đặt ở đâu? Những bản ghi nào bị loại? Tần số lấy mẫu là bao nhiêu? Có bao nhiêu cảnh báo nhầm?',
  },
  {
    pages: [
      'An external committee approved this educational intervention.',
      'Undergraduates attended lectures on hypothesis testing.',
      'Teachers graded homework using a standardized rubric.',
      'Participants were recruited through the campus mailing list.',
      'The final exam took place in the same room as the entrance test.',
      'The median exam grade improved by eleven points.',
      'Workshop videos were published after the course concluded.',
      'The absence of a control group precludes a causal interpretation.',
    ],
    targets: [4, 6, 8],
    en: 'Explain how students were recruited, the size of the improvement on the exam, and the obstacle to attributing it to the course.',
    vi: 'Sinh viên được tuyển qua kênh nào, điểm thi tăng bao nhiêu và vì sao chưa thể kết luận quan hệ nhân quả?',
  },
  {
    pages: [
      'The bridge was instrumented before traffic resumed in spring.',
      'Fourteen accelerometers monitored vibration at the central span.',
      'Travel times were measured using cameras at each entrance.',
      'A simulation represents the deck as a grid of finite elements.',
      'Saltwater corrosion damaged the joints of the northern ramp.',
      'Weekend freight traffic was diverted during repairs.',
      'Battery exhaustion caused a data outage lasting six hours.',
      'No driver identification information was stored.',
    ],
    targets: [2, 7],
    en: 'How many instruments tracked oscillations and what caused the gap in sensor readings?',
    vi: 'Có bao nhiêu thiết bị theo dõi rung động và vì lý do gì việc thu dữ liệu bị gián đoạn?',
  },
];

async function run() {
  assert.deepEqual(process.argv.slice(2), ['--local']);
  const local = new PdfEmbeddings({
    baseURL: 'http://127.0.0.1:11434',
    model: 'qwen3-embedding:0.6b',
  });
  const signal = AbortSignal.timeout(90000);
  const digest = await local.digest(signal);
  const k = limits.pdfPages;
  const measurements = [];
  for (const { pages, targets, en, vi } of papers) {
    const docs = await local.documents(pages, digest, signal);
    const vectors = docs.map(encodePdfVector);
    const lexical = pages.map(() => 0);
    const score = (query) => local.storedScores(query, vectors, digest, signal);
    const coverage = (order) =>
      targets.filter((page) => order.slice(0, k).includes(page - 1)).length;
    for (const [lang, question] of Object.entries({ en, vi })) {
      const start = performance.now();
      const dense = await score(question);
      const baseline = coverage(rankPdfWindows(dense, lexical));
      const baselineMs = performance.now() - start;
      const clauses = pdfSubqueries(question, k);
      const aspects = [];
      for (const clause of clauses) aspects.push(await score(clause));
      const expanded = coverage(rankPdfAspects(dense, lexical, aspects, k));
      measurements.push({
        lang,
        target: targets.length,
        baseline,
        expanded,
        baselineMs,
        expandedMs: performance.now() - start,
        clauses: clauses.length,
      });
    }
  }
  assert.equal(await local.digest(signal), digest);
  const report = {};
  for (const group of ['all', 'vi', 'en']) {
    const rows = measurements.filter(
      (r) => group === 'all' || r.lang === group,
    );
    const sum = (field) => rows.reduce((acc, row) => acc + row[field], 0);
    const summary = (field) => {
      const times = rows.map((row) => row[field + 'Ms']).sort((a, b) => a - b);
      const quantile = (p) =>
        Math.round(times[Math.ceil(p * times.length) - 1]);
      return {
        hits: sum(field),
        complete: rows.filter((r) => r[field] === r.target).length,
        p50Ms: quantile(0.5),
        p95Ms: quantile(0.95),
      };
    };
    report[group] = {
      questions: rows.length,
      targets: sum('target'),
      clauses: sum('clauses'),
      baseline: summary('baseline'),
      expanded: summary('expanded'),
      worse: rows.filter((r) => r.expanded < r.baseline).length,
    };
  }
  console.log(JSON.stringify({ k, papers: papers.length, report }, null, 2));
}

await run().catch(() => {
  console.error(
    'Use --local with a built API and an available local embedding model.',
  );
  process.exitCode = 1;
});
