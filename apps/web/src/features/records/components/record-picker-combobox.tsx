'use client';

import {
  useCallback,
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
  Text,
  createListCollection,
} from '@chakra-ui/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';
import { X } from 'lucide-react';
import { useDebouncedValue } from '@/features/taxonomy';
import {
  useRecordSearch,
  type RecordSearchOption,
} from '../hooks/use-record-search';

/** The height of one row in the popup, in pixels. */
const ROW_HEIGHT = 56;

/**
 * The picker that names the records a work reports.
 *
 * A paper usually rests on more than one result, so the picker adds to
 * the selection rather than replacing it, and the selection is shown as
 * chips above the input — the researcher reads what they picked without
 * reopening the list.
 *
 * The list is infinite and virtualized: the platform holds many
 * records, the researcher is looking for one, and a page-number control
 * would make them page through the list to find a word. The rows are
 * absolutely positioned inside a spacer with the full height of the
 * result, so the scrollbar reflects the whole list while only the
 * visible rows are mounted.
 *
 * The search reaches every record the caller MAY READ — their own,
 * their group's, their project's and the community's. A link names a
 * record, and the caller has to be able to read the one they name.
 */
export function RecordPickerCombobox({
  value,
  onChange,
  linkedIds = [],
  enabled = true,
  placeholder,
  noResultsLabel,
  searchFailedLabel,
  loadingLabel,
  linkedLabel,
  removeLabel,
}: {
  /** The ids of the selected records. */
  value: string[];
  /** Called with the next selection. */
  onChange: (recordIds: string[]) => void;
  /**
   * The records the work already reports.
   *
   * They are shown and marked, but they cannot be picked again — the
   * work already reports them.
   */
  linkedIds?: string[];
  /** Whether the picker may search at all. */
  enabled?: boolean;
  /** The input's placeholder. */
  placeholder: string;
  /** Shown when nothing matches the term. */
  noResultsLabel: string;
  /** Shown when the records cannot be reached. */
  searchFailedLabel: string;
  /** Shown while a page is on its way. */
  loadingLabel: string;
  /** The badge that marks a record the work already reports. */
  linkedLabel: string;
  /** The label of a chip's remove button. */
  removeLabel?: string | ((name: string) => string);
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);
  const search = useDebouncedValue(inputValue);

  const query = useRecordSearch({ search, enabled: open && enabled });

  /*
   * The titles of the records the researcher has seen.
   *
   * A picked record may fall out of the results of the current term,
   * and the combobox resolves a value's label through the collection —
   * so the collection has to keep the record, with its name. The titles
   * are kept as they are seen rather than as they are picked, because
   * a record is often picked the moment it is searched for.
   */
  const [knownTitles, setKnownTitles] = useState<Record<string, string>>({});

  useEffect(() => {
    if (query.records.length === 0) return;

    setKnownTitles((previous) => {
      const next = { ...previous };
      let changed = false;

      for (const record of query.records) {
        if (next[record.id] !== record.title) {
          next[record.id] = record.title;
          changed = true;
        }
      }

      return changed ? next : previous;
    });
  }, [query.records]);

  const items = useMemo<RecordSearchOption[]>(() => {
    const merged = new Map<string, RecordSearchOption>();
    for (const record of query.records) merged.set(record.id, record);
    for (const recordId of value) {
      if (!merged.has(recordId) && knownTitles[recordId]) {
        merged.set(recordId, {
          id: recordId,
          title: knownTitles[recordId],
          claim: null,
          visibility: '',
        });
      }
    }
    return [...merged.values()];
  }, [query.records, value, knownTitles]);

  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (record) => record.title,
        itemToValue: (record) => record.id,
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

  const linked = useMemo(() => new Set(linkedIds), [linkedIds]);

  /**
   * The name of a picked record, for the chip that stands for it.
   *
   * A picked record may have fallen out of the current results, so the
   * name is read from the titles the researcher has seen.
   */
  const nameOf = useCallback(
    (recordId: string) =>
      knownTitles[recordId] ??
      items.find((item) => item.id === recordId)?.title ??
      recordId,
    [knownTitles, items],
  );

  const handleValueChange = useCallback(
    (next: string[]) => {
      /*
       * A record the work already reports cannot be picked again, so
       * the combobox is told about the selection and the picker
       * refuses to offer it.
       */
      onChange(next.filter((recordId) => !linked.has(recordId)));
    },
    [linked, onChange],
  );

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

  return (
    <Combobox.Root
      multiple
      collection={collection}
      value={value}
      inputValue={inputValue}
      open={open}
      openOnClick
      onOpenChange={({ open: next }) => setOpen(next)}
      onInputValueChange={({ inputValue: next }) => {
        setInputValue(next);
        virtualizer.scrollToOffset(0);
      }}
      onValueChange={({ value: next }) => handleValueChange(next)}
      scrollToIndexFn={handleScrollToIndexFn}
    >
      {/*
       * The selection, as chips above the input.
       *
       * The input alone cannot say what was picked — it holds the term
       * the researcher is typing, not the records they chose. So the
       * picks stand above it as chips, each with a button that takes
       * that one record back out.
       */}
      {value.length > 0 ? (
        <Box display="flex" flexWrap="wrap" gap="2" mb="2">
          {value.map((recordId) => {
            const title = nameOf(recordId);

            return (
              <Badge
                key={recordId}
                colorPalette="green"
                size="sm"
                variant="surface"
                display="inline-flex"
                alignItems="center"
                gap="1"
                maxW="full"
              >
                <Box as="span" truncate>
                  {title}
                </Box>
                {removeLabel ? (
                  <IconButton
                    aria-label={
                      typeof removeLabel === 'function'
                        ? removeLabel(title)
                        : removeLabel
                    }
                    variant="ghost"
                    size="2xs"
                    onClick={() =>
                      handleValueChange(value.filter((id) => id !== recordId))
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

      <Combobox.Control>
        <Combobox.Input placeholder={placeholder} aria-label={placeholder} />
        <Combobox.IndicatorGroup>
          <Combobox.ClearTrigger />
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>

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
                {query.isFailed ? searchFailedLabel : noResultsLabel}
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

                  const record = items[virtualItem.index];
                  const isLinked = linked.has(record.id);

                  return (
                    <Combobox.Item
                      key={record.id}
                      item={record}
                      /*
                       * A record the work already reports cannot be
                       * picked again. The combobox has no `disabled`
                       * prop on an item, so the pick is refused in
                       * `onValueChange` — and the row says so with its
                       * badge and its dimmed ink.
                       */
                      style={{ ...style, opacity: isLinked ? 0.6 : 1 }}
                    >
                      <Box minW="0">
                        <Combobox.ItemText truncate fontWeight="medium">
                          {record.title}
                        </Combobox.ItemText>
                        {record.claim ? (
                          <Text
                            textStyle="xs"
                            color="fg.muted"
                            truncate
                            display="block"
                          >
                            {record.claim}
                          </Text>
                        ) : null}
                      </Box>
                      {isLinked ? (
                        <Badge variant="subtle" colorPalette="blue" px="2">
                          {linkedLabel}
                        </Badge>
                      ) : null}
                      <Combobox.ItemIndicator />
                    </Combobox.Item>
                  );
                })}
              </Box>
            )}
          </Combobox.Content>
        </Combobox.Positioner>
      </Portal>
    </Combobox.Root>
  );
}
