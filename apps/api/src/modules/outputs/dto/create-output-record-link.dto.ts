import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/**
 * The request that adds a record to the set a work reports.
 *
 * The work in the path is the one being changed; the body names the
 * record to add to it.
 *
 * The release the researcher observed travels with the request, because
 * the link is written against the work's current release — and because a
 * researcher who was looking at an older release of the work should not
 * have their link written against a newer one without noticing.
 *
 * The validators are load-bearing rather than decorative: the API's
 * global pipe runs with `whitelist: true`, which strips every property
 * that carries no validator. A DTO without them would arrive at the
 * service with an empty body, and the request would be refused with
 * `validation_failed` naming the very properties the caller sent.
 */
export class CreateOutputRecordLinkDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'The record the work reports. The record has to be one the ' +
      'caller may read: a link names a record, and naming one the ' +
      'caller cannot read would leak its existence.',
  })
  @IsUUID(undefined, { message: 'id_uuid' })
  recordId!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'The current release of the work, as the researcher observed it.',
  })
  @IsUUID(undefined, { message: 'id_uuid' })
  expectedRevisionId!: string;
}
