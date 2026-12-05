'use client';

import { Box, Button, Container, Grid, Stack } from '@chakra-ui/react';
import { LockKeyhole, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { ErrorState, RouteFeedback } from '@/components/ui/feedback';
import { useRecord } from '../hooks/use-record';
import { RecordHeader } from './record-header';
import { RecordSidebar } from './record-sidebar';
import { RecordLifecycleActions } from './record-lifecycle-actions';
import { RecordKnowledge } from './record-knowledge';
import { RecordWorks } from './record-works';
import { RecordLineage } from './record-lineage';
import { RecordDetailSkeleton } from './record-skeletons';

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
    <Box as="main" flex="1" bg="home.background">
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
          pb={{ base: '5', md: '7' }}
        >
          <RecordHeader record={record} />
        </Container>
      </Box>

      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Stack gap="4" minW="0">
            <RecordKnowledge record={record} />
            <RecordWorks recordId={record.id} />
            <RecordLineage recordId={record.id} />
          </Stack>

          <Stack gap="4" minW="0">
            <RecordSidebar record={record} />
            <RecordLifecycleActions record={record} />
          </Stack>
        </Grid>
      </Container>
    </Box>
  );
}
