'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Badge,
  Box,
  Combobox,
  IconButton,
  Portal,
  createListCollection,
} from '@chakra-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';
import { X } from 'lucide-react';
import { useDebouncedValue, useTopicSearch } from '../hooks/use-topics';
import type { TopicOption } from '../types';

/** The height of one row in the popup, in pixels. */
const ROW_HEIGHT = 36;

/**
 * A picker for the research taxonomy.
 *
 * One popup, three screens: onboarding, the profile's interests and a
 * group's directions. The picker types into the taxonomy as the
 * researcher types, and the popup scrolls through the results a page at
 * a time rather than rendering thousands of rows at once.
 *
 * @example
 * ```tsx
 * <TopicCombobox
 *   value={topicIds}
 *   onValueChange={setTopicIds}
 *   placeholder={t('searchPlaceholder')}
 * />
 * ```
 */
export function TopicCombobox({
  value,
  onValueChange,
  multiple = true,
  label,
  placeholder,
  searchFailedLabel,
  noResultsLabel,
  loadingLabel,
  removeLabel,
  selectedNames,
  disabled = false,
}: {
  /** The selected topic ids. */
  value: string[];
  /**
   * Called with the next selection.
   *
   * The second argument carries the name of every selected topic, so a
   * caller that shows the selection elsewhere — the group editor shows
   * the chosen topic under the picker — does not have to look the name
   * up in a result list that may no longer hold it.
   */
  onValueChange: (value: string[], names: Record<string, string>) => void;
  /** Whether the researcher may pick more than one topic. */
  multiple?: boolean;
  /**
   * The label of the picker.
   *
   * It names the search field as well, so the field is not left without
   * an accessible name.
   */
  label?: string;
  /** The input's placeholder. */
  placeholder?: string;
  /** Shown when the taxonomy cannot be reached. */
  searchFailedLabel: string;
  /** Shown when nothing matches the term. */
  noResultsLabel: string;
  /** Shown while a page is on its way. */
  loadingLabel: string;
  /**
   * The label of a chip's remove button.
   *
   * A function is given the name of the topic the chip holds, so a
   * screen that shows several chips at once can tell them apart — two
   * buttons that both read "Remove" are two buttons nobody can choose
   * between.
   */
  removeLabel?: string | ((name: string) => string);
  /**
   * The name of each selected topic, by topic id.
   *
   * A selection made elsewhere — a direction that already points at a
   * topic, an interest stored last year — is not in the current
   * results, and its name has to come from the caller.
   */
  selectedNames?: Record<string, string>;
  /** Whether the picker is read only. */
  disabled?: boolean;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);
  const search = useDebouncedValue(inputValue);

  const query = useTopicSearch({ search, enabled: open });

  /*
   * The names of the picked topics, kept as they are picked.
   *
   * A picked topic may fall out of the results of the current term,
   * and the combobox resolves a value's label through the collection —
   * so the collection has to keep the topic, with its name.
   */
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});

  const names = useMemo<Record<string, string>>(
    () => ({ ...selectedNames, ...pickedNames }),
    [selectedNames, pickedNames],
  );

  const items = useMemo<TopicOption[]>(() => {
    const merged = new Map<string, TopicOption>();
    for (const topic of query.topics) merged.set(topic.id, topic);
    for (const topicId of value) {
      if (!merged.has(topicId) && names[topicId]) {
        merged.set(topicId, { id: topicId, name: names[topicId] });
      }
    }
    return [...merged.values()];
  }, [query.topics, value, names]);

  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (topic) => topic.name,
        itemToValue: (topic) => topic.id,
      }),
    [items],
  );

  const virtualizer = useVirtualizer({
    count: query.hasNextPage ? items.length + 1 : items.length,
    getScrollElement: () => contentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    scrollPaddingEnd: ROW_HEIGHT,
  });

  const virtualItems = virtualizer.getVirtualItems();

  /*
   * The list asks for the next page when the researcher reaches the
   * end of what is loaded. The page is fetched in an effect rather
   * than during the render, so the render stays free of side effects.
   */
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    const last = virtualItems[virtualItems.length - 1];
    if (!last) return;
    if (last.index >= items.length - 1 && hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  }, [
    virtualItems,
    items.length,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);

  const handleValueChange = (next: string[]) => {
    const nextNames = { ...names };
    for (const topicId of next) {
      const topic = items.find((candidate) => candidate.id === topicId);
      if (topic) nextNames[topic.id] = topic.name;
    }
    setPickedNames(nextNames);

    /*
     * A single-select shows the picked topic in the input, the way a
     * select does. The researcher reads the topic they picked without
     * opening the list, and the list is ready for the next search.
     */
    if (!multiple) {
      const picked = next[0];
      setInputValue(picked ? (nextNames[picked] ?? '') : '');
      virtualizer.scrollToOffset(0);
    }

    onValueChange(next, nextNames);
  };

  /*
   * The combobox asks for a row to be scrolled to as the researcher
   * walks the list with the arrow keys, and the row may not exist in
   * the DOM yet. Flushing the render makes the row exist before the
   * scroll happens.
   */
  const handleScrollToIndexFn = ({ index }: { index: number }) => {
    flushSync(() => {
      virtualizer.scrollToIndex(index, { align: 'center', behavior: 'auto' });
    });
  };

  const handleInputValueChange = (next: string) => {
    setInputValue(next);
    virtualizer.scrollToOffset(0);
  };

  if (!multiple) {
    return (
      <Combobox.Root
        collection={collection}
        value={value}
        inputValue={inputValue}
        disabled={disabled}
        open={open}
        openOnClick
        onOpenChange={({ open: next }) => setOpen(next)}
        onInputValueChange={({ inputValue: next }) =>
          handleInputValueChange(next)
        }
        onValueChange={({ value: next }) => handleValueChange(next)}
        scrollToIndexFn={handleScrollToIndexFn}
      >
        {label ? <Combobox.Label>{label}</Combobox.Label> : null}
        <Combobox.Control>
          <Combobox.Input placeholder={placeholder} />
          <Combobox.IndicatorGroup>
            <Combobox.ClearTrigger />
            <Combobox.Trigger />
          </Combobox.IndicatorGroup>
        </Combobox.Control>
        <TopicPopup
          contentRef={contentRef}
          virtualizer={virtualizer}
          virtualItems={virtualItems}
          items={items}
          isFailed={query.isFailed}
          searchFailedLabel={searchFailedLabel}
          noResultsLabel={noResultsLabel}
          loadingLabel={loadingLabel}
          isFetchingNextPage={query.isFetchingNextPage}
        />
      </Combobox.Root>
    );
  }

  return (
    <Combobox.Root
      multiple
      collection={collection}
      value={value}
      inputValue={inputValue}
      disabled={disabled}
      open={open}
      openOnClick
      onOpenChange={({ open: next }) => setOpen(next)}
      onInputValueChange={({ inputValue: next }) =>
        handleInputValueChange(next)
      }
      onValueChange={({ value: next }) => handleValueChange(next)}
      scrollToIndexFn={handleScrollToIndexFn}
    >
      {value.length > 0 ? (
        <Box display="flex" flexWrap="wrap" gap="2" mb="2">
          {value.map((topicId) => {
            const topicName =
              names[topicId] ??
              items.find((item) => item.id === topicId)?.name ??
              topicId;
            return (
              <Badge
                key={topicId}
                colorPalette="green"
                size="sm"
                variant="surface"
                display="inline-flex"
                alignItems="center"
                gap="1"
              >
                {topicName}
                {removeLabel ? (
                  <IconButton
                    aria-label={
                      typeof removeLabel === 'function'
                        ? removeLabel(topicName)
                        : removeLabel
                    }
                    variant="ghost"
                    size="2xs"
                    disabled={disabled}
                    onClick={() =>
                      handleValueChange(value.filter((id) => id !== topicId))
                    }
                  >
                    <X />
                  </IconButton>
                ) : null}
              </Badge>
            );
          })}
        </Box>
      ) : null}
      {label ? <Combobox.Label>{label}</Combobox.Label> : null}
      <Combobox.Control>
        <Combobox.Input placeholder={placeholder} />
        <Combobox.IndicatorGroup>
          <Combobox.ClearTrigger />
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>
      <TopicPopup
        contentRef={contentRef}
        virtualizer={virtualizer}
        virtualItems={virtualItems}
        items={items}
        isFailed={query.isFailed}
        searchFailedLabel={searchFailedLabel}
        noResultsLabel={noResultsLabel}
        loadingLabel={loadingLabel}
        isFetchingNextPage={query.isFetchingNextPage}
      />
    </Combobox.Root>
  );
}

