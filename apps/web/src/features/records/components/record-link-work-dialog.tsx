'use client';

import { useMemo, useState } from 'react';
import { Badge, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useOutputsControllerFindAll } from '@/lib/api';
import { useSession } from '@/features/identity';
import { ErrorState, EmptyState } from '@/components/ui/feedback';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { recordOutputsQueryKey, recordQueryKey } from '../viewer-query-keys';
import { useRecordWorkLinks } from '../hooks/use-record-work-links';

/**
 * The kind of a work, as the catalog names it.
 *
 * The catalog's `outputs.types` knows every kind the platform has a name
 * for — the five the platform creates, and the wider import vocabulary.
 * A kind it does not know is humanized here, so the row still says
 * something meaningful rather than showing an empty pill.
 */
function useWorkKindLabel() {
  const t = useTranslations('outputs.types');

  return (raw: string | null): string => {
    if (!raw) return '';
    const normalized = raw.trim().toUpperCase();

    if (t.has(normalized)) return t(normalized);

    const spaced = normalized.toLowerCase().replace(/_/g, ' ');

    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  };
}

/**
 * A work the researcher may link to the record.
 *
 * The row carries what the researcher needs to recognise the work: its
 * title, its kind and its DOI. The links it already reports are not
 * shown — they are merged silently, because the relation is many to many
 * and linking must never take a work's other records away.
 */
export interface LinkableWork {
  id: string;
  title: string;
  kind: string | null;
  doi: string | null;
  /** The records the work already reports. */
  sourceRecordIds: string[];
  /** The release the researcher observed — the one the link is written against. */
  currentReleaseId: string;
  /**
   * Whether the work already reports the record being linked.
   *
   * A work that already reports the record has nothing left to add, so
   * the row says so instead of offering a link that would change
   * nothing.
   */
  isLinked: boolean;
}

/**
 * How many works the dialog asks for at once.
 *
 * The API caps a page at a hundred, so this is the largest page there
 * is. A researcher with more works than that gets a notice rather than a
 * list that quietly stops short.
 */
const LINKABLE_WORKS_PAGE_SIZE = 100;

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated model types a nullable string as a record, so a value
 * that is not a string is no value.
 */
function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The works the researcher may link, as the dialog offers them.
 *
 * Only the caller's own SHARED works are offered: the backend refuses a
 * link to a work the caller does not own, and refuses a link to a work
 * that is not shared. A work with no current release has nothing to
 * write the link against, so it is left out too.
 *
 * A work that already reports the record being linked is still offered
 * — the researcher may have several works and want to see them all — but
 * it is marked, so the list never looks like it holds only the work that
 * is already linked.
 */
export function toLinkableWorks(
  outputs: {
    id: string;
    doi?: unknown;
    ownerId?: unknown;
    sharingStatus?: string;
    currentReleaseId?: string | null;
    sourceRecordIds?: string[];
    currentRevision?: { title?: string; outputType?: string } | null;
  }[],
  userId: string,
  recordId: string,
): LinkableWork[] {
  return outputs
    .filter((output) => output.sharingStatus === 'SHARED')
    .filter((output) => asString(output.ownerId) === userId)
    .filter((output) => Boolean(output.currentReleaseId))
    .map((output) => {
      const sourceRecordIds = [...(output.sourceRecordIds ?? [])];

      return {
        id: output.id,
        title: output.currentRevision?.title?.trim() || '',
        kind: output.currentRevision?.outputType ?? null,
        doi: asString(output.doi),
        sourceRecordIds,
        currentReleaseId: output.currentReleaseId as string,
        isLinked: sourceRecordIds.includes(recordId),
      };
    });
}

/**
 * The dialog that links an existing work to the record.
 *
 * A work may already report other records — the relation is many to
 * many — so linking ADDS the record to the work's set rather than
 * replacing it. The merged set is what the backend is asked to write, so
 * the work keeps the records it already reported.
 */
