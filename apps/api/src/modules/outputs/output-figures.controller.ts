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
  Res,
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
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import {
  ConfirmFigureUploadDto,
  CreateFigureUploadDto,
  FigureImageQueryDto,
  FigureUploadResponseDto,
  OutputFigureResponseDto,
  UpdateFigureDto,
} from './dto/output-figure.dto.js';
import { OutputFiguresService } from './output-figures.service.js';

@ApiTags('output-figures')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid session cookie is required.' })
@ApiBadRequestResponse({ description: 'The request is invalid.' })
@ApiNotFoundResponse({ description: 'The work or the figure does not exist.' })
@ApiParam({
  name: 'outputId',
  description: 'Identifier of the parent research output.',
  format: 'uuid',
})
@Controller('outputs/:outputId/figures')
export class OutputFiguresController {
  constructor(private readonly figures: OutputFiguresService) {}

  @ApiOperation({
    summary: 'Prepare a figure upload',
    description:
      'Issues presigned PUT URLs for a WebP image and its thumbnail. Only the owner of a published article may upload, up to 20 figures per work and 20 MiB per figure.',
  })
  @ApiCreatedResponse({
    description: 'The upload targets and the confirmation token.',
    type: FigureUploadResponseDto,
  })
  @ApiForbiddenResponse({ description: 'The caller does not own the work.' })
  @ApiConflictResponse({
    description:
      'The work is not a published article, or it already has 20 figures.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Upload signing or object storage is unavailable.',
  })
  @Post('uploads')
  prepareUpload(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @CurrentUserId() userId: string,
    @Body() input: CreateFigureUploadDto,
  ): Promise<FigureUploadResponseDto> {
    return this.figures.prepareUpload(userId, outputId, input);
  }

  @ApiOperation({
    summary: 'Confirm a figure upload',
    description:
      'Verifies both uploaded objects and adds the figure to the work. Repeating the confirmation returns the same figure.',
  })
  @ApiOkResponse({
    description: 'The confirmed figure.',
    type: OutputFigureResponseDto,
  })
  @ApiForbiddenResponse({
    description: 'The caller does not own the work or the upload token.',
  })
  @ApiConflictResponse({
    description:
      'An object does not match its declaration, the work is not a published article, or it already has 20 figures.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Object storage is unavailable.',
  })
  @HttpCode(HttpStatus.OK)
  @Post('uploads/confirm')
  confirmUpload(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @CurrentUserId() userId: string,
    @Body() input: ConfirmFigureUploadDto,
  ): Promise<OutputFigureResponseDto> {
    return this.figures.confirmUpload(userId, outputId, input.uploadToken);
  }

  @ApiOperation({ summary: 'Change the caption of a figure' })
  @ApiParam({ name: 'figureId', description: 'Figure ID.', format: 'uuid' })
  @ApiOkResponse({
    description: 'The updated figure.',
    type: OutputFigureResponseDto,
  })
  @ApiForbiddenResponse({ description: 'The caller does not own the work.' })
  @Patch(':figureId')
  updateFigure(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @Param('figureId', ParseUUIDPipe) figureId: string,
    @CurrentUserId() userId: string,
    @Body() input: UpdateFigureDto,
  ): Promise<OutputFigureResponseDto> {
    return this.figures.updateCaption(
      userId,
      outputId,
      figureId,
      input.caption,
    );
  }

  @ApiOperation({
    summary: 'Remove a figure',
    description: 'Removes the figure from the work and deletes its images.',
  })
  @ApiParam({ name: 'figureId', description: 'Figure ID.', format: 'uuid' })
  @ApiNoContentResponse({ description: 'The figure was removed.' })
  @ApiForbiddenResponse({ description: 'The caller does not own the work.' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':figureId')
  removeFigure(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @Param('figureId', ParseUUIDPipe) figureId: string,
    @CurrentUserId() userId: string,
  ): Promise<void> {
    return this.figures.remove(userId, outputId, figureId);
  }

  @ApiOperation({
    summary: 'Read the image of a figure',
    description:
      'Streams the image to any reader who may view the work, even when the PDF of the work is private.',
  })
  @ApiParam({ name: 'figureId', description: 'Figure ID.', format: 'uuid' })
  @ApiOkResponse({
    description: 'The figure image.',
    content: {
      'image/webp': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Object storage is unavailable.',
  })
  // One page of cards loads up to a hundred thumbnails, and a campus shares
  // one address, so the default limit would leave cards without images.
  @Throttle({ default: { limit: 3_000, ttl: 60_000 } })
  @Get(':figureId/image')
  readImage(
    @Param('outputId', ParseUUIDPipe) outputId: string,
    @Param('figureId', ParseUUIDPipe) figureId: string,
    @CurrentUserId() userId: string,
    @Query() query: FigureImageQueryDto,
    @Res() response: Response,
  ): Promise<void> {
    return this.figures.streamImage(
      userId,
      outputId,
      figureId,
      query.variant ?? 'full',
      response,
    );
  }
}
