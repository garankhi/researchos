'use client';

import { useMemo, useState } from 'react';
import { Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useWatch } from 'react-hook-form';
import { useRecordsControllerFindAll } from '@/lib/api';
import { FormModal } from '@/components/ui/form-modal';
import { FormCheckbox, FormSelect, FormTextField } from '@/components/ui/form';
import { ErrorState, EmptyState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordLineageMutations } from '../hooks/use-record-lineage-mutations';
import {
  CUSTOM_INHERITANCE_TYPE,
  INHERITANCE_TYPE_SUGGESTIONS,
  emptyRecordLineage,
  recordLineageSchema,
  toRecordLineagePayload,
  type RecordLineageValues,
} from './record-lineage-schema';

/**
 * The dialog that adds an edge to a record's lineage.
 *
 * The edge names the record this one stands on — or declares this one a
 * root of the lineage, which is a claim as much as an edge is. The
 * inheritance type says what is taken from the predecessor; the three
 * suggestions cover the common cases, and the researcher may write their
 * own because the backend accepts any word.
 */
export function RecordLineageDialog({
  open,
  onClose,
  recordId,
}: {
  open: boolean;
  onClose: () => void;
  /** The record the edge is added to. */
  recordId: string;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const { create, isCreating } = useRecordLineageMutations({ recordId });

  const [submitError, setSubmitError] = useState<string>();

  const query = useRecordsControllerFindAll(
    { limit: 100 },
    {
      query: {
        enabled: open,
        staleTime: 60 * 1000,
      },
    },
  );

  /*
   * The records the researcher may read, minus this one.
   *
   * The backend refuses a self-link with `record_lineage_self_link`, so
   * the record itself is not offered — offering it would offer
   * something that cannot be submitted.
   */
  const candidates = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter((record) => record.id !== recordId)
        .map((record) => ({ id: record.id, title: record.title })),
    [query.data, recordId],
  );

  const isLoading = query.isPending && query.fetchStatus !== 'idle';

  async function submit(values: RecordLineageValues) {
    setSubmitError(undefined);

    try {
      await create(toRecordLineagePayload(values));
      showSnackbar({ severity: 'success', message: t('lineageAdded') });
      onClose();
    } catch (error) {
      setSubmitError(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('lineageAddFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <FormModal<RecordLineageValues>
      open={open}
      onClose={onClose}
      title={t('lineageDialogTitle')}
      description={t('lineageDialogDesc')}
      submitLabel={t('lineageAddSubmit')}
      resolver={zodResolver(recordLineageSchema)}
      defaultValues={emptyRecordLineage}
      onSubmit={submit}
      isSubmitting={isCreating}
      size="lg"
    >
      {submitError ? (
        <ErrorState title={t('lineageAddFailed')} message={submitError} />
      ) : null}

      <Stack gap="4">
        {isLoading ? (
          <Text textStyle="sm" color="fg.muted">
            {t('lineageCandidatesLoading')}
          </Text>
        ) : null}

        {!isLoading && query.isError ? (
          <ErrorState
            title={t('lineageCandidatesLoadFailed')}
            onRetry={() => void query.refetch()}
          />
        ) : null}

        {!isLoading && !query.isError && candidates.length === 0 ? (
          <EmptyState
            title={t('lineageCandidatesEmptyTitle')}
            message={t('lineageCandidatesEmptyMessage')}
          />
        ) : null}

        <LineagePredecessorField candidates={candidates} />

        <FormCheckbox
          name="isRoot"
          label={t('lineageRootLabel')}
          helperText={t('lineageRootHint')}
        />

        <InheritanceTypeField />
      </Stack>
    </FormModal>
  );
}

/**
 * The picker of the record this one stands on.
 *
 * The field disappears when the record is declared a root: a root has
 * no predecessor, and offering the picker anyway would ask a question
 * the answer to which is already given.
 */
function LineagePredecessorField({
  candidates,
}: {
  candidates: { id: string; title: string }[];
}) {
  const t = useTranslations('records.detail');
  const isRoot = useWatch({ name: 'isRoot' });

  if (isRoot) return null;

  return (
    <FormSelect
      name="predecessorRecordId"
      label={t('lineagePredecessorLabel')}
      helperText={t('lineagePredecessorHint')}
    >
      <option value="">{t('lineagePredecessorChoose')}</option>
      {candidates.map((candidate) => (
        <option key={candidate.id} value={candidate.id}>
          {candidate.title}
        </option>
      ))}
    </FormSelect>
  );
}

/**
 * What the successor inherits from the predecessor.
 *
 * The three suggestions are offered as a select, and the fourth option
 * opens a free-text field: the backend accepts any word up to a hundred
 * characters, so the list is a starting point rather than a limit.
 */
function InheritanceTypeField() {
  const t = useTranslations('records.detail');
  const choice = useWatch({ name: 'inheritanceTypeChoice' });
  const isCustom = choice === CUSTOM_INHERITANCE_TYPE;

  return (
    <Stack gap="4">
      <FormSelect
        name="inheritanceTypeChoice"
        label={t('lineageInheritance.label')}
      >
        {INHERITANCE_TYPE_SUGGESTIONS.map((suggestion) => (
          <option key={suggestion} value={suggestion}>
            {t(`lineageInheritance.${suggestion}`)}
          </option>
        ))}
        <option value={CUSTOM_INHERITANCE_TYPE}>
          {t('lineageInheritance.custom')}
        </option>
      </FormSelect>

      {isCustom ? (
        <FormTextField
          name="customInheritanceType"
          label={t('lineageInheritance.customLabel')}
          maxLength={100}
        />
      ) : null}
    </Stack>
  );
}
