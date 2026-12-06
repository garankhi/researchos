import { PartialType } from '@nestjs/swagger';
import { CreateResearchProjectDto } from './create-research-project.dto.js';

/**
 * Payload for updating a research project.
 *
 * Only the lead may update a project, and the project itself stays
 * archived once it is archived — the archive action has its own route, so
 * that the state change is deliberate rather than a side effect of an
 * edit.
 */
export class UpdateResearchProjectDto extends PartialType(
  CreateResearchProjectDto,
  { skipNullProperties: false },
) {}
