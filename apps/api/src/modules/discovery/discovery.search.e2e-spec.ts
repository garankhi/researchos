import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ConfigModule } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveEnvFilePaths } from '@researchos/config';
import { PrismaService } from '@researchos/database';
import { DiscoveryService } from './discovery.service.js';
import { SearchTab } from './dto/search-query.dto.js';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);

/**
 * The search query against a real database.
 *
 * The unit tests mock Prisma, so they never see the SQL. A malformed
 * statement — a join in the wrong place, a subquery without its
 * parentheses — passes every mocked test and fails only here.
 *
 * The spec runs against its own database, built from the schema source
 * and dropped again afterwards, so it never touches the development data
 * and never leaves fixtures behind.
 */
describe('DiscoveryService against PostgreSQL', () => {
  const leaderId = randomUUID();
  const memberId = randomUUID();
  const groupId = randomUUID();
  const opportunityId = randomUUID();
  const projectId = randomUUID();
  const term = 'quantum';

  const originalDatabaseUrl = process.env.DATABASE_URL;
  let prisma: PrismaService;
  let service: DiscoveryService;
  let admin: InstanceType<typeof Client>;
  let database: InstanceType<typeof Client>;
  let databaseName = '';
  let databaseCreated = false;

  beforeAll(async () => {
    await ConfigModule.forRoot({
      envFilePath: resolveEnvFilePaths(resolve(import.meta.dirname, '..')),
    });

    const configuredUrl = process.env.DATABASE_URL;
    if (!configuredUrl) {
      throw new Error('DATABASE_URL is required for the search tests');
    }

    const source = new URL(configuredUrl);
    source.pathname = '/postgres';
    source.searchParams.delete('schema');

    databaseName = `discovery_search_${randomUUID().replaceAll('-', '')}`;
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
        new URL('../../../../../docs/database/ResearchOS.sql', import.meta.url),
        'utf8',
      ),
    );

    await seed();

    process.env.DATABASE_URL = databaseUrl.href;
    prisma = new PrismaService();
    await prisma.$connect();
    service = new DiscoveryService(prisma as never);
  });

  /**
   * The fixtures a search needs: a group with a leader, a member, and a
   * published opportunity.
   */
  async function seed() {
    await database.query(
      `INSERT INTO users(id, user_type, email, full_name, department_unit)
       VALUES ($1, 'FACULTY', 'leader@example.invalid', 'Quantum Leader', 'Physics'),
              ($2, 'FACULTY', 'member@example.invalid', 'Quantum Member', 'Physics')`,
      [leaderId, memberId],
    );

    await database.query(
      `INSERT INTO researcher_profiles(user_id, bio, profile_confirmed_at)
       VALUES ($1, 'Quantum researcher', now()),
              ($2, 'Quantum researcher', now())`,
      [leaderId, memberId],
    );

    await database.query(
      `INSERT INTO research_groups(id, code, name, description)
       VALUES ($1, $2, 'Quantum Lab', 'Quantum materials and photonics.')`,
      [groupId, `DISC-${leaderId.slice(0, 8)}`],
    );
    // Leadership lives in the membership table, so the leader is a row
    // whose role says GROUP_LEADER.
    await database.query(
      `INSERT INTO group_members(group_id, user_id, role)
       VALUES ($1, $2, 'GROUP_LEADER')`,
      [groupId, leaderId],
    );
    await database.query(
      'INSERT INTO group_members(group_id, user_id) VALUES ($1, $2)',
      [groupId, memberId],
    );

    // The opportunity is created as a draft and published afterwards,
    // because the trigger only allows that transition.
    await database.query(
      `INSERT INTO research_opportunities(
         id, group_id, opportunity_kind, target_audience, creator_id, title, description
       ) VALUES ($1, $2, 'RESEARCH_COLLABORATION', 'ANY_RESEARCHER', $3,
                 'Quantum Fellowship', 'A fellowship on quantum materials.')`,
      [opportunityId, groupId, leaderId],
    );
    await database.query(
      `UPDATE research_opportunities
       SET status = 'OPEN',
           application_deadline = now() + interval '30 days',
           published_at = now()
       WHERE id = $1`,
      [opportunityId],
    );

    /*
     * A project of the group, led by the leader. The project names four
     * things — itself, its kind, the person who leads it and the group
     * it belongs to — so the search result has to carry all four.
     */
    await database.query(
      `INSERT INTO research_projects(id, group_id, title, description, project_type, status)
       VALUES ($1, $2, 'Quantum Imaging Study', 'A study of quantum imaging.', 'COLLABORATIVE_RESEARCH', 'IN_PROGRESS')`,
      [projectId, groupId],
    );
    // Leadership lives in the membership table, so the leader of a
    // project is a membership row whose membership role says so.
    await database.query(
      `INSERT INTO project_members(project_id, user_id, role, membership_role)
       VALUES ($1, $2, 'CO_PI', 'PROJECT_LEADER')`,
      [projectId, leaderId],
    );
  }

  type Chunk = [page: number, content: string];
  type ExtractionStatus =
    | 'PENDING'
    | 'PROCESSING'
    | 'FAILED'
    | 'SUPERSEDED'
    | 'INVALIDATED'
    | 'INDEXED'
    | 'PARTIAL';

  async function createArticle(id = randomUUID()) {
    await database.query(
      `INSERT INTO research_outputs (id, owner_id, created_by, audience)
       VALUES ($1, $2, $2, 'FPTU_COMMUNITY')`,
      [id, leaderId],
    );
    return id;
  }

  async function publish(
    outputId: string,
    title: string,
    {
      files = [],
      revisionNo = 1,
      abstract = '',
    }: {
      files?: string[];
      revisionNo?: number;
      abstract?: string;
    } = {},
  ) {
    const revisionId = randomUUID();
    await database.query(
      `INSERT INTO output_revisions (id, output_id, revision_no, title, abstract, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [revisionId, outputId, revisionNo, title, abstract, leaderId],
    );
    await database.query(
      `INSERT INTO output_revision_files (output_id, revision_id, file_id)
       SELECT $1, $2, file_id FROM unnest($3::uuid[]) AS file_id`,
      [outputId, revisionId, files],
    );
    await database.query(
      'UPDATE output_revisions SET released_at = now(), released_by = $2 WHERE id = $1',
      [revisionId, leaderId],
    );
    await database.query(
      `UPDATE research_outputs
       SET current_release_id = $2, sharing_status = 'SHARED',
           first_shared_at = coalesce(first_shared_at, now())
       WHERE id = $1`,
      [outputId, revisionId],
    );
    return revisionId;
  }

  async function createPdf(outputId: string) {
    const id = randomUUID();
    await database.query(
      `INSERT INTO output_files
         (id, output_id, uploaded_by, storage_key, file_name, mime_type, size_bytes, sha256, visibility)
       VALUES ($1, $2, $3, $1::uuid::text, 'fixture.pdf', 'application/pdf', 10, repeat('a', 64),
               'FPTU_COMMUNITY')`,
      [id, outputId, leaderId],
    );
    return id;
  }

  async function addChunks(extractionId: string, chunks: Chunk[]) {
    await database.query(
      `INSERT INTO article_full_text_chunks (extraction_id, page_number, chunk_no, text_source, content)
       SELECT $1, page, ordinal, 'embedded', content
       FROM unnest($2::int[], $3::text[]) WITH ORDINALITY AS chunk(page, content, ordinal)`,
      [
        extractionId,
        chunks.map(([page]) => page),
        chunks.map(([, content]) => content),
      ],
    );
  }

  async function setExtractionStatus(id: string, status: ExtractionStatus) {
    await database.query(
      `UPDATE article_full_text_extractions
       SET status = $2::article_full_text_status,
           indexed_at = CASE WHEN $2::article_full_text_status IN ('INDEXED', 'PARTIAL') THEN clock_timestamp() END,
           partial_reason = CASE WHEN $2::article_full_text_status = 'PARTIAL' THEN 'ocr_page_failed' END,
           failure_code = CASE WHEN $2::article_full_text_status = 'FAILED' THEN 'corrupt'::article_full_text_failure_code END
       WHERE id = $1`,
      [id, status],
    );
  }

  async function createExtraction(
    fileId: string,
    chunks: Chunk[],
    rank = 1,
    status: ExtractionStatus = 'INDEXED',
  ) {
    const id = randomUUID();
    const jobId = randomUUID();
    await database.query(
      `INSERT INTO background_jobs (id, owner_id, kind, idempotency_key, payload, status)
       VALUES ($1, $2, $3, $1::uuid::text, '{}',
               CASE WHEN $4 IN ('INDEXED', 'PARTIAL') THEN 'COMPLETED' ELSE 'PENDING' END)`,
      [jobId, leaderId, `article-full-text-v${rank}`, status],
    );
    await database.query(
      `INSERT INTO article_full_text_extractions (id, file_id, extractor_version, extractor_rank, job_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, fileId, `fixture-v${rank}`, rank, jobId],
    );
    await addChunks(id, chunks);
    if (status !== 'PENDING') await setExtractionStatus(id, status);
    return { id, jobId };
  }

  function research(q: string, sort?: string, actorId = memberId) {
    return service.search(actorId, {
      tab: SearchTab.RESEARCH,
      q,
      page: 1,
      limit: 100,
      sort,
    });
  }

  async function expectPdf(
    q: string,
    entityId: string,
    fileId: string,
    pages: number[],
  ) {
    const result = await research(q);
    expect(result.items).toMatchObject([
      { entityId, fullTextMatch: { fileId, pages } },
    ]);
    expect(result.meta.total).toBe(1);
    expect((await service.counts(memberId, { q })).research).toBe(1);
  }

  async function expectNoResearch(q: string, actorId = memberId) {
    const result = await research(q, undefined, actorId);
    expect(result.items).toEqual([]);
    expect(result.meta.total).toBe(0);
    expect((await service.counts(actorId, { q })).research).toBe(0);
  }

  it('counts every tab without a syntax error', async () => {
    const counts = await service.counts(leaderId, { q: term });

    expect(counts.research).toBeGreaterThanOrEqual(0);
    expect(counts.people).toBeGreaterThanOrEqual(0);
    expect(counts.group).toBeGreaterThanOrEqual(0);
    expect(counts.opportunity).toBeGreaterThanOrEqual(0);
  });

  it('returns group results whose subtitle names the leader', async () => {
    const result = await service.search(leaderId, {
      tab: SearchTab.GROUP,
      q: term,
      page: 1,
      limit: 5,
    });

    expect(result.items.length).toBeGreaterThan(0);

    for (const item of result.items) {
      expect(item.entityType).toBe('GROUP');
      // The subtitle of a group is its leader, and the client needs the
      // leader's id to link the name to their profile.
      expect(item.subtitleEntityType).toBe('RESEARCHER');
      expect(item.subtitleEntityId).toBeTruthy();
    }
  });

  it('returns opportunity results whose subtitle names the group', async () => {
    const result = await service.search(leaderId, {
      tab: SearchTab.OPPORTUNITY,
      q: term,
      page: 1,
      limit: 5,
    });

    expect(result.items.length).toBeGreaterThan(0);

    for (const item of result.items) {
      expect(item.entityType).toBe('OPPORTUNITY');
      // The subtitle of an opportunity is the group that published it.
      expect(item.subtitleEntityType).toBe('GROUP');
      expect(item.subtitleEntityId).toBeTruthy();
    }
  });

  it('resolves an opportunity subtitle to a group that exists', async () => {
    const result = await service.search(leaderId, {
      tab: SearchTab.OPPORTUNITY,
      q: term,
      page: 1,
      limit: 5,
    });

    for (const item of result.items) {
      const group = await prisma.research_groups.findUnique({
        where: { id: String(item.subtitleEntityId) },
      });

      expect(group).not.toBeNull();
      // The subtitle text is the group's name.
      expect(item.authorsText).toBe(group?.name);
    }
  });

  /**
   * A project names four things — itself, its kind, the person who
   * leads it and the group it belongs to — and a project entry has to
   * show all of them, wherever it is listed. The search payload
   * therefore carries the kind, the leader and the group, not only the
   * subtitle.
   */
  it('returns project results carrying their kind, their leader and their group', async () => {
    const result = await service.search(leaderId, {
      tab: SearchTab.PROJECT,
      q: term,
      page: 1,
      limit: 5,
    });

    expect(result.items.length).toBeGreaterThan(0);

    const item = result.items.find((entry) => entry.entityId === projectId);
    expect(item).toBeDefined();

    // The kind of the project.
    expect(item?.projectType).toBe('COLLABORATIVE_RESEARCH');

    // The leader — the primary one, the oldest PROJECT_LEADER row. The
    // id is the one the client needs to link the name to a profile.
    expect(item?.leadId).toBe(leaderId);
    expect(item?.leadName).toBe('Quantum Leader');

    // The group the project belongs to.
    expect(item?.groupId).toBe(groupId);
    expect(item?.groupName).toBe('Quantum Lab');
  });

  it('carries no project fields on a result that is not a project', async () => {
    const result = await service.search(leaderId, {
      tab: SearchTab.GROUP,
      q: term,
      page: 1,
      limit: 5,
    });

    expect(result.items.length).toBeGreaterThan(0);

    for (const item of result.items) {
      expect(item.entityType).toBe('GROUP');
      // The fields belong to a project, so they are null everywhere else.
      expect(item.projectType).toBeNull();
      expect(item.leadId).toBeNull();
      expect(item.leadName).toBeNull();
      expect(item.groupId).toBeNull();
      expect(item.groupName).toBeNull();
    }
  });

  it('matches words across pages, exclusions across the file, and phrases on one page', async () => {
    const output = await createArticle();
    const file = await createPdf(output);
    await publish(output, 'Query semantics', { files: [file] });
    const { id } = await createExtraction(file, [
      [2, 'glacier prism Nghiên file quasar orbit'],
      [9, 'nebula'],
      [10, 'ffi'.repeat(66)],
      [11, 'ffi'.repeat(70)],
    ]);

    await expectPdf('glacier nebula', output, file, [2, 9]);
    await expectPdf('glacier -asteroid', output, file, [2]);
    await expectNoResearch('glacier -nebula');
    await expectPdf('"glacier prism"', output, file, [2]);
    await expectNoResearch('"prism nebula"');
    await expectNoResearch('"quasar orbit" nebula');
    await expectPdf('Nghiên'.normalize('NFD'), output, file, [2]);
    await expectPdf('ﬁle', output, file, [2]);
    await expectPdf('ﬃ'.repeat(66), output, file, [10]);
    await expectNoResearch('ﬃ'.repeat(70));
    await expectNoResearch('!!!');

    const excludedOnly = await research('-nebula');
    expect(excludedOnly.items).toContainEqual(
      expect.objectContaining({
        entityId: output,
        fullTextMatch: null,
      }),
    );
    expect(
      excludedOnly.items.every((item) => item.fullTextMatch === null),
    ).toBe(true);
    expect((await service.counts(memberId, { q: '-nebula' })).research).toBe(
      excludedOnly.meta.total,
    );

    // A NULL file document falls back to matching a single chunk.
    await database.query(
      'UPDATE article_full_text_extractions SET search_doc = NULL WHERE id = $1',
      [id],
    );
    await expectPdf('glacier prism', output, file, [2]);
    await expectNoResearch('glacier nebula');
  });

  it.each([
    'PENDING',
    'PROCESSING',
    'FAILED',
    'SUPERSEDED',
    'INVALIDATED',
  ] as const)('ignores chunks in a %s extraction', async (status) => {
    const output = await createArticle();
    const file = await createPdf(output);
    await publish(output, 'Unsearchable snapshots', { files: [file] });
    const q = `snapshot${status.toLowerCase()}`;
    await createExtraction(file, [[4, q]], 1, status);
    await expectNoResearch(q);
  });

  it('ignores old and pinned-only files and counts a file shared by both revisions once', async () => {
    const output = await createArticle();
    const oldOnly = await createPdf(output);
    const pinnedOnly = await createPdf(output);
    const shared = await createPdf(output);
    await createExtraction(oldOnly, [[3, 'oldrevisionneedle']]);
    await createExtraction(pinnedOnly, [[4, 'pinnedrevisionneedle']]);
    await createExtraction(shared, [[7, 'sharedrevisionneedle']]);
    await publish(output, 'Old draft release', { files: [oldOnly] });
    const pinned = await publish(output, 'Pinned release', {
      files: [pinnedOnly, shared],
      revisionNo: 2,
    });
    await database.query(
      `INSERT INTO group_output_links
         (output_id, group_id, requested_revision_id, requested_by, status, decided_by, decided_at,
          accepted_revision_id, accepted_by, accepted_at)
       VALUES ($1, $2, $3, $4, 'ACCEPTED', $4, now(), $3, $4, now())`,
      [output, groupId, pinned, leaderId],
    );
    await publish(output, 'Current release', {
      files: [shared],
      revisionNo: 3,
    });

    const permissions = await database.query(
      'SELECT can_view_output_file($1, $2) AS pinned, can_view_output_file($1, $3) AS old',
      [memberId, pinnedOnly, oldOnly],
    );
    expect(permissions.rows[0]).toEqual({ pinned: true, old: false });
    await expectNoResearch('oldrevisionneedle', leaderId);
    await expectNoResearch('pinnedrevisionneedle');
    await expectPdf('sharedrevisionneedle', output, shared, [7]);
  });

  it('uses the published snapshot through failed upgrades and a reopened partial job', async () => {
    const output = await createArticle();
    const file = await createPdf(output);
    await publish(output, 'Extractor upgrade', { files: [file] });
    const v1 = await createExtraction(file, [
      [2, 'versionneedle firstversion'],
    ]);
    const v2 = await createExtraction(
      file,
      [[5, 'versionneedle secondversion']],
      2,
      'PENDING',
    );
    await expectPdf('versionneedle', output, file, [2]);
    await expectNoResearch('secondversion');
    await setExtractionStatus(v2.id, 'FAILED');
    await database.query(
      "UPDATE background_jobs SET status = 'FAILED' WHERE id = $1",
      [v2.jobId],
    );
    await expectPdf('versionneedle', output, file, [2]);
    await expectNoResearch('secondversion');

    await setExtractionStatus(v1.id, 'SUPERSEDED');
    await setExtractionStatus(v2.id, 'INDEXED');
    await expectPdf('versionneedle', output, file, [5]);
    await expectNoResearch('firstversion');

    await setExtractionStatus(v2.id, 'PARTIAL');
    await database.query(
      "UPDATE background_jobs SET status = 'COMPLETED' WHERE id = $1",
      [v2.jobId],
    );
    await database.query(
      "UPDATE background_jobs SET status = 'PENDING', generation = generation + 1 WHERE id = $1",
      [v2.jobId],
    );
    await expectPdf('versionneedle', output, file, [5]);

    await database.query(
      'DELETE FROM article_full_text_chunks WHERE extraction_id = $1',
      [v2.id],
    );
    await addChunks(v2.id, [[8, 'versionneedle thirdversion']]);
    await setExtractionStatus(v2.id, 'INDEXED');
    await expectPdf('versionneedle', output, file, [8]);
    await expectPdf('thirdversion', output, file, [8]);
    await expectNoResearch('secondversion');
  });

  it('ranks title above abstract above PDF and uses rank to break title and update-time ties', async () => {
    const q = 'rankingneedle';
    // Make the rank order differ from the entity ID fallback.
    const [titleHit, abstractHit, pdfHit] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ]
      .sort()
      .reverse();
    await createArticle(titleHit);
    await createArticle(abstractHit);
    await createArticle(pdfHit);
    const files = [await createPdf(pdfHit), await createPdf(pdfHit)].sort();
    const [winner, other] = files;
    await createExtraction(winner, [
      [12, q],
      [7, q],
      [2, q],
      [2, q],
      [4, q],
    ]);
    // `other` matches on more pages than `winner`, so only the smallest-id
    // rule, not a most-pages rule, picks `winner`.
    await createExtraction(other, [
      [13, q],
      [11, q],
      [10, q],
      [9, q],
      [5, q],
      [5, q],
      [5, q],
    ]);
    await publish(pdfHit, 'Same title', { files });
    await publish(abstractHit, 'Same title', { abstract: q });
    await publish(titleHit, q);
    await database.query(
      `UPDATE search_index SET updated_at = '2025-01-01T00:00:00Z'
       WHERE entity_type = 'OUTPUT' AND entity_id = ANY($1::uuid[])`,
      [[titleHit, abstractHit, pdfHit]],
    );

    const { items, meta } = await research(q, '-rank');
    expect(items).toMatchObject([
      { entityId: titleHit, fullTextMatch: null },
      { entityId: abstractHit, fullTextMatch: null },
      { entityId: pdfHit, fullTextMatch: { fileId: winner, pages: [2, 4, 7] } },
    ]);
    expect(items[0].rank).toBeGreaterThan(items[1].rank);
    expect(items[1].rank).toBeGreaterThan(items[2].rank);
    expect(meta.total).toBe(3);
    expect((await service.counts(memberId, { q })).research).toBe(3);
    const ids = async (sort: string) =>
      (await research(q, sort)).items.map((item) => item.entityId);
    expect(await ids('rank')).toEqual([pdfHit, abstractHit, titleHit]);
    const byTitle = await research(q, 'title');
    expect(
      byTitle.items
        .filter((item) => item.title === 'Same title')
        .map((item) => item.entityId),
    ).toEqual([abstractHit, pdfHit]);
    expect(await ids('-updatedAt')).toEqual([titleHit, abstractHit, pdfHit]);
  });

  it('keeps people ordered by legacy text relevance with no PDF match', async () => {
    const output = await createArticle();
    const file = await createPdf(output);
    await createExtraction(file, [[1, term]]);
    await publish(output, 'PDF match for people tab query', { files: [file] });
    await database.query(
      'UPDATE researcher_profiles SET bio = $2 WHERE user_id = $1',
      [memberId, 'Quantum quantum quantum researcher'],
    );
    const expected = await database.query(
      `SELECT entity_id, ts_rank(doc, websearch_to_tsquery('simple', $1))::float8 AS rank
       FROM search_index WHERE entity_type = 'RESEARCHER'
       ORDER BY rank DESC, updated_at DESC, entity_id ASC`,
      [term],
    );
    const { items } = await service.search(leaderId, {
      tab: SearchTab.PEOPLE,
      q: term,
      page: 1,
      limit: 5,
    });
    expect(items).toHaveLength(2);
    expect(items).toMatchObject(
      expected.rows.map((row: { entity_id: string; rank: number }) => ({
        entityId: row.entity_id,
        rank: row.rank,
        fullTextMatch: null,
      })),
    );
  });

  it('returns no results or counts for an inactive actor', async () => {
    const actor = randomUUID();
    await database.query(
      `INSERT INTO users (id, user_type, email, full_name, department_unit, is_active)
       VALUES ($1, 'FACULTY', 'inactive@example.invalid', 'Inactive Reader', 'Physics', false)`,
      [actor],
    );
    const output = await createArticle();
    const file = await createPdf(output);
    await createExtraction(file, [[2, 'quantum']]);
    await publish(output, 'Public fixture for inactive reader', {
      files: [file],
    });
    expect((await research(term)).items).toContainEqual(
      expect.objectContaining({ entityId: output }),
    );
    await expectNoResearch(term, actor);
    expect(await service.counts(actor, { q: term })).toEqual({
      research: 0,
      people: 0,
      group: 0,
      opportunity: 0,
      project: 0,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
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
