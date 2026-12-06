'use client';

import { Box, Button, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EntityLink } from '@/features/discovery';
import type { Project } from '@/features/projects';
import { HubList, HubSection } from './hub-controls';

/**
 * The group's projects.
 *
 * The list is read from the projects endpoint rather than from the
 * group's own hub, so it follows the projects endpoint's own visibility
 * rules: a reader sees the projects of the group they may reach.
 *
 * The rows are the same compact rows the other sections use — a title, a
 * short description and the person who leads the project — rather than
 * the project card, which carries the group's own name and therefore
 * repeats what the reader is already looking at.
 */
export function GroupProjects({
  groupId,
  query,
}: {
  /** The group the projects belong to. */
  groupId: string;
  /** The projects of the group. */
  query: Parameters<typeof HubList<Project>>[0]['query'];
}) {
  const t = useTranslations('groups');

  return (
    <HubSection
      title={t('projects')}
      action={
        /*
         * The creation lives on its own page, so the button is a link.
         * The group travels in the URL, so the creator finds the group
         * already chosen when the creation screen opens.
         */
        <Button asChild size="sm">
          <NextLink href={`/projects/new?groupId=${groupId}`}>
            {t('newProject')}
          </NextLink>
        </Button>
      }
    >
      <HubList query={query}>
        {(projects) =>
          projects.map((project, index) => (
            <Box
              key={project.id}
              position="relative"
              borderBottomWidth={index < projects.length - 1 ? '1px' : '0'}
              borderColor="border"
              pb={index < projects.length - 1 ? '4' : '0'}
            >
              <Stack gap="2">
                <Heading as="h3" size="md">
                  {/*
                   * The project is an entity of its own, so its name
                   * carries the same preview the rest of the platform
                   * gives it.
                   */}
                  <EntityLink
                    entityType="PROJECT"
                    entityId={project.id}
                    href={`/projects/${project.id}`}
                  >
                    {project.title}
                  </EntityLink>
                </Heading>
                {project.description ? (
                  <Text textStyle="sm" color="fg.muted" lineClamp={3}>
                    {project.description}
                  </Text>
                ) : null}
                {project.leadName ? (
                  <Text textStyle="sm" color="fg.muted">
                    {t('projectLead')}:{' '}
                    <EntityLink
                      entityType="RESEARCHER"
                      entityId={project.leadId}
                      href={`/profile/${project.leadId}`}
                    >
                      {project.leadName}
                    </EntityLink>
                  </Text>
                ) : null}
              </Stack>
            </Box>
          ))
        }
      </HubList>
    </HubSection>
  );
}
