import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reportModel } from './assistant-eval/report-data.mjs';
import { compareReviewed } from './assistant-campaign-report.mjs';

const fmt = (n) =>
  Number.isFinite(n)
    ? n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
    : '—';
const ratio = (v) => fmt((100 * v.pass) / v.total) + '%';
const time = (ms) => (Number.isFinite(ms) ? fmt(ms / 1000) + ' s' : '—');
const score = (s) => (s?.n ? fmt(100 * s.mean) + '% · ' + fmt(s.n) : '—');
const count = (v) => fmt(v.pass) + '/' + fmt(v.total);

function section(label, summary) {
  const v = summary.overall,
    s = v.scores;
  const line = (name, value) => '<li>' + name + '<b>' + value + '</b></li>';
  return (
    '<article><h2>' +
    label +
    '</h2><strong>' +
    count(v.scenarios) +
    '</strong> <em>' +
    ratio(v.scenarios) +
    '</em><p>Kịch bản đạt mọi tiêu chí</p><ul>' +
    line('Lượt đạt', count(v.turns)) +
    line('Lỗi / bỏ qua', fmt(v.turns.error) + ' / ' + fmt(v.turns.skipped)) +
    line('Đúng nội dung', score(s.contentAccuracy)) +
    line('Đủ nguồn', score(s.sourceIdentity)) +
    line('Bằng chứng top 5', score(s.evidenceHit)) +
    line('Trích dẫn đúng', score(s.citationPrecision)) +
    line('Bản nháp đủ ý', score(s.draftSufficiency)) +
    line('Lỗi quyền R12', fmt(v.errors.R12)) +
    line('p50 / p95', time(v.latency.p50) + ' / ' + time(v.latency.p95)) +
    '</ul></article>'
  );
}

