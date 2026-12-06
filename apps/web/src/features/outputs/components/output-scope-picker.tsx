'use client';

import { useId, useMemo } from 'react';
import { Badge, Box, NativeSelect, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useCurrentUser } from '@/features/identity';
import { useGroupsControllerFindAll } from '@/lib/api';
import { useProjectsControllerFindAll } from '@/lib/api';
import type { OutputScopeDtoScopeType } from '@/lib/api/models/outputScopeDtoScopeType';

/**
 * The posting context of a work, chosen before it is written.
 *
 * The scope decides two things at once: who owns the work — and so who
 * may change its audience later — and who may read it now. It is fixed
 * at creation, because moving a work to another container would
 * silently change who may edit it.
 *
 * The picker offers only the containers the caller can actually post
 * into: their own groups and the projects they reach. A personal post is
 * always available and needs no container.
 */
export interface OutputScopeSelection {
  scopeType: OutputScopeDtoScopeType;
  scopeGroupId?: string;
  scopeProjectId?: string;
}

/**
 * The scope types that need a container, and the code that says so.
 *
 * The codes are catalog keys: the message catalog resolves them into the
 * user's own language, and the raw code never reaches the screen.
 */
export const OUTPUT_SCOPE_GROUP_REQUIRED = 'output_scope_group_required';
export const OUTPUT_SCOPE_PROJECT_REQUIRED = 'output_scope_project_required';

/**
 * The code for a scope that names a container but does not have one yet.
 *
 * A group or a project scope without its container is not a valid post:
 * the container decides who owns the work and who may read it, so an
 * empty one has to be refused before the work is created.
 *
 * Returns `undefined` for a personal scope and for a complete one.
 */
export function missingScopeCode(
  scope: OutputScopeSelection,
): string | undefined {
  if (scope.scopeType === 'GROUP' && !scope.scopeGroupId) {
    return OUTPUT_SCOPE_GROUP_REQUIRED;
  }
  if (scope.scopeType === 'PROJECT' && !scope.scopeProjectId) {
    return OUTPUT_SCOPE_PROJECT_REQUIRED;
  }
  return undefined;
}

export function OutputScopePicker({
  value,
  onChange,
  disabled = false,
  errorMessage,
}: {
  value: OutputScopeSelection;
  onChange: (next: OutputScopeSelection) => void;
  disabled?: boolean;
  /** The localized reason the current scope cannot be submitted. */
  errorMessage?: string;
}) {
  const t = useTranslations('outputScope');
  const user = useCurrentUser();
  const scopeId = useId();
  const groupId = useId();
  const projectId = useId();

  const groupsQuery = useGroupsControllerFindAll(
    { memberId: user?.id, limit: 100 },
    {
      query: {
        enabled: !disabled && Boolean(user?.id),
        staleTime: 60 * 1000,
      },
    },
  );

  const projectsQuery = useProjectsControllerFindAll(
    { limit: 100 },
    {
      query: {
        enabled: !disabled,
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

  const scopeItems = useMemo(() => {
    const items: { label: string; value: OutputScopeDtoScopeType }[] = [
      { label: t('personalOption'), value: 'PERSONAL' },
    ];
    if (groups.length > 0) {
      items.push({ label: t('groupOption'), value: 'GROUP' });
    }
    if (projects.length > 0) {
      items.push({ label: t('projectOption'), value: 'PROJECT' });
    }
    return items;
  }, [groups.length, projects.length, t]);

  /**
   * Switching the scope drops the container that no longer applies.
   *
   * A group id must never travel with a project scope, and the other way
   * round: the payload carries only the field that belongs to the chosen
   * scope, so a stale id cannot be submitted with the wrong container.
   */
  function changeScope(next: OutputScopeDtoScopeType) {
    if (next === 'GROUP') {
      onChange({
        scopeType: 'GROUP',
        ...(value.scopeGroupId ? { scopeGroupId: value.scopeGroupId } : {}),
      });
      return;
    }
    if (next === 'PROJECT') {
      onChange({
        scopeType: 'PROJECT',
        ...(value.scopeProjectId
          ? { scopeProjectId: value.scopeProjectId }
          : {}),
      });
      return;
    }
    onChange({ scopeType: 'PERSONAL' });
  }

  return (
    <Stack gap="3">
      <Box>
        <Text asChild textStyle="sm" fontWeight="bold" mb="1">
          <label htmlFor={scopeId}>{t('label')}</label>
        </Text>
        <Text textStyle="sm" color="fg.muted">
          {t('hint')}
        </Text>
      </Box>

      <NativeSelect.Root size="sm" disabled={disabled}>
        <NativeSelect.Field
          id={scopeId}
          value={value.scopeType}
          onChange={(event) =>
            changeScope(event.currentTarget.value as OutputScopeDtoScopeType)
          }
        >
          {scopeItems.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>

      {value.scopeType === 'GROUP' && groups.length > 0 ? (
        <NativeSelect.Root size="sm" disabled={disabled}>
          <NativeSelect.Field
            id={groupId}
            aria-label={t('groupOption')}
            value={value.scopeGroupId ?? ''}
            onChange={(event) => {
              const next = event.currentTarget.value;
              onChange({ scopeType: 'GROUP', scopeGroupId: next });
            }}
          >
            <option value="">{t('groupPlaceholder')}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      ) : null}

      {value.scopeType === 'PROJECT' && projects.length > 0 ? (
        <NativeSelect.Root size="sm" disabled={disabled}>
          <NativeSelect.Field
            id={projectId}
            aria-label={t('projectOption')}
            value={value.scopeProjectId ?? ''}
            onChange={(event) => {
              const next = event.currentTarget.value;
              onChange({ scopeType: 'PROJECT', scopeProjectId: next });
            }}
          >
            <option value="">{t('projectPlaceholder')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
      ) : null}

      {value.scopeType !== 'PERSONAL' ? (
        <Badge variant="subtle" colorPalette="blue" alignSelf="flex-start">
          {t('containerNote')}
        </Badge>
      ) : null}

      {errorMessage ? (
        <Text role="alert" textStyle="sm" color="fg.error">
          {errorMessage}
        </Text>
      ) : null}

      <Text textStyle="xs" color="fg.muted">
        {t('fixedNote')}
      </Text>
    </Stack>
  );
}
