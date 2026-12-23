import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  figureMimeType,
  maxFigureBytes,
  maxFigureDimension,
  maxFigureThumbnailBytes,
} from '../output-figures.js';

export class FigureUploaderDto {
  @ApiProperty({ description: 'User identifier.', format: 'uuid' })
  id: string;

  @ApiProperty({ description: 'Full name of the uploader.' })
  fullName: string;
}

export class OutputFigureResponseDto {
  @ApiProperty({ description: 'Figure identifier.', format: 'uuid' })
  id: string;

  @ApiProperty({
    description: 'Caption written by the author, or null.',
    type: String,
    nullable: true,
  })
  caption: string | null;

  @ApiProperty({ description: 'Image width in pixels.', type: 'integer' })
  width: number;

  @ApiProperty({ description: 'Image height in pixels.', type: 'integer' })
  height: number;

  @ApiProperty({
    description: 'API path of the full image.',
    example: '/outputs/<outputId>/figures/<figureId>/image',
  })
  imageUrl: string;

  @ApiProperty({
    description: 'API path of the thumbnail shown on cards.',
    example: '/outputs/<outputId>/figures/<figureId>/image?variant=thumbnail',
  })
  thumbnailUrl: string;

  @ApiProperty({ description: 'Upload time.', format: 'date-time' })
  uploadedAt: string;

  @ApiProperty({
    description: 'The account that uploaded the figure.',
    type: FigureUploaderDto,
  })
  uploadedBy: FigureUploaderDto;
}

export class FigureImageDto {
  @ApiProperty({
    description:
      'MIME type. The client re-encodes every figure to WebP before uploading it.',
    enum: [figureMimeType],
  })
  @Equals(figureMimeType)
  mimeType!: string;

  @ApiProperty({
    description: 'Size in bytes. A figure may not exceed 20 MiB.',
    type: 'integer',
    minimum: 1,
    maximum: maxFigureBytes,
  })
  @IsInt()
  @Min(1)
  @Max(maxFigureBytes)
  sizeBytes!: number;

  @ApiProperty({
    description: 'SHA-256 of the bytes as a 64-character hex digest.',
    minLength: 64,
    maxLength: 64,
  })
  @IsString()
  @Matches(/^[a-f\d]{64}$/iu)
  sha256!: string;
}

export class FigureThumbnailDto extends FigureImageDto {
  @ApiProperty({
    description: 'Size in bytes. A thumbnail may not exceed 512 KiB.',
    type: 'integer',
    minimum: 1,
    maximum: maxFigureThumbnailBytes,
  })
  @Max(maxFigureThumbnailBytes)
  declare sizeBytes: number;
}

export class CreateFigureUploadDto {
  @ApiProperty({ description: 'The full image.', type: FigureImageDto })
  @ValidateNested()
  @Type(() => FigureImageDto)
  @IsDefined()
  image!: FigureImageDto;

  @ApiProperty({
    description: 'The small copy that cards show.',
    type: FigureThumbnailDto,
  })
  @ValidateNested()
  @Type(() => FigureThumbnailDto)
  @IsDefined()
  thumbnail!: FigureThumbnailDto;

  @ApiProperty({
    description: 'Width of the full image in pixels.',
    type: 'integer',
    minimum: 1,
    maximum: maxFigureDimension,
  })
  @IsInt()
  @Min(1)
  @Max(maxFigureDimension)
  width!: number;

  @ApiProperty({
    description: 'Height of the full image in pixels.',
    type: 'integer',
    minimum: 1,
    maximum: maxFigureDimension,
  })
  @IsInt()
  @Min(1)
  @Max(maxFigureDimension)
  height!: number;
}

export class FigureUploadTargetDto {
  @ApiProperty({ description: 'Presigned PUT URL.' })
  uploadUrl: string;

  @ApiProperty({
    description: 'Headers the PUT request must carry.',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  headers: Record<string, string>;
}

export class FigureUploadResponseDto {
  @ApiProperty({
    description: 'Where to send the full image.',
    type: FigureUploadTargetDto,
  })
  image: FigureUploadTargetDto;

  @ApiProperty({
    description: 'Where to send the thumbnail.',
    type: FigureUploadTargetDto,
  })
  thumbnail: FigureUploadTargetDto;

  @ApiProperty({ description: 'Token for the confirmation call.' })
  uploadToken: string;
}

export class ConfirmFigureUploadDto {
  @ApiProperty({ description: 'Token issued by the API for this upload.' })
  @IsString()
  @Length(1, 4096)
  uploadToken!: string;
}

export class UpdateFigureDto {
  @ApiProperty({
    description: 'The new caption. A null or blank value removes it.',
    type: String,
    nullable: true,
    maxLength: 1000,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(1000)
  caption!: string | null;
}

export class FigureImageQueryDto {
  @ApiPropertyOptional({
    description: 'Which copy to read. Defaults to the full image.',
    enum: ['full', 'thumbnail'],
  })
  @IsOptional()
  @IsIn(['full', 'thumbnail'])
  variant?: 'full' | 'thumbnail';
}
