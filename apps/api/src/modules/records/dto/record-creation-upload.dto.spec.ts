import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateRecordUploadDto } from './record-creation-upload.dto.js';
import {
  MAX_RECORD_FILE_BYTES,
  RECORD_FILE_MIME_TYPES,
} from './record-file-vocabulary.js';

/**
 * The upload request of a record attachment.
 *
 * A record attachment is evidence, not an Article PDF, so the accepted
 * content types are a SET of document types rather than the single PDF
 * type the Article flow insists on. The set has to be enforced: a file
 * the platform cannot render must not reach the storage.
 *
 * The constraints are keyed by their decorator name, because that is the
 * name class-validator reports — the message is the code the wire
 * carries.
 */
describe('CreateRecordUploadDto', () => {
  const valid = {
    sha256: 'a'.repeat(64),
    fileName: 'experiment-log.csv',
    mimeType: 'text/csv',
    sizeBytes: 2048,
  };

  const check = async (input: Record<string, unknown>) => {
    const dto = plainToInstance(CreateRecordUploadDto, input);
    return validate(dto, { whitelist: true, forbidUnknownValues: false });
  };

  const hasError = (
    errors: Awaited<ReturnType<typeof check>>,
    property: string,
    constraint: string,
  ) =>
    errors.some(
      (error) =>
        error.property === property &&
        Object.values(error.constraints ?? {}).includes(constraint),
    );

  it('accepts every allowed document type', async () => {
    for (const mimeType of RECORD_FILE_MIME_TYPES) {
      const errors = await check({ ...valid, mimeType });

      expect(
        hasError(errors, 'mimeType', 'record_file_mime_type_invalid'),
        `the type '${mimeType}' should be allowed`,
      ).toBe(false);
    }
  });

  it('rejects a type that is not a document the platform accepts', async () => {
    const errors = await check({ ...valid, mimeType: 'application/zip' });

    expect(hasError(errors, 'mimeType', 'record_file_mime_type_invalid')).toBe(
      true,
    );
  });

  it('rejects a type that is not a type at all', async () => {
    const errors = await check({ ...valid, mimeType: 'not-a-mime-type' });

    expect(hasError(errors, 'mimeType', 'record_file_mime_type_invalid')).toBe(
      true,
    );
  });

  it('rejects a digest that is not a SHA-256 hex string', async () => {
    const errors = await check({ ...valid, sha256: 'nope' });

    expect(hasError(errors, 'sha256', 'record_file_sha256_invalid')).toBe(true);
  });

  it('rejects a size that is not a positive whole number of bytes', async () => {
    for (const sizeBytes of [0, -1, 1.5, MAX_RECORD_FILE_BYTES + 1]) {
      const errors = await check({ ...valid, sizeBytes });

      expect(
        hasError(errors, 'sizeBytes', 'record_file_size_invalid'),
        `the size '${sizeBytes}' should be rejected`,
      ).toBe(true);
    }
  });

  it('rejects a file name that carries a folder path', async () => {
    const errors = await check({ ...valid, fileName: '../evidence.pdf' });

    expect(hasError(errors, 'fileName', 'record_file_name_invalid')).toBe(true);
  });
});
