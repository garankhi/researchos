import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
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
import { RecordLinkedResponseDto } from '../records/dto/record-linked-response.dto.js';
import { CreateOutputRecordLinkDto } from './dto/create-output-record-link.dto.js';
import { OutputsService } from './outputs.service.js';

/**
 * The records a work reports.
 *
 * The relation is many to many: a paper usually rests on several
 * results, and one result may be reported by several works. The route
 * lives on its own controller because the relation is its own concern —
 * the outputs controller already carries the whole lifecycle of a work.
 *
 * A link to a record is a claim ABOUT THE WORK, so the owner of the
 * work makes it. The record only has to be readable by the caller: the
 * relation never leaks the existence of a record the caller may not
 * read.
 */
@ApiTags('outputs')
@ApiCookieAuth()
@Controller('outputs')
export class OutputRecordLinksController {
  constructor(private readonly outputsService: OutputsService) {}

  @ApiOperation({
    summary: 'Add a record to the set a work reports',
    description:
      'Adds one record to the records the work reports. The relation ' +
      'is many to many, so the record is added on its own: the other ' +
      'records the work reports are left alone. Only the owner of the ' +
      'work may assert the relation, and the record has to be one the ' +
      'caller may read.',
  })
  @ApiParam({
    name: 'outputId',
    description: 'Unique identifier of the research output (UUID).',
    format: 'uuid',
  })
  @ApiCreatedResponse({
    description: 'The records the work reports after the change.',
    type: [RecordLinkedResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format, or a record the caller may not read.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research output.',
  })
  @ApiNotFoundResponse({
    description: 'The research output or the record was not found.',
  })
  @ApiConflictResponse({
    description: 'The work already reports that record.',
  })
  @Post(':outputId/records')
  @Roles('RESEARCHER')
  async addRecordLink(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: CreateOutputRecordLinkDto,
  ): Promise<RecordLinkedResponseDto[]> {
    return this.outputsService.addRecordLink(outputId, callerId, dto);
  }

  @ApiOperation({
    summary: 'Remove a record from the set a work reports',
    description:
      'Removes one record from the records the work reports. The ' +
      'other records the work reports are left alone. Only the owner ' +
      'of the work may withdraw the relation.',
  })
  @ApiParam({
    name: 'outputId',
    description: 'Unique identifier of the research output (UUID).',
    format: 'uuid',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The records the work reports after the change.',
    type: [RecordLinkedResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for outputId or recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research output.',
  })
  @ApiNotFoundResponse({
    description:
      'The research output was not found, or it does not report that ' +
      'record.',
  })
  @Delete(':outputId/records/:recordId')
  @HttpCode(HttpStatus.OK)
  @Roles('RESEARCHER')
  async removeRecordLink(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordLinkedResponseDto[]> {
    return this.outputsService.removeRecordLink(outputId, callerId, recordId);
  }
}
