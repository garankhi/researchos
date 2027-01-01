import { unexplained } from './ranked-papers.js';
import { AssistantPlanning } from './assistant-planning.js';
import { limits } from './assistant-limits.js';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiTooManyRequestsResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { AssistantSearch } from './assistant-search.js';
import { runTurn } from './assistant-turn.js';
import { ResearchDiscovery } from './research-discovery.js';
import { researchLimits } from './research.dto.js';
import { AssistantProvider, GatewayFailure } from './assistant-provider.js';
import { SystemLimitException } from './assistant-reservations.js';
import {
  decodeSnapshot,
  displaySources,
  verifiedPdfPassages,
  viewEvidence,
} from './assistant-evidence.js';
import { verifyDetails } from './assistant-details.js';
import { AssistantPdf, type PdfPassage } from './assistant-pdf.js';
import { pdfEvidence } from './pdf-evidence.js';
import { AssistantAnalytics } from './assistant-analytics.js';
import { replayAnalytics, reportEvidence } from './analytics-report.js';
import { AssistantStore } from './assistant-store.js';
import {
  AssistantConversationDto,
  AssistantEvidenceDto,
  AssistantIdDto,
  AssistantMessageDto,
  AssistantSourceDto,
  AssistantUsageDto,
  CreateAssistantConversationDto,
  SendAssistantMessageDto,
  UpdateAssistantConversationDto,
} from './assistant.dto.js';

@ApiTags('assistant')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Session required.' })
@ApiBadRequestResponse({ description: 'Invalid input.' })
@Controller('assistant')
export class AssistantController {
  private readonly logger = new Logger(AssistantController.name);
  private readonly planning = new AssistantPlanning();
  constructor(
    private readonly pdf: AssistantPdf,
    private readonly analytics: AssistantAnalytics,
    private readonly store: AssistantStore,
    private readonly provider: AssistantProvider,
    private readonly search: AssistantSearch,
    private readonly discovery: ResearchDiscovery,
  ) {}

