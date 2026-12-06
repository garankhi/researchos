'use client';

import { Box, Button } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { ProjectCard, type Project } from '@/features/projects';
import { HubList, HubSection } from './hub-controls';

/**
 * The group's projects.
 *
 * The list is read from the projects endpoint rather than from the
 * group's own hub, so it follows the projects endpoint's own visibility
 * rules: a reader sees the projects of the group they may reach.
 *
 * The rows are the compact rows the other sections use — a rule between
 * them and the project's own contents — rather than a card of their own,
 * so the list reads like the members and directions lists beside it.
 *
 * The group is left out of a project's contents here: the group is the
 * page the reader is already on, so its name on every row would say
 * nothing they cannot see.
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
              <ProjectCard
                id={project.id}
                title={project.title}
                description={project.description}
                projectType={project.projectType}
                leadId={project.leadId}
                leadName={project.leadName}
                groupId={project.groupId}
                groupName={project.groupName}
                hideGroup
              />
            </Box>
          ))
        }
      </HubList>
    </HubSection>
  );
}
