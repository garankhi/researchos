import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '@researchos/database';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHttpTestClient } from './http-test-client.js';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);
const migrationRoot = new URL(
  '../../../packages/database/prisma/migrations/',
  import.meta.url,
);

// The detail page replaces what it shows with the answer of a change, so the
// answer has to be what the same person gets when reading the work again.
describe('Output mutation responses (RES-235)', () => {
  const actors = { owner: randomUUID(), lead: randomUUID() };
  type Actor = keyof typeof actors;
  const cookies = {} as Record<Actor, string>;
  const memberGroup = { id: randomUUID(), name: 'Owner is a member' };
  const ledGroup = { id: randomUUID(), name: 'Owner is the lead' };
  const http = createHttpTestClient();
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const databaseName = `output_responses_${randomUUID().replaceAll('-', '')}`;
  let admin: InstanceType<typeof Client>;
  let db: InstanceType<typeof Client>;
  let app: INestApplication;

  async function seedArticle({
    groupId = null,
    published = true,
    privateFile = false,
  }: {
    groupId?: string | null;
    published?: boolean;
    privateFile?: boolean;
  } = {}): Promise<{ outputId: string; revisionId: string }> {
    const outputId = randomUUID();
    const revisionId = randomUUID();
    await db.query(
      `INSERT INTO research_outputs
         (id, owner_id, created_by, scope_type, scope_group_id, audience)
       VALUES ($1, $2, $2, $3, $4, $5)`,
      [
        outputId,
        actors.owner,
        groupId ? 'GROUP' : 'PERSONAL',
        groupId,
        groupId ? 'CONTAINER' : 'PRIVATE',
      ],
    );
    await db.query(
      `INSERT INTO output_revisions
         (id, output_id, revision_no, title, output_type, created_by)
       VALUES ($1, $2, 1, 'Water quality', 'ARTICLE', $3)`,
      [revisionId, outputId, actors.owner],
    );
    if (privateFile) {
      const fileId = randomUUID();
      await db.query(
        `INSERT INTO output_files (id, output_id, uploaded_by, storage_key,
           file_name, mime_type, size_bytes, sha256, visibility)
         VALUES ($1, $2, $3, $1::uuid::text, 'paper.pdf', 'application/pdf',
           10, repeat('a', 64), 'PRIVATE')`,
        [fileId, outputId, actors.owner],
      );
      await db.query(
        `INSERT INTO output_revision_files (output_id, revision_id, file_id)
         VALUES ($1, $2, $3)`,
        [outputId, revisionId, fileId],
      );
    }
    if (published) {
      await db.query(
        `UPDATE output_revisions SET released_at = clock_timestamp(),
           released_by = $2 WHERE id = $1`,
        [revisionId, actors.owner],
      );
      await db.query(
        `UPDATE research_outputs SET current_release_id = $1,
           sharing_status = 'SHARED', first_shared_at = clock_timestamp(),
           audience = CASE WHEN scope_type = 'PERSONAL'
             THEN 'FPTU_COMMUNITY'::output_audience ELSE audience END
         WHERE id = $2`,
        [revisionId, outputId],
      );
    }
    return { outputId, revisionId };
  }

  function call(actor: Actor, method: 'get' | 'post' | 'patch', path: string) {
    return http
      .request(app.getHttpServer())
      [method](path)
      .set('Cookie', cookies[actor]);
  }

  async function read(actor: Actor, outputId: string) {
    const response = await call(actor, 'get', `/outputs/${outputId}`).expect(
      200,
    );
    return response.body.data;
  }

  beforeAll(async () => {
    if (!originalDatabaseUrl) {
      throw new Error('DATABASE_URL is required for the output API tests');
    }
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
         VALUES ($1, 'FACULTY', $2, $3, 'Integration')`,
        [id, `${role}@responses.test.invalid`, role],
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
    for (const [group, ownerRole] of [
      [memberGroup, 'MEMBER'],
      [ledGroup, 'GROUP_LEADER'],
    ] as const) {
      await db.query(
        'INSERT INTO research_groups (id, code, name) VALUES ($1, $2, $3)',
        [group.id, group.id.slice(0, 8), group.name],
      );
      await db.query(
        'INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, $3)',
        [group.id, actors.owner, ownerRole],
      );
    }
    await db.query(
      `INSERT INTO group_members (group_id, user_id, role)
       VALUES ($1, $2, 'GROUP_LEADER')`,
      [memberGroup.id, actors.lead],
    );

    process.env.DATABASE_URL = databaseUrl.href;
    const { IdentityModule } =
      await import('../dist/modules/identity/identity.module.js');
    const { JobsModule } = await import('../dist/modules/jobs/jobs.module.js');
    const { OutputsModule } =
      await import('../dist/modules/outputs/outputs.module.js');
    const { HttpExceptionFilter } =
      await import('../dist/common/filters/http-exception.filter.js');
    const { ApiResponseInterceptor } =
      await import('../dist/common/interceptors/api-response.interceptor.js');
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
    }).compile();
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
    }
  });

  it.each([
    ['their own work', null, true, null],
    ['their post in a group', memberGroup.id, false, memberGroup],
    ['their post in a group they lead', ledGroup.id, true, ledGroup],
  ])(
    'answers an article edit like a read, for %s',
    async (_case, groupId, canChangeVisibility, group) => {
      const { outputId, revisionId } = await seedArticle({ groupId });
      const path = `/outputs/${outputId}/article`;

      // A request that changes nothing is answered on a separate path.
      const untouched = await call('owner', 'patch', path)
        .send({ expectedRevisionId: revisionId })
        .expect(200);
      expect(untouched.body.data).toEqual(await read('owner', outputId));

      const edited = await call('owner', 'patch', path)
        .send({ expectedRevisionId: revisionId, title: 'Corrected title' })
        .expect(200);
      expect(edited.body.data).toMatchObject({ canChangeVisibility, group });
      expect(edited.body.data).toEqual(await read('owner', outputId));
    },
  );

  it('answers a publish and an archive like a read', async () => {
    const { outputId } = await seedArticle({ published: false });

    const published = await call(
      'owner',
      'post',
      `/outputs/${outputId}/publish`,
    )
      .send({ audience: 'FPTU_COMMUNITY' })
      .expect(200);
    expect(published.body.data).toMatchObject({
      canChangeVisibility: true,
      group: null,
    });
    expect(published.body.data).toEqual(await read('owner', outputId));

    const archived = await call(
      'owner',
      'post',
      `/outputs/${outputId}/archive`,
    ).expect(200);
    expect(archived.body.data).toEqual(await read('owner', outputId));
  });

  it('answers an audience change by the group lead like their own read', async () => {
    const { outputId } = await seedArticle({
      groupId: memberGroup.id,
      privateFile: true,
    });

    const changed = await call(
      'lead',
      'patch',
      `/outputs/${outputId}/visibility`,
    )
      .send({ audience: 'FPTU_COMMUNITY' })
      .expect(200);

    // The lead does not own the post, so the Private file is only one they
    // may ask for.
    expect(changed.body.data).toMatchObject({
      canChangeVisibility: true,
      group: memberGroup,
      hasRestrictedPdf: true,
    });
    expect(changed.body.data).toEqual(await read('lead', outputId));
  });
});
