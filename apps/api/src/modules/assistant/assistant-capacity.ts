import { APICallError, type LanguageModelMiddleware } from 'ai';
import { limits } from './assistant-limits.js';

export class GatewayFailure extends Error {
  constructor(readonly reason: 'quota' | 'busy' | 'unavailable' | 'invalid') {
    // Never propagate provider request or response bodies as a cause.
    super(reason);
  }

  get notice() {
    return this.reason === 'busy' ? 'unavailable' : this.reason;
  }
}

export function classify(error: unknown): GatewayFailure {
  if (error instanceof GatewayFailure) return error;
  const api = APICallError.isInstance(error) ? error : undefined;
  const message = error instanceof Error ? error.message : '';
  const quota =
    api?.statusCode === 429 ||
    /quota threshold|insufficient_quota|usage limit|rate.limit|quota exceeded/i.test(
      message + ' ' + (api?.responseBody ?? ''),
    );
  return new GatewayFailure(quota ? 'quota' : 'unavailable');
}

type Circuit = {
  until: number;
  reason: 'quota' | 'busy';
  probing: boolean;
  failures: number;
};

function delay(error: unknown, fallback: number) {
  const raw = APICallError.isInstance(error)
    ? error.responseHeaders?.['retry-after']?.trim()
    : undefined;
  if (!raw) return fallback;
  const ms = /^\d+$/.test(raw)
    ? Number(raw) * 1000
    : Date.parse(raw) - Date.now();
  return Number.isFinite(ms) ? Math.max(1000, Math.min(ms, 300_000)) : fallback;
}

// One instance per API process. Only configured model IDs become keys.
// Count an SDK stream until EOF, cancellation or failure, not just until headers.
export class GatewayCapacity {
  private active = 0;
  // Calls that wait for a slot, oldest first. Each gets the slot it waited for.
  private readonly waiting: (() => void)[] = [];
  private readonly circuits = new Map<string, Circuit>();

  constructor(private readonly maximum: number) {}

  retryAfter(model: string) {
    const remaining = (this.circuits.get(model)?.until ?? 0) - Date.now();
    return remaining > 0 ? Math.ceil(remaining / 1000) : undefined;
  }

  // One question can need two calls at once, and several people can ask at the
  // same time. A short wait serves them. A long one would only hide overload.
  private slot(model: string, signal?: AbortSignal) {
    if (this.active < this.maximum) {
      this.active++;
      return;
    }
    if (this.waiting.length >= limits.gatewayQueue * this.maximum)
      throw new GatewayFailure('busy');
    return new Promise<void>((resolve, reject) => {
      const leave = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      const start = () => {
        leave();
        resolve();
      };
      const giveUp = (reason: unknown) => {
        leave();
        this.waiting.splice(this.waiting.indexOf(start), 1);
        // The reason of an abort is passed on as it is.
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors
        reject(reason);
      };
      const abort = () => giveUp(signal?.reason);
      const timer = setTimeout(
        () => giveUp(new GatewayFailure(this.closed(model) ?? 'busy')),
        limits.gatewayWaitMs,
      );
      signal?.addEventListener('abort', abort, { once: true });
      this.waiting.push(start);
    });
  }

  private release() {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }

  private closed(model: string) {
    const state = this.circuits.get(model);
    return state && state.until > Date.now() ? state.reason : undefined;
  }

  // Fails without a request while the gateway of this model recovers.
  private circuit(model: string) {
    const reason = this.closed(model);
    if (reason) throw new GatewayFailure(reason);
    const state = this.circuits.get(model);
    if (state?.probing) throw new GatewayFailure('busy');
    if (state) return state;
    const created: Circuit = {
      until: 0,
      reason: 'busy',
      failures: 0,
      probing: false,
    };
    this.circuits.set(model, created);
    return created;
  }

  private async acquire(model: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.circuit(model);
    await this.slot(model, signal);
    let circuit: Circuit;
    try {
      signal?.throwIfAborted();
      // The gateway may have refused a call in the meantime.
      circuit = this.circuit(model);
    } catch (error) {
      this.release();
      throw error;
    }
    circuit.probing = circuit.until > 0;
    let released = false;
    const abort = () => finish('cancel');
    const finish = (
      status: 'success' | 'cancel' | 'error',
      error?: unknown,
    ) => {
      if (released) return;
      released = true;
      signal?.removeEventListener('abort', abort);
      this.release();
      // A late completion from before a trip must not reopen the circuit.
      if (this.circuits.get(model) !== circuit) return;
      circuit.probing = false;
      if (status === 'cancel') return;
      if (status === 'success') {
        circuit.failures = 0;
        circuit.until = 0;
        return;
      }
      const quota = classify(error).reason === 'quota';
      const code = APICallError.isInstance(error)
        ? error.statusCode
        : undefined;
      if (!quota && code && code < 500) return;
      const failures = circuit.failures + 1;
      if (!quota && failures < 3 && !circuit.until) {
        circuit.failures = failures;
        return;
      }
      const wait = quota
        ? limits.quotaPauseMs
        : Math.min(60_000, 5000 * 2 ** Math.min(4, Math.max(0, failures - 3)));
      this.circuits.set(model, {
        failures,
        probing: false,
        reason: quota ? 'quota' : 'busy',
        until: Date.now() + delay(error, wait),
      });
    };
    signal?.addEventListener('abort', abort, { once: true });
    return finish;
  }

  middleware(model: string): LanguageModelMiddleware {
    return {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate, params }) => {
        const finish = await this.acquire(model, params.abortSignal);
        try {
          const result = await doGenerate();
          finish('success');
          return result;
        } catch (error) {
          finish('error', error);
          throw classify(error);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        const finish = await this.acquire(model, params.abortSignal);
        try {
          const { stream, ...rest } = await doStream();
          const reader = stream.getReader();
          const guarded: typeof stream = new ReadableStream({
            async pull(controller) {
              try {
                const part = await reader.read();
                if (part.done) {
                  finish('success');
                  controller.close();
                } else {
                  if (part.value.type === 'error')
                    finish('error', part.value.error);
                  controller.enqueue(part.value);
                }
              } catch (error) {
                finish('error', error);
                controller.error(classify(error));
              }
            },
            async cancel(reason) {
              finish('cancel');
              await reader.cancel(reason);
            },
          });
          return { ...rest, stream: guarded };
        } catch (error) {
          finish('error', error);
          throw classify(error);
        }
      },
    };
  }
}
