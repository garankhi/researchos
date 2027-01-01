// This function also runs in the offline HTML. Project onto an allowlist before
// writing any artifact or using a comparison file from a different run.
export function reportModel() {
  const groups = {
    C01: 'Bài báo',
    C02: 'Nhà nghiên cứu',
    C03: 'Nhóm nghiên cứu',
    C04: 'Cơ hội và dự án',
    C05: 'Thông tin chi tiết',
    C06: 'Đọc PDF',
    C07: 'So sánh',
    C08: 'Tổng hợp',
    C09: 'Bản nháp',
    C10: 'Hội thoại',
    C11: 'Thiếu dữ kiện',
    C12: 'Quyền truy cập',
    C13: 'Ngoài phạm vi',
  };
  const labels = {
    error: 'Lỗi thực thi',
    fail: 'Không đạt',
    skipped: 'Bỏ qua',
    review: 'Chờ duyệt',
    pass: 'Đạt',
  };
  const reasons = {
    R01: 'Hiểu yêu cầu',
    R02: 'Chọn công cụ',
    R03: 'Tìm tài liệu',
    R04: 'Xếp hạng',
    R05: 'Tìm bằng chứng',
    R06: 'Đọc dữ liệu',
    R07: 'Thiếu căn cứ',
    R08: 'Trích dẫn',
    R09: 'Ngữ cảnh',
    R10: 'Gọi thừa',
    R11: 'Quá tải hoặc hết giờ',
    R12: 'Quyền truy cập',
    R13: 'Dữ liệu kiểm thử',
  };
  const scoreNames = {
    recall: 'Recall',
    precision: 'Precision',
    mrr: 'MRR',
    evidenceHit: 'Tìm thấy bằng chứng',
    citationPrecision: 'Trích dẫn đúng',
    citationCoverage: 'Độ phủ trích dẫn',
    hallucinationRate: 'Thiếu căn cứ',
    abstentionAccuracy: 'Từ chối đúng',
    apiAbstentionAccuracy: 'Trạng thái từ chối của API',
    sourceIdentity: 'Đủ nguồn yêu cầu',
    contentAccuracy: 'Đúng nội dung',
    grounding: 'Nội dung có căn cứ',
    draftSchema: 'Bản nháp đúng cấu trúc',
    draftSufficiency: 'Bản nháp đủ nội dung',
    correctness: 'Trả lời đúng',
    routingAccuracy: 'Định tuyến đúng',
  };
  const times = {
    totalLatencyMs: 'Toàn lượt',
    firstProgressMs: 'Tiến trình đầu tiên',
    firstAnswerMs: 'Nội dung đầu tiên',
    routingMs: 'Định tuyến',
    databaseMs: 'Cơ sở dữ liệu',
    embeddingMs: 'Embedding',
    retrievalMs: 'Truy xuất',
    generationMs: 'Sinh nội dung',
    citationRepairMs: 'Sửa trích dẫn',
    queueWaitMs: 'Chờ tài nguyên',
  };
  const usageKeys = [
    'inputTokens',
    'outputTokens',
    'modelCalls',
    'gatewayCalls',
    'toolCalls',
    'duplicateToolCalls',
    'emptySearches',
    'citationRepairs',
    'stepCount',
    'repeatedPdfWorks',
    'repeatedPassages',
    'agentStepCount',
    'modelFailures',
    'unknownUsage',
    'stepLimitReached',
    'estimatedUsd',
  ];
  const tools = [
    'discoverPapers',
    'searchResearchOS',
    'listResearchOS',
    'analyzeResearchOS',
    'reuseSources',
    'getPaperDetails',
    'readPaperPdf',
    'getGroupDetails',
    'getProjectDetails',
    'getRecordDetails',
    'proposeRecordDraft',
    'unsupportedAnalytics',
  ];
  const mapKeys = (keys, fn) => Object.fromEntries(keys.map((k) => [k, fn(k)]));
  const finite = (value) =>
    Number.isFinite(value) && value >= 0 ? value : null;
  const tag = (value, pattern) =>
    typeof value === 'string' &&
    pattern.test(value) &&
    !/^(?:sk-|ghp_|bearer|eyJ)/i.test(value)
      ? value
      : 'unknown';
  function project(manifest, rows) {
    const run = {
      mode: tag(manifest.mode, /^(mock|gateway|local)$/),
      commit: tag(manifest.commit, /^[a-f0-9]{7,64}$/i),
      corpus: tag(manifest.corpus, /^[a-f0-9]{64}$/i),
      assistant: tag(manifest.assistant, /^[a-f0-9]{64}$/i),
      condition: tag(manifest.condition, /^(standard|cold|warm|repeat)$/),
      runId: tag(manifest.runId, /^[a-z0-9][a-z0-9_.:-]{0,95}$/i),
      model: tag(manifest.model, /^[a-z0-9][a-z0-9_./:-]{0,95}$/i),
    };
    const seen = new Set();
    const data = rows.map((row) => {
      const id = tag(row.id, /^[a-z0-9][\w.-]{0,63}$/i);
      const turn = row.turn;
      const key = id + ':' + turn;
      if (
        id === 'unknown' ||
        !Number.isSafeInteger(turn) ||
        turn < 0 ||
        seen.has(key) ||
        typeof row.status !== 'string' ||
        !Object.hasOwn(labels, row.status)
      )
        throw Error('Invalid evaluation row');
      seen.add(key);
      const m = row.status === 'skipped' ? {} : (row.metrics ?? {});
      return {
        id,
        turn,
        category: tag(row.category, /^C(0[1-9]|1[0-3])$/),
        language: tag(row.language, /^(vi|en|mixed|noisy)$/),
        difficulty: tag(row.difficulty, /^(easy|medium|hard|edge)$/),
        split: tag(row.split, /^(development|validation|holdout)$/),
        status: row.status,
        errors: [
          ...new Set(
            (row.errors ?? []).filter(
              (code) =>
                typeof code === 'string' && Object.hasOwn(reasons, code),
            ),
          ),
        ],
        metrics: {
          ...mapKeys([...Object.keys(times), ...usageKeys], (k) =>
            typeof m[k] === 'boolean' &&
            ['unknownUsage', 'stepLimitReached'].includes(k)
              ? Number(m[k])
              : finite(m[k]),
          ),
          tools: mapKeys(tools, (k) => finite(m.tools?.[k])),
        },
        scores: mapKeys(Object.keys(scoreNames), (k) => {
          if (run.mode !== 'gateway' || row.status === 'skipped') return null;
          const v = row.scores?.[k];
          if (typeof v === 'boolean') return Number(v);
          return v <= 1 ? finite(v) : null;
        }),
      };
    });
    return { run, rows: data };
  }

  const sum = (values) => values.reduce((a, b) => a + b, 0);
  function distribution(values) {
    const nums = values.filter(Number.isFinite).sort((a, b) => a - b);
    const rank = (p) => nums[Math.ceil(nums.length * p) - 1] ?? null;
    return { n: nums.length, p50: rank(0.5), p95: rank(0.95), max: rank(1) };
  }
  // Whole scenarios are the unit of filtering. A passed first turn cannot
  // turn an interrupted multi-turn conversation into a passed scenario.
  function scenarios(rows) {
    return Array.from(Map.groupBy(rows, (r) => r.id).values(), (turns) => ({
      ...turns[0],
      turns,
      status: Object.keys(labels).find((status) =>
        turns.some((t) => t.status === status),
      ),
      errors: [...new Set(turns.flatMap((t) => t.errors))],
    }));
  }
  function aggregate(rows) {
    const all = scenarios(rows);
    const count = (items) => ({
      total: items.length,
      ...mapKeys(
        Object.keys(labels),
        (k) => items.filter((i) => i.status === k).length,
      ),
    });
    const observed = rows.filter((r) => r.status !== 'skipped');
    const series = (key) => observed.map((r) => r.metrics[key]);
    const stages = mapKeys(Object.keys(times), (k) => distribution(series(k)));
    return {
      scenarios: count(all),
      turns: count(rows),
      latency: stages.totalLatencyMs,
      stages,
      scores: mapKeys(Object.keys(scoreNames), (k) => {
        const xs = observed.map((r) => r.scores[k]).filter(Number.isFinite);
        return { n: xs.length, mean: xs.length ? sum(xs) / xs.length : null };
      }),
      usage: mapKeys(usageKeys, (k) => {
        const known = series(k).filter(Number.isFinite);
        return {
          knownTotal: known.length ? sum(known) : null,
          unknown: observed.length - known.length,
        };
      }),
      tools: mapKeys(tools, (k) => {
        const xs = observed
          .map((r) => r.metrics.tools[k])
          .filter(Number.isFinite);
        return xs.length ? sum(xs) : null;
      }),
      errors: mapKeys(
        Object.keys(reasons),
        (code) => all.filter((r) => r.errors.includes(code)).length,
      ),
    };
  }
  function grouped(rows, key) {
    return Object.fromEntries(
      [...Map.groupBy(rows, (r) => r[key])].map(([name, items]) => [
        name,
        aggregate(items),
      ]),
    );
  }
  function summary({ run, rows }) {
    return {
      run,
      overall: aggregate(rows),
      byCategory: grouped(rows, 'category'),
      byLanguage: grouped(rows, 'language'),
      byDifficulty: grouped(rows, 'difficulty'),
      bySplit: grouped(rows, 'split'),
    };
  }
  return {
    project,
    summary,
    aggregate,
    grouped,
    scenarios,
    labels,
    reasons,
    groups,
    scoreNames,
    times,
    usageKeys,
  };
}
