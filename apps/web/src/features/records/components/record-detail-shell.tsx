'use client';

import { Box, Button, Container, Flex, Stack, Tabs } from '@chakra-ui/react';
import { LockKeyhole, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { ErrorState, RouteFeedback } from '@/components/ui/feedback';
import { useRecord } from '../hooks/use-record';
import { RecordHeader } from './record-header';
import { RecordDetailActionsMenu } from './record-detail-actions-menu';
import { RecordKnowledge } from './record-knowledge';
import { RecordFiles } from './record-files';
import { RecordWorks } from './record-works';
import { RecordLineage } from './record-lineage';
import { RecordValidations } from './record-validations';
import { RecordDetailSkeleton } from './record-skeletons';

/**
 * The detail screen of a record.
 *
 * The screen is read in three passes: what the record says, what was
 * made from it, and what it stands on. Each pass is a tab, so a reader
 * opens only the one they came for.
 */
export function RecordDetailShell({ recordId }: { recordId?: string }) {
  const t = useTranslations('records.detail');
  const common = useTranslations('common');
  const {
    record,
    isLoading,
    isFailed,
    isForbidden,
    isNotFound,
    isEmpty,
    refetch,
  } = useRecord({ recordId });

  if (isLoading) {
    return <RecordDetailSkeleton />;
  }

  if (isFailed && !record) {
    return (
      <Box flex="1" bg="home.background">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '4', md: '8' }}
        >
          <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
            <ErrorState title={t('loadError')} onRetry={() => void refetch()} />
          </Box>
        </Container>
      </Box>
    );
  }

  if (isForbidden) {
    return (
      <RouteFeedback
        icon={<LockKeyhole aria-hidden />}
        title={t('accessDeniedTitle')}
        description={t('accessDeniedMessage')}
        action={
          <Button asChild>
            <NextLink href="/">{common('backToHome')}</NextLink>
          </Button>
        }
      />
    );
  }

  if (isEmpty || isNotFound || !record) {
    return (
      <RouteFeedback
        icon={<SearchX aria-hidden />}
        title={t('notFoundTitle')}
        description={t('notFoundMessage')}
        action={
          <Button asChild>
            <NextLink href="/">{common('backToHome')}</NextLink>
          </Button>
        }
      />
    );
  }

  return (
    <Tabs.Root
      as="main"
      flex="1"
      bg="home.background"
      defaultValue="finding"
      variant="line"
      colorPalette="blue"
    >
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
          pb="0"
        >
          <Stack gap="5" minW="0">
            <RecordHeader record={record} />

            <Flex
              direction={{ base: 'column', sm: 'row' }}
              gap="3"
              align={{ base: 'stretch', sm: 'center' }}
              justify="space-between"
            >
              <Tabs.List
                gap={{ base: '5', md: '7' }}
                borderBottomWidth="0"
                flexWrap="wrap"
              >
                <Tabs.Trigger value="finding" height="12" px="0">
                  {t('tabFinding')}
                </Tabs.Trigger>
                <Tabs.Trigger value="works" height="12" px="0">
                  {t('tabWorks')}
                </Tabs.Trigger>
                <Tabs.Trigger value="lineage" height="12" px="0">
                  {t('tabLineage')}
                </Tabs.Trigger>
                <Tabs.Trigger value="validations" height="12" px="0">
                  {t('tabValidations')}
                </Tabs.Trigger>
              </Tabs.List>

              <Flex
                gap="2"
                flexShrink={0}
                align="center"
                justify="flex-end"
                wrap="wrap"
                pb={{ base: '3', sm: '0' }}
              >
                <RecordDetailActionsMenu record={record} />
              </Flex>
            </Flex>
          </Stack>
        </Container>
      </Box>

      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Tabs.Content value="finding" pt="0">
          <Stack gap="4" minW="0">
            <RecordKnowledge record={record} />
            <RecordFiles record={record} />
          </Stack>
        </Tabs.Content>

        <Tabs.Content value="works" pt="0">
          <Stack gap="4" minW="0">
            <RecordWorks recordId={record.id} isOwner={record.isOwner} />
          </Stack>
        </Tabs.Content>

        <Tabs.Content value="lineage" pt="0">
          <Stack gap="4" minW="0">
            <RecordLineage recordId={record.id} isOwner={record.isOwner} />
          </Stack>
        </Tabs.Content>

        <Tabs.Content value="validations" pt="0">
          <Stack gap="4" minW="0">
            <RecordValidations
              recordId={record.id}
              validations={record.validations}
              canValidate={record.canValidate}
              isOwner={record.isOwner}
            />
          </Stack>
        </Tabs.Content>
      </Container>
    </Tabs.Root>
  );
}
