import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '@researchos/database';
import {
  StorageObjectNotFoundError,
  type StorageAdapter,
} from '@researchos/storage';
import cookieParser from 'cookie-parser';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createHttpTestClient } from './http-test-client.js';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);
const migrationRoot = new URL(
  '../../../packages/database/prisma/migrations/',
  import.meta.url,
);

function webp(label: string): Buffer {
  return Buffer.concat([
    Buffer.from('RIFF\x10\x00\x00\x00WEBP', 'latin1'),
    Buffer.from(label),
  ]);
}

const objects = new Map<string, { bytes: Buffer; contentType: string }>();
const storage: StorageAdapter = {
  async createUploadUrl({ contentType }) {
    return {
      url: 'https://storage.figures.test.invalid/upload',
      headers: { 'content-type': contentType },
    };
  },
  async headObject(key) {
    const object = objects.get(key);
    return object
      ? { sizeBytes: object.bytes.length, contentType: object.contentType }
      : null;
  },
  async getObject(key) {
    const object = objects.get(key);
    if (!object) throw new StorageObjectNotFoundError(undefined);
    return Readable.from([object.bytes]);
  },
  async putObject(key, bytes, contentType) {
    objects.set(key, { bytes: Buffer.from(bytes), contentType });
    return { sizeBytes: bytes.length, contentType };
  },
  async deleteObject(key) {
    objects.delete(key);
  },
};

