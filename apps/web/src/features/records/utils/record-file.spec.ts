import { describe, expect, it } from 'vitest';
import {
  isValidRecordFile,
  MAX_RECORD_FILE_BYTES,
  recordFileMimeType,
  RECORD_FILE_TYPES,
} from './record-file';

function file(name: string, type: string, size = 1024): File {
  return new File(['x'.repeat(size)], name, { type });
}

describe('RECORD_FILE_TYPES', () => {
  it('lists the six document types the platform accepts', () => {
    expect(RECORD_FILE_TYPES.map((type) => type.mimeType)).toEqual([
      'application/pdf',
      'text/plain',
      'text/markdown',
      'text/csv',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);
  });

  it('accepts no image and no archive type', () => {
    for (const type of RECORD_FILE_TYPES) {
      expect(type.mimeType).not.toMatch(/^image\//);
      expect(type.mimeType).not.toMatch(/zip/);
    }
  });
});

describe('recordFileMimeType', () => {
  it('trusts a type the browser reports', () => {
    expect(recordFileMimeType(file('notes.pdf', 'application/pdf'))).toBe(
      'application/pdf',
    );
    expect(recordFileMimeType(file('data.csv', 'text/csv'))).toBe('text/csv');
  });

  it('derives the type from the extension when the browser reports none', () => {
    expect(recordFileMimeType(file('README.md', ''))).toBe('text/markdown');
    expect(recordFileMimeType(file('notes.txt', ''))).toBe('text/plain');
    expect(recordFileMimeType(file('lab.doc', ''))).toBe('application/msword');
    expect(recordFileMimeType(file('lab.docx', ''))).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
  });

  it('ignores the casing of the browser type', () => {
    expect(recordFileMimeType(file('notes.txt', 'TEXT/PLAIN'))).toBe(
      'text/plain',
    );
  });

  it('returns null for a type the platform does not accept', () => {
    expect(recordFileMimeType(file('photo.png', 'image/png'))).toBeNull();
    expect(
      recordFileMimeType(file('bundle.zip', 'application/zip')),
    ).toBeNull();
    expect(recordFileMimeType(file('mystery', ''))).toBeNull();
  });
});

describe('isValidRecordFile', () => {
  it('accepts an empty-free document of a known type', () => {
    expect(isValidRecordFile(file('notes.md', 'text/markdown'))).toBe(true);
  });

  it('refuses an empty file', () => {
    expect(isValidRecordFile(file('notes.md', 'text/markdown', 0))).toBe(false);
  });

  it('refuses a file over the size limit', () => {
    const huge = file('notes.md', 'text/markdown', 1);
    Object.defineProperty(huge, 'size', {
      value: MAX_RECORD_FILE_BYTES + 1,
    });
    expect(isValidRecordFile(huge)).toBe(false);
  });

  it('refuses a type the platform does not accept', () => {
    expect(isValidRecordFile(file('photo.png', 'image/png'))).toBe(false);
  });
});
