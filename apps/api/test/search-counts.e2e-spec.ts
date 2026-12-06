import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { resolveEnvFilePaths } from '@researchos/config';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHttpTestClient } from './http-test-client.js';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);

/**
 * The per-tab counts endpoint (`GET /search/counts`) against a real
 * database.
 *
 * The unit spec in `src/modules/discovery/discovery.controller.spec.ts` checks
 * the SQL *shape* — that the query mentions `visible_search_index` and binds
 * the term. This spec checks the SQL that actually ships, end to end over
 * HTTP: the route is registered, the guard lets the right caller through, the
 * validation pipe rejects a term outside [2, 200], and the four totals are
 * permission filtered exactly like the results they count.
 *
 * The fixtures cover all four tabs and three output audiences.
 *
 * The spec runs against its own database, built from the schema source and
 * dropped again afterwards, so it never touches the development data and
 * never leaves fixtures behind.
 */
describe('Search API', () => {
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const outsiderId = randomUUID();
  const groupId = randomUUID();
  const term = 'quantum materials';
  const encodedTerm = encodeURIComponent(term);
  const countsUrl = `/search/counts?q=${encodedTerm}`;
  const resultsUrl = `/search?tab=research&q=${encodedTerm}`;
  const publicTitle = 'Quantum Materials at Scale';
  const groupTitle = 'Group Quantum Materials Report';
  const privateTitle = 'Private Quantum Materials Notes';

  const originalDatabaseUrl = process.env.DATABASE_URL;
  let app: INestApplication;
  let admin: InstanceType<typeof Client>;
  let database: InstanceType<typeof Client>;
  let databaseName = '';
  let databaseCreated = false;
  let ownerCookie: string;
  let memberCookie: string;
  let outsiderCookie: string;
  const http = createHttpTestClient();

  beforeAll(async () => {
    await ConfigModule.forRoot({
      envFilePath: resolveEnvFilePaths(resolve(import.meta.dirname, '..')),
    });

    const configuredUrl = process.env.DATABASE_URL;
    if (!configuredUrl) {
      throw new Error('DATABASE_URL is required for the search API tests');
    }

    const source = new URL(configuredUrl);
    source.pathname = '/postgres';
    source.searchParams.delete('schema');

    databaseName = `search_counts_${randomUUID().replaceAll('-', '')}`;
    const databaseUrl = new URL(source);
    databaseUrl.pathname = `/${databaseName}`;

    admin = new Client({ connectionString: source.href });
    database = new Client({ connectionString: databaseUrl.href });

    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;

    await database.connect();
    await database.query(
      await readFile(
        new URL('../../../docs/database/ResearchOS.sql', import.meta.url),
        'utf8',
      ),
    );

    await seed();
    ownerCookie = await createSession(ownerId);
    memberCookie = await createSession(memberId);
    outsiderCookie = await createSession(outsiderId);

    process.env.DATABASE_URL = databaseUrl.href;
    const { AppModule } = await import('../dist/app.module.js');
    const { HttpExceptionFilter } =
      await import('../dist/common/filters/http-exception.filter.js');
    const { ApiResponseInterceptor } =
      await import('../dist/common/interceptors/api-response.interceptor.js');

    app = await NestFactory.create(AppModule, { logger: false });
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorFormat: 'grouped',
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    await app.listen(0, '127.0.0.1');
  });

  async function seed() {
    await database.query(
      `INSERT INTO users(id, user_type, email, full_name, department_unit)
       VALUES ($1, 'FACULTY', 'owner@example.invalid', 'Counts Owner', 'Testing'),
              ($2, 'FACULTY', 'member@example.invalid', 'Counts Member', 'Testing'),
              ($3, 'FACULTY', 'outsider@example.invalid', 'Counts Outsider', 'Testing')`,
      [ownerId, memberId, outsiderId],
    );

    // The researcher slice: a confirmed profile.
    await database.query(
      `INSERT INTO researcher_profiles(user_id, bio, profile_confirmed_at)
       VALUES ($1, 'A researcher working on quantum materials', now())`,
      [ownerId],
    );

    // The group slice.
    await database.query(
      `INSERT INTO research_groups(id, code, name, description)
       VALUES ($1, $2, 'Quantum Materials Lab', 'Quantum materials and photonics.')`,
      [groupId, `COUNTS-${ownerId.slice(0, 8)}`],
    );
    await database.query(
      "INSERT INTO group_members(group_id, user_id, role) VALUES ($1, $2, 'GROUP_LEADER')",
      [groupId, ownerId],
    );
    await database.query(
      'INSERT INTO group_members(group_id, user_id) VALUES ($1, $2)',
      [groupId, memberId],
    );

    // The opportunity slice. It is created as a draft and published
    // afterwards, because the trigger only allows that transition.
    await database.query(
      `INSERT INTO research_opportunities(
         id, group_id, opportunity_kind, target_audience, creator_id, title, description
       ) VALUES ($1, $3, 'RESEARCH_COLLABORATION', 'ANY_RESEARCHER', $2,
                 'Quantum Fellowship', 'A fellowship on quantum materials.')`,
      [randomUUID(), ownerId, groupId],
    );
    await database.query(
      `UPDATE research_opportunities
       SET status = 'OPEN',
           application_deadline = now() + interval '30 days',
           published_at = now()
       WHERE title = 'Quantum Fellowship'`,
    );

    for (const [scopeType, audience, title, accessGroupId] of [
      ['PERSONAL', 'FPTU_COMMUNITY', publicTitle, null],
      ['GROUP', 'CONTAINER', groupTitle, groupId],
      ['PERSONAL', 'PRIVATE', privateTitle, null],
    ] as const) {
      const output = randomUUID();
      const revision = randomUUID();

      await database.query(
        `INSERT INTO research_outputs(
           id, sharing_status, scope_type, scope_group_id, audience, owner_id, created_by, access_group_id
         ) VALUES ($1, 'DRAFT', $2, $4, $3, $5, $5, $6)`,
        [
          output,
          scopeType,
          audience,
          accessGroupId ? groupId : null,
          ownerId,
          accessGroupId,
        ],
      );
      await database.query(
        `INSERT INTO output_revisions(
           id, output_id, revision_no, title, abstract, created_by, released_by, released_at
         ) VALUES ($1, $2, 1, $3, $4, $5, $5, now())`,
        [revision, output, title, 'A study of quantum materials', ownerId],
      );
      await database.query(
        `UPDATE research_outputs
         SET current_release_id = $1, sharing_status = 'SHARED', first_shared_at = now()
         WHERE id = $2`,
        [revision, output],
      );
    }
  }

  async function createSession(userId: string): Promise<string> {
    const token = randomUUID();
    await database.query(
      `INSERT INTO local_credentials(user_id, password_hash, must_change_password)
       VALUES ($1, 'unused-fixture-hash', false)`,
      [userId],
    );
    await database.query(
      `INSERT INTO user_sessions(
         user_id, auth_method, session_token_hash, authenticated_at,
         last_seen_at, expires_at, idle_expires_at
       ) VALUES ($1, 'LOCAL', $2, now(), now(), now() + interval '1 hour', now() + interval '1 hour')`,
      [userId, createHash('sha256').update(token).digest('hex')],
    );
    return `researchos_session=${token}`;
  }

  async function createArticle(
    audience: 'FPTU_COMMUNITY' | 'PRIVATE' = 'FPTU_COMMUNITY',
  ) {
    const id = randomUUID();
    await database.query(
      'INSERT INTO research_outputs (id, owner_id, created_by, audience) VALUES ($1, $2, $2, $3)',
      [id, ownerId, audience],
    );
    return id;
  }

  async function publishArticle(
    outputId: string,
    title: string,
    files: string[],
    revisionNo = 1,
  ) {
    const revisionId = randomUUID();
    await database.query(
      `INSERT INTO output_revisions (id, output_id, revision_no, title, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [revisionId, outputId, revisionNo, title, ownerId],
    );
    await database.query(
      `INSERT INTO output_revision_files (output_id, revision_id, file_id)
       SELECT $1, $2, file_id FROM unnest($3::uuid[]) AS file_id`,
      [outputId, revisionId, files],
    );
    await database.query(
      'UPDATE output_revisions SET released_at = now(), released_by = $2 WHERE id = $1',
      [revisionId, ownerId],
    );
    await database.query(
      `UPDATE research_outputs
       SET current_release_id = $2, sharing_status = 'SHARED',
           first_shared_at = coalesce(first_shared_at, now())
       WHERE id = $1`,
      [outputId, revisionId],
    );
  }

  async function createIndexedPdf(
    outputId: string,
    content: string,
    pages: number[],
    visibility:
      'FPTU_COMMUNITY' | 'PRIVATE' | 'RESEARCH_GROUP' = 'FPTU_COMMUNITY',
  ) {
    const fileId = randomUUID();
    const jobId = randomUUID();
    const extractionId = randomUUID();
    await database.query(
      `INSERT INTO output_files
         (id, output_id, uploaded_by, storage_key, file_name, mime_type, size_bytes, sha256,
          visibility, access_group_id)
       VALUES ($1, $2, $3, $1::uuid::text, 'fixture.pdf', 'application/pdf', 10, repeat('a', 64),
               $4, $5)`,
      [
        fileId,
        outputId,
        ownerId,
        visibility,
        visibility === 'RESEARCH_GROUP' ? groupId : null,
      ],
    );
    await database.query(
      `INSERT INTO background_jobs (id, owner_id, kind, idempotency_key, payload, status)
       VALUES ($1, $2, 'article-full-text-v1', $1::uuid::text, '{}', 'COMPLETED')`,
      [jobId, ownerId],
    );
    await database.query(
      `INSERT INTO article_full_text_extractions (id, file_id, extractor_version, extractor_rank, job_id)
       VALUES ($1, $2, 'fixture-v1', 1, $3)`,
      [extractionId, fileId, jobId],
    );
    await database.query(
      `INSERT INTO article_full_text_chunks (extraction_id, page_number, chunk_no, text_source, content)
       SELECT $1, page, 1, 'embedded', $2 FROM unnest($3::int[]) AS page`,
      [extractionId, content, pages],
    );
    await database.query(
      "UPDATE article_full_text_extractions SET status = 'INDEXED', indexed_at = now() WHERE id = $1",
      [extractionId],
    );
    return fileId;
  }

  async function grantFile(
    outputId: string,
    fileId: string,
    granteeId: string,
  ) {
    const requestId = randomUUID();
    const grantId = randomUUID();
    await database.query(
      'INSERT INTO file_access_requests (id, output_id, file_id, requester_id) VALUES ($1, $2, $3, $4)',
      [requestId, outputId, fileId, granteeId],
    );
    await database.query(
      `UPDATE file_access_requests
       SET status = 'APPROVED', decided_by = $2, decided_at = now() WHERE id = $1`,
      [requestId, ownerId],
    );
    await database.query(
      `INSERT INTO file_access_grants (id, request_id, file_id, grantee_id, granted_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [grantId, requestId, fileId, granteeId, ownerId],
    );
    return grantId;
  }

  function getSearch(url: string, cookie: string) {
    return http
      .request(app.getHttpServer())
      .get(url)
      .set('Cookie', cookie)
      .expect(200);
  }

  it.each([
    {
      actor: 'owner',
      getCookie: () => ownerCookie,
      titles: [groupTitle, privateTitle, publicTitle],
    },
    {
      actor: 'group member',
      getCookie: () => memberCookie,
      titles: [groupTitle, publicTitle],
    },
    {
      actor: 'outsider',
      getCookie: () => outsiderCookie,
      titles: [publicTitle],
    },
  ])(
    'returns matching counts and results for the $actor',
    async ({ getCookie, titles }) => {
      const client = http.request(app.getHttpServer());
      const cookie = getCookie();
      const counts = await client
        .get(countsUrl)
        .set('Cookie', cookie)
        .expect(200);
      expect(counts.body).toMatchObject({
        success: true,
        data: { research: titles.length, people: 1, group: 1, opportunity: 1 },
      });

      const results = await client
        .get(`${resultsUrl}&sort=title`)
        .set('Cookie', cookie)
        .expect(200);
      expect(results.body.data).toMatchObject({
        items: titles.map((title) => ({ title })),
        meta: { total: titles.length },
      });
    },
  );

  it.each([countsUrl, resultsUrl])('requires a session for %s', async (url) => {
    const response = await http
      .request(app.getHttpServer())
      .get(url)
      .expect(401);
    expect(response.body).toMatchObject({
      success: false,
      message: 'unauthorized',
    });
  });

  it.each(['/search/counts?', '/search?tab=research&'])(
    'validates search terms for %s',
    async (prefix) => {
      const client = http.request(app.getHttpServer());
      for (const q of [' a ', 'x'.repeat(201), 'a\0b', '😀', '❤️']) {
        await client
          .get(`${prefix}q=${encodeURIComponent(q)}`)
          .set('Cookie', ownerCookie)
          .expect(400);
      }
      for (const q of ['😀'.repeat(200), '❤️'.repeat(101)]) {
        await client
          .get(`${prefix}q=${encodeURIComponent(q)}`)
          .set('Cookie', ownerCookie)
          .expect(200);
      }
    },
  );

  it('returns a sorted page and keeps the total when the page is out of range', async () => {
    const client = http.request(app.getHttpServer());
    const page = await client
      .get(`${resultsUrl}&sort=title&limit=1&page=2`)
      .set('Cookie', ownerCookie)
      .expect(200);
    expect(page.body.data).toMatchObject({
      items: [{ title: privateTitle }],
      meta: {
        page: 2,
        limit: 1,
        total: 3,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      },
    });

    const pastEnd = await client
      .get(`${resultsUrl}&limit=1&page=4`)
      .set('Cookie', ownerCookie)
      .expect(200);
    expect(pastEnd.body.data).toMatchObject({
      items: [],
      meta: {
        page: 4,
        total: 3,
        totalPages: 3,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    });
  });

  it('keeps paginated results, ranks, PDF matches and all counts stable for an unreadable PDF', async () => {
    const competitor = await createArticle();
    const competitorFile = await createIndexedPdf(competitor, term, [4, 5]);
    await publishArticle(competitor, 'A competing publication', [
      competitorFile,
    ]);
    const output = await createArticle();
    const publicFile = await createIndexedPdf(output, term, [2]);
    await publishArticle(output, 'Z public publication', [publicFile]);
    // PDF-only hits share one rank, so the update time orders them: the work
    // published last comes first. The index trigger sets that time itself.

    const snapshots = async () => {
      const counts = (await getSearch(countsUrl, outsiderCookie)).body.data;
      const pages = [];
      for (const sort of ['-rank', 'title', '-updatedAt']) {
        // Compare the visible hits as well as an out-of-range page, for every sort.
        for (const page of [1, 2, 3, 4]) {
          const { body } = await getSearch(
            `${resultsUrl}&sort=${sort}&limit=1&page=${page}`,
            outsiderCookie,
          );
          pages.push({
            meta: body.data.meta,
            items: body.data.items.map(
              ({
                entityId,
                rank,
                fullTextMatch,
              }: {
                entityId: string;
                rank: number;
                fullTextMatch: { fileId: string; pages: number[] } | null;
              }) => ({ entityId, rank, fullTextMatch }),
            ),
          });
        }
      }
      return { counts, pages };
    };

    const before = await snapshots();
    expect(before.counts).toEqual({
      research: 3,
      people: 1,
      group: 1,
      opportunity: 1,
      project: 0,
    });
    expect(before.pages[1].items).toMatchObject([
      { entityId: output, fullTextMatch: { fileId: publicFile, pages: [2] } },
    ]);
    expect(before.pages[2].items).toMatchObject([
      {
        entityId: competitor,
        fullTextMatch: { fileId: competitorFile, pages: [4, 5] },
      },
    ]);
    expect(before.pages[1].items[0].rank).toBe(before.pages[2].items[0].rank);
    expect(before.pages[3]).toMatchObject({
      items: [],
      meta: { page: 4, total: 3 },
    });

    const hiddenFile = await createIndexedPdf(
      output,
      term,
      [6, 7, 8, 9],
      'PRIVATE',
    );
    await publishArticle(
      output,
      'Z public publication',
      [publicFile, hiddenFile],
      2,
    );
    const hiddenOnlyOutput = await createArticle();
    const hiddenOnlyFile = await createIndexedPdf(
      hiddenOnlyOutput,
      term,
      [3],
      'PRIVATE',
    );
    await publishArticle(hiddenOnlyOutput, 'Private PDF only', [
      hiddenOnlyFile,
    ]);
    expect(await snapshots()).toEqual(before);

    const grantId = await grantFile(output, hiddenFile, outsiderId);
    const hiddenOnlyGrantId = await grantFile(
      hiddenOnlyOutput,
      hiddenOnlyFile,
      outsiderId,
    );
    const granted = await snapshots();
    expect(granted.counts).toEqual({ ...before.counts, research: 4 });
    // Once readable, the granted files take part: the shown file is the
    // smallest matching id, and the PDF-only output appears.
    const grantedByRank = granted.pages
      .slice(0, 4)
      .flatMap((page) => page.items);
    const shown = [publicFile, hiddenFile].sort()[0];
    expect(grantedByRank).toContainEqual(
      expect.objectContaining({
        entityId: output,
        fullTextMatch: {
          fileId: shown,
          pages: shown === publicFile ? [2] : [6, 7, 8],
        },
      }),
    );
    expect(grantedByRank).toContainEqual(
      expect.objectContaining({
        entityId: hiddenOnlyOutput,
        fullTextMatch: { fileId: hiddenOnlyFile, pages: [3] },
      }),
    );

    await database.query(
      'UPDATE file_access_grants SET revoked_at = now(), revoked_by = $2 WHERE id = ANY($1::uuid[])',
      [[grantId, hiddenOnlyGrantId], ownerId],
    );
    expect(await snapshots()).toEqual(before);
  });

  it('requires output access even for a grantee and enforces file-level group membership', async () => {
    const q = 'audiencepdfneedle';
    const marker = 'unreturnedchunkmarker';
    const privateOutput = await createArticle('PRIVATE');
    const privateFile = await createIndexedPdf(
      privateOutput,
      `${q} ${marker}`,
      [3],
      'PRIVATE',
    );
    await publishArticle(privateOutput, 'Restricted publication', [
      privateFile,
    ]);
    await grantFile(privateOutput, privateFile, outsiderId);

    const groupOutput = await createArticle();
    const groupFile = await createIndexedPdf(
      groupOutput,
      `${q} ${marker}`,
      [8],
      'RESEARCH_GROUP',
    );
    await publishArticle(groupOutput, 'Group PDF publication', [groupFile]);

    for (const [cookie, hits] of [
      [
        ownerCookie,
        [
          {
            entityId: groupOutput,
            fullTextMatch: { fileId: groupFile, pages: [8] },
          },
          {
            entityId: privateOutput,
            fullTextMatch: { fileId: privateFile, pages: [3] },
          },
        ],
      ],
      [
        memberCookie,
        [
          {
            entityId: groupOutput,
            fullTextMatch: { fileId: groupFile, pages: [8] },
          },
        ],
      ],
      [outsiderCookie, []],
    ] as const) {
      const results = await getSearch(
        `/search?tab=research&q=${q}&sort=title`,
        cookie,
      );
      const counts = await getSearch(`/search/counts?q=${q}`, cookie);
      expect(results.body.data).toMatchObject({
        items: hits,
        meta: { total: hits.length },
      });
      expect(counts.body.data).toEqual({
        research: hits.length,
        people: 0,
        group: 0,
        opportunity: 0,
        project: 0,
      });
      expect(results.text).not.toContain(marker);
      expect(counts.text).not.toContain(marker);
    }
  });

  afterAll(async () => {
    http.close();
    await app?.close();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    try {
      await database?.end();
    } finally {
      try {
        if (databaseCreated) {
          await admin.query(`DROP DATABASE "${databaseName}"`);
        }
      } finally {
        await admin?.end();
      }
    }
  });
});
