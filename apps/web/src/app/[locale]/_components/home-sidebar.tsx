'use client';

import {
  Box,
  Flex,
  Heading,
  Icon,
  Link,
  Stack,
  Text,
} from '@chakra-ui/react';
import { FolderKanban, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState } from '@/components/ui/feedback';
import { EntityLink } from '@/features/discovery';
import { useGroups } from '@/features/groups';
import { useOpportunities } from '@/features/opportunities';
import { HomeSidebarSkeleton } from './home-sidebar-skeletons';

const listLimit = 5;

/**
 * The home page's right column.
 *
 * Two short lists that would crowd the feed: the opportunities that are
 * open for applications, and the research groups that are active.
 *
 * The column is only rendered for a signed-in reader — both endpoints
 * need a session, so a signed-out visitor would see two failed requests
 * instead of two lists.
 */
export function HomeSidebar() {
  const t = useTranslations('home.sidebar');
  const opportunities = useOpportunities({
    status: 'OPEN',
    limit: listLimit,
  });
  const groups = useGroups({ limit: listLimit });

  const isLoading = opportunities.isLoading || groups.isLoading;

  if (isLoading) {
    return <HomeSidebarSkeleton />;
  }

  return (
    <Stack as="aside" gap="4" minW="0">
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
          {t('opportunitiesTitle')}
        </Heading>

        {opportunities.isFailed ? (
          <Text textStyle="sm" color="fg.error">
            {t('opportunitiesError')}
          </Text>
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
      </Box>

      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
          {t('groupsTitle')}
        </Heading>

        {groups.isFailed ? (
          <Text textStyle="sm" color="fg.error">
            {t('groupsError')}
          </Text>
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
      </Box>
    </Stack>
  );
}
