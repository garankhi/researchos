import { ApiProperty } from '@nestjs/swagger';

/**
 * One department of the reference table.
 *
 * The institution is nullable: a department listed for the whole platform
 * belongs to no institution, and a department listed for one belongs to
 * it.
 */
export class DepartmentResponseDto {
  @ApiProperty({
    description: 'The internal id of the department.',
    format: 'uuid',
  })
  id: string;

  @ApiProperty({
    description: 'The internal code of the department, when it has one.',
    example: 'FPTU-KTT',
    type: 'string',
    nullable: true,
  })
  internalCode: string | null;

  @ApiProperty({
    description: 'The name of the department.',
    example: 'Faculty of Information Technology',
  })
  name: string;

  @ApiProperty({
    description: 'The Vietnamese name of the department, when it has one.',
    example: 'Khoa Công nghệ Thông tin',
    type: 'string',
    nullable: true,
  })
  nameVi: string | null;

  @ApiProperty({
    description:
      'The institution the department belongs to, or null when it is listed for the whole platform.',
    format: 'uuid',
    type: 'string',
    nullable: true,
  })
  institutionId: string | null;
}
