'use client';

import { Badge, Flex, Heading, Icon, Stack, Text } from '@chakra-ui/react';
import { Landmark, UserRoundStar } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import type { ProjectType } from '../types';

/**
 * The contents of one project entry.
 *
 * The component is content and layout only: it draws the project's own
 * name, what kind of project it is, a short description, the person who
 * leads it and the group it belongs to, and it arranges them. It carries
 * no surface of its own — no panel, no border, no padding — because the
 * place a project is listed decides what its entry looks like: the
 * search results sit on their own panels, while a group's list and a
 * researcher's profile put their rows inside a panel they already own.
 *
 * The entry is presentational too: every value it shows arrives as a
 * prop, and it never reads a name of its own. A project carries only
 * the ids of its lead and its group, so the caller resolves those names
 * and hands them over — an entry that fetched for itself would fire a
 * request per project in a list.
 *
 * The names are optional for the same reason. A project may have no
 * lead, no group, or neither, and the entry then shows what it has
 * rather than printing a uuid.
 *
 * The card is the one place a project entry is drawn, so every screen
 * that lists projects — the search results, a researcher's profile, a
 * group's hub — shows the same thing: the project's own name, what kind
 * of project it is, a short description, the person who leads it and
 * the group it belongs to. A screen that wants a different shape
 * passes a different `href`.
 */
export interface ProjectCardProps {
  /** The project's id — used for the link to its workspace. */
  id: string;
  /** The project's title. */
  title: string;
  /** The project's description, or `null`. */
  description?: string | null;
  /** The kind of project. */
  projectType?: ProjectType | null;
  /** The id of the person who leads the project, or `null`. */
  leadId?: string | null;
  /** The name of the person who leads the project, or `null`. */
  leadName?: string | null;
  /** The id of the group the project belongs to, or `null`. */
  groupId?: string | null;
  /** The name of the group the project belongs to, or `null`. */
  groupName?: string | null;
  /**
   * Overrides the target of the title link.
   *
   * A project normally links to its own workspace; a caller that lists
   * projects somewhere else may want the title to open that listing's
   * own detail view instead.
   */
  href?: string;
  /**
   * Hides the group the project belongs to.
   *
   * The group's own page lists its projects, so there the group is
   * already the page the reader is on — repeating its name on every
   * entry says nothing they cannot see.
   */
  hideGroup?: boolean;
  /** Extra actions, rendered under the entry's content. */
  children?: React.ReactNode;
}

/**
 * The contents of a project entry.
 *
 * The entry shows the title, the kind of project, a short description,
 * and the two entities a project is read through — the person who leads
 * it and the group it belongs to. Each of them is a link, so the reader
 * can open the project's own workspace, the lead's profile, or the
 * group's workspace from the entry.
 */
export function ProjectCard({
  id,
  title,
  description,
  projectType,
  leadId,
  leadName,
  groupId,
  groupName,
  href,
  hideGroup = false,
  children,
}: ProjectCardProps) {
  const t = useTranslations('projects');
  const titleHref = href ?? `/projects/${id}`;

  /*
   * The narrowed pairs, so the ids reach the link as ids and not as
   * the nullable fields the caller passed in. A name is only worth
   * linking when there is an id to link to, and a link is only worth
   * showing when there is a name to show — either one missing means the
   * row is left out, rather than a raw uuid standing in for a name.
   */
  const lead = leadId && leadName ? { id: leadId, name: leadName } : null;
  const group =
    !hideGroup && groupId && groupName
      ? { id: groupId, name: groupName }
      : null;

  return (
    <Stack gap="2.5">
      <Flex align="start" justify="space-between" gap="3">
        <Heading as="h3" size="md" fontWeight="bold" lineHeight="1.35" minW="0">
          <EntityLink
            entityType="PROJECT"
            entityId={id}
            href={titleHref}
            layerStyle="researchTextLink"
          >
            {title}
          </EntityLink>
        </Heading>
        {projectType ? (
          <Badge variant="subtle" colorPalette="gray" flexShrink={0}>
            {t(`types.${projectType}`)}
          </Badge>
        ) : null}
      </Flex>

      {description ? (
        <Text textStyle="sm" color="fg.muted" lineClamp={2} lineHeight="1.55">
          {description}
        </Text>
      ) : null}

      {lead || group ? (
        <Flex
          as="ul"
          listStyle="none"
          gapX="3"
          gapY="1"
          wrap="wrap"
          textStyle="sm"
          align="center"
        >
          {lead ? (
            <Flex as="li" align="center" gap="1.5" minW="0">
              <Icon
                as={UserRoundStar}
                boxSize="3.5"
                color="fg.muted"
                aria-hidden
              />
              <EntityLink
                entityType="RESEARCHER"
                entityId={lead.id}
                href={`/profile/${lead.id}`}
              >
                {lead.name}
              </EntityLink>
            </Flex>
          ) : null}
          {group ? (
            <Flex as="li" align="center" gap="1.5" minW="0">
              <Icon as={Landmark} boxSize="3.5" color="fg.muted" aria-hidden />
              <EntityLink
                entityType="GROUP"
                entityId={group.id}
                href={`/groups/${group.id}`}
              >
                {group.name}
              </EntityLink>
            </Flex>
          ) : null}
        </Flex>
      ) : null}

      {children}
    </Stack>
  );
}
