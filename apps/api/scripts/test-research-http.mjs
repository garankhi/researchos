import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { SessionGuard } from '../dist/common/guards/session.guard.js';
import { SESSION_COOKIE_NAME } from '../dist/common/auth/session-cookie.js';
import { ApiResponseInterceptor } from '../dist/common/interceptors/api-response.interceptor.js';
import { ResearchWorkspaceController } from '../dist/modules/assistant/research-workspace.controller.js';
import { ResearchLibrary } from '../dist/modules/assistant/research-library.js';
import { ResearchReviews } from '../dist/modules/assistant/research-reviews.js';
import { ResearchSelection } from '../dist/modules/assistant/research-selection.js';
import { researchLimits } from '../dist/modules/assistant/research.dto.js';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';

await test('workspaces require a session, pilot access and explicit boolean consent and stream unwrapped files', async (t) => {
  const owner = randomUUID(),
    session = randomUUID(),
    id = randomUUID(),
    run = randomUUID();
  let allowed = false,
    calls = 0;
  const transfers = [];
  const review = {
    createRun(actor, workspace, body) {
      assert.equal(actor, owner);
      assert.equal(workspace, id);
      assert.equal(body.consent, true);
      calls++;
      return { id: run };
    },
    async download(actor, workspace, target, format) {
      assert.deepEqual(
        [actor, workspace, target, format],
        [owner, id, run, 'md'],
      );
      return Buffer.from('# Research report');
    },
  };
  const module = await Test.createTestingModule({
    controllers: [ResearchWorkspaceController],
    providers: [
      { provide: ResearchLibrary, useValue: { list: () => [] } },
      { provide: ResearchReviews, useValue: review },
      {
        provide: ResearchSelection,
        useValue: {
          create(actor, body) {
            assert.equal(actor, owner);
            transfers.push(body);
            return { id };
          },
        },
      },
      { provide: AssistantProvider, useValue: { policy: () => ({ allowed }) } },
    ],
  }).compile();
  const app = module.createNestApplication({ logger: false });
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
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const root = (await app.getUrl()) + '/assistant/workspaces';
  const headers = {
    Cookie: SESSION_COOKIE_NAME + '=' + session,
    'Content-Type': 'application/json',
  };
  assert.equal((await fetch(root)).status, 401);
  assert.equal((await fetch(root, { headers })).status, 403);
  const selection = {
    requestId: randomUUID(),
    messageId: randomUUID(),
    indices: [2, 1, 3, 4],
    title: 'Test',
  };
  const transfer = (changes, auth = headers) =>
    fetch(root + '/from-selection', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ ...selection, ...changes }),
    });
  assert.equal(
    (await transfer({}, { 'Content-Type': 'application/json' })).status,
    401,
  );
  assert.equal((await transfer({})).status, 403);
  allowed = true;
  for (const changes of [
    { indices: [1] },
    { indices: [1, 1] },
    { indices: [0, 2] },
    { indices: [1, 2.5] },
    { indices: [1, '2'] },
    {
      indices: Array.from(
        { length: researchLimits.maxPapers + 1 },
        (_, i) => i + 1,
      ),
    },
    { title: '   ' },
    { title: 42 },
    { requestId: undefined },
    { messageId: 'invalid' },
    { outputIds: [randomUUID()] },
    { actor: owner },
  ])
    assert.equal((await transfer(changes)).status, 400);
  assert.equal(transfers.length, 0);
  const moved = await transfer({ title: ' Test ' });
  assert.equal(moved.status, 200);
  assert.match(moved.headers.get('cache-control'), /no-store/);
  assert.deepEqual((await moved.json()).data, { id });
  assert.equal(transfers.length, 1);
  assert.deepEqual({ ...transfers[0] }, selection);
  const body = {
    question: 'Review',
    consent: true,
    outputIds: [randomUUID(), randomUUID()],
    requestId: randomUUID(),
    locale: 'vi',
  };
  const create = (overrides) =>
    fetch(root + '/' + id + '/runs', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, ...overrides }),
    });
  for (const bad of [
    { consent: false },
    { consent: 'false' },
    { consent: 1 },
    { consent: undefined },
    { outputIds: [body.outputIds[0]] },
    { outputIds: [id, id] },
    { actor: owner },
    { question: '  ' },
    { locale: 'unknown' },
  ])
    assert.equal((await create(bad)).status, 400);
  assert.equal(calls, 0);
  const response = await create({});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.id, run);
  assert.equal(calls, 1);
  const path = root + '/' + id + '/runs/' + run + '/export/md';
  assert.equal((await fetch(path)).status, 401);
  const download = await fetch(path, { headers });
  assert.match(download.headers.get('cache-control'), /no-store/);
  assert.match(download.headers.get('content-type'), /text\/markdown/);
  assert.equal(await download.text(), '# Research report');
});
