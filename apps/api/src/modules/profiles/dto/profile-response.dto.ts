import { ApiProperty } from '@nestjs/swagger';
import { AcademicDegreeEnum } from './academic-degree.enum.js';
import { AcademicRankEnum } from './academic-rank.enum.js';
import { AvailabilityStatusEnum } from './availability-status.enum.js';
import { ProfileCitationMetricsDto } from './profile-citation-metrics.dto.js';
import { ProfileMajorResponseDto } from './profile-major-response.dto.js';

/**
 * Representation of a researcher profile.
 *
 * Combines institutional account metadata with academic profile information.
 * Does not expose the internal updated_at timestamp.
 */
export class ProfileResponseDto {
  @ApiProperty({
    description: 'Identifier of the user who owns this profile (UUID).',
    example: '1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11',
  })
  userId: string;

  @ApiProperty({
    description:
      'Full name of the researcher, stored without any honorific. The ' +
      'display name — the name with the rank and the degree attached — is ' +
      "composed by the frontend, in the reader's language.",
    example: 'Nguyễn Văn A',
  })
  fullName: string;

  @ApiProperty({
    description: 'Normalized institutional email address.',
    example: 'nguyenvana@fpt.edu.vn',
  })
  email: string;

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
    description:
      'The research subfields the researcher specializes in — the ' +
      '"lĩnh vực chuyên môn". These are the fields they are qualified in, ' +
      'not the topics they are currently curious about.',
    type: [ProfileMajorResponseDto],
  })
  majors: ProfileMajorResponseDto[];

  @ApiProperty({
    description: 'Category classification of the user.',
    example: 'FACULTY',
  })
  userType: string;

  @ApiProperty({
    description: 'Biographical summary and research statement.',
    example: 'Associate professor specializing in distributed systems and AI.',
    type: 'string',
    nullable: true,
  })
  bio: string | null;

  @ApiProperty({
    description: 'Collaboration availability status of the researcher.',
    enum: AvailabilityStatusEnum,
    example: AvailabilityStatusEnum.OPEN_FOR_COLLABORATION,
  })
  availabilityStatus: AvailabilityStatusEnum;

  @ApiProperty({
    description: 'Verified 19-character ORCID identifier.',
    example: '0000-0002-1825-0097',
    type: 'string',
    nullable: true,
  })
  orcidId: string | null;

  @ApiProperty({
    description: 'External link to Google Scholar profile.',
    example: 'https://scholar.google.com/citations?user=example',
    type: 'string',
    nullable: true,
  })
  googleScholarUrl: string | null;

  @ApiProperty({
    description: 'Scopus author identifier string.',
    example: '57193294821',
    type: 'string',
    nullable: true,
  })
  scopusAuthorId: string | null;

  @ApiProperty({
    description:
      'Path of the profile avatar image, served by the API. `null` when the researcher has no avatar. The path is resolved against the API origin by the client — it is never a storage key or a bucket URL.',
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
    type: 'string',
    nullable: true,
  })
  avatarUrl: string | null;

  @ApiProperty({
    description: 'Timestamp when the profile was confirmed by the researcher.',
    example: '2026-11-06T10:00:00.000Z',
    type: 'string',
    nullable: true,
  })
  profileConfirmedAt: string | null;

  @ApiProperty({
    description: 'Timestamp when publication candidate works were reviewed.',
    example: '2026-11-06T10:30:00.000Z',
    type: 'string',
    nullable: true,
  })
  papersReviewedAt: string | null;

  @ApiProperty({
    description: 'Timestamp when onboarding flow was completed.',
    example: '2026-11-06T11:00:00.000Z',
    type: 'string',
    nullable: true,
  })
  onboardingCompletedAt: string | null;

  @ApiProperty({
    description:
      'The citation metrics OpenAlex holds for the researcher. Null when the researcher has not confirmed their OpenAlex author yet, or when OpenAlex reports no metric.',
    type: ProfileCitationMetricsDto,
    nullable: true,
  })
  citationMetrics: ProfileCitationMetricsDto | null;
}
