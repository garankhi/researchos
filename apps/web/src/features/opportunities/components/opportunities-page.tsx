'use client';

import {
  Badge,
  Box,
  Button,
  Container,
  Flex,
  Heading,
  Link,
  NativeSelect,
  Stack,
  Text,
} from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import NextLink from '@/components/ui/link';
import { RequireAuth, RequireOnboarding } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import { useOpportunitiesControllerFindAll } from '@/lib/api';
import { statusPalette } from './opportunity-header';
import type { Opportunity } from '../types';

const statuses = ['OPEN', 'FILLED', 'CLOSED', 'EXPIRED'] as const;
type CatalogueStatus = (typeof statuses)[number];

const cardLayout: SkeletonResult = {
  name: 'opportunity-catalogue-card',
  viewportWidth: 768,
  width: 672,
  height: 112,
  bones: [
    [0, 2, 26, 16, 0],
    [0, 28, 65, 22, 0],
    [0, 60, 90, 14, 0],
    [0, 84, 40, 14, 0],
  ],
};

function catalogueHref(status: CatalogueStatus, page = 1) {
  const params = new URLSearchParams();
  if (status !== 'OPEN') params.set('status', status);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/opportunities?${query}` : '/opportunities';
}

function OpportunityCard({ opportunity }: { opportunity: Opportunity }) {
  const t = useTranslations('opportunities');
  const format = useFormatter();
  return (
    <Stack
      as="article"
      gap="2"
      bg="bg.panel"
      borderWidth="1px"
      p={{ base: '4', lg: '5' }}
    >
      <Flex gap="2" wrap="wrap">
        <Badge
          variant="subtle"
          colorPalette={statusPalette(opportunity.status)}
        >
          {t(`statuses.${opportunity.status}`)}
        </Badge>
        <Badge variant="subtle" colorPalette="gray">
          {t(`kinds.${opportunity.opportunityKind}`)}
        </Badge>
      </Flex>
      <Heading as="h2" size="md" overflowWrap="anywhere">
        <Link asChild color="blue.fg">
          <NextLink href={`/opportunities/${opportunity.id}`}>
            {opportunity.title}
          </NextLink>
        </Link>
      </Heading>
      {(opportunity.expectedRole || opportunity.description) && (
        <Text
          textStyle="sm"
          color="fg.muted"
          lineClamp={2}
          overflowWrap="anywhere"
        >
          {opportunity.expectedRole || opportunity.description}
        </Text>
      )}
      <Text textStyle="sm" color="fg.muted">
        {opportunity.applicationDeadline
          ? t('deadline', {
              date: format.dateTime(new Date(opportunity.applicationDeadline), {
                dateStyle: 'medium',
              }),
            })
          : t('noDeadline')}
      </Text>
    </Stack>
  );
}

function Catalogue({
  status,
  page,
}: {
  status: CatalogueStatus;
  page: number;
}) {
  const t = useTranslations('opportunities.discovery');
  const opportunityText = useTranslations('opportunities');
  const common = useTranslations('common');
  const router = useRouter();
  const query = useOpportunitiesControllerFindAll({
    status,
    page,
    limit: 12,
    archived: 'false',
    sort: '-publishedAt',
  });
  const data = query.data;
  const lastPage = data ? Math.max(1, data.meta.totalPages) : 1;

  return (
    <Container as="main" maxW="3xl" py={{ base: '4', md: '8' }}>
      <Stack gap="5">
        <Flex
          justify="space-between"
          align={{ base: 'stretch', sm: 'end' }}
          direction={{ base: 'column', sm: 'row' }}
          gap="4"
        >
          <Heading as="h1" size={{ base: 'xl', md: '2xl' }}>
            {t('title')}
          </Heading>
          <Stack as="label" gap="1" flexShrink="0">
            <Text textStyle="sm" fontWeight="semibold">
              {t('statusFilter')}
            </Text>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field
                value={status}
                onChange={(event) => {
                  const next = statuses.find(
                    (value) => value === event.target.value,
                  );
                  if (next) router.push(catalogueHref(next));
                }}
              >
                {statuses.map((value) => (
                  <option key={value} value={value}>
                    {opportunityText(`statuses.${value}`)}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Stack>
        </Flex>
        {query.isPending &&
          [0, 1, 2].map((index) => (
            <Box
              key={index}
              bg="bg.panel"
              borderWidth="1px"
              p={{ base: '4', lg: '5' }}
            >
              <DelayedSkeleton layout={cardLayout} announce={index === 0} />
            </Box>
          ))}
        {query.isError && (
          <ErrorState
            title={t('loadError')}
            onRetry={() => void query.refetch()}
          />
        )}
        {data && (
          <Stack gap="3">
            {data.items.length === 0 && (
              <EmptyState title={t('empty')} message={t('emptyHint')} />
            )}
            {data.items.map((item) => (
              <OpportunityCard key={item.id} opportunity={item} />
            ))}
            {(page > 1 || data.meta.hasNextPage) && (
              <Flex
                as="nav"
                aria-label={t('pagination')}
                justify="space-between"
                align="center"
                wrap="wrap"
                gap="2"
              >
                {page > 1 && (
                  <Button asChild size="sm" variant="outline">
                    <NextLink
                      href={catalogueHref(status, Math.min(page - 1, lastPage))}
                    >
                      {t('previous')}
                    </NextLink>
                  </Button>
                )}
                {page <= lastPage && (
                  <Text textStyle="sm" color="fg.muted">
                    {t('page', { page, total: lastPage })}
                  </Text>
                )}
                {data.meta.hasNextPage && (
                  <Button asChild size="sm" variant="outline">
                    <NextLink href={catalogueHref(status, page + 1)}>
                      {common('next')}
                    </NextLink>
                  </Button>
                )}
              </Flex>
            )}
          </Stack>
        )}
      </Stack>
    </Container>
  );
}

export function OpportunitiesPage() {
  const params = useSearchParams();
  const status =
    statuses.find((value) => value === params.get('status')) ?? 'OPEN';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,7}$/.test(rawPage) ? Number(rawPage) : 1;

  return (
    <RequireAuth returnTo={catalogueHref(status, page)}>
      <RequireOnboarding>
        <Catalogue status={status} page={page} />
      </RequireOnboarding>
    </RequireAuth>
  );
}
