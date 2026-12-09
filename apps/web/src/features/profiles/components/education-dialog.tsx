'use client';

import { useMemo, useState } from 'react';
import { Flex, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ErrorState } from '@/components/ui/feedback';
import { FormCheckbox, FormSelect, FormTextField } from '@/components/ui/form';
import { FormModal } from '@/components/ui/form-modal';
import {
  EducationDegreeLevel,
  EducationStudyMode,
  type EducationResponseDto,
  type InstitutionResponseDto,
  type SaveEducationDto,
} from '@/lib/api/models';
import { useInstitutionSearch } from '../hooks/use-reference-data';
import { MONTHS } from '../schemas/affiliation-form.schema';
import {
  ReadOnlyField,
  ReferencePickerField,
} from './affiliation-picker-field';

const month = z
  .string()
  .regex(/^(?:[1-9]|1[0-2])$/, 'education_month_required');
const year = z.string().regex(/^[1-9]\d{0,3}$/, 'education_year_required');
const formSchema = z
  .object({
    institutionId: z.uuid('education_institution_required').nullable(),
    startMonth: month,
    startYear: year,
    endMonth: z.string().optional(),
    endYear: z.string().optional(),
    isCurrent: z.boolean(),
    fieldOfStudy: z.string().max(255, 'education_field_too_long'),
    degreeLevel: z.enum(EducationDegreeLevel, 'education_degree_required'),
    studyMode: z.enum(EducationStudyMode, 'education_mode_required'),
    countryCode: z.string(),
    cityCode: z.string().optional(),
  })
  .superRefine((values, ctx) => {
    if (!values.institutionId)
      ctx.addIssue({
        code: 'custom',
        path: ['institutionId'],
        message: 'education_institution_required',
      });
    if (values.isCurrent) return;
    if (!month.safeParse(values.endMonth).success)
      ctx.addIssue({
        code: 'custom',
        path: ['endMonth'],
        message: 'education_month_required',
      });
    if (!year.safeParse(values.endYear).success)
      ctx.addIssue({
        code: 'custom',
        path: ['endYear'],
        message: 'education_year_required',
      });
    if (
      Number(values.endYear) * 12 + Number(values.endMonth) <
      Number(values.startYear) * 12 + Number(values.startMonth)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endYear'],
        message: 'education_end_before_start',
      });
    }
  });
type FormValues = z.infer<typeof formSchema>;

export function EducationDialog({
  entry,
  onClose,
  onSave,
  error,
  isSaving,
}: {
  entry: EducationResponseDto | null;
  onClose: () => void;
  onSave: (values: SaveEducationDto) => Promise<void>;
  error: boolean;
  isSaving: boolean;
}) {
  const t = useTranslations('profile.education');
  const defaults = useMemo(
    () => ({
      institutionId: entry?.institutionId ?? null,
      startMonth: entry ? String(entry.startMonth) : '',
      startYear: entry ? String(entry.startYear) : '',
      endMonth: entry?.endMonth ? String(entry.endMonth) : '',
      endYear: entry?.endYear ? String(entry.endYear) : '',
      isCurrent: entry?.isCurrent ?? false,
      fieldOfStudy: entry?.fieldOfStudy ?? '',
      degreeLevel: entry?.degreeLevel,
      studyMode: entry?.studyMode,
      countryCode: entry?.countryCode ?? '',
      cityCode: entry?.cityCode ?? '',
    }),
    [entry],
  );

  return (
    <FormModal<FormValues>
      open
      onClose={onClose}
      title={t(entry ? 'editTitle' : 'add')}
      submitLabel={t('save')}
      isSubmitting={isSaving}
      resolver={zodResolver(formSchema)}
      defaultValues={defaults}
      onSubmit={async (values) => {
        if (!values.institutionId) return;
        await onSave({
          ...values,
          institutionId: values.institutionId,
          startMonth: Number(values.startMonth),
          startYear: Number(values.startYear),
          endMonth: values.isCurrent ? null : Number(values.endMonth),
          endYear: values.isCurrent ? null : Number(values.endYear),
          fieldOfStudy: values.fieldOfStudy.trim() || null,
          countryCode: values.countryCode || null,
          cityCode: values.cityCode || null,
        });
      }}
    >
      {error && <ErrorState title={t('failed')} message={t('saveError')} />}
      <EducationFields entry={entry} />
    </FormModal>
  );
}

