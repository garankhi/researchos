'use client';

import {
  Box,
  Container,
  Flex,
  Grid,
  Heading,
  Icon,
  NativeSelect,
  Stack,
  Tabs,
  Text,
} from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { CreateGroupButton } from './create-group-button';
import { DiscoverableGroupCard } from './discoverable-group-card';
import { GroupSearchBar } from './group-search-bar';
import { useDiscoverableGroups } from '../hooks/use-discoverable-groups';
import {
  groupDiscoveryHref,
  groupDiscoveryScopes,
  readGroupDiscoveryScope,
  readGroupSearchTerm,
  type GroupDiscoveryScope,
} from '../group-discovery-parameters';

/**
 * One group card in the catalogue.
 *
 * The skeleton mirrors the card the catalogue renders: a title, a code
 * line, and a description block.
 */
const groupCardLayout: SkeletonResult = {
  name: 'discoverable-group-card',
  viewportWidth: 768,
  width: 672,
  height: 132,
  bones: [
    [0, 4, 56, 20, 0],
    [0, 34, 30, 14, 0],
    [0, 60, 88, 14, 0],
    [0, 82, 70, 14, 0],
    [0, 104, 26, 13, 0],
  ],
};

const scopeLabels = {
  all: 'tabAll',
  mine: 'tabMine',
} as const;

type GroupDiscoveryViewer = { id: string };

function GroupCatalogue({
  scope,
  search,
  userId,
  active,
}: {
  scope: GroupDiscoveryScope;
  search: string;
  userId: string;
  active: boolean;
}) {
  const t = useTranslations('groups.discovery');
  const groups = useDiscoverableGroups({ scope, search, enabled: active });

  if (!active) return null;

  return (
    <Stack gap="4">
      {groups.isLoading && (
        <>
          <Box bg="bg.panel" p={{ base: '4', lg: '5' }}>
            <DelayedSkeleton layout={groupCardLayout} />
          </Box>
          <Box bg="bg.panel" p={{ base: '4', lg: '5' }}>
            <DelayedSkeleton layout={groupCardLayout} announce={false} />
          </Box>
        </>
      )}
      {groups.isFailed && (
        <ErrorState
          title={t('loadError')}
          onRetry={() => void groups.refetch()}
        />
      )}
      {groups.isEmpty && (
        <EmptyState
          title={scope === 'mine' ? t('emptyMine') : t('empty')}
          message={
            search
              ? t('emptySearch')
              : scope === 'mine'
                ? t('emptyMineHint')
                : t('emptyHint')
          }
        />
      )}

      {groups.groups.map((group) => (
        <DiscoverableGroupCard key={group.id} group={group} userId={userId} />
      ))}
    </Stack>
  );
}

export function GroupsPage({ user }: { user: GroupDiscoveryViewer }) {
  const t = useTranslations('groups.discovery');
  const params = useSearchParams();
  const router = useRouter();
  const scope = readGroupDiscoveryScope(params.get('tab'));
  const search = readGroupSearchTerm(params.get('q'));

  function changeScope(value: string) {
    router.push(groupDiscoveryHref(readGroupDiscoveryScope(value), search), {
      scroll: false,
    });
  }

  /**
   * The term travels in the URL, so the search is a navigation rather
   * than a request the screen owns. The history entry is replaced: a
   * reader typing a term should not fill the back button with every
   * letter they typed.
   */
  function changeSearch(term: string) {
    router.replace(groupDiscoveryHref(scope, term), { scroll: false });
  }

  return (
    <Tabs.Root
      as="main"
      flex="1"
      bg="home.background"
      variant="line"
      colorPalette="blue"
      value={scope}
      onValueChange={({ value }) => changeScope(value)}
    >
      <Box
        bg={{ lg: 'bg.panel' }}
        borderBottomWidth={{ base: '0', lg: '1px' }}
        borderColor="border"
      >
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '2', lg: '12' }}
        >
          <Flex
            align="center"
            justify="space-between"
            gap="4"
            mb={{ base: '3', lg: '7' }}
          >
            <Heading as="h1" size={{ base: 'sm', lg: '2xl' }}>
              {t('pageTitle')}
            </Heading>
            <CreateGroupButton />
          </Flex>

          <Box w={{ base: 'full', lg: '76.5%' }} mb={{ base: '3', lg: '5' }}>
            <GroupSearchBar term={search} onSearch={changeSearch} />
          </Box>

          <Tabs.List
            hideBelow="lg"
            gap="8"
            borderBottomWidth="0"
            aria-label={t('showGroupsIn')}
          >
            {groupDiscoveryScopes.map((name) => (
              <Tabs.Trigger key={name} value={name} height="12" px="0">
                {t(scopeLabels[name])}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <Stack as="label" hideFrom="lg" mt="3" gap="2">
            <Text as="span" textStyle="sm" fontWeight="semibold">
              {t('showGroupsIn')}
            </Text>
            <NativeSelect.Root variant="plain" size="lg">
              <NativeSelect.Field
                value={scope}
                onChange={(event) => changeScope(event.target.value)}
                borderBottomWidth="2px"
                borderColor="blue.solid"
                ps="2"
              >
                {groupDiscoveryScopes.map((name) => (
                  <option key={name} value={name}>
                    {t(scopeLabels[name])}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Stack>
        </Container>
      </Box>

      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        pt={{ base: '3', lg: '5' }}
        pb="8"
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.9fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Stack gap="4" minW="0">
            {groupDiscoveryScopes.map((name) => (
              <Tabs.Content key={name} value={name} pt="0">
                <GroupCatalogue
                  scope={name}
                  search={search}
                  userId={user.id}
                  active={scope === name}
                />
              </Tabs.Content>
            ))}
          </Stack>

          <Stack as="aside" hideBelow="lg" bg="bg.panel" p="5" gap="4">
            <Heading as="h2" size="xl">
              {t('asideTitle')}
            </Heading>
            <Flex align="center" gap="4">
              <Text color="fg.muted" lineHeight="tall">
                {t('asideDescription')}
              </Text>
              <Icon boxSize="10" flexShrink="0" color="fg.muted" aria-hidden>
                <Users />
              </Icon>
            </Flex>
          </Stack>
        </Grid>
      </Container>
    </Tabs.Root>
  );
}
