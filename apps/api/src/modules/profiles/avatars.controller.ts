import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUserId } from '../../common/decorators/current-user-id.decorator.js';
import { AvatarsService } from './avatars.service.js';
import {
  AvatarUploadPreparedResponseDto,
  ConfirmAvatarUploadDto,
  CreateAvatarUploadDto,
} from './dto/avatar-upload.dto.js';
import { ProfileResponseDto } from './dto/profile-response.dto.js';
import { ProfilesService } from './profiles.service.js';

@ApiTags('profiles')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'There is no valid session behind the request.',
})
@Controller('profiles')
export class AvatarsController {
  constructor(
    private readonly avatars: AvatarsService,
    private readonly profiles: ProfilesService,
  ) {}

  @ApiOperation({
    summary: 'Prepare an avatar image upload',
    description:
      'Issues a presigned PUT URL and a confirmation token for the avatar of the authenticated researcher.',
  })
  @ApiCreatedResponse({
    description:
      'The presigned PUT URL, the required request headers and the confirmation token.',
    type: AvatarUploadPreparedResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'The image type is not supported, or the declared size is outside the accepted range.',
  })
  @Post('me/avatar/uploads')
  prepareUpload(
    @CurrentUserId() userId: string,
    @Body() input: CreateAvatarUploadDto,
  ): Promise<AvatarUploadPreparedResponseDto> {
    return this.avatars.prepareUpload(userId, input);
  }

  @ApiOperation({
    summary: 'Confirm an avatar image upload',
    description:
      'Verifies the uploaded object against the declared size, MIME type and checksum, then records it as the avatar of the authenticated researcher. The replaced avatar is removed from the storage.',
  })
  @ApiOkResponse({
    description: 'The profile of the authenticated researcher.',
    type: ProfileResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'The upload token is invalid or has expired.',
  })
  @ApiForbiddenResponse({
    description: 'The upload token belongs to another researcher.',
  })
  @ApiConflictResponse({
    description:
      'The uploaded object is missing or does not match the declared metadata.',
  })
  @Post('me/avatar/uploads/confirm')
  async confirmUpload(
    @CurrentUserId() userId: string,
    @Body() input: ConfirmAvatarUploadDto,
  ): Promise<ProfileResponseDto> {
    await this.avatars.confirmUpload(userId, input);
    return this.profiles.findMyProfile(userId);
  }

  @ApiOperation({
    summary: 'Remove the avatar of the authenticated researcher',
    description:
      'Clears the avatar of the authenticated researcher and deletes the stored image.',
  })
  @ApiOkResponse({
    description: 'The profile of the authenticated researcher.',
    type: ProfileResponseDto,
  })
  @Delete('me/avatar')
  async removeAvatar(
    @CurrentUserId() userId: string,
  ): Promise<ProfileResponseDto> {
    await this.avatars.removeAvatar(userId);
    return this.profiles.findMyProfile(userId);
  }

  @ApiOperation({
    summary: 'Read the avatar of a researcher',
    description:
      'Streams the avatar image of a researcher. A confirmed profile is readable by any authenticated user; an unconfirmed one only by its owner.',
  })
  @ApiParam({
    name: 'userId',
    description: 'Unique identifier of the target user account (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'The avatar image.',
    content: {
      'image/webp': {
        schema: { type: 'string', format: 'binary' },
      },
    },
    headers: {
      'Content-Length': {
        description: 'Image size in bytes.',
        schema: { type: 'integer', format: 'int64' },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'The researcher identifier is invalid.',
  })
  @ApiNotFoundResponse({
    description: 'The researcher has no avatar.',
  })
  @ApiForbiddenResponse({
    description:
      'The profile of the researcher is unconfirmed and the caller is not the owner.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Object storage is unavailable.',
  })
  @Get(':userId/avatar')
  async readAvatar(
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentUserId() callerId: string,
    @Res() response: Response,
  ): Promise<void> {
    const avatar = await this.avatars.openAvatarFor(targetUserId, callerId);
    await this.avatars.streamAvatar(avatar, response);
  }
}
