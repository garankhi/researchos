'use client';

import { useMemo, useState } from 'react';
import {
  Box,
  Combobox,
  Field,
  Input,
  Portal,
  Text,
  createListCollection,
  type FieldRootProps,
} from '@chakra-ui/react';
import {
  useController,
  type Control,
  type FieldValues,
  type FieldPath,
} from 'react-hook-form';
import { useTranslations } from 'next-intl';

/**
 * One entry of a reference list.
 *
 * The three lists the affiliation form reads — the institutions, the
 * departments and the positions — have the same shape, so the picker
 * is written once against this shape.
 */
export interface ReferenceOption {
  id: string;
  name: string;
  /** A second line under the name, such as the city of an institution. */
  detail?: string | null;
}

/**
 * A picker over a reference list.
 *
 * The search runs against the server, so a term narrows a long list to
 * a handful of rows. A typed value is kept alongside the picked id,
 * because the lists are not exhaustive.
 */
export function ReferencePickerField<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  name,
  label,
  placeholder,
  helperText,
  options,
  selectedId,
  selectedLabel,
  onPick,
  onClear,
  onType,
  isLoading = false,
  isFailed = false,
  disabled = false,
  invalid = false,
  control,
}: {
  /** The form field the picked id lives in. */
  name: TName;
  /** The field's label. */
  label: string;
  /** The input's placeholder. */
  placeholder?: string;
  /** Shown under the field. */
  helperText?: string;
  /** The rows the list offers. */
  options: ReferenceOption[];
  /** The id the form currently holds. */
  selectedId: string | null;
  /** The name of the picked row, when it is not in the list. */
  selectedLabel?: string | null;
  /** Called with the picked id, or null when the pick is cleared. */
  onPick: (id: string | null) => void;
  /** Called when the pick is cleared. */
  onClear: () => void;
  /** Called with what the researcher typed, when it is not a pick. */
  onType: (text: string) => void;
  /** Whether the list is on its way. */
  isLoading?: boolean;
  /** Whether the list could not be reached. */
  isFailed?: boolean;
  /** Whether the field is read only. */
  disabled?: boolean;
  /** Whether the field is in error. */
  invalid?: boolean;
  /** The form's control. */
  control: Control<TValues>;
}) {
  const t = useTranslations('profile.affiliationsTab');
  const { field } = useController({ name, control, disabled });

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);

  const items = useMemo<ReferenceOption[]>(() => {
    if (
      selectedId &&
      selectedLabel &&
      !options.some((o) => o.id === selectedId)
    ) {
      return [{ id: selectedId, name: selectedLabel }, ...options];
    }
    return options;
  }, [options, selectedId, selectedLabel]);

  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (option) => option.name,
        itemToValue: (option) => option.id,
      }),
    [items],
  );

  return (
    <Field.Root invalid={invalid} disabled={disabled}>
      <Field.Label>{label}</Field.Label>
      <Combobox.Root
        collection={collection}
        value={selectedId ? [selectedId] : []}
        inputValue={inputValue}
        disabled={disabled}
        open={open}
        openOnClick
        onOpenChange={({ open: next }) => setOpen(next)}
        onInputValueChange={({ inputValue: next }) => {
          setInputValue(next);
          onType(next);
        }}
        onValueChange={({ value: next }) => {
          const chosen = next[0] ?? null;
          field.onChange(chosen);
          onPick(chosen);
          setInputValue('');
        }}
      >
        <Combobox.Control>
          <Combobox.Input placeholder={placeholder} />
          <Combobox.IndicatorGroup>
            <Combobox.ClearTrigger
              onClick={() => {
                field.onChange(null);
                onClear();
                setInputValue('');
              }}
            />
            <Combobox.Trigger />
          </Combobox.IndicatorGroup>
        </Combobox.Control>
        <Portal>
          <Combobox.Positioner>
            <Combobox.Content
              maxH="64"
              overflowY="auto"
              overflowX="hidden"
              p="1"
            >
              {items.length === 0 ? (
                <Box px="3" py="2" textStyle="sm" color="fg.muted">
                  {isFailed
                    ? t('searchFailed')
                    : isLoading
                      ? t('loading')
                      : t('noResults')}
                </Box>
              ) : (
                items.map((option) => (
                  <Combobox.Item
                    key={option.id}
                    item={option}
                    flex="none"
                    alignItems="flex-start"
                    gap="3"
                    px="3"
                    py="2"
                  >
                    <Box flex="1" minW="0">
                      <Combobox.ItemText truncate fontWeight="medium">
                        {option.name}
                      </Combobox.ItemText>
                      {option.detail ? (
                        <Text textStyle="xs" color="fg.muted" truncate>
                          {option.detail}
                        </Text>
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
      {helperText ? <Field.HelperText>{helperText}</Field.HelperText> : null}
    </Field.Root>
  );
}

/**
 * A read-only field that shows a value the platform owns.
 */
export function ReadOnlyField({
  label,
  value,
  helperText,
  wrapperProps,
}: {
  label: string;
  value: string | null;
  helperText?: string;
  /** Props for the `Field.Root` wrapper. */
  wrapperProps?: FieldRootProps;
}) {
  return (
    <Field.Root disabled {...wrapperProps}>
      <Field.Label>{label}</Field.Label>
      <Input value={value ?? ''} readOnly disabled />
      {helperText ? <Field.HelperText>{helperText}</Field.HelperText> : null}
    </Field.Root>
  );
}
