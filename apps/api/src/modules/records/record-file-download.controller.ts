import { createReadStream } from 'node:fs';
import { posix } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { RecordFileDownloadService } from './record-file-download.service.js';

const downloadTimeoutMs = 15 * 60_000;

/**
 * The download of a document attached to a record.
 *
 * The document is evidence behind a claim, and it is served the same way
 * an Article's PDF is: the bytes are verified against what the platform
 * recorded before a single byte reaches the reader.
 */
@ApiTags('records')
@ApiCookieAuth()
@Controller('records/:recordId/files')
export class RecordFileDownloadController {
  constructor(private readonly downloads: RecordFileDownloadService) {}

  @ApiOperation({
    summary: 'Download a document attached to a research record',
    description:
      'Checks the reach of the record that carries the document and ' +
      'verifies the stored file before sending it. The document is never ' +
      'more widely visible than the record itself.',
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
    description: 'The verified document as an attachment.',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
    headers: {
      'Content-Disposition': {
        description: 'Attachment filename.',
        schema: { type: 'string' },
      },
      'Content-Length': {
        description: 'File size in bytes.',
        schema: { type: 'integer', format: 'int64' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'The record or file identifier is invalid.',
  })
  @ApiUnauthorizedResponse({
    description: 'A valid session cookie is required.',
  })
  @ApiNotFoundResponse({
    description: 'The document was not found, or it has been detached.',
  })
  @ApiForbiddenResponse({
    description: 'The caller may not read the record that carries it.',
  })
  @ApiTooManyRequestsResponse({
    description: 'The API request rate limit was exceeded.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'Download capacity was exceeded, verification timed out, or storage was unavailable.',
  })
  @Get(':fileId/download')
  async downloadFile(
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUserId() userId: string,
    @Res() response: Response,
  ): Promise<void> {
    response.set('Cache-Control', 'private, no-store');
    const abort = new AbortController();
    const deadline = setTimeout(
      () => abort.abort(new ServiceUnavailableException()),
      downloadTimeoutMs,
    );
    const onClose = () => {
      if (!response.writableFinished) {
        abort.abort();
      }
    };
    response.once('close', onClose);
    if (response.destroyed) {
      abort.abort();
    }

    try {
      const file = await this.downloads.prepareDownload(
        userId,
        recordId,
        fileId,
        abort.signal,
      );
      try {
        abort.signal.throwIfAborted();
        const fileName = posix
          .basename(file.fileName.replaceAll('\\', '/'))
          .replace(/[\p{Cc}\p{Cs}]/gu, '');
        const attachmentName =
          !fileName || fileName === '.' || fileName === '..'
            ? 'download'
            : fileName;
        response.attachment(attachmentName).set({
          'Content-Type': 'application/octet-stream',
          'Content-Length': file.sizeBytes.toString(),
          'X-Content-Type-Options': 'nosniff',
        });
        await pipeline(createReadStream(file.path), response, {
          signal: abort.signal,
        });
      } finally {
        await file.cleanup();
      }
    } catch (error) {
      if (!response.destroyed) {
        throw abort.signal.reason instanceof ServiceUnavailableException
          ? abort.signal.reason
          : error;
      }
    } finally {
      clearTimeout(deadline);
      response.off('close', onClose);
    }
  }
}
