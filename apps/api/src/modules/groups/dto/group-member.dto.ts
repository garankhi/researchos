import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GroupMemberRole } from '@researchos/database';
import { IsEnum, IsUUID } from 'class-validator';
import { PaginatedResultDto } from '../../../common/dto/pagination.dto.js';
import { AcademicDegreeEnum } from '../../profiles/dto/academic-degree.enum.js';
import { AcademicRankEnum } from '../../profiles/dto/academic-rank.enum.js';

export class UpdateGroupMemberDto {
  @ApiProperty({
    description: 'Role of the member within the group.',
    enum: GroupMemberRole,
  })
  @IsEnum(GroupMemberRole)
  role: GroupMemberRole;
}

export class AddGroupMemberDto extends UpdateGroupMemberDto {
  @ApiProperty({
    description: 'Existing user to add to the group.',
    format: 'uuid',
  })
  @IsUUID()
  userId: string;
}

/**
 * One membership row, with the display data the group hub renders.
 *
 * The membership itself carries only the relation (`group_id`, `user_id`,
 * `role`, `joined_at`); the display fields come from the joined `users`
 * row and its optional `researcher_profiles` row, so the hub renders a
 * roster without an N+1 walk over the profile endpoints — and without
 * hitting the profile visibility rule, since an unconfirmed member is
 * still listed here.
 *
 * The display fields are nullable on purpose: a member's account row
 * always exists (the foreign key guarantees it), but the profile row does
 * not, so `avatarUrl` and `bio` may be absent.
 */
export class GroupMemberResponseDto {
  @ApiProperty({
    description: 'Group this membership belongs to.',
    format: 'uuid',
  })
  groupId: string;

  @ApiProperty({
    description: 'User this membership belongs to.',
    format: 'uuid',
  })
  userId: string;

  @ApiProperty({
    description: 'Role of the member within the group.',
    enum: GroupMemberRole,
  })
  role: GroupMemberRole;

  @ApiProperty({
    description: 'Timestamp when the user joined the group.',
    format: 'date-time',
  })
  joinedAt: string;

  @ApiPropertyOptional({
    description: 'Timestamp when the membership was archived.',
    format: 'date-time',
  })
  archivedAt?: string;

  @ApiProperty({
    description: 'Full display name of the member.',
    example: 'PGS. TS. Nguyễn Văn A',
  })
  fullName: string;

  @ApiProperty({
    description: 'Institutional email address of the member.',
    example: 'nguyenvana@fpt.edu.vn',
  })
  email: string;

  @ApiProperty({
    description: 'Department or administrative unit of the member.',
    example: 'Software Engineering',
  })
  departmentUnit: string;

  @ApiProperty({
    description:
      'The academic rank (học hàm) of the member. NONE when the member holds no rank.',
    enum: AcademicRankEnum,
    example: AcademicRankEnum.ASSOC_PROF,
  })
  academicRank: AcademicRankEnum;

  @ApiProperty({
    description:
      'The academic degree (học vị) of the member. NONE when the member holds no degree.',
    enum: AcademicDegreeEnum,
    example: AcademicDegreeEnum.PHD,
  })
  academicDegree: AcademicDegreeEnum;

  @ApiProperty({
    description: 'Category classification of the member.',
    example: 'FACULTY',
  })
  userType: string;

  @ApiProperty({
    description:
      'Path of the member avatar image, served by the API. `null` when the member has no avatar. The path is resolved against the API origin by the client — it is never a storage key or a bucket URL.',
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
    type: 'string',
    nullable: true,
  })
  avatarUrl: string | null;

  @ApiProperty({
    description:
      'Biographical summary of the member, when the member has a profile.',
    type: 'string',
    nullable: true,
  })
  bio: string | null;
}

export class GroupMemberPageDto extends PaginatedResultDto<GroupMemberResponseDto> {
  @ApiProperty({
    description: 'Members belonging to this page.',
    type: [GroupMemberResponseDto],
  })
  declare items: GroupMemberResponseDto[];
}
