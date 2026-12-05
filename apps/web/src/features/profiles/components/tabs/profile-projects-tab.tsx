'use client';

import { Box, Stack } from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { useTranslations } from 'next-intl';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { ProjectCard } from '@/features/projects';
import { useProfileProjects } from '../../hooks/use-profile-projects';

/**
 * The layout of one project card while the list loads.
 *
 * The bones match the card's shape — a title line, two description lines
 * and a row of names — so the list does not jump when it arrives.
 */
const projectCard: SkeletonResult = {
  name: 'profile-project-card',
  viewportWidth: 768,
  width: 640,
  height: 96,
  bones: [
    [0, 0, 62, 18, 0],
    [0, 28, 100, 12, 0],
    [0, 48, 74, 12, 0],
    [0, 72, 38, 14, 0],
  ],
};

/**
 * Reads a uuid the API sends as an open object.
 *
 * The generated model types the group's id as `{ [key: string]: unknown }`,
 * because the OpenAPI document describes it as an object with a uuid
 * format. The API sends a string, so it is narrowed back here.
 */
function readId(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * The projects of a researcher.
 *
 * The list is the projects the reader may see of that researcher: the
 * ones they lead, and — on their own profile — the ones they joined.
 */
export function ProfileProjectsTab({
  userId,
  isOwner = false,
}: {
  userId?: string;
  isOwner?: boolean;
}) {
  const t = useTranslations('profile');
  const { allProjects, isLoading, isFailed, refetch } = useProfileProjects({
    userId,
    isOwner,
    enabled: Boolean(userId),
  });

  if (isLoading) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ProjectListSkeleton />
      </Box>
    );
  }
  if (isFailed) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ErrorState title={t('loadError')} onRetry={refetch} />
      </Box>
    );
  }

  if (allProjects.length === 0) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <EmptyState
          title={t('projectsTab.emptyTitle')}
          message={t('projectsTab.emptyMessage')}
        />
      </Box>
    );
  }

  return (
    <Stack gap="4">
      {allProjects.map((project) => (
        <ProjectCard
          key={project.id}
          id={project.id}
          title={project.title}
          description={project.description}
          leadId={project.leadId}
          leadName={project.leadName}
          groupId={readId(project.groupId)}
          groupName={project.groupName}
        />
      ))}
    </Stack>
  );
}

/**
 * The space the project cards take while the list loads.
 */
function ProjectListSkeleton() {
  return (
    <Stack gap="4">
      {[0, 1, 2].map((index) => (
        <DelayedSkeleton
          key={index}
          layout={projectCard}
          announce={index === 0}
        />
      ))}
    </Stack>
  );
}
