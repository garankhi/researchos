import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { trimText } from '../../../common/dto/submitted-value.js';

/**
 * A lineage edge between two records.
 *
 * `record_lineage` holds the knowledge lineage: a successor record stands
 * on the shoulders of a predecessor one. The `inheritance_type` names what
 * the successor takes from the predecessor — a refined method, a
 * replicated result, an extended dataset.
 *
 * The direction is fixed by the route: the record in the path is the
 * SUCCESSOR, and the body names the predecessor. A record without a
 * predecessor is a root of the lineage, which the schema allows
 * (`predecessor_record_id` is nullable), so the predecessor is optional.
 */
export class CreateRecordLineageDto {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The record this one stands on. Omit it to declare the record a root ' +
      'of the lineage.',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'id_uuid' })
  predecessorRecordId?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description:
      'What the successor inherits from the predecessor: a refined method, ' +
      'a replicated result, an extended dataset.',
    example: 'refined_method',
  })
  @Transform(trimText)
  @IsString({ message: 'record_inheritance_type_invalid' })
  @IsNotEmpty({ message: 'record_inheritance_type_required' })
  @MaxLength(100, { message: 'record_inheritance_type_too_long' })
  inheritanceType!: string;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Whether the edge came from the Research Baseline Lineage (RBL) ' +
      'import rather than from a person asserting it.',
  })
  @IsOptional()
  @IsBoolean({ message: 'record_rbl_origin_flag_invalid' })
  rblOriginFlag?: boolean;
}
