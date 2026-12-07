import { ApiProperty } from '@nestjs/swagger';

/**
 * One position of the reference table: the job title a researcher holds.
 *
 * The position is not the academic rank and not the degree level. The
 * rank is a conferred distinction held on the account, the degree level
 * is what was studied, and the position is the appointment — the job
 * title, which changes with the job.
 */
export class PositionResponseDto {
  @ApiProperty({
    description: 'The internal id of the position.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The internal code of the position, when it has one.',
    example: 'LECTURER',
    type: 'string',
    nullable: true,
  })
  internalCode: string | null;

  @ApiProperty({
    description: 'The name of the position.',
    example: 'Lecturer',
  })
  name: string;

  @ApiProperty({
    description: 'The Vietnamese name of the position, when it has one.',
    example: 'Giảng viên',
    type: 'string',
    nullable: true,
  })
  nameVi: string | null;
}
