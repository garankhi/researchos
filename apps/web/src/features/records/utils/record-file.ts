import type { CreateRecordUploadDtoMimeType } from '@/lib/api/models/createRecordUploadDtoMimeType';

/**
 * The document types a research record may carry.
 *
 * A record attachment is EVIDENCE for a claim the researcher writes by
 * hand, so the platform reads nothing out of it: there is no title to
 * recover, no author list, no abstract. The allowed set is therefore a
 * set of DOCUMENT types rather than the single PDF type the Article
 * flow insists on.
 *
 * The list mirrors the backend's `RECORD_FILE_MIME_TYPES`
 * (`apps/api/src/modules/records/dto/record-file-vocabulary.ts`): PDF,
 * plain text, Markdown, CSV and the two Microsoft Word formats.
 */

/**
 * The document types a record may carry, with the file extensions that
 * name them.
 *
 * The extension is what the browser's file picker filters on, and it is
 * what the validation accepts, because a browser reports the type of a
 * `.md` file as an empty string on some platforms.
 */
export const RECORD_FILE_TYPES: readonly {
  mimeType: CreateRecordUploadDtoMimeType;
  extensions: readonly string[];
}[] = [
  {
    mimeType: 'application/pdf',
    extensions: ['.pdf'],
  },
  {
    mimeType: 'text/plain',
    extensions: ['.txt'],
  },
  {
    mimeType: 'text/markdown',
    extensions: ['.md', '.markdown'],
  },
  {
    mimeType: 'text/csv',
    extensions: ['.csv'],
  },
  {
    mimeType: 'application/msword',
    extensions: ['.doc'],
  },
  {
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extensions: ['.docx'],
  },
];

/**
 * The largest attachment a record may carry, in bytes.
 *
 * The limit is the Article PDF limit, because the limit is about how
 * much a browser uploads in one request, not about what the file
 * contains.
 */
export const MAX_RECORD_FILE_BYTES = 50 * 1024 * 1024;

/**
 * The `accept` attribute of the file input.
 *
 * It lists the MIME types and the extensions, so the picker offers the
 * document formats on every platform.
 */
export const RECORD_FILE_ACCEPT = RECORD_FILE_TYPES.flatMap((type) => [
  type.mimeType,
  ...type.extensions,
]).join(',');

/**
 * The MIME type the API should be told about a file.
 *
 * The file's own type is used when the browser reports one the platform
 * accepts. Otherwise the type is derived from the extension — a `.md`
 * file is Markdown even on a platform that reports an empty string.
 */
export function recordFileMimeType(
  file: File,
): CreateRecordUploadDtoMimeType | null {
  const declared = file.type.trim().toLowerCase();

  const known = RECORD_FILE_TYPES.find((type) => type.mimeType === declared);
  if (known) return known.mimeType;

  const name = file.name.toLowerCase();

  const byExtension = RECORD_FILE_TYPES.find((type) =>
    type.extensions.some((extension) => name.endsWith(extension)),
  );
  if (byExtension) return byExtension.mimeType;

  return null;
}

/**
 * Whether a file is one the platform accepts as a record attachment.
 *
 * A file with no recognised type is refused before it reaches the API:
 * the browser's own type is unreliable, so the extension decides.
 */
export function isValidRecordFile(file: File): boolean {
  if (file.size <= 0 || file.size > MAX_RECORD_FILE_BYTES) return false;

  return recordFileMimeType(file) !== null;
}
