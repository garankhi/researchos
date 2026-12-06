'use client';

import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  Icon,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { Compass, FolderKanban, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Direction, Group, GroupTab, Member, Opportunity } from '../types';
import { EntityLink } from '@/features/discovery';

/**
 * The group's right column.
 *
 * Mirrors the profile page's sidebar: a stats card on top, then the
 * lists that are too long to sit in the main column.
 */
export function GroupSidebar({
  group,
  members,
  directions,
  opportunities,
  active,
  onSelectTab,
}: {
  group: Group;
  members: Member[];
  directions: Direction[];
  opportunities: Opportunity[];
  active: boolean;
  onSelectTab: (tab: GroupTab) => void;
}) {
  const t = useTranslations('groups');
  const openOpportunities = opportunities.filter(
    (opportunity) => opportunity.status === 'OPEN',
  );
  /*
   * Leadership lives in the membership table: a leader of the group is a
   * member row whose role says GROUP_LEADER. A group may have several of
   * them, so the card shows every leader rather than one designated lead.
   */
  const leaders = members
    .filter((member) => member.role === 'GROUP_LEADER')
    .sort((left, right) => {
      // The primary lead (the group's own `leadId`) is listed first.
      const leadIds = group.leadIds ?? [];
      const rank = (userId: string) => {
        const index = leadIds.indexOf(userId);

        return index === -1 ? leadIds.length : index;
      };

      return rank(left.userId) - rank(right.userId);
    });

  return (
    <Stack as="aside" gap="4" minW="0">
      {/* 1. Group stats */}
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="4">
          {t('statsTitle')}
        </Heading>

        <SimpleGrid columns={3} gap="0" borderTopWidth="1px" pt="3.5">
          <Box pr="3" borderRightWidth="1px">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {members.length}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsMembers')}
            </Text>
          </Box>

          <Box px="3" borderRightWidth="1px">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {directions.length}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsDirections')}
            </Text>
          </Box>

          <Box pl="3">
            <Text fontSize="xl" fontWeight="bold" lineHeight="1.1">
              {openOpportunities.length}
            </Text>
            <Text textStyle="xs" color="fg.muted" mt="1">
              {t('statsOpportunities')}
            </Text>
          </Box>
        </SimpleGrid>

        {!active ? (
          <Text textStyle="xs" color="fg.muted" mt="3.5">
            {t('archivedNotice')}
          </Text>
        ) : null}
      </Box>

      {/* 2. Group lead */}
      {leaders.length > 0 ? (
        <Box bg="bg.panel" boxShadow="xs" p="5">
          <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
            {t('leadTitle')}
          </Heading>

          {leaders.length === 1 ? (
            <Flex align="center" gap="3" minW="0">
              <Flex
                boxSize="9"
                bg="bg.muted"
                align="center"
                justify="center"
                flexShrink={0}
              >
                <Icon as={Users} boxSize="4" color="fg.muted" aria-hidden />
              </Flex>
              <Box minW="0" flex="1">
                <EntityLink
                  entityType="RESEARCHER"
                  entityId={leaders[0].userId}
                  href={`/profile/${leaders[0].userId}`}
                >
                  {leaders[0].fullName}
                </EntityLink>
                <Text textStyle="xs" color="fg.muted" truncate>
                  {leaders[0].email}
                </Text>
              </Box>
              <Badge variant="subtle" colorPalette="blue" flexShrink={0}>
                {t('leaderBadge')}
              </Badge>
            </Flex>
          ) : (
            /*
             * Several leaders: the card lists them, one row each, in the
             * same shape as the single-lead row above.
             */
            <Stack gap="3">
              {leaders.map((leader) => (
                <Flex key={leader.userId} align="center" gap="3" minW="0">
                  <Flex
                    boxSize="9"
                    bg="bg.muted"
                    align="center"
                    justify="center"
                    flexShrink={0}
                  >
                    <Icon as={Users} boxSize="4" color="fg.muted" aria-hidden />
                  </Flex>
                  <Box minW="0" flex="1">
                    <EntityLink
                      entityType="RESEARCHER"
                      entityId={leader.userId}
                      href={`/profile/${leader.userId}`}
                    >
                      {leader.fullName}
                    </EntityLink>
                    <Text textStyle="xs" color="fg.muted" truncate>
                      {leader.email}
                    </Text>
                  </Box>
                  <Badge variant="subtle" colorPalette="blue" flexShrink={0}>
                    {t('leaderBadge')}
                  </Badge>
                </Flex>
              ))}
            </Stack>
          )}
        </Box>
      ) : null}

      {/* 3. Research directions summary */}
      {directions.length > 0 ? (
        <Box bg="bg.panel" boxShadow="xs" p="5">
          <Flex align="center" justify="space-between" gap="2" mb="3.5">
            <Heading as="h2" size="sm" fontWeight="bold">
              {t('directions')}
            </Heading>
            <Button
              variant="plain"
              size="xs"
              layerStyle="researchTextLink"
              px="0"
              onClick={() => onSelectTab('directions')}
            >
              {t('viewAll')}
            </Button>
          </Flex>

          <Stack gap="3">
            {directions.slice(0, 5).map((direction) => (
              <Flex key={direction.id} align="flex-start" gap="2" minW="0">
                <Icon
                  as={Compass}
                  boxSize="4"
                  color="fg.muted"
                  mt="0.5"
                  flexShrink={0}
                  aria-hidden
                />
                <Box minW="0">
                  <Text textStyle="sm" fontWeight="medium" lineClamp={2}>
                    {direction.title}
                  </Text>
                  {direction.topicPath ? (
                    <Text textStyle="xs" color="fg.muted" lineClamp={2}>
                      {direction.topicPath.topic.name}
                    </Text>
                  ) : null}
                </Box>
              </Flex>
            ))}
          </Stack>
        </Box>
      ) : null}

      {/* 4. Open opportunities summary */}
      {openOpportunities.length > 0 ? (
        <Box bg="bg.panel" boxShadow="xs" p="5">
          <Flex align="center" justify="space-between" gap="2" mb="3.5">
            <Heading as="h2" size="sm" fontWeight="bold">
              {t('opportunities')}
            </Heading>
            <Button
              variant="plain"
              size="xs"
              layerStyle="researchTextLink"
              px="0"
              onClick={() => onSelectTab('opportunities')}
            >
              {t('viewAll')}
            </Button>
          </Flex>

          <Stack gap="3">
            {openOpportunities.slice(0, 4).map((opportunity) => (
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
                  <Text textStyle="sm" fontWeight="medium" lineClamp={2}>
                    {opportunity.title}
                  </Text>
                  <Text textStyle="xs" color="fg.muted">
                    {t(`kinds.${opportunity.opportunityKind}`)}
                  </Text>
                </Box>
              </Flex>
            ))}
          </Stack>
        </Box>
      ) : null}
    </Stack>
  );
}
