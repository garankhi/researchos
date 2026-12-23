'use client';

import { useTranslations } from 'next-intl';
import { useOutputsControllerFindOne } from '@/lib/api';
import { ErrorState } from '@/components/ui/feedback';
import { toRequestablePdf } from '../utils/requestable-file';
import type { LinkedWork } from '../utils/output-linked-works';
import { toCardFigures } from '../utils/output-figure';
import { OutputCard, toOutputCardData } from './output-card';
import { OutputLinkedWorkCardSkeleton } from './output-skeletons';

/**
 * One linked work, drawn as the shared work card.
 *
 * The card itself is the one the profile page and the group page use —
 * see `features/outputs/components/output-card.tsx`. It needs the whole
 * work: its type, its date and venue, its byline and its topics. The
 * link row only carries a title and a DOI, so the work is read from the
 * detail endpoint.
 */
export function OutputLinkedWorkCard({
  work,
  showBottomBorder = true,
  flush = false,
  headerSlot,
}: {
  work: LinkedWork;
  /** Whether the card draws the rule that separates it from the next one. */
  showBottomBorder?: boolean;
  /**
   * Drops the card's own horizontal padding, for use inside a panel that
   * already provides it.
   */
  flush?: boolean;
  /** Rendered at the top-right of the card, next to the badges. */
  headerSlot?: React.ReactNode;
}) {
  const t = useTranslations('outputs');
  const query = useOutputsControllerFindOne(work.outputId, {
    query: { refetchOnMount: 'always' },
  });

  if (query.isPending) {
    return <OutputLinkedWorkCardSkeleton />;
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        title={t('detail.linkedOutputsLoadError')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const output = query.data;
  const revision = output.currentRevision;

  return (
    <OutputCard
      data={toOutputCardData({
        id: output.id,
        // The link row carries a title of its own, so a work without a
        // released revision is still recognisable.
        title:
          revision?.title ?? work.title ?? t('detail.linkedOutputsUntitled'),
        outputType: revision?.outputType ?? 'ARTICLE',
        abstract: revision?.abstract,
        venue: revision?.venue,
        publisher: revision?.publisher,
        releasedAt: revision?.releasedAt,
        firstSharedAt: output.firstSharedAt,
        publicationYear: revision?.publicationYear,
        doi: output.doi ?? work.doi,
        externalUrl: revision?.externalUrl,
        sharingStatus: output.sharingStatus,
        audience: output.audience,
        authors: output.authors,
        topics: output.topics,
        figures: toCardFigures(output.figures),
        downloadablePdf: output.downloadablePdf,
        requestablePdf: toRequestablePdf(output.requestableFiles),
        group: output.group,
      })}
      flush={flush}
      showBottomBorder={showBottomBorder}
      headerSlot={headerSlot}
    />
  );
}
