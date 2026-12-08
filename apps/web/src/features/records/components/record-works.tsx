'use client';

import { useState } from 'react';
import { Box, Button, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyState } from '@/components/ui/feedback';
import { OutputLinkedWorkCard } from '@/features/outputs';
import { useCurrentUser } from '@/features/identity';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordOutputs } from '../hooks/use-record-outputs';
import { useOutputRecordLinkMutations } from '../hooks/use-output-record-link-mutations';
import { recordOutputsQueryKey, recordQueryKey } from '../viewer-query-keys';
import { toLinkedWork } from '../types';
import { RecordSection } from './record-section';
import { RecordWorksMenu } from './record-works-menu';

/**
 * The works that report a record.
 *
 * A record stays internal until a work reports it, so this list is
 * where the researcher sees the record become public.
 *
 * The works are drawn as the shared work card — the same card the
 * profile page, the group page and the linked works of a work use — so
 * a work looks the same wherever it is listed. The card needs the whole
 * work: its type, its date and venue, its byline and its topics. The
 * link row only carries a title and a DOI, so the work is read from the
 * detail endpoint.
 *
 * The relation is many to many, so each work carries its own removal —
 * withdrawing one work does not take the others away.
 */
export function RecordWorks({
  recordId,
  isOwner,
}: {
  recordId: string;
  /** Whether the viewer owns the record. */
  isOwner?: boolean;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const userId = user?.id ?? '';
  const { works, isLoading, isFailed, isEmpty, refetch } = useRecordOutputs({
    recordId,
  });
  const links = useOutputRecordLinkMutations();

  const [removingId, setRemovingId] = useState<string | null>(null);

  /**
   * Withdraws one work's report of this record.
   *
   * The link is a claim about the WORK, so it is withdrawn by the
   * owner of that work — not by the owner of the record. A researcher
   * who owns the record but not the work cannot take the work's claim
   * back; the backend refuses that with `output_not_owner`.
   */
  async function remove(outputId: string) {
    setRemovingId(outputId);

    try {
      await links.remove(outputId, recordId);
      /*
       * The list of the works that report the record has changed, and
       * so has the record's own published state — a record whose last
       * SHARED work stopped reporting it is no longer published.
       */
      await queryClient.invalidateQueries({
        queryKey: recordOutputsQueryKey(recordId, userId ?? ''),
      });
      await queryClient.invalidateQueries({
        queryKey: recordQueryKey(recordId, userId ?? ''),
      });
      showSnackbar({
        severity: 'success',
        message: t('unlinkWorkSuccess'),
      });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('unlinkWorkFailed'),
          'domain',
        ),
      });
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <RecordSection
      title={t('worksTitle')}
      action={isOwner ? <RecordWorksMenu recordId={recordId} /> : null}
    >
      {isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('worksLoading')}
        </Text>
      ) : null}

      {isFailed ? (
        <Stack gap="2">
          <Text role="alert" textStyle="sm" color="fg.error">
            {t('worksLoadError')}
          </Text>
          <Box alignSelf="flex-start">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
            >
              {t('retryAction')}
            </Button>
          </Box>
        </Stack>
      ) : null}

      {isEmpty ? (
        <EmptyState
          title={t('worksEmptyTitle')}
          message={t('worksEmptyMessage')}
        />
      ) : null}

      {works.length > 0 ? (
        <Stack gap="0">
          {works.map((work, index) => (
            <OutputLinkedWorkCard
              key={work.id}
              work={toLinkedWork(work)}
              showBottomBorder={index < works.length - 1}
              flush
              headerSlot={
                isOwner ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    colorPalette="red"
                    loading={removingId === work.id}
                    onClick={() => void remove(work.id)}
                  >
                    {t('unlinkWorkAction')}
                  </Button>
                ) : null
              }
            />
          ))}
        </Stack>
      ) : null}
    </RecordSection>
  );
}
