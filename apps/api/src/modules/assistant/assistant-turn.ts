import { runAgentInvestigation } from './assistant-agent.js';
import { citationIssue, claimsToVerify } from './assistant-citations.js';
import { unsupportedClaims } from './assistant-verification.js';
import { unknownName, type AssistantAnalytics } from './assistant-analytics.js';
import { StepTracker } from './assistant-steps.js';
import { articleDois, type EvidenceNeed } from './assistant-requirements.js';
import { continuation } from './list-plan.js';
import { randomUUID } from 'node:crypto';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import { limits } from './assistant-limits.js';
import { answerLanguage } from './assistant-prompts.js';
import {
  GatewayFailure,
  type AssistantModel,
  type Turn,
} from './assistant-provider.js';
import {
  AssistantSearch,
  doiSearch,
  literalSearch,
  metadataPlan,
  SEARCH_PREFIX,
  type Plan,
} from './assistant-search.js';
import {
  EVIDENCE_PREFIX,
  fingerprint,
  modelSources,
  type Notice,
  type Snapshot,
  type Prior,
} from './assistant-evidence.js';
import type { AnalyticsPlan } from './analytics-plan.js';
import {
  encodeReport,
  missingSourcesReport,
  REPORT_PREFIX,
} from './analytics-report.js';
import type { AssistantPdf } from './assistant-pdf.js';
import { parsePdfRequest } from './pdf-request.js';
import { pdfTurn } from './pdf-evidence.js';
import type { AssistantStore } from './assistant-store.js';
import type { ResearchDiscovery } from './research-discovery.js';
import { researchGateway } from './research-model.js';
import { SearchTab } from '../discovery/dto/search-query.dto.js';
import { researchLimits } from './research.dto.js';

type Result = Parameters<AssistantStore['finish']>[2];
type Usage = Pick<Result, 'inputTokens' | 'outputTokens'>;

function addUsage(target: Result, step: Usage, first: boolean) {
  for (const key of ['inputTokens', 'outputTokens'] as const) {
    const prior = first ? 0 : target[key];
    const next = step[key];
    target[key] =
      prior === undefined || next === undefined ? undefined : prior + next;
  }
}

const changed = new Error('Evidence changed');

