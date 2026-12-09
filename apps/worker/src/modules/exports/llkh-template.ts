import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import { normalizeArticleDoi } from '@researchos/publication-metadata';
import type { LlkhFormat } from '@researchos/queue';
import {
  classifyOutput,
  publicationGroups,
  type PublicationEvidence,
} from './output-classifier.js';

type Publication = PublicationEvidence & {
  title: string;
  authors: string;
  date: string;
  status: string;
  url: string | null;
};

export type LlkhData = {
  profile: [string, string][];
  academic: [string, string][];
  education?: string[][];
  affiliations?: string[][];
  outputs: Publication[];
};

type Line = {
  text: string;
  kind: 'title' | 'section' | 'work' | 'body';
  link?: string;
  centered?: boolean;
};

type TableValue = string | { text: string; hyperlink: string };
type TableBlock = {
  headings: string[];
  widths: number[];
  rows: TableValue[][];
};
type Block = Line[] | TableBlock;

const font = 'Arial';
const appearances = {
  title: { size: 22, bold: true, color: '173653', fill: 'FFFFFF' },
  section: { size: 12, bold: true, color: '173653', fill: 'E4EEF7' },
  work: { size: 12, bold: true, color: '202B38', fill: 'F4F7FA' },
  body: { size: 11, bold: false, color: '202B38', fill: 'FFFFFF' },
};
const outputTypes: Record<string, string> = {
  ARTICLE: 'Bài báo',
  CONFERENCE_PAPER: 'Bài hội nghị',
  BOOK: 'Sách',
  BOOK_CHAPTER: 'Chương sách',
  PREPRINT: 'Bản thảo công bố trước',
};

function webUrl(value: string | null): string | undefined {
  if (!value) return undefined;
  const url = URL.parse(value);
  return url && (url.protocol === 'http:' || url.protocol === 'https:')
    ? url.href
    : undefined;
}

function publicationBlock(output: Publication, number: number): Line[] {
  const doi = normalizeArticleDoi(output.doi);
  const metadata = [
    output.date,
    outputTypes[output.type] ?? output.type,
    output.status === 'DRAFT' ? 'Bản nháp' : 'Đã chia sẻ',
  ].filter(Boolean);
  const lines: Line[] = [{ kind: 'work', text: `${number}. ${output.title}` }];
  const venue = output.venue || output.publisher;
  if (venue) lines.push({ kind: 'body', text: venue });
  lines.push({ kind: 'body', text: metadata.join('  |  ') });
  if (output.doi) {
    lines.push({
      kind: 'body',
      text: `DOI: ${output.doi}`,
      link: doi
        ? `https://doi.org/${encodeURIComponent(doi).replaceAll('%2F', '/')}`
        : undefined,
    });
  }
  if (output.url) {
    lines.push({
      kind: 'body',
      text: `Liên kết: ${output.url}`,
      link: webUrl(output.url),
    });
  }
  if (output.authors)
    lines.push({ kind: 'body', text: `Tác giả: ${output.authors}` });
  return lines;
}

function profileBlock(title: string, entries: [string, string][]): Line[] {
  return [
    { kind: 'section', text: title },
    ...entries
      .filter(([, value]) => value.trim())
      .map(([label, value]): Line => ({
        kind: 'body',
        text: `${label}: ${value}`,
      })),
  ];
}

function rawBlocks(data: LlkhData): Line[][] {
  const blocks: Line[][] = [
    [{ kind: 'title', text: 'Lý lịch khoa học' }],
    profileBlock('Thông tin cá nhân', data.profile),
  ];
  if (data.academic.some(([, value]) => value.trim())) {
    blocks.push(profileBlock('Công tác và nghiên cứu', data.academic));
  }

  blocks.push([{ kind: 'section', text: 'Công trình khoa học' }]);
  return [
    ...blocks,
    ...(data.outputs.length
      ? data.outputs.map((output, index) => publicationBlock(output, index + 1))
      : [[{ kind: 'body' as const, text: 'Chưa có công trình khoa học.' }]]),
  ];
}

