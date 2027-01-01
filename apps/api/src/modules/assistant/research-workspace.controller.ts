import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiConflictResponse,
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
import { Throttle } from '@nestjs/throttler';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { CreateAssistantConversationDto } from './assistant.dto.js';
import { AssistantProvider } from './assistant-provider.js';
import { ResearchLibrary } from './research-library.js';
import { ResearchSelection } from './research-selection.js';
import { ResearchReviews } from './research-reviews.js';
import {
  ResearchIdDto,
  CreateFromSelectionDto,
  ResearchWorkspaceSummaryDto,
  ResearchWorkspaceDto,
  ResearchDiscoveryDto,
  ResearchRunDto,
  PinResearchPaperDto,
  EditResearchNoteDto,
  AddResearchNoteDto,
  DiscoverResearchDto,
  CreateResearchRunDto,
} from './research.dto.js';

@ApiTags('assistant')
@ApiCookieAuth()
@ApiBadRequestResponse({ description: 'Invalid request.' })
@ApiForbiddenResponse({ description: 'Access to Assistant is restricted.' })
@ApiNotFoundResponse({ description: 'Workspace or resource unavailable.' })
@ApiUnauthorizedResponse({ description: 'Session required.' })
@Controller('assistant/workspaces')
export class ResearchWorkspaceController {
  constructor(
    private readonly library: ResearchLibrary,
    private readonly reviews: ResearchReviews,
    private readonly provider: AssistantProvider,
    private readonly selection: ResearchSelection,
  ) {}
  private check(actor: string) {
    if (!this.provider.policy(actor).allowed) throw new ForbiddenException();
  }

  @Get('')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'List my private research workspaces' })
  @ApiOkResponse({
    description: 'List my private research workspaces.',
    type: [ResearchWorkspaceSummaryDto],
  })
  list(@CurrentUserId() actor: string) {
    this.check(actor);
    return this.library.list(actor);
  }

  @Post('')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Create a private research workspace' })
  @ApiOkResponse({
    description: 'Create a private research workspace.',
    type: ResearchWorkspaceSummaryDto,
  })
  create(
    @CurrentUserId() actor: string,
    @Body() body: CreateAssistantConversationDto,
  ) {
    this.check(actor);
    return this.library.create(actor, body.title);
  }

  @Post('from-selection')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Save selected search results in a new private workspace without running a review',
  })
  @ApiOkResponse({
    description: 'Workspace containing all selected papers in order.',
    type: ResearchIdDto,
  })
  @ApiConflictResponse({
    description: 'Source list, access or an existing selection changed.',
  })
  createFromSelection(
    @CurrentUserId() actor: string,
    @Body() body: CreateFromSelectionDto,
  ) {
    this.check(actor);
    return this.selection.create(actor, body);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Recheck access and open a workspace' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiOkResponse({
    description: 'Recheck access and open a workspace.',
    type: ResearchWorkspaceDto,
  })
  detail(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.check(actor);
    return this.reviews.detail(actor, id);
  }

  @Delete(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Delete a workspace and all saved research' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiOkResponse({
    description: 'Delete a workspace and all saved research.',
    type: ResearchIdDto,
  })
  remove(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.check(actor);
    return this.library.remove(actor, id);
  }

  @Post(':id/papers')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Save the current published revision' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiOkResponse({
    description: 'Save the current published revision.',
    type: ResearchIdDto,
  })
  pin(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PinResearchPaperDto,
  ) {
    this.check(actor);
    return this.library.pin(actor, id, body.outputId);
  }

  @Delete(':id/papers/:outputId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Remove a paper and its notes and invalidate dependent reviews',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({
    name: 'outputId',
    format: 'uuid',
    description: 'Publication identifier.',
  })
  @ApiOkResponse({
    description:
      'Remove a paper and its notes and invalidate dependent reviews.',
    type: ResearchIdDto,
  })
  unpin(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('outputId', ParseUUIDPipe) outputId: string,
  ) {
    this.check(actor);
    return this.library.unpin(actor, id, outputId);
  }

  @Post(':id/notes')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Add a private note or page citation' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiOkResponse({
    description: 'Add a private note or page citation.',
    type: ResearchIdDto,
  })
  addNote(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddResearchNoteDto,
  ) {
    this.check(actor);
    return this.library.addNote(actor, id, body);
  }

  @Patch(':id/notes/:noteId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Edit a private note' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({ name: 'noteId', format: 'uuid', description: 'Note identifier.' })
  @ApiOkResponse({ description: 'Edit a private note.', type: ResearchIdDto })
  editNote(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() body: EditResearchNoteDto,
  ) {
    this.check(actor);
    return this.library.changeNote(actor, id, noteId, body.text);
  }

  @Delete(':id/notes/:noteId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Delete a private note' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({ name: 'noteId', format: 'uuid', description: 'Note identifier.' })
  @ApiOkResponse({ description: 'Delete a private note.', type: ResearchIdDto })
  removeNote(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ) {
    this.check(actor);
    return this.library.changeNote(actor, id, noteId);
  }

  @Post(':id/discover')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Plan, retrieve and rank visible research with evidence',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @ApiOkResponse({
    description: 'Plan, retrieve and rank visible research with evidence.',
    type: ResearchDiscoveryDto,
  })
  @ApiTooManyRequestsResponse({
    description:
      'Monthly turn limit, provider quota or request rate limit reached.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Assistant disabled or model temporarily unavailable.',
  })
  discover(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DiscoverResearchDto,
  ) {
    this.check(actor);
    return this.reviews.discover(actor, id, body);
  }

  @Post(':id/runs')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Confirm selected PDFs and start a resumable review',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiOkResponse({
    description: 'Confirm selected PDFs and start a resumable review.',
    type: ResearchRunDto,
  })
  createRun(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateResearchRunDto,
  ) {
    this.check(actor);
    return this.reviews.createRun(actor, id, body);
  }

  @Post(':id/runs/:runId/advance')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Process one review stage or resume an interrupted review',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({
    name: 'runId',
    format: 'uuid',
    description: 'Review identifier.',
  })
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @ApiOkResponse({
    description: 'Process one review stage or resume an interrupted review.',
    type: ResearchRunDto,
  })
  advance(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('runId', ParseUUIDPipe) runId: string,
  ) {
    this.check(actor);
    return this.reviews.advance(actor, id, runId);
  }

  @Post(':id/runs/:runId/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Cancel a pending or active review' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({
    name: 'runId',
    format: 'uuid',
    description: 'Review identifier.',
  })
  @ApiOkResponse({
    description: 'Cancel a pending or active review.',
    type: ResearchRunDto,
  })
  cancel(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('runId', ParseUUIDPipe) runId: string,
  ) {
    this.check(actor);
    return this.reviews.cancel(actor, id, runId);
  }

  @Get(':id/runs/:runId/export/:format')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Download a completed report with citations' })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    description: 'Workspace identifier.',
  })
  @ApiParam({
    name: 'runId',
    format: 'uuid',
    description: 'Review identifier.',
  })
  @ApiParam({
    name: 'format',
    enum: ['md', 'docx'],
    description: 'Report file format.',
  })
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  @ApiOkResponse({
    description: 'Report file.',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async download(
    @CurrentUserId() actor: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('format') format: string,
    @Res() res: Response,
  ) {
    this.check(actor);
    const file = await this.reviews.download(actor, id, runId, format);
    res.setHeader(
      'Content-Type',
      format === 'md'
        ? 'text/markdown; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="research-review.' + format + '"',
    );
    res.send(file);
  }
}
