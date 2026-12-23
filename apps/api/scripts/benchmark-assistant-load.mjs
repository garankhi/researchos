import { setImmediate } from 'node:timers/promises';
// Run with --temporary after building the API. This benchmark never targets
// a running server. The database, users and model responses are synthetic.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { withTemporaryWorkspaceDb } from './test-research-workspaces-db.mjs';
import {
  capacity,
  delayMs,
  queueLimits,
  syntheticGateway,
  title,
  withApi,
} from './assistant-load-fixture.mjs';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { Admission, policies } from './assistant-admission.mjs';
import { GatewayCapacity } from '../dist/modules/assistant/assistant-capacity.js';

const tiers = [1, 2, capacity, 2 * capacity, 4 * capacity];
const waves = 10;
const round = (n) => Math.round(n * 10) / 10;

export function summarize(rows, elapsedMs) {
  const successful = rows
    .filter((r) => r.status === 'ok')
    .map((r) => r.ms)
    .sort((a, b) => a - b);
  const percentile = (p) =>
    successful.length
      ? round(successful[Math.ceil(successful.length * p) - 1])
      : null;
  const count = (status) => rows.filter((r) => r.status === status).length;
  return {
    requests: rows.length,
    ok: successful.length,
    busy: count('busy'),
    quota: count('quota'),
    errors: count('error'),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    completedPerSecond: round((successful.length * 1000) / elapsedMs),
  };
}

export function streamResult(text) {
  const frames = text
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)));
  const last = frames.at(-1);
  if (last?.type === 'done' && last.messageId)
    return { status: 'ok', messageId: last.messageId };
  if (last?.type === 'error' && last.code === 'assistant_busy')
    return { status: 'busy' };
  if (last?.type === 'error' && last.code === 'assistant_quota')
    return { status: 'quota' };
  throw Error('Incomplete or unexpected SSE response');
}

function body(kind) {
  // Distinct prompts keep the routing cache from bypassing the model slot.
  const question = 'Show the latest study. Trial ' + randomUUID();
  return {
    requestId: randomUUID(),
    ...(kind === 'chat' ? { content: question } : { question }),
  };
}

async function attempt({ users, paper }, index, kind) {
  const user = users[index];
  const response = await user.request(user[kind], body(kind));
  let discovery;
  if (kind === 'chat') {
    assert.equal(response.status, 200);
    const result = streamResult(await response.text());
    if (result.status !== 'ok') return result.status;
    const replay = await user.request(
      '/messages/' + result.messageId + '/evidence',
    );
    assert.equal(replay.status, 200);
    discovery = (await replay.json()).data.discovery;
  } else {
    const json = await response.json();
    if (response.status === 503) return 'busy';
    if (response.status === 429) return 'quota';
    assert.equal(response.status, 200);
    discovery = json.data;
  }
  assert.equal(discovery.candidates.length, 1);
  const [match] = discovery.candidates;
  assert.equal(match.paper.id, paper);
  assert.ok(match.reason.includes(title));
  return 'ok';
}

export function admissionMetrics(rows, stats) {
  const actors = new Map();
  for (const { actor, status } of rows) {
    const counts = actors.get(actor) ?? { attempts: 0, ok: 0 };
    counts.attempts++;
    if (status === 'ok') counts.ok++;
    actors.set(actor, counts);
  }
  const rates = [...actors.values()].map(({ ok, attempts }) => ok / attempts);
  const total = rates.reduce((sum, rate) => sum + rate, 0);
  const squares = rates.reduce((sum, rate) => sum + rate * rate, 0);
  const { waits, ...queue } = stats;
  const p95 = (list) => {
    const sorted = list.map(({ ms }) => ms).sort((a, b) => a - b);
    return round(sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0);
  };
  return {
    ...queue,
    queuedCalls: waits.filter(({ ms }) => ms > 0).length,
    admittedWaitP95Ms: p95(waits),
    chatWaitP95Ms: p95(waits.filter(({ kind }) => kind === 'chat')),
    workspaceWaitP95Ms: p95(waits.filter(({ kind }) => kind === 'workspace')),
    actorSuccessJain: squares
      ? Number((total ** 2 / (rates.length * squares)).toFixed(4))
      : null,
    actorsWithoutSuccess: rates.filter((rate) => !rate).length,
    slotsReleased: true,
  };
}

