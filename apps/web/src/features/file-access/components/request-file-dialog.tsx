'use client';

import { useState } from 'react';
import { Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { FormTextarea } from '@/components/ui/form';
import { FormModal } from '@/components/ui/form-modal';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  requestFileSchema,
  type RequestFileValues,
} from '../schemas/request-file.schema';
import type { RequestableFile } from '../types';

export function RequestFileDialog({
  file,
  onClose,
  onSubmit,
}: {
  /** The file being asked for. The dialog is open while there is one. */
  file: RequestableFile | null;
  onClose: () => void;
  onSubmit: (fileId: string, message: string) => Promise<void>;
}) {
  const t = useTranslations('fileAccess');
  const tError = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string>();

  function close() {
    setFailure(undefined);
    onClose();
  }

  return (
    <FormModal<RequestFileValues>
      open={file !== null}
      resetKey={file?.id}
      onClose={close}
      title={t('dialog.title')}
      description={t('dialog.description', {
        fileName: file?.fileName ?? '',
      })}
      submitLabel={t('dialog.submit')}
      resolver={zodResolver(requestFileSchema)}
      defaultValues={{ message: '' }}
      isSubmitting={sending}
      onSubmit={async ({ message }) => {
        if (!file) return;
        setFailure(undefined);
        setSending(true);
        try {
          await onSubmit(file.id, message);
          showSnackbar({ severity: 'success', message: t('requestSent') });
          close();
        } finally {
          setSending(false);
        }
      }}
      onSubmitError={(error) =>
        setFailure(
          resolveErrorCode(tError, apiErrorCode(error), t('requestError')),
        )
      }
    >
      <FormTextarea
        name="message"
        label={t('dialog.messageLabel')}
        helperText={t('dialog.messageHelp')}
        rows={4}
      />
      {failure ? (
        <Text textStyle="sm" color="fg.error" role="alert">
          {failure}
        </Text>
      ) : null}
    </FormModal>
  );
}
