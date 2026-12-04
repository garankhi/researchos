import { useEffect, useState } from 'react';
import { useTaxonomyControllerFindAllTopics } from '@/lib/api';

function useSearchText() {
  const [input, setInput] = useState('');
  const search = input.trim();
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  return { query, search, isDebouncing: query !== search, setInput };
}

/**
 * The taxonomy the details step offers.
 *
 * The suggestions of an article come from the platform, and the topics
 * the author picks come from the same taxonomy the onboarding offers —
 * so the two lists are the same list, queried the same way.
 */
export function useArticleCatalogs(onDetails: boolean) {
  const topicSearch = useSearchText();
  const topics = useTaxonomyControllerFindAllTopics(
    { search: topicSearch.query || undefined, limit: 12, isActive: true },
    { query: { enabled: onDetails && !topicSearch.isDebouncing } },
  );
  return {
    topics: {
      items: topicSearch.isDebouncing ? [] : (topics.data?.items ?? []),
      isLoading: topicSearch.isDebouncing || topics.isPending,
      isFailed: !topicSearch.isDebouncing && topics.isError,
      search: topicSearch.setInput,
    },
  };
}
