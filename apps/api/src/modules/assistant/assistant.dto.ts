import { draftResults, type DraftResult } from './assistant-record-draft.js';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { labTabs, type LabTab } from './assistant-limits.js';
import { stepKinds, stepStatuses } from './assistant-steps.js';
import { ResearchDiscoveryDto } from './research.dto.js';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsBoolean,
  IsString,
  IsUUID,
  Length,
  ValidateIf,
} from 'class-validator';

// Recover the original JSON value before implicit conversion (e.g. "false" -> true).
function original({ obj, key }: TransformFnParams): unknown {
  const value: unknown = obj[key];
  return typeof value === 'string' ? value.trim() : value;
}
const supplied = (_: unknown, value: unknown) => value !== undefined;

export class CreateAssistantConversationDto {
  @ApiProperty({
    description: 'Title displayed in the conversation list.',
    minLength: 1,
    maxLength: 200,
  })
  @Transform(original)
  @IsString()
  @Length(1, 200)
  title: string;
}

export class UpdateAssistantConversationDto {
  @ApiPropertyOptional({
    description: 'Replacement title.',
    minLength: 1,
    maxLength: 200,
  })
  @ValidateIf(supplied)
  @Transform(original)
  @IsString()
  @Length(1, 200)
  title?: string;

  @ApiPropertyOptional({ description: 'True to archive, false to restore.' })
  @ValidateIf(supplied)
  @Transform(original)
  @IsBoolean()
  archived?: boolean;
}

export class SendAssistantMessageDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Fresh v4 UUID for each intentional turn. Reusing a key returns 409.',
  })
  @Transform(original)
  @IsUUID('4')
  requestId: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 8000,
    description: 'Prompt. Omit for a retry.',
  })
  @ValidateIf(supplied)
  @Transform(original)
  @IsString()
  @Length(1, 8000)
  content?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Latest failed or cancelled reply. Omit for a new turn.',
  })
  @ValidateIf(supplied)
  @Transform(original)
  @IsUUID()
  retryOf?: string;
}

export class AssistantIdDto {
  @ApiProperty({
    description: 'Unique identifier of this resource.',
    format: 'uuid',
  })
  id: string;
}

export class AssistantConversationDto extends AssistantIdDto {
  @ApiProperty({ description: 'Title displayed in the history.' })
  title: string;
  @ApiProperty({
    description: 'Archived conversations are read-only until restored.',
  })
  archived: boolean;
  @ApiProperty({
    description: 'Last conversation change in UTC.',
    format: 'date-time',
  })
  updatedAt: Date;
}

export class AssistantSourceDto extends AssistantIdDto {
  @ApiProperty({ description: 'ResearchOS entity type for the detail link.' })
  kind: string;
  @ApiProperty({ description: 'Current title visible to the caller.' })
  title: string;
  @ApiProperty({
    description: 'Up to 400 characters of visible metadata, never PDF text.',
  })
  excerpt: string;
  @ApiPropertyOptional({
    description:
      'An indexed PDF is available to analyze for the current viewer.',
  })
  pdfAvailable?: boolean;
  @ApiPropertyOptional({
    description: 'Authorized PDF file for this passage.',
    format: 'uuid',
  })
  fileId?: string;
  @ApiPropertyOptional({
    description: 'One-based page number in the selected PDF.',
  })
  page?: number;
  @ApiPropertyOptional({ description: 'Only part of the PDF was indexed.' })
  partial?: boolean;
  @ApiPropertyOptional({ description: 'This page uses OCR text.' })
  ocr?: boolean;
  @ApiPropertyOptional({
    description:
      'Fingerprints for locating verified citations on this authorized page. No PDF text.',
    type: [String],
  })
  highlights?: string[];
}

export class AssistantAnalyticsRowDto {
  @ApiProperty({ description: 'Visible dimension label.' }) label: string;
  @ApiProperty({ description: 'Distinct entity count within this row.' })
  count: number;
  @ApiPropertyOptional({
    description: 'Entity category for the linked dimension.',
  })
  kind?: string;
  @ApiPropertyOptional({
    description: 'Visible entity identifier for the linked dimension.',
    format: 'uuid',
  })
  id?: string;
}

