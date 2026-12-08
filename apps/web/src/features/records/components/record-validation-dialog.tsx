'use client';

import { useState } from 'react';
import { Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useWatch } from 'react-hook-form';
import { FormModal } from '@/components/ui/form-modal';
import { FormSelect, FormTextField } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordValidationMutations } from '../hooks/use-record-validation-mutations';
import {
  VALIDATION_TYPES,
  emptyRecordValidation,
  recordValidationSchema,
  requiresValidationEvidence,
  toRecordValidationPayload,
  type RecordValidationValues,
} from './record-validation-schema';

/**
 * The dialog that validates a record.
 *
 * The validator is not chosen here: the validator is whoever holds the
 * session, so the dialog says only what kind of check was performed and
 * what it looked at.
 *
 * Two kinds need the evidence — a supervisor check and a replication —
 * because both are claims that something was actually done. The other
 * three may stand on the validation itself.
 */
export function RecordValidationDialog({
  open,
  onClose,
  recordId,
}: {
  open: boolean;
  onClose: () => void;
  /** The record being validated. */
  recordId: string;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const { validate, isValidating } = useRecordValidationMutations({ recordId });

  const [submitError, setSubmitError] = useState<string>();

  async function submit(values: RecordValidationValues) {
    setSubmitError(undefined);

    try {
      await validate(toRecordValidationPayload(values));
      showSnackbar({ severity: 'success', message: t('validationAdded') });
      onClose();
    } catch (error) {
      setSubmitError(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('validationAddFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <FormModal<RecordValidationValues>
      open={open}
      onClose={onClose}
      title={t('validationDialogTitle')}
      description={t('validationDialogDesc')}
      submitLabel={t('validationSubmit')}
      resolver={zodResolver(recordValidationSchema)}
      defaultValues={emptyRecordValidation}
      onSubmit={submit}
      isSubmitting={isValidating}
      size="lg"
    >
      {submitError ? (
        <ErrorState title={t('validationAddFailed')} message={submitError} />
      ) : null}

      <Stack gap="4">
        <ValidationTypeField />

        <ValidationEvidenceField />

        <FormTextField
          name="note"
          label={t('validationNoteLabel')}
          helperText={t('validationNoteHint')}
          maxLength={2000}
        />
      </Stack>
    </FormModal>
  );
}

/**
 * The kind of check.
 *
 * The list is the API's vocabulary, so the screen offers exactly what
 * the backend accepts. Which of them the viewer may actually perform is
 * the backend's decision, and it refuses the rest.
 */
function ValidationTypeField() {
  const t = useTranslations('records.detail');

  return (
    <FormSelect
      name="validationType"
      label={t('validationTypeLabel')}
      helperText={t('validationTypeHint')}
    >
      {VALIDATION_TYPES.map((type) => (
        <option key={type} value={type}>
          {t(`validationType.${type}`)}
        </option>
      ))}
    </FormSelect>
  );
}

/**
 * What the check looked at.
 *
 * The field is required for the two kinds that stand on the record's own
 * claim, and optional for the rest — so the helper text changes with the
 * kind rather than the form carrying a rule the backend has to enforce
 * anyway.
 */
function ValidationEvidenceField() {
  const t = useTranslations('records.detail');
  const validationType = useWatch({ name: 'validationType' });
  const isRequired = requiresValidationEvidence(validationType);

  return (
    <FormTextField
      name="evidence"
      label={t('validationEvidenceLabel')}
      helperText={
        isRequired
          ? t('validationEvidenceRequiredHint')
          : t('validationEvidenceHint')
      }
      maxLength={4000}
      required={isRequired}
    />
  );
}
