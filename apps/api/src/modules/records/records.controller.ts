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
  ApiConflictResponse,
  ApiCookieAuth,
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
import { AttachRecordFileDto } from './dto/attach-record-file.dto.js';
import { CreateRecordLineageDto } from './dto/create-record-lineage.dto.js';
import { CreateRecordDto } from './dto/create-record.dto.js';
import { CreateRecordValidationDto } from './dto/create-record-validation.dto.js';
import { ListRecordsQueryDto } from './dto/list-records-query.dto.js';
import { RecordFileResponseDto } from './dto/record-file-response.dto.js';
import { RecordLineageResponseDto } from './dto/record-lineage-response.dto.js';
import { RecordOutputResponseDto } from './dto/record-output-response.dto.js';
import {
  PaginatedRecordsResponseDto,
  RecordResponseDto,
} from './dto/record-response.dto.js';
import { RecordValidationResponseDto } from './dto/record-validation-response.dto.js';
import { RecordsService } from './records.service.js';
import { UpdateRecordDto } from './dto/update-record.dto.js';

/**
 * The research records: the learned knowledge of the platform.
 *
 * A record is not a work. It is what was learned, and the works made from
 * it point back at it through `record_output_links`. The lifecycle of a
 * record and its audience are independent axes, so the visibility of a
 * record may change at any time, while its status only moves forward.
 */
@ApiTags('records')
@ApiCookieAuth()
@Controller('records')
export class RecordsController {
  constructor(private readonly recordsService: RecordsService) {}

  @ApiOperation({
    summary: 'Create a research record',
    description:
      'Creates a record owned by the caller. The record starts as a DRAFT that only the owner can read, and it may be filed into a group, a project and a topic the caller reaches.',
  })
  @ApiCreatedResponse({
    description: 'The created research record.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid record metadata or container identifier.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description:
      'The caller does not reach the group or the project of the record.',
  })
  @Post()
  @Roles('RESEARCHER')
  async create(
    @CurrentUserId() callerId: string,
    @Body() dto: CreateRecordDto,
  ): Promise<RecordResponseDto> {
    return this.recordsService.create(callerId, dto);
  }

