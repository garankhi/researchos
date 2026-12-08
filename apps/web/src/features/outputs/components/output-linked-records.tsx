'use client';

import { useState } from 'react';
import { Box, Button, Flex, Heading, Stack } from '@chakra-ui/react';
import { FlaskConical, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  RecordsCard,
  useOutputLinkedRecords,
  useOutputRecordLinkMutations,
} from '@/features/records';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { OutputLinkRecordDialog } from './output-link-record-dialog';
import { OutputLinkedRecordsSkeleton } from './output-skeletons';

/**
 * The records this work reports.
 *
 * The relation is many to many, and the endpoint answers with the whole
 * set in one response — the list is not read record by record.
 *
 * The endpoint leaves out a record the caller may not read, so the list
 * is only ever the records this reader may see: the relation itself
 * never leaks.
 *
 * The category has its own three states, and each one says what
 * happened: the records are still on their way, the request failed and
 * may be retried, or the work reports no record at all.
 *
 * Adding a record is the owner's move, and removing one is too — the
 * relation is a claim about the work, so the owner of the work makes it
 * and withdraws it. A reader who does not own the work sees the list
 * without the controls.
 */
export function OutputLinkedRecords({
  outputId,
  canManage,
  expectedRevisionId,
}: {
  outputId: string;
  /** Whether the viewer may add and remove records. */
  canManage?: boolean;
  /**
   * The release the link is written against.
   *
   * The screen that holds the work passes the release it is showing, so
   * a link is never written against a release the researcher did not
   * observe.
   */
  expectedRevisionId?: string | null;
}) {
  const t = useTranslations('outputs');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const { records, isLoading, isFailed, refetch } = useOutputLinkedRecords({
    outputId,
  });
  const links = useOutputRecordLinkMutations();

  const [isDialogOpen, setDialogOpen] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  async function remove(recordId: string) {
    setRemovingId(recordId);

    try {
      await links.remove(outputId, recordId);
      showSnackbar({
        severity: 'success',
        message: t('detail.unlinkRecordSuccess'),
      });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('detail.unlinkRecordFailed'),
          'domain',
        ),
      });
    } finally {
      setRemovingId(null);
    }
  }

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
        <FlaskConical size={18} aria-hidden />
        <Heading as="h2" size="md" fontWeight="bold">
          {t('detail.linkedRecordsTitle')}
        </Heading>
        {canManage ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            marginLeft="auto"
            onClick={() => setDialogOpen(true)}
          >
            <Plus size={14} aria-hidden />
            {t('detail.addRecordAction')}
          </Button>
        ) : null}
      </Flex>

      <Box p={{ base: '4', md: '6' }}>
        {isLoading ? (
          <OutputLinkedRecordsSkeleton />
        ) : isFailed ? (
          <ErrorState
            title={t('detail.linkedRecordsLoadError')}
            onRetry={() => void refetch()}
          />
        ) : records.length === 0 ? (
          <EmptyState
            title={t('detail.linkedRecordsEmptyTitle')}
            message={t('detail.linkedRecordsEmptyMessage')}
          />
        ) : (
          <Stack gap="6">
            {records.map((record) => (
              <RecordsCard
                key={record.id}
                data={record}
                action={
                  canManage ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      colorPalette="red"
                      loading={removingId === record.id}
                      onClick={() => void remove(record.id)}
                    >
                      {t('detail.removeRecordAction')}
                    </Button>
                  ) : null
                }
              />
            ))}
          </Stack>
        )}
      </Box>

      {canManage ? (
        <OutputLinkRecordDialog
          open={isDialogOpen}
          onClose={() => setDialogOpen(false)}
          outputId={outputId}
          expectedRevisionId={expectedRevisionId}
          linkedIds={records.map((record) => record.id)}
        />
      ) : null}
    </Box>
  );
}
