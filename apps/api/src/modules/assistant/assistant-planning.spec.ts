import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { AssistantPlanning, routingContext } from './assistant-planning.js';
import {
  GatewayFailure,
  type AssistantModel,
  type Turn,
} from './assistant-provider.js';
import { limits } from './assistant-limits.js';
const signal = new AbortController().signal;
const history: Turn[] = [{ role: 'user', content: 'original' }];
afterEach(() => vi.useRealTimers());
function fixture() {
  const route = vi.fn(async () => ({
    plan: { scope: 'all' as const, q: 'original' },
    inputTokens: 4,
    outputTokens: 1,
  }));
  const rewrite = vi.fn(async () => ({
    query: 'query',
    inputTokens: 3,
    outputTokens: 1,
  }));
  const model: AssistantModel = {
    name: 'fixture',
    route,
    rewrite,
    async *stream() {
      yield { type: 'finish', complete: true };
    },
  };
  return { model, route, rewrite };
}
it('isolates plans by actor, conversation, model, force, history and TTL', async () => {
  vi.useFakeTimers();
  const { model, route } = fixture();
  const cache = new AssistantPlanning();
  const run = (
    actor = 'a',
    id = 'i',
    name = model.name,
    force = false,
    turns = history,
  ) => cache.wrap(actor, id, { ...model, name }).route!(turns, signal, force);
  const result = await run();
  result.plan!.q = 'mutated';
  expect(await run()).toEqual({
    plan: { scope: 'all', q: 'original' },
    inputTokens: 0,
    outputTokens: 0,
  });
  await run('b');
  await run('a', 'j');
  await run('a', 'i', 'other');
  await run('a', 'i', model.name, true);
  await run('a', 'i', model.name, false, [
    { role: 'user', content: 'changed' },
  ]);
  expect(route).toHaveBeenCalledTimes(6);
  vi.advanceTimersByTime(limits.planningMs);
  await run();
  cache.clear('a', 'i');
  await run();
  expect(route).toHaveBeenCalledTimes(8);
});
it('reuses only valid PDF rewrites, honoring cancellation even on hits', async () => {
  const { model, rewrite } = fixture();
  const wrapped = new AssistantPlanning().wrap('a', 'i', model);
  await wrapped.rewrite!('q', signal);
  expect(await wrapped.rewrite!('q', signal)).toEqual({
    query: 'query',
    inputTokens: 0,
    outputTokens: 0,
  });
  await expect(wrapped.rewrite!('q', AbortSignal.abort())).rejects.toThrow();
  expect(rewrite).toHaveBeenCalledTimes(1);
});
it('backs off after quota only for this actor and model then recovers', async () => {
  vi.useFakeTimers();
  const { model, route } = fixture();
  const cache = new AssistantPlanning();
  route.mockRejectedValueOnce(new GatewayFailure('quota'));
  const run = (actor: string) =>
    cache.wrap(actor, 'i', model).route!(history, signal, false);
  await expect(run('a')).rejects.toThrow('quota');
  await expect(run('a')).rejects.toThrow('quota');
  await run('b');
  expect(route).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(limits.quotaPauseMs);
  await run('a');
  expect(route).toHaveBeenCalledTimes(3);
});
it.each([{ reuse: true }, { unsupported: true }, {}])(
  'caches validated decisions %j but never the generated answer',
  async (decision) => {
    const route = vi.fn(async () => ({
      ...decision,
      inputTokens: 5,
      outputTokens: 2,
    }));
    const stream = vi.fn(fixture().model.stream);
    const model = new AssistantPlanning().wrap('a', 'i', {
      name: 'test',
      route,
      stream,
    });
    for (const inputTokens of [5, 0]) {
      expect(await model.route!(history, signal, false)).toMatchObject({
        ...decision,
        inputTokens,
      });
      await Readable.from(model.stream(history, signal)).toArray();
    }
    expect(route).toHaveBeenCalledTimes(1);
    expect(stream).toHaveBeenCalledTimes(2);
  },
);
it('pins a quota fallback through synthesis and isolates cooldown and cache by model', async () => {
  vi.useFakeTimers();
  const cache = new AssistantPlanning();
  const { model, route } = fixture();
  route.mockRejectedValueOnce(new GatewayFailure('quota'));
  const backup = fixture();
  const stream = vi.fn(backup.model.stream);
  const turn = () =>
    cache.wrap('a', 'i', model, { ...backup.model, name: 'backup', stream });
  for (const inputTokens of [4, 0]) {
    const wrapped = turn();
    expect(await wrapped.route!(history, signal, false)).toMatchObject({
      inputTokens,
    });
    expect(wrapped.name).toBe('backup');
    await Readable.from(wrapped.stream(history, signal, true)).toArray();
  }
  expect(stream).toHaveBeenCalledTimes(2);
  expect(route).toHaveBeenCalledTimes(1);
  expect(backup.route).toHaveBeenCalledExactlyOnceWith(history, signal, false);
  vi.advanceTimersByTime(limits.quotaPauseMs);
  const recovered = turn();
  expect(await recovered.route!(history, signal, false)).toMatchObject({
    inputTokens: 4,
  });
  expect(route).toHaveBeenCalledTimes(2);
  expect(recovered.name).toBe(model.name);
});
it('stops after one backup and backs off on both quotas', async () => {
  const cache = new AssistantPlanning();
  const { model, route } = fixture();
  const backup = fixture();
  for (const fn of [route, backup.route])
    fn.mockRejectedValue(new GatewayFailure('quota'));
  for (let i = 0; i < 2; i++) {
    const turn = cache.wrap('a', 'i', model, {
      ...backup.model,
      name: 'backup',
    });
    await expect(turn.route!(history, signal, true)).rejects.toThrow('quota');
  }
  expect(route).toHaveBeenCalledTimes(1);
  expect(backup.route).toHaveBeenCalledExactlyOnceWith(history, signal, true);
});
it.each(['invalid', 'unavailable', 'aborted'] as const)(
  'does not forward %s routes',
  async (reason) => {
    const { model, route } = fixture();
    const backup = fixture();
    const abort = new AbortController();
    route.mockImplementationOnce(async () => {
      if (reason === 'aborted') abort.abort();
      throw new GatewayFailure(reason === 'aborted' ? 'quota' : reason);
    });
    const turn = new AssistantPlanning().wrap('a', 'i', model, {
      ...backup.model,
      name: 'backup',
    });
    await expect(turn.route!(history, abort.signal, false)).rejects.toThrow();
    expect(backup.route).not.toHaveBeenCalled();
    expect(turn.name).toBe(model.name);
  },
);
it('verifies with the model that is answering the turn', async () => {
  const { model, route } = fixture();
  const backup = fixture();
  route.mockRejectedValueOnce(new GatewayFailure('quota'));
  const verify = vi.fn(async () => ({ verdicts: ['supported' as const] }));
  const turn = new AssistantPlanning().wrap(
    'a',
    'i',
    { ...model, verify: vi.fn() },
    { ...backup.model, name: 'backup', verify },
  );
  expect(turn.verify).toBeDefined();
  await turn.route!(history, signal, false);
  await turn.verify!([{ text: 'Recall 81%', evidence: [] }], signal);
  expect(verify).toHaveBeenCalledTimes(1);
});
it('never replays a successful route or a partial stream after quota', async () => {
  const { model } = fixture();
  const backup = fixture();
  const backupStream = vi.fn(backup.model.stream);
  const turn = new AssistantPlanning().wrap(
    'a',
    'i',
    {
      ...model,
      async *stream() {
        yield { type: 'delta', text: 'partial' };
        throw new GatewayFailure('quota');
      },
    },
    { ...backup.model, name: 'backup', stream: backupStream },
  );
  await turn.route!(history, signal, false);
  await expect(
    Readable.from(turn.stream(history, signal)).toArray(),
  ).rejects.toThrow('quota');
  expect(backup.route).not.toHaveBeenCalled();
  expect(backupStream).not.toHaveBeenCalled();
  expect(turn.name).toBe(model.name);
});
it('drops only older complete exchanges while retaining the latest pair and request', () => {
  const pair: Turn[] = [
    ...history,
    { role: 'assistant', content: 'x'.repeat(limits.routeHistoryChars + 1) },
  ];
  const turns = [...pair, ...pair, ...history];
  expect(routingContext(turns)).toEqual([...pair, ...history]);
  expect(turns).toHaveLength(5);
});

it.each([true, false])(
  'classifies notes with the model of the turn and never caches them (fallback %s)',
  async (fallback) => {
    const { model } = fixture();
    const classifyNotes = vi.fn(async () => ({ kinds: ['observed' as const] }));
    const turn = new AssistantPlanning().wrap(
      'reader',
      'chat',
      { ...model, classifyNotes },
      fallback ? { ...model, name: 'backup' } : undefined,
    );
    for (let i = 0; i < 2; i++)
      expect(
        await turn.classifyNotes!(['Seen.'], 'Seen.', signal),
      ).toMatchObject({ kinds: ['observed'] });
    expect(classifyNotes).toHaveBeenCalledTimes(2);
  },
);

it.each([true, false])(
  'looks up citations with the model of the turn (fallback %s)',
  async (fallback) => {
    const { model } = fixture();
    const locateCitations = vi.fn(async () => ({ tabs: ['members' as const] }));
    const turn = new AssistantPlanning().wrap(
      'reader',
      'chat',
      { ...model, locateCitations },
      fallback ? { ...model, name: 'backup' } : undefined,
    );
    expect(await turn.locateCitations!('An {cite 1}.', 1, signal)).toEqual({
      tabs: ['members'],
    });
  },
);
