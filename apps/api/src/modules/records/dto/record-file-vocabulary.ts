/**
 * The file vocabulary of a research record.
 *
 * A record attachment is EVIDENCE for a claim the researcher writes by
 * hand. It is not an Article PDF, and the platform does not treat it as
 * one:
 *
 * - An Article PDF is a work, and the outputs flow reads the title, the
 *   authors, the abstract and the publication date out of the file so the
 *   researcher does not have to type them. Nothing is read out of a
 *   record's attachment: there is nothing to auto-fill, and running a
 *   PDF pipeline over arbitrary research documents would be wrong.
 * - A record attachment is whatever document backs the claim — an
 *   experiment log, a dataset dump, an annotated transcript, the paper
 *   the finding was read out of. So the allowed set is a set of
 *   DOCUMENT types rather than the single PDF type the Article flow
 *   insists on.
 *
 * The set below is the one the platform already accepts for arbitrary
 * document uploads — the chat attachment list in `@researchos/chat`,
 * minus the image types (a picture is not evidence a finding is written
 * from) and minus the archive type (a zip is a bundle, not a document).
 * Reusing the platform's own list rather than inventing one keeps the
 * two arbitrary-file stores in step.
 */

/**
 * The document types a record may carry.
 *
 * PDF is the format the research papers come in; the text formats are the
 * ones a notebook, a script or a data dump are written in; the two Office
 * formats are what a lab report is usually written in.
 */
export const RECORD_FILE_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export type RecordFileMimeType = (typeof RECORD_FILE_MIME_TYPES)[number];

/**
 * The largest attachment a record may carry.
 *
 * The limit is the Article PDF limit (`MAX_ARTICLE_PDF_BYTES`), because
 * the limit is about how much a browser uploads in one request, not
 * about what the file contains — and every allowed type is held to the
 * same one. A record attachment is not an Article PDF, but it is the same
 * size of upload.
 */
export { MAX_ARTICLE_PDF_BYTES as MAX_RECORD_FILE_BYTES } from '@researchos/queue';

/**
 * Whether a value is one of the document types a record may carry.
 *
 * The check is case-insensitive: browsers and file managers disagree
 * about the casing of a MIME type, and `TEXT/PLAIN` names the same
 * format as `text/plain`.
 */
export function isRecordFileMimeType(
  mimeType: string,
): mimeType is RecordFileMimeType {
  return (RECORD_FILE_MIME_TYPES as readonly string[]).includes(
    mimeType.toLowerCase(),
  );
}
