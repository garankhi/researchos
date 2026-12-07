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
 *
 * The kind of container comes first and the container itself second:
 * the researcher says *what* the record belongs to — a group, a project
 * or nothing — and only then *which* group or project. Asking for the
 * group and the project at the same time would offer two empty lists
 * where one of them can never be filled in.
 */
export type RecordContainerKind = 'NONE' | 'GROUP' | 'PROJECT';

export interface RecordContainerSelection {
  /**
   * What the record belongs to.
   *
   * The kind is kept even while no group or project has been picked, so
   * the picker does not fall back to "nothing" the moment the second
   * dropdown is still empty.
   */
  kind?: RecordContainerKind;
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
  const kindId = useId();
  const targetId = useId();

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

  /*
   * The kind the researcher picked.
   *
   * A selection that carries a group or a project says what its kind
   * is, so a record that was filled in before the picker was split still
   * shows the right dropdowns.
   */
  const kind: RecordContainerKind =
    value.kind ??
    (value.projectId ? 'PROJECT' : value.groupId ? 'GROUP' : 'NONE');

  const isGroup = kind === 'GROUP';
  const isProject = kind === 'PROJECT';

  /**
   * The kind of container changes, so the container that was picked for
   * the old kind is dropped: a group and a project are two different
   * things, and keeping both would file the record into two rooms.
   */
  function changeKind(next: RecordContainerKind) {
    onChange({
      kind: next,
      groupId: next === 'GROUP' ? value.groupId : undefined,
      projectId: next === 'PROJECT' ? value.projectId : undefined,
      topicId: value.topicId,
    });
  }

  /**
   * The group or the project itself is picked.
   */
  function changeTarget(id: string) {
    onChange({
      ...value,
      kind,
      groupId: isGroup ? id || undefined : undefined,
      projectId: isProject ? id || undefined : undefined,
    });
  }

  return (
    <Stack gap="3">
      <Box>
        <Text asChild textStyle="sm" fontWeight="bold" mb="1">
          <label htmlFor={kindId}>{t('containerLabel')}</label>
        </Text>
        <Text textStyle="sm" color="fg.muted">
          {t('containerHint')}
        </Text>
      </Box>

      <NativeSelect.Root size="sm">
        <NativeSelect.Field
          id={kindId}
          value={kind}
          onChange={(event) =>
            changeKind(event.currentTarget.value as RecordContainerKind)
          }
        >
          <option value="NONE">{t('containerNone')}</option>
          <option value="GROUP">{t('groupLabel')}</option>
          <option value="PROJECT">{t('projectLabel')}</option>
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>

      {isGroup ? (
        <Box>
          <Text asChild textStyle="sm" fontWeight="bold" mb="1">
            <label htmlFor={targetId}>{t('groupLabel')}</label>
          </Text>
          <NativeSelect.Root size="sm" disabled={groupsQuery.isLoading}>
            <NativeSelect.Field
              id={targetId}
              value={value.groupId ?? ''}
              onChange={(event) => changeTarget(event.currentTarget.value)}
            >
              <option value="">{t('chooseGroup')}</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
        </Box>
      ) : null}

      {isProject ? (
        <Box>
          <Text asChild textStyle="sm" fontWeight="bold" mb="1">
            <label htmlFor={targetId}>{t('projectLabel')}</label>
          </Text>
          <NativeSelect.Root size="sm" disabled={projectsQuery.isLoading}>
            <NativeSelect.Field
              id={targetId}
              value={value.projectId ?? ''}
              onChange={(event) => changeTarget(event.currentTarget.value)}
            >
              <option value="">{t('chooseProject')}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
        </Box>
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
