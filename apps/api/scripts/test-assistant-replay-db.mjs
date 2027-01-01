import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  seed,
  withTemporaryWorkspaceDb,
} from './test-research-workspaces-db.mjs';
import { OutputsService } from '../dist/modules/outputs/outputs.service.js';
import { AssistantAnalytics } from '../dist/modules/assistant/assistant-analytics.js';
import { AssistantList } from '../dist/modules/assistant/assistant-list.js';
import { AssistantController } from '../dist/modules/assistant/assistant.controller.js';
import {
  AssistantPdf,
  passagesDigest,
} from '../dist/modules/assistant/assistant-pdf.js';
import { AssistantSearch } from '../dist/modules/assistant/assistant-search.js';
import { AssistantStore } from '../dist/modules/assistant/assistant-store.js';
import { ResearchDiscovery } from '../dist/modules/assistant/research-discovery.js';
import {
  EVIDENCE_PREFIX,
  fingerprint,
} from '../dist/modules/assistant/assistant-evidence.js';

async function attachPdf(client, owner, output, revision, text) {
  const file = randomUUID(),
    job = randomUUID(),
    extraction = randomUUID();
  await client.query(
    `INSERT INTO output_files
 (id,output_id,uploaded_by,storage_key,file_name,mime_type,size_bytes,sha256,visibility)
 VALUES ($1,$2,$3,$1::uuid::text,'fixture.pdf','application/pdf',10,repeat('a',64),'FPTU_COMMUNITY')`,
    [file, output, owner],
  );
  await client.query(
    `INSERT INTO background_jobs (id,owner_id,kind,idempotency_key,payload,status)
 VALUES ($1,$2,'article-full-text-v1',$1::uuid::text,'{}','COMPLETED')`,
    [job, owner],
  );
  await client.query(
    `INSERT INTO article_full_text_extractions (id,file_id,extractor_version,extractor_rank,job_id)
 VALUES ($1,$2,'fixture-v1',1,$3)`,
    [extraction, file, job],
  );
  await client.query(
    `INSERT INTO article_full_text_chunks (extraction_id,page_number,chunk_no,text_source,content)
 VALUES ($1,2,1,'embedded',$2)`,
    [extraction, text],
  );
  await client.query(
    "UPDATE article_full_text_extractions SET status='INDEXED',indexed_at=now() WHERE id=$1",
    [extraction],
  );
  await client.query(
    'INSERT INTO output_revision_files (output_id,revision_id,file_id) VALUES ($1,$2,$3)',
    [output, revision, file],
  );
  return extraction;
}

