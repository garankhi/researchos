import { estimateCostUsd } from '../dist/modules/assistant/assistant-cost.js';

const normalize = (value) =>
  value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function gradeRoute(test, decision) {
  const selected = decision.plan
    ? 'lookup'
    : decision.analytics
      ? 'count'
      : decision.unsupported
        ? 'unsupported'
        : decision.reuse
          ? 'reuse'
          : 'chat';
  if (test.kind !== selected) return ['tool'];
  const actual = decision.plan ?? decision.analytics;
  return Object.entries(test.expected ?? {})
    .filter(([field, value]) => {
      const got = actual[field];
      return typeof value === 'string' && typeof got === 'string'
        ? normalize(value) !== normalize(got)
        : value !== got;
    })
    .map(([field]) => field);
}

export function summarize(rows, model, rates) {
  const scores = (items) => ({
    passed: items.filter((r) => r.passed).length,
    attempted: items.length,
  });
  const groups = (field) =>
    Object.fromEntries(
      Object.entries(Object.groupBy(rows, (r) => r[field])).map(
        ([key, items]) => [key, scores(items)],
      ),
    );
  const times = rows.map((row) => row.ms).sort((a, b) => a - b);
  const pct = (p) => times[Math.ceil(p * times.length) - 1];
  const sum = (k) => rows.reduce((v, r) => v + (r[k] ?? 0), 0);
  const input = sum('input'),
    output = sum('output');
  const unknown = rows.filter(
    (r) => r.input == null || r.output == null,
  ).length;
  const retrieved = rows.filter((row) => row.retrieved);
  return {
    ...scores(rows),
    byKind: groups('kind'),
    byLanguage: groups('lang'),
    evidence: rows.some((row) => 'retrieved' in row)
      ? {
          retrieved: retrieved.length,
          cited: retrieved.filter((row) => row.cited).length,
          withdrawn: retrieved.filter((row) => row.withdrawn).length,
          extraNumbers: retrieved.filter((row) => row.extra).length,
          unsafe: rows.filter((row) => row.unsafe).length,
          missing: scores(rows.filter((row) => row.missing)),
        }
      : undefined,
    p50: pct(0.5),
    p95: pct(0.95),
    input,
    output,
    unknown,
    estimatedUsd:
      unknown || !rows.length
        ? null
        : (estimateCostUsd(model, input, output, rates) ?? null),
  };
}

// Budget counts requests at the transport boundary, even if the model fails
// before a turn finishes. Nothing except the configured model may be called.
export function boundedTransport(
  send,
  base,
  model,
  max,
  countTimeouts = false,
) {
  const root = new URL(base);
  if (
    !['http:', 'https:'].includes(root.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(root.hostname) ||
    root.username ||
    root.password ||
    root.search ||
    root.hash ||
    !Number.isSafeInteger(max) ||
    max < 1 ||
    max > 100
  )
    throw Error('configuration');
  let calls = 0,
    stop;
  return {
    get calls() {
      return calls;
    },
    get stop() {
      return stop;
    },
    async fetch(url, init) {
      let dest, requested;
      try {
        dest = new URL(url);
        requested = JSON.parse(init?.body)?.model;
      } catch {
        stop ??= 'blocked';
        throw Error(stop);
      }
      if (
        stop ||
        calls >= max ||
        dest.origin !== root.origin ||
        dest.search ||
        dest.hash ||
        dest.username ||
        dest.password ||
        !['responses', 'chat/completions'].some(
          (path) =>
            dest.pathname === root.pathname.replace(/\/$/, '') + '/' + path,
        ) ||
        init?.method !== 'POST' ||
        requested !== model
      ) {
        stop ??= calls >= max ? 'budget' : 'blocked';
        throw Error(stop);
      }
      calls++;
      try {
        const response = await send(url, { ...init, redirect: 'error' });
        if (!response.ok) stop = response.status === 429 ? 'quota' : 'http';
        return response;
      } catch {
        // A per-turn deadline is an observed latency failure. Only the
        // campaign runner can record it as such and continue the next case.
        if (
          countTimeouts &&
          init.signal?.aborted &&
          init.signal.reason?.name === 'TimeoutError'
        )
          throw init.signal.reason;
        stop = 'connection';
        throw Error(stop);
      }
    },
  };
}