export async function runTurn({
  model,
  history,
  previous,
  previousQuestion,
  gap,
  noPdf = false,
  signal,
  actor,
  search,
  pdf,
  discovery,
  analytics: analyticsService,
  emit,
  result,
}: {
  model: AssistantModel;
  history: Turn[];
  previous?: Prior;
  previousQuestion?: string;
  gap?: boolean;
  noPdf?: boolean;
  signal: AbortSignal;
  actor: string;
  search: AssistantSearch;
  pdf?: AssistantPdf;
  discovery?: ResearchDiscovery;
  analytics?: AssistantAnalytics;
  emit: (event: object) => void;
  result: Result;
}) {
  const prompt = history.at(-1)!.content;
  const force = prompt.startsWith(SEARCH_PREFIX);
  const question = force ? prompt.slice(SEARCH_PREFIX.length) : prompt;
  let analytics: AnalyticsPlan | undefined;
  let unsupported = false;
  let routed: unknown;
  let investigate: string | undefined;
  let needs: EvidenceNeed[] | undefined;
  // Reading a paper needs an explicit decision for this question. Lookups that
  // skip or fail routing stay limited to metadata. The user's own control wins.
  let restrictToMetadata = true;
  let mustSearch = false;
  let everyItem = false;
  let count: object | undefined;
  let proposed: object | undefined;
  let paperTitles: readonly string[] | undefined;
  let more: number | undefined;
  let plan: Plan | undefined,
    notice: Notice | undefined,
    reuse = false;
  const reusable =
    previous?.plan.scope === 'agent' && !previous.plan.subPlans.length
      ? undefined
      : previous;
  const steps = new StepTracker(emit);
  const phase = (phase: string) => emit({ type: 'phase', phase });
  const request = parsePdfRequest(prompt);
  if (request) {
    if (!previous || !pdf) throw new GatewayFailure('invalid');
    const snapshot = await pdfTurn({
      actor,
      previous,
      request,
      noPdf,
      previousQuestion,
      model,
      pdf,
      search,
      signal,
      phase,
      steps,
      usage: (step) => addUsage(result, step, true),
    });
    signal.throwIfAborted();
    result.content = EVIDENCE_PREFIX + JSON.stringify(snapshot);
    result.status = 'complete';
    return;
  }
  const dois = articleDois(question);
  const exact = doiSearch(dois);
  if (dois.length && !exact) throw new GatewayFailure('invalid');
  const explicitDoi = force && exact;
  if (exact && (force || !model.route || normalizeArticleDoi(question))) {
    plan = exact;
    addUsage(result, { inputTokens: 0, outputTokens: 0 }, true);
  } else if (continuation(prompt)) {
    if (previous?.plan.scope !== 'list') throw new GatewayFailure('invalid');
    plan = previous.plan;
    more = 0;
    addUsage(result, { inputTokens: 0, outputTokens: 0 }, true);
  } else if (model.route) {
    const thinkStep = steps.start('thinking');
    try {
      const decision = await model.route(
        history,
        AbortSignal.any([signal, AbortSignal.timeout(limits.routeMs)]),
        force,
      );
      signal.throwIfAborted();
      addUsage(result, decision, true);
      restrictToMetadata = noPdf || decision.sourceMode !== 'standard';
      needs = decision.needs;
      // The router can request further investigation, but a title, report or
      // earlier search cannot stand in for an identifier from this question.
      if (exact && decision.investigate === undefined) {
        plan = exact;
      } else {
        analytics = decision.analytics;
        routed = decision.discovery;
        investigate = decision.investigate;
        paperTitles = decision.paperTitles;
        unsupported = !!decision.unsupported;
        plan = decision.plan;
        if (decision.list)
          plan = {
            scope: 'list',
            q: '',
            listing: { ...decision.list, offset: 0, seed: randomUUID() },
          };
        if (decision.alternatives) {
          plan = {
            scope: 'agent',
            q: '',
            room: limits.agentSources,
            subPlans: decision.alternatives.map((listing) => ({
              scope: 'list',
              q: '',
              listing: { ...listing, offset: 0, seed: randomUUID() },
            })),
          };
        }
        if (decision.more !== undefined) {
          if (previous?.plan.scope === 'list') {
            plan = previous.plan;
            more = decision.more;
          } else unsupported = true;
        }
        reuse = decision.reuse === true;
      }
      // No match for a lab or person often means that the name is something
      // else, such as a journal. Do not present that as zero.
      if (
        analytics &&
        model.language &&
        analyticsService &&
        // If this check fails, the report itself still shows the count.
        (await unknownName(analyticsService, actor, analytics).catch(
          () => false,
        ))
      ) {
        signal.throwIfAborted();
        analytics = undefined;
        investigate = question;
        restrictToMetadata = true;
        mustSearch = true;
      }
      // General chat has no sources, and paper discovery only shows cards.
      // Facts about an item need the agent, which reads and checks them.
      if (
        (decision.lookUp ||
          (!force && routed !== undefined && needs?.length)) &&
        model.language &&
        analyticsService
      ) {
        investigate = question;
        mustSearch = !!decision.lookUp;
        everyItem = !!decision.everyItem;
        count = decision.count;
        proposed = decision.proposed;
        routed = undefined;
      }
      // A single count cannot answer it, but the details of the items may.
      if (
        unsupported &&
        decision.unsupported &&
        model.language &&
        analyticsService
      ) {
        unsupported = false;
        investigate = question;
        restrictToMetadata = true;
        mustSearch = true;
      }
      if (reuse && !reusable) {
        if (model.language && analyticsService) {
          // A question that names its own subject can be mistaken for a
          // follow-up. The agent searches for that name, or gives this notice.
          investigate = question;
          reuse = false;
        } else {
          steps.finish(thinkStep, { note: 'no_previous_sources' });
          result.content = missingSourcesReport(question, steps.list());
          result.status = 'complete';
          return;
        }
      }
      if (
        investigate === undefined &&
        routed === undefined &&
        !analytics &&
        !unsupported &&
        !plan &&
        !reuse &&
        force
      )
        notice = 'invalid';
      steps.finish(thinkStep, {
        note: investigate
          ? 'investigate'
          : routed !== undefined
            ? 'discover'
            : analytics
              ? 'analytics'
              : unsupported
                ? 'unsupported'
                : decision.list || decision.alternatives
                  ? 'list'
                  : more !== undefined
                    ? 'more'
                    : reuse
                      ? 'reuse'
                      : plan
                        ? 'search'
                        : 'chat',
      });
    } catch (error) {
      signal.throwIfAborted();
      steps.fail(thinkStep);
      if (!force && error instanceof GatewayFailure && error.reason === 'busy')
        throw error;
      notice = error instanceof GatewayFailure ? error.notice : 'unavailable';
    }
  } else {
    notice = 'local';
    addUsage(result, { inputTokens: 0, outputTokens: 0 }, true);
  }
  if (analytics || unsupported) {
    signal.throwIfAborted();
    const stepId = steps.start(
      'analyzing',
      analytics
        ? { metric: analytics.metric, groupBy: analytics.groupBy }
        : { note: 'unsupported' },
    );
    steps.finish(stepId, undefined, unsupported ? 'skipped' : 'done');
    result.content = encodeReport({
      question,
      analytics: analytics ?? null,
      steps: steps.list(),
    });
    result.status = 'complete';
    return;
  }
  if (notice) {
    // An explicit search permits literal keyword lookup. Ordinary messages
    // require a routing decision, including questions about earlier sources.
    if (force) plan = exact ?? literalSearch(question);
    else if (notice !== 'local')
      throw new GatewayFailure(
        notice === 'quota'
          ? 'quota'
          : notice === 'invalid'
            ? 'invalid'
            : 'unavailable',
      );
  }
  if (investigate !== undefined && !notice) {
    if (!model.language || !analyticsService)
      throw new GatewayFailure('invalid');
    return runAgentInvestigation({
      model,
      history,
      question,
      goal: investigate,
      everyItem,
      gap,
      count,
      proposed,
      restrictToMetadata,
      needs,
      paperTitles,
      previous: reusable,
      force: force || mustSearch,
      signal,
      actor,
      search,
      discovery,
      analytics: analyticsService,
      pdf,
      steps,
      emit,
      onUsage: (step) => addUsage(result, step, false),
      result,
    });
  }
  if (reuse) {
    plan = previous?.plan;
    // A follow-up gets fresh source cards only, never the old analysis.
    if (plan?.scope === 'agent' && plan.analytics)
      plan = {
        scope: 'agent',
        q: plan.q,
        subPlans: plan.subPlans,
        room: plan.room,
      };
  }
  const rank = async () => {
    if (!discovery || !model.language) throw new GatewayFailure('invalid');
    const stepId = steps.start('discovering', { scope: 'papers' });
    const gateway = researchGateway(
      model.language,
      routed === undefined ? 3 : 2,
      async () => {
        signal.throwIfAborted();
      },
      (usage) => addUsage(result, usage, false),
    );
    const ranked = await discovery.ranked(actor, question, gateway, signal, {
      routed,
      history,
      metadataOnly: restrictToMetadata,
      list: plan?.scope === 'list' ? plan.listing : undefined,
    });
    signal.throwIfAborted();
    const semantic = ranked.plan.steps.some((line) =>
      /semantic|ngữ nghĩa/i.test(line),
    );
    steps.finish(stepId, {
      queries: ranked.plan.q
        ? ranked.plan.q
            .split(' · ')
            .map((q) => q.trim())
            .filter(Boolean)
        : undefined,
      semantic: semantic || undefined,
      resultCount: ranked.rows.length,
    });
    const saved: Snapshot = {
      plan: ranked.plan,
      digest: fingerprint(ranked.rows),
      answer: '',
      notice: ranked.rows.length ? undefined : 'empty',
      steps: steps.list(),
    };
    result.content = EVIDENCE_PREFIX + JSON.stringify(saved);
    result.status = 'complete';
  };
  if (routed !== undefined) return rank();
  if (!plan) {
    if (force) throw new GatewayFailure('invalid');
    for await (const event of model.stream(history, signal)) {
      signal.throwIfAborted();
      if (event.type === 'reasoning') continue;
      if (event.type === 'delta') {
        if (result.content.length + event.text.length > limits.chatChars) break;
        result.content += event.text;
        if (
          result.content.startsWith(EVIDENCE_PREFIX) ||
          result.content.startsWith(REPORT_PREFIX)
        )
          throw new GatewayFailure('invalid');
        emit(event);
      } else {
        addUsage(result, event, !model.route);
        if (event.complete && result.content.trim()) result.status = 'complete';
        break;
      }
    }
    return;
  }

  if (restrictToMetadata) plan = metadataPlan(plan);
  const searchStep = steps.start(
    plan.scope === 'list' ? 'listing' : 'searching',
    {
      scope: plan.scope === 'list' ? plan.listing.entity : plan.scope,
      queries: plan.q ? [plan.q] : undefined,
    },
  );
  // Revalidate the previous page before continuing. A changed page can
  // shift offsets and invalidate both numbering and source references.
  if (more !== undefined && plan.scope === 'list' && previous) {
    const current = await search.sources(actor, plan);
    signal.throwIfAborted();
    if (fingerprint(current) !== previous.digest) {
      steps.finish(searchStep, { note: 'sources_changed', resultCount: 0 });
      result.content =
        EVIDENCE_PREFIX +
        JSON.stringify({
          ...previous,
          notice: 'changed',
          answer: '',
          steps: steps.list(),
        });
      result.status = 'complete';
      return;
    }
    const page = plan.listing;
    plan = {
      ...plan,
      listing: {
        ...page,
        offset: page.offset + page.limit,
        limit: more || page.limit,
      },
    };
  }
  const rows = await search.sources(actor, plan);
  signal.throwIfAborted();
  steps.finish(searchStep, { resultCount: rows.length });
  if (dois.some((doi) => !rows.some((row) => row.doi === doi)))
    notice ??= 'empty';
  // An unavailable identifier must not be broadened into related papers.
  if (
    !rows.length &&
    !reuse &&
    (plan.scope === SearchTab.RESEARCH ||
      plan.scope === 'all' ||
      (plan.scope === 'list' && plan.listing.entity === 'papers')) &&
    normalizeArticleDoi(plan.scope === 'list' ? plan.listing.keyword : plan.q)
  )
    notice ??= 'empty';
  // Ranking returns cards only. A miss must not discard the need to read
  // an item or its details. Keep that task in the bounded agent below.
  const needsAnswer = !force && !!analyticsService && !!needs?.length;
  if (
    !rows.length &&
    !reuse &&
    !notice &&
    ((plan.scope === SearchTab.RESEARCH && !needsAnswer) ||
      (plan.scope === 'list' &&
        more === undefined &&
        plan.listing.entity === 'papers' &&
        plan.listing.keyword &&
        plan.listing.order !== 'random' &&
        plan.listing.limit <= researchLimits.maxPapers)) &&
    discovery &&
    model.language
  )
    return rank();
  // Retry keyword lookups with the original question and source boundaries.
  if (
    !rows.length &&
    !reuse &&
    !notice &&
    plan.scope !== 'list' &&
    plan.scope !== 'ranked' &&
    plan.scope !== 'agent' &&
    model.language &&
    analyticsService
  ) {
    return runAgentInvestigation({
      model,
      history,
      question,
      goal: question,
      previous,
      priorAttempt: { scope: plan.scope, q: plan.q },
      needs,
      restrictToMetadata,
      force,
      signal,
      actor,
      search,
      discovery,
      analytics: analyticsService,
      pdf,
      steps,
      emit,
      onUsage: (step) => addUsage(result, step, false),
      result,
    });
  }
  const digest = fingerprint(rows);
  let answer = '';
  if (reuse && previous?.digest !== digest) notice = 'changed';
  else if (!rows.length) notice ??= 'empty';
  else if (exact && !model.route && !force) notice ??= 'local';
  else if (!notice && !explicitDoi && (plan.scope !== 'list' || reuse)) {
    // Preserve the resolved rows and their order. A direct title lookup may
    // not contain the requested fields; fetch them before writing prose.
    if (!force && model.language && analyticsService && needs?.length)
      return runAgentInvestigation({
        model,
        history,
        question,
        goal: question.slice(0, 300),
        needs,
        restrictToMetadata,
        lookup: { plan, rows },
        force: false,
        signal,
        actor,
        search,
        discovery,
        analytics: analyticsService,
        pdf,
        steps,
        emit,
        result,
        onUsage: (step) => addUsage(result, step, false),
      });
    const synthStep = steps.start('synthesizing', { resultCount: rows.length });
    const sources = modelSources(rows);
    const payload = JSON.stringify({
      question,
      answerLanguage: answerLanguage(question),
      previousQuestions: reuse
        ? history
            .slice(0, -1)
            .filter((t) => t.role === 'user')
            .slice(-limits.followUpQuestions)
            .map((t) => t.content.slice(0, limits.followUpChars))
        : [],
      sources,
    });
    // Never stream an unchecked citation or a partial source-dependent answer to the client.
    let buffer = '';
    let complete = false;
    let escalates = false;
    try {
      const deadline = AbortSignal.any([
        signal,
        AbortSignal.timeout(limits.synthesisMs),
      ]);
      for await (const event of model.stream(
        [{ role: 'user', content: payload }],
        deadline,
        true,
      )) {
        signal.throwIfAborted();
        if (event.type === 'reasoning') continue;
        if (event.type === 'delta') {
          buffer += event.text;
          if (buffer.length > limits.answerChars) break;
        } else {
          addUsage(result, event, false);
          complete = event.complete;
          break;
        }
      }
      const evidence = { sources, details: new Map<number, object>() };
      const claims = claimsToVerify(buffer, evidence, false, question);
      // Access can change while the model is writing or verifying.
      const current = async () =>
        fingerprint(await search.sources(actor, plan)) === digest;
      const issue = citationIssue(buffer, evidence, dois, question);
      let supported = complete && !issue;
      if (supported && claims.length) {
        if (!(await current())) throw changed;
        const rejected = await unsupportedClaims(
          model,
          claims,
          deadline,
          question,
          (usage) => addUsage(result, usage, false),
        );
        if (!(await current())) throw changed;
        supported = !rejected.length;
      }
      // Only the agent can calculate, and only it rewrites a rejected answer or
      // drops the statement at fault. It starts from the rows already found.
      escalates = complete && !force && !supported;
      if (supported) answer = buffer.trim();
      if (!answer) {
        notice = 'invalid';
        steps.fail(synthStep, 'invalid_citations');
      } else {
        steps.finish(synthStep, { resultCount: rows.length });
      }
    } catch (error) {
      signal.throwIfAborted();
      steps.fail(synthStep);
      notice =
        error === changed
          ? 'changed'
          : error instanceof GatewayFailure
            ? error.notice
            : 'unavailable';
    }
    if (escalates && model.language && analyticsService) {
      signal.throwIfAborted();
      try {
        return await runAgentInvestigation({
          model,
          history,
          question,
          goal: question.slice(0, 300),
          restrictToMetadata,
          lookup: { plan, rows },
          force: false,
          signal,
          actor,
          search,
          discovery,
          analytics: analyticsService,
          pdf,
          steps,
          emit,
          result,
          onUsage: (step) => addUsage(result, step, false),
        });
      } catch (error) {
        signal.throwIfAborted();
        // The sources and the notice of the single answer still stand.
        if (!(error instanceof GatewayFailure)) throw error;
      }
    }
  }
  signal.throwIfAborted();
  const saved: Snapshot = {
    plan,
    digest: notice === 'changed' && previous ? previous.digest : digest,
    answer,
    notice,
    steps: steps.list(),
  };
  result.content = EVIDENCE_PREFIX + JSON.stringify(saved);
  result.status = 'complete';
}
