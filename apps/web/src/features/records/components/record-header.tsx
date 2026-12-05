'use client';

import { Badge, Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import { EntityLink } from '@/features/discovery';
import type { RecordDetail } from '../types';

/**
 * The pill that names where a finding is in its lifecycle.
 *
 * The lifecycle only moves forward, so the colour moves with it: a draft
 * is a draft, a confirmed finding is one the researcher stands behind,
 * a validated one is one the platform trusts, and an archived one is
 * out of the way.
 */
export function RecordStatusBadge({ status }: { status: string }) {
  const t = useTranslations('records.badges');

  const palette =
    status === 'VALIDATED'
      ? 'green'
      : status === 'RESEARCHER_CONFIRMED'
        ? 'blue'
        : status === 'ARCHIVED'
          ? 'gray'
          : 'orange';

  return (
    <Badge variant="subtle" colorPalette={palette}>
      {t(status)}
    </Badge>
  );
}

/**
 * The pill that names who may read a finding.
 */
export function RecordVisibilityBadge({ visibility }: { visibility: string }) {
  const t = useTranslations('records.badges');
  return (
    <Badge variant="outline" colorPalette="gray">
      {t(visibility)}
    </Badge>
  );
}

/**
 * The header of a finding.
 *
 * It follows the work detail header: the badges first, then the title,
 * then the owner and the dates.
 */
export function RecordHeader({ record }: { record: RecordDetail }) {
  const t = useTranslations('records');
  const format = useFormatter();

  return (
    <Stack gap="4" minW="0">
      <Flex gap="2" align="center" flexWrap="wrap">
        <RecordStatusBadge status={record.recordStatus} />
        <RecordVisibilityBadge visibility={record.visibility} />
        {record.published ? (
          <Badge variant="subtle" colorPalette="teal">
            {t('publishedBadge')}
          </Badge>
        ) : null}
      </Flex>

      <Heading
        as="h1"
        size={{ base: 'xl', md: '2xl' }}
        fontWeight="bold"
        lineHeight="1.25"
      >
        {record.title}
      </Heading>

      <Flex gap="3" align="center" flexWrap="wrap">
        <Text textStyle="sm" color="fg.muted">
          {t('ownerLabel')}
        </Text>
        <Box>
          <EntityLink
            entityType="RESEARCHER"
            entityId={record.ownerId}
            href={`/profile/${record.ownerId}`}
          >
            {record.isOwner ? t('ownerIsYou') : t('ownerIsAnother')}
          </EntityLink>
        </Box>
      </Flex>

      <Flex gap="3" align="center" flexWrap="wrap">
        <Text textStyle="sm" color="fg.muted">
          {t('createdOn', {
            date: format.dateTime(new Date(record.createdAt), {
              dateStyle: 'medium',
              timeZone: 'UTC',
            }),
          })}
        </Text>
        {record.updatedAt !== record.createdAt ? (
          <Text textStyle="sm" color="fg.muted">
            {t('updatedOn', {
              date: format.dateTime(new Date(record.updatedAt), {
                dateStyle: 'medium',
                timeZone: 'UTC',
              }),
            })}
          </Text>
        ) : null}
      </Flex>
    </Stack>
  );
}
