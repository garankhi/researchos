'use client';

import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Avatar,
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import { resolveApiUrl } from '@/lib/api-url';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { FormModal } from '@/components/ui/form-modal';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { FormSelect, FormTextField } from '@/components/ui/form';
import { useProjectMemberMutations } from '../hooks/use-project-hub';
import {
  PROJECT_MEMBER_ROLES,
  type ProjectMember,
  type ProjectMemberRole,
} from '../types';
import { ProjectSection } from './project-controls';

/**
 * The project's roster.
 *
 * The lead may add somebody, change the role somebody plays and remove
 * somebody. The capability comes from the payload, so a member sees the
 * roster and nothing else.
 */
export function ProjectMembers({
  projectId,
  leadId,
  canManage,
  members,
  isLoading,
  isError,
  error,
  onRetry,
}: {
  projectId: string;
  leadId: string;
  canManage: boolean;
  members: ProjectMember[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const { add, update, remove } = useProjectMemberMutations(projectId);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ProjectMember | null>(null);
  const [reRole, setReRole] = useState<ProjectMember | null>(null);

  const roleOptions = PROJECT_MEMBER_ROLES.map((role) => ({
    value: role,
    label: t(`roles.${role}`),
  }));

  /*
   * The role is validated against the known roles rather than by an
   * enum, so the form's value type stays a plain string and the cast to
   * the role union happens once, at the submit.
   */
  const roleSchema = z.object({
    role: z
      .string()
      .trim()
      .refine((value) => roleOptions.some((option) => option.value === value), {
        message: 'validation_failed',
      }),
  });

  const addSchema = z.object({
    userId: z.string().trim().min(1, 'id_uuid'),
    role: roleSchema.shape.role,
  });

  return (
    <ProjectSection
      title={t('members')}
      action={
        canManage ? (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            {t('addMember')}
          </Button>
        ) : null
      }
    >
      {isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('loadingMembers')}
        </Text>
      ) : isError ? (
        <ErrorState
          title={t('loadError')}
          message={resolveErrorCode(
            errors,
            apiErrorCode(error),
            errors('unknown'),
          )}
          onRetry={onRetry}
        />
      ) : members.length === 0 ? (
        <EmptyState title={t('emptyMembers')} />
      ) : (
        <Stack gap="4">
          {members.map((member, index) => (
            <Box
              key={member.userId}
              borderBottomWidth={index === members.length - 1 ? '0' : '1px'}
              borderColor="border"
              pb={index === members.length - 1 ? '0' : '4'}
            >
              <Flex
                direction={{ base: 'column', sm: 'row' }}
                gap="4"
                align="start"
              >
                <Avatar.Root>
                  {member.avatarUrl ? (
                    <Avatar.Image
                      src={resolveApiUrl(member.avatarUrl) ?? ''}
                      alt={member.fullName}
                    />
                  ) : null}
                  <Avatar.Fallback name={member.fullName} />
                </Avatar.Root>

                <Stack flex="1" minW="0" gap="2">
                  <Heading as="h3" size="sm">
                    <EntityLink
                      entityType="RESEARCHER"
                      entityId={member.userId}
                      href={`/profile/${member.userId}`}
                    >
                      {member.fullName}
                    </EntityLink>
                  </Heading>
                  <Text textStyle="sm" color="fg.muted" overflowWrap="anywhere">
                    {member.email}
                  </Text>
                  {member.departmentUnit ? (
                    <Text textStyle="sm" color="fg.muted">
                      {member.departmentUnit}
                    </Text>
                  ) : null}
                  <Flex gap="2" align="center" flexWrap="wrap">
                    <Badge variant="subtle" colorPalette="blue">
                      {t(`roles.${member.role}`)}
                    </Badge>
                    {member.userId === leadId ? (
                      <Badge variant="subtle" colorPalette="purple">
                        {t('leadBadge')}
                      </Badge>
                    ) : null}
                  </Flex>
                </Stack>

                {canManage ? (
                  <Flex gap="2" flexShrink={0}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setReRole(member)}
                    >
                      {t('changeRole')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      colorPalette="red"
                      disabled={member.userId === leadId}
                      onClick={() => setRemoving(member)}
                    >
                      {t('removeMember')}
                    </Button>
                  </Flex>
                ) : null}
              </Flex>
            </Box>
          ))}
        </Stack>
      )}

      {/* Add a member */}
      <FormModal
        open={adding}
        onClose={() => setAdding(false)}
        title={t('addMember')}
        submitLabel={t('addMember')}
        cancelLabel={t('cancel')}
        resolver={zodResolver(addSchema)}
        defaultValues={{ userId: '', role: 'CO_PI' }}
        onSubmit={async (values) => {
          await add.mutateAsync({
            userId: values.userId,
            role: values.role as ProjectMemberRole,
          });
          setAdding(false);
        }}
        onSubmitError={(failure, setFieldError) => {
          const codes = apiFieldErrorCodes(failure);
          for (const [name, messages] of Object.entries(codes ?? {})) {
            if (messages[0]) setFieldError(name, messages[0]);
          }
        }}
        isSubmitting={add.isPending}
      >
        <Stack gap="4">
          <FormTextField name="userId" label={t('userId')} required />
          <FormSelect name="role" label={t('role')}>
            {roleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FormSelect>
        </Stack>
        {add.isError ? (
          <ErrorState
            title={t('saveError')}
            message={resolveErrorCode(
              errors,
              apiErrorCode(add.error),
              errors('unknown'),
            )}
          />
        ) : null}
      </FormModal>

      {/* Change somebody's role */}
      <FormModal
        open={Boolean(reRole)}
        onClose={() => setReRole(null)}
        title={t('changeRole')}
        submitLabel={t('save')}
        cancelLabel={t('cancel')}
        resolver={zodResolver(roleSchema)}
        defaultValues={{ role: (reRole?.role ?? 'CO_PI') as string }}
        onSubmit={async (values) => {
          if (!reRole) return;
          await update.mutateAsync({
            userId: reRole.userId,
            role: values.role as ProjectMemberRole,
          });
          setReRole(null);
        }}
        isSubmitting={update.isPending}
      >
        <Stack gap="4">
          <FormSelect name="role" label={t('role')}>
            {roleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </FormSelect>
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

      {/* Remove somebody */}
      <ConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={t('removeMember')}
        body={
          <Text textStyle="sm" color="fg.muted">
            {t('removeMemberNotice', { name: removing?.fullName ?? '' })}
          </Text>
        }
        confirmLabel={t('removeMember')}
        cancelLabel={t('cancel')}
        colorPalette="red"
        role="alertdialog"
        isConfirming={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          await remove.mutateAsync({ userId: removing.userId });
          setRemoving(null);
        }}
      />
      {remove.isError ? (
        <ErrorState
          title={t('saveError')}
          message={resolveErrorCode(
            errors,
            apiErrorCode(remove.error),
            errors('unknown'),
          )}
        />
      ) : null}
    </ProjectSection>
  );
}
