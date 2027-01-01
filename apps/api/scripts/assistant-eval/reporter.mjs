import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reportModel } from './report-data.mjs';
import { dashboard } from './report-ui.mjs';

const model = reportModel();

function csv(rows, keys) {
  // All fields are already numbers, enum values or constrained identifiers.
  const headers = [
    'id',
    'turn',
    'category',
    'language',
    'difficulty',
    'split',
    'status',
    'errors',
    ...keys,
  ];
  return [
    headers,
    ...rows.map((r) => [
      r.id,
      r.turn,
      r.category,
      r.language,
      r.difficulty,
      r.split,
      r.status,
      r.errors.join('|'),
      ...keys.map((k) => r.metrics[k]),
    ]),
  ]
    .map((r) => r.join(',') + '\r\n')
    .join('');
}

export function writeReport(dir, manifest, rows) {
  const data = model.project(manifest, rows);
  const summary = model.summary(data);
  mkdirSync(dir, { recursive: true });
  const write = (name, body) => writeFileSync(join(dir, name), body, 'utf8');
  write('summary.json', JSON.stringify(summary, null, 2) + '\n');
  write(
    'failures.csv',
    csv(
      data.rows.filter((r) => r.status !== 'pass'),
      [],
    ),
  );
  write('latency.csv', csv(data.rows, Object.keys(model.times)));
  write('token-usage.csv', csv(data.rows, model.usageKeys));
  const payload = JSON.stringify(data).replaceAll('<', '\\u003c');
  write('report-data.json', payload + '\n');
  write(
    'report.html',
    `<!doctype html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>ResearchOS · Đánh giá AI Assistant</title>
<style>
*{box-sizing:border-box}
:root{font:15px/1.55 system-ui,sans-serif;color:#162f35;background:#f3f6f5;font-variant-numeric:tabular-nums}
body{margin:0}
header{background:#12353b;color:white;border-top:5px solid #44b99f}
main,.hero{max-width:1250px;padding:24px clamp(16px,4vw,44px);margin:auto}
h1{font-size:clamp(24px,4vw,38px);font-weight:550;letter-spacing:-.04em;margin:8px 0}
h2{font-size:18px;margin:0 0 12px}
p{margin:6px 0}
header p{color:#d6e9e7}
#mode{color:#8ee7d2;font-weight:650;letter-spacing:.06em;text-transform:uppercase;font-size:12px}
#meta{overflow-wrap:anywhere;font-size:14px}
section,article{border:1px solid #d8e2e0;background:white;padding:18px;min-width:0}
section{margin-bottom:16px}
.filters,.cards,.pair{display:grid;gap:12px}
.filters{grid-template-columns:repeat(auto-fit,minmax(135px,1fr));align-items:end}
.cards{grid-template-columns:repeat(auto-fit,minmax(175px,1fr));margin:16px 0}
.pair{grid-template-columns:1fr 1fr}
strong{color:#096659;display:block;font-size:28px;letter-spacing:-.04em}
label,small,.note,th{font-size:13px;color:#4c656a}
small{display:block}
select,button{display:block;font:inherit;font-size:14px;padding:7px;border:1px solid #b3c6c6;background:#fff;color:#193d42;width:100%;margin-top:4px;min-height:38px}
button{background:#145c53;color:white;border-color:#145c53;cursor:pointer}
input{max-width:100%;display:block;margin-top:8px}
.scroll{overflow:auto;max-height:460px}
table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap;font-size:14px}
td,th{padding:9px 10px;border-bottom:1px solid #e4ebea}
th{background:#eff5f4;position:sticky;top:0}
tr:hover td{background:#f1f8f6}
th:first-child,td:first-child{text-align:left}
.fail,.error,#problem{color:#a13728}
.review{color:#966200}.pass{color:#096659}
progress{accent-color:#168574;width:72px;margin-right:10px}
@media(max-width:780px){.pair{display:block}.cards{grid-template-columns:1fr 1fr}.cards article{padding:12px}strong{font-size:23px}}
@media print{.scroll{max-height:none;overflow:visible}.controls{display:none}section,article{break-inside:avoid}table{font-size:10px}td,th{padding:4px}.pair{display:block}}
</style>
<body>
<header><div class="hero">
<div id="mode"></div><h1>Đánh giá AI Assistant</h1><p id="meta"></p><p id="scope"></p>
</div></header>
<main>
<section class="controls"><div id="filters" class="filters"></div>
<p class="note">Bộ lọc giữ toàn bộ lượt của kịch bản. Trạng thái áp dụng cho cả kịch bản.</p>
<details><summary>So sánh với lần chạy khác</summary>
<label>Mở report-data.json trên máy. Chỉ so sánh cùng chế độ và cùng tập lượt.
<input type="file" id="compare" accept=".json"></label>
<p role="alert" id="problem"></p></details></section>
<div id="result"></div>
<p class="note">Dấu — biểu thị thiếu dữ liệu hoặc chỉ số không áp dụng. P50 và p95 lấy thứ hạng làm tròn lên. Với ít hơn 20 mẫu, p95 trùng giá trị lớn nhất. Có thể lọc bảng để đối chiếu từng nhóm.</p>
</main>
<script>(${dashboard})( (${reportModel})(), ${payload} );</script>
</body></html>`,
  );
  return summary;
}
