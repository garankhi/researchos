import { displayCheck } from './scoring.mjs';
import { wrapLanguageModel } from 'ai';
import { estimateCostUsd } from '../../dist/modules/assistant/assistant-cost.js';
import { limits } from '../../dist/modules/assistant/assistant-limits.js';

// Allowlist only the bounded agent's tools. A provider can return arbitrary
// names. Schema-only calls such as rankResearch are model calls, not tools.
const agentTools = new Set([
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
]);
const token = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
const ms = (n) => Math.round(Math.max(0, n) * 1000) / 1000;

function canonicalInput(input) {
  try {
    return JSON.stringify(JSON.parse(input), (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
    );
  } catch {
    return undefined;
  }
}

// Intervals are in start order. Nested or concurrent stages overlap, so the
// wall clock total is independent of the sum of the individual breakdowns.
function elapsed(intervals, now) {
  let covered = 0,
    last = 0;
  for (const { start, end = now } of intervals) {
    covered += Math.max(0, end - Math.max(last, start));
    last = Math.max(last, end);
  }
  return ms(covered);
}

// One collector per runTurn. No global counters or request/response logging.
export function createMetrics({
  clock = () => performance.now(),
  agentSteps = limits.agentSteps,
  forbiddenFacts,
  rawRates,
} = {}) {
  const display = displayCheck(forbiddenFacts);
  const started = clock();
  const calls = [],
    services = [],
    steps = new Set();
  let phaseCount = 0,
    repairing = false;
  const requests = new Map(),
    passages = new Set(),
    works = new Set();
  const tools = {};
  let firstProgressMs = null,
    firstAnswerMs = null,
    chatDelta = false;
  let duplicateToolCalls = 0,
    emptySearches = 0,
    repeatedPassages = 0,
    repeatedPdfWorks = 0;
  let modelName, summary;

  function answerReady() {
    firstAnswerMs ??= ms(clock() - started);
  }

  function onEvent(event) {
    display.event(event);
    if (
      event.type === 'phase' ||
      event.type === 'step' ||
      event.type === 'reasoning'
    ) {
      firstProgressMs ??= ms(clock() - started);
    }
    // Some "delta" frames contain the search term. Only plain chat deltas
    // are answers. Buffered, validated responses use answerReady() instead.
    if (event.type === 'delta' && chatDelta && event.text) answerReady();
    // StepTracker caps rich step frames, but still emits one phase per start.
    if (event.type === 'phase') {
      phaseCount++;
      repairing = event.phase === 'repairing';
    }
    if (event.type !== 'step' || !event.step) return;
    const { id, kind, status } = event.step;
    steps.add(id);
    if (kind === 'repairing') {
      repairing = status === 'running';
    }
  }

  function begin(stage) {
    const call = {
      stage,
      start: clock(),
      failed: true,
      inputTokens: null,
      outputTokens: null,
    };
    calls.push(call);
    return (usage, failed = false) => {
      call.end = clock();
      call.failed = failed;
      for (const key of ['inputTokens', 'outputTokens']) {
        call[key] = token(usage?.[key]?.total ?? usage?.[key]);
      }
    };
  }

  async function attempt(stage, send, sdk = false) {
    const end = begin(stage);
    let result;
    try {
      result = await send();
      return result;
    } finally {
      end(sdk ? result?.usage : result, !result);
    }
  }

  function request(part) {
    if (part.type !== 'tool-call' || !agentTools.has(part.toolName)) return;
    const name = part.toolName;
    tools[name] = (tools[name] ?? 0) + 1;
    // Parse arguments only when this tool is requested again. Exact matches
    // indicate repeat candidates, not proof of unnecessary execution.
    if (!requests.has(name)) {
      requests.set(name, part.input);
      return;
    }
    const input = canonicalInput(part.input);
    if (input === undefined) return;
    let prior = requests.get(name);
    if (!(prior instanceof Set)) {
      prior = new Set([canonicalInput(prior)]);
      requests.set(name, prior);
    }
    if (prior.has(input)) duplicateToolCalls++;
    prior.add(input);
  }

  function wrapModel(model) {
    modelName = model.name;
    const wrapped = { ...model };
    // AssistantProvider closes over its private model for these entry points.
    // Calls to .language are independent agent, repair and research requests.
    for (const name of [
      'route',
      'rewrite',
      'verify',
      'classifyNotes',
      'locateCitations',
    ]) {
      if (model[name])
        wrapped[name] = (...args) => attempt(name, () => model[name](...args));
    }
    if (model.stream)
      wrapped.stream = async function* (...args) {
        const end = begin(
          repairing
            ? 'repair'
            : args[2] === 'pdf'
              ? 'pdf'
              : args[2]
                ? 'synthesis'
                : 'chat',
        );
        let finish;
        try {
          for await (const event of model.stream(...args)) {
            if (event.type === 'finish') finish = event;
            chatDelta = !args[2] && event.type === 'delta';
            yield event;
            chatDelta = false;
          }
        } finally {
          chatDelta = false;
          end(finish, !finish?.complete);
        }
      };
    if (model.language) {
      wrapped.language = wrapLanguageModel({
        model: model.language,
        middleware: {
          specificationVersion: 'v4',
          wrapGenerate: async ({ doGenerate, params }) => {
            const stage = repairing
              ? 'repair'
              : params.tools?.some((t) => agentTools.has(t.name))
                ? 'agent'
                : 'research';
            const result = await attempt(stage, doGenerate, true);
            for (const part of result.content) request(part);
            return result;
          },
        },
      });
    }
    return wrapped;
  }

  function observeResult(service, method, result) {
    if (
      (service === 'search' && method === 'sources' && result?.length === 0) ||
      (service === 'discovery' &&
        method === 'ranked' &&
        result?.rows?.length === 0)
    ) {
      emptySearches++;
    }
    if (service !== 'pdf' || !['readPassages', 'passages'].includes(method))
      return;
    const rows = Array.isArray(result) ? result : result?.rows;
    if (!Array.isArray(rows)) return;
    const seen = new Set();
    for (const [i, row] of rows.entries()) {
      if (!row?.id) continue;
      seen.add(row.id);
      const identity = result.hashes?.[i] ?? row.text;
      if (!identity) continue;
      const key = JSON.stringify([row.id, row.page, identity]);
      if (passages.has(key)) repeatedPassages++;
      passages.add(key);
    }
    for (const id of seen) {
      if (works.has(id)) repeatedPdfWorks++;
      works.add(id);
    }
  }

  function wrapServices(input) {
    const out = { ...input };
    for (const key of [
      'search',
      'discovery',
      'pdf',
      'analytics',
      'database',
      'embedding',
      'queue',
    ]) {
      const target = input[key];
      if (!target) continue;
      const stage = ['database', 'embedding', 'queue'].includes(key)
        ? key
        : 'retrieval';
      out[key] = new Proxy(target, {
        get(object, method) {
          const value = Reflect.get(object, method, object);
          if (typeof value !== 'function') return value;
          return (...args) => {
            const span = { stage, start: clock() };
            services.push(span);
            const done = (result) => {
              span.end = clock();
              observeResult(key, method, result);
              return result;
            };
            const fail = (error) => {
              span.end = clock();
              throw error;
            };
            try {
              const result = Reflect.apply(value, object, args);
              return result?.then ? result.then(done, fail) : done(result);
            } catch (error) {
              return fail(error);
            }
          };
        },
      });
    }
    return out;
  }

  function finish() {
    if (summary) return summary;
    const now = clock();
    const total = (key) =>
      calls.some((c) => c[key] === null)
        ? null
        : calls.reduce((sum, c) => sum + c[key], 0);
    const inputTokens = total('inputTokens'),
      outputTokens = total('outputTokens');
    const serviceMs = (stage) => {
      const spans = services.filter((s) => s.stage === stage);
      return spans.length ? elapsed(spans, now) : null;
    };
    const repairCalls = calls.filter((c) => c.stage === 'repair');
    const agentStepCount = calls.filter((c) => c.stage === 'agent').length;
    summary = {
      ...(display.finish() ? { permissionViolation: true } : {}),
      totalLatencyMs: ms(now - started),
      firstProgressMs,
      firstAnswerMs,
      generationMs: elapsed(
        calls.filter((c) => c.stage !== 'route'),
        now,
      ),
      routingMs: elapsed(
        calls.filter((c) => c.stage === 'route'),
        now,
      ),
      citationRepairMs: elapsed(repairCalls, now),
      retrievalMs: serviceMs('retrieval'),
      databaseMs: serviceMs('database'),
      embeddingMs: serviceMs('embedding'),
      queueWaitMs: serviceMs('queue'),
      stepCount: Math.max(phaseCount, steps.size),
      agentStepCount,
      stepLimitReached: agentStepCount ? agentStepCount >= agentSteps : null,
      modelCalls: calls.length,
      modelFailures: calls.filter((c) => c.failed).length,
      citationRepairs: repairCalls.length,
      emptySearches,
      repeatedPdfWorks,
      repeatedPassages,
      toolCalls: Object.values(tools).reduce((a, b) => a + b, 0),
      tools: { ...tools },
      duplicateToolCalls,
      inputTokens,
      outputTokens,
      unknownUsage: calls.filter(
        (c) => c.inputTokens === null || c.outputTokens === null,
      ).length,
      estimatedUsd:
        estimateCostUsd(modelName, inputTokens, outputTokens, rawRates) ?? null,
      attempts: calls.map(
        ({ stage, start, end, failed, inputTokens, outputTokens }) => ({
          stage,
          ms: ms((end ?? now) - start),
          failed,
          inputTokens,
          outputTokens,
        }),
      ),
    };
    requests.clear();
    passages.clear();
    works.clear();
    return summary;
  }
  return {
    wrapModel,
    wrapServices,
    onEvent,
    onDisplay: display.inspect,
    answerReady,
    finish,
  };
}
