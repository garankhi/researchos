'use client';

import { useId, useMemo } from 'react';
import { Box, NativeSelect, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useCurrentUser } from '@/features/identity';
import { TopicCombobox } from '@/features/taxonomy';
import {
  useGroupsControllerFindAll,
  useProjectsControllerFindAll,
} from '@/lib/api';

/**
 * The container a finding is filed into.
 *
 * A record may belong to a research group, to a research project and to
 * a research topic. The container decides who may read the record once
 * its audience is widened to the group, so it is chosen at creation and
 * never changed afterwards.
 *
 * The picker offers only the containers the caller can reach: their own
 * groups and the projects they reach. A finding may also stand on its
 * own, with no container at all.
 */
export interface RecordContainerSelection {
  groupId?: string;
  projectId?: string;
  topicId?: string;
}

export function RecordContainerPicker({
  value,
  onChange,
}: {
  value: RecordContainerSelection;
  onChange: (next: RecordContainerSelection) => void;
}) {
  const t = useTranslations('recordDetails');
  const user = useCurrentUser();
  const groupId = useId();
  const projectId = useId();

  const groupsQuery = useGroupsControllerFindAll(
    { memberId: user?.id, limit: 100 },
    {
      query: {
        enabled: Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  const projectsQuery = useProjectsControllerFindAll(
    { limit: 100 },
    {
      query: {
        staleTime: 60 * 1000,
      },
    },
  );

  const groups = useMemo(
    () => groupsQuery.data?.items ?? [],
    [groupsQuery.data],
  );
  const projects = useMemo(
    () => projectsQuery.data?.items ?? [],
    [projectsQuery.data],
  );

  return (
    <Stack gap="3">
      <Box>
        <Text asChild textStyle="sm" fontWeight="bold" mb="1">
          <label htmlFor={groupId}>{t('containerLabel')}</label>
        </Text>
        <Text textStyle="sm" color="fg.muted">
          {t('containerHint')}
        </Text>
      </Box>

      {groups.length > 0 ? (
        <NativeSelect.Root size="sm">
          <NativeSelect.Field
            id={groupId}
            aria-label={t('groupLabel')}
            value={value.groupId ?? ''}
            onChange={(event) => {
              const next = event.currentTarget.value;
              onChange({ ...value, groupId: next || undefined });
            }}
          >
            <option value="">{t('noGroup')}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      ) : null}

      {projects.length > 0 ? (
        <NativeSelect.Root size="sm">
          <NativeSelect.Field
            id={projectId}
            aria-label={t('projectLabel')}
            value={value.projectId ?? ''}
            onChange={(event) => {
              const next = event.currentTarget.value;
              onChange({ ...value, projectId: next || undefined });
            }}
          >
            <option value="">{t('noProject')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      ) : null}

      <Box>
        <Text textStyle="sm" fontWeight="bold" mb="1">
          {t('topicLabel')}
        </Text>
        <TopicCombobox
          value={value.topicId ? [value.topicId] : []}
          onValueChange={(ids) =>
            onChange({ ...value, topicId: ids[0] ?? undefined })
          }
          placeholder={t('searchTopics')}
          searchFailedLabel={t('topicSearchFailed')}
          noResultsLabel={t('noMatches')}
          loadingLabel={t('loadingTopics')}
        />
      </Box>

      <Text textStyle="xs" color="fg.muted">
        {t('containerFixedNote')}
      </Text>
    </Stack>
  );
}