async function tier(
  fixture,
  concurrency,
  policy = 'current',
  arrival = 'burst',
) {
  const { stats } = fixture;
  fixture.admission?.use(policy);
  stats.peak = 0;
  const calls = stats.calls,
    busy = stats.workspaceBusy,
    started = performance.now(),
    cpu = process.cpuUsage();
  const rows = [];
  for (let wave = 0; wave < waves; wave++) {
    // Closed waves expose contention at a fixed number of simultaneous
    // users. Rotate endpoint and actor ordering to avoid always favoring Chat.
    const results = await Promise.all(
      Array.from({ length: concurrency }, async (_, i) => {
        const kind = (i + wave) % 2 ? 'workspace' : 'chat';
        if (arrival === 'staggered' && i)
          await wait((i * delayMs) / (2 * capacity));
        // Alternate independent actors and pairs of simultaneous Chat/Workspace
        // requests per actor under contention. Never write twice to one chat.
        const pair = fixture.admission && concurrency > capacity && wave % 2;
        const actor =
          (wave + (pair ? Math.floor(i / 2) : i)) % fixture.users.length;
        const before = performance.now();
        try {
          const status = await attempt(fixture, actor, kind);
          return { actor, kind, status, ms: performance.now() - before };
        } catch {
          return { actor, kind, status: 'error' };
        }
      }),
    );
    rows.push(...results);
  }
  const elapsedMs = performance.now() - started;
  const { user, system } = process.cpuUsage(cpu);
  const summary = summarize(rows, elapsedMs);
  const report = {
    ...(fixture.admission
      ? {
          policy,
          arrival,
          admission: admissionMetrics(rows, fixture.admission.snapshot()),
        }
      : {}),
    concurrency,
    waves,
    elapsedMs: round(elapsedMs),
    nodeCpuMs: round((user + system) / 1000),
    nodeRssMiB: round(process.memoryUsage.rss() / 1024 ** 2),
    peakGatewayCalls: stats.peak,
    gatewayCalls: stats.calls - calls,
    ...summary,
    chat: summarize(
      rows.filter((r) => r.kind === 'chat'),
      elapsedMs,
    ),
    workspace: summarize(
      rows.filter((r) => r.kind === 'workspace'),
      elapsedMs,
    ),
  };
  console.log(JSON.stringify(report));
  assert.equal(report.workspace.busy, stats.workspaceBusy - busy);
  assert.equal(summary.errors + summary.quota, 0);
  assert.ok(stats.peak <= capacity && stats.active === 0);
  assert.ok(report.chat.ok > 0 && report.workspace.ok > 0);
  // The app lets this many calls run or wait before it refuses one.
  if (concurrency <= capacity * (1 + limits.gatewayQueue))
    assert.equal(summary.busy, 0);
  else if (policy === 'current' && arrival === 'burst')
    assert.ok(summary.busy > 0 && stats.peak === capacity);
  return summary.requests;
}

// Direct middleware probe, separate from the measured HTTP traffic. Abort the
// queue waiter first, then an active caller and immediately reuse its permit.
export async function cancellationProbe(policy) {
  const gate = new Admission(policy, queueLimits);
  const limiter = new GatewayCapacity(capacity);
  const middleware = limiter.middleware('fixture');
  const { send, stats } = syntheticGateway();
  const start = (actor, signal) =>
    gate.run({ actor, kind: 'chat' }, signal, () =>
      middleware.wrapGenerate({
        params: { abortSignal: signal },
        doGenerate: () =>
          send('https://fixture.invalid/v1/responses', {
            method: 'POST',
            signal,
            body: JSON.stringify({
              model: 'fixture',
              tools: [{ name: 'planResearch' }],
            }),
          }),
      }),
    );
  const active = new AbortController();
  const cancelled = assert.rejects(start('active', active.signal));
  const remaining = Array.from({ length: capacity - 1 }, (_, i) =>
    start('peer' + i),
  );
  // The provider hands out its slots asynchronously.
  await setImmediate();
  assert.equal(stats.active, capacity);
  const queued = new AbortController();
  const pending = start('waiting', queued.signal);
  queued.abort();
  // With the current policy the call waits in the app itself.
  await assert.rejects(pending, { name: 'AbortError' });
  active.abort();
  await cancelled;
  const replacement = await start('replacement');
  assert.equal(replacement.status, 200);
  await Promise.all(remaining);
  assert.equal(stats.calls, capacity + 1);
  assert.ok(gate.idle && limiter.active === 0 && stats.active === 0);
  return {
    activeCancel: true,
    queuedCancel: policy === 'current' || gate.stats.cancelled === 1,
    permitReused: true,
  };
}

