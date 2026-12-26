// Build the API, then opt in with --temporary. No model or dev DB is used.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTemporaryWorkspaceDb } from './test-research-workspaces-db.mjs';

async function check(client, db) {
  const { AssistantStore } =
    await import('../dist/modules/assistant/assistant-store.js');
  const { ResearchMeter } =
    await import('../dist/modules/assistant/research-model.js');
  const { SystemLimitException } =
    await import('../dist/modules/assistant/assistant-reservations.js');
  const store = new AssistantStore(db);
  const actors = Array.from({ length: 8 }, () => randomUUID());
  const threads = [];
  for (const [index, actor] of actors.entries()) {
    await client.query(
      `INSERT INTO users(id,user_type,email,full_name,department_unit)
       VALUES ($1,'FACULTY',$2,'Fixture','Synthetic')`,
      [actor, 'fixture' + index + '@example.invalid'],
    );
    threads.push((await store.create(actor, 'Synthetic')).id);
  }
  // Exclude both neighbouring months. Widen the race window so removing
  // either lock admits extra requests under simultaneous transactions.
  await client.query(
    `INSERT INTO assistant_usage(owner_id, request_id, model, created_at)
     VALUES ($1, gen_random_uuid(), 'fixture', now() - interval '1 month'),
            ($1, gen_random_uuid(), 'fixture', now() + interval '1 month')`,
    [actors[0]],
  );
  await client.query(`
    CREATE FUNCTION slow_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.08); RETURN NEW; END
    $$;
    CREATE TRIGGER slow_reservation BEFORE INSERT ON assistant_usage
      FOR EACH ROW EXECUTE FUNCTION slow_insert();
  `);
  const policy = { allowed: true, systemLimit: 3 };
  const meter = new ResearchMeter(db, {
    policy: () => policy,
    researchModel: () => ({ name: 'fixture', model: {} }),
  });
  let executions = 0;
  const workspace = (i) =>
    meter.stage(
      actors[i],
      randomUUID(),
      false,
      async () => {},
      async () => {
        executions++;
      },
    );
  const chat = (i) =>
    store.start(
      actors[i],
      threads[i],
      { requestId: randomUUID(), content: 'Synthetic question' },
      'fixture',
      'fixture',
      policy.monthlyLimit,
      policy.systemLimit,
    );
  const globalRace = await Promise.allSettled(
    actors.map((_, i) => (i % 2 ? workspace(i) : chat(i))),
  );
  const rejected = globalRace.filter((result) => result.status === 'rejected');
  assert.equal(rejected.length, actors.length - policy.systemLimit);
  for (const result of rejected)
    assert.ok(result.reason instanceof SystemLimitException);
  assert.equal(
    executions,
    globalRace.filter((r, i) => i % 2 && r.status === 'fulfilled').length,
  );
  assert.equal(await db.assistant_usage.count(), 2 + policy.systemLimit);
  assert.equal(
    await db.assistant_messages.count(),
    (policy.systemLimit - executions) * 2,
  );
  const unused = globalRace.findIndex((r) => r.status === 'rejected');
  assert.deepEqual(await store.usage(actors[unused], 1, policy.systemLimit), {
    monthlyLimit: 1,
    monthlyUsed: 0,
    systemLimitReached: true,
    inputTokens: 0,
    outputTokens: 0,
    unknownCalls: 0,
    unpricedCalls: 0,
  });
  console.log(
    'Global cap: 3 of 8 concurrent Chat/Workspace turns accepted across accounts.',
  );

  policy.systemLimit = undefined;
  policy.monthlyLimit = 1;
  const ownerRace = await Promise.allSettled([workspace(unused), chat(unused)]);
  assert.equal(ownerRace.filter((r) => r.status === 'fulfilled').length, 1);
  const error = ownerRace.find((r) => r.status === 'rejected').reason;
  assert.equal(error.getStatus(), 429);
  assert.ok(!(error instanceof SystemLimitException));
  const usage = await store.usage(actors[unused], 1);
  assert.equal(usage.monthlyUsed, 1);
  assert.equal(usage.unknownCalls, 1);
  assert.ok(!('systemLimitReached' in usage));
  console.log(
    'Owner cap: 1 of 2 simultaneous turns accepted. Unknown usage retained.',
  );
}

if (
  import.meta.main &&
  process.argv.length === 3 &&
  process.argv[2] === '--temporary'
) {
  try {
    await withTemporaryWorkspaceDb(check);
  } catch (error) {
    console.error(
      'Reservation test failed',
      error.name,
      error.code ?? '',
      error.stack
        ?.split('\n')
        .filter((s) => s.includes('test-assistant-reservations.mjs:'))
        .slice(0, 2),
    );
    process.exitCode = 1;
  }
  // Start only after the database and container cleanup has finished. A
  // leaked driver handle must fail the CLI instead of blocking CI indefinitely.
  setTimeout(() => {
    console.error(
      'Reservation test did not exit',
      process.getActiveResourcesInfo(),
    );
    process.exit(1);
  }, 5000).unref();
} else if (import.meta.main)
  console.log('Explicit --temporary required. No database opened.');