async function checkVisibility(client, db, owner, reader) {
  const group = randomUUID(),
    project = randomUUID(),
    output = randomUUID(),
    revision = randomUUID();
  await client.query(
    "INSERT INTO research_groups (id,code,name,visibility) VALUES ($1,'TESTVIS','Visibility Lab','FPTU_COMMUNITY')",
    [group],
  );
  await client.query(
    "INSERT INTO group_members (group_id,user_id,role) VALUES ($1,$2,'GROUP_LEADER')",
    [group, owner],
  );

  await client.query(
    "INSERT INTO research_projects(id,title,project_type,status,group_id) VALUES ($1,'Synthetic Internal Project','COLLABORATIVE_RESEARCH','IN_PROGRESS',$2)",
    [project, group],
  );
  await client.query(
    "INSERT INTO project_members(project_id,user_id,role,membership_role) VALUES ($1,$2,'CO_PI','PROJECT_LEADER'),($1,$3,'CO_PI','MEMBER')",
    [project, owner, reader],
  );

  await client.query(
    "INSERT INTO research_outputs(id,owner_id,created_by,audience,scope_type,scope_project_id,scope_group_id) VALUES ($1,$2,$2,group_default_audience($4),'PROJECT',$3,$4)",
    [output, owner, project, group],
  );

  await client.query(
    "INSERT INTO output_authors(output_id,user_id,author_name_string,author_order) VALUES ($1,$2,'Test Owner',1)",
    [output, owner],
  );
  await client.query(
    "INSERT INTO output_revisions(id,output_id,revision_no,title,output_type,publication_year,publication_status,created_by) VALUES ($1,$2,1,'Public work','ARTICLE',2023,'PUBLISHED',$3)",
    [revision, output, owner],
  );
  const cited = await attachPdf(
    client,
    owner,
    output,
    revision,
    'Cited study.',
  );
  const other = await attachPdf(
    client,
    owner,
    output,
    revision,
    'Other attachment.',
  );
  await client.query(
    'UPDATE output_revisions SET released_at=now(), released_by=$2 WHERE id=$1',
    [revision, owner],
  );
  await client.query(
    "UPDATE research_outputs SET current_release_id=$2,sharing_status='SHARED',first_shared_at=now() WHERE id=$1",
    [output, revision],
  );
  const pdf = new AssistantPdf(db);
  const works = [{ kind: 'OUTPUT', id: output, revision }];
  const available = async (required) =>
    (await pdf.available(reader, works, required)).has(output);
  const pinned = await pdf.passages(reader, works, 'study');
  const first = pinned.find((row) => row.extraction === cited);
  const second = pinned.find((row) => row.extraction === other);
  assert.ok(first && second);
  assert.equal(await available([first, second]), true);
  await client.query(
    "UPDATE article_full_text_chunks SET content='Updated measurements.' WHERE extraction_id=$1",
    [cited],
  );
  assert.equal(await available([first]), false);
  await client.query(
    "INSERT INTO article_full_text_chunks(extraction_id,page_number,chunk_no,text_source,content) VALUES ($1,5,1,'embedded','Other page')",
    [cited],
  );
  await client.query(
    "UPDATE article_full_text_chunks SET content=' ' WHERE extraction_id=$1 AND page_number=2",
    [cited],
  );
  assert.equal(await available(), true);
  assert.equal(await available([second]), true);
  assert.equal(await available([first]), false);
  assert.equal(await available([first, second]), false);
  console.log(
    'PASS changed text, another page or readable file cannot replace a cited passage',
  );

  const outputs = new OutputsService(db);
  const title = async () =>
    (await outputs.visibleOutputDetails(reader, [output]))[0].projectTitle;
  assert.equal(await title(), 'Synthetic Internal Project');
  await client.query(
    'DELETE FROM project_members WHERE project_id=$1 AND user_id=$2',
    [project, reader],
  );
  assert.equal(await title(), null);
  await client.query(
    'INSERT INTO group_members (group_id,user_id) VALUES ($1,$2)',
    [group, reader],
  );
  assert.equal(await title(), 'Synthetic Internal Project');
  await client.query(
    'UPDATE group_members SET archived_at=now() WHERE group_id=$1 AND user_id=$2',
    [group, reader],
  );
  assert.equal(await title(), null);
  console.log('PASS public work and independent project membership');
  const field = randomUUID(),
    subfield = randomUUID(),
    topic = randomUUID();
  await client.query(
    "INSERT INTO research_fields(id,name,source) VALUES($1,'Visibility field','LOCAL')",
    [field],
  );
  await client.query(
    "INSERT INTO research_subfields(id,field_id,name,source) VALUES($1,$2,'Visibility subfield','LOCAL')",
    [subfield, field],
  );
  await client.query(
    "INSERT INTO research_topics(id,subfield_id,name,source,created_by) VALUES($1,$2,'Acoustic Metrology','LOCAL',$3)",
    [topic, subfield, owner],
  );
  await client.query(
    "INSERT INTO group_directions(group_id,title,topic_id) VALUES($1,'Testing speakers',$2),($1,'Rainfall distribution',NULL)",
    [group, topic],
  );

  const lists = new AssistantList(db);
  const search = new AssistantSearch(undefined, undefined, outputs, lists, db);
  const listing = {
    entity: 'groups',
    order: 'newest',
    offset: 0,
    limit: 10,
    seed: randomUUID(),
    fromYear: null,
    toYear: null,
    hasPdf: null,
    status: null,
    keyword: null,
  };
  const groups = (keyword) => lists.sources(reader, { ...listing, keyword });
  const visible = await groups('Visibility Lab');
  const directions = async () =>
    (await search.groupDetails(reader, visible))[0].directions.join(' ');
  assert.equal((await groups('Acoustic Metrology')).length, 1);
  assert.equal((await groups('Rainfall distribution')).length, 1);
  assert.match(await directions(), /Testing speakers/);
  assert.match(await directions(), /Acoustic Metrology/);
  await client.query(
    'UPDATE group_directions SET archived_at=now() WHERE group_id=$1 AND topic_id=$2',
    [group, topic],
  );
  assert.deepEqual(await groups('Acoustic Metrology'), []);
  assert.equal(await directions(), 'Rainfall distribution');
  console.log('PASS active directions with and without a topic');
  const posting = randomUUID();
  await client.query(
    "INSERT INTO research_opportunities(id,group_id,opportunity_kind,creator_id,title,description) VALUES ($1,$2,'RESEARCH_COLLABORATION',$3,'Calibrate devices','Synthetic recruitment')",
    [posting, group, owner],
  );
  await client.query(
    "UPDATE research_opportunities SET status='OPEN',application_deadline='2099-01-07 00:30:00+07' WHERE id=$1",
    [posting],
  );
  const roster = async () =>
    (await search.groupDetails(reader, visible))[0].members;
  // The reader left the group above.
  assert.deepEqual(await roster(), [{ name: 'Test Owner', leads: true }]);
  await client.query(
    'UPDATE group_members SET archived_at=NULL WHERE group_id=$1 AND user_id=$2',
    [group, reader],
  );
  assert.deepEqual(await roster(), [
    { name: 'Test Owner', leads: true },
    { name: 'Test Reader', leads: false },
  ]);
  await client.query(
    'UPDATE group_members SET archived_at=now() WHERE group_id=$1 AND user_id=$2',
    [group, reader],
  );
  console.log('PASS active members of a lab by name, leaders first');

  const analytics = new AssistantAnalytics(db);
  const count = (plan) =>
    analytics.run(reader, {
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
      ...plan,
    });
  const everything = await count({});
  const byLab = await count({ groupBy: 'group' });
  assert.equal(everything.total, 2);
  assert.equal(byLab.total, everything.total);
  assert.equal(byLab.ungrouped, 1);
  assert.deepEqual(
    byLab.rows.map((row) => [row.label, row.count]),
    [['Visibility Lab', 1]],
  );
  for (const groupBy of ['year', 'author', 'type'])
    assert.equal((await count({ groupBy })).total, everything.total);
  const oneLab = await count({ groupBy: 'group', groupName: 'Visibility Lab' });
  assert.deepEqual([oneLab.total, oneLab.ungrouped], [1, 0]);
  const often = await count({ groupBy: 'group', minimum: 2 });
  assert.equal(often.total, 0);
  await count({ groupBy: 'author', activeProject: true });
  console.log('PASS papers without a lab count in the total by lab');

  const opportunities = (status) =>
    lists.sources(reader, { ...listing, entity: 'opportunities', status });
  const detail = async () =>
    (await search.groupDetails(reader, visible))[0].opportunities[0];
  const opened = await opportunities('OPEN');
  assert.equal(opened[0].id, posting);
  assert.match(opened[0].excerpt, /2099-01-07T00:30:00.*\+07:00/);
  assert.match((await detail()).deadline, /2099-01-07T00:30:00.*\+07:00/);
  await client.query(
    "UPDATE research_opportunities SET application_deadline=application_deadline+interval '2 hours' WHERE id=$1",
    [posting],
  );
  assert.notEqual(
    fingerprint(await opportunities('OPEN')),
    fingerprint(opened),
  );
  assert.match((await detail()).deadline, /T02:30:00/);
  await client.query(
    "UPDATE research_opportunities SET application_deadline=now()-interval '30 seconds' WHERE id=$1",
    [posting],
  );
  assert.deepEqual(await opportunities('OPEN'), []);
  assert.equal((await opportunities('EXPIRED'))[0].id, posting);
  assert.equal((await opportunities(null))[0].id, posting);
  assert.equal((await detail()).status, 'EXPIRED');
  console.log(
    'PASS advertised deadline, replay and expiry before the worker runs',
  );
  const byCreator = await search.sources(reader, {
    scope: 'opportunity',
    q: 'Test Owner',
  });
  assert.deepEqual(
    byCreator.map((row) => row.id),
    [posting],
  );
  assert.doesNotMatch(JSON.stringify(byCreator), /Test Owner|creatorName/);
  const filtered = await lists.sources(reader, {
    ...listing,
    entity: 'opportunities',
    keyword: 'Test Owner',
  });
  assert.deepEqual(
    filtered.map((row) => row.id),
    [posting],
  );
  console.log('PASS creator name is searchable without adding it to evidence');
}