export class AssistantAnalyticsDto {
  @ApiProperty({ description: 'Counted entity category.' }) metric: string;
  @ApiProperty({ description: 'Dimension for grouping distinct entities.' })
  groupBy: string;
  @ApiPropertyOptional({ description: 'Literal text filter.' })
  keyword?: string;
  @ApiPropertyOptional({ description: 'First publication year, inclusive.' })
  fromYear?: number;
  @ApiPropertyOptional({ description: 'Last publication year, inclusive.' })
  toYear?: number;
  @ApiProperty({ description: 'Minimum distinct entities per group.' })
  minimum: number;
  @ApiProperty({ description: 'Maximum number of displayed rows.' })
  limit: number;
  @ApiProperty({
    description:
      'Require authors to participate in an ongoing visible project.',
  })
  activeProject: boolean;
  @ApiPropertyOptional({ description: 'Work group name filter.' })
  groupName?: string;
  @ApiPropertyOptional({ description: 'Linked author name filter.' })
  authorName?: string;
  @ApiProperty({
    description:
      'Distinct matching entities. With a minimum or an active project filter, only those of the qualifying groups.',
  })
  total: number;
  @ApiPropertyOptional({
    description:
      'Entities of the total that are in no group, such as papers without a visible lab. Absent if the total does not cover them.',
  })
  ungrouped?: number;
  @ApiProperty({
    description: 'Qualifying groups before applying the row limit.',
  })
  groupCount: number;
  @ApiProperty({
    description: 'Ranked visible dimensions, empty for totals.',
    type: [AssistantAnalyticsRowDto],
  })
  rows: AssistantAnalyticsRowDto[];
}

export class AssistantPdfClaimDto {
  @ApiPropertyOptional({
    description:
      'Comparison criterion for the finding. Absent on legacy answers.',
  })
  aspect?: string;
  @ApiProperty({
    description: 'Paraphrased finding after citation verification.',
  })
  text: string;
  @ApiProperty({
    description: 'One-based references to the current sources.',
    type: [Number],
  })
  refs: number[];
}

export class AssistantListDto {
  @ApiProperty({
    description:
      'Collection of visible publications, research projects, groups, or opportunities.',
    enum: ['papers', 'projects', 'groups', 'opportunities'],
  })
  entity: string;
  @ApiProperty({
    description: 'Chronological order or a stable shuffle for this list.',
    enum: ['newest', 'oldest', 'random'],
  })
  order: string;
  @ApiProperty({ description: 'Maximum number of sources on this page.' })
  limit: number;
  @ApiProperty({
    description: 'Number of matching items skipped before this page.',
  })
  offset: number;
  @ApiPropertyOptional({
    description: 'Literal topic in the title or summary.',
  })
  keyword?: string;
  @ApiPropertyOptional({
    description: 'Earliest publication or project creation year, inclusive.',
  })
  fromYear?: number;
  @ApiPropertyOptional({
    description: 'Latest publication or project creation year, inclusive.',
  })
  toYear?: number;
  @ApiPropertyOptional({ description: 'Accessible PDF with indexed passages.' })
  hasPdf?: boolean;
  @ApiPropertyOptional({
    description: 'Requested project status or effective recruitment status.',
  })
  status?: string;
}
export class AssistantStepDetailDto {
  @ApiPropertyOptional({
    description: 'Target collection or entity scope.',
  })
  scope?: string;
  @ApiPropertyOptional({
    description: 'Count of visible items or distinct entities returned.',
  })
  resultCount?: number;
  @ApiPropertyOptional({
    description: 'Whether local semantic vector retrieval contributed.',
  })
  semantic?: boolean;
  @ApiPropertyOptional({
    description: 'Counted analytics metric.',
  })
  metric?: string;
  @ApiPropertyOptional({
    description: 'Analytics grouping dimension.',
  })
  groupBy?: string;
  @ApiPropertyOptional({
    description: 'Claims verified against PDF passages.',
  })
  verifiedClaims?: number;
  @ApiPropertyOptional({
    description: 'Claims rejected during verification.',
  })
  rejectedClaims?: number;
  @ApiPropertyOptional({
    description: 'Machine-friendly status note without private data.',
  })
  note?: string;
}

