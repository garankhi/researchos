'use client';

import { useState } from 'react';
import { Box } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import type { ProfileAffiliationResponseDto } from '../types';
import { useProfileAffiliations } from '../hooks/use-profile-affiliations';
import type { AffiliationFormValues } from '../schemas/affiliation-form.schema';
import { AffiliationCard, type AffiliationCardEntry } from './affiliation-card';
import { AffiliationDialog, toAffiliationPayload } from './affiliation-dialog';

/**
 * The affiliation history of the researcher.
 *
 * The list is the caller's own, so it is read from the caller's
 * endpoints rather than from the profile of a user id. A visitor sees
 * the profile without it.
 */
export function ProfileAffiliationCard() {
  const t = useTranslations('profile.affiliationsTab');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();

  const {
    affiliations,
    isFailed,
    refetch,
    createAffiliation,
    updateAffiliation,
    removeAffiliation,
    isRemoving,
  } = useProfileAffiliations();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProfileAffiliationResponseDto | null>(
    null,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [removing, setRemoving] =
    useState<ProfileAffiliationResponseDto | null>(null);

  const openAdd = () => {
    setEditing(null);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const openEdit = (affiliation: ProfileAffiliationResponseDto) => {
    setEditing(affiliation);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const onSubmit = async (values: AffiliationFormValues) => {
    setSubmitError(null);

    try {
      const payload = toAffiliationPayload(values);

      if (editing) {
        await updateAffiliation(editing.id, payload);
      } else {
        await createAffiliation(payload);
      }

      showSnackbar({ message: t('saved'), severity: 'success' });
      setDialogOpen(false);
      await refetch();
    } catch (error) {
      const code = apiErrorCode(error);
      setSubmitError(
        code
          ? resolveErrorCode(tErrors, code, t('failed'), 'domain')
          : t('failed'),
      );
    }
  };

  const onConfirmRemove = async () => {
    if (!removing) return;

    try {
      await removeAffiliation(removing.id);
      showSnackbar({ message: t('removed'), severity: 'success' });
      setRemoving(null);
      await refetch();
    } catch (error) {
      const code = apiErrorCode(error);
      showSnackbar({
        message: code
          ? resolveErrorCode(tErrors, code, t('failed'), 'domain')
          : t('failed'),
        severity: 'error',
      });
    }
  };

  if (isFailed) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ErrorState
          title={t('failed')}
          message={t('failed')}
          onRetry={() => void refetch()}
        />
      </Box>
    );
  }

  const entries: AffiliationCardEntry[] = affiliations.map((affiliation) => ({
    key: affiliation.id,
    name: affiliation.name,
    logoUrl: affiliation.logoUrl,
    city: affiliation.city,
    countryCode: affiliation.countryCode,
    startMonth: affiliation.startMonth,
    yearStart: affiliation.yearStart,
    endMonth: affiliation.endMonth,
    yearEnd: affiliation.yearEnd,
    isCurrent: affiliation.isCurrent,
    positionName: affiliation.positionName,
    departmentName: affiliation.departmentName,
    description: affiliation.description,
  }));

  return (
    <>
      <AffiliationCard
        title={t('title')}
        entries={entries}
        emptyContent={
          <EmptyState title={t('emptyTitle')} message={t('emptyMessage')} />
        }
        labels={{
          editMode: t('editMode'),
          doneEditing: t('doneEditing'),
          add: t('add'),
          edit: t('edit'),
          remove: t('remove'),
        }}
        onAdd={openAdd}
        onEdit={(entry) => {
          const affiliation = affiliations.find(
            (item) => item.id === entry.key,
          );
          if (affiliation) openEdit(affiliation);
        }}
        onRemove={(entry) => {
          const affiliation = affiliations.find(
            (item) => item.id === entry.key,
          );
          if (affiliation) setRemoving(affiliation);
        }}
      />

      <AffiliationDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        affiliation={editing}
        onSubmit={onSubmit}
        submitError={submitError}
      />

      <ConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('removeTitle')}
        description={t('removeDescription')}
        confirmLabel={t('remove')}
        isConfirming={isRemoving}
        onConfirm={() => void onConfirmRemove()}
      />
    </>
  );
}
