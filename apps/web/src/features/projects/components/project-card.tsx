'use client';

import { Box, Flex, Heading, Icon, Link, Stack, Text } from '@chakra-ui/react';
import { Landmark, UserRound } from 'lucide-react';
import NextLink from '@/components/ui/link';
import { EntityLink } from '@/features/discovery';

/**
 * The card of one project.
 *
 * The card is presentational: every value it shows arrives as a prop,
 * and the card never reads a name of its own. A project carries only
 * the ids of its lead and its group, so the caller resolves those names
 * and hands them over — a card that fetched for itself would fire a
 * request per project in a list.
 *
 * The names are optional for the same reason. A project may have no
 * lead, no group, or neither, and the card then shows what it has
 * rather than printing a uuid.
 */
export interface ProjectCardProps {
  /** The project's id — used for the link to its workspace. */
  id: string;
  /** The project's title. */
  title: string;
  /** The project's description, or `null`. */
  description?: string | null;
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
  /** Extra actions, rendered under the card's content. */
  children?: React.ReactNode;
}

/**
 * The project card.
 *
 * The card shows the title, a short description, and the two entities a
 * project is read through — the person who leads it and the group it
 * belongs to. Each of them is a link, so the reader can open the
 * project's own workspace, the lead's profile, or the group's workspace
 * from the card.
 */
export function ProjectCard({
  id,
  title,
  description,
  leadId,
  leadName,
  groupId,
  groupName,
  href,
  children,
}: ProjectCardProps) {
  const titleHref = href ?? `/projects/${id}`;

  /*
   * The narrowed pairs, so the ids reach the link as ids and not as
   * the nullable fields the caller passed in. A name is only worth
   * linking when there is an id to link to, and a link is only worth
   * showing when there is a name to show — either one missing means the
   * row is left out, rather than a raw uuid standing in for a name.
   */
  const lead = leadId && leadName ? { id: leadId, name: leadName } : null;
  const group = groupId && groupName ? { id: groupId, name: groupName } : null;

  return (
    <Box
      as="article"
      bg="bg.panel"
      borderWidth="1px"
      borderColor="border"
      p={{ base: '4', md: '5' }}
    >
      <Stack gap="2.5">
        <Heading as="h3" size="md" fontWeight="bold" lineHeight="1.35">
          <Link asChild layerStyle="researchTextLink">
            <NextLink href={titleHref}>{title}</NextLink>
          </Link>
        </Heading>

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
                  as={UserRound}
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
                <Icon
                  as={Landmark}
                  boxSize="3.5"
                  color="fg.muted"
                  aria-hidden
                />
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
    </Box>
  );
}
