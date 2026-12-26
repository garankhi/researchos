import { createHash } from 'node:crypto';
import { currentYear } from './analytics-plan.js';
import { limits } from './assistant-limits.js';
import {
  GatewayFailure,
  type AssistantModel,
  type Turn,
} from './assistant-provider.js';

type Route = Awaited<ReturnType<NonNullable<AssistantModel['route']>>>;
type Rewrite = Awaited<ReturnType<NonNullable<AssistantModel['rewrite']>>>;
type Entry = { until: number; value: Route | Rewrite };
const digest = (parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Keep the latest exchange intact, then include older whole exchanges that fit.
// Chat and evidence synthesis still receive their original inputs.
export function routingContext(history: Turn[]) {
  let start = Math.max(0, history.length - 3);
  let remaining: number = limits.routeHistoryChars;
  while (start >= 2) {
    const cost =
      history[start - 1]!.content.length + history[start - 2]!.content.length;
    if (cost > remaining) break;
    remaining -= cost;
    start -= 2;
  }
  return history.slice(start);
}

export class AssistantPlanning {
  private readonly entries = new Map<string, Entry>();
  private readonly pauses = new Map<string, number>();
  clear(actor: string, id: string) {
    const prefix = digest([actor, id]);
    for (const key of this.entries.keys())
      if (key.startsWith(prefix)) this.entries.delete(key);
  }

  wrap(
    actor: string,
    id: string,
    model: AssistantModel,
    fallback?: AssistantModel,
  ): AssistantModel {
    const primary = this.cached(actor, id, model);
    if (!primary.route || !fallback?.route || model.name === fallback.name)
      return primary;

    // A turn can change provider model only before the first routing decision.
    // Never replay a stream or re-send retrieved evidence on quota failures.
    let selected = primary;
    let started = false;
    return {
      get name() {
        return selected.name;
      },
      get language() {
        return selected.language;
      },
      get rewrite() {
        return selected.rewrite;
      },
      get verify() {
        return selected.verify;
      },
      get classifyNotes() {
        return selected.classifyNotes;
      },
      get locateCitations() {
        return selected.locateCitations;
      },
      route: async (history, signal, force) => {
        const initial = !started;
        started = true;
        try {
          return await selected.route!(history, signal, force);
        } catch (error) {
          signal.throwIfAborted();
          if (
            !initial ||
            !(error instanceof GatewayFailure) ||
            error.reason !== 'quota'
          )
            throw error;
          selected = this.cached(actor, id, fallback);
          return selected.route!(history, signal, force);
        }
      },
      stream(...args) {
        started = true;
        return selected.stream(...args);
      },
    };
  }

  private cached(
    actor: string,
    id: string,
    model: AssistantModel,
  ): AssistantModel {
    const prefix = digest([actor, id]);
    const account = digest([actor, model.name]);
    const remember = <T>(map: Map<string, T>, key: string, value: T) => {
      if (map.size >= limits.planningEntries)
        map.delete(map.keys().next().value!);
      map.set(key, value);
    };
    const check = () => {
      if ((this.pauses.get(account) ?? 0) > Date.now())
        throw new GatewayFailure('quota');
      this.pauses.delete(account);
    };
    const failed = (error: unknown): never => {
      // SDK models share a gateway circuit that also honors Retry-After.
      if (
        !model.language &&
        error instanceof GatewayFailure &&
        error.reason === 'quota'
      )
        remember(this.pauses, account, Date.now() + limits.quotaPauseMs);
      throw error;
    };
    const plan = async <T extends Route | Rewrite>(
      parts: unknown[],
      signal: AbortSignal,
      call: () => Promise<T>,
      valid?: (result: T) => boolean,
    ): Promise<T> => {
      signal.throwIfAborted();
      const key = prefix + digest([model.name, ...parts]);
      for (const [k, entry] of this.entries)
        if (entry.until <= Date.now()) this.entries.delete(k);
      const hit = this.entries.get(key);
      if (hit)
        return {
          ...structuredClone(hit.value),
          inputTokens: 0,
          outputTokens: 0,
        } as T;
      check();
      const value = await call().catch(failed);
      signal.throwIfAborted();
      if (!valid || valid(value))
        remember(this.entries, key, {
          until: Date.now() + limits.planningMs,
          value: structuredClone(value),
        });
      return value;
    };
    const { route, rewrite, verify, classifyNotes, locateCitations } = model;
    return {
      name: model.name,
      language: model.language,
      // Reviews include private excerpts. Never put them in the planning cache.
      verify:
        verify &&
        (async (claims, signal, question) => {
          signal.throwIfAborted();
          check();
          return verify(claims, signal, question).catch(failed);
        }),
      classifyNotes:
        classifyNotes &&
        (async (sentences, notes, signal) => {
          signal.throwIfAborted();
          check();
          return classifyNotes(sentences, notes, signal).catch(failed);
        }),
      locateCitations:
        locateCitations &&
        (async (answer, count, signal) => {
          signal.throwIfAborted();
          check();
          return locateCitations(answer, count, signal).catch(failed);
        }),
      route:
        route &&
        ((history, signal, force) => {
          const context = routingContext(history);
          // The provider rejects malformed decisions. Cache only the validated
          // decision, including reuse/chat, never a generated reply or sources.
          return plan(['route', currentYear(), force, context], signal, () =>
            route(context, signal, force),
          );
        }),
      rewrite:
        rewrite &&
        ((question, signal) =>
          plan(
            ['rewrite', question],
            signal,
            () => rewrite(question, signal),
            (v) => !!v.query,
          )),
      async *stream(...args) {
        check();
        try {
          yield* model.stream(...args);
        } catch (error) {
          failed(error);
        }
      },
    };
  }
}