function formattedBlocks(data: LlkhData): Block[] {
  const blocks: Block[] = [
    [
      {
        kind: 'work',
        text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
        centered: true,
      },
      { kind: 'work', text: 'Độc lập - Tự do - Hạnh phúc', centered: true },
    ],
    [{ kind: 'title', text: 'LÝ LỊCH KHOA HỌC', centered: true }],
    profileBlock('I. Lý lịch sơ lược', data.profile),
    [{ kind: 'section', text: 'II. Quá trình đào tạo' }],
    {
      headings: [
        'Bậc đào tạo',
        'Hệ',
        'Nơi đào tạo',
        'Ngành',
        'Thời gian',
        'Năm tốt nghiệp',
      ],
      widths: [13, 12, 23, 19, 16, 17],
      rows: data.education?.length
        ? data.education
        : [['', '', 'Chưa có dữ liệu', '', '', '']],
    },
    [{ kind: 'section', text: 'III. Quá trình công tác chuyên môn' }],
    {
      headings: [
        'Thời gian',
        'Đơn vị công tác',
        'Khoa / Bộ môn',
        'Chức vụ',
        'Công việc đảm nhiệm',
      ],
      widths: [18, 26, 15, 13, 28],
      rows: data.affiliations?.length
        ? data.affiliations
        : [['', 'Chưa có dữ liệu', '', '', '']],
    },
    profileBlock('IV. Quá trình nghiên cứu khoa học', data.academic),
  ];

  const groups = new Map<keyof typeof publicationGroups, Publication[]>();
  for (const output of data.outputs) {
    const group = classifyOutput(output);
    const publications = groups.get(group);
    if (publications) publications.push(output);
    else groups.set(group, [output]);
  }
  let nextNumber = 1;
  for (const group of Object.keys(
    publicationGroups,
  ) as (keyof typeof publicationGroups)[]) {
    const publications = groups.get(group);
    if (!publications?.length) continue;
    blocks.push([{ kind: 'section', text: publicationGroups[group] }], {
      headings: [
        'STT',
        'Tên công trình / Tác giả',
        'Năm',
        'Nơi công bố',
        'DOI',
        'Liên kết',
      ],
      widths: [7, 33, 10, 21, 17, 12],
      rows: publications.map((output, index) => {
        const doi = normalizeArticleDoi(output.doi);
        const url = webUrl(output.url);
        return [
          String(nextNumber + index),
          [
            output.title,
            output.authors,
            output.status === 'DRAFT' ? '(Bản nháp)' : '',
          ]
            .filter(Boolean)
            .join('\n'),
          output.date.slice(0, 4),
          output.venue || output.publisher || '',
          doi
            ? {
                text: output.doi ?? doi,
                hyperlink: `https://doi.org/${encodeURIComponent(doi).replaceAll('%2F', '/')}`,
              }
            : (output.doi ?? ''),
          url ? { text: 'Xem công trình', hyperlink: url } : '',
        ];
      }),
    });
    nextNumber += publications.length;
  }
  if (data.outputs.length === 0) {
    blocks.push([{ kind: 'body', text: 'Chưa có công trình khoa học.' }]);
  }
  blocks.push([
    { kind: 'body', text: '……, ngày …… tháng …… năm ……', centered: true },
    { kind: 'work', text: 'Người khai ký tên', centered: true },
  ]);
  return blocks;
}

function wordParagraph(
  line: Line,
  position: number,
  blockLength: number,
  typeface: string,
): Paragraph {
  const style = appearances[line.kind];
  const size = style.size * 2;
  const runs = line.text.split(/\r\n?|\n/).map(
    (text, index) =>
      new TextRun({
        text,
        break: index ? 1 : undefined,
        font: {
          ascii: typeface,
          hAnsi: typeface,
          eastAsia: typeface,
          cs: typeface,
        },
        size,
        sizeComplexScript: size,
        bold: style.bold,
        color: line.link
          ? '0B6086'
          : typeface === font
            ? style.color
            : '000000',
        underline: line.link ? {} : undefined,
      }),
  );
  return new Paragraph({
    children: line.link
      ? [new ExternalHyperlink({ link: line.link, children: runs })]
      : runs,
    alignment: line.centered ? AlignmentType.CENTER : undefined,
    shading: typeface === font ? { fill: style.fill } : undefined,
    keepNext: position < blockLength - 1 || line.kind === 'section',
    keepLines: line.kind !== 'body',
    spacing: {
      before: position === 0 ? 170 : 0,
      after: position === blockLength - 1 ? 90 : 45,
      line: 288,
    },
  });
}

