'use client';

import { useMemo, useState } from 'react';
import { Badge, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import {
  getOutputLinksControllerListQueryKey,
  useOutputsControllerFindAll,
  useOutputLinksControllerCreate,
} from '@/lib/api';
import { useSession } from '@/features/identity';
import { ErrorState, EmptyState } from '@/components/ui/feedback';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { LINKED_ARTICLE_LINK_TYPE } from '../utils/output-linked-works';

/**
 * How many works the dialog asks for at once.
 *
 * The API caps a page at a hundred, so this is the largest page there
 * is.
 */
const LINKABLE_ARTICLES_PAGE_SIZE = 100;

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
 * The dialog that names the article a work belongs to.
 *
 * The relation is one to one — a dataset, a software or a report names
 * ONE article, and the database holds that rule with a partial unique
 * index. So the dialog offers the caller's own articles and lets them
 * name one.
 *
 * Only the caller's OWN articles are offered: the backend refuses a link
 * to an article the caller does not own, and refuses a target that is not
 * an article at all.
 */
export function OutputLinkWorkDialog({
  open,
  onClose,
  outputId,
  linkedArticleId,
}: {
  open: boolean;
  onClose: () => void;
  /** The work that names the article. */
  outputId: string;
  /**
   * The article the work already names.
   *
   * The relation names at most one article, so the article already
   * named is not offered again — the backend would refuse it with
   * `output_link_already_exists`.
   */
  linkedArticleId?: string | null;
}) {
  const t = useTranslations('outputs.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const createLink = useOutputLinksControllerCreate();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const query = useOutputsControllerFindAll(
    {
      userId: user?.id,
      limit: LINKABLE_ARTICLES_PAGE_SIZE,
      outputType: 'ARTICLE',
    },
    {
      query: {
        enabled: open && Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  /*
   * The articles the caller may name.
   *
   * The list is filtered on the KIND as well as the owner: the backend
   * refuses a target that is not an article, so offering a dataset here
   * would offer an action that cannot succeed.
   *
   * The work on the screen is left out as well. A work names the
   * article it belongs to, and it cannot be its own article — the
   * backend refuses that with `output_link_self_link`, so offering it
   * would offer an action that cannot succeed.
   */
  const articles = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter((output) => asString(output.ownerId) === (user?.id ?? ''))
        .filter((output) => output.currentRevision?.outputType === 'ARTICLE')
        .filter((output) => output.id !== outputId)
        .filter((output) => output.id !== linkedArticleId)
        .map((output) => ({
          id: output.id,
          title:
            output.currentRevision?.title?.trim() || t('linkedOutputsUntitled'),
          doi: asString(output.doi),
        })),
    [query.data, user?.id, outputId, linkedArticleId, t],
  );

  const selected =
    articles.find((article) => article.id === selectedId) ?? null;
  const isLoading = query.isPending && query.fetchStatus !== 'idle';

  const total = query.data?.meta?.total ?? 0;
  const hasMore = total > LINKABLE_ARTICLES_PAGE_SIZE;

  async function submit() {
    if (!selected) return;

    setInlineError(null);

    try {
      await createLink.mutateAsync({
        outputId,
        data: {
          targetOutputId: selected.id,
          linkType: LINKED_ARTICLE_LINK_TYPE,
          note: null,
        },
      });
      showSnackbar({ severity: 'success', message: t('linkWorkSuccess') });
      setSelectedId(null);
      onClose();
      await queryClient.invalidateQueries({
        queryKey: getOutputLinksControllerListQueryKey(outputId),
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
      title={t('linkWorkTitle')}
      description={t('linkWorkDesc')}
      size="lg"
      colorPalette="blue"
      confirmLabel={t('linkWorkSubmit')}
      isConfirming={createLink.isPending}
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

          {!isLoading && !query.isError && articles.length === 0 ? (
            <EmptyState
              title={t('linkWorkEmptyTitle')}
              message={t('linkWorkEmptyMessage')}
            />
          ) : null}

          {articles.length > 0 ? (
            <Stack gap="2" maxH="60vh" overflowY="auto">
              {articles.map((article) => {
                const isSelected = article.id === selectedId;

                return (
                  <Button
                    key={article.id}
                    type="button"
                    variant="outline"
                    justifyContent="flex-start"
                    height="auto"
                    py="2"
                    px="3"
                    aria-pressed={isSelected}
                    borderColor={isSelected ? 'border.emphasized' : undefined}
                    onClick={() => setSelectedId(article.id)}
                  >
                    <Flex direction="column" align="start" gap="1" minW="0">
                      <Text
                        textStyle="sm"
                        fontWeight="medium"
                        overflowWrap="anywhere"
                      >
                        {article.title}
                      </Text>
                      {article.doi ? (
                        <Badge colorPalette="blue" size="xs">
                          {article.doi}
                        </Badge>
                      ) : null}
                    </Flex>
                  </Button>
                );
              })}
            </Stack>
          ) : null}

          {hasMore ? (
            <Text textStyle="xs" color="fg.muted">
              {t('linkWorkTruncated', { count: LINKABLE_ARTICLES_PAGE_SIZE })}
            </Text>
          ) : null}
        </Stack>
      }
    />
  );
}
