import {
  Body,
  Controller,
  Get,
  Header,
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
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { RecordCreationUploadService } from './record-creation-upload.service.js';
import {
  CreateRecordUploadDto,
  RecordUploadResponseDto,
  RecordUploadStatusDto,
} from './dto/record-creation-upload.dto.js';

/**
 * The upload session of a record attachment.
 *
 * The session only carries a file. Nothing is extracted from it, so
 * there is no metadata to report and no job to wait for: the caller
 * prepares the upload, PUTs the bytes, confirms that the object landed,
 * and then attaches the file to the record it creates.
 */
@ApiTags('records')
@ApiCookieAuth()
@ApiBadRequestResponse({ description: 'Invalid upload payload or upload ID.' })
@ApiUnauthorizedResponse({ description: 'A valid session cookie is required.' })
@ApiForbiddenResponse({
  description: 'An active researcher account is required.',
})
@ApiTooManyRequestsResponse({
  description: 'The API request rate limit was exceeded.',
})
@Controller('records/creation-uploads')
@Roles('RESEARCHER')
export class RecordCreationUploadController {
  constructor(private readonly uploads: RecordCreationUploadService) {}

  @ApiOperation({
    summary: 'Prepare an upload for a research record attachment',
    description:
      'Returns a signed PUT URL for one document to attach to a record. ' +
      'Nothing is read out of the file: an attachment is evidence for a ' +
      'claim the researcher writes themselves.',
  })
  @ApiCreatedResponse({
    type: RecordUploadResponseDto,
    description: 'Upload session and signed PUT instructions.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Upload signing is unavailable.',
  })
  @Post()
  createUpload(
    @CurrentUserId() ownerId: string,
    @Body() input: CreateRecordUploadDto,
  ): Promise<RecordUploadResponseDto> {
    return this.uploads.createUpload(ownerId, input);
  }

  @ApiOperation({
    summary: 'Read the state of a research record upload',
    description:
      'Reports whether the uploaded file is still pending, has been ' +
      'verified, has expired or has already been attached to a record.',
  })
  @ApiParam({
    name: 'uploadId',
    format: 'uuid',
    description: 'Upload session ID.',
  })
  @ApiOkResponse({
    type: RecordUploadStatusDto,
    description: 'Current state of the uploaded file.',
  })
  @ApiNotFoundResponse({
    description: 'No upload with this ID belongs to the caller.',
  })
  @Header('Cache-Control', 'private, no-store')
  @Get(':uploadId')
  getUpload(
    @CurrentUserId() ownerId: string,
    @Param('uploadId', ParseUUIDPipe) uploadId: string,
  ): Promise<RecordUploadStatusDto> {
    return this.uploads.getUpload(ownerId, uploadId);
  }

  @ApiOperation({
    summary: 'Confirm a research record upload',
    description:
      'Checks that the object reached the storage and matches the ' +
      'declared size, content type and digest, and marks the session ' +
      'verified. No job is submitted: nothing is extracted from a record ' +
      'attachment.',
  })
  @ApiParam({
    name: 'uploadId',
    format: 'uuid',
    description: 'Upload session ID.',
  })
  @ApiOkResponse({
    type: RecordUploadStatusDto,
    description: 'Verified or already attached upload.',
  })
  @ApiNotFoundResponse({
    description: 'No upload with this ID belongs to the caller.',
  })
  @ApiConflictResponse({
    description:
      'The stored object is missing or differs from the declared file.',
  })
  @ApiGoneResponse({ description: 'The unclaimed upload has expired.' })
  @ApiServiceUnavailableResponse({
    description: 'Object storage is unavailable.',
  })
  @HttpCode(HttpStatus.OK)
  @Post(':uploadId/confirm')
  confirmUpload(
    @CurrentUserId() ownerId: string,
    @Param('uploadId', ParseUUIDPipe) uploadId: string,
  ): Promise<RecordUploadStatusDto> {
    return this.uploads.confirmUpload(ownerId, uploadId);
  }
}
