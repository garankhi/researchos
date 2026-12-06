import 'reflect-metadata';
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { resolveEnvFilePaths } from '@researchos/config';
import {
  BackgroundJobsService,
  PrismaService,
  type Prisma,
} from '@researchos/database';
import {
  BACKGROUND_QUEUE,
  DEAD_LETTER_QUEUE,
  DIGEST_QUEUE,
  DIGEST_SEND_JOB,
  RESEARCH_UPDATES_QUEUE,
  backgroundTransportId,
  createQueueOptions,
} from '@researchos/queue';
import { Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DIGEST_SCHEDULER_JOB,
  DIGEST_SCHEDULER_QUEUE,
  DigestScheduler,
} from '../../worker/dist/modules/notifications/digest-scheduler.service.js';
import type {
  MailMessage,
  MailOutcome,
} from '../../worker/dist/modules/notifications/mail-provider.js';
import { JobStatusService } from '../dist/modules/jobs/job-status.service.js';
import { DigestService } from '../dist/modules/digest/digest.service.js';

const workspace = resolve(import.meta.dirname, '../../..');
const accepted = {
  accepted: true,
  messageId: 'fixture-message',
} satisfies MailOutcome;

describe('digest sender: PostgreSQL → outbox → Redis → standalone worker', () => {
  const prefix = `digest-e2e-${randomUUID()}`;
  const database = prefix.replaceAll('-', '_');
  type Request = MailMessage & { requestId: number };
  const received: Request[] = [];
  const originalPrefix = process.env.QUEUE_PREFIX;
  let admin: PrismaService;
  let prisma: PrismaService;
  let jobs: BackgroundJobsService;
  let databaseUrl: string;
  let queue: Queue;
  let backgroundQueue: Queue;
  let researchUpdatesQueue: Queue;
  let schedulerQueue: Queue;
  let dlq: Queue;
  let worker: ChildProcess | undefined;
  let created = false;
  let workerOutput = '';
  let author: string;
  let publicOutput: string;
  let privateOutput: string;
  let draftOutput: string;
  let projectEvent: string;

  beforeAll(async () => {
    await ConfigModule.forRoot({
      envFilePath: resolveEnvFilePaths(resolve(workspace, 'apps/api')),
    });
    const originalUrl = process.env.DATABASE_URL!;
    const url = new URL(originalUrl);
    url.pathname = `/${database}`;
    databaseUrl = url.href;
    admin = new PrismaService();
    // The test database is disposable because released revisions and terminal
    // digest items are intentionally immutable in the normal schema.
    await admin.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
    created = true;
    await admin.$executeRawUnsafe(
      `ALTER DATABASE "${database}" SET researchos.research_updates_queue_prefix = '${prefix}'`,
    );
    process.env.DATABASE_URL = databaseUrl;
    try {
      prisma = new PrismaService();
    } finally {
      process.env.DATABASE_URL = originalUrl;
    }
    const schema = await readFile(
      resolve(workspace, 'docs/database/ResearchOS.sql'),
      'utf8',
    );
    const sql = schema.replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, '');
    await prisma.$executeRawUnsafe(
      `DO $fixture$ BEGIN EXECUTE $schema$${sql}$schema$; END $fixture$;`,
    );
    process.env.QUEUE_PREFIX = prefix;
    jobs = new BackgroundJobsService(prisma);
    const options = createQueueOptions(process.env.REDIS_URL!, prefix);
    queue = new Queue(DIGEST_QUEUE, options);
    backgroundQueue = new Queue(BACKGROUND_QUEUE, options);
    researchUpdatesQueue = new Queue(RESEARCH_UPDATES_QUEUE, options);
    schedulerQueue = new Queue(DIGEST_SCHEDULER_QUEUE, options);
    dlq = new Queue(DEAD_LETTER_QUEUE, options);

    await startWorker();
    author = await createUser();
    publicOutput = await createOutput(
      '<b>Released & "$&"</b>',
      'FPTU_COMMUNITY',
    );
    privateOutput = await createOutput('Private work', 'PRIVATE');
    draftOutput = await createOutput('Unreleased draft');
    const project = await prisma.research_projects.create({
      data: {
        title: 'Unsupported project',
        project_type: 'COLLABORATIVE_RESEARCH',
      },
    });
    await prisma.project_members.create({
      data: {
        project_id: project.id,
        user_id: author,
        role: 'CO_PI' as const,
        membership_role: 'PROJECT_LEADER' as const,
      },
    });
    projectEvent = (
      await prisma.research_updates.create({
        data: {
          event_key: randomUUID(),
          event_type: 'PROJECT_UPDATED',
          actor_id: author,
          project_id: project.id,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await stopWorker();
    await queue?.obliterate({ force: true });
    await backgroundQueue?.obliterate({ force: true });
    await researchUpdatesQueue?.obliterate({ force: true });
    await schedulerQueue?.obliterate({ force: true });
    await dlq?.obliterate({ force: true });
    await queue?.close();
    await backgroundQueue?.close();
    await researchUpdatesQueue?.close();
    await schedulerQueue?.close();
    await dlq?.close();
    await prisma?.$disconnect();
    if (created) await admin.$executeRawUnsafe(`DROP DATABASE "${database}"`);
    await admin?.$disconnect();
    if (originalPrefix === undefined) delete process.env.QUEUE_PREFIX;
    else process.env.QUEUE_PREFIX = originalPrefix;
  });

  function launchWorker(entry: string, smtpEnabled: boolean) {
    const child = fork(resolve(workspace, entry), {
      cwd: workspace,
      execArgv: [],
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        QUEUE_PREFIX: prefix,
        DIGEST_SMTP_ENABLED: String(smtpEnabled),
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    child.stderr?.on('data', (data: Buffer) => {
      workerOutput += data.toString();
    });
    return child;
  }

  async function startWorker() {
    worker = launchWorker('apps/worker/test/fixtures/digest-worker.mjs', true);
    worker.on('message', (mail) => received.push(mail as Request));
    await vi.waitFor(
      async () => {
        expect(await queue.getWorkersCount(), workerOutput).toBeGreaterThan(0);
      },
      { timeout: 15_000 },
    );
  }

  async function stopWorker() {
    if (worker) await killWorker(worker);
    worker = undefined;
  }

  async function killWorker(child: ChildProcess) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }

  async function createUser(type: 'FACULTY' | 'STAFF' = 'FACULTY') {
    const id = randomUUID();
    await prisma.users.create({
      data: {
        id,
        user_type: type,
        email: `${id}@example.test`,
        full_name: 'Digest fixture',
        department_unit: 'Testing',
      },
    });
    return id;
  }

  async function createOutput(
    title: string,
    audience?: 'PRIVATE' | 'FPTU_COMMUNITY',
    groupId?: string,
    topicId?: string,
  ) {
    const output = await prisma.research_outputs.create({
      data: {
        owner_id: author,
        created_by: author,
        audience,
        ...(groupId ? { scope_type: 'GROUP', scope_group_id: groupId } : {}),
      },
    });
    const timestamp = new Date();
    const revision = await prisma.output_revisions.create({
      data: {
        output_id: output.id,
        revision_no: 1,
        title,
        created_by: author,
        ...(audience && !topicId
          ? {
              created_at: timestamp,
              released_by: author,
              released_at: timestamp,
            }
          : {}),
      },
    });
    if (audience) {
      if (topicId) {
        await prisma.output_topics.create({
          data: {
            output_id: output.id,
            revision_id: revision.id,
            topic_id: topicId,
            added_by: author,
          },
        });
        await prisma.output_revisions.update({
          where: { id: revision.id },
          data: { released_by: author, released_at: new Date() },
        });
      }
      await prisma.research_outputs.update({
        where: { id: output.id },
        data: {
          sharing_status: 'SHARED',
          first_shared_at: new Date(),
          current_release_id: revision.id,
        },
      });
      const event = await vi.waitFor(
        async () => {
          const published = await prisma.research_updates.findFirst({
            where: { output_id: output.id },
          });
          expect(published, workerOutput).not.toBeNull();
          return published!;
        },
        { timeout: 8_000 },
      );
      return event.id;
    }
    return (
      await prisma.research_updates.create({
        data: {
          event_key: randomUUID(),
          event_type: 'OUTPUT_SHARED',
          actor_id: author,
          output_id: output.id,
          revision_id: revision.id,
        },
      })
    ).id;
  }

  async function prepare(
    tx: Prisma.TransactionClient,
    userId: string,
    events: string[],
  ) {
    const now = Date.now();
    const delivery = await tx.digest_deliveries.create({
      data: {
        user_id: userId,
        period_start: new Date(now - 604_800_000),
        period_end: new Date(now),
      },
    });
    for (const event of events) {
      await tx.$executeRaw`INSERT INTO digest_items (delivery_id, event_id, content_snapshot) VALUES (${delivery.id}::uuid, ${event}::uuid, '{"title":"stale private snapshot"}'::jsonb)`;
    }
    const job = await jobs.submitInTransaction(
      tx,
      userId,
      DIGEST_SEND_JOB,
      delivery.id,
      { deliveryId: delivery.id },
    );
    return { delivery, job };
  }

  async function fixture(language?: string, events = [publicOutput]) {
    const user = await createUser();
    await prisma.digest_preferences.create({
      data: { user_id: user, enabled: true, language },
    });
    return prisma.$transaction((tx) => prepare(tx, user, events));
  }

  function status(id: string) {
    return prisma.digest_deliveries.findUniqueOrThrow({ where: { id } });
  }

  async function waitStatus(id: string, expected: string) {
    await expect
      .poll(async () => (await status(id)).status, {
        timeout: 8_000,
        message: workerOutput,
      })
      .toBe(expected);
    return status(id);
  }

  async function waitMail(index: number) {
    await expect
      .poll(() => received.length, { timeout: 8_000, message: workerOutput })
      .toBeGreaterThan(index);
    return received[index]!;
  }

  function respond(index: number, outcome: MailOutcome) {
    worker!.send({ requestId: received[index]!.requestId, outcome });
  }

  async function releaseBackoff(deliveryId: string, jobId: string) {
    await prisma.digest_deliveries.update({
      where: { id: deliveryId },
      data: { next_attempt_at: new Date(0) },
    });
    await prisma.outbox.updateMany({
      where: { job_id: jobId, destination: 'WORK' },
      data: { dispatched_at: new Date(0) },
    });
  }

  async function waitForDatabaseLock(queryFragment: string) {
    await expect
      .poll(
        async () => {
          const [row] = await prisma.$queryRaw<[{ blocked: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
            AND query LIKE ${`%${queryFragment}%`}
        ) AS blocked
      `;
          return row.blocked;
        },
        { timeout: 3_000 },
      )
      .toBe(true);
  }

  it('stages and sends one permission-filtered weekly digest with merged follow reasons', async () => {
    await expect(
      schedulerQueue.getJobScheduler(DIGEST_SCHEDULER_JOB),
    ).resolves.toBeTruthy();
    const index = received.length;
    const digest = new DigestService(prisma);
    const recipient = await createUser();
    const disabled = await createUser();
    const empty = await createUser();
    const group = await prisma.research_groups.create({
      data: { name: 'Weekly research group', code: 'DIGEST' },
    });
    await prisma.group_members.create({
      data: {
        group_id: group.id,
        user_id: author,
        role: 'GROUP_LEADER' as const,
      },
    });
    const field = await prisma.research_fields.create({
      data: { name: 'Digest field', source: 'LOCAL' },
    });
    const subfield = await prisma.research_subfields.create({
      data: { name: 'Digest subfield', source: 'LOCAL', field_id: field.id },
    });
    const topic = await prisma.research_topics.create({
      data: {
        name: 'Digest topic',
        subfield_id: subfield.id,
        created_by: author,
      },
    });
    const eventId = await createOutput(
      'Weekly selected work',
      'FPTU_COMMUNITY',
      group.id,
      topic.id,
    );
    const published = await prisma.research_updates.findUniqueOrThrow({
      where: { id: eventId },
    });
    const hidden = await prisma.research_updates.findUniqueOrThrow({
      where: { id: privateOutput },
    });
    const periodStart = new Date('2026-03-02T05:00:00Z');
    const periodEnd = new Date('2026-03-09T04:00:00Z');

    async function addEvent(
      source: typeof published,
      occurredAt: Date,
      type: 'OUTPUT_SHARED' | 'OUTPUT_REVISION_RELEASED',
    ) {
      return prisma.research_updates.create({
        data: {
          event_key: randomUUID(),
          event_type: type,
          actor_id: author,
          output_id: source.output_id,
          revision_id: source.revision_id,
          occurred_at: occurredAt,
        },
      });
    }

    await addEvent(published, periodStart, 'OUTPUT_SHARED');
    const latest = await addEvent(
      published,
      new Date(periodEnd.getTime() - 1),
      'OUTPUT_REVISION_RELEASED',
    );
    await addEvent(published, periodEnd, 'OUTPUT_REVISION_RELEASED');
    await addEvent(hidden, periodStart, 'OUTPUT_SHARED');

    const follows = [
      { entity_type: 'RESEARCHER', entity_id: author },
      { entity_type: 'GROUP', entity_id: group.id },
      { entity_type: 'TOPIC', entity_id: topic.id },
    ] as const;
    await prisma.user_follows.createMany({
      data: [
        ...follows.map((follow) => ({ ...follow, follower_id: recipient })),
        { ...follows[0], follower_id: disabled },
        { entity_type: 'RESEARCHER', entity_id: disabled, follower_id: empty },
      ],
    });
    await expect(digest.getPreferences(disabled)).resolves.toMatchObject({
      enabled: false,
      timezone: 'Asia/Ho_Chi_Minh',
      language: 'vi',
    });
    await expect(
      digest.updatePreferences(recipient, {
        enabled: true,
        timezone: 'America/New_York',
        language: 'en',
      }),
    ).resolves.toMatchObject({
      enabled: true,
      timezone: 'America/New_York',
      language: 'en',
    });
    await digest.updatePreferences(empty, { enabled: true });

    const scheduler = new DigestScheduler(
      prisma,
      jobs,
      schedulerQueue,
      new ConfigService({ QUEUE_PREFIX: prefix }),
    );
    const now = new Date('2026-03-09T16:00:00Z');
    await Promise.all([scheduler.schedule(now), scheduler.schedule(now)]);

    const history = await digest.listDeliveries(recipient, {
      page: 1,
      limit: 20,
    });
    expect(history.meta.total).toBe(1);
    const [delivery] = history.items;
    expect(delivery).toMatchObject({ periodStart, periodEnd });
    expect(
      await prisma.digest_deliveries.count({
        where: { user_id: { in: [disabled, empty] } },
      }),
    ).toBe(0);
    await expect(
      digest.getDelivery(disabled, delivery!.id),
    ).rejects.toMatchObject({ status: 404 });
    const { items } = await digest.getDelivery(recipient, delivery!.id);
    expect(items).toEqual([
      {
        eventId: latest.id,
        subjectType: 'OUTPUT',
        subjectId: published.output_id,
        contentSnapshot: {
          title: 'Weekly selected work',
          revision_id: published.revision_id,
        },
        matchedReasons: expect.arrayContaining(
          follows.map(({ entity_type, entity_id }) => ({
            entityType: entity_type,
            entityId: entity_id,
          })),
        ),
      },
    ]);
    const mail = await waitMail(index);
    expect(mail.html).toContain('Weekly selected work');
    expect(mail.html).toMatch(/Mar 2\s*–\s*8, 2026/);
    expect(mail.html).not.toContain('Private work');
    respond(index, accepted);
    await waitStatus(delivery!.id, 'SENT');
    await scheduler.schedule(now);
    expect(
      await prisma.background_jobs.count({
        where: { owner_id: recipient, kind: DIGEST_SEND_JOB },
      }),
    ).toBe(1);
  });

  it('commits the reference and outbox with the delivery or rolls everything back', async () => {
    const user = await createUser();
    await expect(
      prisma.$transaction(async (tx) => {
        await prepare(tx, user, [publicOutput]);
        throw new Error('rollback fixture');
      }),
    ).rejects.toThrow('rollback fixture');
    expect(
      await prisma.digest_deliveries.count({ where: { user_id: user } }),
    ).toBe(0);
    expect(
      await prisma.background_jobs.count({ where: { owner_id: user } }),
    ).toBe(0);
  });

  it('allows idempotent resubmission while the worker waits for the delivery lock', async () => {
    const index = received.length;
    const recipient = await createUser();
    await prisma.digest_preferences.create({
      data: { user_id: recipient, enabled: true },
    });
    const { delivery, job } = await prisma.$transaction(async (tx) => {
      const prepared = await prepare(tx, recipient, [publicOutput]);
      await tx.digest_deliveries.update({
        where: { id: prepared.delivery.id },
        data: { next_attempt_at: new Date(Date.now() + 60_000) },
      });
      return prepared;
    });

    const deliveryLocked = Promise.withResolvers<void>();
    const submitAgain = Promise.withResolvers<void>();
    const producer = prisma.$transaction(
      async (tx) => {
        await tx.digest_deliveries.update({
          where: { id: delivery.id },
          data: { next_attempt_at: new Date(0) },
        });
        deliveryLocked.resolve();
        await submitAgain.promise;
        return jobs.submitInTransaction(
          tx,
          recipient,
          DIGEST_SEND_JOB,
          delivery.id,
          { deliveryId: delivery.id },
        );
      },
      { timeout: 10_000 },
    );
    try {
      await Promise.race([deliveryLocked.promise, producer]);
      const wakeup = await queue.add(
        'execute',
        { jobId: job.id, generation: 0 },
        { jobId: randomUUID() },
      );
      await waitForDatabaseLock('FROM digest_deliveries');
      submitAgain.resolve();
      expect((await producer).id).toBe(job.id);
      await waitMail(index);
      respond(index, accepted);
      await expect
        .poll(() => wakeup.getState(), { timeout: 8_000 })
        .toBe('completed');
      expect((await waitStatus(delivery.id, 'SENT')).attempts).toBe(1);
    } finally {
      submitAgain.resolve();
      await Promise.allSettled([producer]);
    }
  });

  it('routes digest wake-ups only to SMTP-enabled workers on a shared prefix', async () => {
    const index = received.length;
    const disabled = launchWorker('apps/worker/dist/main.js', false);
    try {
      await expect
        .poll(() => backgroundQueue.getWorkersCount(), { timeout: 15_000 })
        .toBe(2);
      expect(await queue.getWorkersCount()).toBe(1);

      const { delivery, job } = await fixture();
      const legacy = await backgroundQueue.add('execute', {
        jobId: job.id,
        generation: 0,
      });
      await expect
        .poll(() => legacy.getState(), { timeout: 8_000 })
        .toBe('completed');
      await waitMail(index);
      respond(index, accepted);
      expect((await waitStatus(delivery.id, 'SENT')).attempts).toBe(1);
      expect(received).toHaveLength(index + 1);
    } finally {
      await killWorker(disabled);
    }
  });

  it('prunes private/draft items, escapes the live snapshot, and records acceptance after opt-out', async () => {
    const index = received.length;
    const { delivery, job } = await fixture(undefined, [
      publicOutput,
      privateOutput,
      draftOutput,
      projectEvent,
    ]);
    const mail = await waitMail(index);
    expect(mail.subject).toBe('ResearchOS weekly digest');
    expect(mail.html).toContain(
      '&lt;b&gt;Released &amp; &quot;$&amp;&quot;&lt;/b&gt;',
    );
    expect(mail.html).not.toMatch(
      /stale private snapshot|Unreleased draft|Private work/,
    );
    const duplicate = await queue.add(
      'execute',
      { jobId: job.id, generation: 0 },
      { jobId: randomUUID() },
    );
    await expect.poll(() => duplicate.getState()).toBe('completed');
    expect(received).toHaveLength(index + 1);
    await prisma.digest_preferences.update({
      where: { user_id: delivery.user_id },
      data: { enabled: false },
    });
    respond(index, accepted);
    expect((await waitStatus(delivery.id, 'SENT')).attempts).toBe(1);
    expect(
      await prisma.digest_items.count({ where: { delivery_id: delivery.id } }),
    ).toBe(1);
    const redelivery = await queue.add(
      'execute',
      { jobId: job.id, generation: 0 },
      { jobId: randomUUID() },
    );
    await expect.poll(() => redelivery.getState()).toBe('completed');
    expect(received).toHaveLength(index + 1);
  });

  it('records SMTP acceptance after a database conflict without sending again', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);

    // Sequence increments survive rollback so only the first SENT write fails.
    await prisma.$executeRaw`CREATE SEQUENCE test_digest_sent_write`;
    await prisma.$executeRaw`
      CREATE FUNCTION test_digest_sent_write_conflict() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('test_digest_sent_write') = 1 THEN
          RAISE EXCEPTION 'fixture write conflict' USING ERRCODE = '40001';
        END IF;
        RETURN NEW;
      END $$
    `;
    await prisma.$executeRaw`
      CREATE TRIGGER test_digest_sent_write_conflict BEFORE UPDATE ON digest_deliveries
      FOR EACH ROW WHEN (NEW.status = 'SENT')
      EXECUTE FUNCTION test_digest_sent_write_conflict()
    `;
    try {
      respond(index, accepted);
      expect(await waitStatus(delivery.id, 'SENT')).toMatchObject({
        attempts: 1,
        provider_message_id: accepted.messageId,
      });
      expect(await jobs.findAccessible(delivery.user_id, job.id)).toMatchObject(
        {
          status: 'COMPLETED',
        },
      );
      expect(received).toHaveLength(index + 1);
    } finally {
      await prisma.$executeRaw`DROP TRIGGER test_digest_sent_write_conflict ON digest_deliveries`;
    }
  });

  it('records SMTP acceptance after the completion transaction expires', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);

    const deliveryLocked = Promise.withResolvers<void>();
    const releaseDelivery = Promise.withResolvers<void>();
    const holdDelivery = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM digest_deliveries WHERE id = ${delivery.id}::uuid FOR UPDATE`;
        deliveryLocked.resolve();
        await releaseDelivery.promise;
      },
      { timeout: 15_000 },
    );
    try {
      await Promise.race([deliveryLocked.promise, holdDelivery]);
      respond(index, accepted);
      await waitForDatabaseLock('FROM digest_deliveries');
      // Keep the lock past Prisma's default five-second transaction timeout.
      await delay(5_500);
    } finally {
      releaseDelivery.resolve();
      await holdDelivery;
    }

    expect(await waitStatus(delivery.id, 'SENT')).toMatchObject({
      attempts: 1,
      provider_message_id: accepted.messageId,
    });
    expect(await jobs.findAccessible(delivery.user_id, job.id)).toMatchObject({
      status: 'COMPLETED',
    });
    expect(received).toHaveLength(index + 1);
  });

  it('honors explicit Vietnamese and cancels when all prepared items are unauthorized', async () => {
    const index = received.length;
    const vietnamese = await fixture('vi');
    expect((await waitMail(index)).subject).toBe('Bản tin tuần ResearchOS');
    respond(index, accepted);
    await waitStatus(vietnamese.delivery.id, 'SENT');
    const empty = await fixture('en', [privateOutput]);
    expect((await waitStatus(empty.delivery.id, 'CANCELLED')).attempts).toBe(0);
    expect(received).toHaveLength(index + 1);
  });

  it('drops a title made private while the prepared snapshot is being written', async () => {
    const index = received.length;
    const eventId = await createOutput('Revoked title', 'FPTU_COMMUNITY');
    const event = await prisma.research_updates.findUniqueOrThrow({
      where: { id: eventId },
    });
    const recipient = await createUser();
    await prisma.digest_preferences.create({
      data: { user_id: recipient, enabled: true },
    });
    const { delivery } = await prisma.$transaction(async (tx) => {
      const prepared = await prepare(tx, recipient, [eventId]);
      await tx.digest_deliveries.update({
        where: { id: prepared.delivery.id },
        data: { next_attempt_at: new Date(Date.now() + 60_000) },
      });
      return prepared;
    });

    const itemLocked = Promise.withResolvers<void>();
    const releaseItem = Promise.withResolvers<void>();
    const holdItem = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT delivery_id FROM digest_items WHERE delivery_id = ${delivery.id}::uuid FOR UPDATE`;
        itemLocked.resolve();
        await releaseItem.promise;
      },
      { timeout: 10_000 },
    );
    try {
      await Promise.race([itemLocked.promise, holdItem]);
      await prisma.digest_deliveries.update({
        where: { id: delivery.id },
        data: { next_attempt_at: new Date(0) },
      });
      await waitForDatabaseLock('UPDATE digest_items');
      await prisma.research_outputs.update({
        where: { id: event.output_id! },
        data: { audience: 'PRIVATE' },
      });
    } finally {
      releaseItem.resolve();
      await holdItem;
    }

    expect((await waitStatus(delivery.id, 'CANCELLED')).attempts).toBe(1);
    expect(received).toHaveLength(index);
    expect(
      await prisma.digest_items.count({ where: { delivery_id: delivery.id } }),
    ).toBe(0);
  });

  it('retries confirmed transient failures at ledger backoff and caps attempts across generic reprocessing', async () => {
    const index = received.length;
    const { delivery, job } = await fixture('fr');
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect((await waitMail(index + attempt - 1)).subject).toBe(
        'ResearchOS weekly digest',
      );
      respond(index + attempt - 1, {
        accepted: false,
        code: 'smtp_transient',
      } satisfies MailOutcome);
      const failed = await waitStatus(delivery.id, 'FAILED');
      expect(failed.attempts).toBe(attempt);
      if (attempt < 5) {
        expect(failed.next_attempt_at.getTime() - Date.now()).toBeGreaterThan(
          59_000 * 2 ** (attempt - 1),
        );
        await releaseBackoff(delivery.id, job.id);
      }
    }
    await expect
      .poll(
        async () =>
          (await dlq.getJob(backgroundTransportId(job.id, 0)))?.data.jobId,
        { timeout: 8_000 },
      )
      .toBe(job.id);
    const polling = new JobStatusService(jobs, prisma);
    expect(
      await polling.findAccessible(delivery.user_id, job.id),
    ).toMatchObject({
      status: 'FAILED',
      attempts: 5,
    });
    expect(
      await polling.retryAccessible(delivery.user_id, job.id),
    ).toMatchObject({
      attempts: 5,
    });
    await expect
      .poll(
        async () =>
          (await dlq.getJob(backgroundTransportId(job.id, 1)))?.data.jobId,
        { timeout: 8_000 },
      )
      .toBe(job.id);
    expect((await status(delivery.id)).attempts).toBe(5);
    expect(received).toHaveLength(index + 5);
  });

  it('dead-letters an ambiguous SMTP outcome without resending on generic reprocessing', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);
    respond(index, { accepted: false, code: 'smtp_unknown' });
    expect(await waitStatus(delivery.id, 'FAILED')).toMatchObject({
      attempts: 1,
      last_error: 'smtp_unknown',
    });
    await expect
      .poll(() => dlq.getJob(backgroundTransportId(job.id, 0)))
      .toBeDefined();

    await new JobStatusService(jobs, prisma).retryAccessible(
      delivery.user_id,
      job.id,
    );
    await expect
      .poll(() => dlq.getJob(backgroundTransportId(job.id, 1)))
      .toBeDefined();
    expect((await status(delivery.id)).attempts).toBe(1);
    expect(received).toHaveLength(index + 1);
  });

  it('dead-letters a permanent rejection after the first attempt', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);
    respond(index, { accepted: false, code: 'smtp_permanent' });
    const failed = await waitStatus(delivery.id, 'FAILED');
    expect(failed.attempts).toBe(1);
    expect(failed.last_error).toBe('smtp_permanent');
    await expect
      .poll(() => dlq.getJob(backgroundTransportId(job.id, 0)))
      .toBeDefined();
  });

  it('can send on a later attempt after SMTP authentication is restored', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);
    respond(index, { accepted: false, code: 'smtp_auth' });
    expect((await waitStatus(delivery.id, 'FAILED')).last_error).toBe(
      'smtp_auth',
    );
    expect(await dlq.getJob(backgroundTransportId(job.id, 0))).toBeUndefined();
    await releaseBackoff(delivery.id, job.id);
    await waitMail(index + 1);
    respond(index + 1, accepted);
    expect((await waitStatus(delivery.id, 'SENT')).attempts).toBe(2);
  });

  it.each(['inactive', 'revoked'] as const)(
    'cancels for an %s recipient',
    async (state) => {
      const index = received.length;
      const recipient = await createUser('STAFF');
      const { delivery } = await prisma.$transaction(async (tx) => {
        const grant = await tx.user_role_assignments.create({
          data: {
            user_id: recipient,
            role: 'RESEARCHER',
            grant_source: 'SYSTEM',
            granted_at: new Date(Date.now() - 1_000),
          },
        });
        await tx.digest_preferences.create({
          data: { user_id: recipient, enabled: true },
        });
        const prepared = await prepare(tx, recipient, [publicOutput]);
        if (state === 'inactive') {
          await tx.users.update({
            where: { id: recipient },
            data: { is_active: false },
          });
        } else {
          await tx.user_role_assignments.update({
            where: { id: grant.id },
            data: { revoked_at: new Date(), revoked_by: author },
          });
        }
        return prepared;
      });
      expect((await waitStatus(delivery.id, 'CANCELLED')).attempts).toBe(0);
      expect(received).toHaveLength(index);
    },
  );

  it('dead-letters an expired in-flight attempt and ignores its late completion', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);
    await expireLease(delivery.id);
    const current = await queue.add(
      'execute',
      { jobId: job.id, generation: 0 },
      { jobId: randomUUID() },
    );
    await expect.poll(() => current.getState()).toBe('completed');
    expect(await waitStatus(delivery.id, 'FAILED')).toMatchObject({
      attempts: 1,
      last_error: 'smtp_unknown',
    });
    respond(index, accepted);
    await expect
      .poll(() => queue.getJob(backgroundTransportId(job.id, 0)))
      .toBeUndefined();
    expect((await status(delivery.id)).status).toBe('FAILED');
    expect(received).toHaveLength(index + 1);
  });

  async function expireLease(id: string) {
    await prisma.$executeRaw`UPDATE digest_deliveries SET locked_until = clock_timestamp() + interval '250 milliseconds', next_attempt_at = now() WHERE id = ${id}::uuid`;
    await vi.waitFor(async () => {
      const [row] = await prisma.$queryRaw<
        [{ expired: boolean }]
      >`SELECT locked_until <= clock_timestamp() AS expired FROM digest_deliveries WHERE id = ${id}::uuid`;
      expect(row.expired).toBe(true);
    });
  }

  it('recovers the ledger after losing the worker and Redis job without resending', async () => {
    const index = received.length;
    const { delivery, job } = await fixture();
    await waitMail(index);
    await stopWorker();
    await queue.obliterate({ force: true });
    await expireLease(delivery.id);
    await prisma.outbox.updateMany({
      where: { job_id: job.id, destination: 'WORK' },
      data: { dispatched_at: new Date(0) },
    });
    await startWorker();
    expect(await waitStatus(delivery.id, 'FAILED')).toMatchObject({
      attempts: 1,
      last_error: 'smtp_unknown',
    });
    await expect
      .poll(() => dlq.getJob(backgroundTransportId(job.id, 0)))
      .toBeDefined();
    expect(received).toHaveLength(index + 1);
  });
});
