import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admissionMetrics,
  cancellationProbe,
  summarize,
  streamResult,
} from './benchmark-assistant-load.mjs';
import { Admission, policies } from './assistant-admission.mjs';
import { syntheticGateway } from './assistant-load-fixture.mjs';

await test('the queue is bounded and a deadline never schedules expired work', async () => {
  const gate = new Admission('fifo', {
    capacity: 1,
    maxQueued: 1,
    maxWaitMs: 20,
  });
  const hold = Promise.withResolvers();
  const running = gate.run(
    { actor: 'a', kind: 'chat' },
    undefined,
    () => hold.promise,
  );
  let invoked = false;
  const attempt = () =>
    gate.run({ actor: 'b', kind: 'workspace' }, undefined, () => {
      invoked = true;
    });
  const expired = assert.rejects(attempt(), { reason: 'busy' });
  await assert.rejects(attempt(), { reason: 'busy' });
  await expired;
  hold.resolve();
  await running;
  assert.equal(gate.stats.peakQueue, 1);
  assert.equal(gate.stats.expired, 1);
  assert.equal(gate.stats.rejected, 1);
  assert.equal(invoked, false);
  assert.ok(gate.idle);
});

await test('FIFO preserves order and fair alternates eligible endpoints under contention', async () => {
  for (const policy of ['fifo', 'fair']) {
    const gate = new Admission(policy, {
      capacity: 1,
      maxQueued: 3,
      maxWaitMs: 1000,
    });
    const hold = Promise.withResolvers();
    const order = [];
    const submit = (actor, kind, task = () => {}) =>
      gate.run({ actor, kind }, undefined, () => {
        order.push(actor);
        return task();
      });
    const jobs = [
      submit('first', 'chat', () => hold.promise),
      submit('second', 'chat'),
      submit('third', 'workspace'),
      submit('fourth', 'workspace'),
    ];
    hold.resolve();
    await Promise.all(jobs);
    assert.deepEqual(
      order,
      policy === 'fifo'
        ? ['first', 'second', 'third', 'fourth']
        : ['first', 'third', 'second', 'fourth'],
    );
    assert.ok(gate.idle);
  }
});

await test('fair caps each actor, admits another actor immediately and releases after failure', async () => {
  const gate = new Admission('fair', {
    capacity: 2,
    maxQueued: 3,
    maxWaitMs: 1000,
  });
  const hold = Promise.withResolvers();
  const active = gate.run(
    { actor: 'a', kind: 'chat' },
    undefined,
    () => hold.promise,
  );
  let started = false;
  const queued = gate.run({ actor: 'a', kind: 'workspace' }, undefined, () => {
    started = true;
  });
  await assert.rejects(
    gate.run({ actor: 'a', kind: 'chat' }, undefined, () => {}),
    { reason: 'busy' },
  );
  await assert.rejects(
    gate.run({ actor: 'b', kind: 'chat' }, undefined, () => {
      throw Error('fixture');
    }),
    /fixture/,
  );
  assert.equal(started, false);
  hold.resolve();
  await Promise.all([active, queued]);
  assert.equal(started, true);
  assert.ok(gate.idle);
});

await test('real provider permits are reusable after active and queued cancellation', async () => {
  for (const policy of policies) {
    assert.deepEqual(await cancellationProbe(policy), {
      activeCancel: true,
      queuedCancel: true,
      permitReused: true,
    });
  }
});

await test('per-actor rates account for unequal attempts and queue waits are split by endpoint', () => {
  const metrics = admissionMetrics(
    [
      { actor: 'a', status: 'ok' },
      { actor: 'a', status: 'ok' },
      { actor: 'b', status: 'busy' },
    ],
    {
      waits: [
        { kind: 'chat', ms: 0 },
        { kind: 'workspace', ms: 32 },
      ],
    },
  );
  assert.equal(metrics.actorSuccessJain, 0.5);
  assert.equal(metrics.actorsWithoutSuccess, 1);
  assert.equal(metrics.queuedCalls, 1);
  assert.equal(metrics.chatWaitP95Ms, 0);
  assert.equal(metrics.workspaceWaitP95Ms, 32);
});

await test('keeps fast failures out of successful response latency and throughput', () => {
  const rows = [1, 9, 4, 2].map((ms) => ({ status: 'ok', ms }));
  for (const status of ['busy', 'quota', 'error'])
    rows.push({ status, ms: 0.1 });
  assert.deepEqual(summarize(rows, 2000), {
    requests: 7,
    ok: 4,
    busy: 1,
    quota: 1,
    errors: 1,
    p50Ms: 2,
    p95Ms: 9,
    completedPerSecond: 2,
  });
  assert.equal(summarize(rows.slice(-3), 1000).p95Ms, null);
});
await test('counts SSE completion only after the terminal event', () => {
  const start = 'data: {"type":"start"}\n\n';
  assert.throws(() => streamResult(start));
  assert.throws(() => streamResult(start + 'data: {"type":"done"}'));
  assert.throws(() =>
    streamResult(start + 'data: {"type":"error","code":"assistant_failed"}'),
  );
  assert.deepEqual(
    streamResult(start + 'data: {"type":"done","messageId":"ok"}'),
    { status: 'ok', messageId: 'ok' },
  );
  for (const status of ['quota', 'busy']) {
    assert.deepEqual(
      streamResult(
        start + 'data: {"type":"error","code":"assistant_' + status + '"}',
      ),
      { status },
    );
  }
});
await test('synthetic response adapter refuses non-fixture targets and releases slots on quota and cancellation', async () => {
  const { send, stats } = syntheticGateway();
  const options = {
    method: 'POST',
    body: JSON.stringify({
      model: 'fixture',
      tools: [{ name: 'planResearch' }],
    }),
  };
  const url = 'https://fixture.invalid/v1/responses';
  await assert.rejects(send('https://other.invalid/v1/responses', options));
  assert.equal(stats.calls, 0);
  stats.quota = true;
  assert.equal((await send(url, options)).status, 429);
  stats.quota = false;
  await assert.rejects(send(url, { ...options, signal: AbortSignal.abort() }));
  assert.equal(stats.active, 0);
});
