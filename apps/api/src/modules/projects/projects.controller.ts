import {
  Body,
  Controller,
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
  ApiCookieAuth,
  ApiConflictResponse,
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
import { CreateResearchProjectDto } from './dto/create-research-project.dto.js';
import { ListResearchProjectsQueryDto } from './dto/list-research-projects.query.dto.js';
import { PaginatedResearchProjectsResponseDto } from './dto/paginated-research-projects-response.dto.js';
import { ResearchProjectResponseDto } from './dto/research-project-response.dto.js';
import { UpdateResearchProjectDto } from './dto/update-research-project.dto.js';
import { ProjectsService } from './projects.service.js';

/**
 * Controller for research projects — the containers a work can be posted
 * into.
 */
@ApiTags('projects')
@ApiCookieAuth()
@Controller('research-projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @ApiOperation({
    summary: 'List the research projects the caller may post into',
    description:
      'Returns a paginated list of the projects the caller can reach: the ones they lead, the ones they are a member of, and the ones belonging to a group they are in. A project is a container of its own — the project lead and the leads of the parent group decide who may read the works posted into it.',
  })
  @ApiOkResponse({
    description: 'Paginated list of reachable research projects.',
    type: PaginatedResearchProjectsResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid query parameters.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @Get()
  async findAll(
    @Query() query: ListResearchProjectsQueryDto,
    @CurrentUserId() callerId: string,
  ): Promise<PaginatedResearchProjectsResponseDto> {
    return this.projectsService.findAll(query, callerId);
  }

  @ApiOperation({
    summary: 'Create a research project',
    description:
      'Creates a research project and makes the caller its lead. A project always has one lead, so the lead is never part of the payload. A duplicate code is refused with 409, and a group that does not exist is refused with 400.',
  })
  @ApiCreatedResponse({
    description: 'The created research project.',
    type: ResearchProjectResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid payload, or the research group of the project does not exist.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'Caller does not hold the RESEARCHER role.',
  })
  @ApiConflictResponse({
    description: 'A research project with this code already exists.',
  })
  @Roles('RESEARCHER')
  @Post()
  async create(
    @Body() dto: CreateResearchProjectDto,
    @CurrentUserId() callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.projectsService.create(dto, callerId);
  }

  @ApiOperation({
    summary: 'Get details of a research project',
    description:
      'Returns a single research project the caller may post into, with the fields the project header shows. Returns 404 when the project does not exist and 403 when the caller cannot reach it.',
  })
  @ApiParam({
    name: 'projectId',
    description: 'Unique identifier of the research project (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Research project retrieved successfully.',
    type: ResearchProjectResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'The provided projectId is not a valid UUID.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'Caller is not allowed to view this research project.',
  })
  @ApiNotFoundResponse({
    description: 'The research project was not found.',
  })
  @Get(':projectId')
  async findOne(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.projectsService.findOne(projectId, callerId);
  }

  @ApiOperation({
    summary: 'Update a research project',
    description:
      'Updates the details of a research project. Only the project lead may edit it: the lead runs the project, and the people who work in it do not get to re-scope it.',
  })
  @ApiParam({
    name: 'projectId',
    description: 'Unique identifier of the research project (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The updated research project.',
    type: ResearchProjectResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid payload, invalid UUID, or the research group does not exist.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'Caller is not the lead of this research project.',
  })
  @ApiNotFoundResponse({
    description: 'The research project was not found.',
  })
  @ApiConflictResponse({
    description: 'A research project with this code already exists.',
  })
  @Patch(':projectId')
  async update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: UpdateResearchProjectDto,
    @CurrentUserId() callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.projectsService.update(projectId, dto, callerId);
  }

  @ApiOperation({
    summary: 'Archive a research project',
    description:
      'Takes a research project out of the places a work may be posted into. The project row and its milestones are kept — an archived project is retained, it is just no longer somewhere to post. Only the project lead may archive it.',
  })
  @ApiParam({
    name: 'projectId',
    description: 'Unique identifier of the research project (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The archived research project.',
    type: ResearchProjectResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'The provided projectId is not a valid UUID.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'Caller is not the lead of this research project.',
  })
  @ApiNotFoundResponse({
    description: 'The research project was not found.',
  })
  @HttpCode(HttpStatus.OK)
  @Post(':projectId/archive')
  async archive(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUserId() callerId: string,
  ): Promise<ResearchProjectResponseDto> {
    return this.projectsService.archive(projectId, callerId);
  }
}
