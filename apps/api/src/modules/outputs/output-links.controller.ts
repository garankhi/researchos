import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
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
import { CreateOutputLinkDto } from './dto/output-link.dto.js';
import { OutputLinkResponseDto } from './dto/output-link-response.dto.js';
import { OutputLinksService } from './output-links.service.js';

/**
 * The relations between two artifacts.
 *
 * A link is a fact about the physical life of a work: this paper is the
 * published version of that preprint, this dataset ships with that paper.
 * It grants no access — both ends keep their own audience and their own
 * owner.
 *
 * The routes live on their own controller rather than on the outputs
 * controller, because the outputs controller already carries the whole
 * lifecycle of a work and this is a separate concern with its own
 * rules.
 */
@ApiTags('outputLinks')
@ApiCookieAuth()
@Controller('outputs')
export class OutputLinksController {
  constructor(private readonly outputLinksService: OutputLinksService) {}

  @ApiOperation({
    summary: 'List the links of a research output',
    description:
      'Returns the relations of a work in both directions, each labelled with the relation seen from that work. A link is only reported when the caller may read both ends, so a link never reveals a work the caller may not read.',
  })
  @ApiParam({
    name: 'outputId',
    description: 'Unique identifier of the research output (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The links of this research output.',
    type: [OutputLinkResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for outputId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller may not read this research output.',
  })
  @ApiNotFoundResponse({
    description: 'The research output was not found.',
  })
  @Get(':outputId/links')
  async list(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @CurrentUserId() callerId: string,
  ): Promise<OutputLinkResponseDto[]> {
    return this.outputLinksService.list(outputId, callerId);
  }

  @ApiOperation({
    summary: 'Link a research output to another one',
    description:
      'Asserts a relation between a work and another one — the published version of a preprint, the dataset shipped with a paper. Only the owner of the source work may assert it. The inverse of a relation is a separate assertion and is never created automatically.',
  })
  @ApiParam({
    name: 'outputId',
    description:
      'Unique identifier of the source research output (UUID). The relation is asserted about this work.',
    format: 'uuid',
  })
  @ApiCreatedResponse({
    description: 'The created link.',
    type: OutputLinkResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format, or a link between a work and itself.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own the source research output.',
  })
  @ApiNotFoundResponse({
    description: 'The source or the target research output was not found.',
  })
  @ApiConflictResponse({
    description: 'The same relation was already asserted.',
  })
  @Post(':outputId/links')
  @Roles('RESEARCHER')
  async create(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: CreateOutputLinkDto,
  ): Promise<OutputLinkResponseDto> {
    return this.outputLinksService.create(outputId, callerId, dto);
  }

  @ApiOperation({
    summary: 'Remove a link of a research output',
    description:
      'Withdraws a relation the owner of the source work asserted. The other end of the link keeps its own audience and its own owner.',
  })
  @ApiParam({
    name: 'outputId',
    description: 'Unique identifier of the research output (UUID).',
    format: 'uuid',
  })
  @ApiParam({
    name: 'linkId',
    description: 'Unique identifier of the link (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The removed link.',
    type: OutputLinkResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for outputId or linkId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own the source research output.',
  })
  @ApiNotFoundResponse({
    description: 'The link or the research output was not found.',
  })
  @Delete(':outputId/links/:linkId')
  @Roles('RESEARCHER')
  async remove(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @CurrentUserId() callerId: string,
  ): Promise<OutputLinkResponseDto> {
    return this.outputLinksService.remove(outputId, linkId, callerId);
  }
}
