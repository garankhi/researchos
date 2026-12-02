import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * The query of the works-preview route.
 *
 * The author id is optional: without it, the preview resolves the
 * researcher through the confirmed chain — the OpenAlex author id on
 * the profile, then the ORCID, then the byline name. With it, the
 * preview uses that author, which is the onboarding step where the
 * researcher picked one from the candidate list.
 *
 * The name is optional too, and it is the *draft* name — the one the
 * researcher typed in the onboarding profile step, which is not stored
 * until the onboarding is finalized. Without it, the preview falls back
 * to the name the account carries, which is the pre-onboarding name
 * during the wizard.
 */
export class AvailableWorksQueryDto {
  @ApiPropertyOptional({
    description:
      'The OpenAlex author to preview the works of. Defaults to the researcher’s own confirmed author.',
    example: 'A5023888391',
    maxLength: 50,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  authorId?: string;

  @ApiPropertyOptional({
    description:
      'The byline name to preview the works of, used when no author id is given. Defaults to the name the account carries.',
    example: 'Nguyen Van An',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  authorName?: string;
}