export function dashboard(before, after, holdout, pairs, calls) {
  const groups = reportModel().groups;
  const groupRows = Object.entries(groups)
    .map(([id, label]) => {
      const a = before.byCategory[id]?.scenarios,
        b = after.byCategory[id]?.scenarios;
      if (!a || !b) return '';
      const delta = b.pass - a.pass;
      const cell = (v) =>
        '<td><div class="bar"><span style="width:' +
        Number((100 * v.pass) / v.total) +
        '%"></span></div>' +
        count(v) +
        '</td>';
      return (
        '<tr data-change="' +
        Math.sign(delta) +
        '"><th scope="row"><small>' +
        id +
        '</small>' +
        label +
        '</th>' +
        cell(a) +
        cell(b) +
        '<td class="' +
        (delta < 0 ? 'down' : '') +
        '">' +
        (delta > 0 ? '+' : '') +
        fmt(delta) +
        '</td></tr>'
      );
    })
    .join('');
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>ResearchOS · Đánh giá Phase 20</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f5f4;color:#163839;font:15px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header{background:#103739;color:white;border-top:5px solid #42c8ab}main,header>div{max-width:1170px;margin:auto;padding:28px clamp(16px,4vw,40px)}
header p{color:#d5eee7;margin:0}h1,h2{margin:0 0 8px;letter-spacing:-.025em}h1{font-size:clamp(26px,3vw,40px)}h2{font-size:19px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(285px,100%),1fr));gap:16px}
article,section{background:white;padding:22px;border:1px solid #d8e3de;border-radius:14px}article:nth-child(2){border-top:4px solid #087665}article:nth-child(3){background:#f8f7ee}
strong{font-size:36px;letter-spacing:-1px}em{font:600 18px system-ui;color:#087665}article p{margin:-2px 0 15px;color:#506964}
ul{margin:0;padding:0;list-style:none}li{display:flex;gap:5px;justify-content:space-between;padding:6px 0;border-top:1px solid #e9efec;font-size:14px}
section{margin:20px 0}section p{margin:4px 0 12px}.tools{display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between}
select{font:inherit;background:white;color:#163839;border:1px solid #8ea9a5;border-radius:7px;padding:4px 10px}.scroll{overflow-x:auto}
table{width:100%;min-width:600px;border-collapse:collapse;text-align:right}th,td{padding:9px 6px;border-top:1px solid #e2ebe7}th:first-child{text-align:left}small{color:#536c6d;margin-right:12px}
.bar{display:inline-block;margin-right:8px;border-radius:3px;overflow:hidden;width:clamp(64px,10vw,150px);height:8px;background:#edf1f0}
.bar span{background:#8aaba7;display:block;height:100%}td:nth-child(3) span{background:#087665}td:last-child{color:#087665;font-weight:700}td.down{color:#ac421e}footer{font-size:14px;color:#506964}
</style></head><body><header><div><p>RESEARCHOS &nbsp; / &nbsp; AI ASSISTANT &nbsp; / &nbsp; PHASE 20</p>
<h1>Chất lượng trả lời và bằng chứng</h1><p>Luna · Dữ liệu giả lập · ${fmt(calls)} / 2.000 lượt gọi trong Phase 20, gồm cả thử nghiệm và lần bị ngắt</p>
</div></header><main><div class="grid">${section('Phase 19 · Chấm lại', before)}${section('Phase 20 · Công khai', after)}${section('Phase 20 · Bộ kín', holdout)}</div>
<p>Số sau dấu · là số lượt có nhãn cho từng chỉ số. Trích dẫn được tính trung bình theo lượt. Bộ kín dùng câu hỏi riêng và chỉ đo sau khi khóa bản dựng.</p>
<section><div class="tools"><h2>So sánh từng nhóm công khai</h2>
<select aria-label="Lọc theo thay đổi" id="filter"><option value="">Mọi nhóm</option><option value="-1">Giảm</option><option value="1">Tăng</option><option value="0">Không đổi</option></select></div>
<p>${fmt(pairs.gained)} kịch bản chuyển sang đạt, ${fmt(pairs.lost)} chuyển sang trượt. ${fmt(pairs.both)} đạt cả hai lần, ${fmt(pairs.neither)} chưa đạt ở cả hai lần.</p>
<div class="scroll"><table><thead><tr><th>Nhóm</th><th>Phase 19</th><th>Phase 20</th><th>Chênh lệch</th></tr></thead><tbody>${groupRows}</tbody></table></div></section>
<footer>Mỗi hội thoại chỉ đạt khi mọi lượt đều đạt. p50 và p95 đo thời gian toàn lượt có quan sát, bao gồm lỗi. Kho tìm kiếm trong bộ nhớ, không dùng chỉ mục vector. Kết quả chưa phản ánh dữ liệu hay tải thực tế.
<p>Báo cáo từng lượt &nbsp; <a href="rescore-v2/report.html">Phase 19 chấm lại</a> · <a href="final/report.html">Phase 20 công khai</a> · <a href="holdout/report.html">Phase 20 bộ kín</a></p></footer>
<script>const filter=document.getElementById('filter');filter.onchange=()=>{for(const row of document.querySelectorAll('tbody tr'))row.hidden=!!filter.value&&filter.value!==row.dataset.change};</script></main></body></html>`;
}

if (import.meta.main) {
  const root = join(
    process.env.LOCALAPPDATA,
    'ResearchOS',
    'assistant-eval',
    'runs',
    'phase20',
  );
  assert.ok(
    !existsSync(join(root, 'running.lock')) &&
      existsSync(join(root, 'frozen.json')),
  );
  const read = (stage, file) =>
    readFileSync(join(root, stage, file), 'utf8').trim();
  const stages = ['rescore-v2', 'final', 'holdout'];
  const [a, b, c] = stages.map((stage) =>
    JSON.parse(read(stage, 'summary.json')),
  );
  assert.equal(a.run.corpus, b.run.corpus);
  assert.equal(b.run.assistant, c.run.assistant);
  const [before, after, holdout] = stages.map((stage) =>
    read(stage, 'results.jsonl').split('\n').map(JSON.parse),
  );
  const pairs = compareReviewed(before, after);
  compareReviewed(holdout, holdout);
  assert.equal(pairs.overall.n, 160);
  assert.equal(c.overall.scenarios.total, 40);
  for (const [stage, summary] of stages.map((stage, i) => [
    stage,
    [a, b, c][i],
  ])) {
    assert.equal(
      summary.overall.turns.total,
      JSON.parse(read(stage, 'manifest.json')).turns,
    );
  }
  const ledger = readFileSync(join(root, 'reservations.txt'), 'utf8');
  assert.match(ledger, /^(?:1\n){1,2000}$/);
  // The frozen evaluator labels its standalone HTML as Phase 19. Adjust
  // only the presentation of local copies, preserving raw rows and manifests.
  for (const stage of ['final', 'holdout']) {
    const file = join(root, stage, 'report.html');
    const html = readFileSync(file, 'utf8');
    writeFileSync(
      file,
      html.replace(
        'ResearchOS   /   Phase 19   /',
        'ResearchOS   /   Phase 20   /',
      ),
    );
  }
  writeFileSync(
    join(root, 'index.html'),
    dashboard(a, b, c, pairs.overall, ledger.length / 2),
    { mode: 0o600 },
  );
}
