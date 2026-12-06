import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import {
  PaginationQueryDto,
  PaginatedResultDto,
} from '../../common/dto/pagination.dto.js';
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
} from '../../common/search/search-index.js';

export { MAX_SEARCH_QUERY_LENGTH, MIN_SEARCH_QUERY_LENGTH };

/**
 * One person a container may add to its roster.
 *
 * The candidate is read from the search index, so the picker offers the
 * same people the discovery search finds by name. The index carries
 * only the researchers whose profile was confirmed, and it carries no
 * email address and no department unit, so neither field is on the wire.
 *
 * The avatar is a *path* served by the API, never a storage key.
 */
export class UserCandidateResponseDto {
  @ApiProperty({
    description: 'Unique identifier of the candidate account (UUID).',
    format: 'uuid',
    example: '1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11',
  })
  id!: string;

  @ApiProperty({
    description:
      'Full display name of the candidate, without an academic honorific.',
    example: 'Nguyễn Văn A',
  })
  fullName!: string;

  @ApiProperty({
    description:
      'Path of the candidate avatar image, served by the API. `null` when ' +
      'the candidate has no avatar. The path is resolved against the API ' +
      'origin by the client — it is never a storage key or a bucket URL.',
    type: 'string',
    nullable: true,
    example: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  })
  avatarUrl!: string | null;
}

/**
 * A page of candidate people.
 */
export class PaginatedUserCandidatesResponseDto extends PaginatedResultDto<UserCandidateResponseDto> {
  @ApiProperty({
    description: 'The candidate people belonging to this page.',
    type: [UserCandidateResponseDto],
  })
  declare items: UserCandidateResponseDto[];
}

/**
 * Query parameters of the candidate endpoints.
 *
 * The term is required: the candidates are read from the search index,
 * so there is no directory to page through. A term shorter than two
 * characters matches the whole directory and is not a search.
 */
export class UserCandidateQueryDto extends PaginationQueryDto {
  @ApiProperty({
    description:
      'Search term matched against the candidate’s name. Must be between ' +
      '2 and 200 characters after trimming.',
    example: 'Nguyễn',
    minLength: MIN_SEARCH_QUERY_LENGTH,
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(MIN_SEARCH_QUERY_LENGTH)
  @MaxLength(MAX_SEARCH_QUERY_LENGTH)
  q: string;
}
