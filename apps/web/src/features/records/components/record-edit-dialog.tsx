'use client';

import { useState } from 'react';
import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useFormContext, useWatch } from 'react-hook-form';
import { FormModal } from '@/components/ui/form-modal';
import { ErrorState } from '@/components/ui/feedback';
import {
  FormCheckbox,
  FormTextarea,
  FormTextField,
} from '@/components/ui/form';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordLifecycle } from '../hooks/use-record-lifecycle';
import type { RecordDetail } from '../types';
import {
  recordDetailsSchema,
  type RecordDetailsValues,
} from './record-details-fields';

/**
 * The dialog that edits the knowledge of a finding.
 *
 * The container is not in the dialog: the group, the project and the
 * topic are fixed at creation, so there is nothing to change here. The
 * audience is a separate concern and has its own entry in the menu.
 *
 * The fields are the same ones the creation form asks for, so the
 * researcher writes a record the same way whether they are writing it
 * for the first time or correcting it.
 */
export function RecordEditDialog({
  open,
  record,
  onClose,
}: {
  open: boolean;
  record: RecordDetail;
  onClose: () => void;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const lifecycle = useRecordLifecycle();
  const [submitError, setSubmitError] = useState<string>();

  async function save(values: RecordDetailsValues) {
    setSubmitError(undefined);
    try {
      await lifecycle.update(record.id, {
        title: values.title.trim(),
        problemStatement: values.problemStatement.trim() || null,
        researchQuestions: values.researchQuestions.map((question) =>
          question.trim(),
        ),
        claim: values.claim.trim() || null,
        evidence: values.evidence.trim() || null,
        methodology: values.methodology.trim() || null,
        finding: values.finding.trim() || null,
        evidenceOfAiUse: values.evidenceOfAiUse,
        // The disclosure fields only exist while the tick is given, so
        // what was typed before it was unchecked is not a disclosure.
        aiTaskDescription: values.evidenceOfAiUse
          ? values.aiTaskDescription.trim() || null
          : null,
        aiContributionSummary: values.evidenceOfAiUse
          ? values.aiContributionSummary.trim() || null
          : null,
        humanDecisionPoints: values.evidenceOfAiUse
          ? values.humanDecisionPoints.trim() || null
          : null,
        visibility: record.visibility,
      });
      showSnackbar({ severity: 'success', message: t('editSaved') });
      onClose();
    } catch (error) {
      const fieldErrors = apiFieldErrorCodes(error) ?? {};
      const firstField = Object.values(fieldErrors).flat()[0];
      setSubmitError(
        resolveErrorCode(
          tErrors,
          firstField ?? apiErrorCode(error),
          t('editFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <FormModal<RecordDetailsValues>
      open={open}
      onClose={onClose}
      title={t('editTitle')}
      description={t('editDescription')}
      submitLabel={t('editSave')}
      resolver={zodResolver(recordDetailsSchema)}
      defaultValues={{
        title: record.title,
        problemStatement: record.problemStatement ?? '',
        researchQuestions: [...record.researchQuestions],
        claim: record.claim ?? '',
        evidence: record.evidence ?? '',
        methodology: record.methodology ?? '',
        finding: record.finding ?? '',
        evidenceOfAiUse: record.evidenceOfAiUse,
        aiTaskDescription: record.aiTaskDescription ?? '',
        aiContributionSummary: record.aiContributionSummary ?? '',
        humanDecisionPoints: record.humanDecisionPoints ?? '',
      }}
      onSubmit={save}
      isSubmitting={lifecycle.isUpdating}
      resetKey={record.id}
      size="xl"
    >
      {submitError ? (
        <ErrorState title={t('editFailed')} message={submitError} />
      ) : null}

      <Stack gap="5">
        <FormTextField
          name="title"
          label={t('titleLabel')}
          maxLength={500}
          variant="subtle"
          required
        />

        <FormTextarea
          name="problemStatement"
          label={t('problemStatementLabel')}
          maxLength={20_000}
          minH="20"
          variant="subtle"
        />

        <EditResearchQuestions />

        <FormTextarea
          name="claim"
          label={t('claimLabel')}
          maxLength={20_000}
          minH="20"
          variant="subtle"
        />

        <FormTextarea
          name="evidence"
          label={t('evidenceLabel')}
          maxLength={20_000}
          minH="20"
          variant="subtle"
        />

        <FormTextarea
          name="methodology"
          label={t('methodologyLabel')}
          maxLength={20_000}
          minH="20"
          variant="subtle"
        />

        <FormTextarea
          name="finding"
          label={t('findingLabel')}
          maxLength={20_000}
          minH="20"
          variant="subtle"
        />

        <Box borderTopWidth="1px" pt="4">
          <Stack gap="4">
            <Text fontWeight="bold">{t('aiDisclosureLabel')}</Text>
            <FormCheckbox
              name="evidenceOfAiUse"
              label={t('evidenceOfAiUseLabel')}
            />
            <EditAiDisclosureFields />
          </Stack>
        </Box>
      </Stack>
    </FormModal>
  );
}

/**
 * The research questions, edited in place.
 *
 * The list grows one line at a time, the same way it does on the
 * creation form.
 */
function EditResearchQuestions() {
  const t = useTranslations('records.detail');
  const { control, setValue } = useFormContext<RecordDetailsValues>();
  const questions = useWatch({ control, name: 'researchQuestions' });

  return (
    <Stack gap="3">
      <Text textStyle="sm" fontWeight="bold">
        {t('researchQuestionsLabel')}
      </Text>
      {questions.map((_question, index) => (
        <Stack key={index} gap="1">
          <FormTextField
            control={control}
            name={`researchQuestions.${index}` as const}
            id={`edit-research-question-${index}`}
            label={t('researchQuestionLabel', { number: index + 1 })}
            maxLength={1_000}
            variant="subtle"
          />
        </Stack>
      ))}
      <Flex gap="2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setValue('researchQuestions', [...questions, ''], {
              shouldValidate: false,
            })
          }
        >
          {t('addQuestion')}
        </Button>
        {questions.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setValue('researchQuestions', questions.slice(0, -1), {
                shouldValidate: false,
              })
            }
          >
            {t('removeQuestion')}
          </Button>
        ) : null}
      </Flex>
    </Stack>
  );
}

/**
 * The three fields that explain the AI's part.
 *
 * They only matter once the tick is given, so they are hidden until it
 * is — the same rule the creation form follows.
 */
function EditAiDisclosureFields() {
  const t = useTranslations('records.detail');
  const { control } = useFormContext<RecordDetailsValues>();
  const evidenceOfAiUse = useWatch({ control, name: 'evidenceOfAiUse' });

  if (!evidenceOfAiUse) return null;

  return (
    <Stack gap="4">
      <FormTextarea
        control={control}
        name="aiTaskDescription"
        label={t('aiTaskDescriptionLabel')}
        maxLength={5_000}
        minH="16"
        variant="subtle"
      />
      <FormTextarea
        control={control}
        name="aiContributionSummary"
        label={t('aiContributionSummaryLabel')}
        maxLength={5_000}
        minH="16"
        variant="subtle"
      />
      <FormTextarea
        control={control}
        name="humanDecisionPoints"
        label={t('humanDecisionPointsLabel')}
        maxLength={5_000}
        minH="16"
        variant="subtle"
      />
    </Stack>
  );
}
