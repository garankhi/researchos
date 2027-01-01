import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boundedTransport } from '../assistant-quality.mjs';

// Reserve before dispatch: interruption, a timeout or a failed response still costs a call.
// One ledger per run, independent from output rows and any replay of partial dialogues.
export function budgetedGateway(
  dir,
  base,
  model,
  send,
  { budget, batch, countTimeouts = false },
) {
  if (
    !Number.isSafeInteger(budget) ||
    budget < 1 ||
    !Number.isSafeInteger(batch) ||
    batch < 1 ||
    batch > 24
  )
    throw Error('budget');
  const file = join(dir, 'reservations.txt');
  const prior = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!/^(?:1\n)*$/.test(prior)) throw Error('ledger');
  const used = prior.length / 2;
  if (used >= budget) throw Error('budget');
  const cap = Math.min(batch, budget - used);
  const transport = boundedTransport(
    async (url, init) => {
      appendFileSync(file, '1\n', { flush: true });
      return send(url, init);
    },
    base,
    model,
    cap,
    countTimeouts,
  );
  return {
    fetch: (url, init) => transport.fetch(url, init),
    get calls() {
      return used + transport.calls;
    },
    get stop() {
      return transport.stop ?? (transport.calls >= cap ? 'budget' : null);
    },
    get rejected() {
      return transport.stop;
    },
  };
}
