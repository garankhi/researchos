import type {
  RecordFileResponseDto,
  RecordLineageResponseDto,
  RecordOutputResponseDto,
  RecordResponseDto,
  RecordValidationResponseDto,
} from '@/lib/api/models';
import type { LinkedWork } from '@/features/outputs';

/**
 * The lifecycle of a record.
 *
 * A record only moves forward: DRAFT → RESEARCHER_CONFIRMED → VALIDATED,
 * and ARCHIVED is reachable from anywhere. The type mirrors the API's
 * vocabulary so the screen can branch on it without translating.
 */
export type RecordStatus = RecordResponseDto['recordStatus'];

/**
 * Who may read a record.
 *
 * PRIVATE is the owner alone, RESEARCH_GROUP is the members of the
 * record's group and project, and FPTU_COMMUNITY is every signed-in
 * researcher.
 */
export type RecordVisibility = RecordResponseDto['visibility'];

/**
 * One document attached to a record.
 *
 * The attachment is evidence the claim was written from, so nothing is
 * read out of it — the screen only names it and says how big it is.
 */
export interface RecordFile {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  visibility: RecordFileResponseDto['visibility'];
  uploadedAt: string;
}

/**
 * One work that reports a record.
 */
export interface RecordWork {
  id: string;
  title: string | null;
  doi: string | null;
  outputType: string | null;
  sharingStatus: RecordOutputResponseDto['sharingStatus'];
  ownerId: string | null;
  createdAt: string;
}

/**
 * One edge of a record's lineage.
 */
export interface RecordLineageEdge {
  id: string;
  successorRecordId: string;
  predecessorRecordId: string | null;
  inheritanceType: string;
  rblOriginFlag: boolean;
  direction: RecordLineageResponseDto['direction'];
  createdAt: string;
}

/**
 * One validation of a record.
 *
 * A validation is an act somebody performed, so it names the person who
 * performed it. The flag says whether that person owns the record: a
 * record may be validated by its own owner where the owner holds the
 * authority the kind of check asks for, and a reader deserves to see the
 * check was self-attested.
 */
export interface RecordValidation {
  id: string;
  validatorId: string;
  validatorName: string;
  validatorAvatarUrl: string | null;
  validationType: RecordValidationResponseDto['validationType'];
  evidence: string | null;
  note: string | null;
  isSelfValidation: boolean;
  createdAt: string;
}

/**
 * The kind of check a validation is.
 */
export type ValidationType = RecordValidationResponseDto['validationType'];

/**
 * A record, as the detail screen reads it.
 */
export interface RecordDetail {
  id: string;
  title: string;
  ownerId: string;
  problemStatement: string | null;
  researchQuestions: string[];
  claim: string | null;
  evidence: string | null;
  methodology: string | null;
  finding: string | null;
  evidenceOfAiUse: boolean;
  aiTaskDescription: string | null;
  aiContributionSummary: string | null;
  humanDecisionPoints: string | null;
  recordStatus: RecordStatus;
  visibility: RecordVisibility;
  published: boolean;
  groupId: string | null;
  projectId: string | null;
  topicId: string | null;
  isOwner: boolean;
  files: RecordFile[];
  validations: RecordValidation[];
  canValidate: boolean;
  createdAt: string;
  updatedAt: string;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function mapRecordFile(dto: RecordFileResponseDto): RecordFile {
  return {
    id: dto.id,
    fileName: dto.fileName,
    mimeType: dto.mimeType,
    sizeBytes: dto.sizeBytes,
    visibility: dto.visibility,
    uploadedAt: dto.uploadedAt,
  };
}

export function mapRecord(dto: RecordResponseDto): RecordDetail {
  return {
    id: dto.id,
    title: dto.title,
    ownerId: dto.ownerId,
    problemStatement: asString(dto.problemStatement),
    researchQuestions: [...(dto.researchQuestions ?? [])],
    claim: asString(dto.claim),
    evidence: asString(dto.evidence),
    methodology: asString(dto.methodology),
    finding: asString(dto.finding),
    evidenceOfAiUse: dto.evidenceOfAiUse === true,
    aiTaskDescription: asString(dto.aiTaskDescription),
    aiContributionSummary: asString(dto.aiContributionSummary),
    humanDecisionPoints: asString(dto.humanDecisionPoints),
    recordStatus: dto.recordStatus,
    visibility: dto.visibility,
    published: dto.published === true,
    groupId: asString(dto.groupId),
    projectId: asString(dto.projectId),
    topicId: asString(dto.topicId),
    isOwner: dto.isOwner === true,
    files: (dto.files ?? []).map(mapRecordFile),
    validations: (dto.validations ?? []).map(mapRecordValidation),
    canValidate: dto.canValidate === true,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

export function mapRecordValidation(
  dto: RecordValidationResponseDto,
): RecordValidation {
  return {
    id: dto.id,
    validatorId: dto.validatorId,
    validatorName: dto.validatorName,
    validatorAvatarUrl: asString(dto.validatorAvatarUrl),
    validationType: dto.validationType,
    evidence: asString(dto.evidence),
    note: asString(dto.note),
    isSelfValidation: dto.isSelfValidation === true,
    createdAt: dto.createdAt,
  };
}

export function mapRecordWork(dto: RecordOutputResponseDto): RecordWork {
  return {
    id: dto.id,
    title: asString(dto.title),
    doi: asString(dto.doi),
    outputType: asString(dto.outputType),
    sharingStatus: dto.sharingStatus,
    ownerId: asString(dto.ownerId),
    createdAt: dto.createdAt,
  };
}

/**
 * A work that reports a record, in the shape the work card reads.
 *
 * The list of the works behind a record names them by id, and the card
 * reads the work itself from the detail endpoint — the same way the
 * linked works of a work do it. The id is what the card needs; the title
 * and the DOI are the fallback for a work whose revision has not landed
 * yet.
 */
export function toLinkedWork(work: RecordWork): LinkedWork {
  return {
    outputId: work.id,
    title: work.title,
    doi: work.doi,
  };
}

export function mapRecordLineageEdge(
  dto: RecordLineageResponseDto,
): RecordLineageEdge {
  return {
    id: dto.id,
    successorRecordId: dto.successorRecordId,
    predecessorRecordId: asString(dto.predecessorRecordId),
    inheritanceType: dto.inheritanceType,
    rblOriginFlag: dto.rblOriginFlag === true,
    direction: dto.direction,
    createdAt: dto.createdAt,
  };
}
