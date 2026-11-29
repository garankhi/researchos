import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PaginationQueryDto,
  parseBooleanQueryParam,
} from '../../../common/dto/pagination.dto.js';
import {
  MAX_SEARCH_QUERY_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
} from '../../discovery/dto/search-query.dto.js';

/**
 * Which slice of the research groups a discovery request asks for.
 *
 * `ALL` is the browsable catalogue — every active group the caller may
 * see, ranked by how well the group's published directions match the
 * caller's research interests.
 *
 * `MINE` is the groups the caller leads or is an active member of.
 */
export enum GroupDiscoveryScope {
  ALL = 'all',
  MINE = 'mine',
}

/**
 * Query parameters for the research group discovery endpoint.
 */
export class ListDiscoverableGroupsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Which slice to list: `all` for the browsable catalogue, `mine` for the groups the caller leads or belongs to.',
    enum: GroupDiscoveryScope,
    default: GroupDiscoveryScope.ALL,
  })
  @IsOptional()
  @IsEnum(GroupDiscoveryScope)
  scope?: GroupDiscoveryScope;

  @ApiPropertyOptional({
    description:
      'Search term matched against the group name, its description and its leader’s name. Must be between 2 and 200 characters after trimming.',
    example: 'machine learning',
    minLength: MIN_SEARCH_QUERY_LENGTH,
    maxLength: MAX_SEARCH_QUERY_LENGTH,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(MIN_SEARCH_QUERY_LENGTH)
  @MaxLength(MAX_SEARCH_QUERY_LENGTH)
  q?: string;

  @ApiPropertyOptional({
    description:
      'Whether the groups must be active. Only active groups are discoverable.',
    example: true,
    default: true,
  })
  @IsOptional()
  @Transform(({ obj, key }) => parseBooleanQueryParam(obj, key))
  isActive?: boolean;
}
