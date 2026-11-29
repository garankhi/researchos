'use client';

import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Box, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormTextarea, FormTextField } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/feedback';
import {
  createGroupInfoSchema,
  type CreateGroupInfoInput,
} from '../../schemas/create-group.schema';
import type { CreateGroupInfoValues } from '../../store/create-group-draft-store';

/**
 * The props of the group information step.
 */
export interface CreateGroupInfoStepProps {
  /**
   * The values the creator already entered in the draft.
   *
   * They are prefilled into the form, so a creator who goes back to the
   * step finds their own text rather than an empty form.
   */
  draftValues: CreateGroupInfoValues | null;
  /** The handle the flow uses to reach the form. */
  formRef?: Ref<CreateGroupInfoFormHandle>;
  /**
   * Reports the values as they are typed.
   *
   * The flow uses them to decide whether the step may be left, so they
   * have to arrive *before* the form is submitted. The draft only
   * records them once the step is left, which would leave the flow's
   * Next button waiting for a submit it is the one responsible for.
   */
  onValuesChange: (values: CreateGroupInfoValues) => void;
  /** Records the values in the draft. */
  onSave: (values: CreateGroupInfoValues) => void;
}

/**
 * What the flow can do with the group information form.
 *
 * The form is owned by the step, but the *decision* to keep the values
 * belongs to the flow — its Next button is the one that moves on, and
 * it has to save the form on the way. The handle is how the flow
 * reaches the form without owning it.
 */
export interface CreateGroupInfoFormHandle {
  /**
   * Validates the form and hands the values over.
   *
   * The values only arrive when the form is valid: a creator who typed
   * a code that is too long is told about it next to the input, and the
   * step is not left.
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
  getValues: () => CreateGroupInfoValues;
}

/**
 * The first step of the group creation flow: the group's information.
 *
 * It is the only **mandatory** step. A group with no name and no code
 * is not a group, so the step refuses to move on while the form is
 * empty and the server refuses the creation too.
 *
 * The form has no buttons of its own: the flow owns them, so a creator
 * never sees three ways to leave the same step.
 */
export function CreateGroupInfoStep({
  draftValues,
  formRef,
  onValuesChange,
  onSave,
}: CreateGroupInfoStepProps) {
  const t = useTranslations('groups.create');

  const defaults: CreateGroupInfoInput = {
    code: draftValues?.code ?? '',
    name: draftValues?.name ?? '',
    description: draftValues?.description ?? '',
  };

  const { control, handleSubmit, getValues } = useForm<CreateGroupInfoInput>({
    resolver: zodResolver(createGroupInfoSchema),
    defaultValues: defaults,
  });

  const [submitError, setSubmitError] = useState<string | null>(null);

  const submit = handleSubmit((values) => {
    setSubmitError(null);
    onSave(values);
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
  const [code, name, description] = useWatch({
    control,
    name: ['code', 'name', 'description'],
  });

  useEffect(() => {
    onValuesChange({
      code: code ?? '',
      name: name ?? '',
      description: description ?? '',
    });
  }, [code, name, description, onValuesChange]);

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
          code: values.code ?? '',
          name: values.name ?? '',
          description: values.description ?? '',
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

      {submitError ? (
        <ErrorState title={t('infoStep.failed')} message={submitError} />
      ) : null}

      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
        <form onSubmit={submit} noValidate>
          <Stack gap="4">
            <FormTextField
              name="code"
              label={t('code')}
              control={control}
              required
            />

            <FormTextField
              name="name"
              label={t('name')}
              control={control}
              required
            />

            <FormTextarea
              name="description"
              label={t('description')}
              control={control}
              rows={4}
            />
          </Stack>
        </form>
      </Box>
    </Stack>
  );
}
