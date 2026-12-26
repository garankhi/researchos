'use client';

import { Button, Stack, Text } from '@chakra-ui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Library } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormSubmitButton, FormTextField } from '@/components/ui/form';
import { useRouter } from '@/i18n/navigation';
import { researchWorkspaceControllerCreateFromSelection } from '@/lib/api';
import type { PdfChoice } from './assistant-pdf';
import { libraryKey, WorkspaceDialog } from './workspace-library';

export function WorkspaceTransfer({
  account,
  messageId,
  choices,
  suspended,
  selectionCurrent,
  title,
}: {
  account: string;
  messageId: string;
  choices: PdfChoice[];
  suspended: boolean;
  selectionCurrent: () => boolean;
  title: string;
}) {
  const t = useTranslations('assistant');
  const [open, setOpen] = useState(false);
  const form = useForm({ defaultValues: { title } });
  const client = useQueryClient();
  const router = useRouter();
  const lastRequest = useRef<{ title: string; requestId: string } | null>(null);
  const create = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: (name: string) => {
      // The component is keyed by message and ordered indices. Reuse the
      // request on a lost response, even if the user reopens the dialog.
      if (lastRequest.current?.title !== name)
        lastRequest.current = { title: name, requestId: crypto.randomUUID() };
      return researchWorkspaceControllerCreateFromSelection({
        ...lastRequest.current,
        messageId,
        indices: choices.map((paper) => paper.index),
      });
    },
  });
  if (suspended) return null;
  const status = isAxiosError(create.error)
    ? create.error.response?.status
    : undefined;
  const submit = form.handleSubmit(({ title }) => {
    if (create.isPending || create.isSuccess || !selectionCurrent()) return;
    if (!title.trim()) {
      form.setError('title', { message: 'required' });
      return;
    }
    create.mutate(title.trim(), {
      onSuccess: ({ id }) => {
        void client.invalidateQueries({ queryKey: libraryKey(account) });
        router.push(
          '/assistant/research?id=' +
            encodeURIComponent(id) +
            '&review=selected',
        );
      },
    });
  });
  const busy = create.isPending || create.isSuccess;
  return (
    <>
      <Button
        type="button"
        colorPalette="blue"
        size="sm"
        alignSelf={{ md: 'end' }}
        onClick={() => setOpen(true)}
      >
        <Library aria-hidden />
        {t('pdf.continue')}
      </Button>
      {open && (
        <WorkspaceDialog
          title={t('pdf.createPrivate')}
          busy={busy}
          onClose={() => {
            create.reset();
            setOpen(false);
          }}
        >
          <form onSubmit={submit}>
            <Stack gap="3" layerStyle="formFields">
              <Text fontSize="sm">
                {t('pdf.transferDetails', { count: choices.length })}
              </Text>
              <Stack gap="1" fontSize="sm" overflowWrap="anywhere">
                {choices.map(({ index, title }) => (
                  <Text key={index}>
                    [{index}] {title}
                  </Text>
                ))}
              </Stack>
              <FormTextField
                name="title"
                label={t('workspace.name')}
                variant="subtle"
                control={form.control}
                disabled={busy}
                maxLength={200}
                required
                resolveFieldError={() => t('workspace.required')}
              />
              {create.isError && (
                <Text role="alert" color="fg.error">
                  {t(
                    status === 404 || status === 409
                      ? 'pdf.transferChanged'
                      : 'workspace.failure',
                  )}
                </Text>
              )}
              <FormSubmitButton
                mutation={create}
                alignSelf="start"
                colorPalette="blue"
                disabled={busy}
                label={t('pdf.confirmTransfer')}
              />
            </Stack>
          </form>
        </WorkspaceDialog>
      )}
    </>
  );
}
