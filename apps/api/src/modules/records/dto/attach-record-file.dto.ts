import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/**
 * The request that attaches an uploaded document to a record.
 *
 * The bytes are already in the storage by the time this is called: the
 * caller prepared an upload session, PUT the file there and confirmed
 * it. This request names that session, and the API consumes it into the
 * record.
 *
 * The file's audience is not a choice here. A file may never be more
 * widely visible than the record that carries it, so the audience
 * follows the record's own — the owner widens the record, and the file
 * follows.
 */
export class AttachRecordFileDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'A verified, unconsumed upload session owned by the caller. The ' +
      'session is consumed by this request and cannot be used again.',
  })
  @IsUUID(undefined, { message: 'id_uuid' })
  uploadId!: string;
}
