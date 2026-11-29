'use client';

import { Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { FormTextarea } from '@/components/ui/form';
import { FormModal } from '@/components/ui/form-modal';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  requestResponseSchema,
  type RequestResponseValues,
} from '../schemas/request-response.schema';
import type { RequestAction, FileRequest } from '../types';

export function RequestDecisionDialog({
  action,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  action: RequestAction;
  onClose: () => void;
  onSubmit: (response: string) => Promise<unknown>;
  isSubmitting: boolean;
}) {
  const t = useTranslations('fileAccess.requests');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const [failure, setFailure] = useState<string>();
  const { kind, request } = action;
  const title = t(`decision.${kind}.title`);
  const description = t(`decision.${kind}.description`, {
    file: request.file.fileName ?? t('unknownFile'),
    person: request.requester.fullName,
  });
  const label = t(`action.${kind}`);
  const error = failure ? (
    <Text role="alert" color="fg.error" textStyle="sm">
      {failure}
    </Text>
  ) : null;

  async function submit(response = '') {
    setFailure(undefined);
    try {
      const result = await onSubmit(response);
      // The API answers a repeated approval with success, even when the
      // access it granted has since been revoked.
      if (kind === 'approve' && (result as FileRequest).grant?.revokedAt) {
        setFailure(t('decision.approve.alreadyRevoked'));
        return;
      }
      showSnackbar({
        severity: 'success',
        message: t(`decision.${kind}.success`),
      });
      onClose();
    } catch (error) {
      setFailure(
        resolveErrorCode(tErrors, apiErrorCode(error), t('decision.failed')),
      );
    }
  }

  if (kind === 'approve' || kind === 'decline') {
    return (
      <FormModal<RequestResponseValues>
        open
        onClose={onClose}
        title={title}
        description={description}
        submitLabel={label}
        resolver={zodResolver(requestResponseSchema)}
        defaultValues={{ response: '' }}
        onSubmit={({ response }) => submit(response)}
        isSubmitting={isSubmitting}
      >
        <FormTextarea
          name="response"
          label={t('response')}
          helperText={t('responseHelp')}
          rows={4}
        />
        {error}
      </FormModal>
    );
  }

  return (
    <ConfirmationModal
      open
      role="alertdialog"
      onClose={onClose}
      title={title}
      description={description}
      body={error}
      confirmLabel={label}
      onConfirm={() => submit()}
      isConfirming={isSubmitting}
    />
  );
}