export class AssistantStepDto {
  @ApiProperty({ description: 'Stable step identifier within this turn.' })
  id: string;
  @ApiProperty({
    description: 'Step category for icons and localized labels.',
    enum: [...stepKinds],
  })
  kind: (typeof stepKinds)[number];
  @ApiProperty({
    description: 'Execution outcome for this step.',
    enum: [...stepStatuses],
  })
  status: (typeof stepStatuses)[number];
  @ApiPropertyOptional({
    description: 'Step duration in milliseconds.',
  })
  durationMs?: number;
  @ApiPropertyOptional({
    description: 'Privacy-safe execution metadata for expandable details.',
    type: AssistantStepDetailDto,
  })
  detail?: AssistantStepDetailDto;
}

export class AssistantRecordDraftDto {
  @ApiProperty({
    description: 'Proposed title for the draft research record.',
    maxLength: 500,
  })
  title: string;
  @ApiPropertyOptional({
    description: 'Proposed problem statement.',
    maxLength: 4000,
  })
  problemStatement?: string;
  @ApiPropertyOptional({
    description: 'Proposed research questions.',
    type: [String],
  })
  researchQuestions?: string[];
  @ApiPropertyOptional({
    description: 'Proposed core claim.',
    maxLength: 4000,
  })
  claim?: string;
  @ApiPropertyOptional({
    description: 'Proposed methodology, datasets, or protocols.',
    maxLength: 4000,
  })
  methodology?: string;
  @ApiPropertyOptional({
    description: 'Proposed supporting evidence summary.',
    maxLength: 4000,
  })
  evidence?: string;
  @ApiPropertyOptional({
    description: 'Proposed main finding.',
    maxLength: 4000,
  })
  finding?: string;
  @ApiPropertyOptional({
    description: 'Results left out because they could not be verified.',
    enum: draftResults,
    enumName: 'AssistantDraftResult',
    isArray: true,
  })
  omitted?: DraftResult[];
  @ApiPropertyOptional({
    description:
      'Results that are shorter than proposed, because a part of them could not be verified.',
    enum: draftResults,
    enumName: 'AssistantDraftResult',
    isArray: true,
  })
  shortened?: DraftResult[];
}

export class AssistantEvidenceDto {
  @ApiPropertyOptional({
    description:
      'Structured Research Record draft proposed for explicit researcher review and confirmation. Nothing is saved until the user confirms.',
    type: AssistantRecordDraftDto,
  })
  recordDraft?: AssistantRecordDraftDto;
  @ApiPropertyOptional({
    description:
      'Privacy-safe ordered execution steps captured during this turn.',
    type: [AssistantStepDto],
  })
  steps?: AssistantStepDto[];
  @ApiPropertyOptional({
    description:
      'Ranked papers with live, permission-checked reasons and author links in source order.',
    type: ResearchDiscoveryDto,
  })
  discovery?: ResearchDiscoveryDto;
  @ApiPropertyOptional({
    description: 'Validated filters and pagination for a live list.',
    type: AssistantListDto,
  })
  listing?: AssistantListDto;
  @ApiPropertyOptional({
    description:
      'Requested PDF comparison criteria, including those with missing evidence.',
    type: [String],
  })
  pdfAspects?: string[];
  @ApiPropertyOptional({
    description:
      'Verified findings for comparing two or three currently accessible PDFs.',
    type: [AssistantPdfClaimDto],
  })
  pdfClaims?: AssistantPdfClaimDto[];
  @ApiPropertyOptional({
    description:
      'Some PDF claims or works could not be substantiated. Only verified claims are shown.',
  })
  partialAnswer?: boolean;
  @ApiPropertyOptional({
    description: 'Answer based on passages from explicitly selected PDFs.',
  })
  pdf?: boolean;
  @ApiPropertyOptional({
    description: 'Live counts recomputed with the current permissions.',
    type: AssistantAnalyticsDto,
  })
  analytics?: AssistantAnalyticsDto;
  @ApiProperty({
    description:
      'Grounded Markdown after rechecking all supporting sources. Empty if unavailable.',
  })
  answer: string;
  @ApiProperty({
    description: 'Sources in citation order, filtered for the current viewer.',
    type: [AssistantSourceDto],
  })
  sources: AssistantSourceDto[];
  @ApiPropertyOptional({
    description:
      'For each “[N]” in the answer, in order, the tab of the lab page that shows the statement. “overview” for the page itself and for other kinds of sources.',
    enum: labTabs,
    isArray: true,
  })
  citationTabs?: LabTab[];
  @ApiPropertyOptional({
    description:
      'Reason for a limited answer: quota, unavailable, invalid, changed, empty, noPrevious, unsupported, pdfUnavailable, pdfInsufficient, draftIncomplete, pdfDisabled, partial or local.',
  })
  notice?: string;
}

