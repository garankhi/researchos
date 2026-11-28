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
    expect(result).toEqual({
      id: 'file-1',
      fileName: 'paper.pdf',
      isRequested: false,
    });
  });

  it('matches the PDF regardless of the mime type casing', () => {
    const result = toRequestablePdf([
      { ...pdfFile, mimeType: 'Application/PDF' },
    ]);
    expect(result?.id).toBe('file-1');
  });

  it('marks a file as requested when a request is pending', () => {
    const result = toRequestablePdf([
      { ...pdfFile, myRequest: { id: 'req-1', status: 'PENDING' } },
    ]);
    expect(result?.isRequested).toBe(true);
  });

  it('does not mark a file as requested when the request was declined', () => {
    const result = toRequestablePdf([
      { ...pdfFile, myRequest: { id: 'req-1', status: 'DECLINED' } },
    ]);
    expect(result?.isRequested).toBe(false);
  });
});
