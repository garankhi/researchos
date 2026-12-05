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
import { CalendarDays, Hash, Landmark, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import { useProjectHub } from '../hooks/use-project-hub';
import { useProjectAssociations } from '../hooks/use-project-associations';
import type { ProjectTab } from '../types';
import { ProjectBoard } from './project-board';
import { ProjectDetails } from './project-details';
import { ProjectMembers } from './project-members';
import { ProjectOutputs } from './project-outputs';
import { ProjectSidebar } from './project-sidebar';
import { ProjectActionMenu } from './project-controls';
import { ProjectStatusBadge } from './project-status-badge';

/**
 * The project's workspace.
 *
 * The layout follows the group workspace: a full-bleed white banner
 * carrying the project title and the tab strip, then a two-column grid on
 * the `#f6f6f6` canvas — the main column on the left, a summary sidebar
 * on the right.
 *
 * The board is the exception. A board is a wide thing: eight columns of
 * cards that the reader drags between, and the sidebar beside it takes
 * a third of the width away from the pipeline for a summary the reader
 * can get from the details tab. So on the board the sidebar is gone
 * and the board has the whole canvas, and the canvas itself is wider
 * than the workspace's usual measure so the columns have room to sit
 * side by side.
 *
 * The banner keeps its usual measure. The board grows past it rather
 * than pulling the title and the tab strip with it: the banner is the
 * page's frame, and a frame that changes width with the tab under it
 * moves the title out from under the reader every time they come back
 * to the board.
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

  /*
   * The group's and the direction's names live with the entities that
   * own them, so they are read back rather than printed as uuids.
   *
   * The names are resolved once here and handed to the details tab, so
   * the two places that show them read the same answer.
   */
  const {
    groupName,
    directionTitle,
    isLoading: isNaming,
  } = useProjectAssociations(project.groupId, project.directionId);

  /*
   * The board has the canvas to itself.
   *
   * The measure is wider than the workspace's usual one so the eight
   * columns have room to sit side by side, and the sidebar is dropped
   * so the board is not squeezed beside it.
   *
   * The measure is the width the eight columns need: eight 13rem
   * columns and the gaps between them, plus the canvas's own padding.
   * A board that has to scroll sideways to reach its last stage is a
   * board whose pipeline the reader cannot take in at once.
   *
   * The measure belongs to the canvas alone. The banner above keeps the
   * workspace's own measure, so the title and the tab strip do not move
   * when the reader goes to the board and back.
   */
  const boardOnly = activeTab === 'board';
  const measure = boardOnly ? '113rem' : '64rem';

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
                  <ProjectStatusBadge status={project.status} />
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

                {/*
                 * The project's own description.
                 *
                 * It is clamped, so a long description cannot push the
                 * banner past the fold — the hero is a frame, not a
                 * document. The details tab carries the full text.
                 */}
                {project.description ? (
                  <Text
                    textStyle="sm"
                    color="fg.muted"
                    lineClamp={3}
                    lineHeight="1.55"
                    overflowWrap="anywhere"
                  >
                    {project.description}
                  </Text>
                ) : null}

                <Flex gap="3" align="center" flexWrap="wrap" textStyle="sm">
                  {project.code ? (
                    <Flex align="center" gap="1.5" color="fg.muted">
                      <Icon as={Hash} boxSize="3.5" aria-hidden />
                      <Text as="span">{project.code}</Text>
                    </Flex>
                  ) : null}
                  {/*
                   * The group the project sits in. It is a link, so the
                   * reader can open the group's own workspace — a
                   * project is rarely read on its own.
                   */}
                  {project.groupId ? (
                    <Flex align="center" gap="1.5" color="fg.muted" minW="0">
                      <Icon as={Landmark} boxSize="3.5" aria-hidden />
                      <Text as="span" minW="0" truncate>
                        <EntityLink
                          entityType="GROUP"
                          entityId={project.groupId}
                          href={`/groups/${project.groupId}`}
                        >
                          {groupName ??
                            (isNaming ? t('loading') : project.groupId)}
                        </EntityLink>
                      </Text>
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

      {/*
       * The canvas below the banner.
       *
       * On the board it is wider and single-column, so the pipeline has
       * the whole width; on the other tabs it is the workspace's usual
       * two-column measure.
       */}
      <Container
        maxW={measure}
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Grid
          templateColumns={
            boardOnly
              ? 'minmax(0, 1fr)'
              : {
                  base: 'minmax(0, 1fr)',
                  lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
                }
          }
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
                groupName={groupName}
                directionTitle={directionTitle}
                isNaming={isNaming}
              />
            </Tabs.Content>
          </Box>

          {/*
           * The board has the canvas to itself, so the sidebar is only
           * rendered on the tabs that have room for it.
           */}
          {boardOnly ? null : (
            <ProjectSidebar
              project={project}
              members={members}
              milestones={milestones}
              outputCount={hub.projectOutputs.length}
              archived={archived}
            />
          )}
        </Grid>
      </Container>
    </Tabs.Root>
  );
}
