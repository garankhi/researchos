'use client';

import { useId, useMemo, useState } from 'react';
import {
  Button,
  Combobox,
  createListCollection,
  Field,
  Flex,
  IconButton,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useOutputsControllerFindAll } from '@/lib/api';
import type { OutputResponseDto } from '@/lib/api/models';

export type LinkedArticleOption = {
  /** The id of the article. */
  id: string;
  /** The title of the article. */
  title: string;
  /** The DOI of the article, when it has one. */
  doi: string | null;
};

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated type of a nullable string is a record, so the value is
 * read through this helper: a value that is not a string is no value.
 */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The articles the researcher owns, as the picker offers them.
 *
 * The list is the caller's own works of the Article kind: the backend
 * refuses a link to an article the caller does not own, so offering one
 * would be offering something that cannot be submitted.
 *
 * The API's `userId` filter is an owner filter — it narrows the list to
 * the works the researcher owns — and the client checks the owner again
 * on the rows that come back, so a work that slipped through is not
 * offered.
 */
export function useLinkedArticleOptions({
  userId,
  enabled = true,
}: {
  /** The caller, whose own articles are offered. */
  userId?: string;
  /** Whether the list is fetched at all. */
  enabled?: boolean;
}) {
  const query = useOutputsControllerFindAll(
    { userId, outputType: 'ARTICLE', limit: 100 },
    {
      query: {
        enabled: enabled && Boolean(userId),
        staleTime: 60 * 1000,
      },
    },
  );

  const articles = useMemo(
    () => toLinkedArticleOptions(query.data?.items ?? [], userId),
    [query.data, userId],
  );

  const isLoading =
    query.isPending && query.fetchStatus !== 'idle' && Boolean(userId);

  return {
    articles,
    isLoading,
    isFailed: query.isError,
    refetch: () => void query.refetch(),
  };
}

/**
 * The picker that links a work to the article it belongs to.
 *
 * A Dataset, a Software or a Report accompanies an article — the
 * artifact behind it, or the data shipped with it — and the link is
 * asserted once, at creation. Only one article may be named, so the
 * picker replaces the selection rather than adding to it.
 *
 * The picker is the combobox the byline uses: a text field with a
 * floating list of the researcher's own articles. The list is portalled
 * so it floats over the panel instead of being clipped by it.
 *
 * The states that are not a list of articles — the list is on its way,
 * the request failed, the researcher has no articles yet — are said in
 * the field itself rather than in the popup. A listbox that holds no
 * option is not a listbox, so the popup is only drawn when there is
 * something to choose.
 *
 * @example
 * ```tsx
 * <OutputLinkedArticleField
 *   userId={userId}
 *   value={field.value}
 *   onChange={field.onChange}
 * />
 * ```
 */
