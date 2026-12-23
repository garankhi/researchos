// Isolate real Assistant services from the application bootstrap, ambient
// database settings, provider credentials and all external network calls.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaService } from '@researchos/database';
import cookieParser from 'cookie-parser';
import { SessionGuard } from '../dist/common/guards/session.guard.js';
import { SESSION_COOKIE_NAME } from '../dist/common/auth/session-cookie.js';
import { ApiResponseInterceptor } from '../dist/common/interceptors/api-response.interceptor.js';
import { HttpExceptionFilter } from '../dist/common/filters/http-exception.filter.js';
import { AssistantController } from '../dist/modules/assistant/assistant.controller.js';
import { AssistantStore } from '../dist/modules/assistant/assistant-store.js';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { AssistantPdf } from '../dist/modules/assistant/assistant-pdf.js';
import { AssistantList } from '../dist/modules/assistant/assistant-list.js';
import { AssistantSearch } from '../dist/modules/assistant/assistant-search.js';
import { AssistantAnalytics } from '../dist/modules/assistant/assistant-analytics.js';
import { ResearchReviews } from '../dist/modules/assistant/research-reviews.js';
import { ResearchLibrary } from '../dist/modules/assistant/research-library.js';
import { ResearchDiscovery } from '../dist/modules/assistant/research-discovery.js';
import { ResearchMeter } from '../dist/modules/assistant/research-model.js';
import { ResearchExport } from '../dist/modules/assistant/research-export.js';
import { ResearchSelection } from '../dist/modules/assistant/research-selection.js';
import { ResearchWorkspaceController } from '../dist/modules/assistant/research-workspace.controller.js';
import { Admission } from './assistant-admission.mjs';

const base = 'https://fixture.invalid/v1';
export const title = 'Synthetic sensor study';
export const delayMs = 120;
export const capacity = 4;

// Simulate only the wire response. Planning, limits, source selection,
// permission checks, ranking validation and evidence replay run in the API.
export function syntheticGateway() {
  const stats = { active: 0, peak: 0, calls: 0, quota: false };
  async function send(url, init) {
    assert.equal(url, base + '/responses');
    assert.equal(init.method, 'POST');
    const { model, tools } = JSON.parse(init.body);
    assert.equal(model, 'fixture');
    const name = tools.length === 1 ? tools[0].name : 'discoverPapers';
    assert.ok(
      ['discoverPapers', 'planResearch', 'rankResearch'].includes(name),
    );
    const args =
      name === 'rankResearch'
        ? { matches: [{ ref: 1, criterion: 1, evidence: 1 }] }
        : {
            language: 'en',
            queries: [],
            order: 'newest',
            limit: 1,
            filters: [],
          };
    stats.calls++;
    stats.peak = Math.max(stats.peak, ++stats.active);
    try {
      if (stats.quota)
        return Response.json(
          { error: { message: 'quota' } },
          { status: 429, headers: { 'Retry-After': '1' } },
        );
      await wait(delayMs, undefined, { signal: init.signal });
      return Response.json({
        id: 'resp_fixture',
        model,
        created_at: 1,
        status: 'completed',
        output: [
          {
            id: 'fc_fixture',
            type: 'function_call',
            call_id: 'call_fixture',
            status: 'completed',
            name,
            arguments: JSON.stringify(args),
          },
        ],
        usage: { input_tokens: 13, output_tokens: 5, total_tokens: 18 },
      });
    } finally {
      stats.active--;
    }
  }
  return { send, stats };
}

async function seed(client, count) {
  const sessions = new Map();
  for (let i = 0; i < count; i++) {
    const userId = randomUUID(),
      sessionId = randomUUID();
    await client.query(
      "INSERT INTO users(id,user_type,email,full_name,department_unit) VALUES ($1,'FACULTY',$2,'Fixture','Synthetic')",
      [userId, 'fixture' + i + '@example.invalid'],
    );
    sessions.set(sessionId, { userId, sessionId });
  }
  const { userId } = sessions.values().next().value;
  const paper = randomUUID(),
    revision = randomUUID();
  await client.query(
    "INSERT INTO research_outputs(id,owner_id,created_by,audience) VALUES ($1,$2,$2,'FPTU_COMMUNITY')",
    [paper, userId],
  );
  await client.query(
    "INSERT INTO output_revisions(id,output_id,revision_no,title,abstract,output_type,publication_year,publication_status,created_by) VALUES ($1,$2,1,$3,'Synthetic study','ARTICLE',2023,'PUBLISHED',$4)",
    [revision, paper, title, userId],
  );
  await client.query(
    'UPDATE output_revisions SET released_at=now(), released_by=$2 WHERE id=$1',
    [revision, userId],
  );
  await client.query(
    "UPDATE research_outputs SET current_release_id=$2,sharing_status='SHARED',first_shared_at=now() WHERE id=$1",
    [paper, revision],
  );
  return { sessions, paper };
}

