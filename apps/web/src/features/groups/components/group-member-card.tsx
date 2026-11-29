'use client';

import { Avatar, Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { EntityLink } from '@/features/discovery';
import { useAcademicLabel, useDisplayName } from '@/features/profiles';
import type { Member } from '../types';

/**
 * One member of the group.
 *
 * ## Why the name is composed here
 *
 * The name, the rank and the degree are stored apart, and the display
 * name is composed from them at the moment it is shown — in the
 * reader's language. The member's own line carries the full forms of
 * the rank and the degree, because the display name already carries
 * the abbreviations.
 *
 * ## Why it is a component of its own
 *
 * The member list is rendered from a map, and the hooks that compose
 * the name cannot be called from inside a loop. A component per member
 * gives each one its own hooks.
 */
export function GroupMemberCard({
  member,
  canManage,
  children,
}: {
  /** The member the card shows. */
  member: Member;
  /** Whether the reader may manage the member. */
  canManage: boolean;
  /** The badge and the menu, rendered under the card's body. */
  children?: React.ReactNode;
}) {
  const displayName = useDisplayName(
    member.fullName,
    member.academicRank,
    member.academicDegree,
  );
  const rankLabel = useAcademicLabel('rank', member.academicRank);
  const degreeLabel = useAcademicLabel('degree', member.academicDegree);

  const subtitle = [rankLabel, degreeLabel, member.departmentUnit]
    .filter(Boolean)
    .join(' · ');

  return (
    <Flex direction={{ base: 'column', sm: 'row' }} gap="4" align="start">
      <Avatar.Root>
        {/*
         * The avatar's fallback needs the *bare* name rather than the
         * display name, because the fallback derives the initials from
         * it and a composed name would give the wrong initials.
         */}
        <Avatar.Fallback name={member.fullName} />
      </Avatar.Root>
      <Stack flex="1" minW="0" gap="2">
        <Heading as="h3" size="sm" pe={canManage ? '8' : '0'}>
          <EntityLink
            entityType="RESEARCHER"
            entityId={member.userId}
            href={`/profile/${member.userId}`}
          >
            {displayName}
          </EntityLink>
        </Heading>
        <Text textStyle="sm" color="fg.muted" overflowWrap="anywhere">
          {member.email}
        </Text>
        {subtitle ? (
          <Text textStyle="sm" color="fg.muted">
            {subtitle}
          </Text>
        ) : null}
        {member.bio ? (
          <Text textStyle="sm" color="fg.muted" lineClamp={2}>
            {member.bio}
          </Text>
        ) : null}
        {children}
      </Stack>
    </Flex>
  );
}

/**
 * The frame of a member row.
 *
 * The row is separated from the next one by a rule, and the last row
 * has none — the list does not end with a line under it.
 */
export function GroupMemberRow({
  member,
  isLast,
  children,
}: {
  /** The member the row shows. */
  member: Member;
  /** Whether the row is the last one in the list. */
  isLast: boolean;
  /** The row's body. */
  children: React.ReactNode;
}) {
  return (
    <Box
      key={member.userId}
      position="relative"
      borderBottomWidth={isLast ? '0' : '1px'}
      borderColor="border"
      pb={isLast ? '0' : '4'}
    >
      {children}
    </Box>
  );
}
