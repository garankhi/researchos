import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateRecordDto } from './create-record.dto.js';
import { RecordVisibility } from '../record-vocabulary.js';

/**
 * The attachment of a record.
 *
 * The upload and its visibility travel together. One without the other
 * is a half-written attachment: a file whose audience was never stated,
 * or an audience with no file behind it. The DTO refuses both, because
 * the service must never have to guess which half the caller meant.
 */
describe('CreateRecordDto', () => {
  const uploadId = '88888888-8888-4888-8888-888888888888';

  const check = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(CreateRecordDto, input);
    return validate(dto, { whitelist: true, forbidUnknownValues: false });
  };

  const hasError = (
    errors: Awaited<ReturnType<typeof check>>,
    property: string,
  ) => errors.some((error) => error.property === property);

  it('accepts a record with no attachment at all', async () => {
    const errors = await check({ title: 'A finding' });

    expect(errors).toEqual([]);
  });

  it('accepts an upload and its visibility together', async () => {
    const errors = await check({
      title: 'A finding',
      uploadId,
      fileVisibility: RecordVisibility.PRIVATE,
    });

    expect(errors).toEqual([]);
  });

  it('refuses an upload with no visibility', async () => {
    // The file would have to be attached at some audience the caller
    // never named.
    const errors = await check({ title: 'A finding', uploadId });

    expect(hasError(errors, 'fileVisibility')).toBe(true);
  });

  it('refuses a visibility with no upload', async () => {
    // An audience for a file that was never named.
    const errors = await check({
      title: 'A finding',
      fileVisibility: RecordVisibility.PRIVATE,
    });

    expect(hasError(errors, 'uploadId')).toBe(true);
  });

  it('refuses an upload that is not a UUID', async () => {
    const errors = await check({
      title: 'A finding',
      uploadId: 'not-a-uuid',
      fileVisibility: RecordVisibility.PRIVATE,
    });

    expect(hasError(errors, 'uploadId')).toBe(true);
  });

  it('refuses a visibility that is not a level of the platform', async () => {
    // There is no level beyond the community, and `PUBLIC` was never one
    // of them.
    const errors = await check({
      title: 'A finding',
      uploadId,
      fileVisibility: 'PUBLIC',
    });

    expect(hasError(errors, 'fileVisibility')).toBe(true);
  });
});
