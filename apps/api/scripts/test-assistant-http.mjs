// Run after building api. Real Nest pipeline and loopback HTTP, no external provider or database.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { SessionGuard } from '../dist/common/guards/session.guard.js';
import { SESSION_COOKIE_NAME } from '../dist/common/auth/session-cookie.js';
import { ApiResponseInterceptor } from '../dist/common/interceptors/api-response.interceptor.js';
import { HttpExceptionFilter } from '../dist/common/filters/http-exception.filter.js';
import { AssistantPdf } from '../dist/modules/assistant/assistant-pdf.js';
import { AssistantAnalytics } from '../dist/modules/assistant/assistant-analytics.js';
import { decodeReport } from '../dist/modules/assistant/analytics-report.js';

import { AssistantSearch } from '../dist/modules/assistant/assistant-search.js';
import { ResearchDiscovery } from '../dist/modules/assistant/research-discovery.js';
import {
  decodeSnapshot,
  fingerprint,
} from '../dist/modules/assistant/assistant-evidence.js';
import { GatewayFailure } from '../dist/modules/assistant/assistant-provider.js';
import { AssistantController } from '../dist/modules/assistant/assistant.controller.js';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { SystemLimitException } from '../dist/modules/assistant/assistant-reservations.js';
import { AssistantStore } from '../dist/modules/assistant/assistant-store.js';

