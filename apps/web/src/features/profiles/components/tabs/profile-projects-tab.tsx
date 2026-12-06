'use client';

import { Box, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { ProjectCard, type Project } from '@/features/projects';
import { useProfileProjects } from '../../hooks/use-profile-projects';
import { ProfileTabSkeleton } from '../profile-skeletons';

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
        <ProfileTabSkeleton tab="projects" />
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

  return <ProfileProjectList projects={allProjects} userId={userId} />;
}

/**
 * The two project sections of the tab: the projects the researcher leads
 * and the projects they are a member of.
 *
 * The split is read from the payload's own leader list, not from the
 * query's caller-relative lists — those describe the signed-in reader,
 * which on another researcher's profile would put every project in the
 * wrong section.
 */
function ProfileProjectList({
  projects,
  userId,
}: {
  projects: Project[];
  userId?: string;
}) {
  const t = useTranslations('profile');
  const viewedUserId = userId ?? '';

  const projectsLed = projects.filter((project) =>
    project.leadIds?.includes(viewedUserId),
  );
  const memberProjects = projects.filter(
    (project) => !project.leadIds?.includes(viewedUserId),
  );

  /*
   * The row frame belongs to the list, not to the project: the rows sit
   * inside a panel the tab already owns, and a rule between them is what
   * separates one project from the next. The project itself only
   * supplies its contents.
   *
   * There is no badge here. The tab is already split into the projects
   * the researcher leads and the projects they belong to, so a badge
   * saying which of the two it is would repeat the heading above it.
   */
  const renderProjectRow = (project: Project, showBottomBorder: boolean) => (
    <Box
      key={project.id}
      py="4"
      px={{ base: '4', md: '6' }}
      borderBottomWidth={showBottomBorder ? '1px' : '0'}
      borderColor="border"
    >
      <ProjectCard
        id={project.id}
        title={project.title}
        description={project.description}
        projectType={project.projectType}
        leadId={project.leadId}
        leadName={project.leadName}
        groupId={project.groupId}
        groupName={project.groupName}
      />
    </Box>
  );

  return (
    <Stack gap="4">
      <Box bg="bg.panel" boxShadow="xs">
        <Box
          px={{ base: '4', md: '6' }}
          py="4"
          borderBottomWidth="1px"
          borderColor="border"
        >
          <Heading as="h2" size="md" fontWeight="bold">
            {t('projectsTab.ledTitle')} ({projectsLed.length})
          </Heading>
        </Box>
        <Box>
          {projectsLed.length > 0 ? (
            projectsLed.map((project, idx) =>
              renderProjectRow(project, idx < projectsLed.length - 1),
            )
          ) : (
            <Box px={{ base: '4', md: '6' }} py="4">
              <Text textStyle="sm" color="fg.muted">
                {t('projectsTab.emptyLedMessage')}
              </Text>
            </Box>
          )}
        </Box>
      </Box>

      <Box bg="bg.panel" boxShadow="xs">
        <Box
          px={{ base: '4', md: '6' }}
          py="4"
          borderBottomWidth="1px"
          borderColor="border"
        >
          <Heading as="h2" size="md" fontWeight="bold">
            {t('projectsTab.memberTitle')} ({memberProjects.length})
          </Heading>
        </Box>
        <Box>
          {memberProjects.length > 0 ? (
            memberProjects.map((project, idx) =>
              renderProjectRow(project, idx < memberProjects.length - 1),
            )
          ) : (
            <Box px={{ base: '4', md: '6' }} py="4">
              <Text textStyle="sm" color="fg.muted">
                {t('projectsTab.emptyMemberMessage')}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    </Stack>
  );
}