export function OutputLinkedArticleField({
  userId,
  value,
  onChange,
}: {
  /** The caller, whose own articles are offered. */
  userId?: string;
  /** The id of the selected article, when one is selected. */
  value?: string;
  /** Called with the next selection — `undefined` when it is cleared. */
  onChange: (outputId: string | undefined) => void;
}) {
  const t = useTranslations('articleDetails');
  const common = useTranslations('common');
  const id = useId();
  const { articles, isLoading, isFailed, refetch } = useLinkedArticleOptions({
    userId,
  });

  /*
   * The name of the selected article.
   *
   * A selection made before a refetch may fall out of the results, and
   * the name of the picked article has to survive that — the chip of a
   * picked article would otherwise show its id.
   */
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});

  const selected = useMemo(() => {
    if (!value) return undefined;
    const article = articles.find((candidate) => candidate.id === value);
    const name = article?.title ?? pickedNames[value];
    return name ? { id: value, name } : undefined;
  }, [articles, pickedNames, value]);

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);

  const collection = useMemo(
    () =>
      createListCollection({
        items: articles,
        itemToString: (article) => article.title,
        itemToValue: (article) => article.id,
      }),
    [articles],
  );

  function pick(article: LinkedArticleOption) {
    setPickedNames((previous) => ({
      ...previous,
      [article.id]: article.title,
    }));
    onChange(article.id);
    setInputValue(article.title);
    setOpen(false);
  }

  function clear() {
    onChange(undefined);
    setInputValue('');
  }

  /*
   * The reason the field cannot offer anything, when there is nothing
   * to offer. It is said in the field, not in the popup: a popup with
   * no option in it is not a list of choices.
   */
  const notice = isFailed
    ? t('linkedArticleLoadFailed')
    : isLoading
      ? t('loadingLinkedArticles')
      : articles.length === 0
        ? t('noLinkedArticles')
        : undefined;

  /*
   * The popup is only opened when there is something to choose.
   *
   * A listbox with no option in it is not a list of choices, and an
   * input that points at a listbox that is not there is a broken
   * reference for a screen reader. So the field stays closed until the
   * researcher's own articles have arrived.
   */
  const canOffer = articles.length > 0;

  return (
    <Field.Root invalid={false}>
      <Field.Label htmlFor={id}>{t('linkedArticle')}</Field.Label>
      <Stack w="full" gap="2">
        {selected ? (
          <Flex align="center" gap="2" bg="bg.subtle" p="2">
            <Text flex="1" minW="0" overflowWrap="anywhere">
              {selected.name}
            </Text>
            <IconButton
              type="button"
              size="xs"
              variant="ghost"
              aria-label={t('clearLinkedArticle')}
              onClick={clear}
            >
              <X />
            </IconButton>
          </Flex>
        ) : null}
        <Combobox.Root
          collection={collection}
          variant="subtle"
          open={open && canOffer}
          openOnClick
          value={value ? [value] : []}
          selectionBehavior="replace"
          inputValue={inputValue}
          onOpenChange={({ open: next }) => setOpen(next && canOffer)}
          onInputValueChange={({ inputValue: next }) => setInputValue(next)}
          onValueChange={({ value: next }) => {
            const article = articles.find(
              (candidate) => candidate.id === next[0],
            );
            if (article) pick(article);
          }}
        >
          <Combobox.Control>
            <Combobox.Input
              id={id}
              placeholder={t('linkedArticlePlaceholder')}
              aria-label={t('linkedArticlePlaceholder')}
            />
          </Combobox.Control>
          {canOffer ? (
            <Portal>
              <Combobox.Positioner>
                <Combobox.Content
                  maxH="64"
                  overflowY="auto"
                  overflowX="hidden"
                  p="1"
                >
                  {articles.map((article) => (
                    <Combobox.Item
                      key={article.id}
                      item={article}
                      flex="none"
                      alignItems="center"
                      gap="3"
                      px="3"
                      py="2"
                    >
                      <Combobox.ItemText truncate fontWeight="medium">
                        {article.title}
                      </Combobox.ItemText>
                      {article.doi ? (
                        <Text textStyle="sm" color="fg.muted" flexShrink={0}>
                          {article.doi}
                        </Text>
                      ) : null}
                    </Combobox.Item>
                  ))}
                </Combobox.Content>
              </Combobox.Positioner>
            </Portal>
          ) : null}
        </Combobox.Root>
        {notice ? (
          <Flex align="center" gap="2" wrap="wrap">
            <Text role="status" textStyle="sm" color="fg.muted">
              {notice}
            </Text>
            {isFailed ? (
              <Button type="button" size="xs" variant="ghost" onClick={refetch}>
                {common('retry')}
              </Button>
            ) : null}
          </Flex>
        ) : null}
      </Stack>
    </Field.Root>
  );
}

/**
 * The article rows the picker offers.
 *
 * Exported for the tests: the mapping from the API's rows to the
 * picker's options is the part that decides which works are offered.
 *
 * The generated model types a nullable field as a record, so the values
 * are read through `asText`: a title that is not a string is no title,
 * and a DOI that is not a string is no DOI.
 */
export function toLinkedArticleOptions(
  outputs: OutputResponseDto[],
  userId?: string,
): LinkedArticleOption[] {
  return outputs
    .filter((output) => !userId || asText(output.ownerId) === userId)
    .map((output) => ({
      id: output.id,
      title: output.currentRevision?.title ?? '',
      doi: asText(output.doi),
    }));
}
