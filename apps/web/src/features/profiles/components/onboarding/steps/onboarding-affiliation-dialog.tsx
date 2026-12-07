'use client';

import { useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { FormModal } from '@/components/ui/form-modal';
import type { InstitutionResponseDto } from '@/lib/api/models';
import {
  affiliationDefaults,
  prefilledAffiliationFormSchema,
  type AffiliationFormValues,
} from '../../../schemas/affiliation-form.schema';
import { AffiliationFormFields } from '../../affiliation-form-fields';

/**
 * The modal that edits one stint of the onboarding timeline.
 *
 * The institution is optional here: a stint the platform prefilled
 * already has one, and the prefilled row stands until the researcher
 * says otherwise.
 */
export function OnboardingAffiliationDialog({
  open,
  onClose,
  values,
  onSubmit,
}: {
  /** Whether the modal is open. */
  open: boolean;
  /** Called when the modal asks to close. */
  onClose: () => void;
  /** The stint being edited, or null when one is being added. */
  values: AffiliationFormValues | null;
  /** Called with the edited stint. */
  onSubmit: (values: AffiliationFormValues) => void;
}) {
  const t = useTranslations('onboarding.profileStep.affiliations');

  const defaults = useMemo(() => affiliationDefaults(values), [values]);

  const { control, setValue } = useForm<AffiliationFormValues>({
    resolver: zodResolver(prefilledAffiliationFormSchema),
    defaultValues: defaults,
  });

  return (
    <FormModal<AffiliationFormValues>
      open={open}
      onClose={onClose}
      title={values?.institutionId ? t('editTitle') : t('addTitle')}
      description={t('description')}
      submitLabel={t('save')}
      resolver={zodResolver(prefilledAffiliationFormSchema)}
      defaultValues={defaults}
      onSubmit={onSubmit}
      resetKey={values?.institutionId ?? 'new'}
    >
      <AffiliationFormFields
        control={control as never}
        setValue={setValue as never}
        onInstitutionPick={(institution: InstitutionResponseDto | null) => {
          if (!institution) {
            return;
          }

          setValue('name', institution.name);
          setValue('institutionRor', institution.ror);
        }}
      />
    </FormModal>
  );
}
