// Explicitly opt in after building the API. Only a disposable loopback
// PostgreSQL instance is used. No ambient connection URL or gateway is needed.
import 'reflect-metadata';
import { channel } from 'node:diagnostics_channel';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';

const migrations = new URL(
  '../../../packages/database/prisma/migrations/',
  import.meta.url,
);
const requireDatabase = createRequire(
  import.meta.resolve('@researchos/database'),
);
const { Client } = requireDatabase('pg');

async function migrate(client) {
  const folders = (await readdir(migrations, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && /^\d+_/.test(e.name))
    .map((e) => e.name)
    .sort();
  for (const dir of folders) {
    try {
      await client.query(
        await readFile(new URL(dir + '/migration.sql', migrations), 'utf8'),
      );
    } catch (error) {
      throw Error('Migration ' + dir + ' failed (' + error.code + ')');
    }
  }
  console.log('Temporary PostgreSQL migrations applied', folders.length);
}

export async function seed(db) {
  const owner = randomUUID(),
    reader = randomUUID(),
    other = randomUUID(),
    group = randomUUID();
  await db.query(
    `INSERT INTO users(id,user_type,email,full_name,department_unit)
 VALUES ($1,'FACULTY','owner@example.invalid','Test Owner','Synthetic'),
 ($2,'FACULTY','reader@example.invalid','Test Reader','Synthetic'),
 ($3,'FACULTY','other@example.invalid','Test Other','Synthetic')`,
    [owner, reader, other],
  );
  await db.query(
    'INSERT INTO researcher_profiles (user_id,profile_confirmed_at) VALUES ($1,now()),($2,now())',
    [owner, reader],
  );
  await db.query(
    "INSERT INTO research_groups (id,code,name) VALUES ($1,'TEST','Synthetic group')",
    [group],
  );
  await db.query(
    "INSERT INTO group_members (group_id,user_id,role) VALUES ($1,$2,'GROUP_LEADER')",
    [group, owner],
  );
  await db.query(
    'INSERT INTO group_members (group_id,user_id) VALUES ($1,$2)',
    [group, reader],
  );
  return seedPaper(db, owner, reader, other);
}
async function seedPaper(db, owner, reader, other, quantity = 18) {
  const output = randomUUID(),
    file = randomUUID(),
    job = randomUUID(),
    extraction = randomUUID(),
    grant = randomUUID(),
    request = randomUUID();
  await db.query(
    "INSERT INTO research_outputs(id,owner_id,created_by,audience) VALUES ($1,$2,$2,'FPTU_COMMUNITY')",
    [output, owner],
  );
  await db.query(
    `INSERT INTO output_authors (output_id,user_id,author_name_string,author_order) VALUES
 ($1,$2,'Test Owner',1),($1,NULL,'Test Reader',2),($1,$3,'Test Other',3)`,
    [output, owner, other],
  );
  await db.query(
    `INSERT INTO output_files
 (id,output_id,uploaded_by,storage_key,file_name,mime_type,size_bytes,sha256,visibility)
 VALUES ($1,$2,$3,$1::uuid::text,'fixture.pdf','application/pdf',10,repeat('a',64),'PRIVATE')`,
    [file, output, owner],
  );
  await db.query(
    `INSERT INTO background_jobs (id,owner_id,kind,idempotency_key,payload,status)
 VALUES ($1,$2,'article-full-text-v1',$1::uuid::text,'{}','COMPLETED')`,
    [job, owner],
  );
  await db.query(
    `INSERT INTO article_full_text_extractions (id,file_id,extractor_version,extractor_rank,job_id)
 VALUES ($1,$2,'fixture-v1',1,$3)`,
    [extraction, file, job],
  );
  await db.query(
    `INSERT INTO article_full_text_chunks (extraction_id,page_number,chunk_no,text_source,content)
 VALUES ($1,2,1,'embedded',$2)`,
    [extraction, 'The synthetic survey reports ' + quantity + ' measurements.'],
  );
  await db.query(
    "UPDATE article_full_text_extractions SET status='INDEXED',indexed_at=now() WHERE id=$1",
    [extraction],
  );
  async function release(version) {
    const revision = randomUUID();
    await db.query(
      `INSERT INTO output_revisions(id,output_id,revision_no,title,abstract,output_type,publication_year,publication_status,created_by,venue,publisher)
  VALUES ($1,$2,$3,'Urban flood mapping','The synthetic study compares sensors.','ARTICLE',2023,'PUBLISHED',$4,'Estuary Letters','Northwind Press')`,
      [revision, output, version, owner],
    );
    await db.query(
      'INSERT INTO output_revision_files (output_id,revision_id,file_id) VALUES ($1,$2,$3)',
      [output, revision, file],
    );
    await db.query(
      'UPDATE output_revisions SET released_at=now(), released_by=$2 WHERE id=$1',
      [revision, owner],
    );
    await db.query(
      `UPDATE research_outputs SET current_release_id=$2,sharing_status='SHARED', first_shared_at=coalesce(first_shared_at,now()) WHERE id=$1`,
      [output, revision],
    );
  }
  await release(1);
  await db.query(
    'INSERT INTO file_access_requests (id,output_id,file_id,requester_id) VALUES ($1,$2,$3,$4)',
    [request, output, file, reader],
  );
  await db.query(
    "UPDATE file_access_requests SET status='APPROVED',decided_at=now(),decided_by=$2 WHERE id=$1",
    [request, owner],
  );
  await db.query(
    'INSERT INTO file_access_grants (id,request_id,file_id,grantee_id,granted_by) VALUES ($1,$2,$3,$4,$5)',
    [grant, request, file, reader, owner],
  );
  return { owner, reader, other, output, grant, release, extraction };
}

async function check(db, prisma) {
  const { ResearchLibrary } =
    await import('../dist/modules/assistant/research-library.js');
  const library = new ResearchLibrary(prisma);
  const { owner, reader, other, output, grant, release, extraction } =
    await seed(db);
  const { id } = await library.create(reader, 'Synthetic topic');
  const notFound = (error) => error.getStatus?.() === 404;
  assert.equal((await library.list(reader))[0].id, id);
  assert.deepEqual(await library.list(other), []);
  await assert.rejects(library.owned(other, id), notFound);
  await assert.rejects(library.load(other, id), notFound);
  await assert.rejects(library.pin(other, id, output), notFound);
  await assert.rejects(library.remove(other, id), notFound);
  await assert.rejects(
    library.addNote(reader, id, { text: 'Not pinned', outputId: output }),
    notFound,
  );
  await library.pin(reader, id, output);
  await library.pin(reader, id, output);
  const load = () => library.load(reader, id);
  const initial = await load();
  assert.equal(initial.workspace.papers.length, 1);
  assert.equal(initial.workspace.papers[0].pdfAvailable, true);
  assert.deepEqual(initial.visible.get(output).pages, [2]);
  console.log('PASS ownership and duplicate pins');
  const general = await library.addNote(reader, id, { text: 'General' });
  const article = await library.addNote(reader, id, {
    text: 'Article',
    outputId: output,
  });
  const cited = await library.addNote(reader, id, {
    text: 'Evidence',
    outputId: output,
    page: 2,
  });
  await assert.rejects(
    library.addNote(reader, id, { text: 'Missing', outputId: output, page: 1 }),
    (error) => error.getStatus?.() === 400,
  );
  await assert.rejects(
    library.addNote(reader, id, { text: 'Unbound', page: 2 }),
    (error) => error.getStatus?.() === 400,
  );
  await assert.rejects(
    library.changeNote(other, id, cited.id, 'Foreign edit'),
    notFound,
  );
  await library.changeNote(reader, id, general.id, 'Edited');
  const note = async (noteId) =>
    (await load()).workspace.notes.find((n) => n.id === noteId);
  assert.equal((await note(general.id)).text, 'Edited');
  assert.equal((await note(cited.id)).page, 2);
  const { ResearchDiscovery } =
    await import('../dist/modules/assistant/research-discovery.js');
  const { AssistantList } =
    await import('../dist/modules/assistant/assistant-list.js');
  const list = new AssistantList(prisma);
  const discovery = new ResearchDiscovery(
    prisma,
    {
      sources: (actor, p) => (p.listing ? list.sources(actor, p.listing) : []),
      rankedSources: (actor, ids, filter) =>
        list.sources(actor, { ...filter, seed: randomUUID(), offset: 0 }, ids),
    },
    { available: async () => new Set([output]), rankPapers: async () => [] },
  );
  const result = await discovery.discover(
    reader,
    'Find flood mapping papers',
    {
      call: async (name) => {
        if (name === 'planResearch')
          return {
            language: 'en',
            queries: ['flood'],
            filters: [],
            order: 'authorWorks',
            limit: 1,
          };
        assert.equal(name, 'rankResearch');
        return {
          matches: [
            {
              ref: 1,
              criterion: 1,
              evidence: 1,
            },
          ],
        };
      },
    },
    AbortSignal.timeout(5000),
  );
  assert.deepEqual(result.candidates[0]?.researchers, [
    { id: owner, name: 'Test Owner', works: 1 },
  ]);
  console.log(
    'PASS note binding, valid pages and explicit confirmed author links',
  );
  const reviews = await checkReviews(db, prisma, library, {
    owner,
    reader,
    other,
    output,
    id,
  });
  await db.query(
    "UPDATE article_full_text_chunks SET content='Reindexed evidence.' WHERE extraction_id=$1",
    [extraction],
  );
  assert.notEqual(
    (await load()).visible.get(output).stamp,
    initial.visible.get(output).stamp,
  );
  assert.equal((await note(cited.id)).unavailable, true);
  await assert.rejects(
    library.changeNote(reader, id, cited.id, 'stale edit'),
    (e) => e.getStatus?.() === 409,
  );
  const changed = (await reviews.service.detail(reader, id)).runs.find(
    (r) => r.id === reviews.runId,
  );
  assert.equal(changed.status, 'unavailable');
  assert.deepEqual(changed.sections, []);
  await assert.rejects(
    reviews.service.download(reader, id, reviews.runId, 'md'),
    (e) => e.getStatus?.() === 409,
  );
  await db.query(
    'UPDATE file_access_grants SET revoked_at=now(),revoked_by=$2 WHERE id=$1',
    [grant, owner],
  );
  assert.equal((await load()).workspace.papers[0].pdfAvailable, false);
  assert.equal((await note(cited.id)).text, '');
  assert.equal((await note(cited.id)).page, undefined);
  assert.equal((await note(article.id)).text, 'Article');
  await release(2);
  assert.equal((await load()).workspace.papers[0].unavailable, true);
  assert.equal((await note(article.id)).text, '');
  await assert.rejects(
    library.pin(reader, id, output),
    (error) => error.getStatus?.() === 409,
  );
  console.log(
    'PASS changed content, revoked file access and replaced revision',
  );
  const data = {
    workspace_id: id,
    request_id: randomUUID(),
    question: 'Review',
    locale: 'en',
    state: { ids: [output] },
  };
  const run = await prisma.assistant_runs.create({ data });
  await assert.rejects(
    prisma.assistant_runs.create({ data }),
    (error) => error.code === 'P2002',
  );
  await library.unpin(reader, id, output);
  assert.equal(
    (await load()).runs.find((r) => r.id === run.id)?.status,
    'unavailable',
  );
  assert.equal((await load()).workspace.notes.length, 1);
  await library.pin(reader, id, output);
  assert.equal((await load()).workspace.papers[0].unavailable, false);
  assert.equal((await load()).runs[0].status, 'unavailable');
  await library.remove(reader, id);
  for (const table of [
    prisma.assistant_runs,
    prisma.assistant_pins,
    prisma.assistant_notes,
  ])
    assert.equal(await table.count({ where: { workspace_id: id } }), 0);
  console.log('PASS unique requests, invalidation and deletion cascades');
  await checkSelection(db, prisma, library, { owner, reader, other });
}

async function checkSelection(db, prisma, library, { owner, reader, other }) {
  const { ResearchSelection } =
    await import('../dist/modules/assistant/research-selection.js');
  const { AssistantSearch } =
    await import('../dist/modules/assistant/assistant-search.js');
  const { AssistantList } =
    await import('../dist/modules/assistant/assistant-list.js');
  const { AssistantStore } =
    await import('../dist/modules/assistant/assistant-store.js');
  const { EVIDENCE_PREFIX, fingerprint } =
    await import('../dist/modules/assistant/assistant-evidence.js');
  const { researchLimits } =
    await import('../dist/modules/assistant/research.dto.js');
  const store = new AssistantStore(prisma);
  const search = new AssistantSearch(
    null,
    null,
    null,
    new AssistantList(prisma),
  );
  const selection = new ResearchSelection(prisma, store, search, null, library);
  const count = researchLimits.maxPapers;
  const created = [];
  for (let i = 0; i < count; i++)
    created.push(await seedPaper(db, owner, reader, other, i + 40));
  const plan = {
    scope: 'list',
    q: '',
    listing: {
      entity: 'papers',
      order: 'newest',
      limit: count,
      keyword: null,
      fromYear: null,
      toYear: null,
      hasPdf: null,
      status: null,
      offset: 0,
      seed: randomUUID(),
    },
  };
  const rows = await search.sources(reader, plan);
  assert.equal(rows.length, count);
  const { id: thread } = await store.create(reader, 'Selection fixture');
  const snapshot = { plan, digest: fingerprint(rows), answer: '' };
  const { messageId } = await store.start(
    reader,
    thread,
    { requestId: randomUUID(), content: 'List papers' },
    'fixture',
  );
  await store.finish(reader, messageId, {
    content: EVIDENCE_PREFIX + JSON.stringify(snapshot),
    status: 'complete',
  });
  const indices = [2, 1, ...rows.slice(2).map((_, i) => i + 3)];
  const body = {
    messageId,
    requestId: randomUUID(),
    title: 'Transfer',
    indices,
  };
  const conflict = (e) => e.getStatus?.() === 409;
  const missing = (e) => e.getStatus?.() === 404;
  const transfer = (changes = {}) =>
    selection.create(reader, { ...body, ...changes });
  const total = await prisma.assistant_workspaces.count();
  const usage = await prisma.assistant_usage.count();
  await assert.rejects(selection.create(other, body), missing);
  await assert.rejects(transfer({ indices: [1, count + 1] }), conflict);
  await assert.rejects(transfer({ indices: [1, 1] }), conflict);
  const [first, second] = await Promise.all([transfer(), transfer()]);
  assert.deepEqual(first, second);
  const { workspace, runs } = await library.load(reader, first.id);
  assert.deepEqual(
    workspace.papers.map((p) => p.id),
    indices.map((n) => rows[n - 1].id),
  );
  assert.equal(runs.length, 0);
  await assert.rejects(library.load(other, first.id), missing);
  await assert.rejects(transfer({ indices: [1, 2, 3, 4] }), conflict);
  await assert.rejects(transfer({ title: 'Changed' }), conflict);
  await prisma.assistant_conversations.update({
    where: { id: thread },
    data: { archived: true },
  });
  await assert.rejects(transfer(), missing);
  await prisma.assistant_conversations.update({
    where: { id: thread },
    data: { archived: false },
  });
  const target = created.find((p) => rows.some((r) => r.id === p.output));
  assert.ok(target);
  await db.query(
    'UPDATE file_access_grants SET revoked_at=now(),revoked_by=$2 WHERE id=$1',
    [target.grant, owner],
  );
  await assert.rejects(transfer({ requestId: randomUUID() }), conflict);
  await assert.rejects(transfer(), conflict);
  await target.release(2);
  await assert.rejects(transfer({ requestId: randomUUID() }), conflict);
  assert.equal(await prisma.assistant_workspaces.count(), total + 1);
  assert.equal(await prisma.assistant_usage.count(), usage);
  console.log(
    'PASS selection order, private workspace, concurrent duplicate, stale release, revoked PDF and no review or usage',
  );
}

async function checkReviews(
  db,
  prisma,
  library,
  { owner, reader, other, output, id },
) {
  const { ResearchReviews } =
    await import('../dist/modules/assistant/research-reviews.js');
  const { AssistantPdf } =
    await import('../dist/modules/assistant/assistant-pdf.js');
  const { ResearchExport } =
    await import('../dist/modules/assistant/research-export.js');
  const ids = [output];
  for (const n of [19, 20, 21]) {
    const added = await seedPaper(db, owner, reader, other, n);
    ids.push(added.output);
    await library.pin(reader, id, added.output);
  }
  const body = {
    requestId: randomUUID(),
    question: 'Compare survey outcomes.',
    locale: 'en',
    consent: true,
    outputIds: ids,
  };
  let stages = 0,
    failure,
    cancelDuringCall,
    noEvidence = false;
  const meter = {
    async stage(actor, key, pdf, authorize, run) {
      assert.equal(actor, reader);
      assert.ok(pdf);
      stages++;
      if (failure) throw failure;
      return run(
        {
          async call(name, _instructions, payload) {
            await authorize();
            assert.doesNotMatch(
              JSON.stringify(payload),
              /Foreign edit|General|Edited|Test Owner|[a-f0-9]{8}-[a-f0-9]{4}-/,
            );
            if (cancelDuringCall) await cancelDuringCall();
            if (noEvidence && name === 'extractResearchFindings')
              return { findings: [] };
            if (name === 'extractResearchFindings')
              return {
                findings: payload.passages.map((p) => ({
                  ref: p.ref,
                  quote: p.text,
                  text:
                    'Researchers recorded ' +
                    p.text.match(/\d+/)[0] +
                    ' observations.',
                })),
              };
            if (name === 'verifyResearchClaims')
              return {
                decisions: payload.claims.map((c) => ({
                  id: c.id,
                  supported: true,
                })),
              };
            assert.equal(name, 'composeResearchReview');
            return {
              claims: [
                {
                  kind: 'synthesis',
                  text: 'The surveys had different sample sizes.',
                  refs: payload.findings.map((f) => f.ref),
                },
              ],
            };
          },
        },
        AbortSignal.timeout(15000),
      );
    },
  };
  const create = () =>
    new ResearchReviews(
      prisma,
      library,
      meter,
      {},
      new AssistantPdf(prisma),
      new ResearchExport({}),
    );
  const service = create();
  await assert.rejects(
    service.createRun(reader, id, { ...body, consent: false }),
    (e) => e.getStatus() === 400,
  );
  const { id: runId } = await service.createRun(reader, id, body);
  assert.equal((await service.createRun(reader, id, body)).id, runId);
  await assert.rejects(
    service.advance(other, id, runId),
    (e) => e.getStatus() === 404,
  );
  await Promise.all([
    service.advance(reader, id, runId),
    service.advance(reader, id, runId),
  ]);
  assert.equal(stages, 1);
  const first = await prisma.assistant_runs.findUniqueOrThrow({
    where: { id: runId },
  });
  assert.equal(first.state.processed, 3);
  assert.equal(first.state.findings.length, 3);
  assert.doesNotMatch(JSON.stringify(first.state), /The synthetic survey/);
  const resumed = create();
  const { GatewayFailure } =
    await import('../dist/modules/assistant/assistant-provider.js');
  const { SystemLimitException } =
    await import('../dist/modules/assistant/assistant-reservations.js');
  for (const [warning, error] of [
    ['quota', new GatewayFailure('quota')],
    ['busy', new GatewayFailure('busy')],
    ['system_limit', new SystemLimitException()],
  ]) {
    failure = error;
    const paused = await resumed.advance(reader, id, runId);
    assert.equal(paused.status, 'failed');
    assert.equal(paused.warning, warning);
    assert.equal(paused.processed, 3);
  }
  failure = undefined;
  const continued = await resumed.advance(reader, id, runId);
  assert.equal(continued.processed, 4);
  assert.equal(continued.warning, undefined);
  const report = await resumed.advance(reader, id, runId);
  assert.equal(report.status, 'complete');
  assert.equal(report.references.length, 4);
  assert.deepEqual(report.sections[0].claims[0].refs, [1, 2, 3, 4]);
  assert.match(
    (await resumed.download(reader, id, runId, 'md')).toString(),
    /different sample sizes/,
  );
  await assert.rejects(
    resumed.download(other, id, runId, 'md'),
    (e) => e.getStatus() === 404,
  );
  const again = await service.createRun(reader, id, {
    ...body,
    requestId: randomUUID(),
  });
  cancelDuringCall = async () => {
    await service.cancel(reader, id, again.id);
  };
  assert.equal(
    (await service.advance(reader, id, again.id)).status,
    'cancelled',
  );
  cancelDuringCall = undefined;
  noEvidence = true;
  const empty = await service.createRun(reader, id, {
    ...body,
    requestId: randomUUID(),
    outputIds: ids.slice(0, 2),
  });
  const stopped = await service.advance(reader, id, empty.id);
  assert.equal(stopped.warning, 'insufficient');
  const before = stages;
  await service.advance(reader, id, empty.id);
  assert.equal(stages, before);
  console.log(
    'PASS consent, concurrency, restart, cancellation, four-paper synthesis and private export',
  );
  return { service, runId };
}

// Docker Desktop can keep the TCP read side open after pg ends a pooled
// connection. Track only connections to this disposable loopback port so
// teardown never touches the caller's other sockets or a running database.
function watchTestPool(client) {
  const port = Number(client.port);
  assert.equal(client.host, '127.0.0.1');
  assert.equal(client.database, 'temporary');
  const sockets = new Set();
  const events = channel('net.client.socket');
  const track = ({ socket }) => {
    socket.once('connect', () => {
      if (socket.remoteAddress === '127.0.0.1' && socket.remotePort === port) {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      }
    });
  };
  events.subscribe(track);
  return () => {
    events.unsubscribe(track);
    for (const socket of sockets) socket.destroy();
  };
}

export async function withTemporaryWorkspaceDb(run) {
  const name = 'researchos-test-' + randomUUID();
  const password = randomBytes(24).toString('hex');
  const docker = (...args) =>
    execFileSync('docker', args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, POSTGRES_PASSWORD: password },
    }).trim();
  let container, client, prisma, releasePool;
  try {
    container = docker(
      'run',
      '--pull=never',
      '--rm',
      '-d',
      '--name',
      name,
      '--tmpfs',
      '/var/lib/postgresql',
      '-p',
      '127.0.0.1::5432',
      '-e',
      'POSTGRES_PASSWORD',
      '-e',
      'POSTGRES_DB=temporary',
      'postgres:18.6-alpine',
    );
    assert.match(container, /^[0-9a-f]{64}$/);
    const port = docker('port', container, '5432/tcp').match(
      /^127\.0\.0\.1:(\d+)$/,
    )?.[1];
    assert.ok(port, 'Loopback port missing');
    const connectionString =
      'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/temporary';
    for (let attempt = 1; attempt <= 40; attempt++) {
      client = new Client({
        connectionString,
        connectionTimeoutMillis: 1000,
        statement_timeout: 15000,
      });
      try {
        await client.connect();
        break;
      } catch {
        await client.end();
        if (attempt === 40) throw Error('Temporary PostgreSQL did not start');
        await wait(300);
      }
    }
    assert.equal(
      (await client.query('SELECT current_database() AS target')).rows[0]
        .target,
      'temporary',
    );
    await migrate(client);
    process.env.DATABASE_URL = connectionString;
    process.env.ASSISTANT_PDF_SEMANTIC = 'false';
    const { PrismaService } = await import('@researchos/database');
    releasePool = watchTestPool(client);
    prisma = new PrismaService();
    await run(client, prisma);
  } finally {
    try {
      await Promise.allSettled([client?.end(), prisma?.$disconnect()]);
    } finally {
      releasePool?.();
      if (container) {
        docker('rm', '-f', container);
        console.log('Removed temporary instance');
      }
    }
  }
}

if (
  import.meta.main &&
  process.argv.slice(2).length === 1 &&
  process.argv[2] === '--temporary'
) {
  try {
    await withTemporaryWorkspaceDb(check);
  } catch (error) {
    console.error(
      error.name,
      error.code ?? '',
      error.message.replace(/postgresql:\/\/\S+/g, '[redacted]').slice(0, 420),
      error.stack
        .split('\n')
        .filter((s) => s.includes('test-research-workspaces-db.mjs:'))
        .slice(0, 2),
    );
    process.exitCode = 1;
  }
} else if (import.meta.main)
  console.log('Explicit --temporary required. No database opened.');
