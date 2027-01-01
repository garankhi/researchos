'use client';

import { Box, Flex, Link, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import LocalLink from '@/components/ui/link';
import { entityHref } from '@/features/discovery';
import type { AssistantAnalyticsDto } from '@/lib/api/models';

export function AssistantAnalytics({
  report,
}: {
  report: AssistantAnalyticsDto;
}) {
  const t = useTranslations('assistant.analysis');
  const types = useTranslations('outputs.types');
  const fmt = useFormatter();
  const {
    rows,
    keyword,
    fromYear,
    toYear,
    authorName,
    groupName,
    activeProject,
    minimum,
    total,
    ungrouped,
    groupCount,
    groupBy,
    metric,
  } = report;
  const metrics: Record<string, string> = {
    outputs: t('outputs'),
    papers: t('papers'),
    projects: t('projects'),
    groups: t('groups'),
    people: t('people'),
    opportunities: t('opportunities'),
    records: t('records'),
  };
  const dimensions: Record<string, string> = {
    year: t('year'),
    author: t('author'),
    group: t('group'),
    type: t('type'),
    researcher: t('researcher'),
  };
  const filters = [
    keyword && t('keyword', { value: keyword }),
    groupName && t('byGroup', { value: groupName }),
    authorName && t('byAuthor', { value: authorName }),
    fromYear && toYear && fromYear === toYear
      ? t('inYear', { value: String(fromYear) })
      : fromYear && t('since', { value: String(fromYear) }),
    toYear && toYear !== fromYear && t('until', { value: String(toYear) }),
    activeProject && t('activeProject'),
    minimum > 1 && t('minimum', { value: minimum }),
  ].filter(Boolean);
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  return (
    <Stack
      as="section"
      aria-label={t('heading')}
      gap="3"
      borderWidth="1px"
      bg="bg.panel"
      p={{ base: '3', md: '4' }}
      minW="0"
      overflowWrap="anywhere"
    >
      <Text color="fg.muted" fontSize="xs">
        {t('scope')}
      </Text>
      <Flex gap="3" wrap="wrap" align="center">
        <Text
          fontSize="3xl"
          fontWeight="bold"
          lineHeight="1"
          fontVariantNumeric="tabular-nums"
          color="blue.fg"
        >
          {fmt.number(total)}
        </Text>
        <Text fontWeight="medium">{metrics[metric] ?? metric}</Text>
      </Flex>
      {filters.length > 0 && <Text fontSize="sm">{filters.join(' · ')}</Text>}
      {total === 0 && (
        <Text color="fg.muted" fontSize="sm">
          {groupBy !== 'none' && dimensions[groupBy] + ' · '}
          {t('zero')}
        </Text>
      )}
      {groupBy !== 'none' && rows.length > 0 && (
        <Stack gap="3" borderTopWidth="1px" pt="3">
          <Flex gap="2" align="baseline" justify="space-between" wrap="wrap">
            <Text fontSize="sm" fontWeight="semibold">
              {dimensions[groupBy] ?? groupBy}
            </Text>
            <Text fontSize="xs" color="fg.muted">
              {t('shown', {
                count: rows.length,
                total: groupCount,
                limit: report.limit,
              })}
            </Text>
          </Flex>
          <Stack as="ol" listStyleType="none" gap="3" m="0" p="0">
            {rows.map(({ label, count, kind, id }) => {
              const href = kind && id ? entityHref(kind, id) : null;
              const name =
                groupBy === 'type' && label && types.has(label)
                  ? types(label)
                  : label || t('unknown');
              return (
                <Stack as="li" gap="1" key={id ?? label}>
                  <Flex
                    justify="space-between"
                    gap="3"
                    align="baseline"
                    fontSize="sm"
                  >
                    {href ? (
                      <Link asChild color="blue.fg" minW="0">
                        <LocalLink href={href} prefetch={false}>
                          {name}
                        </LocalLink>
                      </Link>
                    ) : (
                      <Text>{name}</Text>
                    )}
                    <Text
                      fontWeight="semibold"
                      fontVariantNumeric="tabular-nums"
                      flexShrink="0"
                    >
                      {fmt.number(count)}
                    </Text>
                  </Flex>
                  <Box aria-hidden bg="bg.muted" h="1.5">
                    <Box
                      h="full"
                      bg="blue.solid"
                      width={String((100 * count) / maximum) + '%'}
                    />
                  </Box>
                </Stack>
              );
            })}
          </Stack>
          <Text color="fg.muted" fontSize="xs">
            {t('distinct')}
          </Text>
        </Stack>
      )}
      {!!ungrouped && (
        <Text fontSize="sm">
          {t('ungrouped', { count: ungrouped, dimension: groupBy })}
        </Text>
      )}
    </Stack>
  );
}