export class AssistantMessageDto extends AssistantIdDto {
  @ApiPropertyOptional({
    description: 'The evidence endpoint returns live statistics for this turn.',
  })
  analytics?: boolean;
  @ApiPropertyOptional({
    description: 'This reply refers to selected PDF passages.',
  })
  pdf?: boolean;
  @ApiPropertyOptional({
    description:
      'Fetch the answer and citations together from the evidence endpoint.',
  })
  evidence?: boolean;
  @ApiPropertyOptional({
    description:
      'For a completed search, the collection to query again under current permissions.',
  })
  searchScope?: string;
  @ApiProperty({
    description: 'Author of the message.',
    enum: ['user', 'assistant'],
  })
  role: 'user' | 'assistant';
  @ApiProperty({
    description: 'Plain text, possibly partial for interrupted replies.',
  })
  content: string;
  @ApiProperty({
    description: 'Whether the reply is final or retryable.',
    enum: ['complete', 'streaming', 'cancelled', 'failed'],
  })
  status: 'complete' | 'streaming' | 'cancelled' | 'failed';
  @ApiProperty({
    description: 'Message creation time in UTC.',
    format: 'date-time',
  })
  createdAt: Date;
  @ApiProperty({
    description: 'Original prompt ID for a reply, otherwise null.',
    type: String,
    format: 'uuid',
    nullable: true,
  })
  replyToId: string | null;
}

export class AssistantUsageDto {
  @ApiPropertyOptional({
    description: 'Per-user monthly turn ceiling, when configured.',
  })
  monthlyLimit?: number;
  @ApiPropertyOptional({
    description: 'Accepted requests this UTC month, including retries.',
  })
  monthlyUsed?: number;
  @ApiPropertyOptional({
    enum: ['pilot', 'monthly_limit', 'system_limit'],
    description: 'Reason new requests are blocked by rollout policy.',
  })
  blockedReason?: 'pilot' | 'monthly_limit' | 'system_limit';
  @ApiPropertyOptional({
    description: 'Personal monthly cost warning threshold in USD.',
  })
  costAlertUsd?: number;
  @ApiPropertyOptional({
    description:
      'Known costs reached the threshold. Omitted if no estimate is available.',
  })
  costAlertReached?: boolean;
  @ApiPropertyOptional({
    description:
      'Suggested wait for the primary model on this server, in seconds.',
  })
  gatewayRetryAfterSeconds?: number;
  @ApiProperty({ description: 'Maximum number of PDFs per analysis.' })
  pdfWorks: number;
  @ApiPropertyOptional({
    description:
      'Maximum papers transferable from one search to a workspace review.',
  })
  reviewWorks?: number;
  @ApiProperty({ description: 'Known monthly input tokens.' })
  inputTokens: number;
  @ApiProperty({ description: 'Known monthly output tokens.' })
  outputTokens: number;
  @ApiProperty({
    description:
      'Calls without complete billing data, including pending responses.',
  })
  unknownCalls: number;
  @ApiProperty({
    description:
      'Fully metered requests with tokens but no configured model price.',
  })
  unpricedCalls: number;
  @ApiPropertyOptional({
    description:
      'Estimated USD at current rates for fully metered, priced requests this UTC month. Omitted when no estimate is available.',
  })
  estimatedUsd?: number;
  @ApiProperty({ description: 'Whether the server accepts new prompts.' })
  enabled: boolean;
  @ApiProperty({
    description: 'How the server generates replies.',
    enum: ['disabled', 'demo', 'gateway'],
  })
  mode: 'disabled' | 'demo' | 'gateway';
}
