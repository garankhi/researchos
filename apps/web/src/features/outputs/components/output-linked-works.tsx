'use client';

import { useMemo, useState } from 'react';
import { Box, Button, Flex, Heading, Stack } from '@chakra-ui/react';
import { Link2, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import {
  getOutputLinksControllerListQueryKey,
  useOutputLinksControllerList,
  useOutputLinksControllerRemove,
} from '@/lib/api';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  LINKED_ARTICLE_LINK_TYPE,
  toLinkedWorks,
} from '../utils/output-linked-works';
import { OutputLinkedWorkCard } from './output-linked-work-card';
import { OutputLinkWorkDialog } from './output-link-work-dialog';
import { OutputLinkedWorksSkeleton } from './output-skeletons';

/**
 * The works this work is linked to.
 *
 * The list is read from the work's own links, so the reader sees the
 * relation from the work they are on — a Dataset that accompanies an
 * article names that article here.
 *
 * The tab holds two categories — the works and the records — and this
 * is the works one. The categories fail independently, so an error here
 * never blanks the records below.
 *
 * This category has three states and each one says what happened: the
 * list is still on its way, the request failed and may be retried, or the
 * work has no linked work at all.
 *
 * The relation of the kind shown here is ONE TO ONE — a work names at
 * most one article, and the database holds that rule — so the removal
 * sits on the panel's header rather than on a row: there is one thing
 * to remove, and the header says so.
 */
export function OutputLinkedWorks({
  outputId,
  canManage,
}: {
  outputId: string;
  /** Whether the viewer may add and remove links. */
  canManage?: boolean;
}) {
  const t = useTranslations('outputs');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  const removeLink = useOutputLinksControllerRemove();

  const query = useOutputLinksControllerList(outputId, {
    query: { enabled: Boolean(outputId) },
  });

  const works = toLinkedWorks(query.data ?? []);
  const isLoading = query.isPending && query.fetchStatus !== 'idle';
  const isFailed = query.isError;

  const [isDialogOpen, setDialogOpen] = useState(false);

  /**
   * The work that ASSERTED the link.
   *
   * A link is a claim made by the owner of its source work, and the
   * removal is written against that source. The work on the screen is
   * not always the source — an article shows the dataset that names it,
   * and the claim there belongs to the dataset's owner.
   */
  function sourceOutputId(direction: 'SOURCE' | 'TARGET', otherId: string) {
    return direction === 'SOURCE' ? outputId : otherId;
  }

  async function remove(
    linkId: string,
    direction: 'SOURCE' | 'TARGET',
    otherId: string,
  ) {
    try {
      await removeLink.mutateAsync({
        outputId: sourceOutputId(direction, otherId),
        linkId,
      });
      showSnackbar({
        severity: 'success',
        message: t('detail.unlinkWorkSuccess'),
      });
      await queryClient.invalidateQueries({
        queryKey: getOutputLinksControllerListQueryKey(outputId),
      });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('detail.unlinkWorkFailed'),
          'domain',
        ),
      });
    }
  }

  /*
   * The link the panel's own removal button withdraws.
   *
   * There is at most one — the relation names one article — so the
   * header carries a single control rather than a list of them.
   *
   * The row is read from the API's own answer rather than from the
   * mapped list, because the removal is written against the row's id.
   */
  const removable = useMemo(
    () =>
      (query.data ?? []).find(
        (link) => link.linkType === LINKED_ARTICLE_LINK_TYPE,
      ) ?? null,
    [query.data],
  );

  return (
    <Box minW="0" bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        gap="2"
      >
        <Link2 size={18} aria-hidden />
        <Heading as="h2" size="md" fontWeight="bold">
          {t('detail.linkedOutputsTitle')}
        </Heading>
        {canManage ? (
          <Flex gap="2" marginLeft="auto">
            {removable ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                colorPalette="red"
                loading={removeLink.isPending}
                onClick={() =>
                  void remove(
                    removable.id,
                    removable.direction === 'TARGET' ? 'TARGET' : 'SOURCE',
                    removable.otherOutputId,
                  )
                }
              >
                {t('detail.removeWorkAction')}
              </Button>
            ) : null}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setDialogOpen(true)}
            >
              <Plus size={14} aria-hidden />
              {t('detail.addWorkAction')}
            </Button>
          </Flex>
        ) : null}
      </Flex>

      <Box p={{ base: '4', md: '6' }}>
        {isLoading ? (
          <OutputLinkedWorksSkeleton />
        ) : isFailed ? (
          <ErrorState
            title={t('detail.linkedOutputsLoadError')}
            onRetry={() => void query.refetch()}
          />
        ) : works.length === 0 ? (
          <EmptyState
            title={t('detail.linkedOutputsEmptyTitle')}
            message={t('detail.linkedOutputsEmptyMessage')}
          />
        ) : (
          <Stack gap="0">
            {works.map((work, index) => (
              <OutputLinkedWorkCard
                key={work.outputId}
                work={work}
                showBottomBorder={index < works.length - 1}
              />
            ))}
          </Stack>
        )}
      </Box>

      {canManage ? (
        <OutputLinkWorkDialog
          open={isDialogOpen}
          onClose={() => setDialogOpen(false)}
          outputId={outputId}
          linkedArticleId={removable?.otherOutputId ?? null}
        />
      ) : null}
    </Box>
  );
}
