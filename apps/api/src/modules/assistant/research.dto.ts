import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateIf,
} from 'class-validator';
export const researchLimits = Object.freeze({
  minPapers: 2,
  maxPapers: 12,
  leaseMs: 120000,
  stageMs: 90000,
});

export class ResearchIdDto {
  @ApiProperty({
    description: 'Identifier of the affected workspace, paper or note.',
    type: String,
  })
  id: string;
}
export class ResearchWorkspaceSummaryDto {
  @ApiProperty({ description: 'Private workspace identifier.', type: String })
  id: string;
  @ApiProperty({ description: 'Workspace title.', type: String }) title: string;
  @ApiProperty({ description: 'Last change to this workspace.', type: Date })
  updatedAt: Date;
}
export class ResearchPaperDto {
  @ApiProperty({ description: 'Pinned output identifier.', type: String })
  id: string;
  @ApiProperty({
    description: 'Visible publication title, empty when access changed.',
    type: String,
  })
  title: string;
  @ApiPropertyOptional({ description: 'Publication year.', type: Number })
  year?: number;
  @ApiPropertyOptional({
    description: 'Author line on the visible release.',
    type: String,
  })
  authors?: string;
  @ApiProperty({
    description: 'An indexed, readable PDF is available.',
    type: Boolean,
  })
  pdfAvailable: boolean;
  @ApiProperty({
    description: 'Release changed or permission was revoked.',
    type: Boolean,
  })
  unavailable: boolean;
  @ApiPropertyOptional({
    description: 'Accessible PDF for page navigation.',
    type: String,
  })
  fileId?: string;
}
export class ResearchAuthorDto {
  @ApiProperty({ description: 'Linked researcher account.', type: String })
  id: string;
  @ApiProperty({ description: 'Visible researcher name.', type: String })
  name: string;
  @ApiProperty({ description: 'Count of accessible works.', type: Number })
  works: number;
}
export class ResearchCandidateDto {
  @ApiProperty({ description: 'Candidate work.', type: ResearchPaperDto })
  paper: ResearchPaperDto;
  @ApiProperty({
    description: 'Evidence supporting this choice.',
    type: String,
  })
  reason: string;
  @ApiProperty({
    description: 'Confirmed visible profiles linked to the work.',
    type: [ResearchAuthorDto],
  })
  researchers: ResearchAuthorDto[];
}
export class ResearchDiscoveryDto {
  @ApiProperty({
    description: 'Research steps taken for the question.',
    type: [String],
  })
  steps: string[];
  @ApiProperty({
    description: 'Ranked works and evidence.',
    type: [ResearchCandidateDto],
  })
  candidates: ResearchCandidateDto[];
}
export class ResearchNoteDto {
  @ApiProperty({ description: 'Private note identifier.', type: String })
  id: string;
  @ApiProperty({
    description: 'Note body, hidden when its source becomes unavailable.',
    type: String,
  })
  text: string;
  @ApiPropertyOptional({
    description: 'Pinned publication referenced by the note.',
    type: String,
  })
  outputId?: string;
  @ApiPropertyOptional({
    description: 'Cited page of the authorized PDF.',
    type: Number,
  })
  page?: number;
  @ApiProperty({
    description: 'Whether this citation can no longer be checked.',
    type: Boolean,
  })
  unavailable: boolean;
}
export class ResearchClaimDto {
  @ApiProperty({
    description: 'Verified statement about the selected corpus.',
    type: String,
  })
  text: string;
  @ApiProperty({
    description: 'One-based indices into the bibliography.',
    type: [Number],
  })
  refs: number[];
}
export class ResearchSectionDto {
  @ApiProperty({ description: 'Localized section heading.', type: String })
  heading: string;
  @ApiProperty({
    description: 'Supported statements in this section.',
    type: [ResearchClaimDto],
  })
  claims: ResearchClaimDto[];
}
export class ResearchReferenceDto {
  @ApiProperty({
    description: 'Publication referenced in the report.',
    type: String,
  })
  outputId: string;
  @ApiProperty({ description: 'Publication title.', type: String })
  title: string;
  @ApiProperty({ description: 'Cited PDF page.', type: Number }) page: number;
  @ApiPropertyOptional({ description: 'Publication year.', type: Number })
  year?: number;
  @ApiPropertyOptional({ description: 'Visible author line.', type: String })
  authors?: string;
  @ApiPropertyOptional({
    description: 'Accessible PDF for the cited page.',
    type: String,
  })
  fileId?: string;
}
export class ResearchRunDto {
  @ApiProperty({ description: 'Identifier of this review.', type: String })
  id: string;
  @ApiProperty({
    description: 'Research question provided by the owner.',
    type: String,
  })
  question: string;
  @ApiProperty({ description: 'Report language.', type: String })
  locale: string;
  @ApiProperty({
    description: 'Review state, including unavailable when evidence changed.',
    type: String,
  })
  status: string;
  @ApiProperty({ description: 'Number of papers processed.', type: Number })
  processed: number;
  @ApiProperty({ description: 'Number of papers selected.', type: Number })
  total: number;
  @ApiProperty({
    description: 'Verified review sections.',
    type: [ResearchSectionDto],
  })
  sections: ResearchSectionDto[];
  @ApiProperty({
    description: 'Bibliography with page references.',
    type: [ResearchReferenceDto],
  })
  references: ResearchReferenceDto[];
  @ApiPropertyOptional({
    description:
      'Reason for a partial or interrupted review, including busy, quota or system_limit. Retry resumes from the last completed batch.',
    type: String,
  })
  warning?: string;
}
export class ResearchWorkspaceDto extends ResearchWorkspaceSummaryDto {
  @ApiProperty({
    description: 'Minimum number of papers required per review.',
    type: Number,
  })
  minPapers: number;
  @ApiProperty({
    description: 'Maximum number of papers allowed per review.',
    type: Number,
  })
  maxPapers: number;
  @ApiProperty({
    description: 'Pinned publications.',
    type: [ResearchPaperDto],
  })
  papers: ResearchPaperDto[];
  @ApiProperty({
    description: 'Private notes and page citations.',
    type: [ResearchNoteDto],
  })
  notes: ResearchNoteDto[];
  @ApiProperty({
    description: 'Saved reviews and work in progress.',
    type: [ResearchRunDto],
  })
  runs: ResearchRunDto[];
}