function wordTable(block: TableBlock, typeface: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    margins: { top: 70, right: 90, bottom: 70, left: 90 },
    rows: [block.headings, ...block.rows].map(
      (row, index) =>
        new TableRow({
          tableHeader: index === 0,
          children: row.map(
            (value, column) =>
              new TableCell({
                width: {
                  size: block.widths[column],
                  type: WidthType.PERCENTAGE,
                },
                shading: index === 0 ? { fill: 'EEEEEE' } : undefined,
                children: [
                  wordParagraph(
                    {
                      kind: index === 0 ? 'work' : 'body',
                      text: typeof value === 'string' ? value : value.text,
                      link:
                        typeof value === 'string' ? undefined : value.hyperlink,
                    },
                    0,
                    1,
                    typeface,
                  ),
                ],
              }),
          ),
        }),
    ),
  });
}

export async function renderLlkh(
  data: LlkhData,
  format: LlkhFormat,
  formatted: boolean,
): Promise<Uint8Array> {
  const blocks: Block[] = formatted ? formattedBlocks(data) : rawBlocks(data);
  const typeface = formatted ? 'Times New Roman' : font;
  if (format === 'docx') {
    const document = new Document({
      styles: {
        default: {
          document: {
            run: { font: typeface, size: 22, language: { value: 'vi-VN' } },
          },
        },
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
            },
          },
          children: blocks.flatMap<Paragraph | Table>((block) =>
            Array.isArray(block)
              ? block.map((line, position) =>
                  wordParagraph(line, position, block.length, typeface),
                )
              : [wordTable(block, typeface)],
          ),
        },
      ],
    });
    return Packer.toBuffer(document);
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('LLKH', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  const columnWidths = formatted ? [14, 36, 25, 24, 21, 18] : [108];
  sheet.columns = columnWidths.map((width) => ({ width }));
  for (const [index, block] of blocks.entries()) {
    if (index) sheet.addRow([]).height = 8;
    if (!Array.isArray(block)) {
      for (const [rowIndex, values] of [
        block.headings,
        ...block.rows,
      ].entries()) {
        const row = sheet.addRow(values);
        const last = block.headings.length;
        if (last < columnWidths.length)
          sheet.mergeCells(row.number, last, row.number, columnWidths.length);
        let lines = 1;
        for (const [column, value] of values.entries()) {
          const cell = row.getCell(column + 1);
          const hyperlink = typeof value !== 'string';
          cell.font = {
            name: typeface,
            size: 11,
            bold: rowIndex === 0,
            underline: hyperlink,
            color: { argb: hyperlink ? 'FF0B6086' : 'FF000000' },
          };
          cell.alignment = { wrapText: true, vertical: 'middle' };
          const edge = { style: 'thin' as const, color: { argb: 'FFA0A0A0' } };
          cell.border = { top: edge, bottom: edge, left: edge, right: edge };
          if (rowIndex === 0)
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFEEEEEE' },
            };
          const width =
            column === last - 1
              ? columnWidths
                  .slice(column)
                  .reduce((sum, value) => sum + value, 0)
              : columnWidths[column];
          const wrapped = cell.text
            .split(/\r?\n/)
            .reduce(
              (count, text) =>
                count + Math.max(1, Math.ceil(text.length / (width - 2))),
              0,
            );
          lines = Math.max(lines, wrapped);
        }
        row.height = Math.min(409, lines * 16 + 6);
      }
      continue;
    }
    for (const line of block) {
      const style = appearances[line.kind];
      const row = sheet.addRow([
        line.link ? { text: line.text, hyperlink: line.link } : line.text,
      ]);
      if (formatted)
        sheet.mergeCells(row.number, 1, row.number, columnWidths.length);
      row.font = {
        name: typeface,
        size: style.size,
        bold: style.bold,
        color: {
          argb: `FF${line.link ? '0B6086' : formatted ? '000000' : style.color}`,
        },
        underline: Boolean(line.link),
      };
      row.alignment = {
        wrapText: true,
        vertical: 'middle',
        horizontal: line.centered ? 'center' : 'left',
        indent: line.centered ? 0 : 1,
      };
      row.getCell(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${formatted ? 'FFFFFF' : style.fill}` },
      };
      // Excel readers differ in whether they recalculate wrapped row heights on open.
      const lines = line.text
        .split(/\r?\n/)
        .reduce(
          (count, text) => count + Math.max(1, Math.ceil(text.length / 82)),
          0,
        );
      row.height = Math.min(409, lines * (style.size + 5) + 7);
    }
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
