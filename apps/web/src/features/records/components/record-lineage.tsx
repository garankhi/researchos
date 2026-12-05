'use client';

import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState } from '@/components/ui/feedback';
import { useRecordLineage } from '../hooks/use-record-lineage';
import { RecordSection } from './record-section';

/**
 * The lineage of a finding.
 *
 * The lineage says which finding this one stands on, and which ones
 * stand on it. Each edge names the other end, so the chain of reasoning
 * can be followed.
 */
export function RecordLineage({ recordId }: { recordId: string }) {
  const t = useTranslations('records.detail');
  const { edges, isLoading, isFailed, isEmpty, refetch } = useRecordLineage({
    recordId,
  });

  return (
    <RecordSection title={t('lineageTitle')}>
      {isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('lineageLoading')}
        </Text>
      ) : null}

      {isFailed ? (
        <Stack gap="2">
          <Text role="alert" textStyle="sm" color="fg.error">
            {t('lineageLoadError')}
          </Text>
          <Box alignSelf="flex-start">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
            >
              {t('retryAction')}
            </Button>
          </Box>
        </Stack>
      ) : null}

      {isEmpty ? (
        <EmptyState
          title={t('lineageEmptyTitle')}
          message={t('lineageEmptyMessage')}
        />
      ) : null}

      {edges.length > 0 ? (
        <Stack gap="2">
          {edges.map((edge) => {
            const otherId =
              edge.successorRecordId === recordId
                ? edge.predecessorRecordId
                : edge.successorRecordId;

            return (
              <Flex
                key={edge.id}
                align="center"
                gap="2"
                borderWidth="1px"
                px="3"
                py="2"
                wrap="wrap"
              >
                <Text textStyle="xs" color="fg.muted">
                  {edge.direction === 'OUTBOUND'
                    ? t('lineageStandsOn')
                    : t('lineageSupports')}
                </Text>
                {otherId ? (
                  <NextLink href={`/records/${otherId}`}>
                    <Flex align="center" gap="1">
                      <Text textStyle="sm" fontWeight="medium">
                        {t('lineageOtherRecord')}
                      </Text>
                      <ArrowRight aria-hidden />
                    </Flex>
                  </NextLink>
                ) : (
                  <Text textStyle="sm">{t('lineageRoot')}</Text>
                )}
                <Text textStyle="xs" color="fg.muted">
                  {edge.inheritanceType}
                </Text>
              </Flex>
            );
          })}
        </Stack>
      ) : null}

      <Box>
        <Text textStyle="xs" color="fg.muted">
          {t('lineageHint')}
        </Text>
      </Box>
    </RecordSection>
  );
}
