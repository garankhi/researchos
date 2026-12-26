// Run after building database, worker and API. The dev URL supplies only local
// connection settings. All fixtures and the new migration go into a fresh DB.
import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const name = "ros_pdf7_" + randomUUID().replaceAll("-", "");
let stage = "validate local connection";
const actor = randomUUID();
const work = {
  id: randomUUID(),
  revision: randomUUID(),
  kind: "OUTPUT",
  title: "Example",
  excerpt: "",
};
const migration = new URL(
  "../prisma/migrations/20261216110000_article_pdf_embeddings/migration.sql",
  import.meta.url,
);

async function seed(db) {
  await db.query(`
    CREATE TABLE research_outputs(id uuid PRIMARY KEY, current_release_id uuid);
    CREATE TABLE output_revisions(id uuid PRIMARY KEY, output_id uuid, output_type text, released_at timestamptz);
    CREATE TABLE output_files(id uuid PRIMARY KEY, output_id uuid, is_available boolean, mime_type text);
    CREATE TABLE output_revision_files(revision_id uuid, output_id uuid, file_id uuid);
    CREATE TABLE article_full_text_extractions(id uuid PRIMARY KEY, file_id uuid, status text);
    CREATE TABLE article_full_text_chunks(extraction_id uuid, page_number int, chunk_no int, content text, text_source text,
      content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple',content)) STORED,
      PRIMARY KEY(extraction_id,page_number,chunk_no));
    CREATE FUNCTION can_view_output(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
    CREATE FUNCTION can_view_output_file(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT $1='${actor}'::uuid$$;

    INSERT INTO research_outputs VALUES ('${work.id}','${work.revision}');
    INSERT INTO output_revisions SELECT current_release_id,id,'ARTICLE',now() FROM research_outputs;
    INSERT INTO output_files SELECT gen_random_uuid(),id,true,'application/pdf' FROM research_outputs;
    INSERT INTO output_revision_files SELECT '${work.revision}',output_id,id FROM output_files;
    INSERT INTO article_full_text_extractions SELECT gen_random_uuid(),id,'INDEXED' FROM output_files;
    INSERT INTO article_full_text_chunks SELECT id,1,1,repeat('solar ',240),'embedded' FROM article_full_text_extractions;
    INSERT INTO article_full_text_chunks SELECT id,2,1,'local weather data','ocr' FROM article_full_text_extractions;
  `);
  await db.query(await readFile(migration, "utf8"));
}

