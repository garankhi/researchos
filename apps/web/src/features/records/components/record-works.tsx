'use client';

import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { EmptyState } from '@/components/ui/feedback';
import { useRecordOutputs } from '../hooks/use-record-outputs';
import { RecordSection } from './record-section';

/**
 * The works that report a finding.
 *
 * A record stays internal until a work reports it, so this list is
 * where the researcher sees the finding become public.
 */
export function RecordWorks({ recordId }: { recordId: string }) {
  const t = useTranslations('records.detail');
  const { works, isLoading, isFailed, isEmpty, refetch } = useRecordOutputs({
    recordId,
  });

  return (
    <RecordSection title={t('worksTitle')}>
      {isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('worksLoading')}
        </Text>
      ) : null}

      {isFailed ? (
        <Stack gap="2">
          <Text role="alert" textStyle="sm" color="fg.error">
            {t('worksLoadError')}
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
          title={t('worksEmptyTitle')}
          message={t('worksEmptyMessage')}
        />
      ) : null}

      {works.length > 0 ? (
        <Stack gap="2">
          {works.map((work) => (
            <Flex
              key={work.id}
              asChild
              align="center"
              gap="2"
              justify="space-between"
              borderWidth="1px"
              px="3"
              py="2"
            >
              <NextLink href={`/outputs/${work.id}`}>
                <Box minW="0">
                  <Text
                    textStyle="sm"
                    fontWeight="medium"
                    overflowWrap="anywhere"
                  >
                    {work.title ?? t('untitledWork')}
                  </Text>
                  {work.doi ? (
                    <Text
                      textStyle="xs"
                      color="fg.muted"
                      overflowWrap="anywhere"
                    >
                      {work.doi}
                    </Text>
                  ) : null}
                </Box>
                <ArrowUpRight aria-hidden />
              </NextLink>
            </Flex>
          ))}
        </Stack>
      ) : null}
    </RecordSection>
  );
}
