'use client';

import {
  useController,
  useFormContext,
  type Control,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { resolveErrorCode } from '@/utils/error-messages';
import { PeopleCombobox } from './people-combobox';

/**
 * The picker of a researcher, bound to a form field.
 *
 * The picker is single select: it holds the id of the picked
 * researcher, and it writes that id into the form field it is bound to.
 * The form therefore sends the id it has always sent — the uuid — and
 * the screen reads the name from the picker's own callback.
 *
 * The field is bound through `useController`, so the picked id is a
 * registered form value: it is validated, it is part of the submitted
 * values, and it is marked dirty, which is what enables the submit
 * button.
 *
 * @example
 * ```tsx
 * <PeopleComboboxField
 *   name="userId"
 *   container="group"
 *   containerId={groupId}
 *   label={t('researcher')}
 *   placeholder={t('searchResearcher')}
 *   searchFailedLabel={t('researcherSearchFailed')}
 *   noResultsLabel={t('noResearcherFound')}
 *   loadingLabel={t('searchingResearchers')}
 *   searchHintLabel={t('researcherSearchHint')}
 * />
 * ```
 */
export function PeopleComboboxField<
  TValues extends FieldValues = FieldValues,
  TName extends FieldPath<TValues> = FieldPath<TValues>,
>({
  name,
  control: controlProp,
  container,
  containerId,
  source = 'container',
  label,
  placeholder,
  searchFailedLabel,
  noResultsLabel,
  loadingLabel,
  searchHintLabel,
  disabled = false,
  onPicked,
}: {
  /** The form field the picked id is written to. */
  name: TName;
  /** The form's control. Taken from the surrounding form when absent. */
  control?: Control<TValues>;
  /** Where the people come from. */
  source?: 'container' | 'directory';
  /** The kind of container the person is added to. */
  container?: 'group' | 'project';
  /** The id of the group or the project. */
  containerId?: string | undefined;
  /** The label of the picker. */
  label?: string;
  /** The input's placeholder. */
  placeholder: string;
  /** Shown when the people cannot be reached. */
  searchFailedLabel: string;
  /** Shown when nothing matches the term. */
  noResultsLabel: string;
  /** Shown while the people are on their way. */
  loadingLabel: string;
  /** Shown while the term is too short to be a search. */
  searchHintLabel: string;
  /** Whether the picker is read only. */
  disabled?: boolean;
  /**
   * Called with the name of the picked researcher.
   *
   * A screen that shows the choice outside the picker — the roster of
   * a creation draft, for instance — needs the name, and the name does
   * not live in the form value.
   */
  onPicked?: (name: string) => void;
}) {
  const t = useTranslations('errors');
  const context = useFormContext<TValues>();
  const control = controlProp ?? context?.control;
  if (!control) {
    throw new Error(
      'PeopleComboboxField needs a control prop or a surrounding FormProvider.',
    );
  }

  const { field, fieldState } = useController({ name, control, disabled });

  /*
   * The message under the picker, when the form refused the value.
   *
   * The message is a code, so it is resolved through the catalog — the
   * reader sees a sentence in their own language.
   */
  const errorMessage = fieldState.error?.message
    ? resolveErrorCode(t, fieldState.error.message, t('unknown'), 'field')
    : undefined;

  const sourceProps =
    source === 'directory'
      ? ({ source: 'directory' } as const)
      : ({
          source: 'container',
          container: container ?? 'group',
          containerId,
        } as const);

  return (
    <PeopleCombobox
      {...sourceProps}
      value={field.value ? String(field.value) : null}
      onValueChange={(id, name) => {
        field.onChange(id ?? '', {
          shouldDirty: true,
          shouldValidate: true,
        });
        onPicked?.(name);
      }}
      label={label}
      placeholder={placeholder}
      searchFailedLabel={searchFailedLabel}
      noResultsLabel={noResultsLabel}
      loadingLabel={loadingLabel}
      searchHintLabel={searchHintLabel}
      disabled={disabled}
      errorMessage={errorMessage}
    />
  );
}