export function RecordLinkWorkDialog({
  open,
  onClose,
  recordId,
}: {
  open: boolean;
  onClose: () => void;
  /** The record the work is being linked to. */
  recordId: string;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const kindLabel = useWorkKindLabel();
  const { link, isLinking } = useRecordWorkLinks();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const query = useOutputsControllerFindAll(
    { userId: user?.id, limit: LINKABLE_WORKS_PAGE_SIZE },
    {
      query: {
        enabled: open && Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  const works = useMemo(
    () => toLinkableWorks(query.data?.items ?? [], user?.id ?? '', recordId),
    [query.data, user?.id, recordId],
  );

  const selected = works.find((work) => work.id === selectedId) ?? null;
  const isLoading = query.isPending && query.fetchStatus !== 'idle';

  /*
   * Whether the list stops short.
   *
   * The API caps a page at a hundred, so a researcher with more works
   * than that sees only the first page. The dialog says so rather than
   * letting the list look like the whole set.
   */
  const total = query.data?.meta?.total ?? 0;
  const hasMore = total > LINKABLE_WORKS_PAGE_SIZE;

  async function submit() {
    if (!selected || !user) return;

    setInlineError(null);

    // The merged set: the records the work already reports, plus the one
    // being linked. Linking must not take the others away.
    const merged = [...new Set([...selected.sourceRecordIds, recordId])];

    try {
      await link(selected.id, {
        expectedRevisionId: selected.currentReleaseId,
        sourceRecordIds: merged,
      });
      showSnackbar({ severity: 'success', message: t('linkWorkSuccess') });
      setSelectedId(null);
      onClose();
      // The list of works that report the record has changed, and so
      // has the record's own published state.
      await queryClient.invalidateQueries({
        queryKey: recordOutputsQueryKey(recordId, user.id),
      });
      await queryClient.invalidateQueries({
        queryKey: recordQueryKey(recordId, user.id),
      });
    } catch (error) {
      setInlineError(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('linkWorkFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <ConfirmationModal
      open={open}
      onClose={onClose}
      title={t('linkWorkDialogTitle')}
      description={t('linkWorkDialogDesc')}
      size="lg"
      colorPalette="blue"
      confirmLabel={t('linkWorkSubmit')}
      isConfirming={isLinking}
      isConfirmDisabled={!selected}
      onConfirm={() => void submit()}
      body={
        <Stack gap="3">
          {inlineError ? (
            <ErrorState title={t('linkWorkFailed')} message={inlineError} />
          ) : null}

          {isLoading ? (
            <Text textStyle="sm" color="fg.muted">
              {t('linkWorkLoading')}
            </Text>
          ) : null}

          {!isLoading && query.isError ? (
            <ErrorState
              title={t('linkWorkLoadFailed')}
              onRetry={() => void query.refetch()}
            />
          ) : null}

          {!isLoading && !query.isError && works.length === 0 ? (
            <EmptyState
              title={t('linkWorkEmptyTitle')}
              message={t('linkWorkEmptyMessage')}
            />
          ) : null}

          {works.length > 0 ? (
            <Stack gap="2" maxH="60vh" overflowY="auto">
              {works.map((work) => {
                const isSelected = work.id === selectedId;

                return (
                  <Button
                    key={work.id}
                    type="button"
                    variant="outline"
                    justifyContent="flex-start"
                    height="auto"
                    py="2"
                    px="3"
                    aria-pressed={isSelected}
                    // A work that already reports this record has
                    // nothing left to add, so it cannot be picked.
                    disabled={work.isLinked}
                    borderColor={isSelected ? 'border.emphasized' : undefined}
                    onClick={() => setSelectedId(work.id)}
                  >
                    <Flex direction="column" align="start" gap="1" minW="0">
                      <Text
                        textStyle="sm"
                        fontWeight="medium"
                        overflowWrap="anywhere"
                      >
                        {work.title || t('untitledWork')}
                      </Text>
                      <Flex gap="2" align="center" wrap="wrap">
                        {work.kind ? (
                          <Badge colorPalette="blue" size="xs">
                            {kindLabel(work.kind)}
                          </Badge>
                        ) : null}
                        {work.isLinked ? (
                          <Badge colorPalette="teal" size="xs">
                            {t('linkWorkAlreadyLinked')}
                          </Badge>
                        ) : null}
                        {work.doi ? (
                          <Text textStyle="xs" color="fg.muted">
                            {work.doi}
                          </Text>
                        ) : null}
                      </Flex>
                    </Flex>
                  </Button>
                );
              })}
            </Stack>
          ) : null}

          {hasMore ? (
            <Text textStyle="xs" color="fg.muted">
              {t('linkWorkTruncated', { count: LINKABLE_WORKS_PAGE_SIZE })}
            </Text>
          ) : null}
        </Stack>
      }
    />
  );
}
