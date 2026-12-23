'use client';

import {
  toCardFigures,
  toOutputCardData,
  toRequestablePdf,
  type OutputCardData,
} from '@/features/outputs';
import type { OutputResponseDto } from '@/lib/api/models';

/**
 * The home feed maps the API's payload into the shared card's view
 * model.
 *
 * The card itself is the one the profile page and the group page use —
 * see `features/outputs/components/output-card.tsx`. The home feed adds
 * no work of its own; it only maps its payload into the same model.
 */
export function toHomeOutputCard(
  output: OutputResponseDto,
): OutputCardData | undefined {
  const revision = output.currentRevision;
  if (!revision) return undefined;

  // The generated types represent nullable scalars as objects in this API.
  // Read their actual JSON types at the boundary.
  const rawDoi: unknown = output.doi;

  return toOutputCardData({
    id: output.id,
    title: revision.title,
    outputType: revision.outputType,
    abstract: revision.abstract,
    venue: revision.venue,
    publisher: revision.publisher,
    releasedAt: revision.releasedAt,
    firstSharedAt: output.firstSharedAt,
    publicationYear: revision.publicationYear,
    doi: rawDoi,
    externalUrl: revision.externalUrl,
    sharingStatus: output.sharingStatus,
    audience: output.audience,
    authors: output.authors,
    topics: output.topics,
    figures: toCardFigures(output.figures),
    downloadablePdf: output.downloadablePdf,
    requestablePdf: toRequestablePdf(output.requestableFiles),
    group: output.group,
  });
}

/**
 * The example card shown to a signed-out reader.
 *
 * It carries figures and a download, so the reader sees what a shared
 * work looks like before they sign in. The counts are from the reference
 * design and do not represent activity on ResearchOS.
 */
const articleUrl = 'https://doi.org/10.3390/math13081270';
const articleFiles =
  'https://pub.mdpi-res.com/mathematics/mathematics-13-01270/article_deploy';

export const exampleHomeCard: OutputCardData = toOutputCardData({
  id: 'example-math13081270',
  title: 'Auto-Probabilistic Mining Method for Siamese Neural Network Training',
  outputType: 'ARTICLE',
  releasedAt: '2025-04-12',
  externalUrl: articleUrl,
  venue: 'Mathematics',
  publisher: 'MDPI',
  authors: ['Arseniy Mokin', 'Alexander Sheshkus', 'Vladimir L. Arlazarov'].map(
    (name, index) => ({
      id: name,
      authorNameString: name,
      authorOrder: index + 1,
    }),
  ),
  figures: Array.from({ length: 9 }, (_, index) => ({
    src: `${articleFiles}/html/images/mathematics-13-01270-g00${index + 1}.png`,
    number: index + 1,
  })),
  figureSourceUrl: articleUrl,
});

/**
 * The card data for a page of the feed, in the order the page listed it.
 */
export function toHomeOutputCards(
  outputs: OutputResponseDto[],
): OutputCardData[] {
  return outputs.flatMap((output) => {
    const card = toHomeOutputCard(output);
    return card ? [card] : [];
  });
}
