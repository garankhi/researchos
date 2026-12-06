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
  CreateProjectMilestoneDto,
  MoveProjectMilestoneDto,
  ProjectMilestoneResponseDto,
  UpdateProjectMilestoneDto,
} from './dto/project-milestone.dto.js';
import { ProjectMilestonesService } from './project-milestones.service.js';

/**
 * Controller for the milestone board of a research project.
 *
 * The board is one screen rather than a paginated list, and the split
 * between reading and curating is the reach rule: reaching the project
 * lets a person read the board and move a card, and leading it lets
 * them create, delete and curate.
 */
@ApiTags('projects')
@ApiCookieAuth()
@ApiParam({
  name: 'projectId',
  description: 'Research project the milestone board belongs to.',
  format: 'uuid',
})
@ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
@ApiBadRequestResponse({
  description: 'Invalid UUID, payload or stage change.',
})
@ApiForbiddenResponse({
  description: 'Caller is not allowed to read or curate this project board.',
})
@ApiNotFoundResponse({
  description: 'The research project or the milestone does not exist.',
})
@Controller('research-projects/:projectId/milestones')
export class ProjectMilestonesController {
  constructor(private readonly milestones: ProjectMilestonesService) {}

  @ApiOperation({
    summary: 'Read the milestone board of a research project',
    description:
      'Returns the whole board in one read, ordered by column, then by slot. A board is one screen rather than a paginated list.',
  })
  @ApiOkResponse({
    description: 'The milestones of the research project.',
    type: [ProjectMilestoneResponseDto],
  })
  @Get()
  async findAll(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMilestoneResponseDto[]> {
    return this.milestones.findAll(projectId, callerId);
  }

  @ApiOperation({
    summary: 'Create a milestone on a project board',
    description:
      'Adds a card to the board. Only the project lead may do this: the board is the project’s own statement of where it stands, and the lead curates it.',
  })
  @ApiCreatedResponse({
    description: 'The created milestone.',
    type: ProjectMilestoneResponseDto,
  })
  @ApiConflictResponse({
    description: 'The project is archived, so its board is frozen.',
  })
  @Roles('RESEARCHER')
  @Post()
  async create(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateProjectMilestoneDto,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.milestones.create(projectId, dto, callerId);
  }

  @ApiOperation({
    summary: 'Edit a milestone on a project board',
    description:
      'Changes the title, the due date, the notes, the health or the owner of a milestone. Any member of the project may do this: the health is a self-report, and no AI inference is involved.',
  })
  @ApiParam({
    name: 'milestoneId',
    description: 'Unique identifier of the milestone (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The updated milestone.',
    type: ProjectMilestoneResponseDto,
  })
  @Patch(':milestoneId')
  async update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: UpdateProjectMilestoneDto,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.milestones.update(projectId, milestoneId, dto, callerId);
  }

  @ApiOperation({
    summary: 'Delete a milestone from a project board',
    description:
      'Removes a card from the board. Only the project lead may delete one.',
  })
  @ApiParam({
    name: 'milestoneId',
    description: 'Unique identifier of the milestone (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The milestone that was deleted.',
    type: ProjectMilestoneResponseDto,
  })
  @ApiConflictResponse({
    description: 'The project is archived, so its board is frozen.',
  })
  @Roles('RESEARCHER')
  @Delete(':milestoneId')
  async remove(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.milestones.remove(projectId, milestoneId, callerId);
  }

  @ApiOperation({
    summary: 'Move a milestone to another column of the project board',
    description:
      'The drag handler. It takes the target column and the target slot and recomputes the ordering of the affected columns in one transaction, so a reorder is never half applied. A column may advance by one step and never moves backwards — a move that skips a column or goes backwards is refused with `project_milestone_stage_invalid`.',
  })
  @ApiParam({
    name: 'milestoneId',
    description: 'Unique identifier of the milestone (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The milestone at its new slot.',
    type: ProjectMilestoneResponseDto,
  })
  @ApiConflictResponse({
    description: 'The project is archived, so its board is frozen.',
  })
  @Roles('RESEARCHER')
  @HttpCode(HttpStatus.OK)
  @Post(':milestoneId/move')
  async move(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: MoveProjectMilestoneDto,
    @CurrentUserId() callerId: string,
  ): Promise<ProjectMilestoneResponseDto> {
    return this.milestones.move(projectId, milestoneId, dto, callerId);
  }
}