  @Get('conversations')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'List my conversations including archived conversations',
  })
  @ApiOkResponse({
    description: 'My conversations, most recent first.',
    type: [AssistantConversationDto],
  })
  list(@CurrentUserId() actor: string) {
    return this.store.list(actor);
  }

  @Post('conversations')
  @ApiOperation({ summary: 'Create a private conversation' })
  @ApiCreatedResponse({
    description: 'New conversation.',
    type: AssistantConversationDto,
  })
  create(
    @CurrentUserId() actor: string,
    @Body() body: CreateAssistantConversationDto,
  ) {
    return this.store.create(actor, body.title);
  }

  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Identifier of a conversation owned by the caller.',
  })
  @Patch('conversations/:id')
  @ApiOperation({ summary: 'Rename, archive or restore a conversation' })
  @ApiOkResponse({
    description: 'Updated conversation.',
    type: AssistantConversationDto,
  })
  @ApiConflictResponse({ description: 'A reply is running.' })
  @ApiNotFoundResponse({ description: 'Conversation unavailable.' })
  update(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAssistantConversationDto,
  ) {
    if (body.title === undefined && body.archived === undefined)
      throw new BadRequestException();
    return this.store.update(actor, id, body);
  }

  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Identifier of a conversation owned by the caller.',
  })
  @Delete('conversations/:id')
  @ApiOperation({ summary: 'Delete a conversation and its messages' })
  @ApiOkResponse({
    description: 'Deleted conversation ID.',
    type: AssistantIdDto,
  })
  @ApiConflictResponse({ description: 'A reply is running.' })
  @ApiNotFoundResponse({ description: 'Conversation unavailable.' })
  async remove(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.store.remove(actor, id);
    this.planning.clear(actor, id);
    return result;
  }

  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Identifier of a conversation owned by the caller.',
  })
  @Get('conversations/:id/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Read the messages in chronological order' })
  @ApiOkResponse({
    description: 'Messages in insertion order.',
    type: [AssistantMessageDto],
  })
  @ApiNotFoundResponse({ description: 'Conversation unavailable.' })
  messages(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.store.messages(actor, id);
  }

  @Get('messages/:messageId/sources')
  @ApiParam({
    name: 'messageId',
    format: 'uuid',
    description:
      'Completed search reply in a conversation owned by the caller.',
  })
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Refresh visible ResearchOS sources for a search reply',
  })
  @ApiOkResponse({
    description: 'Current matches, restricted to visible metadata.',
    type: [AssistantSourceDto],
  })
  @ApiNotFoundResponse({ description: 'Search reply unavailable.' })
  async sources(
    @CurrentUserId() actor: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return displaySources(
      await this.search.sources(
        actor,
        await this.store.searchPlan(actor, messageId),
      ),
    );
  }

  @Get('messages/:messageId/evidence')
  @ApiParam({
    name: 'messageId',
    format: 'uuid',
    description: 'Completed grounded reply owned by the caller.',
  })
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Recheck visibility and return a grounded answer with its ordered citations',
  })
  @ApiOkResponse({
    description:
      'Answer and matching current sources, or a reason it was withheld.',
    type: AssistantEvidenceDto,
  })
  @ApiNotFoundResponse({ description: 'Reply unavailable.' })
  async evidence(
    @CurrentUserId() actor: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    const snapshot = await this.store.snapshot(actor, messageId);
    if ('analytics' in snapshot)
      return reportEvidence(snapshot, (plan) =>
        this.analytics.run(actor, plan),
      );
    if (snapshot.pdf)
      return pdfEvidence(snapshot, actor, this.search, this.pdf);
    const rows = await this.search.sources(actor, snapshot.plan);
    const evidence = viewEvidence(snapshot, rows);
    if (evidence.notice === 'changed') return evidence;
    if (
      snapshot.agentDetails &&
      !(await verifyDetails(
        { actor, search: this.search, pdf: this.pdf },
        snapshot.agentDetails,
        rows,
      ))
    )
      return { answer: '', sources: [], notice: 'changed' };
    // Metadata can remain visible after PDF access is revoked. Verify every
    // passage before any plan-specific response can include the saved answer.
    let required: PdfPassage[] | undefined;
    if (snapshot.agentPdf) {
      required = await verifiedPdfPassages(
        actor,
        snapshot.agentPdf,
        rows,
        this.pdf,
      );
      if (!required) return { answer: '', sources: [], notice: 'changed' };
    }
    if (snapshot.plan.scope === 'ranked' && !unexplained(snapshot.plan)) {
      const discovery = await this.discovery.present(
        actor,
        snapshot.plan,
        rows,
      );
      if (!discovery) return { answer: '', sources: [], notice: 'changed' };
      evidence.discovery = discovery;
    } else if (snapshot.plan.scope === 'agent') {
      if (snapshot.plan.analytics) {
        const plan = snapshot.plan.analytics;
        const checked =
          snapshot.analyticsChecks &&
          (await replayAnalytics(snapshot.analyticsChecks, (query) =>
            this.analytics.run(actor, query),
          ));
        if (!checked) return { answer: '', sources: [], notice: 'changed' };
        const { sources: _, ...result } = checked;
        evidence.analytics = {
          ...plan,
          ...result,
          keyword: plan.keyword ?? undefined,
          authorName: plan.authorName ?? undefined,
          groupName: plan.groupName ?? undefined,
          fromYear: plan.fromYear ?? undefined,
          toYear: plan.toYear ?? undefined,
        };
      }
      if (
        snapshot.plan.subPlans.length === 1 &&
        snapshot.plan.subPlans[0].scope === 'ranked' &&
        !unexplained(snapshot.plan.subPlans[0])
      ) {
        const discovery = await this.discovery.present(
          actor,
          snapshot.plan.subPlans[0],
          rows,
        );
        if (discovery) evidence.discovery = discovery;
      }
    }
    const discovery = evidence.discovery;
    if (discovery) {
      evidence.sources.forEach((source, index) => {
        source.pdfAvailable = discovery.candidates[index]?.paper.pdfAvailable;
      });
    }
    const outputs = evidence.sources.filter((s) => s.kind === 'OUTPUT');
    if (outputs.length && (!discovery || required)) {
      const available = await this.pdf.available(actor, rows, required);
      for (const source of outputs) {
        const current = available.has(source.id);
        if (discovery && source.pdfAvailable !== current)
          return { answer: '', sources: [], notice: 'changed' };
        source.pdfAvailable = current;
      }
    }
    const expected = snapshot.agentAvailability;
    if (expected) {
      if (
        outputs.length !== expected.length ||
        outputs.some((row, index) => row.pdfAvailable !== expected[index])
      )
        return { answer: '', sources: [], notice: 'changed' };
    }
    // Presentation can observe a revocation that happened after passage replay.
    if (
      snapshot.agentPdf?.indices.some(
        (ref) => !evidence.sources[ref - 1]?.pdfAvailable,
      )
    )
      return { answer: '', sources: [], notice: 'changed' };
    return evidence;
  }

  @Get('usage')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Read my current UTC month token totals and assistant availability',
  })
  @ApiOkResponse({
    description: 'Monthly usage and current availability.',
    type: AssistantUsageDto,
  })
  async usage(@CurrentUserId() actor: string) {
    const mode = this.provider.mode;
    const { allowed, monthlyLimit, systemLimit, costAlertUsd } =
      this.provider.policy(actor);
    const { systemLimitReached, ...totals } = await this.store.usage(
      actor,
      monthlyLimit,
      allowed ? systemLimit : undefined,
    );
    const blockedReason = !allowed
      ? 'pilot'
      : monthlyLimit !== undefined && (totals.monthlyUsed ?? 0) >= monthlyLimit
        ? 'monthly_limit'
        : systemLimitReached
          ? 'system_limit'
          : undefined;
    return {
      ...totals,
      costAlertUsd,
      costAlertReached:
        costAlertUsd !== undefined && totals.estimatedUsd !== undefined
          ? totals.estimatedUsd >= costAlertUsd
          : undefined,
      gatewayRetryAfterSeconds: allowed
        ? this.provider.gatewayRetryAfterSeconds
        : undefined,
      blockedReason,
      pdfWorks: limits.pdfWorks,
      reviewWorks:
        mode === 'gateway' && allowed ? researchLimits.maxPapers : undefined,
      mode,
      enabled: mode !== 'disabled' && !blockedReason,
    };
  }

  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Identifier of a conversation owned by the caller.',
  })
  @Post('conversations/:id/messages')
  @HttpCode(200)
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @ApiOperation({
    summary: 'Send a prompt or retry the last incomplete answer',
    description:
      'POST with exactly one of content and retryOf. SSE frames contain start, phase, step, delta, done or error. A busy gateway emits assistant_busy. Quota exhaustion emits assistant_quota. Disconnect to stop.',
  })
  @ApiOkResponse({
    description: 'Stream of JSON events, ending in done or error.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiNotFoundResponse({ description: 'Conversation unavailable.' })
  @ApiConflictResponse({
    description:
      'Duplicate request, active stream, archived conversation or stale retry.',
  })
  @ApiServiceUnavailableResponse({ description: 'Assistant disabled.' })
  @ApiForbiddenResponse({ description: 'User outside the assistant pilot.' })
  @ApiTooManyRequestsResponse({
    description:
      'User or system monthly turn limit, or request rate limit reached.',
  })
  async send(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SendAssistantMessageDto,
    @Res() res: Response,
  ) {
    if ((body.content === undefined) === (body.retryOf === undefined))
      throw new BadRequestException();
    const { allowed, monthlyLimit, systemLimit } = this.provider.policy(actor);
    if (!allowed) {
      this.logger.log({ event: 'assistant.blocked', reason: 'pilot' });
      throw new ForbiddenException();
    }
    const started = performance.now();
    const locale = res.req?.acceptsLanguages?.('en', 'vi') || 'en';
    const primary = this.provider.resolve(false, locale);
    const pdf = this.provider.resolve(true, locale);
    const {
      messageId,
      history,
      previous,
      previousQuestion,
      gap,
      usePdf,
      noPdf,
    } = await this.store
      .start(actor, id, body, primary.name, pdf.name, monthlyLimit, systemLimit)
      .catch((error: unknown) => {
        if (
          error instanceof HttpException &&
          error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
        )
          this.logger.log({
            event: 'assistant.blocked',
            reason:
              error instanceof SystemLimitException
                ? 'system_limit'
                : 'monthly_limit',
          });
        throw error;
      });
    const model = this.planning.wrap(
      actor,
      id,
      usePdf ? pdf : primary,
      usePdf ? undefined : this.provider.resolveFallback(),
    );
    const disconnect = new AbortController();
    const stop = () => disconnect.abort();
    res.once('close', stop);
    if (res.destroyed) stop();
    const timeout = AbortSignal.timeout(limits.turnMs);
    const signal = AbortSignal.any([timeout, disconnect.signal]);
    const emit = (frame: object) => {
      if (!res.destroyed) res.write('data: ' + JSON.stringify(frame) + '\n\n');
    };
    const result: Parameters<AssistantStore['finish']>[2] = {
      content: '',
      status: 'failed',
    };
    let failure: GatewayFailure['reason'] | undefined;
    try {
      res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
      signal.throwIfAborted();
      emit({ type: 'start', messageId });
      await runTurn({
        model,
        history,
        previous,
        previousQuestion,
        gap,
        noPdf,
        signal,
        actor,
        search: this.search,
        discovery: this.discovery,
        analytics: this.analytics,
        pdf: this.pdf,
        emit,
        result,
      });
    } catch (error) {
      if (error instanceof GatewayFailure) failure = error.reason;
      // Never expose upstream request bodies or provider diagnostics.
      result.status = 'failed';
    } finally {
      res.off('close', stop);
      if (disconnect.signal.aborted) result.status = 'cancelled';
      if (!usePdf && model.name !== primary.name) result.model = model.name;
      let saved = false;
      try {
        await this.store.finish(actor, messageId, result);
        saved = true;
        emit(
          result.status === 'complete'
            ? { type: 'done', messageId }
            : {
                type: 'error',
                code:
                  failure === 'quota'
                    ? 'assistant_quota'
                    : failure === 'busy'
                      ? 'assistant_busy'
                      : timeout.aborted
                        ? 'assistant_timeout'
                        : failure === 'unavailable'
                          ? 'assistant_unavailable'
                          : 'assistant_failed',
              },
        );
      } catch {
        // No success acknowledgement until the final text is durable.
        emit({ type: 'error', code: 'assistant_interrupted' });
      } finally {
        if (!res.destroyed) res.end();
        this.logger.log({
          event: 'assistant.turn',
          status: saved ? result.status : 'interrupted',
          reason:
            failure ??
            (timeout.aborted
              ? 'timeout'
              : decodeSnapshot(result.content)?.notice),
          durationMs: Math.round(performance.now() - started),
          pdf: !!usePdf,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        });
      }
    }
  }
}
