import 'reflect-metadata';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  ARTICLE_FULL_TEXT_EXTRACTORS,
  BackgroundJobsService,
  enqueueArticleFullText,
  PrismaModule,
  PrismaService,
} from '@researchos/database';
import {
  ARTICLE_FULL_TEXT_QUEUE,
  ARTICLE_FULL_TEXT_V2_QUEUE,
  ARTICLE_PDF_METADATA_QUEUE,
  BACKGROUND_QUEUE,
  DEAD_LETTER_QUEUE,
  NOTIFICATION_QUEUE,
  RESEARCH_UPDATES_QUEUE,
  SYSTEM_QUEUE,
  TOPIC_SUGGESTION_QUEUE,
  articleFullTextScope,
  createQueueOptions,
} from '@researchos/queue';
import { createS3Storage, type StorageAdapter } from '@researchos/storage';
import { Queue } from 'bullmq';
import cookieParser from 'cookie-parser';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { createHttpTestClient } from '../http-test-client.js';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);
const migrations = new URL(
  '../../../../packages/database/prisma/migrations/',
  import.meta.url,
);
type Actor = 'owner' | 'admin';

export async function listen(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture needs a TCP port');
  return {
    url: 'http://127.0.0.1:' + address.port,
    async stop() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

export function articleOcrFixture() {
  const prefix = 'article_ocr_' + randomUUID().replaceAll('-', '');
  const owner = randomUUID();
  const originalDb = process.env.DATABASE_URL;
  const originalPrefix = process.env.QUEUE_PREFIX;
  const adminSocket = new Socket();
  const dbSocket = new Socket();
  const http = createHttpTestClient();
  const cookies = new Map<Actor, string>();
  const keys = new Set<string>();
  const workers = new Set<() => Promise<void>>();
  const queues = new Map<string, Queue>();
  let created = false;
  let admin: InstanceType<typeof Client>;
  let db: InstanceType<typeof Client>;
  let app: INestApplication;
  let storage: ReturnType<typeof createS3Storage>;

  function options() {
    return createQueueOptions(process.env.REDIS_URL!, prefix);
  }

  function queue(name: string) {
    let current = queues.get(name);
    if (!current) {
      current = new Queue(name, options());
      queues.set(name, current);
    }
    return current;
  }

  beforeAll(async () => {
    const endpoint = new URL(process.env.S3_ENDPOINT!);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) {
      throw new Error(
        'SeaweedFS integration tests need a loopback S3 endpoint',
      );
    }
    const source = new URL(originalDb!);
    source.pathname = '/postgres';
    source.searchParams.delete('schema');
    const databaseUrl = new URL(source);
    databaseUrl.pathname = '/' + prefix;
    admin = new Client({ connectionString: source.href, stream: adminSocket });
    db = new Client({ connectionString: databaseUrl.href, stream: dbSocket });
    await admin.connect();
    await admin.query('CREATE DATABASE "' + prefix + '"');
    created = true;
    await db.connect();
    const entries = await readdir(migrations, { withFileTypes: true });
    for (const name of entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()) {
      await db.query(
        await readFile(new URL(name + '/migration.sql', migrations), 'utf8'),
      );
    }
    for (const [actor, id] of [
      ['owner', owner],
      ['admin', randomUUID()],
    ] as const) {
      await db.query(
        "INSERT INTO users (id, user_type, email, full_name, department_unit) VALUES ($1, $2, $3, $4, 'Integration')",
        [
          id,
          actor === 'admin' ? 'STAFF' : 'FACULTY',
          actor + '@ocr.test.invalid',
          actor,
        ],
      );
      await db.query(
        "INSERT INTO local_credentials (user_id, password_hash, must_change_password) VALUES ($1, 'TEST_ONLY_NOT_A_LOGIN_HASH', false)",
        [id],
      );
      const token = randomUUID();
      await db.query(
        `INSERT INTO user_sessions (user_id, auth_method, session_token_hash, authenticated_at, expires_at, idle_expires_at)
         VALUES ($1, 'LOCAL', $2, now(), now() + interval '1 day', now() + interval '1 hour')`,
        [id, createHash('sha256').update(token).digest('hex')],
      );
      cookies.set(actor, 'researchos_session=' + token);
      if (actor === 'admin') {
        await db.query(
          "INSERT INTO user_role_assignments (user_id, role, grant_source) VALUES ($1, 'ADMIN', 'SYSTEM')",
          [id],
        );
      }
    }

    process.env.DATABASE_URL = databaseUrl.href;
    process.env.QUEUE_PREFIX = prefix;
    storage = createS3Storage();
    const { JobsModule } =
      await import('../../dist/modules/jobs/jobs.module.js');
    const { TaxonomyModule } =
      await import('../../dist/modules/taxonomy/taxonomy.module.js');
    const { IdentityModule } =
      await import('../../dist/modules/identity/identity.module.js');
    const { OutputsModule } =
      await import('../../dist/modules/outputs/outputs.module.js');
    const { FileAccessModule } =
      await import('../../dist/modules/file-access/file-access.module.js');
    const { StorageModule } =
      await import('../../dist/modules/storage/storage.module.js');
    const { OpenAlexModule } =
      await import('../../dist/modules/openalex/openalex.module.js');
    const { HttpExceptionFilter } =
      await import('../../dist/common/filters/http-exception.filter.js');
    const { ApiResponseInterceptor } =
      await import('../../dist/common/interceptors/api-response.interceptor.js');
    const fixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 1_000 },
        ]),
        PrismaModule,
        IdentityModule,
        JobsModule,
        TaxonomyModule,
        OutputsModule,
        FileAccessModule,
        StorageModule,
        OpenAlexModule,
      ],
    }).compile();
    app = fixture.createNestApplication({ logger: false });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(async () => {
    await queue(ARTICLE_PDF_METADATA_QUEUE).pause();
  });

  afterEach(async () => {
    await Promise.all([...workers].map((stop) => stop()));
    // This database and Redis prefix belong solely to this suite.
    await db.query('TRUNCATE output_files, background_jobs CASCADE');
    await Promise.all([...keys].map((key) => storage.deleteObject(key)));
    keys.clear();
    for (const name of [
      ARTICLE_FULL_TEXT_QUEUE,
      ARTICLE_FULL_TEXT_V2_QUEUE,
      ARTICLE_PDF_METADATA_QUEUE,
      BACKGROUND_QUEUE,
      DEAD_LETTER_QUEUE,
      NOTIFICATION_QUEUE,
      'opportunity-expiry',
      RESEARCH_UPDATES_QUEUE,
      SYSTEM_QUEUE,
      TOPIC_SUGGESTION_QUEUE,
    ]) {
      await queue(name).obliterate({ force: true });
    }
  });

  afterAll(async () => {
    http.close();
    try {
      await app?.close();
      await Promise.all([...queues.values()].map((q) => q.close()));
      const closed = db?.end();
      dbSocket.destroy();
      await closed;
      if (created)
        await admin.query('DROP DATABASE "' + prefix + '" WITH (FORCE)');
    } finally {
      const closed = admin?.end();
      adminSocket.destroy();
      if (originalDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalDb;
      if (originalPrefix === undefined) delete process.env.QUEUE_PREFIX;
      else process.env.QUEUE_PREFIX = originalPrefix;
      await closed;
    }
  });

  function request(actor?: Actor) {
    const client = http.request(app.getHttpServer());
    const authenticate = <T extends ReturnType<typeof client.post>>(req: T) =>
      actor ? req.set('Cookie', cookies.get(actor)!) : req;
    return {
      post: (path: string) => authenticate(client.post(path)),
      get: (path: string) => authenticate(client.get(path)),
      delete: (path: string) => authenticate(client.delete(path)),
    };
  }

  async function article(bytes: Buffer<ArrayBuffer>) {
    const uploads = '/outputs/creation-uploads';
    const upload = await request('owner')
      .post(uploads)
      .send({
        fileName: 'article.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })
      .expect(201);
    const { uploadId, uploadUrl, headers } = upload.body.data;
    const {
      rows: [{ storage_key: key }],
    } = await db.query(
      'SELECT storage_key FROM article_creation_uploads WHERE id = $1',
      [uploadId],
    );
    keys.add(key);
    const put = await fetch(uploadUrl, { method: 'PUT', headers, body: bytes });
    expect(put.ok ? '' : `${put.status} ${await put.text()}`).toBe('');
    await request('owner')
      .post(uploads + '/' + uploadId + '/confirm')
      .expect(200);
    const result = await request('owner')
      .post('/outputs')
      .set('Idempotency-Key', randomUUID())
      .send({
        title: 'OCR integration Article',
        publicationDate: '2026',
        authors: [{ displayName: 'Owner' }],
        uploadId,
        fileVisibility: 'PRIVATE',
      })
      .expect(201);
    const {
      rows: [{ consumed_file_id: fileId }],
    } = await db.query(
      'SELECT consumed_file_id FROM article_creation_uploads WHERE id = $1',
      [uploadId],
    );
    const outputId: string = result.body.data.outputId;
    return {
      fileId: fileId as string,
      key: key as string,
      uploadId: uploadId as string,
      path: '/outputs/' + outputId + '/article-pdf/' + fileId,
    };
  }

  async function seed(
    queueName:
      typeof ARTICLE_FULL_TEXT_QUEUE | typeof ARTICLE_FULL_TEXT_V2_QUEUE,
    extractor: (typeof ARTICLE_FULL_TEXT_EXTRACTORS)['v1' | 'v2'],
    fileIds: string[],
  ) {
    const prisma = app.get(PrismaService);
    const jobs = app.get(BackgroundJobsService);
    await prisma.$transaction(async (tx) => {
      for (const id of fileIds) {
        await enqueueArticleFullText(
          tx,
          jobs,
          { id, uploadedBy: owner },
          articleFullTextScope(prefix, queueName),
          extractor,
        );
      }
    });
  }

  const seedV1 = (...fileIds: string[]) =>
    seed(ARTICLE_FULL_TEXT_QUEUE, ARTICLE_FULL_TEXT_EXTRACTORS.v1, fileIds);
  const seedV2 = (...fileIds: string[]) =>
    seed(ARTICLE_FULL_TEXT_V2_QUEUE, ARTICLE_FULL_TEXT_EXTRACTORS.v2, fileIds);

  function config(overrides: NodeJS.ProcessEnv) {
    return new ConfigService({
      ...process.env,
      ARTICLE_FULL_TEXT_OCR_URL: '',
      ARTICLE_FULL_TEXT_BACKFILL_WINDOW: '0',
      ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '0',
      DIGEST_SMTP_ENABLED: 'false',
      ...overrides,
    });
  }

  async function sweep(overrides: NodeJS.ProcessEnv, replicas = 1) {
    const { ArticleFullTextSweepService } =
      await import('../../../worker/dist/modules/jobs/article-full-text-sweep.service.js');
    // Run a single scheduled pass per instance to control backoff and races without sleeping.
    await Promise.all(
      Array.from({ length: replicas }, () => {
        const service = new ArticleFullTextSweepService(
          app.get(PrismaService),
          app.get(BackgroundJobsService),
          config(overrides),
        );
        return service['sweep']();
      }),
    );
  }

  async function dispatcher(overrides: NodeJS.ProcessEnv = {}) {
    const { OutboxService } =
      await import('../../../worker/dist/modules/jobs/outbox.service.js');
    const { TopicEmbeddingModel } =
      await import('../../../worker/dist/modules/jobs/topic-embedding-model.js');
    const settings = config(overrides);
    return new OutboxService(
      app.get(PrismaService),
      settings,
      new TopicEmbeddingModel(settings),
    );
  }

  async function worker(overrides: NodeJS.ProcessEnv) {
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('../../../worker/dist/main.js', import.meta.url))],
      {
        env: {
          ...process.env,
          DIGEST_SMTP_ENABLED: 'false',
          ARTICLE_PDF_GROBID_URL: '',
          OLLAMA_EMBEDDING_DIGEST: '',
          ARTICLE_FULL_TEXT_OCR_URL: '',
          ARTICLE_FULL_TEXT_BACKFILL_WINDOW: '0',
          ARTICLE_FULL_TEXT_OCR_BACKFILL_WINDOW: '0',
          ARTICLE_FULL_TEXT_MAX_RSS_MB: '768',
          ...overrides,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let logs = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      logs += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      logs += chunk.toString();
    });
    const stop = async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const closed = once(child, 'exit');
        child.kill();
        await closed;
      }
      workers.delete(stop);
    };
    workers.add(stop);
    await expect
      .poll(
        () => {
          if (child.exitCode !== null)
            throw new Error('Worker exited: ' + logs);
          return logs;
        },
        { timeout: 10_000 },
      )
      .toContain('Queue worker started');
    return stop;
  }

  return {
    get db() {
      return db;
    },
    get storage(): StorageAdapter {
      return storage;
    },
    owner,
    request,
    article,
    seedV1,
    seedV2,
    options,
    queue,
    worker,
    sweep,
    dispatcher,
  };
}
