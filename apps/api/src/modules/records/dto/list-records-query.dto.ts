import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { RecordStatus, RecordVisibility } from '../record-vocabulary.js';

/**
 * The filters and the paging of the record list.
 *
 * A filter never widens what the caller may see: it only narrows the set
 * of records the caller can already read. Filtering by `visibility` does
 * not make a private record readable, and filtering by `groupId` does not
 * make a group record visible to somebody outside the group.
 */
export class ListRecordsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: RecordStatus,
    description:
      'Filter by the lifecycle stage of the record, without widening visibility.',
  })
  @IsOptional()
  @IsEnum(RecordStatus, { message: 'record_status_invalid' })
  recordStatus?: RecordStatus;

  @ApiPropertyOptional({
    enum: RecordVisibility,
    description:
      'Filter by the audience of the record, without widening visibility.',
  })
  @IsOptional()
  @IsEnum(RecordVisibility, { message: 'record_visibility_invalid' })
  visibility?: RecordVisibility;

  @ApiPropertyOptional({
    description: 'Filter by the research group the record belongs to.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  groupId?: string;

  @ApiPropertyOptional({
    description: 'Filter by the research project the record belongs to.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  projectId?: string;

  @ApiPropertyOptional({
    description: 'Filter by the research topic the record is filed under.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  topicId?: string;

  @ApiPropertyOptional({
    description: 'Filter by the researcher who owns the record.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  ownerId?: string;

  /**
   * The term the record is searched by.
   *
   * It matches the headline of the record and the short statement of
   * what it says — the two texts a reader would recall a record by. A
   * researcher looking for a result remembers what it concluded, not
   * only what it was called.
   *
   * The search narrows the set of records the caller may already read;
   * it never widens it.
   */
  @ApiPropertyOptional({
    description:
      'Search the records by their headline or by their claim. The ' +
      'term narrows the records the caller may read; it never widens ' +
      'them.',
    example: 'degradation',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'validation_failed' })
  search?: string;
}
