'use client';

import { Box, Heading, Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useOutputLinksControllerList } from '@/lib/api';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { toLinkedWorks } from '../utils/output-linked-works';
import { OutputLinkedWorkCard } from './output-linked-work-card';
import { OutputLinkedWorksSkeleton } from './output-skeletons';

/**
 * The works this work is linked to.
 *
 * The list is read from the work's own links, so the reader sees the
 * relation from the work they are on — a Dataset that accompanies an
 * article names that article here.
 *
 * The tab has three states and each one says what happened: the list is
 * still on its way, the request failed and may be retried, or the work
 * has no linked work at all.
 */
export function OutputLinkedWorks({ outputId }: { outputId: string }) {
  const t = useTranslations('outputs');
  const query = useOutputLinksControllerList(outputId, {
    query: { enabled: Boolean(outputId) },
  });

  const works = toLinkedWorks(query.data ?? []);
  const isLoading = query.isPending && query.fetchStatus !== 'idle';
  const isFailed = query.isError;

  return (
    <Box minW="0" px={{ base: '4', md: '6' }} pb={{ base: '4', md: '6' }} pt="0">
      {isLoading ? (
        <OutputLinkedWorksSkeleton />
      ) : isFailed ? (
        <ErrorState
          title={t('detail.linkedWorksLoadError')}
          onRetry={() => void query.refetch()}
        />
      ) : works.length === 0 ? (
        <EmptyState
          title={t('detail.linkedWorksEmptyTitle')}
          message={t('detail.linkedWorksEmptyMessage')}
        />
      ) : (
        <Stack gap="0">
          {works.map((work) => (
            <OutputLinkedWorkCard key={work.outputId} work={work} />
          ))}
        </Stack>
      )}
    </Box>
  );
}
