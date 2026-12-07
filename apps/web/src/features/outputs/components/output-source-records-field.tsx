'use client';

import { useMemo, useState } from 'react';
import {
  Badge,
  Box,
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
import { useRecordsControllerFindAll } from '@/lib/api';
import type { RecordResponseDto } from '@/lib/api/models';

/**
 * One finding the picker offers.
 */
export type SourceRecordOption = {
  /** The id of the finding. */
  id: string;
  /** The title of the finding. */
  title: string;
  /** The lifecycle stage of the finding. */
  status: string;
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
 * The findings the caller may read, as the picker offers them.
 *
 * The list is the findings visible to the caller: their own, the ones of a
 * group or a project they belong to, and the community findings. The
 * backend refuses a link to a finding the caller may not read, so offering
 * one would be offering something that cannot be submitted.
 */
export function useSourceRecordOptions({
  enabled = true,
}: {
  /** Whether the list is fetched at all. */
  enabled?: boolean;
} = {}) {
  const query = useRecordsControllerFindAll(
    { limit: 100 },
    {
      query: {
        enabled,
        staleTime: 60 * 1000,
      },
    },
  );

  const records = useMemo(
    () => toSourceRecordOptions(query.data?.items ?? []),
    [query.data],
  );

  const isLoading = query.isPending && query.fetchStatus !== 'idle';

  return {
    records,
    isLoading,
    isFailed: query.isError,
    refetch: () => void query.refetch(),
  };
}

/**
 * The picker that names the findings a work reports.
 *
 * A paper usually rests on more than one result, so the picker adds to the
 * selection rather than replacing it: each finding is a chip, and each
 * chip can be removed on its own.
 *
 * The picker is the combobox the byline uses: a text field with a
 * floating list of findings. The list is portalled so it floats over the
 * panel instead of being clipped by it.
 *
 * The states that are not a list of findings — the list is on its way, the
 * request failed, the researcher has no findings yet — are said in the
 * field itself rather than in the popup. A listbox that holds no option is
 * not a listbox, so the popup is only drawn when there is something to
 * choose.
 *
 * @example
 * ```tsx
 * <OutputSourceRecordsField
 *   value={field.value}
 *   onChange={field.onChange}
 * />
 * ```
 */
export function OutputSourceRecordsField({
  value,
  onChange,
}: {
  /** The ids of the selected findings. */
  value?: string[];
  /** Called with the next selection. */
  onChange: (recordIds: string[]) => void;
}) {
  const t = useTranslations('articleDetails');
  const common = useTranslations('common');
  const { records, isLoading, isFailed, refetch } = useSourceRecordOptions();

  /*
   * The names of the selected findings.
   *
   * A selection made before a refetch may fall out of the results, and
   * the name of a picked finding has to survive that — the chip of a
   * picked finding would otherwise show its id.
   */
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});

  const selected = useMemo(() => {
    const ids = value ?? [];
    return ids.map((id) => {
      const record = records.find((candidate) => candidate.id === id);
      const name = record?.title ?? pickedNames[id];
      return { id, name: name ?? '' };
    });
  }, [records, pickedNames, value]);

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);

  const collection = useMemo(
    () =>
      createListCollection({
        items: records,
        itemToString: (record) => record.title,
        itemToValue: (record) => record.id,
      }),
    [records],
  );

  const selectedIds = useMemo(() => new Set(value ?? []), [value]);

  function pick(record: SourceRecordOption) {
    setPickedNames((previous) => ({
      ...previous,
      [record.id]: record.title,
    }));
    onChange([...(value ?? []), record.id]);
    setInputValue('');
    setOpen(false);
  }

  function clear(id: string) {
    onChange((value ?? []).filter((selectedId) => selectedId !== id));
  }

  /*
   * The reason the field cannot offer anything, when there is nothing
   * to offer. It is said in the field, not in the popup: a popup with
   * no option in it is not a list of choices.
   */
  const notice = isFailed
    ? t('sourceRecordsLoadFailed')
    : isLoading
      ? t('loadingSourceRecords')
      : records.length === 0
        ? t('noSourceRecords')
        : undefined;

  /*
   * The popup is only opened when there is something to choose.
   *
   * A listbox with no option in it is not a list of choices, and an
   * input that points at a listbox that is not there is a broken
   * reference for a screen reader. So the field stays closed until the
   * findings have arrived.
   */
  const canOffer = records.length > 0;

  return (
    <Field.Root invalid={false}>
      <Field.Label>{t('sourceRecords')}</Field.Label>
      <Stack w="full" gap="2">
        {selected.length > 0 ? (
          <Flex gap="2" wrap="wrap">
            {selected.map((record) => (
              <Flex
                key={record.id}
                align="center"
                gap="2"
                bg="bg.subtle"
                px="2"
                py="1"
                borderWidth="1px"
              >
                <Text textStyle="xs" overflowWrap="anywhere">
                  {record.name}
                </Text>
                <IconButton
                  type="button"
                  size="2xs"
                  variant="ghost"
                  aria-label={t('clearSourceRecord', { name: record.name })}
                  onClick={() => clear(record.id)}
                >
                  <X />
                </IconButton>
              </Flex>
            ))}
          </Flex>
        ) : null}
        <Combobox.Root
          collection={collection}
          variant="subtle"
          open={open && canOffer}
          openOnClick
          value={[]}
          selectionBehavior="replace"
          inputValue={inputValue}
          onOpenChange={({ open: next }) => setOpen(next && canOffer)}
          onInputValueChange={({ inputValue: next }) => setInputValue(next)}
          onValueChange={({ value: next }) => {
            const record = records.find(
              (candidate) => candidate.id === next[0],
            );
            if (record) pick(record);
          }}
        >
          <Combobox.Control>
            <Combobox.Input
              placeholder={t('sourceRecordsPlaceholder')}
              aria-label={t('sourceRecordsPlaceholder')}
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
                  {records.map((record) => (
                    <Combobox.Item
                      key={record.id}
                      item={record}
                      flex="none"
                      alignItems="center"
                      gap="3"
                      px="3"
                      py="2"
                    >
                      <Combobox.ItemText truncate fontWeight="medium">
                        {record.title}
                      </Combobox.ItemText>
                      {selectedIds.has(record.id) ? (
                        <Badge variant="subtle" colorPalette="blue" px="2">
                          {t('sourceRecordAlreadyLinked')}
                        </Badge>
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
        <Box>
          <Text textStyle="xs" color="fg.muted">
            {t('sourceRecordsHint')}
          </Text>
        </Box>
      </Stack>
    </Field.Root>
  );
}

/**
 * The record rows the picker offers.
 *
 * Exported for the tests: the mapping from the API's rows to the
 * picker's options is the part that decides which findings are offered.
 *
 * The generated model types a nullable field as a record, so the values
 * are read through `asText`: a title that is not a string is no title.
 */
export function toSourceRecordOptions(
  records: RecordResponseDto[],
): SourceRecordOption[] {
  return records.map((record) => ({
    id: record.id,
    title: asText(record.title) ?? '',
    status: record.recordStatus,
  }));
}