await test('session, validation, envelopes, streaming and abort', async (t) => {
  const owner = randomUUID(),
    id = randomUUID(),
    session = randomUUID();
  const results = [];
  let total = 22;
  let mode = 'disabled';
  const config = {};
  let monthlyUsed = 0;
  const logs = [];
  let expectedScope = 'all';
  const service = {
    snapshot(actor, messageId) {
      assert.equal(actor, owner);
      const content = results.find((r) => r.messageId === messageId).content;
      return decodeReport(content) ?? decodeSnapshot(content);
    },
    list(actor) {
      assert.equal(actor, owner);
      return [{ id, title: 'sample' }];
    },
    usage(actor, monthlyLimit, systemLimit) {
      assert.equal(actor, owner);
      return {
        monthlyUsed,
        monthlyLimit,
        systemLimitReached: systemLimit === 0,
        estimatedUsd: monthlyUsed ? 0.25 : undefined,
      };
    },
    async start(actor, target, body, model, pdf, monthlyLimit, systemLimit) {
      if (systemLimit === 0) throw new SystemLimitException();
      if (monthlyLimit !== undefined && monthlyUsed >= monthlyLimit)
        throw new HttpException('limit', 429);
      assert.equal(actor, owner);
      assert.equal(target, id);
      return {
        messageId: randomUUID(),
        history: [{ role: 'user', content: body.content }],
      };
    },
    finish(actor, messageId, result) {
      assert.equal(actor, owner);
      results.push({ messageId, ...result });
    },
  };
  const module = await Test.createTestingModule({
    controllers: [AssistantController],
    providers: [
      { provide: ResearchDiscovery, useValue: {} },
      { provide: AssistantPdf, useValue: { passages: async () => [] } },
      {
        provide: AssistantAnalytics,
        useValue: {
          run(actor, plan) {
            assert.equal(actor, owner);
            assert.equal(plan.metric, 'papers');
            return { total, groupCount: 0, rows: [], sources: [] };
          },
        },
      },
      AssistantProvider,
      {
        provide: AssistantSearch,
        useValue: {
          sources(actor, plan) {
            assert.equal(actor, owner);
            assert.deepEqual(plan, {
              scope: expectedScope,
              q: 'solar',
            });
            return [{ id, kind: 'PROJECT', title: 'Solar pilot', excerpt: '' }];
          },
        },
      },
      { provide: AssistantStore, useValue: service },
      {
        provide: ConfigService,
        useValue: {
          get: (key) => (key === 'ASSISTANT_MODE' ? mode : config[key]),
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication();
  app.useLogger({
    log: (entry) => {
      if (entry?.event) logs.push(entry);
    },
    warn() {},
    error() {},
  });
  app.use(cookieParser());
  app.useGlobalGuards(
    new SessionGuard(
      {
        resolve: async (token) =>
          token === session ? { userId: owner, sessionId: session } : null,
        refresh: async () => {},
      },
      new Reflector(),
    ),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = (await app.getUrl()) + '/assistant/conversations';
  const headers = {
    Cookie: SESSION_COOKIE_NAME + '=' + session,
    'Content-Type': 'application/json',
  };
  const send = (body, signal) =>
    fetch(base + '/' + id + '/messages', {
      method: 'POST',
      headers,
      body: JSON.stringify({ requestId: randomUUID(), ...body }),
      signal,
    });
  assert.equal((await fetch(base)).status, 401);
  assert.deepEqual((await (await fetch(base, { headers })).json()).data, [
    { id, title: 'sample' },
  ]);
  assert.equal((await send({ content: 'Test' })).status, 503);
  mode = 'demo';
  const status = async () =>
    (
      await (
        await fetch((await app.getUrl()) + '/assistant/usage', { headers })
      ).json()
    ).data;
  config.ASSISTANT_PILOT_USERS = randomUUID();
  assert.equal((await status()).blockedReason, 'pilot');
  assert.equal((await send({ content: 'private pilot text' })).status, 403);
  config.ASSISTANT_PILOT_USERS = randomUUID() + ', ' + owner.toUpperCase();
  config.ASSISTANT_MONTHLY_TURNS = 'invalid';
  assert.equal((await status()).enabled, false);
  config.ASSISTANT_MONTHLY_TURNS = '2';
  assert.equal((await status()).enabled, true);
  monthlyUsed = 2;
  assert.equal((await status()).blockedReason, 'monthly_limit');
  assert.equal((await send({ content: 'private monthly text' })).status, 429);
  assert.equal((await send({ retryOf: randomUUID() })).status, 429);
  assert.equal(results.length, 0);
  assert.deepEqual(
    logs.map((entry) => entry.reason),
    ['pilot', 'monthly_limit', 'monthly_limit'],
  );
  delete config.ASSISTANT_MONTHLY_TURNS;
  config.ASSISTANT_SYSTEM_MONTHLY_TURNS = 'invalid';
  config.ASSISTANT_COST_ALERT_USD = '0.25';
  const blockedStatus = await status();
  assert.equal(blockedStatus.blockedReason, 'system_limit');
  assert.equal(blockedStatus.costAlertReached, true);
  assert.equal(blockedStatus.costAlertUsd, 0.25);
  assert.equal('systemLimitReached' in blockedStatus, false);
  assert.equal('systemLimit' in blockedStatus, false);
  assert.equal((await send({ content: 'limited' })).status, 429);
  assert.equal(logs.at(-1).reason, 'system_limit');
  delete config.ASSISTANT_SYSTEM_MONTHLY_TURNS;
  monthlyUsed = 0;
  assert.equal('costAlertReached' in (await status()), false);
  assert.equal((await status()).enabled, true);
  t.after(() => {
    assert.ok(
      logs.some(
        (entry) => entry.event === 'assistant.turn' && entry.durationMs >= 0,
      ),
    );
    for (const entry of logs) {
      assert.ok(
        Object.keys(entry).every((key) =>
          [
            'event',
            'status',
            'reason',
            'durationMs',
            'pdf',
            'inputTokens',
            'outputTokens',
          ].includes(key),
        ),
      );
      for (const value of [
        owner,
        session,
        id,
        'private pilot text',
        'Solar pilot',
      ])
        assert.ok(!JSON.stringify(entry).includes(value));
    }
  });
  for (const bad of [
    {},
    { content: '  ' },
    { content: 42 },
    { content: 'a', role: 'system' },
    { content: 'a', retryOf: randomUUID() },
    { content: 'a', requestId: 'bad' },
  ]) {
    assert.equal((await send(bad)).status, 400);
  }
  const response = await send({ content: 'Thử nghiệm' });
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const events = (await response.text())
    .trim()
    .split('\n\n')
    .map((frame) => JSON.parse(frame.slice(6)));
  assert.deepEqual(
    events.map((e) => e.type),
    ['start', 'delta', 'delta', 'delta', 'done'],
  );
  assert.equal(events.at(-1).messageId, results[0].messageId);
  assert.equal(
    results[0].content,
    events
      .slice(1, -1)
      .map((e) => e.text)
      .join(''),
  );
  assert.equal(results[0].status, 'complete');
  const abort = new AbortController();
  const interrupted = await send({ content: 'Stop' }, abort.signal);
  await interrupted.body.getReader().read();
  abort.abort();
  for (let i = 0; i < 50 && results.length < 2; i++) await wait(30);
  assert.equal(results[1]?.status, 'cancelled');
  const provider = module.get(AssistantProvider);
  provider.resolve = () => ({
    name: 'failed',
    async *stream() {
      yield { type: 'delta', text: 'partial' };
      throw new Error('diagnostic detail');
    },
  });
  const failed = await (await send({ content: 'test' })).text();
  assert.match(failed, /assistant_failed/);
  assert.doesNotMatch(failed, /diagnostic detail|"done"/);
  assert.equal(results[2].status, 'failed');
  assert.equal(results[2].content, 'partial');
  const search = await (await send({ content: '/search solar' })).text();
  const checkProgress = (stream) => {
    assert.match(stream, /"phase":"searching"/);
    assert.match(stream, /"resultCount":1/);
    assert.match(stream, /"type":"done"/);
    assert.doesNotMatch(
      stream,
      /solar|private pilot text|"queries"|"filters"|"reasoning"|"delta"/i,
    );
  };
  checkProgress(search);
  const url =
    (await app.getUrl()) +
    '/assistant/messages/' +
    results[3].messageId +
    '/evidence';
  assert.equal((await fetch(url)).status, 401);
  const refreshed = await fetch(url, { headers });
  assert.equal(refreshed.headers.get('cache-control'), 'private, no-store');
  assert.equal((await refreshed.json()).data.sources[0].title, 'Solar pilot');
  mode = 'gateway';
  let quotaCalls = 0;
  Object.defineProperty(provider, 'mode', { value: 'gateway' });
  provider.resolve = () => ({
    name: 'quota-fixture',
    async route() {
      quotaCalls++;
      throw new GatewayFailure('quota');
    },
  });
  const fallback = await (await send({ content: '/search solar' })).text();
  checkProgress(fallback);
  assert.equal(decodeSnapshot(results[4].content).notice, 'quota');
  const blocked = await (await send({ content: 'Hello' })).text();
  assert.match(blocked, /assistant_quota/);
  assert.equal(quotaCalls, 1);
  assert.equal(results[5].status, 'failed');
  expectedScope = 'project';
  provider.resolve = () => ({
    name: 'fixture',
    async route() {
      return {
        plan: { scope: 'project', q: 'solar' },
        inputTokens: 12,
        outputTokens: 4,
      };
    },
    async *stream(history, signal, synthesizing) {
      assert.equal(synthesizing, true);
      assert.doesNotMatch(JSON.stringify(history), new RegExp(id));
      yield { type: 'reasoning', text: 'private pilot text' };
      yield { type: 'delta', text: 'Solar pilot [1]' };
      yield {
        type: 'finish',
        complete: true,
        inputTokens: 24,
        outputTokens: 10,
      };
    },
  });
  const grounded = await (
    await send({ content: 'Find projects about solar' })
  ).text();
  assert.match(grounded, /"phase":"synthesizing"/);
  checkProgress(grounded);
  const proof = await fetch(
    url.replace(results[3].messageId, results[6].messageId),
    { headers },
  );
  assert.equal((await proof.json()).data.answer, 'Solar pilot [1]');
  assert.equal(results[6].inputTokens, 36);
  assert.equal(results[6].outputTokens, 14);
  const content = 'Có bao nhiêu bài báo?';
  provider.resolve = () => ({
    name: 'fixture',
    async route() {
      return {
        analytics: {
          metric: 'papers',
          groupBy: 'none',
          keyword: null,
          fromYear: null,
          toYear: null,
          minimum: 1,
          limit: 10,
          activeProject: false,
          groupName: null,
          authorName: null,
        },
      };
    },
  });
  const stats = await (await send({ content })).text();
  assert.match(stats, /"phase":"calculating"/);
  assert.match(stats, /"type":"done"/);
  assert.doesNotMatch(stats, /"total"|ResearchOS:analytics/);
  assert.doesNotMatch(results.at(-1).content, /total|sources/);
  const reportUrl = url.replace(results[3].messageId, results.at(-1).messageId);
  assert.equal((await fetch(reportUrl)).status, 401);
  for (total of [22, 0]) {
    const report = await fetch(reportUrl, { headers });
    assert.equal(report.headers.get('cache-control'), 'private, no-store');
    assert.equal((await report.json()).data.analytics.total, total);
  }
  let fallbackResolutions = 0;
  provider.resolveFallback = () => {
    fallbackResolutions++;
    return {
      name: 'backup',
      async route() {
        return { inputTokens: 4, outputTokens: 2 };
      },
      async *stream() {
        yield { type: 'reasoning', text: 'private pilot text' };
        yield { type: 'delta', text: 'backup answer' };
        yield {
          type: 'finish',
          complete: true,
          inputTokens: 9,
          outputTokens: 3,
        };
      },
    };
  };
  provider.resolve = () => ({
    name: 'exhausted',
    async route() {
      throw new GatewayFailure('quota');
    },
  });
  const switched = await (await send({ content: 'Hello again' })).text();
  assert.match(switched, /"type":"done"/);
  assert.match(switched, /"text":"backup answer"/);
  assert.doesNotMatch(switched, /private pilot text|"reasoning"/);
  assert.equal(results.at(-1).model, 'backup');
  assert.equal(results.at(-1).content, 'backup answer');
  assert.equal(results.at(-1).inputTokens, 13);
  assert.equal(results.at(-1).outputTokens, 5);
  assert.equal(fallbackResolutions, 1);
  const papers = [
    {
      id,
      kind: 'OUTPUT',
      title: 'Test article',
      revision: randomUUID(),
      excerpt: 'metadata',
    },
  ];
  const fileId = randomUUID();
  module.get(AssistantSearch).sources = async () => papers;
  const pdf = module.get(AssistantPdf);
  pdf.passages = async (actor) => {
    assert.equal(actor, owner);
    return [
      {
        ...papers[0],
        extraction: 'private',
        fileId,
        page: 7,
        chunk: 4,
        partial: false,
        ocr: true,
        text: 'The study used a randomized trial.',
      },
    ];
  };
  const start = service.start.bind(service);
  service.start = async (...args) => ({
    ...(await start(...args)),
    usePdf: true,
    previous: {
      plan: { scope: 'research', q: 'solar' },
      digest: fingerprint(papers),
    },
  });
  provider.resolve = () => ({
    name: 'fixture',
    route: async () => assert.fail('no routing for PDF'),
    async *stream(history, signal, mode) {
      assert.equal(mode, 'pdf');
      yield {
        type: 'delta',
        text: JSON.stringify({
          claims: [
            {
              text: 'Phân nhóm ngẫu nhiên.',
              evidence: [{ ref: 1, quote: 'a randomized trial' }],
            },
          ],
        }),
      };
      yield {
        type: 'finish',
        complete: true,
        inputTokens: 22,
        outputTokens: 12,
      };
    },
  });
  const analysis = await (
    await send({ content: '/pdf [1] Phương pháp?' })
  ).text();
  assert.match(analysis, /"type":"done"/);
  assert.match(analysis, /"phase":"reading"/);
  assert.match(analysis, /"phase":"verifying"/);
  assert.equal(fallbackResolutions, 1);
  assert.doesNotMatch(analysis, /randomized|ngẫu nhiên/);
  assert.doesNotMatch(results.at(-1).content, /randomized/);
  const paperUrl = url.replace(results[3].messageId, results.at(-1).messageId);
  assert.equal((await fetch(paperUrl)).status, 401);
  const read = async () =>
    (await (await fetch(paperUrl, { headers })).json()).data;
  const evidence = await read();
  assert.equal(evidence.pdf, true);
  assert.equal(evidence.answer, '- Phân nhóm ngẫu nhiên. [1]');
  assert.equal(evidence.sources[0].page, 7);
  assert.equal(evidence.sources[0].fileId, fileId);
  assert.doesNotMatch(JSON.stringify(evidence), /randomized|extraction|chunk/);
  pdf.passages = async () => [];
  assert.deepEqual(await read(), {
    pdf: true,
    answer: '',
    sources: [],
    notice: 'changed',
  });
  provider.resolve = () => ({
    name: 'busy-fixture',
    async route() {
      throw new GatewayFailure('busy');
    },
  });
  const busy = await (await send({ content: 'Hello' })).text();
  assert.match(busy, /assistant_busy/);
  assert.doesNotMatch(busy, /"done"/);
});