function raw({ obj, key }: TransformFnParams): unknown {
  const value: unknown = obj[key];
  return typeof value === 'string' ? value.trim() : value;
}
const provided = (_: unknown, value: unknown) => value !== undefined;
export class CreateFromSelectionDto {
  @ApiProperty({
    description: 'Idempotency key for this selection.',
    format: 'uuid',
  })
  @Transform(raw)
  @IsUUID()
  requestId: string;

  @ApiProperty({
    description: 'Owned search reply whose positions are selected.',
    format: 'uuid',
  })
  @Transform(raw)
  @IsUUID()
  messageId: string;

  @ApiProperty({
    description: 'Private workspace title.',
    minLength: 1,
    maxLength: 200,
  })
  @Transform(raw)
  @IsString()
  @Length(1, 200)
  title: string;

  @ApiProperty({
    description:
      'Distinct one-based source positions in selection order. No model call.',
    type: [Number],
    minItems: researchLimits.minPapers,
    maxItems: researchLimits.maxPapers,
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(researchLimits.minPapers)
  @ArrayMaxSize(researchLimits.maxPapers)
  @IsInt({ each: true })
  @Min(1, { each: true })
  indices: number[];
}

export class PinResearchPaperDto {
  @ApiProperty({ description: 'Published work to save.', format: 'uuid' })
  @Transform(raw)
  @IsUUID()
  outputId: string;
}
export class EditResearchNoteDto {
  @ApiProperty({
    description: 'Personal note text, never sent to the model.',
    maxLength: 4000,
  })
  @Transform(raw)
  @IsString()
  @Length(1, 4000)
  text: string;
}
export class AddResearchNoteDto extends EditResearchNoteDto {
  @ApiPropertyOptional({
    description: 'Pinned work for this citation.',
    format: 'uuid',
  })
  @ValidateIf(provided)
  @Transform(raw)
  @IsUUID()
  outputId?: string;
  @ApiPropertyOptional({ description: 'Indexed page on the pinned work.' })
  @ValidateIf(provided)
  @Transform(raw)
  @IsInt()
  @Min(1)
  page?: number;
}
export class DiscoverResearchDto {
  @ApiProperty({
    description: 'Client-generated idempotency key.',
    format: 'uuid',
  })
  @Transform(raw)
  @IsUUID()
  requestId: string;
  @ApiProperty({ description: 'Research question.', maxLength: 2000 })
  @Transform(raw)
  @IsString()
  @Length(1, 2000)
  question: string;
}
export class CreateResearchRunDto extends DiscoverResearchDto {
  @ApiProperty({
    description: 'Distinct pinned papers selected for analysis.',
    type: [String],
    minItems: researchLimits.minPapers,
    maxItems: researchLimits.maxPapers,
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(researchLimits.minPapers)
  @ArrayMaxSize(researchLimits.maxPapers)
  @IsUUID(undefined, { each: true })
  outputIds: string[];
  @ApiProperty({
    description:
      'Consent to process bounded passages from the selected PDFs via the configured provider.',
  })
  @Transform(raw)
  @Equals(true)
  consent: boolean;
  @ApiProperty({
    description: 'Requested review language.',
    enum: ['vi', 'en'],
  })
  @Transform(raw)
  @IsIn(['vi', 'en'])
  locale: string;
}
