import { describe, expect, it } from 'vitest';
import { toRequestablePdf } from './requestable-file';

const pdfFile = {
  id: 'file-1',
  fileName: 'paper.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 42,
  myRequest: null,
};

describe('toRequestablePdf', () => {
  it('returns nothing when the work has no private file', () => {
    expect(toRequestablePdf(undefined)).toBeUndefined();
    expect(toRequestablePdf([])).toBeUndefined();
  });

  it('picks the PDF out of the private files', () => {
    const result = toRequestablePdf([
      { ...pdfFile, id: 'zip-1', mimeType: 'application/zip' },
      pdfFile,
    ]);
    expect(result).toEqual(pdfFile);
  });

  it('matches the PDF regardless of the mime type casing', () => {
    const result = toRequestablePdf([
      { ...pdfFile, mimeType: 'Application/PDF' },
    ]);
    expect(result?.id).toBe('file-1');
  });

  // The card tells a pending request from one that can be sent again.
  it('keeps the latest request of the reader', () => {
    const myRequest = { id: 'req-1', status: 'DECLINED' as const };
    const result = toRequestablePdf([{ ...pdfFile, myRequest }]);
    expect(result?.myRequest).toEqual(myRequest);
  });
});
