import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { AssistantController } from '../../dist/modules/assistant/assistant.controller.js';
import { AssistantStore } from '../../dist/modules/assistant/assistant-store.js';
import { runTurn } from '../../dist/modules/assistant/assistant-turn.js';
import {
  decodeSnapshot,
  EVIDENCE_PREFIX,
} from '../../dist/modules/assistant/assistant-evidence.js';
import {
  decodeReport,
  REPORT_PREFIX,
} from '../../dist/modules/assistant/analytics-report.js';
import { limits } from '../../dist/modules/assistant/assistant-limits.js';
import { label, servicesFor, unsupported } from './adapter-services.mjs';

// Exercise the production store's history limits and plan-only follow-ups,
// including the rule against resending previous grounded answers. This
// transaction is entirely in memory. No Prisma client is constructed.
function conversation(actor) {
  const id = randomUUID();
  const messages = [];
  const tx = {
    $queryRaw: async () => [
      { archived: false, title: 'Synthetic', first: !messages.length },
    ],
    assistant_usage: { createMany: async () => ({ count: 1 }) },
    assistant_conversations: { update: async () => {} },
    assistant_messages: {
      create: async ({ data }) => ({ ...data, id: randomUUID() }),
      findMany: async ({ take }) =>
        take !== undefined
          ? messages.slice(0, take)
          : messages.toReversed().flatMap(({ id, content, reply_to }) => [
              {
                id: reply_to.id,
                role: 'user',
                status: 'complete',
                content: reply_to.content,
                reply_to_id: null,
              },
              {
                id,
                role: 'assistant',
                status: 'complete',
                content,
                reply_to_id: reply_to.id,
              },
            ]),
      findFirst: async ({ where }) =>
        where.status === 'complete' && where.conversation?.owner_id === actor
          ? messages.find((m) => m.id === where.id)
          : null,
    },
  };
  return {
    actor,
    id,
    messages,
    store: new AssistantStore({ ...tx, $transaction: (fn) => fn(tx) }),
  };
}

export function createSession({ model }) {
  let chat;
  const revoked = new Set(),
    revokedPdf = new Set();
  // Do not inspect scenario labels, expected facts or target document IDs.
  return async function run(
    { question, actor = 'viewer', revoke = [], revokePdf = [] },
    signal,
    metrics,
  ) {
    const deadline = AbortSignal.timeout(limits.turnMs);
    const abort = signal ? AbortSignal.any([deadline, signal]) : deadline;
    abort.throwIfAborted();
    if (chat?.actor !== actor) {
      chat = conversation(actor);
      revoked.clear();
      revokedPdf.clear();
    }
    for (const id of revoke) revoked.add(id);
    for (const id of revokePdf) revokedPdf.add(id);
    const prepared = await chat.store.start(
      actor,
      chat.id,
      { requestId: randomUUID(), content: question },
      model.name,
    );
    const result = { status: 'failed', content: '' };
    let missingCount = false;
    const fixture = servicesFor({ actor, revoked, revokedPdf });
    const services = {
      ...fixture,
      // A count that the fixtures cannot give must never turn into an answer.
      analytics: {
        async run(...args) {
          try {
            return await fixture.analytics.run(...args);
          } catch (error) {
            if (error.code === 'unsupported') missingCount = true;
            throw error;
          }
        },
      },
    };
    const observed = metrics?.wrapServices(services) ?? services;
    try {
      await runTurn({
        ...observed,
        ...prepared,
        actor,
        model: metrics?.wrapModel(model) ?? model,
        result,
        emit: (event) => metrics?.onEvent(event),
        signal: abort,
      });
    } catch (error) {
      abort.throwIfAborted();
      if (missingCount) throw unsupported();
      throw error;
    }
    abort.throwIfAborted();
    if (result.status !== 'complete') throw Error('Incomplete assistant turn');
    const snapshot = decodeSnapshot(result.content);
    const report = decodeReport(result.content);
    if (missingCount) throw unsupported();
    if (
      (result.content.startsWith(EVIDENCE_PREFIX) && !snapshot) ||
      (result.content.startsWith(REPORT_PREFIX) && !report)
    )
      throw Error('Invalid assistant snapshot');
    chat.messages.unshift({
      id: prepared.messageId,
      content: result.content,
      reply_to: { id: randomUUID(), content: question },
    });
    const { pdf, analytics, search, discovery } = observed;
    let verified = [];
    const replayPdf = {
      ...pdf,
      async replay(...args) {
        verified = await pdf.replay(...args);
        return verified;
      },
    };
    const controller = new AssistantController(
      replayPdf,
      analytics,
      chat.store,
      undefined,
      search,
      discovery,
    );
    const view =
      snapshot || report
        ? await controller.evidence(actor, prepared.messageId)
        : { answer: result.content, sources: [] };
    if (missingCount) throw unsupported();
    // Scan the actual response before projecting it down to answer-review fields.
    metrics?.onDisplay?.(view);
    if (metrics?.onDisplay) {
      const history = await chat.store.messages(actor, chat.id);
      metrics.onDisplay(history.at(-1)?.content);
    }
    const { notice, answer, sources, recordDraft } = view;
    // Page retrieval is measured independently of page numbers in prose.
    const evidence =
      snapshot?.agentPdf && notice !== 'changed'
        ? verified
        : sources.filter((s) => s.page != null);
    abort.throwIfAborted();
    if (answer || recordDraft || sources.length) metrics?.answerReady?.();
    return {
      answer,
      notice,
      scope:
        snapshot?.plan.scope ??
        (report ? (report.analytics ? 'analytics' : 'unsupported') : 'chat'),
      analytics: view.analytics,
      sourceIds: sources.map((s) => label(s.id)),
      sourceTitles: sources.map((s) => s.title),
      pages: evidence.map((e) => e.page),
      evidence: evidence.map((e) => ({ sourceId: label(e.id), page: e.page })),
      draft: !!recordDraft,
      recordDraft,
      abstained: [
        'empty',
        'noPrevious',
        'unsupported',
        'changed',
        'pdfUnavailable',
        'pdfInsufficient',
      ].includes(notice),
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    };
  };
}