async function checkPolicy(db, fixture, policy) {
  const { users, stats } = fixture;
  fixture.admission?.use(policy);
  const initialCalls = stats.calls;
  const initialReservations = await db.assistant_usage.count();
  for (const kind of ['chat', 'workspace']) {
    const denied = await users[0].request(users[1][kind], body(kind));
    assert.equal(denied.status, 404);
    await denied.text();
  }
  assert.equal(stats.calls, initialCalls);
  assert.equal(await db.assistant_usage.count(), initialReservations);
  for (const kind of ['chat', 'workspace'])
    assert.equal(await attempt(fixture, 0, kind), 'ok');
  console.log(
    JSON.stringify({
      capacity,
      delayMs,
      crossOwnerDenied: true,
      warmup: 2,
      ...(fixture.admission
        ? { policy, queueLimits, cancellation: await cancellationProbe(policy) }
        : {}),
    }),
  );
  let attempts = 2;
  for (const arrival of fixture.admission ? ['burst', 'staggered'] : ['burst'])
    for (const concurrency of tiers)
      attempts += await tier(fixture, concurrency, policy, arrival);

  // A Workspace 429 must also stop a different account's Chat request
  // without reaching the provider. Check both paths after Retry-After.
  const calls = stats.calls;
  stats.quota = true;
  assert.equal(await attempt(fixture, 0, 'workspace'), 'quota');
  stats.quota = false;
  assert.equal(await attempt(fixture, 1, 'chat'), 'quota');
  assert.equal(stats.calls, calls + 1);
  const recoveryStart = performance.now();
  await wait(1050);
  assert.equal(await attempt(fixture, 1, 'chat'), 'ok');
  assert.equal(await attempt(fixture, 0, 'workspace'), 'ok');
  fixture.admission?.snapshot();
  const reservations = (await db.assistant_usage.count()) - initialReservations;
  assert.equal(reservations, attempts + 4);
  console.log(
    JSON.stringify({
      ...(fixture.admission ? { policy } : {}),
      reservations,
      sharedCooldown: true,
      recovered: true,
      recoveryCheckMs: round(performance.now() - recoveryStart),
    }),
  );
}

async function check(client, db, compare) {
  await withApi(
    client,
    db,
    Math.max(...tiers),
    async (fixture) => {
      for (const policy of compare ? policies : ['current'])
        await checkPolicy(db, fixture, policy);
    },
    { compare },
  );
}

if (import.meta.main) {
  const compare = process.argv.length === 4 && process.argv[3] === '--compare';
  if (
    (!compare && process.argv.length !== 3) ||
    process.argv[2] !== '--temporary'
  )
    throw Error('Explicit --temporary required. No database opened.');
  try {
    await withTemporaryWorkspaceDb((client, db) => check(client, db, compare));
  } catch (error) {
    console.error(
      'Temporary load test failed',
      error.name,
      error.code ?? '',
      error.stack
        ?.split('\n')
        .filter(
          (line) =>
            line.includes('assistant-load') ||
            line.includes('test-research-workspaces-db'),
        )
        .slice(0, 2),
    );
    process.exitCode = 1;
  }
  // Check only after cleanup. Report lingering handles without printing
  // request bodies, credentials or database connection details.
  setTimeout(() => {
    console.error('Load test did not exit', process.getActiveResourcesInfo());
    process.exit(1);
  }, 5000).unref();
}
