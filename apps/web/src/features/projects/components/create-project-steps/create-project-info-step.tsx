'use client';

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Box, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormSelect, FormTextarea, FormTextField } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/feedback';
import { useCurrentUser } from '@/features/identity';
import {
  useGroupDirectionsControllerList,
  useGroupsControllerFindAll,
  useGroupsControllerFindOne,
} from '@/lib/api';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  createProjectInfoSchema,
  type CreateProjectInfoInput,
} from '../../schemas/create-project.schema';
import { PROJECT_TYPES } from '../../types';
import type { CreateProjectInfoValues } from '../../store/create-project-draft-store';

/**
 * The props of the project information step.
 */
export interface CreateProjectInfoStepProps {
  /**
   * The values the creator already entered in the draft.
   *
   * They are prefilled into the form, so a creator who goes back to the
   * step finds their own text rather than an empty form.
   */
  draftValues: CreateProjectInfoValues | null;
  /** The handle the flow uses to reach the form. */
  formRef?: Ref<CreateProjectInfoFormHandle>;
  /**
   * Reports the values as they are typed.
   *
   * The flow uses them to decide whether the step may be left, so they
   * have to arrive *before* the form is submitted. The draft only
   * records them once the step is left, which would leave the flow's
   * Next button waiting for a submit it is the one responsible for.
   */
  onValuesChange: (values: CreateProjectInfoValues) => void;
  /** Records the values in the draft. */
  onSave: (values: CreateProjectInfoValues) => void;
  /**
   * The failure of the last create attempt, when the flow sent the
   * creator back here.
   *
   * A duplicate code belongs to a field, so the failure is shown here
   * rather than on the flow's own error band.
   */
  serverError?: string | null;
}

/**
 * What the flow can do with the project information form.
 *
 * The form is owned by the step, but the *decision* to keep the values
 * belongs to the flow — its Next button is the one that moves on, and
 * it has to save the form on the way. The handle is how the flow
 * reaches the form without owning it.
 */
export interface CreateProjectInfoFormHandle {
  /**
   * Validates the form and hands the values over.
   *
   * The values only arrive when the form is valid: a creator who typed
   * a title that is too long is told about it next to the input, and
   * the step is not left.
   */
  submit: () => void;
  /**
   * The values currently in the form.
   *
   * The flow reads them to decide whether the step may be left, so they
   * have to be readable *before* the form is submitted. The draft only
   * records them once the step is left, which would make the Next
   * button wait for a submit it is the one responsible for.
   */
  getValues: () => CreateProjectInfoValues;
}

/**
 * The first step of the project creation flow: the project's own
 * information.
 *
 * It is the only **mandatory** step. A project with no title and no
 * kind is not a project, so the step refuses to move on while the form
 * is empty and the server refuses the creation too.
 *
 * ## Why the group and the direction are picked, not typed
 *
 * The API takes a group id and a direction id, and both belong to
 * resources the caller already has: the groups they belong to, and the
 * directions those groups publish. So the step lists them instead of
 * asking for an id — a mistyped id is a failed request the creator
 * cannot act on.
 *
 * ## Why the direction waits for a group
 *
 * A direction belongs to a group, so there is nothing to point at
 * until a group is picked. The direction select is therefore disabled
 * and empty until then, and changing the group clears the direction:
 * a direction of another group is refused by the API.
 *
 * The form has no buttons of its own: the flow owns them, so a creator
 * never sees three ways to leave the same step.
 */