  @ApiOperation({
    summary: 'List visible research records',
    description:
      'Returns a paginated list of the records the caller may read: their own, the records of a group or a project they belong to, and the community records when they hold an active researcher account.',
  })
  @ApiOkResponse({
    description: 'Paginated list of visible research records.',
    type: PaginatedRecordsResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Invalid query parameters.' })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @Get()
  async findAll(
    @CurrentUserId() callerId: string,
    @Query() query: ListRecordsQueryDto,
  ): Promise<PaginatedRecordsResponseDto> {
    return this.recordsService.findAll(callerId, query);
  }

  @ApiOperation({
    summary: 'Get a research record',
    description: 'Returns one record the caller may read.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The research record.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller may not read this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @Get(':recordId')
  async findOne(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordResponseDto> {
    return this.recordsService.findOne(recordId, callerId);
  }

  @ApiOperation({
    summary: 'Update a research record',
    description:
      'Updates the knowledge of a record the caller owns. The container is fixed at creation; the audience may change at any time, because the lifecycle of a record and who may read it are independent questions.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The research record after the update.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid UUID format for recordId, or an audience the record cannot carry.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @ApiConflictResponse({
    description: 'The record is archived and can no longer be edited.',
  })
  @Patch(':recordId')
  async update(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: UpdateRecordDto,
  ): Promise<RecordResponseDto> {
    return this.recordsService.update(recordId, callerId, dto);
  }

  @ApiOperation({
    summary: 'Confirm a research record',
    description:
      'Moves a draft to RESEARCHER_CONFIRMED. The record needs a claim and a methodology: a record with nothing to confirm cannot be confirmed.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The confirmed research record.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'The record has no claim or no methodology to confirm.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @ApiConflictResponse({
    description: 'The record is not a draft, so it cannot be confirmed.',
  })
  @Post(':recordId/confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordResponseDto> {
    return this.recordsService.confirm(recordId, callerId);
  }

  @ApiOperation({
    summary: 'Validate a research record',
    description:
      'Moves a confirmed record to VALIDATED. Validation is an act somebody performs: the row it writes says who checked the record, what kind of check it was, and what the check looked at. The owner may validate their own record where they hold the authority the kind of check asks for — a supervisor who owns their own record may validate it — and the response says whether the check was self-attested.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The validated research record.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'The kind of check requires evidence and none was given, or the ' +
      'body is invalid.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description:
      'The caller may not read this research record, or holds no ' +
      'authority for the kind of check asked for.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @ApiConflictResponse({
    description:
      'The record is not confirmed, so it cannot be validated, or the ' +
      'caller already validated it this way.',
  })
  @Post(':recordId/validate')
  @HttpCode(HttpStatus.OK)
  async validate(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: CreateRecordValidationDto,
  ): Promise<RecordResponseDto> {
    return this.recordsService.validate(recordId, callerId, dto);
  }

  @ApiOperation({
    summary: 'List the validations of a research record',
    description:
      'Returns the validations the record carries. A validation names the person who performed it, so the list names them too: a reader who is told a record was validated has to be able to see who vouched for it.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The validations of this research record.',
    type: [RecordValidationResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller may not read this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @Get(':recordId/validations')
  async findValidations(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordValidationResponseDto[]> {
    return this.recordsService.findValidations(recordId, callerId);
  }

  @ApiOperation({
    summary: 'Withdraw a validation',
    description:
      'Withdraws one of the caller’s own validations. A validation is the validator’s own assertion, so the validator may withdraw it while the record is still open. An archived record is closed: what was said about it stays said.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiParam({
    name: 'validationId',
    description: 'Unique identifier of the validation (UUID).',
    format: 'uuid',
  })
  @ApiNoContentResponse({
    description: 'The validation was withdrawn.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId or validationId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description:
      'The caller may not read this research record, or the validation ' +
      'belongs to somebody else.',
  })
  @ApiNotFoundResponse({
    description:
      'The research record or the validation was not found, or the ' +
      'validation belongs to another record.',
  })
  @ApiConflictResponse({
    description: 'The record is archived, so its validations are final.',
  })
  @Delete(':recordId/validations/:validationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeValidation(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Param('validationId', ParseUUIDPipe) validationId: string,
    @CurrentUserId() callerId: string,
  ): Promise<void> {
    await this.recordsService.removeValidation(
      recordId,
      validationId,
      callerId,
    );
  }

  @ApiOperation({
    summary: 'Archive a research record',
    description:
      'Archives a record from any state that is not already archived. Archiving is terminal: an archived record leaves the search index and does not go back to draft.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The archived research record.',
    type: RecordResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @ApiConflictResponse({
    description: 'The record is already archived.',
  })
  @Post(':recordId/archive')
  @HttpCode(HttpStatus.OK)
  async archive(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordResponseDto> {
    return this.recordsService.archive(recordId, callerId);
  }

  @ApiOperation({
    summary: 'List the works that report a research record',
    description:
      'Returns the research outputs written from this record — the works that name it as their source record. Only the works the caller may read are listed; the link grants no access.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The works that report this research record.',
    type: [RecordOutputResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller may not read this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @Get(':recordId/outputs')
  async findOutputs(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordOutputResponseDto[]> {
    return this.recordsService.findOutputs(recordId, callerId);
  }

  @ApiOperation({
    summary: 'Create a lineage edge on a research record',
    description:
      'Records that this record stands on another one. The record in the path is the successor; the body names the predecessor, or omits it to declare the record a root of the lineage.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiCreatedResponse({
    description: 'The created lineage edge.',
    type: RecordLineageResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid UUID format, an invalid inheritance type, or a self-referencing edge.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description:
      'The caller does not own this research record, or may not read the predecessor.',
  })
  @ApiNotFoundResponse({
    description: 'The research record or the predecessor was not found.',
  })
  @Post(':recordId/lineage')
  async createLineage(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: CreateRecordLineageDto,
  ): Promise<RecordLineageResponseDto> {
    return this.recordsService.createLineage(recordId, callerId, dto);
  }

  @ApiOperation({
    summary: 'List the lineage of a research record',
    description:
      'Returns the lineage edges of a record in both directions. An edge whose other end is invisible to the caller is left out.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The lineage edges of this research record.',
    type: [RecordLineageResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller may not read this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record was not found.',
  })
  @Get(':recordId/lineage')
  async findLineage(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordLineageResponseDto[]> {
    return this.recordsService.findLineage(recordId, callerId);
  }

  @ApiOperation({
    summary: 'Remove a lineage edge',
    description:
      'Removes a lineage edge. Only the owner of the successor record may remove it.',
  })
  @ApiParam({
    name: 'lineageId',
    description: 'Unique identifier of the lineage edge (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The removed lineage edge.',
    type: RecordLineageResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for lineageId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description:
      'The caller does not own the successor record of this lineage edge.',
  })
  @ApiNotFoundResponse({
    description: 'The lineage edge was not found.',
  })
  @Delete('lineage/:lineageId')
  async removeLineage(
    @Param('lineageId', ParseUUIDPipe) lineageId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordLineageResponseDto> {
    return this.recordsService.removeLineage(lineageId, callerId);
  }

  @ApiOperation({
    summary: 'Attach a document to a research record',
    description:
      'Attaches an uploaded document to a record. The bytes are already ' +
      'in the storage: the caller prepared an upload session, sent the ' +
      'file there and confirmed it, and this request consumes that ' +
      'session. The document inherits the audience of the record, because ' +
      'a file may never be more widely visible than the record that ' +
      'carries it.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiCreatedResponse({
    description: 'The attached document.',
    type: RecordFileResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Invalid UUID format for recordId, or an upload that is expired, ' +
      'unverified or already consumed.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The research record, or the upload session, was not found.',
  })
  @ApiConflictResponse({
    description: 'The upload session has already been consumed.',
  })
  @Post(':recordId/files')
  async attachFile(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @CurrentUserId() callerId: string,
    @Body() dto: AttachRecordFileDto,
  ): Promise<RecordFileResponseDto> {
    return this.recordsService.attachFile(recordId, callerId, dto.uploadId);
  }

  @ApiOperation({
    summary: 'Detach a document from a research record',
    description:
      'Detaches a document from a record. The payload stays in the ' +
      'storage and is marked unavailable rather than deleted, so a reader ' +
      'who already downloaded it is not left with a broken reference.',
  })
  @ApiParam({
    name: 'recordId',
    description: 'Unique identifier of the research record (UUID).',
    format: 'uuid',
  })
  @ApiParam({
    name: 'fileId',
    description: 'Unique identifier of the attached document (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The detached document.',
    type: RecordFileResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID format for recordId or fileId.',
  })
  @ApiUnauthorizedResponse({ description: 'Caller is not authenticated.' })
  @ApiForbiddenResponse({
    description: 'The caller does not own this research record.',
  })
  @ApiNotFoundResponse({
    description: 'The document was not attached to this research record.',
  })
  @Delete(':recordId/files/:fileId')
  async removeFile(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUserId() callerId: string,
  ): Promise<RecordFileResponseDto> {
    return this.recordsService.removeFile(recordId, callerId, fileId);
  }
}
