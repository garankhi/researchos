'use client';

import { useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Combobox,
  IconButton,
  Portal,
  createListCollection,
} from '@chakra-ui/react';
import { X } from 'lucide-react';
import { useSubfields } from '../hooks/use-subfields';

/**
 * A picker for the researcher's majors.
 *
 * ## What a major is
 *
 * A *major* is a research subfield the researcher is qualified in —
 * the "lĩnh vực chuyên môn". It is not the same thing as a research
 * interest: the interests are the topics the researcher is currently
 * curious about, and they change; the majors are the fields they were
 * trained in, and they are what a colleague reads to find out what
 * they can be asked about.
 *
 * ## Why the list is filtered on the client
 *
 * The subfields are a few hundred rows and they change rarely, so the
 * whole list is loaded once and filtered as the researcher types. A
 * request per keystroke would be slower and would make the result
 * depend on the server's paging.
 */
export function SubfieldCombobox({
  value,
  onValueChange,
  placeholder,
  searchFailedLabel,
  noResultsLabel,
  loadingLabel,
  removeLabel,
  selectedNames,
  disabled = false,
}: {
  /** The selected subfield ids. */
  value: string[];
  /** Called with the next selection. */
  onValueChange: (value: string[], names: Record<string, string>) => void;
  /** The input's placeholder. */
  placeholder?: string;
  /** Shown when the taxonomy cannot be reached. */
  searchFailedLabel: string;
  /** Shown when nothing matches the term. */
  noResultsLabel: string;
  /** Shown while the list is on its way. */
  loadingLabel: string;
  /** The label of a chip's remove button. */
  removeLabel?: string;
  /**
   * The name of each selected subfield, by subfield id.
   *
   * A major stored last year may no longer be in the active taxonomy,
   * so the name has to come from the caller rather than from the list.
   */
  selectedNames?: Record<string, string>;
  /** Whether the picker is read only. */
  disabled?: boolean;
}) {
  const { subfields, isLoading, isFailed } = useSubfields();
  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);

  /*
   * The names of the picked subfields, kept as they are picked.
   *
   * A picked subfield falls out of the filtered list as soon as the
   * researcher types the next term, and the combobox resolves a value's
   * label through the collection — so the collection has to keep it,
   * with its name.
   */
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});

  const names = useMemo<Record<string, string>>(
    () => ({ ...selectedNames, ...pickedNames }),
    [selectedNames, pickedNames],
  );

  const filtered = useMemo(() => {
    const term = inputValue.trim().toLowerCase();
    if (!term) return subfields;
    return subfields.filter(
      (subfield) =>
        subfield.name.toLowerCase().includes(term) ||
        subfield.nameEn.toLowerCase().includes(term) ||
        subfield.fieldName.toLowerCase().includes(term),
    );
  }, [subfields, inputValue]);

  const items = useMemo(() => {
    const merged = new Map<string, (typeof subfields)[number]>();
    for (const subfield of filtered) merged.set(subfield.id, subfield);
    for (const subfieldId of value) {
      if (!merged.has(subfieldId) && names[subfieldId]) {
        merged.set(subfieldId, {
          id: subfieldId,
          name: names[subfieldId],
          nameEn: names[subfieldId],
          fieldName: '',
        });
      }
    }
    return [...merged.values()];
  }, [filtered, value, names]);

  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (subfield) => subfield.name,
        itemToValue: (subfield) => subfield.id,
      }),
    [items],
  );

  const handleValueChange = (next: string[]) => {
    const nextNames = { ...names };
    for (const subfieldId of next) {
      const subfield = items.find((candidate) => candidate.id === subfieldId);
      if (subfield) nextNames[subfield.id] = subfield.name;
    }
    setPickedNames(nextNames);
    onValueChange(next, nextNames);
  };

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
      onInputValueChange={({ inputValue: next }) => setInputValue(next)}
      onValueChange={({ value: next }) => handleValueChange(next)}
    >
      {value.length > 0 ? (
        <Box display="flex" flexWrap="wrap" gap="2" mb="2">
          {value.map((subfieldId) => (
            <Badge
              key={subfieldId}
              colorPalette="green"
              size="sm"
              variant="surface"
              display="inline-flex"
              alignItems="center"
              gap="1"
            >
              {names[subfieldId] ?? subfieldId}
              {removeLabel ? (
                <IconButton
                  aria-label={removeLabel}
                  variant="ghost"
                  size="2xs"
                  disabled={disabled}
                  onClick={() =>
                    handleValueChange(value.filter((id) => id !== subfieldId))
                  }
                >
                  <X />
                </IconButton>
              ) : null}
            </Badge>
          ))}
        </Box>
      ) : null}
      <Combobox.Control>
        <Combobox.Input placeholder={placeholder} />
        <Combobox.IndicatorGroup>
          <Combobox.ClearTrigger />
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>
      <Portal>
        <Combobox.Positioner>
          <Combobox.Content maxH="72" overflowY="auto" overflowX="hidden" p="1">
            {items.length === 0 ? (
              <Box flex="none" px="3" py="2" textStyle="sm" color="fg.muted">
                {isFailed
                  ? searchFailedLabel
                  : isLoading
                    ? loadingLabel
                    : noResultsLabel}
              </Box>
            ) : (
              items.map((subfield) => (
                <Combobox.Item
                  key={subfield.id}
                  item={subfield}
                  /*
                   * The list is a column flexbox, and Chakra's item
                   * recipe grows and shrinks its children along the
                   * column axis. With a few hundred rows the shrink
                   * wins: every row collapses to its padding alone and
                   * the text is clipped away. `flex="none"` keeps each
                   * row at its natural height.
                   */
                  flex="none"
                  alignItems="flex-start"
                  gap="3"
                  px="3"
                  py="2"
                >
                  <Box flex="1" minW="0">
                    <Combobox.ItemText truncate fontWeight="medium">
                      {subfield.name}
                    </Combobox.ItemText>
                    {subfield.fieldName ? (
                      <Box fontSize="xs" color="fg.muted" truncate>
                        {subfield.fieldName}
                      </Box>
                    ) : null}
                  </Box>
                  <Combobox.ItemIndicator />
                </Combobox.Item>
              ))
            )}
          </Combobox.Content>
        </Combobox.Positioner>
      </Portal>
    </Combobox.Root>
  );
}
