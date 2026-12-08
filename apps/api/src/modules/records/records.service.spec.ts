import { HttpStatus } from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecordCreationUploadService } from './record-creation-upload.service.js';
import { RecordsService } from './records.service.js';
import {
  RecordStatus,
  RecordVisibility,
  ValidationType,
} from './record-vocabulary.js';

/**
 * The two rules a research record lives by.
 *
 * A record is what was learned, and it has two independent axes:
 *
 * - `record_status` is the lifecycle, and it only moves forward.
 * - `visibility` is the audience, and it may change at any time.
 *
 * The specs below cover the lifecycle transitions (each legal one
 * succeeds, each illegal one is refused with its own code) and the
 * access rules (private, group, community).
 */
describe('RecordsService', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const strangerId = '22222222-2222-4222-8222-222222222299';
  const recordId = '33333333-3333-4333-8333-333333333333';
  const groupId = '44444444-4444-4444-8444-444444444444';
  const projectId = '55555555-5555-4555-8555-555555555555';
  const predecessorId = '66666666-6666-4666-8666-666666666666';
  const lineageId = '77777777-7777-4777-8777-777777777777';
  const now = new Date('2026-12-05T00:00:00.000Z');

  const baseRecord = {
    id: recordId,
    title: 'Attention degrades beyond 30k tokens',
    project_id: null,
    milestone_id: null,
    owner_id: ownerId,
    group_id: null,
    topic_id: null,
    problem_statement: 'Long contexts lose the middle',
    research_questions: ['Does it start at 30k?'],
    claim: 'Degradation starts at 30k tokens',
    evidence: 'Benchmark on 12 models',
    methodology: 'Controlled benchmark',
    finding: 'Degradation is real',
    evidence_of_ai_use: false,
    ai_task_description: null,
    ai_contribution_summary: null,
    human_decision_points: null,
    record_status: RecordStatus.DRAFT,
    visibility: RecordVisibility.PRIVATE,
    pub_status: 'UNPUBLISHED',
    trace_id: null,
    provenance_tag: 'HUMAN',
    created_at: now,
    updated_at: now,
  };

  const createPrismaMock = () => {
    const tx = {
      $queryRaw: vi.fn(),
      research_records: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      research_projects: {
        findUnique: vi.fn(),
      },
      record_lineage: {
        findMany: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
      },
      record_files: {
        create: vi.fn(),
        // The resolved type is spelled out: an empty array literal widens to
        // `never[]`, and a later `mockResolvedValue` with a real row would
        // not type-check against it.
        findMany: vi.fn().mockResolvedValue([] as unknown[]),
        updateMany: vi.fn(),
      },
      record_validations: {
        findMany: vi.fn().mockResolvedValue([] as unknown[]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        delete: vi.fn(),
      },
    };

    return {
      tx,
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
      $queryRaw: vi.fn(),
      research_records: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn(),
        update: vi.fn(),
      },
      research_projects: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      record_lineage: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        delete: vi.fn(),
      },
      record_files: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([] as unknown[]),
        updateMany: vi.fn(),
      },
      record_validations: {
        findMany: vi.fn().mockResolvedValue([] as unknown[]),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        delete: vi.fn(),
      },
      users: {
        findMany: vi.fn().mockResolvedValue([] as unknown[]),
      },
    };
  };

  type PrismaMock = ReturnType<typeof createPrismaMock>;

  /**
   * Answers the raw queries the service asks.
   *
   * The service asks the database several different questions through
   * `$queryRaw` — whether the caller is a researcher, whether they may
   * validate, which kinds they may validate — so a mock that answers
   * every query the same way cannot express "the caller may read the
   * record but holds no authority to validate it".
   *
   * The answer is therefore chosen by what the query asks for, and the
   * default is "yes" for the permission questions.
   */
  const mockRawQueries = (
    prismaMock: PrismaMock,
    options: { canValidate?: boolean } = {},
  ) => {
    prismaMock.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);

      if (sql.includes('can_validate_record')) {
        // The per-record question asks "may I validate this one"; the
        // per-page question asks "which kinds may I validate it as".
        if (sql.includes('AS record_id')) {
          return Promise.resolve(
            options.canValidate === false
              ? []
              : [{ validation_type: ValidationType.PEER_REVIEW }],
          );
        }
        return Promise.resolve([{ allowed: options.canValidate !== false }]);
      }

      return Promise.resolve([{ allowed: true }]);
    });
  };

  const setup = (prismaMock: PrismaMock) =>
    new RecordsService(
      prismaMock as unknown as PrismaService,
      {
        consumeVerifiedUpload: vi.fn(),
      } as unknown as RecordCreationUploadService,
    );

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('the lifecycle transitions', () => {
    it('confirms a draft that has both a claim and a methodology', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.research_records.update.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });

      const service = setup(prismaMock);
      const result = await service.confirm(recordId, ownerId);

      expect(result.recordStatus).toBe(RecordStatus.RESEARCHER_CONFIRMED);
      expect(prismaMock.research_records.update).toHaveBeenCalledWith({
        where: { id: recordId },
        data: { record_status: RecordStatus.RESEARCHER_CONFIRMED },
      });
    });

    it('refuses to confirm a record without a claim', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        claim: null,
      });

      const service = setup(prismaMock);

      await expect(service.confirm(recordId, ownerId)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordClaimRequired,
      });
      expect(prismaMock.research_records.update).not.toHaveBeenCalled();
    });

    it('refuses to confirm a record without a methodology', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        methodology: '   ',
      });

      const service = setup(prismaMock);

      await expect(service.confirm(recordId, ownerId)).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordMethodologyRequired,
      });
    });

    it('refuses to confirm a record that is not a draft', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });

      const service = setup(prismaMock);

      await expect(service.confirm(recordId, ownerId)).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordInvalidState,
      });
    });

    it('validates a confirmed record with a peer review', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      prismaMock.research_records.update.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.VALIDATED,
      });
      mockRawQueries(prismaMock);

      const service = setup(prismaMock);
      const result = await service.validate(recordId, otherId, {
        validationType: ValidationType.PEER_REVIEW,
        note: 'The benchmark looks sound.',
      });

      expect(result.recordStatus).toBe(RecordStatus.VALIDATED);
      expect(prismaMock.record_validations.create).toHaveBeenCalledWith({
        data: {
          record_id: recordId,
          validator_id: otherId,
          validation_type: ValidationType.PEER_REVIEW,
          evidence: null,
          note: 'The benchmark looks sound.',
        },
      });
    });

    it('refuses a supervisor check that carries no evidence', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      mockRawQueries(prismaMock);

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, otherId, {
          validationType: ValidationType.SUPERVISOR,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordValidationEvidenceRequired,
      });
      expect(prismaMock.record_validations.create).not.toHaveBeenCalled();
    });

    it('refuses a replication that carries no evidence', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      mockRawQueries(prismaMock);

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, otherId, {
          validationType: ValidationType.REPLICATION,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordValidationEvidenceRequired,
      });
    });

    it('refuses a validation the caller holds no authority for', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      mockRawQueries(prismaMock, { canValidate: false });

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, otherId, {
          validationType: ValidationType.SUPERVISOR,
          evidence: 'I supervised this work.',
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordValidationNotPermitted,
      });
    });

    it('lets the owner validate their own record where they hold the authority', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      prismaMock.research_records.update.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.VALIDATED,
      });
      mockRawQueries(prismaMock);

      const service = setup(prismaMock);
      const result = await service.validate(recordId, ownerId, {
        validationType: ValidationType.SUPERVISOR,
        evidence: 'I supervised this work.',
      });

      expect(result.recordStatus).toBe(RecordStatus.VALIDATED);
    });

    it('refuses the same person validating the same record twice in the same way', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
        record_status: RecordStatus.RESEARCHER_CONFIRMED,
      });
      mockRawQueries(prismaMock);
      prismaMock.record_validations.findUnique.mockResolvedValue({
        id: '88888888-8888-4888-8888-888888888888',
      });

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, otherId, {
          validationType: ValidationType.PEER_REVIEW,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordValidationDuplicate,
      });
    });

    it('refuses to skip the confirmation step', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
      });
      mockRawQueries(prismaMock);

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, otherId, {
          validationType: ValidationType.PEER_REVIEW,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordInvalidState,
      });
    });

    it('archives a record from any non-archived state', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.VALIDATED,
      });
      prismaMock.research_records.update.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.ARCHIVED,
      });

      const service = setup(prismaMock);
      const result = await service.archive(recordId, ownerId);

      expect(result.recordStatus).toBe(RecordStatus.ARCHIVED);
    });

    it('refuses to archive an archived record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.ARCHIVED,
      });

      const service = setup(prismaMock);

      await expect(service.archive(recordId, ownerId)).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordInvalidState,
      });
    });

    it('refuses every transition to somebody who is not the owner', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);

      const service = setup(prismaMock);

      for (const call of [
        () => service.confirm(recordId, otherId),
        () => service.archive(recordId, otherId),
      ]) {
        await expect(call()).rejects.toMatchObject({
          status: HttpStatus.FORBIDDEN,
          code: domainErrorCodes.records.recordNotOwner,
        });
      }
      expect(prismaMock.research_records.update).not.toHaveBeenCalled();
    });
  });

  describe('the validations of a record', () => {
    const validationId = '99999999-9999-4999-8999-999999999999';

    /**
     * A record somebody other than the owner may read.
     *
     * A validation is performed by somebody who is not necessarily the
     * author, so the record has to be one the validator may read — a
     * community record is the plain case.
     */
    const sharedRecord = {
      ...baseRecord,
      visibility: RecordVisibility.FPTU_COMMUNITY,
    };

    it('names the validator, and says when the check was self-attested', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.record_validations.findMany.mockResolvedValue([
        {
          id: validationId,
          record_id: recordId,
          validator_id: ownerId,
          validation_type: ValidationType.SUPERVISOR,
          evidence: 'I supervised this work.',
          note: null,
          created_at: now,
        },
      ]);
      prismaMock.users.findMany.mockResolvedValue([
        {
          id: ownerId,
          full_name: 'Ada Lovelace',
          researcher_profiles: null,
        },
      ]);

      const service = setup(prismaMock);
      const result = await service.findValidations(recordId, ownerId);

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        validatorName: 'Ada Lovelace',
        validationType: ValidationType.SUPERVISOR,
        isSelfValidation: true,
      });
    });

    it('refuses a validation of a record the caller may not read', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.PRIVATE,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const service = setup(prismaMock);

      await expect(
        service.findValidations(recordId, strangerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordAccessDenied,
      });
    });

    it('refuses a validation of a record the caller may not read, even as a peer', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.PRIVATE,
      });
      mockRawQueries(prismaMock, { canValidate: false });

      const service = setup(prismaMock);

      await expect(
        service.validate(recordId, strangerId, {
          validationType: ValidationType.PEER_REVIEW,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordAccessDenied,
      });
    });

    it('lets the validator withdraw their own validation', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(sharedRecord);
      mockRawQueries(prismaMock);
      prismaMock.record_validations.findUnique.mockResolvedValue({
        id: validationId,
        record_id: recordId,
        validator_id: otherId,
      });

      const service = setup(prismaMock);

      await service.removeValidation(recordId, validationId, otherId);

      expect(prismaMock.record_validations.delete).toHaveBeenCalledWith({
        where: { id: validationId },
      });
    });

    it('refuses to withdraw somebody else’s validation', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(sharedRecord);
      mockRawQueries(prismaMock);
      prismaMock.record_validations.findUnique.mockResolvedValue({
        id: validationId,
        record_id: recordId,
        validator_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.removeValidation(recordId, validationId, ownerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordValidationNotPermitted,
      });
    });

    it('refuses to withdraw a validation of an archived record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...sharedRecord,
        record_status: RecordStatus.ARCHIVED,
      });
      mockRawQueries(prismaMock);
      prismaMock.record_validations.findUnique.mockResolvedValue({
        id: validationId,
        record_id: recordId,
        validator_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.removeValidation(recordId, validationId, otherId),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordInvalidState,
      });
    });

    it('refuses a validation that belongs to another record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(sharedRecord);
      mockRawQueries(prismaMock);
      prismaMock.record_validations.findUnique.mockResolvedValue({
        id: validationId,
        record_id: predecessorId,
        validator_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.removeValidation(recordId, validationId, otherId),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        code: domainErrorCodes.records.recordValidationNotFound,
      });
    });
  });

  describe('the access rules', () => {
    it('lets the owner read a private record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.PRIVATE,
      });

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, ownerId)).resolves.toMatchObject({
        id: recordId,
      });
    });

    it('refuses a private record to anybody but the owner', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.PRIVATE,
      });

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, otherId)).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordAccessDenied,
      });
    });

    it('lets a member of the group read a group-scoped record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.RESEARCH_GROUP,
        group_id: groupId,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, otherId)).resolves.toMatchObject({
        id: recordId,
      });
    });

    it('refuses a group-scoped record to somebody outside the group', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.RESEARCH_GROUP,
        group_id: groupId,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, ownerId)).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordAccessDenied,
      });
    });

    it('lets a member of the project read a group-scoped record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.RESEARCH_GROUP,
        group_id: null,
        project_id: projectId,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);
      prismaMock.research_projects.findUnique.mockResolvedValue({
        id: projectId,
        project_members: [{ user_id: otherId }],
        research_groups: null,
      });

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, otherId)).resolves.toMatchObject({
        id: recordId,
      });
    });

    it('lets an active researcher read a community record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.FPTU_COMMUNITY,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, otherId)).resolves.toMatchObject({
        id: recordId,
      });
    });

    it('refuses a community record to an account that is not a researcher', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.FPTU_COMMUNITY,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: false }]);

      const service = setup(prismaMock);

      await expect(service.findOne(recordId, strangerId)).rejects.toMatchObject(
        {
          status: HttpStatus.FORBIDDEN,
          code: domainErrorCodes.records.recordAccessDenied,
        },
      );
    });

    it('refuses to change the visibility of a record somebody else owns', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.update(recordId, ownerId, {
          visibility: RecordVisibility.FPTU_COMMUNITY,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordNotOwner,
      });
    });

    it('refuses a group audience for a record without a group', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        group_id: null,
      });

      const service = setup(prismaMock);

      await expect(
        service.update(recordId, ownerId, {
          visibility: RecordVisibility.RESEARCH_GROUP,
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordVisibilityInvalid,
      });
    });

    it('lets the owner widen the audience of a draft', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.research_records.update.mockResolvedValue({
        ...baseRecord,
        visibility: RecordVisibility.FPTU_COMMUNITY,
      });
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);

      const service = setup(prismaMock);
      const result = await service.update(recordId, ownerId, {
        visibility: RecordVisibility.FPTU_COMMUNITY,
      });

      expect(result.visibility).toBe(RecordVisibility.FPTU_COMMUNITY);
    });

    it('refuses to edit an archived record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        record_status: RecordStatus.ARCHIVED,
      });

      const service = setup(prismaMock);

      await expect(
        service.update(recordId, ownerId, { title: 'A new title' }),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        code: domainErrorCodes.records.recordInvalidState,
      });
    });
  });

  describe('the lineage', () => {
    it('records that a record stands on another one', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.record_lineage.create.mockResolvedValue({
        id: lineageId,
        successor_record_id: recordId,
        predecessor_record_id: predecessorId,
        inheritance_type: 'refined_method',
        rbl_origin_flag: false,
        created_at: now,
      });

      const service = setup(prismaMock);
      const result = await service.createLineage(recordId, ownerId, {
        predecessorRecordId: predecessorId,
        inheritanceType: 'refined_method',
      });

      expect(result).toMatchObject({
        id: lineageId,
        direction: 'OUTBOUND',
        predecessorRecordId: predecessorId,
      });
      expect(prismaMock.record_lineage.create).toHaveBeenCalledWith({
        data: {
          successor_record_id: recordId,
          predecessor_record_id: predecessorId,
          inheritance_type: 'refined_method',
          rbl_origin_flag: false,
        },
      });
    });

    it('refuses a record that stands on itself', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);

      const service = setup(prismaMock);

      await expect(
        service.createLineage(recordId, ownerId, {
          predecessorRecordId: recordId,
          inheritanceType: 'refined_method',
        }),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        code: domainErrorCodes.records.recordLineageSelfLink,
      });
    });

    it('leaves out an edge whose other end is invisible', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.record_lineage.findMany.mockResolvedValue([
        {
          id: lineageId,
          successor_record_id: recordId,
          predecessor_record_id: predecessorId,
          inheritance_type: 'refined_method',
          rbl_origin_flag: false,
          created_at: now,
        },
      ]);
      // The predecessor is not visible to the caller, so the edge is out.
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);
      prismaMock.research_records.findMany.mockResolvedValue([]);

      const service = setup(prismaMock);

      await expect(service.findLineage(recordId, ownerId)).resolves.toEqual([]);
    });

    it('reports an edge whose other end is visible', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.record_lineage.findMany.mockResolvedValue([
        {
          id: lineageId,
          successor_record_id: recordId,
          predecessor_record_id: predecessorId,
          inheritance_type: 'refined_method',
          rbl_origin_flag: false,
          created_at: now,
        },
      ]);
      prismaMock.$queryRaw.mockResolvedValue([{ allowed: true }]);
      prismaMock.research_records.findMany.mockResolvedValue([
        { id: predecessorId },
      ]);

      const service = setup(prismaMock);

      await expect(
        service.findLineage(recordId, ownerId),
      ).resolves.toMatchObject([{ id: lineageId, direction: 'OUTBOUND' }]);
    });

    it('refuses to remove an edge of a record somebody else owns', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.record_lineage.findUnique.mockResolvedValue({
        id: lineageId,
        successor_record_id: recordId,
        predecessor_record_id: predecessorId,
        inheritance_type: 'refined_method',
        rbl_origin_flag: false,
        created_at: now,
      });
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
      });

      const service = setup(prismaMock);

      await expect(
        service.removeLineage(lineageId, ownerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordNotOwner,
      });
    });
  });

  describe('the attachments of a record', () => {
    it('attaches a verified upload in the same transaction as the record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.research_records.create.mockResolvedValue(baseRecord);
      const consumeVerifiedUpload = vi.fn();
      const service = new RecordsService(
        prismaMock as unknown as PrismaService,
        { consumeVerifiedUpload } as unknown as RecordCreationUploadService,
      );

      await service.create(ownerId, {
        title: 'A record',
        uploadId: '88888888-8888-4888-8888-888888888888',
        fileVisibility: RecordVisibility.PRIVATE,
      });

      expect(consumeVerifiedUpload).toHaveBeenCalledWith(
        prismaMock.tx,
        ownerId,
        '88888888-8888-4888-8888-888888888888',
        recordId,
        RecordVisibility.PRIVATE,
        RecordVisibility.PRIVATE,
      );
    });

    it('creates the record without an attachment when no file is named', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.research_records.create.mockResolvedValue(baseRecord);
      const consumeVerifiedUpload = vi.fn();
      const service = new RecordsService(
        prismaMock as unknown as PrismaService,
        { consumeVerifiedUpload } as unknown as RecordCreationUploadService,
      );

      await service.create(ownerId, { title: 'A record' });

      expect(consumeVerifiedUpload).not.toHaveBeenCalled();
    });

    it('never suggests a title or an abstract from the attached file', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.research_records.create.mockResolvedValue(baseRecord);
      const service = new RecordsService(
        prismaMock as unknown as PrismaService,
        {
          consumeVerifiedUpload: vi.fn(),
        } as unknown as RecordCreationUploadService,
      );

      await service.create(ownerId, {
        title: 'A record',
        uploadId: '88888888-8888-4888-8888-888888888888',
        fileVisibility: RecordVisibility.PRIVATE,
      });

      // The record's knowledge is the researcher's own writing: the upload
      // attaches a document and nothing else.
      const created = prismaMock.tx.research_records.create.mock.calls[0][0];
      expect(created.data.title).toBe('A record');
      expect(created.data.claim).toBeNull();
      expect(created.data.finding).toBeNull();
    });

    it('lists the attachments of a record', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.record_files.findMany.mockResolvedValue([
        {
          id: '88888888-8888-4888-8888-888888888888',
          record_id: recordId,
          uploaded_by: ownerId,
          storage_key: 'record-uploads/x',
          file_name: 'experiment-log.csv',
          mime_type: 'text/csv',
          size_bytes: 2048n,
          sha256: 'a'.repeat(64),
          visibility: RecordVisibility.PRIVATE,
          access_group_id: null,
          is_available: true,
          uploaded_at: now,
        },
      ]);

      const service = setup(prismaMock);
      const result = await service.findOne(recordId, ownerId);

      expect(result.files).toHaveLength(1);
      expect(result.files[0]).toMatchObject({
        fileName: 'experiment-log.csv',
        mimeType: 'text/csv',
        sizeBytes: 2048,
        visibility: RecordVisibility.PRIVATE,
      });
    });

    it('answers the creation with the file that was attached', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.tx.research_records.create.mockResolvedValue(baseRecord);
      prismaMock.record_files.findMany.mockResolvedValue([
        {
          id: '88888888-8888-4888-8888-888888888888',
          record_id: recordId,
          uploaded_by: ownerId,
          storage_key: 'record-uploads/x',
          file_name: 'experiment-log.csv',
          mime_type: 'text/csv',
          size_bytes: 2048n,
          sha256: 'a'.repeat(64),
          visibility: RecordVisibility.PRIVATE,
          access_group_id: null,
          is_available: true,
          uploaded_at: now,
        },
      ]);

      const service = setup(prismaMock);
      const result = await service.create(ownerId, {
        title: 'A record',
        uploadId: '99999999-9999-4999-8999-999999999999',
        fileVisibility: RecordVisibility.PRIVATE,
      });

      // The caller attached a document and gets it back in the same
      // response, rather than having to fetch the record again.
      expect(result.files).toHaveLength(1);
      expect(result.files[0]).toMatchObject({
        fileName: 'experiment-log.csv',
        mimeType: 'text/csv',
        sizeBytes: 2048,
        visibility: RecordVisibility.PRIVATE,
      });
    });
  });

  describe('the works that report a record', () => {
    it('lists only the works the caller may read', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue(baseRecord);
      prismaMock.$queryRaw.mockResolvedValue([
        {
          id: '88888888-8888-4888-8888-888888888888',
          title: 'The conference paper',
          doi: '10.1234/paper',
          output_type: 'ARTICLE',
          sharing_status: 'SHARED',
          import_state: 'NONE',
          owner_id: ownerId,
          created_at: now,
        },
      ]);

      const service = setup(prismaMock);
      const result = await service.findOutputs(recordId, ownerId);

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        title: 'The conference paper',
        sharingStatus: 'SHARED',
      });
    });

    it('refuses a record the caller may not read', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.research_records.findUnique.mockResolvedValue({
        ...baseRecord,
        owner_id: otherId,
        visibility: RecordVisibility.PRIVATE,
      });

      const service = setup(prismaMock);

      await expect(
        service.findOutputs(recordId, strangerId),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        code: domainErrorCodes.records.recordAccessDenied,
      });
    });
  });
});
