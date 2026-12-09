import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import {
  EducationLocationQueryDto,
  EducationLocationsDto,
  EducationResponseDto,
  SaveEducationDto,
} from './dto/education.dto.js';
import { EducationService } from './education.service.js';

@ApiTags('profiles')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'A valid session is required.' })
@Controller('profiles/me/education')
export class EducationController {
  constructor(private readonly education: EducationService) {}

  @Get()
  @ApiOperation({ summary: 'List the current researcher’s education history' })
  @ApiOkResponse({
    type: [EducationResponseDto],
    description: 'Education entries, most recent first.',
  })
  list(@CurrentUserId() userId: string): Promise<EducationResponseDto[]> {
    return this.education.list(userId);
  }

  @Get('locations')
  @ApiOperation({
    summary: 'List ISO countries and the seeded cities for a selected country',
  })
  @ApiOkResponse({
    type: EducationLocationsDto,
    description: 'Countries and cities for the education form.',
  })
  @ApiBadRequestResponse({ description: 'Invalid country code.' })
  locations(
    @Query() query: EducationLocationQueryDto,
  ): Promise<EducationLocationsDto> {
    return this.education.locations(query.countryCode);
  }

  @Post()
  @ApiOperation({ summary: 'Add an education entry to the current profile' })
  @ApiCreatedResponse({
    type: EducationResponseDto,
    description: 'The saved education entry.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid education period, institution, or location.',
  })
  create(
    @CurrentUserId() userId: string,
    @Body() values: SaveEducationDto,
  ): Promise<EducationResponseDto> {
    return this.education.create(userId, values);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit an education entry on the current profile' })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Education entry ID.' })
  @ApiOkResponse({
    type: EducationResponseDto,
    description: 'The updated education entry.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid education period, institution, or location.',
  })
  @ApiNotFoundResponse({
    description: 'No education entry with this ID belongs to the current user.',
  })
  update(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() values: SaveEducationDto,
  ): Promise<EducationResponseDto> {
    return this.education.update(userId, id, values);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove an education entry from the current profile',
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Education entry ID.' })
  @ApiNoContentResponse({ description: 'The entry was removed.' })
  @ApiBadRequestResponse({ description: 'Invalid education entry ID.' })
  @ApiNotFoundResponse({
    description: 'No education entry with this ID belongs to the current user.',
  })
  remove(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.education.remove(userId, id);
  }
}
