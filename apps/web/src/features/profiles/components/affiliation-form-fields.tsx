'use client';

import { useMemo, useState } from 'react';
import { Checkbox, Field, Flex, Stack, Text } from '@chakra-ui/react';
import { useFormContext, useWatch, type Control } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { FormSelect, FormTextarea, FormTextField } from '@/components/ui/form';
import type { InstitutionResponseDto } from '@/lib/api/models';
import {
  useDepartments,
  useInstitution,
  useInstitutionSearch,
  usePositions,
} from '../hooks/use-reference-data';
import {
  ReferencePickerField,
  ReadOnlyField,
  type ReferenceOption,
} from './affiliation-picker-field';
import type { AffiliationFormValues } from '../schemas/affiliation-form.schema';

/**
 * The fields of one stint.
 *
 * The country and the city are read only: they are a property of the
 * institution, not of the stint. The months may be left out because
 * OpenAlex reports years only. The department and the position may be
 * typed because the lists are not exhaustive.
 *
 * The fields bind to the form that owns the submit, so they read the
 * control from the context rather than taking one of their own.
 */
export function AffiliationFormFields({
  onInstitutionPick,
}: {
  /**
   * Called with the institution the researcher picked.
   *
   * The onboarding payload carries the ROR id and the name beside the
   * reference id, so the caller needs them.
   */
  onInstitutionPick?: (institution: InstitutionResponseDto | null) => void;
}) {
  const t = useTranslations('profile.affiliationsTab');
  const { control, setValue } = useFormContext<AffiliationFormValues>();

  const institutionRefId = useWatch({
    control,
    name: 'institutionRefId',
  });
  const departmentId = useWatch({ control, name: 'departmentId' });
  const departmentName = useWatch({ control, name: 'departmentName' });
  const positionId = useWatch({ control, name: 'positionId' });
  const positionName = useWatch({ control, name: 'positionName' });
  const isCurrent = useWatch({ control, name: 'isCurrent' });

  /*
   * The chosen institution, so the country and the city can be shown.
   *
   * The picker's results are narrowed by the term the researcher typed,
   * so the chosen one may have fallen out of them. It is therefore
   * kept here, where it survives the narrowing.
   */
  const [pickedInstitution, setPickedInstitution] =
    useState<InstitutionResponseDto | null>(null);

  /*
   * The institution the stint already points at, when it points at one.
   *
   * A prefilled stint was resolved against the reference table by its
   * ROR id, so the row knows the internal id but not the name, the
   * country or the city.
   */
  const { institution: resolvedInstitution } = useInstitution(institutionRefId);

  const shownInstitution = pickedInstitution ?? resolvedInstitution;

  const { departments } = useDepartments(institutionRefId ?? null);
  const { positions } = usePositions();

  const departmentOptions: ReferenceOption[] = useMemo(
    () =>
      departments.map((department) => ({
        id: department.id,
        name: department.name,
      })),
    [departments],
  );

  const positionOptions: ReferenceOption[] = useMemo(
    () =>
      positions.map((position) => ({
        id: position.id,
        name: position.name,
      })),
    [positions],
  );

  const pickInstitution = (institution: InstitutionResponseDto | null) => {
    setPickedInstitution(institution);

    if (institution) {
      setValue('institutionRor', institution.ror);
      setValue('name', institution.name);
    }

    onInstitutionPick?.(institution);
  };

  return (
    <>
      <InstitutionPicker
        control={control}
        institutionRefId={institutionRefId}
        picked={shownInstitution}
        onPick={pickInstitution}
      />

      <Flex gap="4" direction={{ base: 'column', sm: 'row' }}>
        <ReadOnlyField
          label={t('country')}
          value={shownInstitution?.countryCode ?? null}
          wrapperProps={{ flex: '1', minW: '0' }}
        />
        <ReadOnlyField
          label={t('city')}
          value={shownInstitution?.city ?? null}
          wrapperProps={{ flex: '1', minW: '0' }}
        />
      </Flex>

      <Text textStyle="xs" color="fg.muted">
        {t('countryFromInstitution')}
      </Text>

      <ReferencePickerField
        name="departmentId"
        control={control}
        label={t('department')}
        placeholder={t('departmentPlaceholder')}
        helperText={t('departmentPlaceholder')}
        options={departmentOptions}
        selectedId={departmentId}
        selectedLabel={departmentName}
        onPick={(option) => setValue('departmentName', option?.name ?? null)}
        onClear={() => setValue('departmentName', null)}
        onType={(text) => setValue('departmentName', text.trim() || null)}
      />

      <ReferencePickerField
        name="positionId"
        control={control}
        label={t('position')}
        placeholder={t('positionPlaceholder')}
        helperText={t('positionPlaceholder')}
        options={positionOptions}
        selectedId={positionId}
        selectedLabel={positionName}
        onPick={(option) => setValue('positionName', option?.name ?? null)}
        onClear={() => setValue('positionName', null)}
        onType={(text) => setValue('positionName', text.trim() || null)}
      />

      <Stack gap="3">
        <Flex gap="3" direction={{ base: 'column', sm: 'row' }}>
          <FormSelect
            name="startMonth"
            label={t('startMonth')}
            control={control}
            wrapperProps={{ flex: '1', minW: '0' }}
          >
            <option value="">{t('month')}</option>
            {MONTH_OPTIONS.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </FormSelect>
          <FormTextField
            name="yearStart"
            label={t('year')}
            control={control}
            type="number"
            inputMode="numeric"
            min={AFFILIATION_MIN_YEAR}
            max={AFFILIATION_MAX_YEAR}
            wrapperProps={{ flex: '1', minW: '0' }}
          />
        </Flex>

        <Flex gap="3" direction={{ base: 'column', sm: 'row' }}>
          <FormSelect
            name="endMonth"
            label={t('endMonth')}
            control={control}
            disabled={isCurrent}
            wrapperProps={{ flex: '1', minW: '0' }}
          >
            <option value="">{t('month')}</option>
            {MONTH_OPTIONS.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </FormSelect>
          <FormTextField
            name="yearEnd"
            label={t('year')}
            control={control}
            type="number"
            inputMode="numeric"
            min={AFFILIATION_MIN_YEAR}
            max={AFFILIATION_MAX_YEAR}
            disabled={isCurrent}
            wrapperProps={{ flex: '1', minW: '0' }}
          />
        </Flex>

        <Field.Root>
          <Checkbox.Root
            checked={Boolean(isCurrent)}
            onCheckedChange={({ checked }) => {
              const next = checked === true;
              setValue('isCurrent', next);
              if (next) {
                setValue('yearEnd', '');
                setValue('endMonth', '');
              }
            }}
          >
            <Checkbox.HiddenInput name="isCurrent" />
            <Checkbox.Control />
            <Checkbox.Label>{t('currentlyWorkHere')}</Checkbox.Label>
          </Checkbox.Root>
        </Field.Root>
      </Stack>

      <FormTextarea
        name="description"
        label={t('descriptionField')}
        control={control}
        rows={3}
      />
    </>
  );
}

/**
 * The institution picker, wired to the reference search.
 */
function InstitutionPicker({
  control,
  institutionRefId,
  picked,
  onPick,
}: {
  control: Control<AffiliationFormValues>;
  institutionRefId: string | null;
  picked: InstitutionResponseDto | null;
  onPick: (institution: InstitutionResponseDto | null) => void;
}) {
  const t = useTranslations('profile.affiliationsTab');
  const [term, setTerm] = useState('');
  const { institutions, isLoading, isFailed } = useInstitutionSearch(
    term,
    true,
  );

  const options: ReferenceOption[] = useMemo(
    () =>
      institutions.map((institution) => ({
        id: institution.id,
        name: institution.name,
        detail: [institution.city, institution.countryCode]
          .filter(Boolean)
          .join(', '),
      })),
    [institutions],
  );

  return (
    <ReferencePickerField
      name="institutionRefId"
      control={control}
      label={t('institution')}
      placeholder={t('institutionPlaceholder')}
      options={options}
      selectedId={institutionRefId}
      selectedLabel={picked?.name ?? null}
      onPick={(option) => {
        if (!option) {
          onPick(null);
          return;
        }

        const institution = institutions.find((row) => row.id === option.id);

        onPick(institution ?? picked);
      }}
      onClear={() => onPick(null)}
      onType={setTerm}
      isLoading={isLoading}
      isFailed={isFailed}
    />
  );
}

/**
 * The twelve months.
 */
export const MONTH_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/**
 * The bounds the year field enforces. They mirror the backend's own.
 */
export const AFFILIATION_MIN_YEAR = 1000;
export const AFFILIATION_MAX_YEAR = new Date().getFullYear() + 1;
