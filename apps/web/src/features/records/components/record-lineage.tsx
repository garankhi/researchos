'use client';

import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordLineage } from '../hooks/use-record-lineage';
import { useRecordLineageMutations } from '../hooks/use-record-lineage-mutations';
import { RecordSection } from './record-section';
import { RecordLineageMenu } from './record-lineage-menu';

/**
 * The lineage of a record.
 *
 * The lineage says which record this one stands on, and which ones
 * stand on it. Each edge names the other end, so the chain of reasoning
 * can be followed.
 *
 * Only the owner may write the lineage, so the edge the owner owns is
 * the one the owner may remove: an edge whose successor is another
 * researcher's record is that researcher's claim, not this one's.
 */
export function RecordLineage({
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
  const { edges, isLoading, isFailed, isEmpty, refetch } = useRecordLineage({
    recordId,
  });
  const { remove, isRemoving } = useRecordLineageMutations({ recordId });

  async function removeEdge(lineageId: string) {
    try {
      await remove(lineageId);
      showSnackbar({ severity: 'success', message: t('lineageRemoved') });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('lineageRemoveFailed'),
          'domain',
        ),
      });
    }
  }

  return (
    <RecordSection
      title={t('lineageTitle')}
      action={isOwner ? <RecordLineageMenu recordId={recordId} /> : null}
    >
      {isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('lineageLoading')}
        </Text>
      ) : null}

      {isFailed ? (
        <Stack gap="2">
          <Text role="alert" textStyle="sm" color="fg.error">
            {t('lineageLoadError')}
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
          title={t('lineageEmptyTitle')}
          message={t('lineageEmptyMessage')}
        />
      ) : null}

      {edges.length > 0 ? (
        <Stack gap="2">
          {edges.map((edge) => {
            const otherId =
              edge.successorRecordId === recordId
                ? edge.predecessorRecordId
                : edge.successorRecordId;

            // Only the owner of the SUCCESSOR may remove the edge, so the
            // remove control appears on the edges this record owns.
            const canRemove =
              isOwner === true && edge.successorRecordId === recordId;

            return (
              <Flex
                key={edge.id}
                align="center"
                gap="2"
                borderWidth="1px"
                px="3"
                py="2"
                wrap="wrap"
              >
                <Text textStyle="xs" color="fg.muted">
                  {edge.direction === 'OUTBOUND'
                    ? t('lineageStandsOn')
                    : t('lineageSupports')}
                </Text>
                {otherId ? (
                  <NextLink href={`/records/${otherId}`}>
                    <Flex align="center" gap="1">
                      <Text textStyle="sm" fontWeight="medium">
                        {t('lineageOtherRecord')}
                      </Text>
                      <ArrowRight aria-hidden />
                    </Flex>
                  </NextLink>
                ) : (
                  <Text textStyle="sm">{t('lineageRoot')}</Text>
                )}
                <Text textStyle="xs" color="fg.muted">
                  {edge.inheritanceType}
                </Text>
                {canRemove ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={t('lineageRemoveAction')}
                    loading={isRemoving}
                    onClick={() => void removeEdge(edge.id)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </Flex>
            );
          })}
        </Stack>
      ) : null}

      <Box>
        <Text textStyle="xs" color="fg.muted">
          {t('lineageHint')}
        </Text>
      </Box>
    </RecordSection>
  );
}
