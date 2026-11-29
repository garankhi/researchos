'use client';

import { Field } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  useController,
  type Control,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { SubfieldCombobox } from '@/features/taxonomy';

/**
 * The majors field of the profile form.
 *
 * ## Why the picker is not a select
 *
 * A researcher usually spans two or three majors, so the field has to
 * hold a set rather than a value. A native multi-select would work,
 * but the taxonomy holds a few hundred subfields and a native list of
 * that size is unusable on a phone — so the field is a combobox that
 * filters the list as the researcher types.
 *
 * ## Why the field is bound to the form
 *
 * The picker is controlled: the form owns the value, so the schema
 * validates it and the submit handler sends it. The component reads
 * the value out of the form rather than keeping it in local state,
 * which is what makes the chip list and the form agree after a reset.
 */
export function MajorPickerField<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  name,
  label,
  control,
  disabled,
  helperText,
  selectedNames,
}: {
  /** The form field the majors live in. */
  name: TName;
  /** The field's label. */
  label: string;
  /** The form's control, when the form is not the ambient provider. */
  control?: Control<TValues>;
  /** Whether the field is read only. */
  disabled?: boolean;
  /** Shown under the field. */
  helperText?: string;
  /** The name of each already-stored major, by id. */
  selectedNames?: Record<string, string>;
}) {
  const t = useTranslations('academic');
  const { field } = useController({ name, control, disabled });

  const value = Array.isArray(field.value) ? (field.value as string[]) : [];

  return (
    <Field.Root disabled={disabled}>
      <Field.Label>{label}</Field.Label>
      <SubfieldCombobox
        value={value}
        onValueChange={(next) => field.onChange(next)}
        placeholder={t('majorsPlaceholder')}
        searchFailedLabel={t('majorsSearchFailed')}
        noResultsLabel={t('majorsNoResults')}
        loadingLabel={t('majorsLoading')}
        removeLabel={t('majorsRemove')}
        selectedNames={selectedNames}
        disabled={disabled}
      />
      {helperText ? (
        <Field.HelperText>{helperText}</Field.HelperText>
      ) : null}
    </Field.Root>
  );
}