async function exercise(db) {
  const { PrismaService, pdfIndexVersion } = await import("../dist/index.js");
  const { PdfEmbeddingIndexService } =
    await import("../../../apps/worker/dist/modules/jobs/pdf-embedding-index.service.js");
  const { AssistantPdf } =
    await import("../../../apps/api/dist/modules/assistant/assistant-pdf.js");
  const client = new PrismaService();
  const originalFetch = globalThis.fetch;
  let digest = "a".repeat(64);
  const batches = [];
  let beforeResponse;
  globalThis.fetch = async (url, options) => {
    assert.equal(url.origin, process.env.ASSISTANT_EMBEDDING_URL);
    if (url.pathname === "/api/tags")
      return Response.json({
        models: [{ name: process.env.ASSISTANT_EMBEDDING_MODEL, digest }],
      });
    assert.equal(url.pathname, "/api/embed");
    const { input } = JSON.parse(options.body);
    batches.push(input);
    if (beforeResponse) await beforeResponse();
    return Response.json({
      embeddings: input.map(() => [1, ...Array(1023).fill(0)]),
    });
  };
  const count = async (where = "true") =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM article_pdf_embeddings WHERE " + where,
      )
    ).rows[0].n;
  const search = (api, reader = actor) =>
    api.semantic(reader, [work], "solar", AbortSignal.timeout(5000));
  try {
    stage = "verify Prisma target";
    assert.equal(
      (await client.$queryRaw`SELECT current_database() AS name`)[0].name,
      name,
    );
    stage = "reconcile";
    const worker = new PdfEmbeddingIndexService(client);
    await worker.reconcile(pdfIndexVersion(digest));
    assert.equal(await count(), 3);
    stage = "respect active lease";
    await db.query(
      "UPDATE article_pdf_embeddings SET lease_token=gen_random_uuid(),next_attempt_at=now()+interval '5 minutes' WHERE page_number=2",
    );
    assert.equal(await worker.maintain(), true);
    assert.equal(await count("vector IS NOT NULL"), 2);
    assert.equal(await worker.maintain(), false);
    stage = "resume expired lease";
    await db.query(
      "UPDATE article_pdf_embeddings SET next_attempt_at=now()-interval '1 second' WHERE page_number=2",
    );
    const restarted = new PdfEmbeddingIndexService(client);
    assert.equal(await restarted.maintain(), true);
    assert.equal(await restarted.maintain(), false);
    assert.equal(
      await count("octet_length(vector)=4096 AND lease_token IS NULL"),
      3,
    );
    assert.equal(batches.flat().length, 3);
    stage = "restart with persisted vectors";
    batches.length = 0;
    const first = await search(new AssistantPdf(client));
    const api = new AssistantPdf(client);
    const second = await search(api);
    assert.equal(first?.rows.length, 2);
    assert.deepEqual(second?.hashes, first.hashes);
    assert.equal(batches.flat().length, 2);
    assert.ok(batches.flat().every((text) => text.startsWith("Instruct:")));
    stage = "file denied";
    assert.equal((await search(api, randomUUID()))?.rows.length ?? 0, 0);
    assert.deepEqual(await api.replay(randomUUID(), [work], first.hashes), []);
    assert.equal(batches.flat().length, 2);
    stage = "missing index during rollout";
    await db.query(
      "ALTER TABLE article_pdf_embeddings RENAME TO pending_index",
    );
    assert.equal(await search(api), undefined);
    assert.equal((await api.passages(actor, [work], "solar")).length, 2);
    assert.deepEqual(await api.passages(randomUUID(), [work], "solar"), []);
    assert.equal(batches.flat().length, 2);
    await db.query(
      "ALTER TABLE pending_index RENAME TO article_pdf_embeddings",
    );
    stage = "content replacement";
    await db.query(
      "UPDATE article_full_text_chunks SET content='revised weather data' WHERE page_number=2",
    );
    assert.deepEqual(await api.replay(actor, [work], first.hashes), []);
    assert.equal(await search(api), undefined);
    await restarted.reconcile(pdfIndexVersion(digest));
    assert.equal(await count("vector IS NULL"), 1);
    assert.equal(await restarted.maintain(), true);
    stage = "model replacement";
    digest = "b".repeat(64);
    assert.equal(await search(api), undefined);
    await restarted.reconcile(pdfIndexVersion(digest));
    assert.equal(await count("vector IS NULL"), 3);
    stage = "backoff for failed local model";
    beforeResponse = async () => {
      throw Error("synthetic failure");
    };
    await assert.rejects(restarted.maintain(), /batch failed/);
    assert.equal(
      await count(
        "lease_token IS NULL AND attempts=1 AND next_attempt_at>now()",
      ),
      2,
    );
    await db.query("UPDATE article_pdf_embeddings SET next_attempt_at=now()");
    stage = "simultaneous worker claims";
    beforeResponse = undefined;
    batches.length = 0;
    const other = new PdfEmbeddingIndexService(client);
    await Promise.all([restarted.maintain(), other.maintain()]);
    assert.equal(await count("vector IS NOT NULL"), 3);
    assert.equal(batches.flat().length, 3);
    stage = "reject invalid vector length";
    await assert.rejects(
      db.query("UPDATE article_pdf_embeddings SET vector=decode('00','hex')"),
      { code: "23514" },
    );
    stage = "ignore late results after a claim is replaced";
    await db.query(
      "UPDATE article_pdf_embeddings SET vector=NULL,next_attempt_at=now() WHERE page_number=2",
    );
    beforeResponse = async () => {
      await db.query(
        "UPDATE article_pdf_embeddings SET lease_token=gen_random_uuid() WHERE page_number=2",
      );
    };
    assert.equal(await restarted.maintain(), true);
    assert.equal(await count("vector IS NULL"), 1);
    beforeResponse = undefined;
    stage = "cascade and withdrawal";
    await db.query("DELETE FROM article_full_text_chunks WHERE page_number=1");
    assert.equal(await count(), 1);
    await db.query("UPDATE research_outputs SET current_release_id=NULL");
    await restarted.reconcile(pdfIndexVersion(digest));
    assert.equal(await count(), 0);
  } finally {
    globalThis.fetch = originalFetch;
    await client.$disconnect();
  }
}

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  assert.ok(["postgresql:", "postgres:"].includes(url.protocol));
  assert.equal(url.pathname, "/researchos");
  url.search = "";
  url.pathname = "/postgres";
  const connect = () =>
    new pg.Client({
      connectionString: url.href,
      connectionTimeoutMillis: 5000,
      statement_timeout: 15000,
    });
  const admin = connect();
  let created = false;
  try {
    stage = "create scratch database";
    await admin.connect();
    await admin.query("CREATE DATABASE " + name + " TEMPLATE template0");
    created = true;
    url.pathname = "/" + name;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      ASSISTANT_PDF_INDEX: "true",
      ASSISTANT_PDF_SEMANTIC: "true",
      ASSISTANT_EMBEDDING_URL: "http://127.0.0.1:11434",
      ASSISTANT_EMBEDDING_MODEL: "qwen3-embedding:0.6b",
    });
    const db = connect();
    try {
      stage = "apply fixture and migration";
      await db.connect();
      assert.equal(
        (await db.query("SELECT current_database() AS name")).rows[0].name,
        name,
      );
      await seed(db);
      await exercise(db);
    } finally {
      await db.end();
    }
  } finally {
    try {
      if (created)
        await admin
          .query("DROP DATABASE " + name + " WITH (FORCE)")
          .catch((error) => {
            stage = "drop scratch database " + name;
            throw error;
          });
    } finally {
      await admin.end();
    }
  }
  console.log(
    "Temporary PostgreSQL migration, leases, restart, permission, replacement and cleanup passed.",
  );
}

main().catch((error) => {
  console.error(
    "PDF index check failed at",
    stage,
    error.code ?? error.name,
    error.meta?.code ?? "",
    error.stack
      ?.split("\n")
      .find((line) => line.includes("test-pdf-index.mjs:"))
      ?.match(/:\d+:\d+/)?.[0] ?? "",
  );
  process.exitCode = 1;
});
