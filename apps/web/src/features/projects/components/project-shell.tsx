'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Container,
  Flex,
  Grid,
  Heading,
  Icon,
  Stack,
  Tabs,
  Text,
} from '@chakra-ui/react';
import { CalendarDays, Hash, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useProjectHub } from '../hooks/use-project-hub';
import type { ProjectTab } from '../types';
import { ProjectBoard } from './project-board';
import { ProjectDetails } from './project-details';
import { ProjectMembers } from './project-members';
import { ProjectOutputs } from './project-outputs';
import { ProjectSidebar } from './project-sidebar';
import { ProjectActionMenu } from './project-controls';

/**
 * The project's workspace.
 *
 * The layout follows the group workspace: a full-bleed white banner
 * carrying the project title and the tab strip, then a two-column grid on
 * the `#f6f6f6` canvas — the main column on the left, a summary sidebar
 * on the right.
 */
export function ProjectShell({
  projectId,
  project,
  permissions,
  hub,
}: {
  projectId: string;
  project: NonNullable<ReturnType<typeof useProjectHub>['project']['data']>;
  permissions: NonNullable<ReturnType<typeof useProjectHub>['permissions']>;
  hub: ReturnType<typeof useProjectHub>;
}) {
  const t = useTranslations('projects');
  const [activeTab, setActiveTab] = useState<ProjectTab>('board');

  const members = hub.members.data ?? [];
  const milestones = hub.milestones.data ?? [];
  const archived = Boolean(project.archivedAt);

  return (
    <Tabs.Root
      as="main"
      flex="1"
      bg="home.background"
      variant="line"
      colorPalette="blue"
      value={activeTab}
      onValueChange={(details) => setActiveTab(details.value as ProjectTab)}
    >
      {/* Full-bleed white banner carrying the title, the badges and the tabs */}
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
        >
          <Stack gap="5" minW="0">
            <Flex
              direction={{ base: 'column', md: 'row' }}
              gap="4"
              align={{ base: 'stretch', md: 'flex-start' }}
              justify="space-between"
            >
              <Stack gap="3" minW="0">
                <Flex gap="2" align="center" flexWrap="wrap">
                  <Badge
                    variant="subtle"
                    colorPalette={archived ? 'gray' : 'green'}
                  >
                    {t(archived ? 'archived' : 'active')}
                  </Badge>
                  <Badge variant="subtle" colorPalette="blue">
                    {t(`types.${project.projectType}`)}
                  </Badge>
                  {permissions.isLead ? (
                    <Badge variant="subtle" colorPalette="purple">
                      {t('leadBadge')}
                    </Badge>
                  ) : null}
                </Flex>

                <Heading
                  as="h1"
                  size={{ base: 'xl', md: '2xl' }}
                  fontWeight="bold"
                  lineHeight="1.2"
                  overflowWrap="anywhere"
                >
                  {project.title}
                </Heading>

                <Flex gap="3" align="center" flexWrap="wrap" textStyle="sm">
                  {project.code ? (
                    <Flex align="center" gap="1.5" color="fg.muted">
                      <Icon as={Hash} boxSize="3.5" aria-hidden />
                      <Text as="span">{project.code}</Text>
                    </Flex>
                  ) : null}
                  <Flex align="center" gap="1.5" color="fg.muted">
                    <Icon as={Users} boxSize="3.5" aria-hidden />
                    <Text as="span">
                      {t('memberCount', { count: project.memberCount })}
                    </Text>
                  </Flex>
                  {project.startDate || project.endDate ? (
                    <Flex align="center" gap="1.5" color="fg.muted">
                      <Icon as={CalendarDays} boxSize="3.5" aria-hidden />
                      <Text as="span">
                        {t('dateRange', {
                          start: project.startDate ?? t('noDate'),
                          end: project.endDate ?? t('noDate'),
                        })}
                      </Text>
                    </Flex>
                  ) : null}
                </Flex>
              </Stack>

              {/*
               * The lead runs the project, so the lead is the one who may
               * re-scope it or archive it. The capability comes from the
               * payload rather than from the caller's role.
               */}
              {permissions.isLead ? (
                <ProjectActionMenu projectId={projectId} project={project} />
              ) : null}
            </Flex>

            <Tabs.List
              gap={{ base: '4', md: '7' }}
              borderBottomWidth="0"
              flexWrap="wrap"
            >
              <Tabs.Trigger value="board" height="12" px="0">
                {t('board')}
                {milestones.length > 0 ? (
                  <Badge variant="subtle" colorPalette="gray">
                    {milestones.length}
                  </Badge>
                ) : null}
              </Tabs.Trigger>

              <Tabs.Trigger value="members" height="12" px="0">
                {t('members')}
                {members.length > 0 ? (
                  <Badge variant="subtle" colorPalette="gray">
                    {members.length}
                  </Badge>
                ) : null}
              </Tabs.Trigger>

              <Tabs.Trigger value="outputs" height="12" px="0">
                {t('outputs')}
                {hub.projectOutputs.length > 0 ? (
                  <Badge variant="subtle" colorPalette="gray">
                    {hub.projectOutputs.length}
                  </Badge>
                ) : null}
              </Tabs.Trigger>

              <Tabs.Trigger value="details" height="12" px="0">
                {t('details')}
              </Tabs.Trigger>
            </Tabs.List>
          </Stack>
        </Container>
      </Box>

      {/* Two-column grid on the canvas below the banner */}
      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Box minW="0">
            <Tabs.Content value="board" pt="0">
              <ProjectBoard
                projectId={projectId}
                milestones={milestones}
                members={members}
                canManage={permissions.canManageMilestones}
                canEdit={permissions.canEditMilestones}
                isLoading={hub.milestones.isPending}
              />
            </Tabs.Content>

            <Tabs.Content value="members" pt="0">
              <ProjectMembers
                projectId={projectId}
                leadId={project.leadId}
                canManage={permissions.canManageMembers}
                members={members}
                isLoading={hub.members.isPending}
                isError={hub.members.isError}
                error={hub.members.error}
                onRetry={() => void hub.members.refetch()}
              />
            </Tabs.Content>

            <Tabs.Content value="outputs" pt="0">
              <ProjectOutputs
                outputs={hub.projectOutputs}
                isLoading={hub.outputs.isPending}
                isError={hub.outputs.isError}
                error={hub.outputs.error}
                onRetry={() => void hub.outputs.refetch()}
                hasGroup={Boolean(project.groupId)}
              />
            </Tabs.Content>

            <Tabs.Content value="details" pt="0">
              <ProjectDetails
                projectId={projectId}
                project={project}
                canManage={permissions.isLead}
                archived={archived}
              />
            </Tabs.Content>
          </Box>

          <ProjectSidebar
            project={project}
            members={members}
            milestones={milestones}
            outputCount={hub.projectOutputs.length}
            archived={archived}
          />
        </Grid>
      </Container>
    </Tabs.Root>
  );
}
