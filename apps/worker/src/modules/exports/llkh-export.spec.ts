import { describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import {
  classifyOutput,
  type PublicationEvidence,
} from './output-classifier.js';
import { renderWithFallback } from './llkh-export.handler.js';
import { renderLlkh, type LlkhData } from './llkh-template.js';

const article: PublicationEvidence = {
  type: 'ARTICLE',
  venue: 'Research journal',
  publisher: null,
  peerReviewed: false,
  doi: null,
  sources: [],
};

const data: LlkhData = {
  profile: [['Họ và tên', 'Nguyễn Văn An']],
  academic: [['Hướng nghiên cứu', 'Phần mềm']],
  education: [
    [
      'Thạc sĩ',
      'Chính quy',
      'Đại học FPT',
      'Phần mềm',
      '09/2022 – 06/2024',
      '2024',
    ],
  ],
  affiliations: [
    ['2024 – Hiện nay', 'Đại học FPT', 'Công nghệ', 'Giảng viên', 'Giảng dạy'],
  ],
  outputs: [
    {
      ...article,
      title: 'Tổng hợp phương pháp nhận diện cảm xúc từ dữ liệu đa phương thức',
      authors: 'Nguyễn Văn An, Trần Thị Bích',
      date: '2026-01',
      status: 'DRAFT',
      doi: '10.1234/example',
      url: null,
    },
  ],
};

async function loadWorkbook(input: LlkhData, formatted: boolean) {
  const bytes = await renderLlkh(input, 'xlsx', formatted);
  const workbook = new ExcelJS.Workbook();
  // ExcelJS expects an ArrayBuffer containing only this view's bytes.
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  return workbook;
}

describe('LLKH export', () => {
  it('keeps publication metadata readable and the DOI clickable in Excel', async () => {
    const workbook = await loadWorkbook(data, true);
    const sheet = workbook.getWorksheet('LLKH')!;
    const rows: ExcelJS.Row[] = [];
    sheet.eachRow((row) => {
      rows.push(row);
    });
    const title = rows.find((row) =>
      row.getCell(2).text.startsWith(data.outputs[0].title),
    )!;
    expect(title.getCell(2).font).toMatchObject({ name: 'Times New Roman' });
    expect(title.getCell(2).text).toContain('Trần Thị Bích');
    expect(title.getCell(2).alignment.wrapText).toBe(true);
    expect(title.getCell(5).hyperlink).toBe('https://doi.org/10.1234/example');
    const education = rows.find((row) => row.getCell(1).text === 'Thạc sĩ')!;
    expect(education.getCell(3).text).toBe('Đại học FPT');
    expect(education.getCell(6).text).toBe('2024');
    const affiliation = rows.find(
      (row) => row.getCell(1).text === '2024 – Hiện nay',
    )!;
    expect(affiliation.getCell(4).text).toBe('Giảng viên');
  });

  it.each([true, false])(
    'numbers works in display order (formatted: %s)',
    async (formatted) => {
      const journal = {
        ...data.outputs[0],
        sources: ['SCOPUS'],
        title: 'Bài tạp chí',
      };
      const conference = {
        ...data.outputs[0],
        type: 'CONFERENCE_PAPER',
        title: 'Bài hội nghị',
      };
      const workbook = await loadWorkbook(
        { ...data, outputs: [conference, journal] },
        formatted,
      );
      const titles: string[] = [];
      workbook.getWorksheet('LLKH')!.eachRow((row) => {
        const first = row.getCell(1).text;
        if (formatted && /^\d+$/.test(first)) {
          titles.push(`${first}. ${row.getCell(2).text.split('\n')[0]}`);
        } else if (!formatted && /^\d+\. /.test(first)) {
          titles.push(first);
        }
      });
      expect(titles).toEqual(
        formatted
          ? ['1. Bài tạp chí', '2. Bài hội nghị']
          : ['1. Bài hội nghị', '2. Bài tạp chí'],
      );
    },
  );

  it.each([
    [{ sources: ['SCOPUS'] }, 'indexed'],
    [{ sources: ['WOS'] }, 'indexed'],
    [{ doi: '10.1109/test' }, 'other'],
    [{ doi: '10.1109/test', peerReviewed: true }, 'international'],
    [
      {
        venue: 'Tạp chí Khoa học Việt Nam',
        peerReviewed: true,
        doi: '10.1234/test',
      },
      'domestic',
    ],
    [{ type: 'CONFERENCE_PAPER', sources: ['SCOPUS'] }, 'conference'],
    [{ venue: 'Symposium on research' }, 'conference'],
    [{ type: 'BOOK_CHAPTER' }, 'books'],
  ] satisfies [Partial<PublicationEvidence>, string][])(
    'classifies %j as %s',
    (input, group) => {
      expect(classifyOutput({ ...article, ...input })).toBe(group);
    },
  );

  it.each(['docx', 'xlsx'] as const)(
    'renders %s at both levels',
    async (format) => {
      expect((await renderWithFallback(data, format)).exportLevel).toBe(2);
      const render = vi
        .fn<typeof renderLlkh>()
        .mockRejectedValueOnce(new Error('Template failed'))
        .mockImplementationOnce(renderLlkh);
      const result = await renderWithFallback(data, format, render);
      expect(render).toHaveBeenNthCalledWith(2, data, format, false);
      expect(result.exportLevel).toBe(1);
      expect(Array.from(result.buffer.slice(0, 4))).toEqual([80, 75, 3, 4]);
    },
  );
});
