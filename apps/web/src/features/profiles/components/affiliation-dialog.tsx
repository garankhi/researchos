'use client';

import { useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { FormModal } from '@/components/ui/form-modal';
import { ErrorState } from '@/components/ui/feedback';
import {
  affiliationDefaults,
  affiliationFormSchema,
  toMonth,
  toYear,
  type AffiliationFormValues,
} from '../schemas/affiliation-form.schema';
import { AffiliationFormFields } from './affiliation-form-fields';

/**
 * The modal that adds or edits one stint.
 */
export function AffiliationDialog({
  open,
  onClose,
  affiliation,
  onSubmit,
  isSubmitting = false,
  submitError,
}: {
  /** Whether the modal is open. */
  open: boolean;
  /** Called when the modal asks to close. */
  onClose: () => void;
  /** The stint being edited, or null when one is being added. */
  affiliation: {
    id?: string;
    institutionRefId: string | null;
    departmentId: string | null;
    departmentName: string | null;
    positionId: string | null;
    positionName: string | null;
    startMonth: number | null;
    yearStart: number | null;
    endMonth: number | null;
    yearEnd: number | null;
    isCurrent: boolean;
    description: string | null;
  } | null;
  /**
   * Runs with the validated values.
   *
   * The caller owns the write, so the modal does not know whether it
   * is adding or editing.
   */
  onSubmit: (values: AffiliationFormValues) => void | Promise<void>;
  /** Whether the write is on its way. */
  isSubmitting?: boolean;
  /** The failure of the write, shown next to the form. */
  submitError?: string | null;
}) {
  const t = useTranslations('profile.affiliationsTab');

  const defaults = useMemo(
    () => affiliationDefaults(affiliation),
    [affiliation],
  );

  const { control, setValue } = useForm<AffiliationFormValues>({
    resolver: zodResolver(affiliationFormSchema),
    defaultValues: defaults,
  });

  return (
    <FormModal<AffiliationFormValues>
      open={open}
      onClose={onClose}
      title={affiliation?.id ? t('editTitle') : t('addTitle')}
      description={t('addDescription')}
      submitLabel={t('save')}
      resolver={zodResolver(affiliationFormSchema)}
      defaultValues={defaults}
      onSubmit={onSubmit}
      isSubmitting={isSubmitting}
      resetKey={affiliation?.id ?? 'new'}
    >
      {submitError ? (
        <ErrorState title={t('failed')} message={submitError} />
      ) : null}

      <AffiliationFormFields
        control={control as never}
        setValue={setValue as never}
      />
    </FormModal>
  );
}

/**
 * The payload the API expects, read from the form's values.
 */
export function toAffiliationPayload(values: AffiliationFormValues): {
  institutionRefId: string;
  departmentId: string | null;
  departmentName: string | null;
  positionId: string | null;
  positionName: string | null;
  startMonth: number | null;
  yearStart: number | null;
  endMonth: number | null;
  yearEnd: number | null;
  isCurrent: boolean;
  description: string | null;
} {
  return {
    institutionRefId: values.institutionRefId as string,
    departmentId: values.departmentId ?? null,
    departmentName: values.departmentName ?? null,
    positionId: values.positionId ?? null,
    positionName: values.positionName ?? null,
    startMonth: toMonth(values.startMonth),
    yearStart: toYear(values.yearStart),
    endMonth: toMonth(values.endMonth),
    yearEnd: toYear(values.yearEnd),
    isCurrent: values.isCurrent,
    description: values.description ?? null,
  };
}
