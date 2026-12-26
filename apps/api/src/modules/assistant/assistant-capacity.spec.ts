import { APICallError } from 'ai';
import { afterEach, expect, it, vi } from 'vitest';
import { GatewayCapacity } from './assistant-capacity.js';
import { limits } from './assistant-limits.js';

afterEach(() => vi.useRealTimers());

// Calls end only when the test says so.
function gateway(slots: number) {
  const { wrapGenerate } = new GatewayCapacity(slots).middleware('fixture');
  const sent: string[] = [];
  const open = new Map<string, PromiseWithResolvers<unknown>>();
  return {
    sent,
    call: (name: string, abortSignal?: AbortSignal) => {
      const result = wrapGenerate!({
        params: { abortSignal },
        doGenerate: () => {
          sent.push(name);
          const reply = Promise.withResolvers<unknown>();
          open.set(name, reply);
          return reply.promise;
        },
      } as never) as unknown as Promise<string>;
      // Some calls fail before the test looks at them.
      result.catch(() => {});
      return result;
    },
    end: (name: string) => open.get(name)!.resolve(name),
    fail: (name: string, error: unknown) => open.get(name)!.reject(error),
  };
}
const quotaError = () =>
  new APICallError({
    message: 'limit',
    url: 'https://gateway.invalid',
    requestBodyValues: {},
    statusCode: 429,
  });
const settled = () => new Promise((resolve) => setImmediate(resolve));

it('lets a call wait for a free slot, first come first served', async () => {
  const { call, end, sent } = gateway(2);
  const all = ['a', 'b', 'c', 'd'].map((name) => call(name));
  await settled();
  expect(sent).toEqual(['a', 'b']);
  end('b');
  await settled();
  // A new call does not overtake one that waits.
  const last = call('e');
  await settled();
  expect(sent).toEqual(['a', 'b', 'c']);
  end('a');
  await settled();
  end('c');
  await settled();
  expect(sent).toEqual(['a', 'b', 'c', 'd', 'e']);
  end('d');
  end('e');
  expect(await Promise.all([...all, last])).toEqual(['a', 'b', 'c', 'd', 'e']);
});

it('refuses a call at once if too many wait', async () => {
  const { call, end, sent } = gateway(1);
  const first = call('first');
  const waiting = Array.from({ length: limits.gatewayQueue }, (_, i) =>
    call(`waiting ${i}`),
  );
  await expect(call('extra')).rejects.toMatchObject({ reason: 'busy' });
  for (const name of ['first', ...waiting.map((_, i) => `waiting ${i}`)]) {
    await settled();
    end(name);
  }
  await Promise.all([first, ...waiting]);
  expect(sent).not.toContain('extra');
});

it('gives up after the longest wait and never sends the call', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { call, end, sent } = gateway(1);
  const first = call('first');
  const late = call('late');
  await vi.advanceTimersByTimeAsync(limits.gatewayWaitMs - 1);
  const next = call('next');
  await vi.advanceTimersByTimeAsync(1);
  await expect(late).rejects.toMatchObject({ reason: 'busy' });
  end('first');
  await first;
  await settled();
  expect(sent).toEqual(['first', 'next']);
  end('next');
  await next;
});

it('drops a waiting call when its reader leaves', async () => {
  const { call, end, sent } = gateway(1);
  const first = call('first');
  const reader = new AbortController();
  const left = call('left', reader.signal);
  const next = call('next');
  reader.abort(new Error('left'));
  await expect(left).rejects.toThrow('left');
  end('first');
  await first;
  await settled();
  expect(sent).toEqual(['first', 'next']);
  end('next');
  await next;
});

it('sends nothing for a reader who leaves just as it is their turn', async () => {
  const { call, end, sent } = gateway(1);
  const [one, two] = [new AbortController(), new AbortController()];
  void call('first', one.signal);
  const left = call('left', two.signal);
  const next = call('next');
  await settled();
  // The first abort hands the slot over. The second comes before its use.
  one.abort(new Error('stopped'));
  two.abort(new Error('left'));
  await expect(left).rejects.toThrow('left');
  await settled();
  expect(sent).toEqual(['first', 'next']);
  end('next');
  await next;
});

it('tells a call that waited in vain why its own model is closed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const capacity = new GatewayCapacity(2);
  const run = (model: string, reply: Promise<unknown>) => {
    const result = capacity.middleware(model).wrapGenerate!({
      params: {},
      doGenerate: () => reply,
    } as never) as unknown as Promise<unknown>;
    result.catch(() => {});
    return result;
  };
  const refused = Promise.withResolvers<unknown>();
  const long = new Promise(() => {});
  void run('other', long);
  const first = run('fixture', refused.promise);
  void run('other', long);
  const late = run('fixture', long);
  refused.reject(quotaError());
  await expect(first).rejects.toMatchObject({ reason: 'quota' });
  await vi.advanceTimersByTimeAsync(limits.gatewayWaitMs);
  await expect(late).rejects.toMatchObject({ reason: 'quota' });
});

it('sends no waiting call to a gateway that has just refused one', async () => {
  const { call, fail, sent } = gateway(1);
  const first = call('first');
  const waiting = [call('second'), call('third')];
  await settled();
  fail('first', quotaError());
  for (const result of [first, ...waiting])
    await expect(result).rejects.toMatchObject({ reason: 'quota' });
  expect(sent).toEqual(['first']);
});
