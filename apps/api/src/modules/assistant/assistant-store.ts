import { continuation, listContext } from './list-plan.js';
import { containsPhrase } from './analytics-plan.js';
import { limits } from './assistant-limits.js';
import { estimateCostUsd } from './assistant-cost.js';
import {
  checkReservation,
  systemLimitReached,
} from './assistant-reservations.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService, type Prisma } from '@researchos/database';

import {
  fingerprint,
  decodeSnapshot,
  EVIDENCE_PREFIX,
  type Snapshot,
  priorOf,
  type Prior,
} from './assistant-evidence.js';
import { parseNoPdf, parsePdfRequest, stripPdfId } from './pdf-request.js';
import { REPORT_PREFIX, decodeReport } from './analytics-report.js';
import { parsePlan, SEARCH_PREFIX } from './assistant-search.js';

type Tx = Prisma.TransactionClient;

// Plans stay server-side for replay. Unverified model terms must not reach
// either the history endpoint or the prompt of the next turn.
function historyQuery(query: string, prompt?: string) {
  return prompt && query && containsPhrase(prompt, query) ? query : '';
}

// An explicit return can refer past an intervening topic. Resolve only a
// single matching result set from the same bounded, owner-scoped history.
function returnTopic(content: string) {
  const text = content
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd');
  if (
    !/^(?:quay lai|tro lai|back to|go back to|return to|revisit)\b/.test(text)
  )
    return;
  const topics = [
    ['papers', /\b(?:bai(?! dang tuyen)|papers?|articles?|publications?)\b/],
    ['groups', /\b(?:nhom|labs?|groups?)\b/],
    ['projects', /\b(?:du an|projects?)\b/],
    ['record', /\brecords?\b/],
    [
      'opportunities',
      /\b(?:co hoi|tin tuyen|tuyen dung|opportunit(?:y|ies)|openings?|recruitment)\b/,
    ],
    ['people', /\b(?:ho so|profiles?|researchers?|people)\b/],
  ] as const;
  const matches = topics.filter(([, pattern]) =>
    pattern.test(text.split(/[.?!]/, 1)[0]),
  );
  // An ambiguous return must not fall back to the latest unrelated project.
  return matches.length === 1 ? matches[0][0] : null;
}

function topicOf(plan: Snapshot['plan']): string | undefined {
  if (plan.scope === 'agent') {
    if (plan.analytics || !plan.subPlans.length) return;
    const topics = new Set(plan.subPlans.map(topicOf));
    return topics.size === 1 ? topicOf(plan.subPlans[0]) : undefined;
  }
  if (plan.scope === 'list')
    return plan.listing.entity === 'records' ? 'record' : plan.listing.entity;
  if (plan.scope === 'ranked' || plan.scope === 'research') return 'papers';
  if (plan.scope === 'group') return 'groups';
  if (plan.scope === 'opportunity') return 'opportunities';
  if (plan.scope === 'project') return 'projects';
  return plan.scope;
}
type Turn = { role: 'user' | 'assistant'; content: string };
type Prompt = { requestId: string; content?: string; retryOf?: string };
type Outcome = {
  status: 'cancelled' | 'failed' | 'complete';
  content: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
};

const summary = {
  id: true,
  title: true,
  archived: true,
  updated_at: true,
} as const;
function conversation(row: {
  id: string;
  title: string;
  archived: boolean;
  updated_at: Date;
}) {
  return {
    id: row.id,
    title: row.title,
    archived: row.archived,
    updatedAt: row.updated_at,
  };
}

// A process can disappear without a disconnect callback. Leave a margin
// beyond the provider deadline before reclaiming the single stream slot.
const STALE_MS = 120_000;

@Injectable()
export class AssistantStore {
  constructor(private readonly db: PrismaService) {}

  async list(actor: string) {
    const rows = await this.db.assistant_conversations.findMany({
      where: { owner_id: actor },
      select: summary,
      orderBy: [{ updated_at: 'desc' }, { id: 'desc' }],
    });
    return rows.map(conversation);
  }

  async create(actor: string, title: string) {
    return conversation(
      await this.db.assistant_conversations.create({
        data: { owner_id: actor, title },
        select: summary,
      }),
    );
  }

