'use client';

import { Button, Dialog, Heading, Portal, Stack, Text } from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkPlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { FormSubmitButton, FormTextField } from '@/components/ui/form';
import { ErrorState } from '@/components/ui/feedback';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import type { SkeletonResult } from 'boneyard-js';
import {
  researchWorkspaceControllerCreate,
  researchWorkspaceControllerList,
  researchWorkspaceControllerPin,
} from '@/lib/api';
import type { ResearchWorkspaceSummaryDto } from '@/lib/api/models';

export const libraryKey = (account: string) => [
  'assistant',
  account,
  'workspaces',
];
export function useLibrary(account: string) {
  return useQuery({
    queryKey: libraryKey(account),
    queryFn: ({ signal }) => researchWorkspaceControllerList(undefined, signal),
    gcTime: 0,
    retry: false,
  });
}

const libraryLayout: SkeletonResult = {
  name: 'research-library',
  viewportWidth: 640,
  width: 640,
  height: 180,
  bones: [
    [0, 0, 48, 20, 0],
    [0, 44, 85, 24, 0],
    [0, 92, 86, 24, 0],
    [0, 140, 62, 24, 0],
  ],
};
export function LibrarySkeleton() {
  return <DelayedSkeleton layout={libraryLayout} />;
}

export function WorkspaceDialog({
  title,
  children,
  onClose,
  busy,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy: boolean;
}) {
  const t = useTranslations('assistant');
  return (
    <Dialog.Root
      open
      placement="center"
      scrollBehavior="inside"
      onOpenChange={({ open }) => {
        if (!open && !busy) onClose();
      }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content mx="4" boxShadow="overlayPanel">
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>{children}</Dialog.Body>
            <Dialog.Footer>
              <Button variant="ghost" disabled={busy} onClick={onClose}>
                {t('close')}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

export function WorkspaceCreator({
  account,
  onCreated,
  disabled,
}: {
  account: string;
  onCreated: (id: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('assistant.workspace');
  const client = useQueryClient();
  const form = useForm({ defaultValues: { title: '' } });
  const create = useMutation({
    mutationFn: (title: string) => researchWorkspaceControllerCreate({ title }),
    onSuccess: async (saved) => {
      await client.cancelQueries({
        queryKey: libraryKey(account),
        exact: true,
      });
      client.setQueryData<ResearchWorkspaceSummaryDto[]>(
        libraryKey(account),
        (items = []) => [saved, ...items.filter((row) => row.id !== saved.id)],
      );
      form.reset();
      onCreated(saved.id);
    },
  });
  return (
    <form
      onSubmit={form.handleSubmit(({ title }) => {
        if (!title.trim()) {
          form.setError('title', { message: 'required' });
          return;
        }
        create.mutate(title.trim());
      })}
    >
      <Stack gap="3" layerStyle="formFields">
        <FormTextField
          name="title"
          label={t('name')}
          variant="subtle"
          control={form.control}
          disabled={disabled || create.isPending}
          maxLength={200}
          required
          resolveFieldError={() => t('required')}
        />
        {create.isError && (
          <Text role="alert" color="fg.error">
            {t('failure')}
          </Text>
        )}
        <FormSubmitButton
          mutation={create}
          disabled={disabled}
          alignSelf="start"
          colorPalette="blue"
          label={
            <>
              <Plus aria-hidden />
              {t('create')}
            </>
          }
        />
      </Stack>
    </form>
  );
}

export function SavePaper({
  account,
  paperId,
  title,
}: {
  account: string;
  paperId: string;
  title: string;
}) {
  const t = useTranslations('assistant.workspace');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="xs"
        alignSelf="start"
        onClick={() => setOpen(true)}
        variant="ghost"
        aria-label={t('saveNamed', { title })}
      >
        <BookmarkPlus aria-hidden />
        {t('save')}
      </Button>
      {open && (
        <PinDialog
          account={account}
          paperId={paperId}
          title={title}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function PinDialog({
  account,
  paperId,
  title,
  onClose,
}: {
  account: string;
  paperId: string;
  title: string;
  onClose: () => void;
}) {
  const t = useTranslations('assistant.workspace');
  const lib = useLibrary(account);
  const client = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const pin = useMutation({
    mutationFn: (id: string) =>
      researchWorkspaceControllerPin(id, { outputId: paperId }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: libraryKey(account) });
      showSnackbar({ message: t('saved'), severity: 'success' });
      onClose();
    },
  });
  return (
    <WorkspaceDialog title={t('save')} onClose={onClose} busy={pin.isPending}>
      <Stack gap="4">
        <Text fontWeight="medium" overflowWrap="anywhere">
          {title}
        </Text>
        {lib.isError ? (
          <ErrorState title={t('failure')} onRetry={() => void lib.refetch()} />
        ) : !lib.data ? (
          <LibrarySkeleton />
        ) : (
          <>
            {lib.data.length > 0 && (
              <Stack gap="1">
                <Heading size="sm">{t('choose')}</Heading>
                {lib.data.map((row) => (
                  <Button
                    key={row.id}
                    variant="ghost"
                    layerStyle="interactiveRow"
                    justifyContent="start"
                    disabled={pin.isPending}
                    onClick={() => pin.mutate(row.id)}
                  >
                    <Text truncate>{row.title}</Text>
                  </Button>
                ))}
              </Stack>
            )}
            <Text fontSize="sm" color="fg.muted">
              {t('createAndPin')}
            </Text>
            <WorkspaceCreator
              account={account}
              disabled={pin.isPending}
              onCreated={(id) => pin.mutate(id)}
            />
            {pin.isError && (
              <Text role="alert" color="fg.error">
                {t('pinFailed')}
              </Text>
            )}
          </>
        )}
      </Stack>
    </WorkspaceDialog>
  );
}
