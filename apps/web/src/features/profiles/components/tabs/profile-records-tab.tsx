'use client';

import { Box, Flex, Heading } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import {
  RecordsCard,
  toRecordsCardData,
  type RecordsCardData,
} from '@/features/records';
import { useProfileRecords } from '../../hooks/use-profile-records';
import { ProfileTabSkeleton } from '../profile-skeletons';

/**
 * The research records of a researcher.
 *
 * The layout follows the outputs tab: one panel, a heading with the
 * count, then one card per record separated by a rule. The card is the
 * shared `RecordsCard` from the records feature, so a record reads the
 * same here as it does behind a work.
 */
export function ProfileRecordsTab({
  userId,
  ownerName,
  ownerAvatarUrl,
}: {
  userId?: string;
  /** The display name of the researcher the profile belongs to. */
  ownerName: string;
  /** The avatar path of that researcher, or `null`. */
  ownerAvatarUrl: string | null;
}) {
  const t = useTranslations('profile');
  const { records, isLoading, isFailed, refetch } = useProfileRecords({
    userId,
  });

  if (isLoading) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ProfileTabSkeleton tab="records" />
      </Box>
    );
  }

  if (isFailed) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ErrorState title={t('loadError')} onRetry={refetch} />
      </Box>
    );
  }

  if (records.length === 0) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <EmptyState
          title={t('recordsTab.emptyTitle')}
          message={t('recordsTab.emptyMessage')}
        />
      </Box>
    );
  }

  /*
   * The list answers with the full record, but the card reads the
   * linked shape: it wants the owner's name and picture, which the
   * record carries only as an id. Every record in this list belongs to
   * the researcher whose profile is open, so the two fields come from
   * the profile rather than from a second request per row.
   */
  const cards: RecordsCardData[] = records.map((record) =>
    toRecordsCardData({
      id: record.id,
      title: record.title,
      claim: typeof record.claim === 'string' ? record.claim : null,
      recordStatus: record.recordStatus,
      visibility: record.visibility,
      ownerId: record.ownerId,
      ownerName,
      ownerAvatarUrl,
      published: record.published,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }),
  );

  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        justify="space-between"
        gap="3"
        flexWrap="wrap"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {t('recordsTab.title')} ({cards.length})
        </Heading>
      </Flex>

      <Box>
        {cards.map((card, index) => (
          <Box
            key={card.id}
            py="5"
            px={{ base: '4', md: '6' }}
            borderBottomWidth={index < cards.length - 1 ? '1px' : '0'}
            borderColor="border"
          >
            <RecordsCard data={card} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}