function EducationFields({ entry }: { entry: EducationResponseDto | null }) {
  const t = useTranslations('profile.education');
  const tDegree = useTranslations('academic.degree');
  const { control, setValue } = useFormContext<FormValues>();
  const [institutionId, countryCode, cityCode, isCurrent] = useWatch({
    control,
    name: ['institutionId', 'countryCode', 'cityCode', 'isCurrent'],
  });
  const [search, setSearch] = useState('');
  const [pickedName, setPickedName] = useState(entry?.institutionName);
  /*
   * The chosen institution, so the country and the city can be shown.
   *
   * The picker's results are narrowed by the term the researcher typed,
   * so the chosen one may have fallen out of them. It is therefore kept
   * here, where it survives the narrowing.
   */
  const [pickedInstitution, setPickedInstitution] =
    useState<InstitutionResponseDto | null>(null);
  const { institutions, isLoading, isFailed } = useInstitutionSearch(search);
  const dateWidth = { flex: '1', minW: '0' };

  function populateLocation(id: string | null) {
    if (id === institutionId) return;
    const institution = institutions.find((item) => item.id === id);
    setPickedName(institution?.name);
    setPickedInstitution(institution ?? null);
    setValue('countryCode', institution?.countryCode ?? '');
    setValue('cityCode', institution?.city ?? '');
  }

  return (
    <>
      <ReferencePickerField
        control={control}
        name="institutionId"
        label={t('institution')}
        placeholder={t('institutionPlaceholder')}
        allowCustomValue={false}
        required
        options={institutions.map(({ id, name, city, countryCode: code }) => ({
          id,
          name,
          detail: [city, code].filter(Boolean).join(', '),
        }))}
        selectedId={institutionId}
        selectedLabel={pickedName}
        onPick={(option) => populateLocation(option?.id ?? null)}
        onClear={() => populateLocation(null)}
        onType={(term) => {
          setSearch(term);
          populateLocation(null);
        }}
        isLoading={isLoading}
        isFailed={isFailed}
      />
      <Flex gap="4" direction={{ base: 'column', sm: 'row' }}>
        <ReadOnlyField
          label={t('country')}
          value={countryCode || null}
          wrapperProps={dateWidth}
        />
        <ReadOnlyField
          label={t('city')}
          value={cityCode || null}
          wrapperProps={dateWidth}
        />
      </Flex>
      <Text textStyle="xs" color="fg.muted">
        {t('countryFromInstitution')}
      </Text>
      <FormTextField
        name="fieldOfStudy"
        control={control}
        label={t('field')}
        maxLength={255}
      />
      <Flex gap="3" direction={{ base: 'column', sm: 'row' }}>
        <FormSelect
          name="degreeLevel"
          control={control}
          label={t('degree')}
          wrapperProps={dateWidth}
          required
        >
          <option value="">{t('noSelection')}</option>
          {Object.values(EducationDegreeLevel).map((degree) => (
            <option key={degree} value={degree}>
              {tDegree(degree)}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          name="studyMode"
          control={control}
          label={t('mode')}
          wrapperProps={dateWidth}
          required
        >
          <option value="">{t('noSelection')}</option>
          {Object.values(EducationStudyMode).map((mode) => (
            <option key={mode} value={mode}>
              {t(`modes.${mode}`)}
            </option>
          ))}
        </FormSelect>
      </Flex>
      <Flex gap="3" direction={{ base: 'column', sm: 'row' }}>
        <FormSelect
          name="startMonth"
          control={control}
          label={t('startMonth')}
          wrapperProps={dateWidth}
          required
        >
          <option value="">{t('noSelection')}</option>
          {MONTHS.map((month) => (
            <option key={month} value={month}>
              {month}
            </option>
          ))}
        </FormSelect>
        <FormTextField
          name="startYear"
          control={control}
          label={t('startYear')}
          wrapperProps={dateWidth}
          type="number"
          min={1}
          max={9999}
          required
        />
      </Flex>
      <FormCheckbox name="isCurrent" control={control} label={t('current')} />
      {!isCurrent && (
        <Flex gap="3" direction={{ base: 'column', sm: 'row' }}>
          <FormSelect
            name="endMonth"
            control={control}
            label={t('endMonth')}
            wrapperProps={dateWidth}
            required
          >
            <option value="">{t('noSelection')}</option>
            {MONTHS.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </FormSelect>
          <FormTextField
            name="endYear"
            control={control}
            label={t('endYear')}
            wrapperProps={dateWidth}
            type="number"
            min={1}
            max={9999}
            required
          />
        </Flex>
      )}
    </>
  );
}