export function CreateProjectInfoStep({
  draftValues,
  formRef,
  onValuesChange,
  onSave,
  serverError,
}: CreateProjectInfoStepProps) {
  const t = useTranslations('projects.create');
  const tProjects = useTranslations('projects');
  const tErrors = useTranslations('errors');
  const user = useCurrentUser();

  const defaults: CreateProjectInfoInput = {
    title: draftValues?.title ?? '',
    code: draftValues?.code ?? '',
    projectType: draftValues?.projectType ?? '',
    groupId: draftValues?.groupId ?? '',
    directionId: draftValues?.directionId ?? '',
    fundingSource: draftValues?.fundingSource ?? '',
    description: draftValues?.description ?? '',
    budgetAmount: draftValues?.budgetAmount ?? '',
    startDate: draftValues?.startDate ?? '',
    endDate: draftValues?.endDate ?? '',
  };

  const { control, handleSubmit, getValues, setValue } =
    useForm<CreateProjectInfoInput>({
      resolver: zodResolver(createProjectInfoSchema),
      defaultValues: defaults,
    });

  const [submitError, setSubmitError] = useState<string | null>(null);

  /*
   * The groups the caller may put the project in.
   *
   * The groups are read twice, because the API filters a group list by
   * one relationship at a time: the groups the caller leads and the
   * groups the caller belongs to. Both are groups the project may live
   * in, and neither list holds the other.
   */
  const ledGroupsQuery = useGroupsControllerFindAll(
    { leadId: user?.id, limit: 100 },
    {
      query: {
        enabled: Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  const memberGroupsQuery = useGroupsControllerFindAll(
    { memberId: user?.id, limit: 100 },
    {
      query: {
        enabled: Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  const groups = useMemo(() => {
    const led = ledGroupsQuery.data?.items ?? [];
    const member = memberGroupsQuery.data?.items ?? [];
    const ledIds = new Set(led.map((group) => group.id));
    return [...led, ...member.filter((group) => !ledIds.has(group.id))];
  }, [ledGroupsQuery.data, memberGroupsQuery.data]);

  /*
   * The group the project belongs to.
   *
   * The creator may have come here from a group, and then the group is
   * already chosen. The list of groups the caller belongs to is read
   * from their memberships, so it holds the group in practice — but a
   * select that does not offer its own value shows an empty field and
   * the creator cannot tell that the group is chosen. So the chosen
   * group is read directly when the list does not carry it.
   */
  const chosenGroupId = draftValues?.groupId ?? '';

  const chosenGroupQuery = useGroupsControllerFindOne(chosenGroupId, {
    query: {
      enabled: Boolean(
        chosenGroupId && !groups.some((group) => group.id === chosenGroupId),
      ),
      staleTime: 60 * 1000,
    },
  });

  const groupOptions = useMemo(() => {
    if (!chosenGroupId) return groups;
    if (groups.some((group) => group.id === chosenGroupId)) return groups;
    const chosen = chosenGroupQuery.data;
    if (!chosen) return groups;
    return [...groups, chosen];
  }, [groups, chosenGroupId, chosenGroupQuery.data]);

  /*
   * The chosen group, watched rather than read from the form.
   *
   * The directions can only be listed for a group, so the group is the
   * one value the direction read depends on.
   */
  const [groupId] = useWatch({ control, name: ['groupId'] });

  /*
   * The directions of the chosen group.
   *
   * The read is skipped while no group is chosen, because the endpoint
   * needs a group to answer at all.
   */
  const directionsQuery = useGroupDirectionsControllerList(
    groupId ?? '',
    { limit: 100 },
    {
      query: {
        enabled: Boolean(groupId),
        staleTime: 60 * 1000,
      },
    },
  );

  const directions = directionsQuery.data?.items ?? [];

  /*
   * The group the creator had picked a moment ago.
   *
   * It is kept so a change of group can be told apart from the first
   * render, where the direction is already empty.
   */
  const previousGroupIdRef = useRef<string>('');

  /*
   * Changing the group clears the direction.
   *
   * A direction belongs to the group that publishes it, so the direction
   * of the previous group means nothing in the new one — and the API
   * refuses the pair. The direction is optional, so the project is
   * created without one rather than with a wrong one.
   */
  useEffect(() => {
    const previous = previousGroupIdRef.current;
    previousGroupIdRef.current = groupId ?? '';

    if (previous === (groupId ?? '')) {
      return;
    }

    if (previous !== '') {
      setValue('directionId', '');
    }
  }, [groupId, setValue]);

  const submit = handleSubmit((values) => {
    setSubmitError(null);
    /*
     * The description is optional in the schema, so an absent one is
     * the empty description: a project with no description.
     */
    onSave({ ...values, description: values.description ?? '' });
  });

  /*
   * The values as they are typed.
   *
   * `useWatch` re-renders the step on every keystroke, which is what
   * makes the flow's Next button react to the form being filled in. The
   * alternative — reading the values only when the button is pressed —
   * would leave the button disabled, because the button is what
   * triggers the very submit that records the values.
   */
  const [
    title,
    code,
    projectType,
    directionId,
    fundingSource,
    description,
    budgetAmount,
    startDate,
    endDate,
  ] = useWatch({
    control,
    name: [
      'title',
      'code',
      'projectType',
      'directionId',
      'fundingSource',
      'description',
      'budgetAmount',
      'startDate',
      'endDate',
    ],
  });

  useEffect(() => {
    onValuesChange({
      title: title ?? '',
      code: code ?? '',
      projectType: (projectType ??
        '') as CreateProjectInfoValues['projectType'],
      groupId: groupId ?? '',
      directionId: directionId ?? '',
      fundingSource: fundingSource ?? '',
      description: description ?? '',
      budgetAmount: budgetAmount ?? '',
      startDate: startDate ?? '',
      endDate: endDate ?? '',
    });
  }, [
    title,
    code,
    projectType,
    groupId,
    directionId,
    fundingSource,
    description,
    budgetAmount,
    startDate,
    endDate,
    onValuesChange,
  ]);

  /*
   * The handle the flow reaches the form through.
   *
   * `useImperativeHandle` is the right tool here: the flow owns the
   * decision to leave the step, and the form owns the values. The
   * handle is the seam between the two.
   */
  useImperativeHandle(
    formRef,
    () => ({
      submit: () => {
        void submit();
      },
      getValues: () => {
        const values = getValues();
        return {
          title: values.title ?? '',
          code: values.code ?? '',
          projectType: values.projectType,
          groupId: values.groupId ?? '',
          directionId: values.directionId ?? '',
          fundingSource: values.fundingSource ?? '',
          description: values.description ?? '',
          budgetAmount: values.budgetAmount ?? '',
          startDate: values.startDate ?? '',
          endDate: values.endDate ?? '',
        };
      },
    }),
    [submit, getValues],
  );

  return (
    <Stack gap="5">
      <Box>
        <Heading as="h2" size="md" fontWeight="bold">
          {t('infoStep.title')}
        </Heading>
        <Text textStyle="sm" color="fg.muted" mt="2">
          {t('infoStep.description')}
        </Text>
      </Box>

      {/*
       * The failure of the last create attempt.
       *
       * A duplicate code is the one failure that belongs to a field,
       * so it is shown next to the form the creator has to fix rather
       * than on the flow's own error band.
       */}
      {serverError ? (
        <ErrorState title={t('createError')} message={serverError} />
      ) : null}

      {submitError ? (
        <ErrorState title={t('infoStep.failed')} message={submitError} />
      ) : null}

      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
        <form onSubmit={submit} noValidate>
          <Stack gap="4">
            <FormTextField
              name="title"
              label={t('projectTitle')}
              control={control}
              required
            />

            <FormTextField name="code" label={t('code')} control={control} />

            {/*
             * The kind of project. The options are the API's own kinds,
             * and their labels come from the shared project catalog, so
             * the create screen and the project page call the same
             * kind the same thing.
             *
             * The empty option is there because the creator has to
             * choose: the API refuses a project with no kind, so a
             * silent default would be a guess the creator never made.
             */}
            <FormSelect
              name="projectType"
              label={t('projectType')}
              control={control}
              required
            >
              <option value="">{t('noProjectType')}</option>
              {PROJECT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {tProjects(`types.${type}`)}
                </option>
              ))}
            </FormSelect>

            {/*
             * The group the project belongs to.
             *
             * The empty option is a standalone project: the API takes a
             * null group, and a project with no group is legal.
             */}
            <FormSelect name="groupId" label={t('group')} control={control}>
              <option value="">{t('standaloneGroup')}</option>
              {groupOptions.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </FormSelect>

            {/*
             * The direction the project follows.
             *
             * It is disabled until a group is chosen, because a
             * direction belongs to a group and there is nothing to point
             * at before that.
             */}
            <FormSelect
              name="directionId"
              label={t('direction')}
              control={control}
              disabled={!groupId}
            >
              <option value="">{t('noDirection')}</option>
              {directions.map((direction) => (
                <option key={direction.id} value={direction.id}>
                  {direction.title}
                </option>
              ))}
            </FormSelect>

            {/*
             * The groups could not be read.
             *
             * The failure is shown inline and the creator carries on: a
             * project with no group is legal, so the missing list costs
             * the creator the choice and nothing else.
             */}
            {ledGroupsQuery.isError || memberGroupsQuery.isError ? (
              <ErrorState
                title={t('loadError')}
                message={resolveErrorCode(
                  tErrors,
                  apiErrorCode(ledGroupsQuery.error ?? memberGroupsQuery.error),
                  tErrors('unknown'),
                )}
              />
            ) : null}

            {/*
             * The directions could not be read.
             *
             * The failure is shown inline and the creator carries on:
             * a direction is optional, and the step must not block a
             * project that does not need one.
             */}
            {directionsQuery.isError ? (
              <ErrorState
                title={t('directionLoadError')}
                message={resolveErrorCode(
                  tErrors,
                  apiErrorCode(directionsQuery.error),
                  tErrors('unknown'),
                )}
              />
            ) : null}

            <FormTextField
              name="fundingSource"
              label={t('fundingSource')}
              control={control}
            />

            {/*
             * What the project is about.
             *
             * It is optional: the API creates a project without one, and
             * the details tab carries the full text afterwards.
             */}
            <FormTextarea
              name="description"
              label={t('description')}
              control={control}
              rows={4}
            />

            <FormTextField
              name="budgetAmount"
              label={t('budget')}
              type="number"
              control={control}
            />

            <FormTextField
              name="startDate"
              label={t('startDate')}
              type="date"
              control={control}
            />

            <FormTextField
              name="endDate"
              label={t('endDate')}
              type="date"
              control={control}
            />
          </Stack>
        </form>
      </Box>
    </Stack>
  );
}
