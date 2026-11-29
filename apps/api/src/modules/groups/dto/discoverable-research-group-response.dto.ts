import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResultDto } from '../../../common/dto/pagination.dto.js';
import { ResearchGroupResponseDto } from './research-group-response.dto.js';

/**
 * A research group in the discovery catalogue.
 *
 * It carries the group itself plus the reason it was surfaced: how many
 * of the group's published research directions point at one of the
 * caller's own research interests, and whether the caller leads or
 * belongs to the group.
 */
export class DiscoverableResearchGroupResponseDto extends ResearchGroupResponseDto {
  @ApiProperty({
    description:
      'How many of the group’s published research directions point at one of the caller’s own research interests.',
    example: 2,
  })
  matchedInterestCount: number;

  @ApiProperty({
    description:
      'Whether the group matches at least one of the caller’s research interests.',
    example: true,
  })
  matchesInterests: boolean;

  @ApiPropertyOptional({
    description:
      'Whether the caller leads the group or is an active member of it.',
    example: false,
    nullable: true,
  })
  isCallerMember?: boolean;
}

/**
 * Paginated list of discoverable research groups.
 */
export class PaginatedDiscoverableResearchGroupsResponseDto extends PaginatedResultDto<DiscoverableResearchGroupResponseDto> {
  @ApiProperty({
    description: 'The discoverable research groups belonging to this page.',
    type: [DiscoverableResearchGroupResponseDto],
  })
  declare items: DiscoverableResearchGroupResponseDto[];
}