  // Serialize changes per conversation, including archive/delete and retry.
  // This lock only spans short local operations, never a model request.
  private async lock(tx: Tx, actor: string, id: string, allowRunning = false) {
    const [owned] = await tx.$queryRaw<
      { archived: boolean; title: string; first: boolean }[]
    >`
      SELECT c.archived, c.title, NOT EXISTS (
        SELECT 1 FROM assistant_messages m WHERE m.conversation_id = c.id
      ) AS first
      FROM assistant_conversations c
      WHERE c.id = ${id}::uuid AND c.owner_id = ${actor}::uuid FOR UPDATE
    `;
    if (!owned) throw new NotFoundException();
    const running = await tx.assistant_messages.findFirst({
      where: { conversation_id: id, status: 'streaming' },
      select: { id: true, created_at: true },
    });
    if (running) {
      if (running.created_at.getTime() <= Date.now() - STALE_MS) {
        await tx.assistant_messages.updateMany({
          where: { id: running.id, status: 'streaming' },
          data: { status: 'failed' },
        });
      } else if (!allowRunning) throw new ConflictException();
    }
    return owned;
  }

  async update(
    actor: string,
    id: string,
    patch: { title?: string; archived?: boolean },
  ) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, actor, id);
      return conversation(
        await tx.assistant_conversations.update({
          where: { id, owner_id: actor },
          data: {
            title: patch.title,
            archived: patch.archived,
            updated_at: new Date(),
          },
          select: summary,
        }),
      );
    });
  }

  async remove(actor: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, actor, id);
      return tx.assistant_conversations.delete({
        where: { id, owner_id: actor },
        select: { id: true },
      });
    });
  }

  async snapshot(actor: string, messageId: string) {
    const row = await this.db.assistant_messages.findFirst({
      where: {
        id: messageId,
        role: 'assistant',
        status: 'complete',
        conversation: { owner_id: actor },
      },
      select: { content: true },
    });
    const snapshot =
      row && (decodeReport(row.content) ?? decodeSnapshot(row.content));
    if (!snapshot) throw new NotFoundException();
    return snapshot;
  }

  async searchPlan(actor: string, messageId: string) {
    const row = await this.db.assistant_messages.findFirst({
      where: {
        id: messageId,
        role: 'assistant',
        status: 'complete',
        conversation: { owner_id: actor },
        reply_to: { content: { startsWith: SEARCH_PREFIX } },
      },
      select: { content: true },
    });
    const plan = row && parsePlan(row.content);
    if (!plan) throw new NotFoundException();
    return plan;
  }

  async messages(
    actor: string,
    id: string,
  ): Promise<
    (Turn & {
      id: string;
      status: Outcome['status'] | 'streaming';
      searchScope?: string;
      evidence?: boolean;
      analytics?: boolean;
      createdAt: Date;
      replyToId: string | null;
    })[]
  > {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, actor, id, true);
      const rows = await tx.assistant_messages.findMany({
        where: { conversation_id: id },
        orderBy: { position: 'asc' },
        select: {
          id: true,
          role: true,
          content: true,
          status: true,
          created_at: true,
          reply_to_id: true,
        },
      });
      const prompts = new Map(
        rows
          .filter((r) => r.role === 'user')
          .map((r) => [r.id, parseNoPdf(r.content).content]),
      );
      return rows.map(({ created_at, reply_to_id, ...rest }) => {
        const prompt = reply_to_id ? prompts.get(reply_to_id) : undefined;
        if (
          rest.role === 'assistant' &&
          rest.content.startsWith(REPORT_PREFIX)
        ) {
          const report =
            rest.status === 'complete' ? decodeReport(rest.content) : undefined;
          return {
            ...rest,
            content: report?.question ?? '',
            ...(report
              ? report.notice === 'noPrevious'
                ? { evidence: true, searchScope: 'agent' }
                : { analytics: true, evidence: true, searchScope: 'analytics' }
              : {}),
            createdAt: created_at,
            replyToId: reply_to_id,
          };
        }
        if (
          rest.role === 'assistant' &&
          rest.content.startsWith(EVIDENCE_PREFIX)
        ) {
          const snapshot =
            rest.status === 'complete'
              ? decodeSnapshot(rest.content)
              : undefined;
          return {
            ...rest,
            content: snapshot ? historyQuery(snapshot.plan.q, prompt) : '',
            ...(snapshot
              ? {
                  evidence: true,
                  searchScope: snapshot.plan.scope,
                  ...(snapshot.pdf ? { pdf: true } : {}),
                }
              : {}),
            createdAt: created_at,
            replyToId: reply_to_id,
          };
        }
        const plan =
          prompt?.startsWith(SEARCH_PREFIX) && rest.status === 'complete'
            ? parsePlan(rest.content)
            : undefined;
        return {
          ...rest,
          ...(rest.role === 'user'
            ? {
                content:
                  continuation(rest.content)?.label ?? stripPdfId(rest.content),
              }
            : {}),
          ...(plan
            ? { content: historyQuery(plan.q, prompt), searchScope: plan.scope }
            : {}),
          createdAt: created_at,
          replyToId: reply_to_id,
        };
      });
    });
  }

  private async prompt(tx: Tx, id: string, body: Prompt) {
    if (body.retryOf !== undefined) {
      if (body.content !== undefined) throw new BadRequestException();
      const last = await tx.assistant_messages.findFirst({
        where: { conversation_id: id },
        orderBy: { position: 'desc' },
        select: {
          id: true,
          status: true,
          reply_to: { select: { id: true, content: true } },
        },
      });
      if (
        last?.id !== body.retryOf ||
        !last.reply_to ||
        (last.status !== 'failed' && last.status !== 'cancelled')
      )
        throw new ConflictException();
      return last.reply_to;
    }
    if (!body.content?.trim()) throw new BadRequestException();
    return tx.assistant_messages.create({
      data: {
        conversation_id: id,
        role: 'user',
        content: body.content,
        status: 'complete',
      },
      select: { id: true, content: true },
    });
  }

  async start(
    actor: string,
    id: string,
    body: Prompt,
    model: string,
    pdfModel = model,
    monthlyLimit?: number,
    systemLimit?: number,
  ) {
    return this.db.$transaction(async (tx) => {
      const owned = await this.lock(tx, actor, id);
      if (owned.archived) throw new ConflictException();
      await checkReservation(tx, actor, monthlyLimit, systemLimit);
      const stored = await this.prompt(tx, id, body);
      const { noPdf, content } = parseNoPdf(stored.content);
      if (!content.trim()) throw new BadRequestException();
      const prompt = { id: stored.id, content };
      const pdfRequest = parsePdfRequest(prompt.content);
      const next = continuation(prompt.content);
      if (/^\/more(?:\s|$)/i.test(prompt.content) && !next)
        throw new BadRequestException();
      const answer = await tx.assistant_messages.create({
        data: {
          conversation_id: id,
          role: 'assistant',
          content: '',
          reply_to_id: prompt.id,
          status: 'streaming',
        },
        select: { id: true },
      });
      // A duplicate request rolls back the whole turn, even across tabs or
      // conversations. Unknown token totals remain NULL until reported.
      const usage = await tx.assistant_usage.createMany({
        data: [
          {
            owner_id: actor,
            request_id: body.requestId,
            message_id: answer.id,
            model: pdfRequest ? pdfModel : model,
          },
        ],
        skipDuplicates: true,
      });
      if (!usage.count) throw new ConflictException();
      await tx.assistant_conversations.update({
        where: { id },
        data: {
          updated_at: new Date(),
          ...(owned.first &&
          ['New conversation', 'Hội thoại mới'].includes(owned.title) &&
          !body.retryOf
            ? {
                title: Array.from(
                  prompt.content
                    .replace(/^\/search /, '')
                    .replace(/\s+/g, ' ')
                    .trim() || owned.title,
                )
                  .slice(0, 72)
                  .join(''),
              }
            : {}),
        },
      });
      const replies = await tx.assistant_messages.findMany({
        where: { conversation_id: id, role: 'assistant', status: 'complete' },
        select: {
          id: true,
          content: true,
          reply_to: { select: { content: true } },
        },
        orderBy: { position: 'desc' },
        take: limits.historyTurns,
      });
      // The restriction applies to one turn. Never repeat it as history.
      const pairs = replies.map((pair) => ({
        ...pair,
        reply_to: pair.reply_to && {
          content: parseNoPdf(pair.reply_to.content).content,
        },
      }));
      // Asking a question again skips its unanswered attempts, like a retry of a
      // failed reply. “Which of them” still means the items shown before it.
      while (
        pairs[0]?.reply_to?.content === prompt.content &&
        ['unavailable', 'invalid', 'quota'].includes(
          decodeSnapshot(pairs[0].content)?.notice ?? '',
        )
      )
        pairs.shift();
      const history: Turn[] = [{ role: 'user', content: prompt.content }];
      if (/^\/pdf(?:\s|$)/i.test(prompt.content) && !pdfRequest)
        throw new BadRequestException();
      if (next && pairs[0]?.id !== next.messageId)
        throw new ConflictException();
      let previous: Prior | undefined;
      const topic =
        pdfRequest || next ? undefined : returnTopic(prompt.content);
      const matches = new Map<string, Prior>();
      let previousQuestion: string | undefined;
      let reportSeen = false;
      let kept: (typeof pairs)[number] | undefined;
      let remaining: number = limits.historyChars;
      for (const pair of pairs) {
        if (!pair.reply_to) continue;
        if (pair.content.startsWith(REPORT_PREFIX)) {
          const report = decodeReport(pair.content);
          if (report?.notice === 'noPrevious') continue;
          reportSeen = true;
          if (!report?.analytics) continue;
          const reply = JSON.stringify(report.analytics);
          remaining -= reply.length + pair.reply_to.content.length;
          if (remaining < 0) break;
          kept ??= pair;
          history.unshift(
            {
              role: 'user',
              content:
                continuation(pair.reply_to.content)?.label ??
                pair.reply_to.content,
            },
            { role: 'assistant', content: reply },
          );
          continue;
        }
        const saved = decodeSnapshot(pair.content);
        if (
          next &&
          pair === pairs[0] &&
          (saved?.plan.scope !== 'list' || saved.pdf)
        )
          throw new ConflictException();
        if (saved?.pdf) {
          // Only carry the user's last question across consecutive, identically
          // pinned selections. Never re-send a previous answer or PDF excerpt.
          if (
            pair === pairs[0] &&
            pdfRequest?.messageId &&
            saved.answer &&
            !saved.notice
          ) {
            const prior = parsePdfRequest(pair.reply_to.content);
            if (
              prior?.messageId === pdfRequest.messageId &&
              prior.indices.join(',') === pdfRequest.indices.join(',')
            )
              previousQuestion = prior.question.slice(0, limits.followUpChars);
          }
          continue;
        }
        if (!saved && pair.content.startsWith(EVIDENCE_PREFIX)) continue;
        const legacy = pair.reply_to.content.startsWith(SEARCH_PREFIX)
          ? parsePlan(pair.content)
          : undefined;
        if (!saved && !legacy && prompt.content.startsWith(SEARCH_PREFIX))
          continue;
        const q = historyQuery(
          saved?.plan.q ?? legacy?.q ?? '',
          pair.reply_to.content,
        );
        // Titles stay out of the history because access can change.
        const itemsShown = !!saved && saved.digest !== fingerprint([]);
        const reply = saved
          ? JSON.stringify(
              saved.plan.scope === 'list'
                ? { scope: 'list', listing: listContext(saved.plan.listing) }
                : saved.plan.scope === 'ranked'
                  ? {
                      scope: 'ranked',
                      q,
                      order: saved.plan.order,
                      fromYear: saved.plan.fromYear,
                      toYear: saved.plan.toYear,
                      hasPdf: saved.plan.hasPdf,
                      itemsShown,
                    }
                  : saved.plan.scope === 'agent'
                    ? {
                        scope: 'agent',
                        q,
                        ...(saved.plan.analytics
                          ? { analytics: saved.plan.analytics }
                          : {}),
                        itemsShown,
                      }
                    : { scope: saved.plan.scope, q, itemsShown },
            )
          : legacy
            ? JSON.stringify({ scope: legacy.scope, q })
            : pair.content;
        remaining -= reply.length + pair.reply_to.content.length;
        if (remaining < 0) break;
        // A follow-up is about the items last shown, not a page past the end.
        const pastEnd =
          saved?.plan.scope === 'list' &&
          saved.plan.listing.offset > 0 &&
          !itemsShown;
        const reusable =
          saved &&
          !pastEnd &&
          (saved.plan.scope !== 'agent' || saved.plan.subPlans.length > 0);
        if (!reportSeen && !previous && reusable) {
          if (pdfRequest?.messageId && pdfRequest.messageId !== pair.id)
            throw new ConflictException();
          previous = priorOf(saved);
        }
        // A report blocks implicit reuse above. An explicit return must
        // consider matches on both sides of it, including ambiguous ones.
        if (
          topic &&
          reusable &&
          (!saved.notice || saved.notice === 'partial') &&
          topicOf(saved.plan) === topic
        ) {
          matches.set(saved.digest, priorOf(saved));
        }
        kept ??= pair;
        history.unshift(
          {
            role: 'user',
            content:
              continuation(pair.reply_to.content)?.label ??
              pair.reply_to.content,
          },
          { role: 'assistant', content: reply },
        );
      }
      if ((pdfRequest || next) && !previous) throw new ConflictException();
      if (topic !== undefined)
        previous =
          matches.size === 1 ? matches.values().next().value : undefined;
      return {
        messageId: answer.id,
        history,
        previous,
        previousQuestion,
        // The history leaves out the latest question, such as one about a PDF.
        gap: kept !== pairs[0],
        usePdf: !!pdfRequest,
        noPdf,
      };
    });
  }

  async finish(actor: string, messageId: string, result: Outcome) {
    await this.db.$transaction(async (tx) => {
      const changed = await tx.assistant_messages.updateMany({
        where: {
          id: messageId,
          conversation: { owner_id: actor },
          status: 'streaming',
        },
        data: { content: result.content, status: result.status },
      });
      // A late callback must never overwrite a reclaimed or finalized turn.
      if (!changed.count) return;
      await tx.assistant_usage.update({
        where: { message_id: messageId, owner_id: actor },
        data: {
          ...(result.model ? { model: result.model } : {}),
          input_tokens: result.inputTokens ?? null,
          output_tokens: result.outputTokens ?? null,
        },
      });
    });
  }

  async usage(actor: string, monthlyLimit?: number, systemLimit?: number) {
    const today = new Date();
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
    );
    const end = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1),
    );
    const groups = await this.db.$queryRaw<
      {
        model: string;
        incomplete: boolean;
        inputTokens: bigint;
        outputTokens: bigint;
        calls: bigint;
        meteredCalls: bigint;
      }[]
    >`
      SELECT model, (input_tokens IS NULL OR output_tokens IS NULL) AS incomplete,
             COALESCE(SUM(input_tokens), 0) AS "inputTokens",
             COALESCE(SUM(output_tokens), 0) AS "outputTokens",
             COUNT(*) AS calls,
             COUNT(*) FILTER (WHERE input_tokens > 0 OR output_tokens > 0) AS "meteredCalls"
      FROM assistant_usage
      WHERE owner_id=${actor}::uuid AND created_at>=${start} AND created_at<${end}
      GROUP BY model, incomplete
    `;
    const rates = process.env.ASSISTANT_RATES_USD_PER_MILLION;
    let inputTokens = 0;
    let outputTokens = 0;
    let unknownCalls = 0;
    let unpricedCalls = 0;
    let estimatedUsd: number | undefined;
    for (const group of groups) {
      const input = Number(group.inputTokens);
      const output = Number(group.outputTokens);
      inputTokens += input;
      outputTokens += output;
      // Retain reported tokens but exclude incomplete calls from the estimate.
      if (group.incomplete) {
        unknownCalls += Number(group.calls);
        continue;
      }
      const cost = estimateCostUsd(group.model, input, output, rates);
      if (cost === undefined) unpricedCalls += Number(group.meteredCalls);
      else estimatedUsd = (estimatedUsd ?? 0) + cost;
    }
    return {
      inputTokens,
      outputTokens,
      unknownCalls,
      unpricedCalls,
      ...(systemLimit === undefined
        ? {}
        : {
            systemLimitReached: await systemLimitReached(this.db, systemLimit),
          }),
      ...(monthlyLimit === undefined
        ? {}
        : {
            monthlyLimit,
            monthlyUsed: groups.reduce(
              (total, g) => total + Number(g.calls),
              0,
            ),
          }),
      ...(estimatedUsd === undefined ? {} : { estimatedUsd }),
    };
  }
}
