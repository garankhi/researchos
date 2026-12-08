'use client';

import {
  Box,
  Button,
  Flex,
  Heading,
  Icon,
  Link,
  Stack,
  Text,
} from '@chakra-ui/react';
import { FolderKanban, Layers, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { EntityLink } from '@/features/discovery';
import { useGroups } from '@/features/groups';
import { useOpportunities } from '@/features/opportunities';
import { useProjectsControllerFindAll } from '@/lib/api';
import { HomeSidebarSkeleton } from './home-sidebar-skeletons';

const listLimit = 5;

/**
 * One panel of the home page's right column.
 *
 * The header carries the title and the "view all" action, and a
 * separator closes it, so the panel reads the same way the profile
 * page's research section does.
 */
function SidebarPanel({
  title,
  onViewAll,
  children,
}: {
  title: string;
  onViewAll: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations('home.sidebar');

  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        justify="space-between"
        gap="3"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {title}
        </Heading>
        <Button
          variant="plain"
          size="xs"
          layerStyle="researchTextLink"
          px="0"
          onClick={onViewAll}
        >
          {t('viewAll')}
        </Button>
      </Flex>

      <Box px={{ base: '4', md: '6' }} py="4">
        {children}
      </Box>
    </Box>
  );
}

/**
 * The home page's right column.
 *
 * Three short lists that would crowd the feed: the opportunities that are
 * open for applications, the research groups that are active, and the
 * research projects the reader may reach.
 *
 * The column is only rendered for a signed-in reader — all three endpoints
 * need a session, so a signed-out visitor would see three failed requests
 * instead of three lists.
 */
export function HomeSidebar() {
  const t = useTranslations('home.sidebar');
  const router = useRouter();
  const opportunities = useOpportunities({
    status: 'OPEN',
    limit: listLimit,
  });
  const groups = useGroups({ limit: listLimit });
  const projects = useProjectsControllerFindAll(
    { page: 1, limit: listLimit },
    { query: { staleTime: 60 * 1000 } },
  );

  const projectItems = projects.data?.items ?? [];

  const isLoading =
    opportunities.isLoading || groups.isLoading || projects.isPending;

  if (isLoading) {
    return <HomeSidebarSkeleton />;
  }

  return (
    <Stack as="aside" gap="4" minW="0">
      <SidebarPanel
        title={t('opportunitiesTitle')}
        onViewAll={() => {
          router.push('/');
        }}
      >
        {opportunities.isFailed ? (
          <ErrorState
            title={t('opportunitiesError')}
            onRetry={() => void opportunities.refetch()}
          />
        ) : opportunities.opportunities.length === 0 ? (
          <EmptyState title={t('opportunitiesEmpty')} />
        ) : (
          <Stack gap="3">
            {opportunities.opportunities.map((opportunity) => (
              <Flex key={opportunity.id} align="flex-start" gap="2" minW="0">
                <Icon
                  as={FolderKanban}
                  boxSize="4"
                  color="fg.muted"
                  mt="0.5"
                  flexShrink={0}
                  aria-hidden
                />
                <Box minW="0">
                  <Link asChild textStyle="sm" layerStyle="researchTextLink">
                    <NextLink href={`/opportunities/${opportunity.id}`}>
                      {opportunity.title}
                    </NextLink>
                  </Link>
                  <Text textStyle="xs" color="fg.muted">
                    {t(`kinds.${opportunity.opportunityKind}`)}
                  </Text>
                </Box>
              </Flex>
            ))}
          </Stack>
        )}
      </SidebarPanel>

      <SidebarPanel
        title={t('groupsTitle')}
        onViewAll={() => {
          router.push('/');
        }}
      >
        {groups.isFailed ? (
          <ErrorState
            title={t('groupsError')}
            onRetry={() => void groups.refetch()}
          />
        ) : groups.groups.length === 0 ? (
          <EmptyState title={t('groupsEmpty')} />
        ) : (
          <Stack gap="3">
            {groups.groups.map((group) => (
              <Flex key={group.id} align="flex-start" gap="2" minW="0">
                <Icon
                  as={Users}
                  boxSize="4"
                  color="fg.muted"
                  mt="0.5"
                  flexShrink={0}
                  aria-hidden
                />
                <Box minW="0">
                  <EntityLink
                    entityType="GROUP"
                    entityId={group.id}
                    href={`/groups/${group.id}`}
                  >
                    {group.name}
                  </EntityLink>
                  <Text textStyle="xs" color="fg.muted" truncate>
                    {group.code}
                  </Text>
                </Box>
              </Flex>
            ))}
          </Stack>
        )}
      </SidebarPanel>

      <SidebarPanel
        title={t('projectsTitle')}
        onViewAll={() => {
          router.push('/');
        }}
      >
        {projects.isError ? (
          <Text textStyle="sm" color="fg.error">
            {t('projectsError')}
          </Text>
        ) : projectItems.length === 0 ? (
          <EmptyState title={t('projectsEmpty')} />
        ) : (
          <Stack gap="3">
            {projectItems.map((project) => (
              <Flex key={project.id} align="flex-start" gap="2" minW="0">
                <Icon
                  as={Layers}
                  boxSize="4"
                  color="fg.muted"
                  mt="0.5"
                  flexShrink={0}
                  aria-hidden
                />
                <Box minW="0">
                  <Link asChild textStyle="sm" layerStyle="researchTextLink">
                    <NextLink href={`/projects/${project.id}`}>
                      {project.title}
                    </NextLink>
                  </Link>
                  <Text textStyle="xs" color="fg.muted">
                    {t(`projectTypes.${project.projectType}`)}
                  </Text>
                </Box>
              </Flex>
            ))}
          </Stack>
        )}
      </SidebarPanel>
    </Stack>
  );
}
