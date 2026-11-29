import { ApiProperty } from '@nestjs/swagger';
import { AcademicDegreeEnum } from './academic-degree.enum.js';
import { AcademicRankEnum } from './academic-rank.enum.js';

/**
 * The quick information the hover card shows about a researcher.
 *
 * This is deliberately smaller than `ProfileResponseDto`: the card shows
 * who the researcher is and what they work on, and nothing else. The full
 * record is served by the profile detail endpoint.
 */
export class ProfilePreviewResponseDto {
  @ApiProperty({
    description:
      'Full name of the researcher, stored without any honorific. The ' +
      'display name — the name with the rank and the degree attached — is ' +
      'composed by the frontend, in the reader\'s language.',
    example: 'Nguyễn Văn A',
  })
  fullName: string;

  @ApiProperty({
    description: 'Department or administrative unit.',
    example: 'Software Engineering',
  })
  departmentUnit: string;

  @ApiProperty({
    description:
      'The academic rank (học hàm). NONE when the researcher holds no rank.',
    enum: AcademicRankEnum,
    example: AcademicRankEnum.ASSOC_PROF,
  })
  academicRank: AcademicRankEnum;

  @ApiProperty({
    description:
      'The academic degree (học vị). NONE when the researcher holds no degree.',
    enum: AcademicDegreeEnum,
    example: AcademicDegreeEnum.PHD,
  })
  academicDegree: AcademicDegreeEnum;

  @ApiProperty({
    description: 'Biographical summary and research statement.',
    example: 'Associate professor specializing in distributed systems and AI.',
    type: 'string',
    nullable: true,
  })
  bio: string | null;

  @ApiProperty({
    description: 'Storage key referencing the profile avatar image.',
    example: 'avatars/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11.png',
    type: 'string',
    nullable: true,
  })
  avatarStorageKey: string | null;
}
