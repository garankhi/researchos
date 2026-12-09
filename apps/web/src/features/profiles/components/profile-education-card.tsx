'use client';

import { Box } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { SkeletonResult } from 'boneyard-js';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import {
  getEducationControllerListQueryKey,
  useEducationControllerCreate,
  useEducationControllerList,
  useEducationControllerRemove,
  useEducationControllerUpdate,
} from '@/lib/api';
import type { EducationResponseDto, SaveEducationDto } from '@/lib/api/models';
import { AffiliationCard } from './affiliation-card';
import { EducationDialog } from './education-dialog';

const educationCardLayout: SkeletonResult = {
  name: 'profile-education-card',
  viewportWidth: 768,
  width: 635,
  height: 128,
  bones: [
    [0, 0, 22, 20, 0],
    [0, 56, 8, 40, 0],
    [12, 56, 40, 16, 0],
    [12, 82, 30, 14, 0],
    [12, 104, 32, 14, 0],
  ],
};

export function ProfileEducationCard() {
  const t = useTranslations('profile.education');
  const tDegree = useTranslations('academic.degree');
  const client = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const list = useEducationControllerList();
  const invalidate = () =>
    client.invalidateQueries({
      queryKey: getEducationControllerListQueryKey(),
    });
  const create = useEducationControllerCreate();
  const update = useEducationControllerUpdate();
  const remove = useEducationControllerRemove();
  const [editing, setEditing] = useState<
    EducationResponseDto | null | undefined
  >();
  const [removing, setRemoving] = useState<EducationResponseDto>();
  const [error, setError] = useState(false);

  async function save(data: SaveEducationDto) {
    setError(false);
    try {
      if (editing) await update.mutateAsync({ id: editing.id, data });
      else await create.mutateAsync({ data });
      await invalidate();
      setEditing(undefined);
      showSnackbar({ severity: 'success', message: t('saved') });
    } catch {
      setError(true);
    }
  }

  async function removeEntry() {
    if (!removing) return;
    try {
      await remove.mutateAsync({ id: removing.id });
      await invalidate();
      setRemoving(undefined);
      showSnackbar({ severity: 'success', message: t('removed') });
    } catch {
      showSnackbar({ severity: 'error', message: t('removeError') });
    }
  }

  if (list.isError && !list.data) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p="6">
        <ErrorState title={t('failed')} onRetry={() => void list.refetch()} />
      </Box>
    );
  }

  if (!list.data) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <DelayedSkeleton layout={educationCardLayout} />
      </Box>
    );
  }
  const entries = list.data;

  return (
    <>
      <AffiliationCard
        title={t('title')}
        entries={entries.map((entry) => ({
          key: entry.id,
          name: entry.institutionName,
          logoUrl: entry.logoUrl,
          countryCode: entry.countryCode,
          city: entry.cityCode,
          startMonth: entry.startMonth,
          yearStart: entry.startYear,
          endMonth: entry.endMonth,
          yearEnd: entry.endYear,
          isCurrent: entry.isCurrent,
          positionName: tDegree(entry.degreeLevel),
          departmentName: entry.fieldOfStudy,
          description: t(`modes.${entry.studyMode}`),
        }))}
        emptyContent={
          <EmptyState title={t('empty')} message={t('emptyHelp')} />
        }
        labels={{
          editMode: t('editMode'),
          doneEditing: t('done'),
          add: t('add'),
          edit: t('editTitle'),
          remove: t('remove'),
        }}
        onAdd={() => {
          setError(false);
          setEditing(null);
        }}
        onEdit={({ key }) => {
          setError(false);
          setEditing(entries.find(({ id }) => id === key));
        }}
        onRemove={({ key }) =>
          setRemoving(entries.find(({ id }) => id === key))
        }
      />
      {editing !== undefined && (
        <EducationDialog
          entry={editing}
          onClose={() => setEditing(undefined)}
          onSave={save}
          error={error}
          isSaving={create.isPending || update.isPending}
        />
      )}
      <ConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(undefined)}
        title={t('remove')}
        description={t('removeConfirm', {
          institution: removing?.institutionName ?? '',
        })}
        confirmLabel={t('remove')}
        isConfirming={remove.isPending}
        onConfirm={removeEntry}
      />
    </>
  );
}
