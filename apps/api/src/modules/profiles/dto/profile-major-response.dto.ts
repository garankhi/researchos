import { ApiProperty } from '@nestjs/swagger';

/**
 * A research subfield a researcher specializes in.
 *
 * This is one row of the researcher's "lĩnh vực chuyên môn" — the field
 * they are qualified in. It carries the subfield's own name in both
 * languages and the field it sits under, so a screen can render the full
 * path without a second request.
 *
 * The Vietnamese name is nullable: the taxonomy carries a Vietnamese name
 * for the fields and the subfields, but it has not been written yet for
 * every row. A screen falls back to the English name when it is missing.
 */
export class ProfileMajorResponseDto {
  @ApiProperty({
    description: 'Identifier of the research subfield (UUID).',
    example: 'b0000000-0000-0000-0000-000000000001',
  })
  id: string;

  @ApiProperty({
    description: 'English name of the research subfield.',
    example: 'Artificial Intelligence',
  })
  name: string;

  @ApiProperty({
    description:
      'Vietnamese name of the research subfield. Null when the taxonomy ' +
      'has no Vietnamese name for it yet; the English name is used then.',
    example: 'Trí tuệ nhân tạo',
    type: String,
    nullable: true,
  })
  nameVi: string | null;

  @ApiProperty({
    description: 'Identifier of the parent research field.',
    example: 'a0000000-0000-0000-0000-000000000001',
  })
  fieldId: string;

  @ApiProperty({
    description: 'English name of the parent research field.',
    example: 'Computer Science',
  })
  fieldName: string;

  @ApiProperty({
    description:
      'Vietnamese name of the parent research field. Null when the ' +
      'taxonomy has no Vietnamese name for it yet.',
    example: 'Khoa học máy tính',
    type: String,
    nullable: true,
  })
  fieldNameVi: string | null;
}
