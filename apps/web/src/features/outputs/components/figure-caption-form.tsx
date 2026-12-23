'use client';

import { Button, Flex, Stack, Text, chakra } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormProvider, useForm } from 'react-hook-form';
import { FormSubmitButton, FormTextarea } from '@/components/ui/form';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';

const maxCaptionLength = 1000;

export function FigureCaptionForm({
  caption,
  onSave,
  onClose,
}: {
  caption: string | null;
  onSave: (caption: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations('outputs.figures');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const form = useForm({ defaultValues: { caption: caption ?? '' } });
  const { isSubmitting, errors: formErrors } = form.formState;

  return (
    <FormProvider {...form}>
      <chakra.form
        onSubmit={form.handleSubmit(async (values) => {
          form.clearErrors('root.save');
          try {
            await onSave(values.caption.trim());
            onClose();
          } catch (error) {
            form.setError('root.save', {
              message: resolveErrorCode(
                errors,
                apiErrorCode(error),
                t('captionFailed'),
              ),
            });
          }
        })}
      >
        <Stack gap="3" layerStyle="formFields">
          <FormTextarea
            name="caption"
            control={form.control}
            label={t('caption')}
            maxLength={maxCaptionLength}
            rows={4}
            autoFocus
          />
          {formErrors.root?.save?.message ? (
            <Text role="alert" textStyle="sm" color="fg.error">
              {formErrors.root.save.message}
            </Text>
          ) : null}
          <Flex gap="2">
            <FormSubmitButton
              size="sm"
              mutation={{ isPending: isSubmitting }}
              label={common('save')}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSubmitting}
              onClick={onClose}
            >
              {common('cancel')}
            </Button>
          </Flex>
        </Stack>
      </chakra.form>
    </FormProvider>
  );
}
