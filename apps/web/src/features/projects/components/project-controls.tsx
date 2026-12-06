'use client';

import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Box,
  Flex,
  Heading,
  IconButton,
  Menu,
  Portal,
  Stack,
} from '@chakra-ui/react';
import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { FormModal } from '@/components/ui/form-modal';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { ErrorState } from '@/components/ui/feedback';
import { FormSelect, FormTextarea, FormTextField } from '@/components/ui/form';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useProjectRecordMutations } from '../hooks/use-project-hub';
import { PROJECT_STATUSES, PROJECT_TYPES, type Project } from '../types';

/**
 * The project's own action menu.
 *
 * The lead may edit the project's details or archive it. The menu sits in
 * the banner, next to the title, so the actions are where the record they
 * act on is.
 */
export function ProjectActionMenu({
  projectId,
  project,
}: {
  projectId: string;
  project: Project;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const { update, archive } = useProjectRecordMutations(projectId);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const schema = z.object({
    title: z
      .string()
      .trim()
      .min(1, 'title_required')
      .max(500, 'title_too_long'),
    code: z.string().trim().max(100, 'title_too_long'),
    projectType: z.enum(PROJECT_TYPES),
    status: z.enum(PROJECT_STATUSES),
    description: z.string().trim().max(2000, 'project_description_too_long'),
    fundingSource: z.string().trim().max(255, 'title_too_long'),
    startDate: z.string().trim(),
    endDate: z.string().trim(),
  });

  return (
    <>
      <Menu.Root
        positioning={{ placement: 'bottom-end' }}
        closeOnSelect={false}
      >
        <Menu.Trigger asChild>
          <IconButton size="sm" variant="outline" aria-label={t('actions')}>
            <Ellipsis />
          </IconButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content shadow="overlayPanel" borderRadius="0">
              <Menu.Item
                value="edit"
                layerStyle="interactiveRow"
                onSelect={() => setEditing(true)}
              >
                {t('editProject')}
              </Menu.Item>
              <Menu.Item
                value="archive"
                layerStyle="interactiveRow"
                color="fg.error"
                onSelect={() => setConfirming(true)}
              >
                {t('archiveProject')}
              </Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>

      <FormModal
        open={editing}
        onClose={() => setEditing(false)}
        title={t('editProject')}
        submitLabel={t('save')}
        cancelLabel={t('cancel')}
        resolver={zodResolver(schema)}
        defaultValues={{
          title: project.title,
          code: project.code ?? '',
          projectType: project.projectType,
          status: project.status,
          description: project.description ?? '',
          fundingSource: project.fundingSource ?? '',
          startDate: project.startDate ?? '',
          endDate: project.endDate ?? '',
        }}
        onSubmit={async (values) => {
          await update.mutateAsync({
            title: values.title,
            code: values.code || null,
            projectType: values.projectType,
            status: values.status,
            description: values.description || null,
            fundingSource: values.fundingSource || null,
            startDate: values.startDate || null,
            endDate: values.endDate || null,
          });
          setEditing(false);
        }}
        onSubmitError={(error, setFieldError) => {
          const codes = apiFieldErrorCodes(error);
          for (const [name, messages] of Object.entries(codes ?? {})) {
            if (messages[0]) setFieldError(name, messages[0]);
          }
        }}
        isSubmitting={update.isPending}
      >
        <Stack gap="4">
          <FormTextField name="title" label={t('title')} />
          <FormTextField name="code" label={t('code')} />
          <FormSelect name="projectType" label={t('projectType')}>
            {PROJECT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </FormSelect>
          {/*
           * The lifecycle status. The options are the API's own
           * statuses, so the lead can only pick one the API accepts.
           */}
          <FormSelect name="status" label={t('status')}>
            {PROJECT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`statuses.${status}`)}
              </option>
            ))}
          </FormSelect>
          <FormTextarea name="description" label={t('description')} rows={4} />
          <FormTextField name="fundingSource" label={t('fundingSource')} />
          <FormTextField name="startDate" label={t('startDate')} type="date" />
          <FormTextField name="endDate" label={t('endDate')} type="date" />
        </Stack>
        {update.isError ? (
          <ErrorState
            title={t('saveError')}
            message={resolveErrorCode(
              errors,
              apiErrorCode(update.error),
              errors('unknown'),
            )}
          />
        ) : null}
      </FormModal>

      <ConfirmationModal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('archiveProject')}
        body={
          <Stack gap="3">
            <Stack gap="1">
              <Heading as="h3" size="sm">
                {t('archiveProjectNotice')}
              </Heading>
            </Stack>
            {archive.isError ? (
              <ErrorState
                title={t('saveError')}
                message={resolveErrorCode(
                  errors,
                  apiErrorCode(archive.error),
                  errors('unknown'),
                )}
              />
            ) : null}
          </Stack>
        }
        confirmLabel={t('archiveProject')}
        cancelLabel={t('cancel')}
        colorPalette="red"
        role="alertdialog"
        isConfirming={archive.isPending}
        onConfirm={async () => {
          await archive.mutateAsync(undefined);
          setConfirming(false);
        }}
      />
    </>
  );
}

/**
 * One item of a row's action menu.
 */
export type ProjectRowMenuItem = {
  /** The item's label. */
  label: string;
  /** Runs when the item is chosen. */
  onSelect: () => void;
  /** Whether the item is dimmed and cannot be chosen. */
  disabled?: boolean;
  /** Whether the item is a destructive one, and reads as one. */
  danger?: boolean;
};

/**
 * The action menu of one row.
 *
 * A row that carries two actions used to carry two buttons beside it,
 * which pushed the row's own content around and left the reader
 * choosing between them before they knew what the row was. The menu
 * keeps the actions together and leaves the row for the record it
 * describes.
 */
export function ProjectRowMenu({
  label,
  items,
}: {
  /** The menu trigger's accessible name. */
  label: string;
  /** The actions the menu offers. */
  items: ProjectRowMenuItem[];
}) {
  return (
    <Menu.Root positioning={{ placement: 'bottom-end' }}>
      <Menu.Trigger asChild>
        <IconButton size="sm" variant="ghost" aria-label={label}>
          <Ellipsis />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content shadow="overlayPanel" borderRadius="0">
            {items.map((item) => (
              <Menu.Item
                key={item.label}
                value={item.label}
                disabled={item.disabled}
                color={item.danger ? 'fg.error' : undefined}
                layerStyle="interactiveRow"
                onSelect={item.onSelect}
              >
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}

/**
 * A panel inside the project's main column.
 *
 * Mirrors the group's `HubSection`: a heading row with the actions on the
 * right, then the body.
 */
export function ProjectSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box as="section" bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        justify="space-between"
        gap="3"
        flexWrap="wrap"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {title}
        </Heading>
        {action ? (
          <Flex gap="2" wrap="wrap">
            {action}
          </Flex>
        ) : null}
      </Flex>
      <Box p={{ base: '4', md: '6' }}>
        <Stack gap="4">{children}</Stack>
      </Box>
    </Box>
  );
}
