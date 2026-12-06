import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import {
  PaginatedUserCandidatesResponseDto,
  UserCandidateQueryDto,
} from '../identity/user-candidate.dto.js';
import {
  AddProjectMemberDto,
  ProjectMemberResponseDto,
  UpdateProjectMemberDto,
} from './dto/project-member.dto.js';
import { ProjectsService } from './projects.service.js';

/**
 * Controller for the membership of a research project.
 *
 * The project membership is independent of the group membership: being
 * in the group does not put a person in the project. It is the project
 * lead who decides who works in the project.
 */
@ApiTags('projects')
@ApiCookieAuth()
@ApiParam({
  name: 'projectId',
  description: 'Research project the membership belongs to.',
  format: 'uuid',
})
@ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
@ApiBadRequestResponse({
  description: 'Invalid UUID or role.',
})
@ApiForbiddenResponse({
  description:
    'Caller is not allowed to manage the membership of this project.',
})
@ApiNotFoundResponse({
  description: 'The research project or the membership does not exist.',
})
@Controller('research-projects/:projectId/members')
export class ProjectMembersController {
  constructor(private readonly projectsService: ProjectsService) {}

  @ApiOperation({
    summary: 'List the members of a research project',
    description:
      'Returns the roster of the project: the people who work in it and the role each of them plays. Readable by anyone who reaches the project, because the project board shows who is on the hook for what.',
  })
  @ApiOkResponse({
    description: 'The members of the research project.',
    type: [ProjectMemberResponseDto],
  })
  @Get()
  async findAll(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMemberResponseDto[]> {
    return this.projectsService.findMembers(projectId, callerId);
  }

  @Get('candidates')
  @ApiOperation({
    summary: 'List the people who can be added to a research project',
    description:
      'Returns a page of people that may be added to the project: the researchers who are not members of it yet. The people are read from the search index, so the picker offers the same people the discovery search finds by name. Only the project lead may read this list.',
  })
  @ApiOkResponse({
    description: 'Paginated list of candidate people.',
    type: PaginatedUserCandidatesResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'Only the project lead may list the candidate people.',
  })
  async findCandidates(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() query: UserCandidateQueryDto,
    @CurrentUserId() callerId: string,
  ): Promise<PaginatedUserCandidatesResponseDto> {
    return this.projectsService.findMemberCandidates(
      projectId,
      query,
      callerId,
    );
  }

  @ApiOperation({
    summary: 'Add a person to a research project',
    description:
      'Adds an existing account to the project. The membership decides who may see the project, so only the project lead may add somebody.',
  })
  @ApiCreatedResponse({
    description: 'The member was added to the project.',
    type: ProjectMemberResponseDto,
  })
  @ApiConflictResponse({
    description: 'The person is already a member of this project.',
  })
  @Roles('RESEARCHER')
  @Post()
  async add(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: AddProjectMemberDto,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    return this.projectsService.addMember(projectId, dto, callerId);
  }

  @ApiOperation({
    summary: 'Change the role of a project member',
    description:
      'Changes the role a person plays in the project. Only the project lead may change it.',
  })
  @ApiParam({
    name: 'userId',
    description: 'User whose membership is being changed.',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The membership with its new role.',
    type: ProjectMemberResponseDto,
  })
  @Roles('RESEARCHER')
  @Patch(':userId')
  async update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateProjectMemberDto,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    return this.projectsService.updateMember(projectId, userId, dto, callerId);
  }

  @ApiOperation({
    summary: 'Remove a person from a research project',
    description:
      'Removes a membership from the project. Only the project lead may remove somebody.',
  })
  @ApiParam({
    name: 'userId',
    description: 'User whose membership is being removed.',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The membership that was removed.',
    type: ProjectMemberResponseDto,
  })
  @Roles('RESEARCHER')
  @Delete(':userId')
  async remove(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMemberResponseDto> {
    return this.projectsService.removeMember(projectId, userId, callerId);
  }
}
