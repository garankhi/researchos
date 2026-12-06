'use client';

import {
  Badge,
  Box,
  Flex,
  Heading,
  Icon,
  Link,
  Stack,
  Text,
} from '@chakra-ui/react';
import { Layers } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useProfileProjects } from '../../hooks/use-profile-projects';
import type { ResearchProjectResponseDto } from '@/lib/api/models';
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
  projects: ResearchProjectResponseDto[];
  userId?: string;
}) {
  const t = useTranslations('profile');
  const tProjects = useTranslations('projects');
  const viewedUserId = userId ?? '';

  const projectsLed = projects.filter((project) =>
    project.leadIds?.includes(viewedUserId),
  );
  const memberProjects = projects.filter(
    (project) => !project.leadIds?.includes(viewedUserId),
  );

  const renderProjectRow = (
    project: ResearchProjectResponseDto,
    isLeader: boolean,
    showBottomBorder: boolean,
  ) => (
    <Box
      key={project.id}
      py="4"
      px={{ base: '4', md: '6' }}
      borderBottomWidth={showBottomBorder ? '1px' : '0'}
      borderColor="border"
    >
      <Flex
        direction={{ base: 'column', sm: 'row' }}
        gap="3"
        justify="space-between"
        align={{ base: 'flex-start', sm: 'flex-start' }}
      >
        <Flex gap="3" align="flex-start" flex="1" minW="0">
          <Flex
            boxSize="10"
            bg="bg.muted"
            align="center"
            justify="center"
            flexShrink={0}
            mt="0.5"
          >
            <Icon as={Layers} boxSize="5" color="fg.muted" aria-hidden />
          </Flex>

          <Stack gap="1" minW="0" flex="1">
            <Heading as="h3" size="sm" fontWeight="bold" lineHeight="1.35">
              <Link asChild>
                <NextLink href={`/projects/${project.id}`}>
                  {project.title}
                </NextLink>
              </Link>
            </Heading>

            <Text textStyle="xs" color="fg.muted">
              {tProjects(`types.${project.projectType}`)}
            </Text>

            {project.description ? (
              <Text
                textStyle="sm"
                color="fg.muted"
                lineClamp={2}
                lineHeight="1.55"
                pt="0.5"
              >
                {project.description}
              </Text>
            ) : null}
          </Stack>
        </Flex>

        <Badge
          variant="subtle"
          colorPalette={isLeader ? 'blue' : 'gray'}
          flexShrink={0}
        >
          {isLeader
            ? t('projectsTab.leaderBadge')
            : t('projectsTab.memberBadge')}
        </Badge>
      </Flex>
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
              renderProjectRow(project, true, idx < projectsLed.length - 1),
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
              renderProjectRow(project, false, idx < memberProjects.length - 1),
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
