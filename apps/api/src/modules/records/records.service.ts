import { HttpStatus, Injectable } from '@nestjs/common';
import {
  GroupMemberRole,
  OutputSharingStatus,
  Prisma,
  PrismaService,
  ProjectMemberRole,
  PublicationStatusEnum,
} from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { buildPaginationMeta } from '../../common/dto/pagination.dto.js';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { avatarUrlFor } from '../profiles/avatar-url.js';
import type { CreateRecordLineageDto } from './dto/create-record-lineage.dto.js';
import type { CreateRecordDto } from './dto/create-record.dto.js';
import type { CreateRecordValidationDto } from './dto/create-record-validation.dto.js';
import type { ListRecordsQueryDto } from './dto/list-records-query.dto.js';
import type { RecordFileResponseDto } from './dto/record-file-response.dto.js';
import type { RecordLineageResponseDto } from './dto/record-lineage-response.dto.js';
import type { RecordLinkedResponseDto } from './dto/record-linked-response.dto.js';
import type { RecordOutputResponseDto } from './dto/record-output-response.dto.js';
import type {
  PaginatedRecordsResponseDto,
  RecordResponseDto,
} from './dto/record-response.dto.js';
import type { RecordValidationResponseDto } from './dto/record-validation-response.dto.js';
import type { UpdateRecordDto } from './dto/update-record.dto.js';
import { RecordCreationUploadService } from './record-creation-upload.service.js';
import {
  RecordStatus,
  RecordVisibility,
  VALIDATION_TYPES_REQUIRING_EVIDENCE,
  ValidationType,
} from './record-vocabulary.js';

/**
 * The row shape the service reads from `research_records`.
 */
type RecordRow = Prisma.research_recordsGetPayload<Record<string, never>>;

/**
 * The columns the access decision needs.
 *
 * The access decision is asked of rows that are not always whole records:
 * the lineage list loads the columns it needs, and the outputs module
 * asks whether a record may be linked to.
 */
export interface RecordAccessRow {
  owner_id: string;
  visibility: string;
  group_id: string | null;
  project_id: string | null;
}

/**
 * The research records: the learned knowledge of the platform.
 *
 * A record is not a work. `research_outputs` holds the artifacts — papers,
 * datasets, software — and `research_records` holds what was learned. The
 * two are joined many to many by `record_output_links`: one record may
 * produce many works, and one work may report many records.
 *
 * ## The two axes
 *
 * `record_status` is the lifecycle of a record, and it only moves
 * forward: DRAFT → RESEARCHER_CONFIRMED → VALIDATED, with ARCHIVED
 * reachable from anywhere. `visibility` is the audience, and it may change
 * at any time. A draft can be shared with the community; a validated
 * record can be made private again. The two are independent, and this
 * service never lets one imply the other.
 *
 * ## Who may read a record
 *
 * The rules are the ones the platform already applies to scoped work:
 *
 * - `PRIVATE` — the owner alone.
 * - `RESEARCH_GROUP` — the owner, the members of the record's group, and
 *   the members of the record's project (its lead included).
 * - `FPTU_COMMUNITY` — every active signed-in researcher.
 *
 * The group and project reach mirrors `ProjectsService` exactly — the
 * project's lead, the project's members and the members of the group that
 * owns the project (see `projects.service.ts`, the `reachable` list at
 * lines 79-89 and the membership decision at lines 152-157). The group
 * reach mirrors the `is_group_member` SQL function
 * (`docs/database/ResearchOS.sql`, lines 1937-1942): the lead counts, an
 * archived membership does not.
 *
 * Writes are owner-only. A group or project member who is not the owner
 * may read a record, and may not edit it, move it through its lifecycle,
 * or change its lineage.
 */
