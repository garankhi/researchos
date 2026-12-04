import { ApiProperty } from '@nestjs/swagger';
import { AcademicDegreeEnum } from '../../profiles/dto/academic-degree.enum.js';
import { AcademicRankEnum } from '../../profiles/dto/academic-rank.enum.js';

/**
 * The payload of `GET /me` and of a successful login.
 *
 * It is the bare payload — the response envelope is applied by the global
 * interceptor, so this class never carries `success` or `data`.
 *
 * The roles are the **live** roles, read from the database on every call.
 * They are never a snapshot of what the session was created with, so a
 * revoked grant takes effect on the next request.
 */
export class MeDto {
  @ApiProperty({
    description: "The account's id.",
    example: '1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11',
  })
  id: string;

  @ApiProperty({
    description: "The account's email address, normalized.",
    example: 'faculty@researchos.local',
  })
  email: string;

  @ApiProperty({
    description: "The account's display name.",
    example: 'Dev Faculty',
  })
  fullName: string;

  @ApiProperty({
    description: 'The kind of account.',
    enum: ['FACULTY', 'STUDENT', 'STAFF'],
    example: 'FACULTY',
  })
  userType: string;

  @ApiProperty({
    description: 'The department or unit the account belongs to.',
    example: 'FPTU',
  })
  departmentUnit: string;

  @ApiProperty({
    description:
      "The account's academic rank (học hàm). NONE when it holds no rank.",
    enum: AcademicRankEnum,
    example: AcademicRankEnum.ASSOC_PROF,
  })
  academicRank: AcademicRankEnum;

  @ApiProperty({
    description:
      "The account's academic degree (học vị). NONE when it holds no degree.",
    enum: AcademicDegreeEnum,
    example: AcademicDegreeEnum.PHD,
  })
  academicDegree: AcademicDegreeEnum;

  @ApiProperty({
    description:
      'The roles the account currently holds. `RESEARCHER` and `ADMIN` are ' +
      'the two roles; a faculty account is a researcher through the ' +
      'baseline rule, without an explicit grant.',
    type: 'array',
    items: { type: 'string', enum: ['RESEARCHER', 'ADMIN'] },
    example: ['RESEARCHER'],
  })
  roles: string[];

  @ApiProperty({
    description:
      "Path of the account's avatar image, served by the API. `null` when the researcher has no avatar. The path is resolved against the API origin by the client — it is never a storage key or a bucket URL.",
    type: 'string',
    nullable: true,
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  })
  avatarUrl: string | null;

  @ApiProperty({
    description:
      'Whether the account finished the onboarding. A missing profile row ' +
      'means false — it never creates one.',
    example: true,
  })
  onboardingCompleted: boolean;

  @ApiProperty({
    description:
      'Whether the account confirmed its profile. A missing profile row ' +
      'means false.',
    example: true,
  })
  profileConfirmed: boolean;

  @ApiProperty({
    description:
      'Whether this LOCAL session must change its password before normal protected access. ' +
      'False for OIDC sessions; session inspection, logout and password change remain available.',
    example: false,
  })
  mustChangePassword: boolean;
}