describe('Output figures', () => {
  const actors = {
    owner: randomUUID(),
    otherResearcher: randomUUID(),
    reader: randomUUID(),
  };
  type Actor = keyof typeof actors;
  const cookies = {} as Record<Actor, string>;
  const http = createHttpTestClient();
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalTokenSecret = process.env.S3_UPLOAD_TOKEN_SECRET;
  const databaseName = `output_figures_${randomUUID().replaceAll('-', '')}`;
  let admin: InstanceType<typeof Client>;
  let db: InstanceType<typeof Client>;
  let app: INestApplication;
  let article: string;

  async function seedWork(
    outputType = 'ARTICLE',
    ownerId = actors.owner,
  ): Promise<string> {
    const outputId = randomUUID();
    const revisionId = randomUUID();
    await db.query(
      'INSERT INTO research_outputs (id, owner_id, created_by) VALUES ($1, $2, $2)',
      [outputId, ownerId],
    );
    await db.query(
      `INSERT INTO output_revisions (id, output_id, revision_no, title,
         output_type, created_by, released_by, released_at)
       VALUES ($1, $2, 1, 'Water quality', $3, $4, $4, clock_timestamp())`,
      [revisionId, outputId, outputType, ownerId],
    );
    await db.query(
      `UPDATE research_outputs SET current_release_id = $1,
         sharing_status = 'SHARED', audience = 'FPTU_COMMUNITY',
         first_shared_at = clock_timestamp() WHERE id = $2`,
      [revisionId, outputId],
    );
    return outputId;
  }

  async function seedFigures(outputId: string, count: number) {
    await db.query(
      `INSERT INTO output_figures (output_id, uploaded_by, storage_key,
         thumbnail_storage_key, size_bytes, width, height)
       SELECT $1::uuid, $2::uuid, $1 || '/seed/' || n, $1 || '/thumb/' || n, 1, 1, 1
       FROM generate_series(1, $3::int) n`,
      [outputId, actors.owner, count],
    );
  }

  function call(
    actor: Actor,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) {
    return http
      .request(app.getHttpServer())
      [method](path)
      .set('Cookie', cookies[actor]);
  }

  function declaration(image: Buffer, thumbnail: Buffer) {
    const describeBytes = (bytes: Buffer) => ({
      mimeType: 'image/webp',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    return {
      image: describeBytes(image),
      thumbnail: describeBytes(thumbnail),
      width: 1600,
      height: 900,
    };
  }

  /** Prepares an upload and puts the bytes where the browser would. */
  async function upload(
    outputId: string,
    image = webp(`image ${randomUUID()}`),
    thumbnail = webp('thumbnail'),
  ): Promise<string> {
    const prepared = await call(
      'owner',
      'post',
      `/outputs/${outputId}/figures/uploads`,
    )
      .send(declaration(image, thumbnail))
      .expect(201);
    const { uploadToken } = prepared.body.data;
    const intent = JSON.parse(
      Buffer.from(uploadToken.split('.')[0], 'base64url').toString(),
    );
    await storage.putObject(intent.image.key, image, 'image/webp');
    await storage.putObject(intent.thumbnail.key, thumbnail, 'image/webp');
    return uploadToken;
  }

  function confirm(actor: Actor, outputId: string, uploadToken: string) {
    return call(
      actor,
      'post',
      `/outputs/${outputId}/figures/uploads/confirm`,
    ).send({ uploadToken });
  }

  async function addFigure(outputId: string, image?: Buffer) {
    const token = await upload(outputId, image);
    const response = await confirm('owner', outputId, token).expect(200);
    return response.body.data;
  }

  beforeAll(async () => {
    if (!originalDatabaseUrl) {
      throw new Error('DATABASE_URL is required for the figure API tests');
    }
    process.env.S3_UPLOAD_TOKEN_SECRET = 'figure-tests-'.repeat(4);
    const source = new URL(originalDatabaseUrl);
    source.pathname = '/postgres';
    source.searchParams.delete('schema');
    const databaseUrl = new URL(source);
    databaseUrl.pathname = `/${databaseName}`;
    admin = new Client({ connectionString: source.href });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    db = new Client({ connectionString: databaseUrl.href });
    await db.connect();
    const entries = await readdir(migrationRoot, { withFileTypes: true });
    for (const name of entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()) {
      await db.query(
        await readFile(new URL(`${name}/migration.sql`, migrationRoot), 'utf8'),
      );
    }
    for (const [role, id] of Object.entries(actors) as [Actor, string][]) {
      await db.query(
        `INSERT INTO users (id, user_type, email, full_name, department_unit)
         VALUES ($1, $2, $3, $4, 'Integration')`,
        [
          id,
          role === 'reader' ? 'STAFF' : 'FACULTY',
          `${role.toLowerCase()}@figures.test.invalid`,
          role,
        ],
      );
      await db.query(
        `INSERT INTO local_credentials (user_id, password_hash, must_change_password)
         VALUES ($1, 'TEST_ONLY_NOT_A_LOGIN_HASH', false)`,
        [id],
      );
      const token = randomUUID();
      await db.query(
        `INSERT INTO user_sessions (user_id, auth_method, session_token_hash,
           authenticated_at, expires_at, idle_expires_at)
         VALUES ($1, 'LOCAL', $2, now(), now() + interval '1 day', now() + interval '1 hour')`,
        [id, createHash('sha256').update(token).digest('hex')],
      );
      cookies[role] = `researchos_session=${token}`;
    }

    process.env.DATABASE_URL = databaseUrl.href;
    const { IdentityModule } =
      await import('../dist/modules/identity/identity.module.js');
    const { JobsModule } = await import('../dist/modules/jobs/jobs.module.js');
    const { OutputsModule } =
      await import('../dist/modules/outputs/outputs.module.js');
    const { ObjectStorageService } =
      await import('../dist/modules/storage/object-storage.service.js');
    const { HttpExceptionFilter } =
      await import('../dist/common/filters/http-exception.filter.js');
    const { ApiResponseInterceptor } =
      await import('../dist/common/interceptors/api-response.interceptor.js');
    const objectStorage = new ObjectStorageService();
    vi.spyOn(objectStorage, 'adapter', 'get').mockReturnValue(storage);
    const fixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 1_000 },
        ]),
        PrismaModule,
        IdentityModule,
        JobsModule,
        OutputsModule,
      ],
    })
      .overrideProvider(ObjectStorageService)
      .useValue(objectStorage)
      .compile();
    app = fixture.createNestApplication({ logger: false });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
        errorFormat: 'grouped',
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    http.close();
    try {
      await app?.close();
      await db?.end();
      await admin?.query(
        `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`,
      );
      await admin?.end();
    } finally {
      process.env.DATABASE_URL = originalDatabaseUrl;
      if (originalTokenSecret === undefined) {
        delete process.env.S3_UPLOAD_TOKEN_SECRET;
      } else process.env.S3_UPLOAD_TOKEN_SECRET = originalTokenSecret;
    }
  });

  beforeEach(async () => {
    article = await seedWork();
  });

  it('shows an uploaded figure to every reader of the article', async () => {
    const image = webp('full image');
    const figure = await addFigure(article, image);
    expect(figure).toMatchObject({
      caption: null,
      width: 1600,
      height: 900,
      uploadedBy: { id: actors.owner, fullName: 'owner' },
    });

    const detail = await call('reader', 'get', `/outputs/${article}`);
    expect(detail.body.data.figures).toEqual([figure]);
    for (const path of ['/outputs?limit=100', '/outputs/home-feed?limit=50']) {
      const list = await call('reader', 'get', path).expect(200);
      const item = list.body.data.items.find(
        (output: { id: string }) => output.id === article,
      );
      expect(item.figures).toEqual([figure]);
    }

    const full = await call('reader', 'get', figure.imageUrl).expect(200);
    expect(full.headers).toMatchObject({
      'content-type': 'image/webp',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=300',
    });
    expect(full.body).toEqual(image);
    const small = await call('reader', 'get', figure.thumbnailUrl).expect(200);
    expect(small.body).toEqual(webp('thumbnail'));
  });

  it('hides the image from a reader who may not view the work', async () => {
    const figure = await addFigure(article);
    await db.query(
      "UPDATE research_outputs SET sharing_status = 'ARCHIVED', archived_at = clock_timestamp() WHERE id = $1",
      [article],
    );

    const denied = await call('reader', 'get', figure.imageUrl).expect(404);
    expect(denied.body.message).toBe('output_figure_not_found');
    await http.request(app.getHttpServer()).get(figure.imageUrl).expect(401);
    await call('owner', 'get', figure.imageUrl).expect(200);
  });

  it('lets only the owner add, change or remove a figure', async () => {
    const figure = await addFigure(article);
    const token = await upload(article);
    const path = `/outputs/${article}/figures`;

    await call('otherResearcher', 'post', `${path}/uploads`)
      .send(declaration(webp('a'), webp('b')))
      .expect(403);
    await confirm('otherResearcher', article, token).expect(403);
    await call('otherResearcher', 'patch', `${path}/${figure.id}`)
      .send({ caption: 'Mine' })
      .expect(403);
    await call('otherResearcher', 'delete', `${path}/${figure.id}`).expect(403);

    const detail = await call('reader', 'get', `/outputs/${article}`);
    expect(detail.body.data.figures).toEqual([figure]);
  });

  it('accepts figures on a published article only', async () => {
    const dataset = await seedWork('DATASET');
    const archived = await seedWork();
    await db.query(
      "UPDATE research_outputs SET sharing_status = 'ARCHIVED', archived_at = clock_timestamp() WHERE id = $1",
      [archived],
    );
    for (const outputId of [dataset, archived]) {
      const response = await call(
        'owner',
        'post',
        `/outputs/${outputId}/figures/uploads`,
      )
        .send(declaration(webp('a'), webp('b')))
        .expect(409);
      expect(response.body.message).toBe('output_revision_locked');
    }
  });

  it('refuses other file types and files over the size limits', async () => {
    const valid = declaration(webp('a'), webp('b'));
    const mebibyte = 1024 * 1024;
    const send = (body: object) =>
      call('owner', 'post', `/outputs/${article}/figures/uploads`).send(body);

    await send({
      ...valid,
      image: { ...valid.image, mimeType: 'image/svg+xml' },
    }).expect(400);
    await send({
      ...valid,
      image: { ...valid.image, sizeBytes: 20 * mebibyte + 1 },
    }).expect(400);
    await send({
      ...valid,
      thumbnail: { ...valid.thumbnail, sizeBytes: mebibyte / 2 + 1 },
    }).expect(400);
    await send({ ...valid, thumbnail: undefined }).expect(400);
    await send({
      ...valid,
      image: { ...valid.image, sizeBytes: 20 * mebibyte },
    }).expect(201);
  });

  it('refuses and deletes an object that is not an image', async () => {
    const before = objects.size;
    const token = await upload(
      article,
      Buffer.from('<script>alert(1)</script>'),
    );
    const response = await confirm('owner', article, token).expect(400);
    expect(response.body.message).toBe('output_figure_invalid_image');
    expect(objects.size).toBe(before);
  });

  it('does not add a figure twice or to another work', async () => {
    const otherArticle = await seedWork();
    const token = await upload(article);
    await confirm('owner', otherArticle, token).expect(403);

    const [first, second] = await Promise.all([
      confirm('owner', article, token),
      confirm('owner', article, token),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body.data.id).toBe(first.body.data.id);
    const detail = await call('owner', 'get', `/outputs/${article}`);
    expect(detail.body.data.figures).toHaveLength(1);
  });

  it('gives the last of 20 places to one of two simultaneous uploads', async () => {
    await seedFigures(article, 19);
    const tokens = [await upload(article), await upload(article)];
    const responses = await Promise.all(
      tokens.map((token) => confirm('owner', article, token)),
    );
    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual(
      [200, 409],
    );
    expect(responses.find(({ status }) => status === 409)?.body.message).toBe(
      'output_figure_limit_reached',
    );

    const refused = await call(
      'owner',
      'post',
      `/outputs/${article}/figures/uploads`,
    )
      .send(declaration(webp('a'), webp('b')))
      .expect(409);
    expect(refused.body.message).toBe('output_figure_limit_reached');
  });

  it('keeps the figures when the owner edits the article details', async () => {
    const figure = await addFigure(article);
    const detail = await call('owner', 'get', `/outputs/${article}`);
    const updated = await call('owner', 'patch', `/outputs/${article}/article`)
      .send({
        expectedRevisionId: detail.body.data.currentReleaseId,
        title: 'Water quality, corrected',
      })
      .expect(200);
    expect(updated.body.data.figures).toEqual([figure]);
  });

  it('saves, trims and clears a caption', async () => {
    const figure = await addFigure(article);
    const path = `/outputs/${article}/figures/${figure.id}`;
    const save = (caption: unknown) =>
      call('owner', 'patch', path).send({ caption });

    const saved = await save('  Sampling sites ').expect(200);
    expect(saved.body.data.caption).toBe('Sampling sites');
    await save('x'.repeat(1001)).expect(400);
    await call('owner', 'patch', path).send({}).expect(400);
    expect((await save('   ').expect(200)).body.data.caption).toBeNull();
    await save('Again').expect(200);
    expect((await save(null).expect(200)).body.data.caption).toBeNull();
  });

  it('removes a figure and both of its objects', async () => {
    const before = objects.size;
    const figure = await addFigure(article);
    const otherArticle = await seedWork();
    await call(
      'owner',
      'delete',
      `/outputs/${otherArticle}/figures/${figure.id}`,
    ).expect(404);
    expect(objects.size).toBe(before + 2);

    await call(
      'owner',
      'delete',
      `/outputs/${article}/figures/${figure.id}`,
    ).expect(204);
    expect(objects.size).toBe(before);
    await call('owner', 'get', figure.imageUrl).expect(404);
  });
});