@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: RecordCreationUploadService,
  ) {}

  /**
   * Creates a record owned by the caller.
   *
   * A record starts as a `DRAFT` that only the owner can read. The
   * lifecycle and the audience are the database's defaults, and the
   * service states them explicitly so the contract is visible here rather
   * than implied by a schema default.
   *
   * A file may be attached in the same request. The file is EVIDENCE the
   * record was written from — the researcher writes the claim, the
   * method and the record themselves, and the upload only attaches a
   * document. Nothing is read out of the file and no field of the record
   * is filled in from it.
   *
   * The record and its file are written in one transaction, so a record
   * never appears without the evidence it was created with.
   */
  async create(
    callerId: string,
    dto: CreateRecordDto,
  ): Promise<RecordResponseDto> {
    await this.assertContainerAccess(callerId, dto.groupId, dto.projectId);

    // The upload and its visibility travel together: one without the
    // other is a half-written attachment, and the DTO refuses it.
    const attachment =
      dto.uploadId && dto.fileVisibility
        ? {
            uploadId: dto.uploadId.toLowerCase(),
            fileVisibility: dto.fileVisibility,
          }
        : undefined;

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.research_records.create({
        data: {
          title: dto.title,
          owner_id: callerId,
          problem_statement: dto.problemStatement ?? null,
          research_questions: dto.researchQuestions ?? [],
          claim: dto.claim ?? null,
          evidence: dto.evidence ?? null,
          methodology: dto.methodology ?? null,
          finding: dto.finding ?? null,
          evidence_of_ai_use: dto.evidenceOfAiUse ?? false,
          ai_task_description: dto.aiTaskDescription ?? null,
          ai_contribution_summary: dto.aiContributionSummary ?? null,
          human_decision_points: dto.humanDecisionPoints ?? null,
          record_status: RecordStatus.DRAFT,
          visibility: RecordVisibility.PRIVATE,
          pub_status: 'UNPUBLISHED',
          group_id: dto.groupId ?? null,
          project_id: dto.projectId ?? null,
          topic_id: dto.topicId ?? null,
        },
      });

      if (attachment) {
        await this.uploads.consumeVerifiedUpload(
          tx,
          callerId,
          attachment.uploadId,
          created.id,
          RecordVisibility.PRIVATE,
          attachment.fileVisibility,
        );
      }

      return created;
    });

    // The response carries the attachments the record was created with, so
    // a caller that attaches a document does not have to fetch the record
    // again to see what it got.
    return this.respond(row, callerId);
  }

  /**
   * Lists the records the caller may read.
   *
   * The audience of a record decides its reach, and the reach is computed
   * with the same membership semantics as the rest of the platform: the
   * owner, the members of the record's group, the members and the lead of
   * the record's project, and — for a `FPTU_COMMUNITY` record — every
   * active signed-in researcher.
   *
   * The filters narrow the result; they never widen it.
   */
  async findAll(
    callerId: string,
    query: ListRecordsQueryDto,
  ): Promise<PaginatedRecordsResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;

    const isResearcher = await this.isResearcher(callerId);

    const conditions: Prisma.research_recordsWhereInput[] = [
      this.visibleTo(callerId, isResearcher),
    ];

    if (query.recordStatus) {
      conditions.push({ record_status: query.recordStatus });
    }
    if (query.visibility) {
      conditions.push({ visibility: query.visibility });
    }
    if (query.groupId) {
      conditions.push({ group_id: query.groupId });
    }
    if (query.projectId) {
      conditions.push({ project_id: query.projectId });
    }
    if (query.topicId) {
      conditions.push({ topic_id: query.topicId });
    }
    if (query.ownerId) {
      conditions.push({ owner_id: query.ownerId });
    }

    /*
     * The term matches the headline of the record and the short
     * statement of what it says — the two texts a reader recalls a
     * record by.
     *
     * The match is case-insensitive and partial, and it is a NARROWING
     * of the set the caller may already read: it is one more condition
     * in the same `AND`, so a record the caller may not read stays
     * out whether the term matches it or not.
     */
    const term = query.search?.trim();
    if (term) {
      conditions.push({
        OR: [
          { title: { contains: term, mode: 'insensitive' } },
          { claim: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.research_recordsWhereInput = { AND: conditions };

    const [total, rows] = await Promise.all([
      this.prisma.research_records.count({ where }),
      this.prisma.research_records.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      }),
    ]);
    const files = await this.loadFiles(rows.map((row) => row.id));
    const validations = await this.loadValidations(rows.map((row) => row.id));

    // Whether the caller may validate each record is asked of the
    // database per kind, so a page of records costs one query per kind
    // rather than one per record.
    const allowed = await this.allowedValidationTypesForRecords(
      rows.map((row) => row.id),
      callerId,
    );

    return {
      items: rows.map((row) =>
        this.toResponse(
          row,
          callerId,
          files.get(row.id) ?? [],
          validations.get(row.id) ?? [],
          allowed.get(row.id) !== undefined,
        ),
      ),
      meta: buildPaginationMeta({ page, limit }, rows.length, total),
    };
  }

  /**
   * Retrieves one record the caller may read.
   */
  async findOne(
    recordId: string,
    callerId: string,
  ): Promise<RecordResponseDto> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);
    return this.respond(row, callerId);
  }

  /**
   * Updates the knowledge of a record the caller owns.
   *
   * The container is fixed at creation — the group, the project and the
   * topic are not editable — because moving a record into another
   * container would silently change who may read it.
   *
   * The audience IS editable, at any lifecycle stage: how far along a
   * record is and who may read it are two different questions.
   */
  async update(
    recordId: string,
    callerId: string,
    dto: UpdateRecordDto,
  ): Promise<RecordResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    if (row.record_status === RecordStatus.ARCHIVED) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordInvalidState,
        HttpStatus.CONFLICT,
      );
    }

    if (dto.visibility !== undefined) {
      await this.assertVisibilityAllowed(row, callerId, dto.visibility);
    }

    const data: Prisma.research_recordsUpdateInput = {};

    if (dto.title !== undefined) {
      data.title = dto.title;
    }
    if (dto.problemStatement !== undefined) {
      data.problem_statement = dto.problemStatement;
    }
    if (dto.researchQuestions !== undefined) {
      data.research_questions = dto.researchQuestions;
    }
    if (dto.claim !== undefined) {
      data.claim = dto.claim;
    }
    if (dto.evidence !== undefined) {
      data.evidence = dto.evidence;
    }
    if (dto.methodology !== undefined) {
      data.methodology = dto.methodology;
    }
    if (dto.finding !== undefined) {
      data.finding = dto.finding;
    }
    if (dto.evidenceOfAiUse !== undefined) {
      data.evidence_of_ai_use = dto.evidenceOfAiUse;
    }
    if (dto.aiTaskDescription !== undefined) {
      data.ai_task_description = dto.aiTaskDescription;
    }
    if (dto.aiContributionSummary !== undefined) {
      data.ai_contribution_summary = dto.aiContributionSummary;
    }
    if (dto.humanDecisionPoints !== undefined) {
      data.human_decision_points = dto.humanDecisionPoints;
    }
    if (dto.visibility !== undefined) {
      data.visibility = dto.visibility;
    }

    if (Object.keys(data).length === 0) {
      return this.respond(row, callerId);
    }

    const updated = await this.prisma.research_records.update({
      where: { id: recordId },
      data,
    });

    /*
     * A document may never be more widely visible than the record that
     * carries it, so widening the record widens its documents with it.
     * The rule is not enforced by the database here — the reach of the
     * file is read from the record's audience, and the file's own
     * visibility column follows it.
     */
    if (dto.visibility !== undefined) {
      await this.prisma.record_files.updateMany({
        where: { record_id: recordId, is_available: true },
        data: {
          visibility: dto.visibility,
          access_group_id:
            dto.visibility === RecordVisibility.RESEARCH_GROUP
              ? updated.group_id
              : null,
        },
      });
    }

    return this.respond(updated, callerId);
  }

  /**
   * Confirms a draft: DRAFT → RESEARCHER_CONFIRMED.
   *
   * Confirming is the researcher saying "this is what I found, and here
   * is how I found it". A record with no claim and no method has nothing
   * to confirm, so both are required — the transition is refused with a
   * `400` naming the missing field rather than accepted as a claim.
   */
  async confirm(
    recordId: string,
    callerId: string,
  ): Promise<RecordResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    if (row.record_status !== RecordStatus.DRAFT) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordInvalidState,
        HttpStatus.CONFLICT,
      );
    }

    if (!row.claim?.trim()) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordClaimRequired,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!row.methodology?.trim()) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordMethodologyRequired,
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.research_records.update({
      where: { id: recordId },
      data: { record_status: RecordStatus.RESEARCHER_CONFIRMED },
    });

    return this.respond(updated, callerId);
  }

  /**
   * Validates a confirmed record: RESEARCHER_CONFIRMED → VALIDATED.
   *
   * Validation is the trust gate, and the gate is an ACT somebody
   * performs. The row it writes says who checked the record, what kind
   * of check it was, and what the check looked at — so a record that
   * says VALIDATED also says WHO vouched for it.
   *
   * The owner may validate their own record, where the owner
   * independently holds the authority the kind of check asks for: a
   * supervisor who owns their own record may validate it. What is
   * refused is a validation by somebody with no standing to make it,
   * not a validation by the author.
   *
   * The first validation advances the record. A later validation is
   * added to a record that is already validated: a second opinion does
   * not change what the record is, it strengthens it.
   */
  async validate(
    recordId: string,
    callerId: string,
    dto: CreateRecordValidationDto,
  ): Promise<RecordResponseDto> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);

    if (
      row.record_status !== RecordStatus.RESEARCHER_CONFIRMED &&
      row.record_status !== RecordStatus.VALIDATED
    ) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordInvalidState,
        HttpStatus.CONFLICT,
      );
    }

    if (
      !(await this.canValidate(recordId, row, callerId, dto.validationType))
    ) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordValidationNotPermitted,
        HttpStatus.FORBIDDEN,
      );
    }

    if (
      VALIDATION_TYPES_REQUIRING_EVIDENCE.includes(dto.validationType) &&
      !dto.evidence?.trim()
    ) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordValidationEvidenceRequired,
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.prisma.record_validations.findUnique({
      where: {
        record_id_validator_id_validation_type: {
          record_id: recordId,
          validator_id: callerId,
          validation_type: dto.validationType,
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordValidationDuplicate,
        HttpStatus.CONFLICT,
      );
    }

    await this.prisma.record_validations.create({
      data: {
        record_id: recordId,
        validator_id: callerId,
        validation_type: dto.validationType,
        evidence: dto.evidence?.trim() || null,
        note: dto.note?.trim() || null,
      },
    });

    if (row.record_status === RecordStatus.RESEARCHER_CONFIRMED) {
      await this.prisma.research_records.update({
        where: { id: recordId },
        data: { record_status: RecordStatus.VALIDATED },
      });
    }

    return this.respond(
      { ...row, record_status: RecordStatus.VALIDATED },
      callerId,
    );
  }

  /**
   * The validations of a record, for the caller.
   *
   * A validation names a person, so the list names them too: a reader
   * who is told a record was validated has to be able to see who vouched
   * for it.
   *
   * The order is stable: the newest validation first, then the id, so
   * two validations made in the same instant do not swap places.
   */
  async findValidations(
    recordId: string,
    callerId: string,
  ): Promise<RecordValidationResponseDto[]> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);

    const rows = await this.prisma.record_validations.findMany({
      where: { record_id: recordId },
      orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    });

    const validators = await this.resolveValidators(
      rows.map((entry) => entry.validator_id),
    );

    return rows.map((entry) =>
      this.toValidationResponse(
        entry,
        row.owner_id,
        validators.get(entry.validator_id),
      ),
    );
  }

  /**
   * Withdraws a validation.
   *
   * A validation is the validator's own assertion, so the validator may
   * withdraw it — while the record is still open. An archived record is
   * closed: what was said about it stays said.
   */
  async removeValidation(
    recordId: string,
    validationId: string,
    callerId: string,
  ): Promise<void> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);

    const validation = await this.prisma.record_validations.findUnique({
      where: { id: validationId },
      select: { id: true, record_id: true, validator_id: true },
    });

    if (!validation || validation.record_id !== recordId) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordValidationNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (validation.validator_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordValidationNotPermitted,
        HttpStatus.FORBIDDEN,
      );
    }

    if (row.record_status === RecordStatus.ARCHIVED) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordInvalidState,
        HttpStatus.CONFLICT,
      );
    }

    await this.prisma.record_validations.delete({
      where: { id: validationId },
    });
  }

  /**
   * Archives a record, from any state that is not already archived.
   *
   * Archiving is terminal and is the only way out of the lifecycle: a
   * record that is archived does not go back to draft. It leaves the
   * search index, and it can still be read by the people who could read
   * it before.
   */
  async archive(
    recordId: string,
    callerId: string,
  ): Promise<RecordResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    if (row.record_status === RecordStatus.ARCHIVED) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordInvalidState,
        HttpStatus.CONFLICT,
      );
    }

    const updated = await this.prisma.research_records.update({
      where: { id: recordId },
      data: { record_status: RecordStatus.ARCHIVED },
    });

    return this.respond(updated, callerId);
  }

  /**
   * Lists the works that report a record.
   *
   * This is the payoff endpoint: it answers "what was produced from this
   * record?". Only the works the caller may read are listed — a link
   * between a record and a work grants no access, so a private work of
   * somebody else stays private even when it reports a readable record.
   */
  async findOutputs(
    recordId: string,
    callerId: string,
  ): Promise<RecordOutputResponseDto[]> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);

    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        title: string | null;
        doi: string | null;
        output_type: string | null;
        sharing_status: string;
        import_state: string;
        owner_id: string | null;
        created_at: Date;
      }[]
    >`
      SELECT o.id,
             rev.title,
             o.doi,
             rev.output_type,
             o.sharing_status,
             o.import_state,
             o.owner_id,
             o.created_at
      FROM record_output_links link
      JOIN research_outputs o ON o.id = link.output_id
      LEFT JOIN LATERAL (
        SELECT r.title, r.output_type
        FROM output_revisions r
        WHERE r.output_id = o.id
        ORDER BY (r.released_at IS NULL), r.revision_no DESC
        LIMIT 1
      ) rev ON true
      WHERE link.record_id = ${recordId}::uuid
        AND can_view_output(${callerId}::uuid, o.id)
      ORDER BY o.created_at DESC, o.id DESC
    `;

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      doi: row.doi,
      outputType: row.output_type,
      sharingStatus:
        row.sharing_status as RecordOutputResponseDto['sharingStatus'],
      importState: row.import_state as RecordOutputResponseDto['importState'],
      ownerId: row.owner_id,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /**
   * Attaches an uploaded document to a record.
   *
   * The bytes are already in the storage: the caller prepared an upload
   * session, PUT the file there and confirmed it. This consumes that
   * session into the record, so the document and the record it belongs
   * to appear together.
   *
   * The file's audience follows the record's own. A file may never be
   * more widely visible than the record that carries it — the owner
   * widens the record, and the file follows it — so there is no audience
   * to choose here.
   *
   * Only the owner may attach: the attachment is the evidence behind the
   * claim, and the person who wrote the claim owns that evidence.
   */
  async attachFile(
    recordId: string,
    callerId: string,
    uploadId: string,
  ): Promise<RecordFileResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    const file = await this.prisma.$transaction(async (tx) => {
      await this.uploads.consumeVerifiedUpload(
        tx,
        callerId,
        uploadId.toLowerCase(),
        row.id,
        row.visibility as RecordVisibility,
        row.visibility as RecordVisibility,
      );

      const created = await tx.record_files.findFirst({
        where: { record_id: row.id },
        orderBy: [{ uploaded_at: 'desc' }, { id: 'desc' }],
      });

      /*
       * A document that is only as wide as the group also names that
       * group, so the reach of the file is the reach of the record
       * without a second lookup.
       */
      if (created && row.visibility === RecordVisibility.RESEARCH_GROUP) {
        return tx.record_files.update({
          where: { id: created.id },
          data: { access_group_id: row.group_id },
        });
      }

      return created;
    });

    return this.toFileResponse(file!);
  }

  /**
   * Detaches a document from a record.
   *
   * The payload stays in the storage — the file is marked unavailable
   * rather than deleted — so a reader who already downloaded it is not
   * left with a broken reference, and a mistake is recoverable.
   *
   * Only the owner may detach.
   */
  async removeFile(
    recordId: string,
    callerId: string,
    fileId: string,
  ): Promise<RecordFileResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    const file = await this.prisma.record_files.findFirst({
      where: { id: fileId.toLowerCase(), record_id: row.id },
    });

    if (!file) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordFileNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const removed = await this.prisma.record_files.update({
      where: { id: file.id },
      data: { is_available: false },
    });

    return this.toFileResponse(removed);
  }

  /**
   * One attached file, in the public shape.
   */
  private toFileResponse(row: {
    id: string;
    file_name: string;
    mime_type: string;
    size_bytes: bigint;
    visibility: string;
    uploaded_at: Date;
  }): RecordFileResponseDto {
    return {
      id: row.id,
      fileName: row.file_name,
      mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes),
      visibility: row.visibility as RecordFileResponseDto['visibility'],
      uploadedAt: row.uploaded_at.toISOString(),
    };
  }

  /**
   * Creates a lineage edge on a record.
   *
   * The record in the path is the SUCCESSOR — it stands on the other
   * record. The predecessor may be omitted, which declares the record a
   * root of the lineage.
   *
   * Only the owner may write the lineage: a lineage edge is a claim about
   * how two records relate, and the person who wrote the record owns
   * that claim.
   */
  async createLineage(
    recordId: string,
    callerId: string,
    dto: CreateRecordLineageDto,
  ): Promise<RecordLineageResponseDto> {
    const row = await this.load(recordId);
    this.assertOwner(row, callerId);

    const predecessorId = dto.predecessorRecordId ?? null;

    if (predecessorId === recordId) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordLineageSelfLink,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (predecessorId) {
      const predecessor = await this.load(predecessorId);
      // The predecessor must be readable by the caller: a lineage edge
      // names another record, and naming a record the caller cannot
      // read would leak its existence.
      await this.assertCanView(predecessor, callerId);
    }

    const edge = await this.prisma.record_lineage.create({
      data: {
        successor_record_id: recordId,
        predecessor_record_id: predecessorId,
        inheritance_type: dto.inheritanceType,
        rbl_origin_flag: dto.rblOriginFlag ?? false,
      },
    });

    return this.toLineageResponse(edge, 'OUTBOUND');
  }

  /**
   * Lists the lineage edges of a record, in both directions.
   *
   * An edge whose other end is invisible to the caller is left out: the
   * edge names another record, and a reader who may not read that record
   * must not learn that it exists.
   */
  async findLineage(
    recordId: string,
    callerId: string,
  ): Promise<RecordLineageResponseDto[]> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);

    const edges = await this.prisma.record_lineage.findMany({
      where: {
        OR: [
          { successor_record_id: recordId },
          { predecessor_record_id: recordId },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });

    const otherIds = [
      ...new Set(
        edges.map((edge) =>
          edge.successor_record_id === recordId
            ? edge.predecessor_record_id
            : edge.successor_record_id,
        ),
      ),
    ].filter((id): id is string => Boolean(id));

    const visible = await this.visibleRecordIds(otherIds, callerId);

    return edges
      .filter((edge) => {
        const other =
          edge.successor_record_id === recordId
            ? edge.predecessor_record_id
            : edge.successor_record_id;
        return !other || visible.has(other);
      })
      .map((edge) =>
        this.toLineageResponse(
          edge,
          edge.successor_record_id === recordId ? 'OUTBOUND' : 'INBOUND',
        ),
      );
  }

  /**
   * Removes a lineage edge.
   *
   * Only the owner of the successor record may remove the edge: the edge
   * is the successor's claim about its own lineage.
   */
  async removeLineage(
    lineageId: string,
    callerId: string,
  ): Promise<RecordLineageResponseDto> {
    const edge = await this.prisma.record_lineage.findUnique({
      where: { id: lineageId },
    });

    if (!edge) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordLineageNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const successor = await this.load(edge.successor_record_id);
    this.assertOwner(successor, callerId);

    await this.prisma.record_lineage.delete({ where: { id: lineageId } });

    return this.toLineageResponse(edge, 'OUTBOUND');
  }

  /**
   * Whether the caller may link a work to a record.
   *
   * A work names the record it was written from, and naming a record
   * the caller may not read would leak its existence. The caller has to
   * be able to READ the record — linking to it is not an authority over
   * it: the owner of the record keeps the right to change it.
   */
  async canLinkTo(recordId: string, callerId: string): Promise<boolean> {
    const row = await this.prisma.research_records.findUnique({
      where: { id: recordId },
      select: {
        owner_id: true,
        visibility: true,
        group_id: true,
        project_id: true,
      },
    });

    if (!row) {
      return false;
    }

    return this.canView(row, callerId);
  }

  /**
   * The records a work reports, for the caller.
   *
   * The list is read through `record_output_links`: the work names the
   * records it was written from, and the relation is many to many.
   *
   * A record the caller may not read is LEFT OUT rather than refused.
   * The work is readable, so the endpoint answers — but naming a record
   * the caller cannot read would leak its existence. This mirrors how
   * `findLineage` leaves out an edge whose other end is invisible.
   *
   * The order is stable: the newest link first, then the id of the
   * record, so two links made in the same instant do not swap places
   * between two reads.
   */
  async findLinkedRecords(
    outputId: string,
    callerId: string,
  ): Promise<RecordLinkedResponseDto[]> {
    const links = await this.prisma.record_output_links.findMany({
      where: { output_id: outputId },
      orderBy: [{ created_at: 'desc' }, { record_id: 'asc' }],
      select: { record_id: true },
    });

    const recordIds = [...new Set(links.map((link) => link.record_id))];
    if (recordIds.length === 0) {
      return [];
    }

    const visible = await this.visibleRecordIds(recordIds, callerId);
    if (visible.size === 0) {
      return [];
    }

    const rows = await this.prisma.research_records.findMany({
      where: { id: { in: [...visible] } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));

    // The owner of each record is named on the card, so the account and
    // its profile are read once for the whole list rather than once per
    // record.
    const owners = await this.resolveOwners(rows.map((row) => row.owner_id));

    return recordIds
      .filter((recordId) => visible.has(recordId))
      .map((recordId) => byId.get(recordId))
      .filter((row): row is RecordRow => row !== undefined)
      .map((row) => this.toLinkedResponse(row, owners.get(row.owner_id)));
  }

  /**
   * The researchers who own a set of records.
   *
   * The card names the owner, and a name is only useful with a face
   * beside it, so the account and its profile are read together: the
   * account carries the name and the profile carries the picture.
   *
   * The profile row is optional — `users.researcher_profiles` is a
   * one-to-one relation that may be absent — so it is joined in rather
   * than assumed, and a researcher without one simply has no picture.
   *
   * The key of the map is the user id; the value is what the card needs
   * about them.
   */
  private async resolveOwners(
    userIds: string[],
  ): Promise<Map<string, { name: string; avatarUrl: string | null }>> {
    const ids = [...new Set(userIds.filter((id) => Boolean(id)))];
    if (ids.length === 0) return new Map();

    const rows = await this.prisma.users.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        full_name: true,
        researcher_profiles: { select: { avatar_storage_key: true } },
      },
    });

    return new Map(
      rows.map((row) => [
        row.id,
        {
          name: row.full_name,
          avatarUrl: avatarUrlFor(
            row.id,
            row.researcher_profiles?.avatar_storage_key,
          ),
        },
      ]),
    );
  }

  /**
   * Recomputes the published state of the given records.
   *
   * A record is PUBLISHED when at least one SHARED work reports it: the
   * work is the artifact the world can read, so the record behind it
   * has been reported. A work that is still a DRAFT, or that has been
   * ARCHIVED — taken out of every shared surface — does not report
   * anything to the world, so it does not publish the record either.
   *
   * The state is computed from the LINKS, never from a flag: the answer
   * is read from the rows that exist now, so a link that was removed
   * cannot leave a record behind that says it was published.
   *
   * The writes happen inside the caller's transaction, so a record is
   * never seen published before the work that publishes it is visible.
   */
  async syncPublishedState(
    tx: Prisma.TransactionClient,
    recordIds: string[],
  ): Promise<void> {
    const ids = [...new Set(recordIds)];
    if (ids.length === 0) {
      return;
    }

    const shared = await tx.record_output_links.findMany({
      where: {
        record_id: { in: ids },
        research_outputs: { sharing_status: OutputSharingStatus.SHARED },
      },
      select: { record_id: true },
    });
    const published = new Set(shared.map((row) => row.record_id));

    for (const recordId of ids) {
      await tx.research_records.update({
        where: { id: recordId },
        data: {
          pub_status: published.has(recordId)
            ? PublicationStatusEnum.PUBLISHED
            : PublicationStatusEnum.UNPUBLISHED,
        },
      });
    }
  }

  /**
   * The records a work reports, as ids.
   *
   * The outputs module asks for this when the sharing state of a work
   * changes — publishing it or archiving it — because the published
   * state of the records behind it follows the work.
   */
  async linkedRecordIds(
    tx: Prisma.TransactionClient,
    outputId: string,
  ): Promise<string[]> {
    const links = await tx.record_output_links.findMany({
      where: { output_id: outputId },
      select: { record_id: true },
    });
    return [...new Set(links.map((link) => link.record_id))];
  }

  /**
   * Recomputes the published state of the records a work reports.
   *
   * The same rule as `syncPublishedState`, with the records taken from
   * the links of the work rather than from the caller. It is what the
   * outputs module calls when the sharing state of a work changes.
   */
  async syncPublishedStateForOutput(
    tx: Prisma.TransactionClient,
    outputId: string,
  ): Promise<void> {
    await this.syncPublishedState(tx, await this.linkedRecordIds(tx, outputId));
  }

  /**
   * Loads a record or refuses with `404 record_not_found`.
   */
  private async load(recordId: string): Promise<RecordRow> {
    const row = await this.prisma.research_records.findUnique({
      where: { id: recordId },
    });

    if (!row) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    return row;
  }

  /**
   * Whether the caller may perform a validation of the given kind.
   *
   * The question is not "is this your record" but "do you hold the
   * authority this kind of check asks for". The two are separate: a
   * supervisor who owns their own record may validate it, because they
   * hold the authority; a peer may not validate a record they cannot
   * read, because then they are not checking anything.
   *
   * The kind decides the authority:
   *
   * - `SUPERVISOR` — the lead of the record's group, the lead of the
   *   record's project, or an admin.
   * - the other four — any researcher who may read the record.
   *
   * The decision is the one the `can_validate_record` SQL function makes,
   * so the database and the API agree.
   */
  private async canValidate(
    recordId: string,
    row: RecordAccessRow,
    callerId: string,
    validationType: ValidationType,
  ): Promise<boolean> {
    const [decision] =
      (await this.prisma.$queryRaw<{ allowed: boolean }[]>`
        SELECT can_validate_record(
          ${callerId}::uuid,
          ${recordId}::uuid,
          ${validationType}::validation_type
        ) AS allowed
      `) ?? [];

    return decision?.allowed ?? false;
  }

  /**
   * The researchers who performed a set of validations.
   *
   * The validation names a person, so the list has to show a name: the
   * account and its profile are read together, because the account
   * carries the name and the profile carries the picture.
   *
   * The profile row is optional — `users.researcher_profiles` is a
   * one-to-one relation that may be absent — so it is joined in rather
   * than assumed, and a researcher without one simply has no picture.
   */
  private async resolveValidators(
    userIds: string[],
  ): Promise<Map<string, { name: string; avatarUrl: string | null }>> {
    const ids = [...new Set(userIds.filter((id) => Boolean(id)))];
    if (ids.length === 0) return new Map();

    const rows = await this.prisma.users.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        full_name: true,
        researcher_profiles: {
          select: { avatar_storage_key: true },
        },
      },
    });

    return new Map(
      rows.map((row) => [
        row.id,
        {
          name: row.full_name,
          avatarUrl: avatarUrlFor(
            row.id,
            row.researcher_profiles?.avatar_storage_key,
          ),
        },
      ]),
    );
  }

  /**
   * Maps a validation onto the public response shape.
   *
   * The flag says whether the validator owns the record: a record may be
   * validated by its own owner where the owner holds the authority the
   * kind of check asks for, and a reader deserves to see that the check
   * was self-attested.
   */
  private toValidationResponse(
    validation: {
      id: string;
      validator_id: string;
      validation_type: ValidationType;
      evidence: string | null;
      note: string | null;
      created_at: Date;
    },
    ownerId: string,
    validator?: { name: string; avatarUrl: string | null },
  ): RecordValidationResponseDto {
    return {
      id: validation.id,
      validatorId: validation.validator_id,
      validatorName: validator?.name ?? '',
      validatorAvatarUrl: validator?.avatarUrl ?? null,
      validationType: validation.validation_type,
      evidence: validation.evidence,
      note: validation.note,
      isSelfValidation: validation.validator_id === ownerId,
      createdAt: validation.created_at.toISOString(),
    };
  }

  /**
   * The validations of the given records, keyed by record.
   *
   * The validations are loaded in one query rather than one per record,
   * so a page of records does not turn into a page of round trips.
   */
  private async loadValidations(
    recordIds: string[],
  ): Promise<Map<string, RecordValidationResponseDto[]>> {
    const validations = new Map<string, RecordValidationResponseDto[]>();
    if (recordIds.length === 0) return validations;

    const rows = await this.prisma.record_validations.findMany({
      where: { record_id: { in: recordIds } },
      orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    });

    if (rows.length === 0) return validations;

    const validators = await this.resolveValidators(
      rows.map((row) => row.validator_id),
    );

    const owners = await this.prisma.research_records.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.record_id))] } },
      select: { id: true, owner_id: true },
    });
    const ownerByRecord = new Map(owners.map((row) => [row.id, row.owner_id]));

    for (const row of rows) {
      const entry = validations.get(row.record_id) ?? [];
      entry.push(
        this.toValidationResponse(
          row,
          ownerByRecord.get(row.record_id) ?? '',
          validators.get(row.validator_id),
        ),
      );
      validations.set(row.record_id, entry);
    }

    return validations;
  }

  /**
   * The kinds of validation the caller may perform on a record.
   *
   * The answer is asked of the database once per kind, because the
   * authority depends on the kind: a group lead may perform a
   * SUPERVISOR check but is nobody special for a PEER_REVIEW one, and an
   * ordinary researcher may perform a peer review but not a supervisor
   * check.
   *
   * An empty list means the caller may not validate the record at all.
   */
  private async allowedValidationTypes(
    recordId: string,
    callerId: string,
  ): Promise<ValidationType[]> {
    const rows =
      (await this.prisma.$queryRaw<{ validation_type: ValidationType }[]>`
        SELECT kind::text AS validation_type
        FROM unnest(enum_range(NULL::validation_type)) AS kind
        WHERE can_validate_record(
          ${callerId}::uuid,
          ${recordId}::uuid,
          kind
        )
      `) ?? [];

    return rows.map((row) => row.validation_type);
  }

  /**
   * The kinds of validation the caller may perform on each of several
   * records.
   *
   * The map holds only the records the caller may validate, so a record
   * that is missing from it is one the caller may not validate. The
   * kinds are asked of the database once per kind for the whole page,
   * so a page of records costs a handful of queries rather than one
   * per record.
   */
  private async allowedValidationTypesForRecords(
    recordIds: string[],
    callerId: string,
  ): Promise<Map<string, ValidationType[]>> {
    const allowed = new Map<string, ValidationType[]>();
    if (recordIds.length === 0) return allowed;

    const rows =
      (await this.prisma.$queryRaw<
        { record_id: string; validation_type: ValidationType }[]
      >`
        SELECT r.id AS record_id, kind::text AS validation_type
        FROM unnest(enum_range(NULL::validation_type)) AS kind
        CROSS JOIN unnest(${recordIds}::uuid[]) AS r(id)
        WHERE can_validate_record(
          ${callerId}::uuid,
          r.id,
          kind
        )
      `) ?? [];

    for (const row of rows) {
      const entry = allowed.get(row.record_id) ?? [];
      entry.push(row.validation_type);
      allowed.set(row.record_id, entry);
    }

    return allowed;
  }

  /**
   * Builds the response of one record.
   *
   * The validations and the files are read here rather than by each
   * caller, so no endpoint can answer with a record that quietly omits
   * who validated it.
   */
  private async respond(
    row: RecordRow,
    callerId: string,
  ): Promise<RecordResponseDto> {
    const [files, validations, allowed] = await Promise.all([
      this.filesOf(row.id),
      this.validationsOf(row.id),
      this.allowedValidationTypes(row.id, callerId),
    ]);

    return this.toResponse(
      row,
      callerId,
      files,
      validations,
      allowed.length > 0,
    );
  }

  /**
   * The validations of one record, for the response shape.
   */
  private async validationsOf(
    recordId: string,
  ): Promise<RecordValidationResponseDto[]> {
    const rows = await this.prisma.record_validations.findMany({
      where: { record_id: recordId },
      orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    });

    if (rows.length === 0) return [];

    const validators = await this.resolveValidators(
      rows.map((row) => row.validator_id),
    );
    const record = await this.prisma.research_records.findUnique({
      where: { id: recordId },
      select: { owner_id: true },
    });

    return rows.map((row) =>
      this.toValidationResponse(
        row,
        record?.owner_id ?? '',
        validators.get(row.validator_id),
      ),
    );
  }

  /**
   * Only the owner may write a record.
   */
  private assertOwner(row: RecordRow, callerId: string): void {
    if (row.owner_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordNotOwner,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Refuses a record the caller may not read.
   */
  private async assertCanView(row: RecordRow, callerId: string): Promise<void> {
    if (await this.canView(row, callerId)) {
      return;
    }

    throw new CodedHttpException(
      domainErrorCodes.records.recordAccessDenied,
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Whether the caller may read a record.
   *
   * It is the same question `assertCanView` asks, with the answer rather
   * than the refusal — the download of an attached document needs it,
   * because the document's reach is the record's reach.
   */
  async assertCanViewRecord(recordId: string, callerId: string): Promise<void> {
    const row = await this.load(recordId);
    await this.assertCanView(row, callerId);
  }

  /**
   * Whether the caller may read a record.
   *
   * The audience decides:
   *
   * - `PRIVATE` — the owner alone.
   * - `RESEARCH_GROUP` — the owner, the members of the record's group and
   *   the members and the lead of the record's project.
   * - `FPTU_COMMUNITY` — every active signed-in researcher.
   */
  private async canView(
    row: RecordAccessRow,
    callerId: string,
  ): Promise<boolean> {
    if (row.owner_id === callerId) {
      return true;
    }

    if (row.visibility === RecordVisibility.PRIVATE) {
      return false;
    }

    if (row.visibility === RecordVisibility.FPTU_COMMUNITY) {
      return this.isResearcher(callerId);
    }

    // RESEARCH_GROUP: the group of the record and the project of the
    // record both reach the reader.
    if (row.group_id && (await this.isGroupMember(row.group_id, callerId))) {
      return true;
    }

    return row.project_id
      ? this.isProjectMember(row.project_id, callerId)
      : false;
  }

  /**
   * The `where` clause of the records the caller may read.
   *
   * It is the same reach as `canView`, expressed as a query so the list
   * and the detail read agree.
   */
  private visibleTo(
    callerId: string,
    isResearcher: boolean,
  ): Prisma.research_recordsWhereInput {
    const community: Prisma.research_recordsWhereInput[] = isResearcher
      ? [{ visibility: RecordVisibility.FPTU_COMMUNITY }]
      : [];

    const groupReach: Prisma.research_recordsWhereInput[] = [
      {
        research_groups: {
          is: {
            OR: [
              {
                group_members: {
                  some: {
                    user_id: callerId,
                    role: GroupMemberRole.GROUP_LEADER,
                    archived_at: null,
                  },
                },
              },
              {
                group_members: {
                  some: { user_id: callerId, archived_at: null },
                },
              },
            ],
          },
        },
      },
      {
        research_projects: {
          is: {
            OR: [
              {
                project_members: {
                  some: {
                    user_id: callerId,
                    membership_role: ProjectMemberRole.PROJECT_LEADER,
                  },
                },
              },
              { project_members: { some: { user_id: callerId } } },
              {
                research_groups: {
                  is: {
                    group_members: {
                      some: { user_id: callerId, archived_at: null },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    ];

    return {
      OR: [
        { owner_id: callerId },
        ...community,
        { visibility: RecordVisibility.RESEARCH_GROUP, OR: groupReach },
      ],
    };
  }

  /**
   * Whether the caller is an active researcher.
   *
   * The database owns the rule — `is_researcher` reads the
   * `effective_user_access` view, which resolves the FACULTY baseline and
   * the explicit grants — so the API asks the same question the rest of
   * the platform asks.
   */
  private async isResearcher(callerId: string): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT is_researcher(${callerId}::uuid) AS allowed
    `;
    return row?.allowed ?? false;
  }

  /**
   * Whether the caller is a member of a group.
   *
   * Mirrors the `is_group_member` SQL function
   * (`docs/database/ResearchOS.sql`, lines 1937-1942): the lead counts,
   * an archived membership does not, and the group has to be active.
   */
  private async isGroupMember(
    groupId: string,
    callerId: string,
  ): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT is_group_member(${callerId}::uuid, ${groupId}::uuid) AS allowed
    `;
    return row?.allowed ?? false;
  }

  /**
   * Whether the caller reaches a project.
   *
   * The project lead, the project's members and the members of the group
   * that owns the project all reach it — the same three ways
   * `ProjectsService` decides it (`projects.service.ts`, lines 79-89).
   */
  private async isProjectMember(
    projectId: string,
    callerId: string,
  ): Promise<boolean> {
    const project = await this.prisma.research_projects.findUnique({
      where: { id: projectId },
      include: {
        project_members: { where: { user_id: callerId } },
        research_groups: {
          include: {
            group_members: {
              where: { user_id: callerId, archived_at: null },
            },
          },
        },
      },
    });

    if (!project) {
      return false;
    }

    if (
      project.project_members.some(
        (member) => member.membership_role === ProjectMemberRole.PROJECT_LEADER,
      )
    ) {
      return true;
    }
    if (project.project_members.length > 0) {
      return true;
    }

    return (project.research_groups?.group_members.length ?? 0) > 0;
  }

  /**
   * The subset of the given records the caller may read.
   *
   * Used by the lineage list, which has to leave out the edges whose
   * other end is invisible.
   */
  private async visibleRecordIds(
    ids: string[],
    callerId: string,
  ): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const isResearcher = await this.isResearcher(callerId);
    const rows = await this.prisma.research_records.findMany({
      where: {
        AND: [{ id: { in: ids } }, this.visibleTo(callerId, isResearcher)],
      },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  /**
   * Refuses a container the caller may not file a record into.
   *
   * The group and the project of a record decide who may read it, so the
   * caller has to reach them — otherwise a record could be filed into a
   * container the caller does not belong to and locked away from
   * everyone.
   */
  private async assertContainerAccess(
    callerId: string,
    groupId: string | null | undefined,
    projectId: string | null | undefined,
  ): Promise<void> {
    if (groupId && !(await this.isGroupMember(groupId, callerId))) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordContainerInvalid,
        HttpStatus.FORBIDDEN,
      );
    }

    if (projectId && !(await this.isProjectMember(projectId, callerId))) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordContainerInvalid,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Refuses an audience the record or the caller cannot carry.
   *
   * - `RESEARCH_GROUP` needs a group: without one the audience names
   *   nobody, and the record would be readable by the group it does not
   *   have.
   * - `FPTU_COMMUNITY` needs a researcher account.
   * - A group the caller is not a member of cannot be chosen: the caller
   *   would share the record with a room it does not belong to.
   */
  private async assertVisibilityAllowed(
    row: RecordRow,
    callerId: string,
    visibility: RecordVisibility,
  ): Promise<void> {
    if (visibility === RecordVisibility.PRIVATE) {
      return;
    }

    if (visibility === RecordVisibility.FPTU_COMMUNITY) {
      if (!(await this.isResearcher(callerId))) {
        throw new CodedHttpException(
          domainErrorCodes.records.recordVisibilityInvalid,
          HttpStatus.FORBIDDEN,
        );
      }
      return;
    }

    if (!row.group_id) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordVisibilityInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!(await this.isGroupMember(row.group_id, callerId))) {
      throw new CodedHttpException(
        domainErrorCodes.records.recordVisibilityInvalid,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Maps a record onto the public response shape.
   */
  private toResponse(
    row: RecordRow,
    callerId: string,
    files: RecordFileResponseDto[] = [],
    validations: RecordValidationResponseDto[] = [],
    canValidate = false,
  ): RecordResponseDto {
    return {
      id: row.id,
      title: row.title,
      ownerId: row.owner_id,
      problemStatement: row.problem_statement,
      researchQuestions: row.research_questions,
      claim: row.claim,
      evidence: row.evidence,
      methodology: row.methodology,
      finding: row.finding,
      evidenceOfAiUse: row.evidence_of_ai_use,
      aiTaskDescription: row.ai_task_description,
      aiContributionSummary: row.ai_contribution_summary,
      humanDecisionPoints: row.human_decision_points,
      recordStatus: row.record_status,
      visibility: row.visibility,
      published: row.pub_status === 'PUBLISHED',
      groupId: row.group_id,
      projectId: row.project_id,
      topicId: row.topic_id,
      isOwner: row.owner_id === callerId,
      files,
      validations,
      canValidate,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  /**
   * Maps a record onto the card shape the linked-records list uses.
   *
   * It is the small sibling of `toResponse`: the same two axes — the
   * lifecycle and the audience — and the published flag that says whether
   * a shared work reports the record to the world.
   *
   * The owner is named and pictured, because a card that says "Owner" and
   * gives no name is a card the reader has to open to understand.
   */
  private toLinkedResponse(
    row: RecordRow,
    owner?: { name: string; avatarUrl: string | null },
  ): RecordLinkedResponseDto {
    return {
      id: row.id,
      title: row.title,
      claim: row.claim,
      recordStatus: row.record_status,
      visibility: row.visibility,
      ownerId: row.owner_id,
      ownerName: owner?.name ?? '',
      ownerAvatarUrl: owner?.avatarUrl ?? null,
      published: row.pub_status === 'PUBLISHED',
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  /**
   * The attachments of one record.
   *
   * The single-record shape of `loadFiles`, for the endpoints that answer
   * with one record rather than a page of them.
   */
  private async filesOf(recordId: string): Promise<RecordFileResponseDto[]> {
    const files = await this.loadFiles([recordId]);
    return files.get(recordId) ?? [];
  }

  /**
   * The attachments of the given records, keyed by record.
   *
   * The files are loaded in one query rather than one per record, so a
   * page of records does not turn into a page of round trips.
   */
  private async loadFiles(
    recordIds: string[],
  ): Promise<Map<string, RecordFileResponseDto[]>> {
    const files = new Map<string, RecordFileResponseDto[]>();
    if (recordIds.length === 0) return files;

    const rows = await this.prisma.record_files.findMany({
      where: { record_id: { in: recordIds }, is_available: true },
      orderBy: [{ uploaded_at: 'asc' }, { id: 'asc' }],
    });

    for (const row of rows) {
      const entry = files.get(row.record_id) ?? [];
      entry.push({
        id: row.id,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes),
        visibility: row.visibility as RecordFileResponseDto['visibility'],
        uploadedAt: row.uploaded_at.toISOString(),
      });
      files.set(row.record_id, entry);
    }

    return files;
  }

  /**
   * Maps a lineage edge onto the public response shape.
   */
  private toLineageResponse(
    edge: {
      id: string;
      successor_record_id: string;
      predecessor_record_id: string | null;
      inheritance_type: string;
      rbl_origin_flag: boolean;
      created_at: Date;
    },
    direction: 'OUTBOUND' | 'INBOUND',
  ): RecordLineageResponseDto {
    return {
      id: edge.id,
      successorRecordId: edge.successor_record_id,
      predecessorRecordId: edge.predecessor_record_id,
      inheritanceType: edge.inheritance_type,
      rblOriginFlag: edge.rbl_origin_flag,
      direction,
      createdAt: edge.created_at.toISOString(),
    };
  }
}
