import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExpectedRoleType, ProjectMemberRole } from '@researchos/database';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

/**
 * The role a person plays in a project.
 *
 * The project membership is independent of the group membership: being
 * in the group does not put a person in the project, and the project
 * records the role the person plays in the project itself.
 */
export class AddProjectMemberDto {
  @ApiProperty({
    description: 'The person to add to the project.',
    format: 'uuid',
    example: '22222222-2222-4222-8222-222222222222',
  })
  @IsUUID(undefined, { message: 'project_member_id_invalid' })
  userId: string;

  @ApiProperty({
    description: 'The role the person plays in the project.',
    enum: ExpectedRoleType,
    example: ExpectedRoleType.CO_PI,
  })
  @IsEnum(ExpectedRoleType, { message: 'project_member_role_invalid' })
  role: ExpectedRoleType;

  @ApiPropertyOptional({
    description:
      'The authority the person holds in the project. A project leader ' +
      'may curate the roster; an ordinary member may not. Defaults to ' +
      '`MEMBER`.',
    enum: ProjectMemberRole,
    default: ProjectMemberRole.MEMBER,
    example: ProjectMemberRole.MEMBER,
  })
  @IsOptional()
  @IsEnum(ProjectMemberRole, {
    message: 'project_member_membership_role_invalid',
  })
  membershipRole?: ProjectMemberRole;
}

/**
 * Changes the role a person plays in a project.
 */
export class UpdateProjectMemberDto {
  @ApiProperty({
    description: 'The role the person plays in the project.',
    enum: ExpectedRoleType,
    example: ExpectedRoleType.METHODOLOGY_LEAD,
  })
  @IsEnum(ExpectedRoleType, { message: 'project_member_role_invalid' })
  role: ExpectedRoleType;

  @ApiPropertyOptional({
    description:
      'The authority the person holds in the project. A project leader ' +
      'may curate the roster; an ordinary member may not.',
    enum: ProjectMemberRole,
    example: ProjectMemberRole.MEMBER,
  })
  @IsOptional()
  @IsEnum(ProjectMemberRole, {
    message: 'project_member_membership_role_invalid',
  })
  membershipRole?: ProjectMemberRole;
}

/**
 * One membership row of a project.
 *
 * The row itself carries only the relation; the display fields come from
 * the joined account row, so the project roster renders without an N+1
 * walk over the profile endpoints.
 */
export class ProjectMemberResponseDto {
  @ApiProperty({
    description: 'Project this membership belongs to.',
    format: 'uuid',
  })
  projectId: string;

  @ApiProperty({
    description: 'User this membership belongs to.',
    format: 'uuid',
  })
  userId: string;

  @ApiProperty({
    description: 'The role the person plays in the project.',
    enum: ExpectedRoleType,
    example: ExpectedRoleType.CO_PI,
  })
  role: ExpectedRoleType;

  @ApiProperty({
    description:
      'The authority the person holds in the project. A project leader ' +
      'may curate the roster; an ordinary member may not.',
    enum: ProjectMemberRole,
    example: ProjectMemberRole.PROJECT_LEADER,
  })
  membershipRole: ProjectMemberRole;

  @ApiProperty({
    description: 'Timestamp when the person joined the project.',
    format: 'date-time',
  })
  joinedAt: string;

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

  @ApiPropertyOptional({
    description:
      'Path of the member avatar image, served by the API. `null` when the ' +
      'member has no avatar.',
    type: String,
    nullable: true,
  })
  avatarUrl: string | null;
}
