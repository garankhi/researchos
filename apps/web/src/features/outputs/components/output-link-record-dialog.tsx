'use client';

import { useState } from 'react';
import { Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  RecordPickerCombobox,
  useOutputRecordLinkMutations,
} from '@/features/records';

/**
 * The dialog that names the records a work reports.
 *
 * The relation is many to many — a paper usually rests on several
 * results — so the dialog adds to the set rather than replacing it, and
 * a record the work already reports is marked and cannot be picked
 * again.
 *
 * The records offered are every record the caller may read: their
 * own, their group's, their project's and the community's. A link names
 * a record, and the caller has to be able to read the one they name.
 */
export function OutputLinkRecordDialog({
  open,
  onClose,
  outputId,
  expectedRevisionId,
  linkedIds,
}: {
  open: boolean;
  onClose: () => void;
  /** The work whose records are being changed. */
  outputId: string;
  /**
   * The release the link is written against.
   *
   * The link lives on the WORK, not on a revision, but the researcher has
   * to have observed the release they are acting on — otherwise a link
   * could be written against a release the researcher never saw. The
   * screen that opens the dialog already holds the work, so it passes
   * the release it is showing.
   */
  expectedRevisionId?: string | null;
  /** The records the work already reports. */
  linkedIds: string[];
}) {
  const t = useTranslations('outputs');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const links = useOutputRecordLinkMutations();

  const [selected, setSelected] = useState<string[]>([]);
  const [failure, setFailure] = useState<string>();

  async function submit() {
    if (!selected.length || !expectedRevisionId) return;
    setFailure(undefined);

    try {
      for (const recordId of selected) {
        await links.add(outputId, recordId, expectedRevisionId);
      }
      showSnackbar({
        severity: 'success',
        message: t('detail.linkRecordSuccess'),
      });
      setSelected([]);
      onClose();
    } catch (error) {
      setFailure(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('detail.linkRecordFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <ConfirmationModal
      open={open}
      onClose={onClose}
      title={t('detail.linkRecordTitle')}
      description={t('detail.linkRecordDesc')}
      size="lg"
      colorPalette="blue"
      confirmLabel={t('detail.linkRecordSubmit')}
      isConfirming={links.isAdding}
      isConfirmDisabled={!selected.length || !expectedRevisionId}
      onConfirm={() => void submit()}
      body={
        <Stack gap="3">
          {failure ? (
            <Text role="alert" textStyle="sm" color="fg.error">
              {failure}
            </Text>
          ) : null}

          <RecordPickerCombobox
            value={selected}
            onChange={setSelected}
            linkedIds={linkedIds}
            enabled={open}
            placeholder={t('detail.linkRecordPlaceholder')}
            noResultsLabel={t('detail.linkRecordNoResults')}
            searchFailedLabel={t('detail.linkRecordLoadFailed')}
            loadingLabel={t('detail.linkRecordLoading')}
            linkedLabel={t('detail.linkRecordAlreadyLinked')}
            removeLabel={(title) => t('detail.linkRecordRemove', { title })}
          />

          {/*
           * The picks are shown by the combobox itself: a multiple
           * combobox renders its values as tags in the input, so a second
           * list of them here would say the same thing twice.
           */}
        </Stack>
      }
    />
  );
}