async function check(client, db) {
  const { owner, reader, other, output, grant, extraction } =
    await seed(client);
  const doi = '10.1234/estuary.2023';
  await client.query('UPDATE research_outputs SET doi=$1 WHERE id=$2', [
    doi,
    output,
  ]);
  const lists = new AssistantList(db);
  const search = new AssistantSearch(
    undefined,
    undefined,
    undefined,
    lists,
    db,
  );
  const store = new AssistantStore(db);
  const pdf = new AssistantPdf(db);
  const discovery = new ResearchDiscovery(db, search, pdf);
  const controller = new AssistantController(
    pdf,
    undefined,
    store,
    undefined,
    search,
    discovery,
  );
  const plan = {
    scope: 'ranked',
    q: 'flood',
    order: 'relevance',
    ids: [output],
    vi: false,
    steps: [],
    fromYear: null,
    toYear: null,
    hasPdf: null,
    anchors: [{ criterion: 'Urban', field: 'title', start: 0, length: 5 }],
  };
  const rows = await search.sources(reader, plan);
  assert.equal(rows.length, 1);
  for (const keyword of [
    'Estuary Letters',
    'Northwind Press',
    'Test Owner',
    '2023',
    '.2023',
    'https://doi.org/' + doi,
    '10.1234/other',
  ]) {
    const matches = await lists.sources(reader, {
      entity: 'papers',
      order: 'newest',
      keyword,
      fromYear: null,
      toYear: null,
      status: null,
      hasPdf: null,
      seed: randomUUID(),
      offset: 0,
      limit: 5,
    });
    assert.deepEqual(
      matches.map((m) => m.id),
      keyword.endsWith('other') ? [] : [output],
    );
    const { total } = await new AssistantAnalytics(db).run(reader, {
      metric: 'papers',
      groupBy: 'none',
      keyword,
      fromYear: null,
      toYear: null,
      minimum: 1,
      limit: 5,
      activeProject: false,
      groupName: null,
      authorName: null,
    });
    assert.equal(total, matches.length, 'count and list differ: ' + keyword);
  }
  console.log('PASS released metadata and exact DOI filtering');
  const passages = await pdf.readPassages(
    reader,
    rows,
    'measurements',
    new AbortController().signal,
  );
  assert.equal(passages.rows.length, 1);
  const { id } = await store.create(reader, 'Synthetic replay');
  const { messageId } = await store.start(
    reader,
    id,
    { requestId: randomUUID(), content: 'Read the paper' },
    'fixture',
  );
  const answer = '18 measurements [1]';
  await store.finish(reader, messageId, {
    status: 'complete',
    content:
      EVIDENCE_PREFIX +
      JSON.stringify({
        plan,
        answer,
        digest: fingerprint(rows),
        agentPdf: {
          indices: [1],
          passageHashes: passages.hashes,
          passageDigest: passagesDigest(passages.rows),
        },
        recordDraft: {
          title: 'Measurement study',
          evidence: '18 measurements',
        },
      }),
  });
  const view = () => controller.evidence(reader, messageId);
  const changed = { notice: 'changed', sources: [], answer: '' };
  const original = await view();
  assert.equal(original.answer, answer);
  assert.equal(original.recordDraft.evidence, '18 measurements');
  assert.equal(original.sources[0].pdfAvailable, true);
  await assert.rejects(
    controller.evidence(other, messageId),
    (e) => e.getStatus() === 404,
  );
  const update =
    'UPDATE article_full_text_chunks SET content=$1 WHERE extraction_id=$2';
  await client.query(update, [
    'The survey now reports 99 measurements.',
    extraction,
  ]);
  assert.deepEqual(await view(), changed);
  await client.query(update, [passages.rows[0].text, extraction]);
  assert.equal((await view()).answer, answer);
  await client.query(
    'UPDATE file_access_grants SET revoked_at=now(),revoked_by=$2 WHERE id=$1',
    [grant, owner],
  );
  assert.deepEqual(await search.sources(reader, plan), rows);
  assert.deepEqual(await view(), changed);
  console.log(
    'PASS ranked saved answer, draft, cross-owner 404, edit, restore and revoked PDF with unchanged metadata',
  );
  await checkVisibility(client, db, owner, reader);
}
if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== '--temporary')
    throw Error('Require --temporary');
  try {
    await withTemporaryWorkspaceDb(check);
  } catch (e) {
    console.error(
      'Replay check failed',
      e.name,
      e.code,
      e.meta?.code,
      e.stack
        ?.split('\n')
        .filter((l) => l.includes('at ') && l.includes('assistant'))
        .slice(0, 4),
    );
    process.exitCode = 1;
  }
}
