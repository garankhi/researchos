import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsUUID } from 'class-validator';

/**
 * The query of the department list.
 *
 * A department may belong to an institution or to the whole platform, so
 * the institution narrows the list rather than defining it: the
 * departments of the chosen institution and the platform-wide ones are
 * both returned.
 */
export class ListDepartmentsQueryDto {
  @ApiPropertyOptional({
    description:
      'The institution to narrow the list to. Its own departments and the platform-wide ones are returned.',
    format: 'uuid',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsUUID('4', { message: 'department_institution_id_invalid' })
  institutionId?: string;
}
