import { useMemo, useState } from 'react';
import { Button, Flex, Stack, Text } from '@chakra-ui/react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { TopicCombobox } from '@/features/taxonomy';

export type ArticleTopic = { id: string; name: string };

/**
 * The topics of an article.
 *
 * The picker is the one the onboarding uses: it types into the taxonomy
 * and scrolls through the results a page at a time, so the thousands of
 * topics are searched rather than listed.
 *
 * The names of the topics that are already on the article come from the
 * article itself — they are not in the current results, and a topic that
 * is no longer in the taxonomy still has to be shown under its name.
 *
 * @example
 * ```tsx
 * <ArticleTopicsField
 *   value={topicIds}
 *   onChange={field.onChange}
 *   savedTopics={savedTopics}
 * />
 * ```
 */
export function ArticleTopicsField({
  value,
  onChange,
  savedTopics,
  suggestions = [],
  suggestionsLoading = false,
  suggestionsUnavailable = false,
}: {
  /** The ids of the topics the article carries. */
  value: string[];
  /** Called with the next selection. */
  onChange: (ids: string[]) => void;
  /** The topics already on the article, with their names. */
  savedTopics?: ArticleTopic[];
  /** The topics the platform suggests for this article. */
  suggestions?: ArticleTopic[];
  /** Whether the suggestions are on their way. */
  suggestionsLoading?: boolean;
  /** Whether the suggestions could not be fetched. */
  suggestionsUnavailable?: boolean;
}) {
  const t = useTranslations('articleDetails');

  /*
   * The names of the topics that were picked from the suggestions.
   *
   * A suggestion is not in the taxonomy's results, so the picker cannot
   * look its name up — the name has to be kept here, or the chip of a
   * suggested topic would show its id.
   */
  const [suggestedNames, setSuggestedNames] = useState<Record<string, string>>(
    {},
  );

  const selectedNames = useMemo(
    () => ({
      ...Object.fromEntries(
        (savedTopics ?? []).map((topic) => [topic.id, topic.name]),
      ),
      ...suggestedNames,
    }),
    [savedTopics, suggestedNames],
  );

  const recommended = suggestions
    .slice(0, 5)
    .filter((topic) => !value.includes(topic.id));

  function pick(topic: ArticleTopic) {
    setSuggestedNames((previous) => ({
      ...previous,
      [topic.id]: topic.name,
    }));
    onChange([...value, topic.id]);
  }

  return (
    <Stack gap="4">
      <TopicCombobox
        multiple
        value={value}
        onValueChange={(next) => onChange(next)}
        selectedNames={selectedNames}
        label={t('topics')}
        placeholder={t('searchTopics')}
        searchFailedLabel={t('topicSearchFailed')}
        noResultsLabel={t('noMatches')}
        loadingLabel={t('loadingTopics')}
        removeLabel={(name) => t('removeTopic', { name })}
      />
      {recommended.length > 0 ? (
        <Stack gap="2">
          <Text fontSize="sm" fontWeight="medium">
            {t('suggestedTopics')}
          </Text>
          <Flex gap="2" wrap="wrap">
            {recommended.map((topic) => (
              <Button
                key={topic.id}
                type="button"
                variant="outline"
                size="sm"
                h="auto"
                minH="8"
                py="1"
                whiteSpace="normal"
                overflowWrap="anywhere"
                textAlign="start"
                onClick={() => pick(topic)}
              >
                <Plus aria-hidden />
                {topic.name}
              </Button>
            ))}
          </Flex>
        </Stack>
      ) : null}
      {(suggestionsLoading || suggestionsUnavailable) && (
        <Text fontSize="sm" color="fg.muted" role="status">
          {t(
            suggestionsLoading
              ? 'loadingSuggestions'
              : 'suggestionsUnavailable',
          )}
        </Text>
      )}
    </Stack>
  );
}
