'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { FormModal } from '@/components/ui/form-modal';
import { ErrorState } from '@/components/ui/feedback';
import { FormSelect, FormTextField } from '@/components/ui/form';
import { useProjectRecordMutations } from '../hooks/use-project-hub';
import type { Project } from '../types';
import { ProjectSection } from './project-controls';

const PROJECT_TYPES = [
  'UNIVERSITY_GRANT',
  'MINISTRY_GRANT',
  'STATE_GRANT',
  'INDUSTRY_LAB',
  'INTERNATIONAL_JOINT',
  'COLLABORATIVE_RESEARCH',
] as const;

const PROJECT_STATUSES = [
  'PROPOSAL_DRAFT',
  'APPROVED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'PUBLISHED_DELIVERED',
  'CANCELLED',
] as const;

/**
 * The project's own fields.
 *
 * The lead may edit them; the edit form opens in a dialog, the way the
 * group's editor does, so the fields never take the tab away from the
 * board's context.
 */
export function ProjectDetails({
  projectId,
  project,
  canManage,
  archived,
}: {
  projectId: string;
  project: Project;
  canManage: boolean;
  archived: boolean;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const { update } = useProjectRecordMutations(projectId);
  const [editing, setEditing] = useState(false);

  const schema = z.object({
    title: z
      .string()
      .trim()
      .min(1, 'title_required')
      .max(500, 'title_too_long'),
    code: z.string().trim().max(100, 'title_too_long'),
    projectType: z.enum(PROJECT_TYPES),
    status: z.enum(PROJECT_STATUSES),
    fundingSource: z.string().trim().max(255, 'title_too_long'),
    budgetAmount: z.string().trim(),
    startDate: z.string().trim(),
    endDate: z.string().trim(),
  });

  return (
    <ProjectSection
      title={t('details')}
      action={
        canManage && !archived ? (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t('editProject')}
          </Button>
        ) : null
      }
    >
      <SimpleGrid columns={{ base: 1, md: 2 }} gap="4">
        <Field label={t('title')} value={project.title} />
        <Field label={t('code')} value={project.code || t('notSet')} />
        <Field
          label={t('projectType')}
          value={t(`types.${project.projectType}`)}
        />
        <Field label={t('status')} value={t(`statuses.${project.status}`)} />
        <Field
          label={t('fundingSource')}
          value={project.fundingSource || t('notSet')}
        />
        <Field
          label={t('budget')}
          value={
            project.budgetAmount !== null
              ? String(project.budgetAmount)
              : t('notSet')
          }
        />
        <Field
          label={t('startDate')}
          value={project.startDate ?? t('noDate')}
        />
        <Field label={t('endDate')} value={project.endDate ?? t('noDate')} />
        <Field label={t('group')} value={project.groupId ?? t('notSet')} />
        <Field
          label={t('direction')}
          value={project.directionId ?? t('notSet')}
        />
      </SimpleGrid>

      {archived ? (
        <Box>
          <Badge variant="subtle" colorPalette="gray">
            {t('archived')}
          </Badge>
          <Text textStyle="sm" color="fg.muted" mt="2">
            {t('archivedNotice')}
          </Text>
        </Box>
      ) : null}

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
          fundingSource: project.fundingSource ?? '',
          budgetAmount:
            project.budgetAmount !== null ? String(project.budgetAmount) : '',
          startDate: project.startDate ?? '',
          endDate: project.endDate ?? '',
        }}
        onSubmit={async (values) => {
          await update.mutateAsync({
            title: values.title,
            code: values.code || null,
            projectType: values.projectType,
            status: values.status,
            fundingSource: values.fundingSource || null,
            budgetAmount:
              values.budgetAmount === '' ? null : Number(values.budgetAmount),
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
          <FormTextField name="title" label={t('title')} required />
          <FormTextField name="code" label={t('code')} />
          <FormSelect name="projectType" label={t('projectType')}>
            {PROJECT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </FormSelect>
          <FormSelect name="status" label={t('status')}>
            {PROJECT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`statuses.${status}`)}
              </option>
            ))}
          </FormSelect>
          <FormTextField name="fundingSource" label={t('fundingSource')} />
          <FormTextField
            name="budgetAmount"
            label={t('budget')}
            type="number"
          />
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
    </ProjectSection>
  );
}

/** One field of the project, with its label and its value. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <Flex direction="column" gap="1" minW="0">
      <Text textStyle="xs" color="fg.muted">
        {label}
      </Text>
      <Heading as="p" size="sm" fontWeight="medium" overflowWrap="anywhere">
        {value}
      </Heading>
    </Flex>
  );
}
