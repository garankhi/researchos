/**
 * The private full text of a work, when it has one the reader cannot
 * download.
 *
 * A file marked `PRIVATE` stays out of the reader's download list, so the
 * card cannot offer a download — but the reader has to learn that a full
 * text exists, and be pointed at the way to ask for it. The API reports
 * those files in `requestableFiles`, and this maps the one that is a PDF
 * into the shape the card reads.
 */
import type { RequestableFileDto } from '@/lib/api/models/requestableFileDto';
import type { OutputCardRequest } from '../components/output-card';

export function toRequestablePdf(
  files: RequestableFileDto[] | undefined,
): OutputCardRequest | undefined {
  const pdf = files?.find(
    (file) => file.mimeType.toLowerCase() === 'application/pdf',
  );
  if (!pdf) return undefined;
  const { id, fileName, mimeType, sizeBytes, myRequest } = pdf;
  return { id, fileName, mimeType, sizeBytes, myRequest };
}
