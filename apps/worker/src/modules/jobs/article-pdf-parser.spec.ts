import { describe, expect, it, vi } from 'vitest';
import { mergeGrobidMetadata } from './article-pdf-grobid.js';
import {
  readAbstract,
  readFrontMatter,
  readPdfLines,
} from './article-pdf-layout.js';
import {
  extractArticlePdfMetadata,
  inspectArticlePdf,
} from './article-pdf-parser.js';

function pdf(
  lines: Array<[size: number, y: number, text: string, x?: number]>,
  info = '',
  xmp = '',
): Uint8Array {
  const content = lines
    .map(
      ([size, y, text, x = 72]) =>
        `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`,
    )
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R' + (xmp ? ' /Metadata 7 0 R' : '') + ' >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< ${info} >>`,
  ];
  if (xmp) {
    objects.push(
      `<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n${xmp}\nendstream`,
    );
  }

  let document = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(document.length).padStart(10, '0') + ' 00000 n \n');
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const crossRef = document.length;
  document += `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Root 1 0 R /Info 6 0 R /Size ${offsets.length} >>\nstartxref\n${crossRef}\n%%EOF\n`;
  return new TextEncoder().encode(document);
}

function xmpMetadata(fields: string): string {
  return [
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '<rdf:Description xmlns:prism="http://prismstandard.org/namespaces/basic/2.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    fields,
    '</rdf:Description></rdf:RDF></x:xmpmeta>',
  ].join('');
}

describe('extractArticlePdfMetadata', () => {
  it('loads PDF.js standard font data for a PDF with an unembedded Helvetica font', async () => {
    const warning = vi.spyOn(console, 'warn');
    try {
      const { metadata } = await inspectArticlePdf(
        pdf([[12, 720, 'Abstract: Results of a water-quality study.']]),
        false,
      );
      expect(metadata.abstract).toBe('Results of a water-quality study.');
      expect(warning).not.toHaveBeenCalledWith(
        expect.stringMatching(/standardFontDataUrl|Unable to load font data/),
      );
    } finally {
      warning.mockRestore();
    }
  });

  it('identifies a wrapped heading and same-size marked byline below an article type', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [8, 765, 'JOURNAL OF HEALTH'],
          [18, 735, 'Research Article'],
          [14, 705, 'HOW VOLUNTEERING AFFECTS'],
          [14, 688, 'HEALTH IN MARRIED ADULTS:'],
          [14, 671, 'Results From a Longitudinal Study'],
          [7, 651, '1', 214],
          [14, 645, 'Mai Nguyen, Bao Tran,'],
          [7, 634, '2', 136],
          [14, 628, 'and An Le'],
          [9, 609, 'University of Hanoi'],
          [9, 584, 'Abstract: A study of older adults.'],
        ],
        '/Title (PROD8826) /Author (Comp10)',
      ),
    );
    expect(result).toEqual({
      title:
        'HOW VOLUNTEERING AFFECTS HEALTH IN MARRIED ADULTS: Results From a Longitudinal Study',
      authorNames: ['Mai Nguyen', 'Bao Tran', 'An Le'],
      abstract: 'A study of older adults.',
    });
  });

  it.each([true, false])(
    'validates the full byline across a grid of marked and unmarked rows (intact: %s)',
    async (intact) => {
      const result = await extractArticlePdfMetadata(
        pdf([
          [20, 765, 'Measuring River Flow'],
          [7, 728, '*', 134],
          [10, 724, 'Mai Nguyen', 80],
          [10, 724, 'Bao Tran', 220],
          [7, 700, '*', 350],
          [10, 696, 'An Le', 80],
          [10, 696, 'Sarah Hall', 300],
          [10, 668, intact ? 'Hannah Smith' : '?? Smith', 80],
          [10, 668, 'John Smith', 230],
          [9, 635, 'University of Hanoi'],
          [9, 610, 'Abstract: We measured changes in river flow.'],
        ]),
      );
      expect(result).toEqual({
        title: 'Measuring River Flow',
        ...(intact && {
          authorNames: [
            'Mai Nguyen',
            'Bao Tran',
            'An Le',
            'Sarah Hall',
            'Hannah Smith',
            'John Smith',
          ],
        }),
        abstract: 'We measured changes in river flow.',
      });
    },
  );

  it('omits unsupported PDF Info fields and preserves typed XMP creators', async () => {
    const lines: Parameters<typeof pdf>[0] = [
      [18, 740, 'Review Article'],
      [10, 685, 'Abstract: We studied river samples.'],
    ];
    const info = '/Title (PROD8826) /Author (Comp10)';
    const abstract = 'We studied river samples.';
    expect(await extractArticlePdfMetadata(pdf(lines, info))).toEqual({
      abstract,
    });
    expect(
      await extractArticlePdfMetadata(
        pdf(
          lines,
          info,
          xmpMetadata(
            '<dc:title>River quality across seasons</dc:title>' +
              '<dc:creator><rdf:Seq><rdf:li>Sting</rdf:li>' +
              '<rdf:li>University of Hanoi</rdf:li><rdf:li>Nguy&#7877;n Th&#7883; Mai</rdf:li>' +
              '</rdf:Seq></dc:creator>',
          ),
        ),
      ),
    ).toEqual({
      title: 'River quality across seasons',
      authorNames: ['Sting', 'University of Hanoi', 'Nguyễn Thị Mai'],
      abstract,
    });
  });

  it('keeps an article-type word when it wraps inside the full heading', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [12, 765, 'Editorial'],
          [20, 733, 'How to Write a Review'],
          [20, 710, 'Article'],
          [10, 685, 'Mai Nguyen, Bao Tran'],
          [9, 672, 'University of Hanoi'],
        ],
        '/Title (PROD8826)',
      ),
    );
    expect(result).toEqual({ title: 'How to Write a Review Article' });
  });

  it('excludes name-like affiliation groups between marked author rows', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 765, 'Measuring River Flow'],
        [7, 728, '*', 134],
        [10, 724, 'Mai Nguyen', 80],
        [10, 724, 'Bao Tran', 220],
        [10, 713, 'Acme Research', 80],
        [10, 713, 'River Science', 220],
        [10, 702, 'mai@example.org', 80],
        [7, 690, '*', 340],
        [10, 686, 'An Le', 80],
        [10, 686, 'Sarah Hall', 300],
        [9, 622, 'Abstract: We measured changes in river flow.'],
      ]),
    );
    expect(result).toEqual({
      title: 'Measuring River Flow',
      authorNames: ['Mai Nguyen', 'Bao Tran', 'An Le', 'Sarah Hall'],
      abstract: 'We measured changes in river flow.',
    });
  });

  it('omits a prefix when a later author row follows an unclassified address', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 765, 'Measuring River Flow'],
        [12, 734, 'Mai Nguyen'],
        [10, 723, 'mai@example.org', 290],
        [10, 710, '123 Main Street'],
        [12, 681, 'Bao Tran'],
        [12, 681, 'bao@example.org', 290],
        [9, 638, 'Abstract: We measured changes in river flow.'],
      ]),
    );
    expect(result).toEqual({
      title: 'Measuring River Flow',
      abstract: 'We measured changes in river flow.',
    });
  });
  it('uses the earliest official date from a first-page bibliography and an anchored publication footer', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [12, 750, 'Published in print: September 2025'],
        [14, 650, '1. Introduction'],
        [10, 630, 'Available online 7 April 2025'],
        [9, 100, 'https://doi.org/10.1234/river-study'],
        [9, 87, 'Received 31 March 2025; Accepted 10 April 2025'],
        [9, 74, 'Available online 5 May 2025'],
      ]),
    );
    expect(result).toEqual({
      doi: '10.1234/river-study',
      publicationDate: '2025-05-05',
    });
  });

  it.each([
    ['Received 2 May 2025; Accepted 5 May 2025', undefined],
    [
      'Received 12 December 2024, accepted 26 December 2024, date of publication 14 January 2025, date of current version 29 January 2025.',
      '2025-01-14',
    ],
    [
      'Revised 8 January 2025 Accepted 14 January 2025 Published January 22, 2025',
      '2025-01-22',
    ],
    [
      'Accepted January 22, 2025; Date of current version 14 April 2025',
      undefined,
    ],
    ['Published online 2025-05', '2025-05'],
    ['First published: 30 February 2025', undefined],
    ['Published online: 05/06/2025', undefined],
    ['Published in print: 2025', '2025'],
    ['Published online: 2025; Published in print: 5 September 2025', '2025'],
    ['Published in print: 2025-09; Published: 12 May 2025', '2025-05-12'],
    ['Available online: 2025-05; Published online: 5 May 2025', '2025-05-05'],
    ['Published: 1999; Published: 2002', undefined],
  ])(
    'classifies and preserves the precision of %s',
    async (label, expected) => {
      expect(
        (await extractArticlePdfMetadata(pdf([[12, 700, label]])))
          .publicationDate,
      ).toBe(expected);
    },
  );

  it('prefers the paper title, ordered byline and column abstract over conflicting embedded fields', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [21, 750, 'Title: Calibration of rainfall sensors'],
          [12, 726, 'Authors: Mai Nguyen and Bao Tran'],
          [10, 695, 'A R T I C L E  I N F O', 40],
          [10, 695, 'A B S T R A C T', 220],
          [9, 672, 'Keywords: Sensors', 40],
          [10, 672, 'We calibrated rainfall sensors across two sites.', 220],
          [9, 659, 'Publication notes', 40],
          [10, 659, 'The readings agreed after calibration.', 220],
          [13, 630, '1. Introduction'],
        ],
        '/Title (Journal of Measurement) /Author (Bao Tran; Mai Nguyen)',
        xmpMetadata(
          '<dc:description>Abstract: This describes a different article.</dc:description>',
        ),
      ),
    );
    expect(result).toEqual({
      title: 'Calibration of rainfall sensors',
      authorNames: ['Mai Nguyen', 'Bao Tran'],
      abstract:
        'We calibrated rainfall sensors across two sites. The readings agreed after calibration.',
    });
  });

  it('prefers a DOI aligned with the paper citation over a stale embedded identifier', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [12, 730, 'DOI: 10.1234/river-study'],
          [14, 670, '1. Introduction'],
        ],
        '',
        xmpMetadata('<prism:doi>10.1234/previous-figure</prism:doi>'),
      ),
    );
    expect(result.doi).toBe('10.1234/river-study');
  });

  it('keeps the full visible title and rejects a conflicting middle name', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [18, 730, 'Title: Rainfall in the Mekong Basin'],
          [12, 700, 'Authors: Mai Anh Nguyen and Bao Tran'],
        ],
        '/Title (Rainfall) /Author (Mai Bich Nguyen; Bao Tran)',
      ),
    );
    expect(result).toMatchObject({
      title: 'Rainfall in the Mekong Basin',
      authorNames: ['Mai Anh Nguyen', 'Bao Tran'],
    });
  });

  it('reads wrapped names below the article heading independently of an editorial sidebar', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [20, 748, 'Distribution of river sediments', 155],
          [12, 715, 'Mai Nguyen, Bao Tran,', 155],
          [12, 699, 'An Le', 155],
          [10, 680, 'Institute of River Studies', 155],
          [8, 715, 'Academic Editor:', 36],
          [8, 700, 'Jan Nowak', 36],
          [11, 650, 'Abstract: We sampled the river in spring.', 155],
          [11, 632, 'Keywords: sediments', 155],
        ],
        '/Title (Journal of River Studies) /Author (Mai Nguyen)',
      ),
    );
    expect(result).toMatchObject({
      title: 'Distribution of river sediments',
      authorNames: ['Mai Nguyen', 'Bao Tran', 'An Le'],
    });
  });

  it('uses the main title and byline when a translated summary sidebar lists a shorter version', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [18, 744, 'Seasonal variation in river clarity'],
        [12, 720, 'Mai Nguyen, Bao Tran and An Le'],
        [11, 666, 'Abstract: River clarity varied across the sites.', 233],
        [9, 650, 'Title: Variaciones', 36],
        [9, 637, 'Author: Mai Nguyen, Bao', 36],
        [11, 628, 'Keywords: clarity', 233],
        [13, 574, '1. Introduction'],
      ]),
    );
    expect(result).toMatchObject({
      title: 'Seasonal variation in river clarity',
      authorNames: ['Mai Nguyen', 'Bao Tran', 'An Le'],
    });
  });

  it('joins split glyphs in headings and keeps only one language of the abstract', () => {
    const lines = readPdfLines(
      [
        { text: 'R', x: 52, y: 130, width: 7, height: 12 },
        { text: 'ÉSUMÉ', x: 59, y: 130, width: 40, height: 12 },
        {
          text: 'Les résultats sont cohérents.',
          x: 52,
          y: 146,
          width: 164,
          height: 11,
        },
        { text: 'ABSTRACT', x: 52, y: 171, width: 52, height: 12 },
        {
          text: 'The results are consistent.',
          x: 52,
          y: 188,
          width: 132,
          height: 11,
        },
        { text: 'KEYWORDS: results', x: 52, y: 211, width: 130, height: 11 },
        { text: 'Nguyễ', x: 238, y: 86, width: 39, height: 12 },
        { text: 'n Thị Mai', x: 277, y: 86, width: 49, height: 12 },
      ],
      612,
    );
    expect(lines.find(({ y }) => y === 86)?.text).toBe('Nguyễn Thị Mai');
    expect(readAbstract([lines])).toBe('Les résultats sont cohérents.');
  });

  it('uses superscript positions to separate closely spaced authors', () => {
    const lines = readPdfLines(
      [
        {
          text: 'Seasonal variation in river clarity',
          x: 72,
          y: 52,
          width: 320,
          height: 20,
        },
        { text: 'Mai Nguyen', x: 72, y: 80, width: 64, height: 12 },
        { text: '1', x: 136, y: 76, width: 4, height: 7 },
        { text: 'Bao Tran', x: 143, y: 80, width: 49, height: 12 },
        { text: '2', x: 192, y: 76, width: 4, height: 7 },
        {
          text: 'River Research Institute',
          x: 72,
          y: 98,
          width: 110,
          height: 10,
        },
        { text: 'Abstract', x: 72, y: 127, width: 52, height: 12 },
      ],
      612,
    );
    expect(readFrontMatter(lines).authorNames).toEqual([
      'Mai Nguyen',
      'Bao Tran',
    ]);
  });

  it('leaves the date and DOI empty when a cited work appears in the references footer', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [14, 300, 'References'],
        [9, 100, 'https://doi.org/10.1234/cited-work'],
        [9, 87, 'Accepted 10 April 2025'],
        [9, 74, 'Available online 5 May 2025'],
      ]),
    );
    expect(result).toEqual({});
  });
  it.each([false, true])(
    'uses a grounded multi-paragraph abstract and skips prose after Introduction (%s)',
    async (withIntroduction) => {
      const first = [
        'This abstract explains the context of the river analysis and the main',
        'purpose of the work before presenting the most important measures and',
        'observations from each monitoring station during the first portion of',
        'the study and the corresponding findings from the spring season.',
      ];
      const second = [
        'The second paragraph presents the results in the main watershed and',
        'describes how the investigators used repeated observations near four',
        'monitoring stations across the entire valley to estimate changes in',
        'the water supply and compare their results over the previous years.',
      ];
      const lines = (paragraph: string[], y: number) =>
        paragraph.map((line, index): [number, number, string, number] => [
          10,
          y - index * 12,
          line,
          85,
        ]);
      const { metadata, evidence } = await inspectArticlePdf(
        pdf([
          [18, 703, 'Predicting River Floods', 205],
          [6, 671, '1', 346],
          [10, 666, 'Mai Nguyen', 268],
          [10, 654, 'River Analytics, Inc., 5 Mill Road', 220],
          [10, 626, 'Bao Tran', 270],
          [10, 614, 'University of Hanoi', 240],
          ...(withIntroduction
            ? [[12, 578, '1. Introduction', 85] as const]
            : lines(first, 578)
          ).map(([size, y, text, x]): [number, number, string, number] => [
            size,
            y,
            text,
            x,
          ]),
          ...lines(second, 510),
          [12, 442, withIntroduction ? '2. Nomenclature' : 'Nomenclature', 230],
        ]),
        true,
      );
      if (!evidence) throw new Error('Missing first-page evidence');
      const paragraphs = withIntroduction
        ? ''
        : [first, second]
            .map((part) => '<p>' + part.join(' ') + '</p>')
            .join('');
      const xml =
        '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><profileDesc>' +
        '<abstract>' +
        paragraphs +
        '</abstract></profileDesc></teiHeader></TEI>';
      expect(mergeGrobidMetadata(metadata, evidence, xml).abstract).toBe(
        withIntroduction ? undefined : [...first, ...second].join(' '),
      );
    },
  );
  it('finds an unlabeled title and byline and ends a multi-paragraph abstract at a numbered heading', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [28, 750, 'Journal of Environmental Sciences'],
        [20, 699, 'Water quality'],
        [20, 675, 'in the Mekong'],
        [12, 650, 'Mai Nguyen, Bao Tran'],
        [11, 630, 'Environmental Research Institute'],
        [11, 610, 'Abstract: A study of river samples.'],
        [11, 590, 'The introduction to the data is brief.'],
        [13, 573, '1. Introduction'],
        [11, 556, 'This is the main body.'],
      ]),
    );
    expect(result).toEqual({
      title: 'Water quality in the Mekong',
      authorNames: ['Mai Nguyen', 'Bao Tran'],
      abstract:
        'A study of river samples. The introduction to the data is brief.',
    });
  });

  it('preserves ordered XMP creators including a family-name comma', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [],
        '/Author (Unclear, Value)',
        xmpMetadata(
          '<dc:creator><rdf:Seq><rdf:li>Nguyen, Mai</rdf:li><rdf:li>Bao Tran</rdf:li></rdf:Seq></dc:creator>',
        ),
      ),
    );
    expect(result.authorNames).toEqual(['Nguyen, Mai', 'Bao Tran']);
  });

  it('replaces a template title and drops a conflicting author when the headingless byline is incomplete', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [18, 703, 'Predicting River Floods', 205],
          [6, 671, '1', 346],
          [10, 666, 'Mai Nguyen', 268],
          [10, 654, 'River Analytics, Inc., 5 Mill Road', 220],
          [10, 626, 'Bao Tran', 270],
          [10, 614, 'University of Hanoi', 240],
          [10, 578, 'We present a model for seasonal flooding.'],
          [12, 540, 'Nomenclature'],
        ],
        '/Title (Conference Paper Template) /Author (Template Editor)',
        xmpMetadata('<dc:title>Conference Paper Template</dc:title>'),
      ),
    );

    expect(result).toEqual({ title: 'Predicting River Floods' });
  });

  it('uses the visible title and byline when embedded fields conflict despite a shared surname', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [20, 700, 'Water quality in the Mekong'],
          [12, 675, 'Mai Nguyen, Bao Tran'],
          [11, 630, 'Abstract: A study of river samples.'],
        ],
        '/Title (Conference Paper Template) /Author (Hoa Nguyen)',
      ),
    );

    expect(result).toEqual({
      title: 'Water quality in the Mekong',
      authorNames: ['Mai Nguyen', 'Bao Tran'],
      abstract: 'A study of river samples.',
    });
  });

  it('preserves valid embedded metadata that agrees with the visible title and byline', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [20, 700, 'Water quality'],
          [20, 675, 'A Mekong study'],
          [12, 650, 'Mai Nguyen, Bao Tran'],
          [11, 610, 'Abstract: A study of river samples.'],
        ],
        '',
        xmpMetadata(
          '<dc:title>Water quality: A Mekong study</dc:title>' +
            '<dc:creator><rdf:Seq><rdf:li>Nguyen, Mai</rdf:li><rdf:li>B. Tran</rdf:li></rdf:Seq></dc:creator>',
        ),
      ),
    );

    expect(result).toEqual({
      title: 'Water quality: A Mekong study',
      authorNames: ['Nguyen, Mai', 'B. Tran'],
      abstract: 'A study of river samples.',
    });
  });

  it.each([0, 6])(
    'keeps an abstract in its column when the facing baselines differ by %ipt',
    async (offset) => {
      const result = await extractArticlePdfMetadata(
        pdf([
          [20, 746, 'Seasonal oxygen in the Mekong'],
          [12, 720, 'Mai Nguyen'],
          [11, 686, 'Abstract: We measured river oxygen.'],
          [11, 670, 'Oxygen rose in summer.'],
          [11, 654, 'Samples came from three sites.'],
          [11, 638, 'High flow affected all three.'],
          [11, 622, 'The pattern persisted until autumn.'],
          [14, 686 - offset, '1. Introduction', 330],
          [11, 670 - offset, 'This is the main body.', 330],
          [11, 654 - offset, 'Historical analysis follows.', 330],
        ]),
      );
      expect(result).toEqual({
        title: 'Seasonal oxygen in the Mekong',
        authorNames: ['Mai Nguyen'],
        abstract:
          'We measured river oxygen. Oxygen rose in summer. Samples came from three sites. High flow affected all three. The pattern persisted until autumn.',
      });
    },
  );

  it('keeps structured abstract subsections before Keywords', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [13, 705, 'Abstract'],
        [11, 691, 'Background:'],
        [11, 677, 'The river changes with the seasons.'],
        [13, 663, 'Methods'],
        [11, 649, 'We measured dissolved oxygen.'],
        [11, 635, 'Results: Oxygen rose in summer.'],
        [11, 621, 'Keywords: water'],
        [13, 607, '1. Introduction'],
      ]),
    );
    expect(result.abstract).toBe(
      'Background: The river changes with the seasons. Methods We measured dissolved oxygen. Results: Oxygen rose in summer.',
    );
  });

  it('keeps a multi-paragraph abstract beside editor notes and checks the entire embedded Subject', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [20, 748, 'Distribution of river sediments', 155],
          [12, 717, 'Mai Nguyen and Bao Tran', 155],
          [11, 675, 'Abstract', 155],
          [11, 651, 'We sampled the river in spring.', 155],
          [8, 651, 'Academic Editor: Jan Nowak', 36],
          [11, 623, 'The samples were collected by both teams.', 155],
          [8, 623, 'Received: 2024-10-01', 36],
          [11, 610, 'The upstream station had clearer water.', 155],
          [11, 587, 'Keywords: sediments', 155],
        ],
        '/Subject (We sampled the river in spring. All records were missing. The upstream station had clearer water.)',
      ),
    );
    expect(result.abstract).toBe(
      'We sampled the river in spring. The samples were collected by both teams. The upstream station had clearer water.',
    );
  });

  it.each([750, 724])(
    'leaves the title empty when only the masthead at y=%i is prominent',
    async (y) => {
      const result = await extractArticlePdfMetadata(
        pdf([
          [25, y, 'Journal of River Ecology'],
          [12, 694, 'Seasonal Oxygen Study'],
          [12, 676, 'Mai Nguyen'],
          [11, 654, 'Abstract: A study of river samples.'],
        ]),
      );
      expect(result).toEqual({ abstract: 'A study of river samples.' });
    },
  );

  it('does not use an affiliation as a byline', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [20, 712, 'Seasonal oxygen in the Mekong'],
          [12, 684, 'Faculty of Engineering, University of Hanoi'],
          [11, 654, 'Abstract: A study of river samples.'],
        ],
        '/Author (Mai Nguyen, Bao Tran)',
      ),
    );
    expect(result.authorNames).toBeUndefined();
  });

  it.each([
    ['Authors: Mai Nguyen and Bao Tran', ['Mai Nguyen', 'Bao Tran']],
    ['Authors: Mai Nguyen, Bao Tran', ['Mai Nguyen', 'Bao Tran']],
    ['Author: Nguyen, Mai', ['Nguyen, Mai']],
    ['Author: University of Hanoi', ['University of Hanoi']],
    [
      'Author: Research and Development Institute',
      ['Research and Development Institute'],
    ],
  ])('uses the role specified by %s', async (line, names) => {
    const result = await extractArticlePdfMetadata(pdf([[11, 684, line]]));
    expect(result.authorNames).toEqual(names);
  });

  it('skips an ambiguous Author string and still returns the title', async () => {
    expect(
      await extractArticlePdfMetadata(
        pdf(
          [
            [20, 700, 'Water quality in the Mekong'],
            [12, 675, 'Nguyen, Mai'],
            [11, 610, 'Abstract: A study of river samples.'],
          ],
          '/Author (Mai Nguyen, Bao Tran)',
        ),
      ),
    ).toEqual({
      title: 'Water quality in the Mekong',
      abstract: 'A study of river samples.',
    });
  });

  it.each([
    ['https://doi.org/10.1234/study%28a%29', '10.1234/study(a)'],
    ['10.1234/study%28a%29', '10.1234/study%28a%29'],
    ['https://doi.org/10.1234/study%2528', '10.1234/study%28'],
    ['https://doi.org/10.1234/study%xy', undefined],
  ])(
    'normalizes DOI %s at the same boundary as Article creation',
    async (source, expected) => {
      const result = await extractArticlePdfMetadata(
        pdf([[11, 650, 'DOI: ' + source]]),
      );
      expect(result.doi).toBe(expected);
    },
  );

  it('reads the article DOI from a wrapped citation beside the abstract', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 740, 'Seasonal oxygen in the Mekong', 200],
        [11, 680, 'Abstract: We measured river oxygen.', 200],
        [9, 660, 'Citation: Nguyen M. 2025. Seasonal oxygen', 36],
        [11, 655, 'Oxygen rose during the summer.', 200],
        [9, 647, 'in the Mekong. River Studies 3.', 36],
        [9, 634, 'https://doi.org/10.1234/', 36],
        [9, 621, 'study', 36],
        [9, 606, 'Editor: Bao Tran', 36],
        [9, 550, 'Fig 1. Oxygen measurements by site.', 200],
        [9, 538, 'doi:10.1234/study.g001', 200],
      ]),
    );
    expect(result.doi).toBe('10.1234/study');
  });

  it('ignores a bibliography block that identifies a different article', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [19, 740, 'Seasonal oxygen in the Mekong'],
        [12, 710, 'Mai Nguyen'],
        [11, 680, 'Abstract: We sampled the river in spring.'],
        [11, 666, 'Citation: Bao Tran. Rainfall in the highlands.'],
        [11, 652, 'DOI: 10.1234/rain'],
        [13, 620, '1. Introduction'],
      ]),
    );
    expect(result.doi).toBeUndefined();
  });

  it('associates the running journal DOI and the publication date with the article', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 746, 'Seasonal oxygen in the Mekong', 150],
        [12, 722, 'Mai Nguyen', 150],
        [12, 680, 'Abstract: We measured river oxygen.', 150],
        [12, 540, '1. Introduction', 150],
        [8, 103, 'Received: 8 June 2025', 36],
        [8, 90, 'Accepted: 11 June 2025', 36],
        [8, 77, 'Published: 14 June 2025', 36],
        [8, 32, 'River Studies 2025, 12, 25', 36],
        [8, 32, 'https://doi.org/10.1234/river-study', 405],
      ]),
    );
    expect(result).toMatchObject({
      doi: '10.1234/river-study',
      publicationDate: '2025-06-14',
    });
  });

  it.each([
    ['Figure 1. River locations', 'https://doi.org/10.1234/other-work'],
    ['Table 1: Measurements', 'https://doi.org/10.1234/other-work'],
    ['2. References', 'https://doi.org/10.1234/other-work'],
    ['Figure 2. Survey sites', 'Citation: DOI: 10.1234/other-work'],
    ['Supplementary Figure S1. Survey sites', 'DOI: 10.1234/other-work'],
    ['S1 Fig. Survey sites', 'DOI: 10.1234/other-work'],
  ])('omits a DOI from %s (%s)', async (heading, source) => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 740, 'Seasonal oxygen in the Mekong'],
        [12, 640, heading],
        [11, 624, 'Some additional information.'],
        [11, 612, source],
      ]),
    );
    expect(result.doi).toBeUndefined();
  });

  it('recognizes a labeled article DOI after the abstract and keywords', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [20, 740, 'Seasonal oxygen in the Mekong'],
        [11, 690, 'Abstract: We measured river oxygen.'],
        [11, 670, 'Keywords: water'],
        [11, 650, 'DOI: https://doi.org/10.1234/water.2024%28supplement%29'],
        [13, 620, '1. Introduction'],
      ]),
    );
    expect(result.doi).toBe('10.1234/water.2024(supplement)');
  });

  it('leaves conflicting document DOI candidates empty', async () => {
    const result = await extractArticlePdfMetadata(
      pdf([
        [11, 720, 'DOI: 10.1234/study-one'],
        [11, 700, 'DOI: 10.1234/study-two'],
      ]),
    );
    expect(result.doi).toBeUndefined();
  });

  it('preserves a valid embedded article DOI in the presence of a caption DOI', async () => {
    const result = await extractArticlePdfMetadata(
      pdf(
        [
          [12, 640, 'Figure 1. River locations'],
          [11, 620, 'DOI: 10.1234/fig-001'],
        ],
        '',
        xmpMetadata('<prism:doi>10.1234/study</prism:doi>'),
      ),
    );
    expect(result.doi).toBe('10.1234/study');
  });

  it.each([
    ['2024-05-17T23:30:00-05:00', '2024-05-17'],
    ['2024-05', '2024-05'],
    ['2024', '2024'],
    ['2024-02-29T09:00:00Z', '2024-02-29'],
    ['2023-02-29T09:00:00Z', undefined],
    ['2024-02-30', undefined],
  ])(
    'preserves source date precision and calendar day for %s',
    async (source, expected) => {
      const result = await extractArticlePdfMetadata(
        pdf(
          [],
          '',
          xmpMetadata(
            '<prism:publicationDate>' + source + '</prism:publicationDate>',
          ),
        ),
      );
      expect(result.publicationDate).toBe(expected);
    },
  );
});
