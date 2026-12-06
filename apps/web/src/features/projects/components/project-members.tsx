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
import { domainErrorCodes } from '@researchos/error-codes';
import { EntityLink, PeopleComboboxField } from '@/features/discovery';
import { resolveApiUrl } from '@/lib/api-url';
import {
  apiErrorCode,
  apiFieldErrorCodes,
  apiStatusCode,
} from '@/lib/api-error';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { resolveErrorCode } from '@/utils/error-messages';
import { FormModal } from '@/components/ui/form-modal';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { FormSelect } from '@/components/ui/form';
import { useProjectMemberMutations } from '../hooks/use-project-hub';
import {
  PROJECT_MEMBER_ROLES,
  PROJECT_MEMBERSHIP_ROLES,
  type ProjectMember,
  type ProjectMemberRole,
  type ProjectMembershipRole,
} from '../types';
import { ProjectRowMenu, ProjectSection } from './project-controls';

/**
 * The project's roster.
 *
 * The lead may add somebody, change the role somebody plays and remove
 * somebody. The capability comes from the payload, so a member sees the
 * roster and nothing else.
 *
 * Leadership is a membership property, not a column on the project, so
 * the badge reads `membershipRole` rather than the project's `leadId`.
 */
export function ProjectMembers({
  projectId,
  canManage,
  members,
  isLoading,
  isError,
  error,
  onRetry,
}: {
  projectId: string;
  canManage: boolean;
  members: ProjectMember[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const { add, update, remove } = useProjectMemberMutations(projectId);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ProjectMember | null>(null);
  const [reRole, setReRole] = useState<ProjectMember | null>(null);

  const roleOptions = PROJECT_MEMBER_ROLES.map((role) => ({
    value: role,
    label: t(`roles.${role}`),
  }));

  const membershipRoleOptions = PROJECT_MEMBERSHIP_ROLES.map((role) => ({
    value: role,
    label: t(`roles.${role}`),
  }));

  /*
   * The number of people who lead the project. The last leader cannot be
   * removed or demoted, so the roster knows who may still be touched.
   */
  const leaderCount = members.filter(
    (member) => member.membershipRole === 'PROJECT_LEADER',
  ).length;

  /*
   * The backend refuses to remove or demote the last leader of a
   * project with `project_lead_removal_denied` (HTTP 409). The refusal
   * is a message the lead has to read, so it goes to the snackbar
   * rather than staying in the dialog they just closed.
   */
  const reportLeadRemovalDenied = (failure: unknown) => {
    const code = apiErrorCode(failure);

    if (
      apiStatusCode(failure) !== 409 ||
      code !== domainErrorCodes.projects.projectLeadRemovalDenied
    ) {
      return;
    }

    showSnackbar({
      severity: 'error',
      message: resolveErrorCode(errors, code, errors('unknown'), 'domain'),
    });
  };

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
    membershipRole: z
      .string()
      .trim()
      .refine(
        (value) =>
          membershipRoleOptions.some((option) => option.value === value),
        { message: 'validation_failed' },
      ),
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
                    {/*
                     * The contribution role says what the person does in
                     * the project; the authority badge says what they may
                     * do. They are different concepts and both are shown.
                     */}
                    <Badge variant="subtle" colorPalette="blue">
                      {t(`roles.${member.role}`)}
                    </Badge>
                    {member.membershipRole === 'PROJECT_LEADER' ? (
                      <Badge variant="subtle" colorPalette="purple">
                        {t('leadBadge')}
                      </Badge>
                    ) : null}
                  </Flex>
                </Stack>

                {canManage ? (
                  <Box flexShrink={0}>
                    <ProjectRowMenu
                      label={t('memberActions')}
                      items={[
                        {
                          label: t('changeRole'),
                          onSelect: () => setReRole(member),
                        },
                        {
                          label: t('removeMember'),
                          danger: true,
                          /*
                           * The last leader of a project may not be
                           * removed: the backend refuses it. With more
                           * than one leader, one of them may go.
                           */
                          disabled:
                            member.membershipRole === 'PROJECT_LEADER' &&
                            leaderCount <= 1,
                          onSelect: () => setRemoving(member),
                        },
                      ]}
                    />
                  </Box>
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
            /*
             * A member added to a project is an ordinary member until
             * somebody is promoted. The creator is the project's lead by
             * the fact of creating it.
             */
            membershipRole: 'MEMBER',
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
          <PeopleComboboxField
            name="userId"
            container="project"
            containerId={projectId}
            label={t('researcher')}
            placeholder={t('searchResearcher')}
            searchFailedLabel={t('researcherSearchFailed')}
            noResultsLabel={t('noResearcherFound')}
            loadingLabel={t('searchingResearchers')}
            searchHintLabel={t('researcherSearchHint')}
          />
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
        defaultValues={{
          role: (reRole?.role ?? 'CO_PI') as string,
          membershipRole: (reRole?.membershipRole ?? 'MEMBER') as string,
        }}
        onSubmit={async (values) => {
          if (!reRole) return;
          await update.mutateAsync({
            userId: reRole.userId,
            role: values.role as ProjectMemberRole,
            membershipRole: values.membershipRole as ProjectMembershipRole,
          });
          setReRole(null);
        }}
        onSubmitError={(failure) => {
          reportLeadRemovalDenied(failure);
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
          {/*
           * The authority, not the contribution role. The last leader of
           * a project may not be demoted, and the backend refuses that
           * with `project_lead_removal_denied`.
           */}
          <FormSelect name="membershipRole" label={t('authorityRole')}>
            {membershipRoleOptions.map((option) => (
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
          <Stack gap="3">
            <Text textStyle="sm" color="fg.muted">
              {t('removeMemberNotice', { name: removing?.fullName ?? '' })}
            </Text>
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
          </Stack>
        }
        confirmLabel={t('removeMember')}
        cancelLabel={t('cancel')}
        colorPalette="red"
        role="alertdialog"
        isConfirming={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          try {
            await remove.mutateAsync({ userId: removing.userId });
            setRemoving(null);
          } catch (failure) {
            /*
             * The last leader of a project cannot be removed. The
             * refusal is shown in the snackbar so the lead reads it
             * even after the dialog closes.
             */
            reportLeadRemovalDenied(failure);
          }
        }}
      />
    </ProjectSection>
  );
}