/**
 * The floating list of topics.
 *
 * The rows are absolutely positioned inside a spacer that has the full
 * height of the result, so the scrollbar reflects the whole list while
 * only the visible rows are mounted. The loader row is a plain element,
 * not an option: the researcher cannot select it and the keyboard skips
 * it.
 */
function TopicPopup({
  contentRef,
  virtualizer,
  virtualItems,
  items,
  isFailed,
  searchFailedLabel,
  noResultsLabel,
  loadingLabel,
  isFetchingNextPage,
}: {
  contentRef: React.RefObject<HTMLDivElement | null>;
  virtualizer: ReturnType<typeof useVirtualizer<HTMLDivElement, Element>>;
  virtualItems: ReturnType<
    ReturnType<
      typeof useVirtualizer<HTMLDivElement, Element>
    >['getVirtualItems']
  >;
  items: TopicOption[];
  isFailed: boolean;
  searchFailedLabel: string;
  noResultsLabel: string;
  loadingLabel: string;
  isFetchingNextPage: boolean;
}) {
  return (
    <Portal>
      <Combobox.Positioner>
        <Combobox.Content
          ref={contentRef}
          maxH="none"
          h="72"
          overflowY="auto"
          overflowX="hidden"
        >
          {items.length === 0 ? (
            <Box px="3" py="2" textStyle="sm" color="fg.muted">
              {isFailed ? searchFailedLabel : noResultsLabel}
            </Box>
          ) : (
            <Box
              position="relative"
              h={`${virtualizer.getTotalSize()}px`}
              w="full"
            >
              {virtualItems.map((virtualItem) => {
                const isLoader = virtualItem.index >= items.length;
                const style: CSSProperties = {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${virtualItem.size}px`,
                  transform: `translateY(${virtualItem.start}px)`,
                };

                if (isLoader) {
                  return (
                    <Box
                      key="loader"
                      style={style}
                      px="3"
                      display="flex"
                      alignItems="center"
                      textStyle="sm"
                      color="fg.muted"
                    >
                      {isFetchingNextPage ? loadingLabel : null}
                    </Box>
                  );
                }

                const topic = items[virtualItem.index];
                return (
                  <Combobox.Item
                    key={topic.id}
                    item={topic}
                    style={{
                      ...style,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    <Combobox.ItemText truncate>{topic.name}</Combobox.ItemText>
                    <Combobox.ItemIndicator />
                  </Combobox.Item>
                );
              })}
            </Box>
          )}
        </Combobox.Content>
      </Combobox.Positioner>
    </Portal>
  );
}
