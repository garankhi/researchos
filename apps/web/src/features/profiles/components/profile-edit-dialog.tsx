'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormSelect, FormTextarea, FormTextField } from '@/components/ui/form';
import { FormModal } from '@/components/ui/form-modal';
import { ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import {
  AcademicDegree,
  AcademicRank,
  academicDegreeValues,
  academicRankValues,
} from '@researchos/academic';
import {
  availabilityStatusValues,
  profileFormSchema,
  type ProfileFormValues,
} from '../schemas/profile-form.schema';
import { useUpdateProfile } from '../hooks/use-update-profile';
import { MajorPickerField } from './major-picker-field';
import { ProfileAvatarEditor } from './profile-avatar-editor';
import type { ProfileResponseDto } from '../types';

/**
 * The form's initial values, read from the profile.
 *
 * The dialog opens on one profile at a time, so the values are read once
 * when the form is created and again whenever the dialog is reset.
 *
 * The rank and the degree are stored codes, so they are prefilled with
 * the codes rather than with labels — a label would not survive the
 * round trip through the select.
 */
function profileDefaults(profile: ProfileResponseDto): ProfileFormValues {
  return {
    fullName: profile.fullName ?? '',
    departmentUnit: profile.departmentUnit ?? '',
    academicRank: (profile.academicRank ?? AcademicRank.NONE) as AcademicRank,
    academicDegree: (profile.academicDegree ??
      AcademicDegree.NONE) as AcademicDegree,
    majorIds: (profile.majors ?? []).map((major) => major.id),
    bio: profile.bio ?? '',
    availabilityStatus: profile.availabilityStatus ?? 'OPEN_FOR_COLLABORATION',
    googleScholarUrl: profile.googleScholarUrl ?? '',
    scopusAuthorId: profile.scopusAuthorId ?? '',
  };
}

export function ProfileEditDialog({
  open,
  onClose,
  profile,
}: {
  open: boolean;
  onClose: () => void;
  profile: ProfileResponseDto;
}) {
  const t = useTranslations('profile');
  const tAvailability = useTranslations('profile.availability');
  const tAcademic = useTranslations('academic');
  const tCommon = useTranslations('common');
  const { showSnackbar } = useSnackbar();
  const updateProfile = useUpdateProfile();
  const [submitError, setSubmitError] = useState<string | null>(null);

  /*
   * The names of the majors that are already stored.
   *
   * The picker filters the taxonomy itself, so a major that is no
   * longer active would lose its name. The stored names are handed to
   * the picker so the chips always read correctly.
   */
  const majorNames = Object.fromEntries(
    (profile.majors ?? []).map((major) => [
      major.id,
      major.nameVi || major.name,
    ]),
  );

  const onSubmit = async (data: ProfileFormValues) => {
    setSubmitError(null);
    try {
      await updateProfile.mutateAsync({
        data: {
          fullName: data.fullName,
          departmentUnit: data.departmentUnit,
          academicRank: data.academicRank,
          academicDegree: data.academicDegree,
          majorIds: data.majorIds,
          bio: data.bio ?? '',
          availabilityStatus: data.availabilityStatus,
          googleScholarUrl: data.googleScholarUrl || undefined,
          scopusAuthorId: data.scopusAuthorId || undefined,
        },
      });
      showSnackbar({ message: t('profileUpdated'), severity: 'success' });
      onClose();
    } catch {
      // The failure is shown inline, next to the form that failed.
      setSubmitError(t('updateError'));
    }
  };

  return (
    <FormModal<ProfileFormValues>
      open={open}
      onClose={onClose}
      title={t('editProfileDialogTitle')}
      description={t('editProfileDialogDesc')}
      submitLabel={tCommon('save')}
      resolver={zodResolver(profileFormSchema)}
      defaultValues={profileDefaults(profile)}
      onSubmit={onSubmit}
      isSubmitting={updateProfile.isPending}
      resetKey={profile.userId}
    >
      {submitError ? (
        <ErrorState title={t('updateError')} message={submitError} />
      ) : null}

      {/*
       * The avatar is not part of the form. It has its own endpoints and
       * its own upload flow — the image travels to the object storage
       * directly — so it is saved the moment it is chosen, not when the
       * dialog is submitted.
       */}
      <ProfileAvatarEditor
        avatarUrl={profile.avatarUrl}
        fullName={profile.fullName}
      />

      <FormTextField name="fullName" label={t('fullName')} required />

      <FormTextField
        name="departmentUnit"
        label={t('departmentUnit')}
        required
      />

      <Stack direction={{ base: 'column', sm: 'row' }} gap="4">
        <FormSelect
          name="academicRank"
          label={t('academicRank')}
          wrapperProps={{ flex: '1', minW: '0' }}
        >
          {academicRankValues.map((rank) => (
            <option key={rank} value={rank}>
              {tAcademic(`rank.${rank}`)}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          name="academicDegree"
          label={t('academicDegree')}
          wrapperProps={{ flex: '1', minW: '0' }}
        >
          {academicDegreeValues.map((degree) => (
            <option key={degree} value={degree}>
              {tAcademic(`degree.${degree}`)}
            </option>
          ))}
        </FormSelect>
      </Stack>

      {/*
       * The majors — the fields the researcher is qualified in. They
       * are a picker rather than a select because a researcher usually
       * spans two or three of them.
       */}
      <MajorPickerField
        name="majorIds"
        label={t('majors')}
        selectedNames={majorNames}
      />

      <FormSelect name="availabilityStatus" label={t('availabilityStatus')}>
        {availabilityStatusValues.map((status) => (
          <option key={status} value={status}>
            {tAvailability(status)}
          </option>
        ))}
      </FormSelect>

      <FormTextField
        name="googleScholarUrl"
        label={t('googleScholarUrl')}
        placeholder="https://scholar.google.com/citations?user=..."
      />

      <FormTextField
        name="scopusAuthorId"
        label={t('scopusAuthorId')}
        placeholder="57200000000"
      />

      <FormTextarea name="bio" label={t('bio')} rows={4} />
    </FormModal>
  );
}
