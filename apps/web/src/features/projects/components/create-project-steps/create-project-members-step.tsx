'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormSelect } from '@/components/ui/form';
import { PeopleComboboxField } from '@/features/discovery';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import {
  createProjectMemberSchema,
  type CreateProjectMemberInput,
} from '../../schemas/create-project.schema';
import type { CreateProjectMemberDraft } from '../../store/create-project-draft-store';
import { PROJECT_MEMBER_ROLES } from '../../types';

/**
 * The props of the add-member step.
 */
export interface CreateProjectMembersStepProps {
  /** The members the creator already added in the draft. */
  members: CreateProjectMemberDraft[];
  /** Adds a member to the draft. */
  onAdd: (member: CreateProjectMemberDraft) => void;
  /** Removes a member from the draft. */
  onRemove: (index: number) => void;
}

/**
 * The second step of the project creation flow: the roster.
 *
 * The step is **optional**. The creator becomes the project's lead by
 * creating it, so the project is never empty — the roster is what the
 * creator adds on top of that.
 *
 * ## Why the member is named by their id
 *
 * The project page adds a member the same way: the researcher is
 * identified by their id. The creator knows the ids of the colleagues
 * they work with — the platform hands them out on the members tab of
 * every project — and a picker would need an endpoint that reads the
 * researcher directory, which the API does not expose to ordinary
 * researchers.
 */
export function CreateProjectMembersStep({
  members,
  onAdd,
  onRemove,
}: CreateProjectMembersStepProps) {
  const t = useTranslations('projects.create');
  const tProjects = useTranslations('projects');

  const [submitError, setSubmitError] = useState<string | null>(null);

  const roles = PROJECT_MEMBER_ROLES.map((value) => ({
    value,
    label: tProjects(`roles.${value}`),
  }));

  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<CreateProjectMemberInput>({
    resolver: zodResolver(createProjectMemberSchema),
    defaultValues: { userId: '', role: 'CO_PI', membershipRole: 'MEMBER' },
  });

  /*
   * The name of the researcher the creator picked.
   *
   * The picker writes the id into the form; the name travels beside it,
   * so the roster the creator reads is written in names.
   */
  const [fullName, setFullName] = useState('');

  const submit = handleSubmit((values) => {
    setSubmitError(null);
    /*
     * The creator becomes the project's lead by creating it, so the
     * members they add are ordinary members. The authority is not chosen
     * here — it is changed later, on the project's roster.
     */
    onAdd({ userId: values.userId, role: values.role, fullName });
    /*
     * The form is emptied so the next member starts from a blank id.
     * The role is reset with it: a co-PI is the ordinary case, and
     * keeping the last choice would make a second one an accident.
     */
    reset({ userId: '', role: 'CO_PI', membershipRole: 'MEMBER' });
    setFullName('');
  });

  return (
    <Stack gap="5">
      <Box>
        <Heading as="h2" size="md" fontWeight="bold">
          {t('membersStep.title')}
        </Heading>
        <Text textStyle="sm" color="fg.muted" mt="2">
          {t('membersStep.description')}
        </Text>
      </Box>

      {members.length > 0 ? (
        <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
          <Heading as="h3" size="sm" fontWeight="bold" mb="3">
            {t('membersStep.added', { count: members.length })}
          </Heading>

          <Stack gap="4">
            {members.map((member, index) => (
              <Flex
                key={`${member.userId}-${index}`}
                direction={{ base: 'column', sm: 'row' }}
                gap="3"
                align="start"
                justify="space-between"
              >
                <Stack gap="1" minW="0">
                  <Text fontWeight="semibold" overflowWrap="anywhere">
                    {member.fullName || member.userId}
                  </Text>
                  <Badge variant="subtle" colorPalette="gray" alignSelf="start">
                    {tProjects(`roles.${member.role}`)}
                  </Badge>
                </Stack>

                <Button
                  variant="ghost"
                  size="sm"
                  flexShrink={0}
                  onClick={() => onRemove(index)}
                >
                  {t('membersStep.remove')}
                </Button>
              </Flex>
            ))}
          </Stack>
        </Box>
      ) : null}

      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
        <Heading as="h3" size="sm" fontWeight="bold" mb="3">
          {t('membersStep.addTitle')}
        </Heading>

        {submitError ? (
          <Box mb="4">
            <ErrorState title={t('membersStep.failed')} message={submitError} />
          </Box>
        ) : null}

        <form onSubmit={submit} noValidate>
          <Stack gap="4">
            <PeopleComboboxField
              name="userId"
              source="directory"
              control={control}
              label={t('membersStep.researcher')}
              placeholder={t('membersStep.searchResearcher')}
              searchFailedLabel={t('membersStep.researcherSearchFailed')}
              noResultsLabel={t('membersStep.noResearcherFound')}
              loadingLabel={t('membersStep.searchingResearchers')}
              searchHintLabel={t('membersStep.researcherSearchHint')}
              onPicked={(name) => setFullName(name)}
            />

            <FormSelect
              name="role"
              label={t('membersStep.role')}
              control={control}
            >
              {roles.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </FormSelect>

            <Flex justify="flex-end">
              <Button type="submit" disabled={!isDirty}>
                {t('membersStep.add')}
              </Button>
            </Flex>
          </Stack>
        </form>
      </Box>

      {members.length === 0 ? (
        <EmptyState
          title={t('membersStep.emptyTitle')}
          message={t('membersStep.emptyMessage')}
        />
      ) : null}
    </Stack>
  );
}
