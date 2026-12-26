// No imports or external assets. The report is usable from a file:// URL.
export function dashboard(model, data) {
  const { run, rows } = data;
  const { groups, labels, reasons, scenarios, aggregate, grouped } = model;
  const get = (id) => document.getElementById(id);
  const fmt = (n) =>
    n == null ? '—' : n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  const pct = (n) => (n == null ? '—' : fmt(n * 100) + '%');
  const live = run.mode === 'gateway';
  get('mode').textContent =
    'ResearchOS   /   Phase 19   /   ' + (live ? 'Gateway' : 'Mô phỏng');
  const title = (r) =>
    [
      r.runId,
      r.model,
      r.condition,
      'Git ' + r.commit.slice(0, 12),
      'Bản dựng ' + r.assistant.slice(0, 12),
      'Dữ liệu ' + r.corpus.slice(0, 12),
    ].join('  ·  ');
  get('meta').textContent = title(run);
  get('scope').textContent = live
    ? 'Mô hình thật trên dịch vụ dữ liệu mô phỏng. Điểm chất lượng chỉ tính các lượt có nhãn.'
    : 'Kiểm tra quy trình với phản hồi mô phỏng. Thời gian, token và trạng thái ở đây chỉ phản ánh lần chạy thử.';
  const node = (parent, tag, text, cls) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  };
  const result = get('result');
  function panel(title, parent = result) {
    const el = node(parent, 'section');
    node(el, 'h2', title);
    return el;
  }
  function table(parent, headers, records) {
    const table = node(node(parent, 'div', null, 'scroll'), 'table');
    const heading = node(node(table, 'thead'), 'tr');
    for (const h of headers) node(heading, 'th', h);
    const body = node(table, 'tbody');
    for (const record of records) {
      const tr = node(body, 'tr');
      for (const value of record) {
        const cell = node(tr, 'td');
        if (typeof value === 'function') value(cell);
        else cell.textContent = value;
      }
    }
    if (!records.length)
      node(parent, 'p', 'Không có dữ liệu trong bộ lọc này.', 'note');
  }
  const terms = {
    development: 'Phát triển',
    validation: 'Xác nhận',
    vi: 'Tiếng Việt',
    en: 'Tiếng Anh',
    mixed: 'Việt và Anh',
    noisy: 'Viết tắt, lỗi gõ',
    easy: 'Dễ',
    medium: 'Vừa',
    hard: 'Khó',
    edge: 'Biên',
  };
  const caption = (k) =>
    groups[k]
      ? k + ' · ' + groups[k]
      : (labels[k] ?? terms[k] ?? reasons[k] ?? k);
  const filters = get('filters');
  const all = scenarios(rows);
  const fields = {
    category: 'Nhóm tác vụ',
    language: 'Ngôn ngữ',
    difficulty: 'Độ khó',
    split: 'Tập đánh giá',
    status: 'Trạng thái',
    errors: 'Nhóm lỗi',
  };
  const controls = Object.entries(fields).map(([key, text]) => {
    const select = node(node(filters, 'label', text), 'select');
    node(select, 'option', 'Tất cả').value = '';
    for (const v of [...new Set(all.flatMap((s) => s[key]))].sort())
      node(select, 'option', caption(v)).value = v;
    select.onchange = render;
    return [key, select];
  });
  let previous = null;
  const compare = get('compare');
  node(filters, 'button', 'Đặt lại').onclick = () => {
    for (const [, el] of controls) el.value = '';
    previous = null;
    compare.value = '';
    get('problem').textContent = '';
    render();
  };
  const identity = (items) =>
    JSON.stringify(
      items
        .map((r) =>
          [r.id, r.turn, r.category, r.language, r.difficulty, r.split].join(
            ':',
          ),
        )
        .sort(),
    );
  compare.onchange = async () => {
    previous = null;
    get('problem').textContent = '';
    const file = compare.files[0];
    if (file) {
      try {
        if (file.size > 8_000_000) throw Error();
        const parsed = JSON.parse(await file.text());
        const other = model.project(parsed.run, parsed.rows);
        if (
          other.run.mode !== run.mode ||
          other.run.corpus !== run.corpus ||
          identity(rows) !== identity(other.rows)
        )
          throw Error();
        previous = other;
      } catch {
        get('problem').textContent =
          'Tệp không phù hợp. Kiểm tra định dạng, chế độ, dữ liệu, tập lượt và giới hạn 8 MB.';
      }
    }
    render();
  };
  function render() {
    const selected = all.filter((s) =>
      controls.every(
        ([k, el]) =>
          !el.value ||
          (k === 'errors' ? s.errors.includes(el.value) : s[k] === el.value),
      ),
    );
    const turns = selected.flatMap((s) => s.turns);
    const stats = aggregate(turns);
    const { scenarios: c, latency: l, usage: u } = stats;
    result.replaceChildren();
    const cards = node(result, 'div', null, 'cards');
    function card(name, number, note) {
      const a = node(cards, 'article');
      node(a, 'small', name);
      node(a, 'strong', number);
      node(a, 'small', note);
    }
    card(
      'Kịch bản đạt',
      c.pass + ' / ' + c.total,
      turns.length + ' lượt · ' + c.skipped + ' kịch bản bỏ qua',
    );
    card(
      'Cần kiểm tra',
      c.fail + c.error + c.review,
      c.fail + ' không đạt · ' + c.error + ' lỗi · ' + c.review + ' chờ duyệt',
    );
    card(
      'P95 toàn lượt (ms)',
      fmt(l.p95),
      'P50 ' + fmt(l.p50) + ' · n = ' + l.n,
    );
    card(
      'Lần gọi mô hình',
      fmt(u.modelCalls.knownTotal),
      'Thiếu ' + u.modelCalls.unknown + ' lượt',
    );
    card(
      'Lần gọi công cụ',
      fmt(u.toolCalls.knownTotal),
      'Lặp cùng đầu vào ' + fmt(u.duplicateToolCalls.knownTotal),
    );
    if (previous) {
      const ids = new Set(selected.map((s) => s.id));
      const old = aggregate(previous.rows.filter((r) => ids.has(r.id)));
      const p = panel('Đối chiếu cùng kịch bản');
      node(p, 'p', 'Đối chứng · ' + title(previous.run), 'note');
      node(
        p,
        'p',
        'Trạng thái và lỗi được lọc theo lần chạy hiện tại. Kiểm tra phiên bản dữ liệu và điều kiện đo trước khi kết luận.',
        'note',
      );
      table(
        p,
        [
          'Lần chạy',
          'Đạt / tổng',
          'Lượt có thời gian',
          'P50 (ms)',
          'P95 (ms)',
          'LLM',
          'Công cụ',
        ],
        [stats, old].map((s, i) => [
          i ? 'Đối chứng' : 'Hiện tại',
          s.scenarios.pass + ' / ' + s.scenarios.total,
          s.latency.n,
          fmt(s.latency.p50),
          fmt(s.latency.p95),
          fmt(s.usage.modelCalls.knownTotal),
          fmt(s.usage.toolCalls.knownTotal),
        ]),
      );
    }
    const breakdown = panel('Kết quả theo tác vụ');
    table(
      breakdown,
      [
        'Tác vụ',
        'Đạt / tổng',
        'Chờ duyệt',
        'Bỏ qua',
        'Lượt đo',
        'P50 (ms)',
        'P95 (ms)',
        'Max (ms)',
      ],
      Object.entries(grouped(turns, 'category'))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, s]) => [
          caption(k),
          s.scenarios.pass + ' / ' + s.scenarios.total,
          s.scenarios.review,
          s.scenarios.skipped,
          s.latency.n,
          fmt(s.latency.p50),
          fmt(s.latency.p95),
          fmt(s.latency.max),
        ]),
    );
    if (live) {
      const score = panel('Chất lượng câu trả lời');
      table(
        score,
        ['Chỉ số', 'Lượt có điểm', 'Trung bình'],
        Object.entries(stats.scores).map(([key, s]) => [
          model.scoreNames[key],
          s.n,
          (cell) => {
            if (s.mean != null) {
              const bar = node(cell, 'progress');
              bar.value = s.mean;
              bar.setAttribute('aria-label', model.scoreNames[key]);
            }
            cell.append(key === 'mrr' ? fmt(s.mean) : pct(s.mean));
          },
        ]),
      );
      node(
        score,
        'p',
        'Trung bình theo lượt có điểm. Với tỷ lệ thiếu căn cứ, thấp hơn là tốt hơn.',
        'note',
      );
    }
    const pair = node(result, 'div', null, 'pair');
    const stage = panel('Thời gian từng bước (ms)', pair);
    table(
      stage,
      ['Công đoạn', 'n', 'P50', 'P95', 'Max'],
      Object.entries(stats.stages).map(([key, s]) => [
        model.times[key],
        s.n,
        fmt(s.p50),
        fmt(s.p95),
        fmt(s.max),
      ]),
    );
    node(
      stage,
      'p',
      'Các bước có thể chồng lấn. Tổng thời gian đo riêng cho mỗi lượt.',
      'note',
    );
    const usage = panel('Tài nguyên và hoạt động', pair);
    const names = {
      inputTokens: 'Token vào',
      outputTokens: 'Token ra',
      modelCalls: 'Gọi mô hình',
      gatewayCalls: 'Yêu cầu gateway',
      modelFailures: 'Lỗi mô hình',
      toolCalls: 'Gọi công cụ',
      duplicateToolCalls: 'Lặp cùng đầu vào',
      emptySearches: 'Tìm kiếm rỗng',
      citationRepairs: 'Sửa trích dẫn',
      stepCount: 'Bước xử lý',
      stepLimitReached: 'Chạm giới hạn bước',
      estimatedUsd: 'Ước tính USD',
    };
    Object.assign(names, {
      repeatedPdfWorks: 'Lặp tài liệu',
      repeatedPassages: 'Lặp đoạn văn',
      agentStepCount: 'Bước agent',
      unknownUsage: 'Lần gọi thiếu token',
    });
    table(
      usage,
      ['Chỉ số', 'Tổng đã biết', 'Lượt thiếu'],
      Object.entries(names).map(([key, name]) => [
        name,
        key === 'estimatedUsd'
          ? (u[key].knownTotal?.toFixed(6) ?? '—')
          : fmt(u[key].knownTotal),
        u[key].unknown,
      ]),
    );
    node(
      usage,
      'p',
      'Gọi lặp có thể phục vụ kiểm chứng. Giá trị thiếu không được tính thành 0.',
      'note',
    );
    const pair2 = node(result, 'div', null, 'pair');
    table(
      panel('Công cụ đã gọi', pair2),
      ['Công cụ', 'Lần gọi'],
      Object.entries(stats.tools).filter(([, n]) => n > 0),
    );
    table(
      panel('Phân bố lỗi', pair2),
      ['Mã lỗi', 'Kịch bản'],
      Object.entries(stats.errors)
        .filter(([, n]) => n > 0)
        .map(([k, v]) => [k + ' · ' + reasons[k], v]),
    );
    const details = panel('Chi tiết từng lượt');
    table(
      details,
      [
        'Kịch bản',
        'Lượt',
        'Kết quả',
        'Mã lỗi',
        'ms',
        'LLM',
        'Công cụ',
        'Token vào',
        'Token ra',
      ],
      turns.map((t) => [
        t.id,
        t.turn,
        (cell) => node(cell, 'span', labels[t.status], t.status),
        t.errors.join(', ') || '—',
        ...[
          'totalLatencyMs',
          'modelCalls',
          'toolCalls',
          'inputTokens',
          'outputTokens',
        ].map((k) => fmt(t.metrics[k])),
      ]),
    );
  }
  render();
}
