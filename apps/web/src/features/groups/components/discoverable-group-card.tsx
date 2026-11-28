'use client';

import { Badge, Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import type { DiscoverableGroup } from '../group-discovery-parameters';
import { isOwnGroup } from '../group-discovery-parameters';

/**
 * One group in the discovery catalogue.
 *
 * The card carries the group's name, its code and its description.
 *
 * When the group is surfaced because it matches the reader's research
 * interests, the card opens with a short label and a separator line, so
 * the reason for the suggestion is visible on the card itself rather
 * than only in a heading above the list.
 */
export function DiscoverableGroupCard({
  group,
  userId,
}: {
  group: DiscoverableGroup;
  userId: string;
}) {
  const t = useTranslations('groups.discovery');
  const format = useFormatter();

  return (
    <Stack
      as="article"
      bg="bg.panel"
      borderWidth="1px"
      borderColor="border"
      gap="0"
    >
      {group.matchesInterests ? (
        <Stack gap="3" px={{ base: '4', lg: '5' }} pt={{ base: '4', lg: '5' }}>
          <Text textStyle="xs" fontWeight="semibold" color="fg.muted">
            {t('matchesInterests')}
          </Text>
          <Box borderBottomWidth="1px" borderColor="border" />
        </Stack>
      ) : null}

      <Stack gap="3" p={{ base: '4', lg: '5' }}>
        <Flex
          justify="space-between"
          align="start"
          gap={{ base: '3', lg: '5' }}
        >
          <Stack gap="2" minW="0" flex="1">
            <Heading
              as="h3"
              size={{ base: 'sm', lg: 'md' }}
              overflowWrap="anywhere"
            >
              <EntityLink
                entityType="GROUP"
                entityId={group.id}
                href={`/groups/${group.id}`}
              >
                {group.name}
              </EntityLink>
            </Heading>

            <Flex align="center" gap="2" wrap="wrap">
              <Text textStyle="sm" color="fg.muted">
                {group.code}
              </Text>
              {isOwnGroup(group, userId) ? (
                <Badge colorPalette="green" variant="subtle">
                  {t('yourGroup')}
                </Badge>
              ) : null}
            </Flex>

            {group.description ? (
              <Text
                textStyle="sm"
                color="fg.muted"
                lineClamp={3}
                overflowWrap="anywhere"
              >
                {group.description}
              </Text>
            ) : null}
          </Stack>
        </Flex>

        <Box>
          <Text asChild textStyle="sm" color="fg.muted">
            <time dateTime={group.updatedAt}>
              {format.dateTime(new Date(group.updatedAt), {
                dateStyle: 'medium',
                timeZone: 'UTC',
              })}
            </time>
          </Text>
        </Box>
      </Stack>
    </Stack>
  );
}
