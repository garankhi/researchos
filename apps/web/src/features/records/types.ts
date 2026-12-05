import type {
  RecordFileResponseDto,
  RecordLineageResponseDto,
  RecordOutputResponseDto,
  RecordResponseDto,
} from '@/lib/api/models';

/**
 * The lifecycle of a finding.
 *
 * A record only moves forward: DRAFT → RESEARCHER_CONFIRMED → VALIDATED,
 * and ARCHIVED is reachable from anywhere. The type mirrors the API's
 * vocabulary so the screen can branch on it without translating.
 */
export type RecordStatus = RecordResponseDto['recordStatus'];

/**
 * Who may read a finding.
 *
 * PRIVATE is the owner alone, RESEARCH_GROUP is the members of the
 * record's group and project, and FPTU_COMMUNITY is every signed-in
 * researcher.
 */
export type RecordVisibility = RecordResponseDto['visibility'];

/**
 * One document attached to a finding.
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
 * One work that reports a finding.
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
 * A finding, as the detail screen reads it.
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
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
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
