import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { ConfigService } from '@nestjs/config';
import { SYSTEM_QUEUE, createQueueOptions } from '@researchos/queue';
import { Queue } from 'bullmq';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../dist/app.module.js';
import { HttpExceptionFilter } from '../dist/common/filters/http-exception.filter.js';
import { ApiResponseInterceptor } from '../dist/common/interceptors/api-response.interceptor.js';
import { createHttpTestClient } from './http-test-client.js';

/**
 * The validations of a research record, against the real database.
 *
 * The rule under test is the one the F7 spec settled on: a validation is
 * an ACT somebody performs, so the question is not "is this your record"
 * but "do you hold the authority this kind of check asks for".
 *
 * The suite therefore builds a small world — a group with a lead and an
 * ordinary member, a record filed in that group, and an outsider — and
 * asks the API the question from each angle.
 */
describe('research record validations', () => {
  const previousPrefix = process.env.QUEUE_PREFIX;
  const prefix = `validation-e2e-${randomUUID()}`;

  const leadId = randomUUID();
  const memberId = randomUUID();
  const outsiderId = randomUUID();
  const groupId = randomUUID();
  const recordId = randomUUID();

  const tokens = [randomUUID(), randomUUID(), randomUUID()];
  const cookie = (index = 0) => `researchos_session=${tokens[index]}`;

  let app: INestApplication;
  let prisma: PrismaService;
  let systemQueue: Queue | undefined;
  const { request, close } = createHttpTestClient();

  /**
   * Creates a researcher with a live session.
   *
   * A FACULTY account is a researcher by the baseline, so no role row is
   * needed for the authority checks this suite makes.
   */
  async function createResearcher(
    id: string,
    email: string,
    name: string,
    token: string,
  ) {
    await prisma.users.create({
      data: {
        id,
        user_type: 'FACULTY',
        email,
        full_name: name,
        department_unit: 'Testing',
        local_credentials: {
          create: {
            password_hash: 'TEST_ONLY_NOT_A_LOGIN_HASH',
            must_change_password: false,
          },
        },
      },
    });

    const tokenHash = createHash('sha256').update(token).digest('hex');
    await prisma.$executeRaw`
      INSERT INTO user_sessions (
        user_id, auth_method, session_token_hash, authenticated_at,
        expires_at, idle_expires_at
      ) VALUES (
        ${id}::uuid, 'LOCAL', ${tokenHash}, CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP + interval '1 hour', CURRENT_TIMESTAMP + interval '30 minutes'
      )
    `;
  }

  beforeAll(async () => {
    process.env.QUEUE_PREFIX = prefix;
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
    prisma = app.get(PrismaService);
    systemQueue = new Queue(
      SYSTEM_QUEUE,
      createQueueOptions(
        app.get(ConfigService).getOrThrow<string>('REDIS_URL'),
        prefix,
      ),
    );

    await createResearcher(
      leadId,
      `lead-${leadId}@validation-e2e.invalid`,
      'Validation Lead',
      tokens[0]!,
    );
    await createResearcher(
      memberId,
      `member-${memberId}@validation-e2e.invalid`,
      'Validation Member',
      tokens[1]!,
    );
    await createResearcher(
      outsiderId,
      `outsider-${outsiderId}@validation-e2e.invalid`,
      'Validation Outsider',
      tokens[2]!,
    );

    await prisma.research_groups.create({
      data: {
        id: groupId,
        code: `VAL-${groupId.slice(0, 8).toUpperCase()}`,
        name: 'Validation group',
      },
    });
    await prisma.group_members.create({
      data: { group_id: groupId, user_id: leadId, role: 'GROUP_LEADER' },
    });
    await prisma.group_members.create({
      data: { group_id: groupId, user_id: memberId, role: 'MEMBER' },
    });

    await prisma.research_records.create({
      data: {
        id: recordId,
        title: 'A record the group may read',
        owner_id: leadId,
        group_id: groupId,
        visibility: 'RESEARCH_GROUP',
        record_status: 'RESEARCHER_CONFIRMED',
        claim: 'The claim under test.',
        evidence: 'The evidence behind the claim.',
        methodology: 'The method behind the claim.',
      },
    });
  });

  it('lets a group member perform a peer review', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(1))
      .send({
        validationType: 'PEER_REVIEW',
        note: 'I read the method and it looks sound.',
      })
      .expect(200);

    expect(response.body.data.recordStatus).toBe('VALIDATED');
    expect(response.body.data.validations).toHaveLength(1);
    expect(response.body.data.validations[0]).toMatchObject({
      validatorId: memberId,
      validatorName: 'Validation Member',
      validationType: 'PEER_REVIEW',
      isSelfValidation: false,
      evidence: null,
    });
  });

  it('names the validator, and says when the check was self-attested', async () => {
    const response = await request(app.getHttpServer())
      .get(`/records/${recordId}/validations`)
      .set('Cookie', cookie(1))
      .expect(200);

    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({
      validatorId: memberId,
      validatorName: 'Validation Member',
      validationType: 'PEER_REVIEW',
      isSelfValidation: false,
    });
  });

  it('refuses a supervisor check from somebody who is not the lead', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(1))
      .send({
        validationType: 'SUPERVISOR',
        evidence: 'I supervised this work.',
      })
      .expect(403);

    expect(response.body.message).toBe('record_validation_not_permitted');
  });

  it('lets the owner supervise their own record, because they are the lead', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(0))
      .send({
        validationType: 'SUPERVISOR',
        evidence: 'I supervised this work from the design of the method.',
      })
      .expect(200);

    expect(response.body.data.validations).toHaveLength(2);
    expect(response.body.data.validations[0]).toMatchObject({
      validatorId: leadId,
      validatorName: 'Validation Lead',
      validationType: 'SUPERVISOR',
      isSelfValidation: true,
      evidence: 'I supervised this work from the design of the method.',
    });
  });

  it('refuses a supervisor check that carries no evidence', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(0))
      .send({ validationType: 'REPLICATION' })
      .expect(400);

    expect(response.body.message).toBe('record_validation_evidence_required');
  });

  it('refuses the same person checking the same record twice in the same way', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(1))
      .send({ validationType: 'PEER_REVIEW' })
      .expect(409);

    expect(response.body.message).toBe('record_validation_duplicate');
  });

  it('refuses a validation of a record the caller may not read', async () => {
    const response = await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .set('Cookie', cookie(2))
      .send({ validationType: 'PEER_REVIEW' })
      .expect(403);

    expect(response.body.message).toBe('record_access_denied');
  });

  it('refuses a validation by an anonymous caller', async () => {
    await request(app.getHttpServer())
      .post(`/records/${recordId}/validate`)
      .send({ validationType: 'PEER_REVIEW' })
      .expect(401);
  });

  it('lets the validator withdraw their own validation', async () => {
    const list = await request(app.getHttpServer())
      .get(`/records/${recordId}/validations`)
      .set('Cookie', cookie(1))
      .expect(200);

    const own = list.body.data.find(
      (validation: { validatorId: string }) =>
        validation.validatorId === memberId,
    );

    await request(app.getHttpServer())
      .delete(`/records/${recordId}/validations/${own.id}`)
      .set('Cookie', cookie(1))
      .expect(204);

    const after = await request(app.getHttpServer())
      .get(`/records/${recordId}/validations`)
      .set('Cookie', cookie(1))
      .expect(200);

    expect(after.body.data).toHaveLength(1);
    expect(after.body.data[0].validatorId).toBe(leadId);
  });

  it('refuses to withdraw somebody else’s validation', async () => {
    const list = await request(app.getHttpServer())
      .get(`/records/${recordId}/validations`)
      .set('Cookie', cookie(1))
      .expect(200);

    const other = list.body.data.find(
      (validation: { validatorId: string }) =>
        validation.validatorId === leadId,
    );

    const response = await request(app.getHttpServer())
      .delete(`/records/${recordId}/validations/${other.id}`)
      .set('Cookie', cookie(1))
      .expect(403);

    expect(response.body.message).toBe('record_validation_not_permitted');
  });

  afterAll(async () => {
    close();
    try {
      if (prisma) {
        await prisma.record_validations.deleteMany({
          where: { record_id: recordId },
        });
        await prisma.research_records.deleteMany({ where: { id: recordId } });
        await prisma.group_members.deleteMany({ where: { group_id: groupId } });
        await prisma.research_groups.deleteMany({ where: { id: groupId } });
        await prisma.user_sessions.deleteMany({
          where: { user_id: { in: [leadId, memberId, outsiderId] } },
        });
        await prisma.users.deleteMany({
          where: { id: { in: [leadId, memberId, outsiderId] } },
        });
      }
    } finally {
      await app?.close();
      try {
        await systemQueue?.obliterate({ force: true });
      } finally {
        await systemQueue?.close();
      }
      if (previousPrefix === undefined) delete process.env.QUEUE_PREFIX;
      else process.env.QUEUE_PREFIX = previousPrefix;
    }
  });
});
