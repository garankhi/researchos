'use client';

import { Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRecordsControllerFindOne } from '@/lib/api';
import NextLink from '@/components/ui/link';
import { EmptyState, ErrorState } from '@/components/ui/feedback';

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated type of a nullable string is a record, so the value is
 * read through this helper: a value that is not a string is no value.
 */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * The findings a work reports.
 *
 * The relation is many to many: one paper usually rests on more than one
 * result, and one result may be written up in many works. The panel
 * therefore lists a set, not a single row.
 *
 * Each finding is read from its own detail endpoint, because the link
 * carries only the id — and because a finding the caller may not read
 * must not be named at all.
 */
export function OutputSourceRecords({ recordIds }: { recordIds: string[] }) {
  const t = useTranslations('outputs');

  if (recordIds.length === 0) {
    return (
      <Box bg="bg.panel" boxShadow="xs">
        <Flex
          px={{ base: '4', md: '6' }}
          py="4"
          borderBottomWidth="1px"
          borderColor="border"
          align="center"
          gap="2"
        >
          <Heading as="h2" size="md" fontWeight="bold">
            {t('detail.sourceRecordsTitle')}
          </Heading>
        </Flex>
        <Box p={{ base: '4', md: '6' }}>
          <EmptyState
            title={t('detail.sourceRecordsEmptyTitle')}
            message={t('detail.sourceRecordsEmptyMessage')}
          />
        </Box>
      </Box>
    );
  }

  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        gap="2"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {t('detail.sourceRecordsTitle')}
        </Heading>
      </Flex>
      <Box p={{ base: '4', md: '6' }}>
        <Stack gap="2">
          {recordIds.map((recordId) => (
            <OutputSourceRecord key={recordId} recordId={recordId} />
          ))}
        </Stack>
      </Box>
    </Box>
  );
}

/**
 * One finding, named and linked.
 */
function OutputSourceRecord({ recordId }: { recordId: string }) {
  const t = useTranslations('outputs');
  const query = useRecordsControllerFindOne(recordId, {
    query: { retry: false },
  });

  if (query.isError) {
    return (
      <ErrorState
        title={t('detail.sourceRecordsLoadError')}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const record = query.data;
  const claim = asText(record?.claim);

  return (
    <Flex
      asChild
      align="center"
      gap="2"
      justify="space-between"
      borderWidth="1px"
      px="3"
      py="2"
    >
      <NextLink href={`/records/${recordId}`}>
        <Box minW="0">
          <Text textStyle="sm" fontWeight="medium" overflowWrap="anywhere">
            {record?.title ?? t('detail.sourceRecordsUntitled')}
          </Text>
          {claim ? (
            <Text textStyle="xs" color="fg.muted" overflowWrap="anywhere">
              {claim}
            </Text>
          ) : null}
        </Box>
        <ArrowUpRight aria-hidden />
      </NextLink>
    </Flex>
  );
}
