// Benchmark-only gate immediately outside the real provider middleware.
// Each permit covers one generate call, never a full conversation or HTTP request.
import assert from 'node:assert/strict';
import { GatewayFailure } from '../dist/modules/assistant/assistant-capacity.js';

export const policies = ['current', 'fifo', 'fair'];

export class Admission {
  #queue = [];
  #active = new Set();
  #lastKind;
  stats = { waits: [], peakQueue: 0, rejected: 0, expired: 0, cancelled: 0 };

  constructor(policy, { capacity, maxQueued, maxWaitMs }) {
    assert.ok(policies.includes(policy));
    assert.ok(capacity > 0 && maxQueued > 0 && maxWaitMs > 0);
    this.policy = policy;
    this.capacity = capacity;
    this.maxQueued = maxQueued;
    this.maxWaitMs = maxWaitMs;
  }

  get idle() {
    return this.#active.size === 0 && this.#queue.length === 0;
  }

  #eligible(item) {
    return (
      this.policy !== 'fair' ||
      !Array.from(this.#active).some((other) => other.actor === item.actor)
    );
  }

  #grant(item) {
    this.#active.add(item);
    this.#lastKind = item.kind;
    this.stats.waits.push({
      kind: item.kind,
      ms: item.queuedAt === undefined ? 0 : performance.now() - item.queuedAt,
    });
  }

  #drain() {
    while (this.#active.size < this.capacity && this.#queue.length) {
      // Alternate endpoints while both have eligible work. Within each
      // endpoint preserve arrival order, skipping the active user's backlog.
      const eligible = this.#queue.filter((item) => this.#eligible(item));
      if (!eligible.length) return;
      const next =
        this.policy === 'fair'
          ? (eligible.find((item) => item.kind !== this.#lastKind) ??
            eligible[0])
          : eligible[0];
      if (performance.now() - next.queuedAt >= this.maxWaitMs) {
        next.cancel('expired');
        continue;
      }
      next.remove();
      this.#grant(next);
      next.resolve();
    }
  }

  #enqueue(item, signal) {
    if (
      this.#queue.length >= this.maxQueued ||
      (this.policy === 'fair' &&
        this.#queue.some((other) => other.actor === item.actor))
    ) {
      this.stats.rejected++;
      throw new GatewayFailure('busy');
    }
    return new Promise((resolve, reject) => {
      item.queuedAt = performance.now();
      item.resolve = resolve;
      const abort = () => item.cancel('cancelled');
      const timer = setTimeout(() => item.cancel('expired'), this.maxWaitMs);
      item.remove = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        this.#queue.splice(this.#queue.indexOf(item), 1);
      };
      item.cancel = (reason) => {
        item.remove();
        this.stats[reason]++;
        reject(
          reason === 'cancelled' ? signal.reason : new GatewayFailure('busy'),
        );
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.#queue.push(item);
      this.stats.peakQueue = Math.max(this.stats.peakQueue, this.#queue.length);
    });
  }

  async run({ actor, kind }, signal, execute) {
    signal?.throwIfAborted();
    assert.ok(actor && ['chat', 'workspace'].includes(kind));
    if (this.policy === 'current') return execute();
    const item = { actor, kind };
    if (this.#active.size < this.capacity && this.#eligible(item))
      this.#grant(item);
    else await this.#enqueue(item, signal);
    try {
      signal?.throwIfAborted();
      return await execute();
    } finally {
      this.#active.delete(item);
      this.#drain();
    }
  }
}
