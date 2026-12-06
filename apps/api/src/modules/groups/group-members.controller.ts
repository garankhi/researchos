import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ArchiveListQueryDto } from '../../common/dto/archive-list.query.dto.js';
import {
  PaginatedUserCandidatesResponseDto,
  UserCandidateQueryDto,
} from '../identity/user-candidate.dto.js';
import {
  AddGroupMemberDto,
  GroupMemberPageDto,
  GroupMemberResponseDto,
  UpdateGroupMemberDto,
} from './dto/group-member.dto.js';
import { GroupMembersService } from './group-members.service.js';

@ApiTags('groups')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Authentication required.' })
@ApiParam({
  name: 'groupId',
  description: 'Group the membership belongs to.',
  format: 'uuid',
})
@ApiBadRequestResponse({
  description: 'Invalid UUID, role or pagination parameters.',
})
@ApiForbiddenResponse({
  description:
    'Caller lacks membership access or management permission, or tried to add themselves.',
})
@ApiNotFoundResponse({
  description: 'Group, user or membership does not exist.',
})
@Controller('research-groups/:groupId/members')
export class GroupMembersController {
  constructor(private readonly members: GroupMembersService) {}

  @Get()
  @ApiOperation({
    summary: 'List group members',
    description:
      'By default, only active memberships are listed. The active roster of an active group is readable by any signed-in account. An archived or inactive group keeps its roster private to the lead and current members.',
  })
  @ApiOkResponse({
    description: 'Paginated group member list.',
    type: GroupMemberPageDto,
  })
  findAll(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query() query: ArchiveListQueryDto,
    @CurrentUserId() callerId: string,
  ): Promise<GroupMemberPageDto> {
    return this.members.findAll(groupId, query, callerId);
  }

  @Get('candidates')
  @ApiOperation({
    summary: 'List the people who can be added to a research group',
    description:
      'Returns a page of people that may be added to the group: the researchers who are not active members of it yet. The people are read from the search index, so the picker offers the same people the discovery search finds by name. A person whose membership was archived is still offered, because adding them restores the membership. Only a caller who may manage the group may read this list.',
  })
  @ApiOkResponse({
    description: 'Paginated list of candidate people.',
    type: PaginatedUserCandidatesResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'The caller lacks group management permission.',
  })
  findCandidates(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Query() query: UserCandidateQueryDto,
    @CurrentUserId() callerId: string,
  ): Promise<PaginatedUserCandidatesResponseDto> {
    return this.members.findCandidates(groupId, query, callerId);
  }

  @Post()
  @Roles('RESEARCHER')
  @ApiOperation({ summary: 'Add an existing user to a group' })
  @ApiCreatedResponse({
    description: 'Member added.',
    type: GroupMemberResponseDto,
  })
  @ApiConflictResponse({
    description: 'User is already a member of this group.',
  })
  add(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: AddGroupMemberDto,
    @CurrentUserId() callerId: string,
  ): Promise<GroupMemberResponseDto> {
    return this.members.add(groupId, dto, callerId);
  }

  @Patch(':userId')
  @Roles('RESEARCHER')
  @ApiOperation({ summary: 'Change a group member role' })
  @ApiParam({
    name: 'userId',
    description: 'User whose membership is being updated.',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Member role changed.',
    type: GroupMemberResponseDto,
  })
  update(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateGroupMemberDto,
    @CurrentUserId() callerId: string,
  ): Promise<GroupMemberResponseDto> {
    return this.members.update(groupId, userId, dto, callerId);
  }

  @Patch(':userId/restore')
  @Roles('RESEARCHER')
  @ApiOperation({
    summary: 'Restore an archived group membership as an ordinary member',
  })
  @ApiParam({
    name: 'userId',
    description: 'User whose membership is being restored.',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Membership restored with the MEMBER role.',
    type: GroupMemberResponseDto,
  })
  restore(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUserId() callerId: string,
  ): Promise<GroupMemberResponseDto> {
    return this.members.restore(groupId, userId, callerId);
  }

  @Delete(':userId')
  @Roles('RESEARCHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Archive a group membership and revoke its group access',
  })
  @ApiParam({
    name: 'userId',
    description: 'User whose membership is being removed.',
    format: 'uuid',
  })
  @ApiNoContentResponse({
    description:
      'Membership archived; its row is retained and adding the member again restores it.',
  })
  @ApiConflictResponse({
    description: 'The lead cannot be removed while the group is active.',
  })
  remove(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUserId() callerId: string,
  ): Promise<void> {
    return this.members.remove(groupId, userId, callerId);
  }
}