export const queueLimits = {
  capacity,
  maxQueued: 2 * capacity,
  maxWaitMs: delayMs * 3,
};

// Scope this experiment to one disposable Nest module. Use the same opaque
// session identity as the fixture guard and never accept a caller-supplied actor.
function compareAdmissions(app, sessions, provider) {
  const context = new AsyncLocalStorage();
  app.use((req, _res, next) => {
    const actor = sessions.get(req.cookies[SESSION_COOKIE_NAME])?.userId;
    const kind = req.path.includes('/workspaces/') ? 'workspace' : 'chat';
    context.run({ actor, kind }, next);
  });
  const limiter = provider.capacity;
  const middleware = limiter.middleware.bind(limiter);
  let policy = new Admission('current', queueLimits);
  limiter.middleware = (model) => {
    const original = middleware(model);
    return {
      ...original,
      wrapGenerate: (args) =>
        policy.run(context.getStore(), args.params.abortSignal, () =>
          original.wrapGenerate(args),
        ),
      wrapStream: () => {
        throw Error('Unexpected streaming model in load fixture');
      },
    };
  };
  return {
    use(name) {
      assert.ok(policy.idle && limiter.active === 0);
      policy = new Admission(name, queueLimits);
    },
    snapshot() {
      assert.ok(policy.idle && limiter.active === 0);
      return policy.stats;
    },
  };
}

export async function withApi(
  client,
  db,
  count,
  run,
  { compare = false } = {},
) {
  const { sessions, paper } = await seed(client, count);
  const config = {
    ASSISTANT_MODE: 'gateway',
    ASSISTANT_MODEL: 'fixture',
    ASSISTANT_BASE_URL: base,
    ASSISTANT_API_KEY: randomUUID(),
    ASSISTANT_GATEWAY_MAX_INFLIGHT: String(capacity),
    ASSISTANT_MONTHLY_TURNS: '500',
    // Six 310-attempt sweeps plus per-policy warmup and recovery probes.
    ASSISTANT_SYSTEM_MONTHLY_TURNS: compare ? '2000' : '1000',
  };
  const module = await Test.createTestingModule({
    controllers: [AssistantController, ResearchWorkspaceController],
    providers: [
      AssistantStore,
      AssistantProvider,
      AssistantPdf,
      AssistantList,
      ResearchLibrary,
      ResearchReviews,
      ResearchMeter,
      ResearchDiscovery,
      { provide: PrismaService, useValue: db },
      { provide: ConfigService, useValue: { get: (key) => config[key] } },
      // This fixture only browses the newest papers. Do not spin up unrelated services.
      {
        provide: AssistantSearch,
        inject: [AssistantList],
        useFactory: (lists) =>
          new AssistantSearch(undefined, undefined, undefined, lists),
      },
      { provide: AssistantAnalytics, useValue: {} },
      { provide: ResearchExport, useValue: {} },
      { provide: ResearchSelection, useValue: {} },
    ],
  }).compile();
  const gateway = syntheticGateway();
  const app = module.createNestApplication({ logger: false });
  // HTTP 503 also covers invalid provider responses and other errors. An
  // overloaded tier only passes if every 503 is a genuine busy rejection.
  gateway.stats.workspaceBusy = 0;
  app.useLogger({
    log(entry) {
      if (
        entry?.event === 'assistant.workspace.stage' &&
        entry.status === 'busy'
      )
        gateway.stats.workspaceBusy++;
    },
    warn() {},
    error() {},
  });
  app.use(cookieParser());
  const admission = compare
    ? compareAdmissions(app, sessions, module.get(AssistantProvider))
    : undefined;
  app.useGlobalGuards(
    new SessionGuard(
      {
        resolve: async (token) => sessions.get(token) ?? null,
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
  const local = globalThis.fetch;
  globalThis.fetch = gateway.send;
  try {
    await app.listen(0, '127.0.0.1');
    const root = (await app.getUrl()) + '/assistant';
    const users = [];
    for (const { userId, sessionId } of sessions.values()) {
      const thread = await module
        .get(AssistantStore)
        .create(userId, 'Load test');
      const workspace = await module
        .get(ResearchLibrary)
        .create(userId, 'Load test');
      users.push({
        chat: '/conversations/' + thread.id + '/messages',
        workspace: '/workspaces/' + workspace.id + '/discover',
        request: (path, body) =>
          local(root + path, {
            redirect: 'error',
            signal: AbortSignal.timeout(15000),
            method: body ? 'POST' : 'GET',
            headers: {
              Cookie: SESSION_COOKIE_NAME + '=' + sessionId,
              'Content-Type': 'application/json',
            },
            body: body ? JSON.stringify(body) : undefined,
          }),
      });
    }
    return await run({ users, paper, stats: gateway.stats, admission });
  } finally {
    globalThis.fetch = local;
    await app.close();
  }
}
