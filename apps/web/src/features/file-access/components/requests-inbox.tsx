'use client';

import {
  Button,
  Container,
  Flex,
  Heading,
  Stack,
  Tabs,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useRouter } from '@/i18n/navigation';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useFileRequests } from '../hooks/use-file-requests';
import type { RequestAction, RequestsTab } from '../types';
import { FileRequestRow } from './file-request-row';
import { FileRequestsSkeleton } from './file-access-skeletons';
import { RequestDecisionDialog } from './request-decision-dialog';

export function RequestsInbox({
  userId,
  tab,
}: {
  userId: string;
  tab: RequestsTab;
}) {
  const t = useTranslations('fileAccess.requests');
  const router = useRouter();

  return (
    <Container as="main" maxW="3xl" py="6">
      <Stack gap="4">
        <Heading as="h1" size="xl">
          {t('title')}
        </Heading>
        <Tabs.Root
          value={tab}
          colorPalette="blue"
          activationMode="manual"
          onValueChange={({ value }) => {
            if (value === 'received' || value === 'sent')
              router.push(`/requests?tab=${value}`, { scroll: false });
          }}
        >
          <Tabs.List aria-label={t('title')}>
            <Tabs.Trigger value="received">{t('received')}</Tabs.Trigger>
            <Tabs.Trigger value="sent">{t('sent')}</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="received">
            {tab === 'received' && (
              <RequestList key={userId} userId={userId} tab={tab} />
            )}
          </Tabs.Content>
          <Tabs.Content value="sent">
            {tab === 'sent' && (
              <RequestList key={userId} userId={userId} tab={tab} />
            )}
          </Tabs.Content>
        </Tabs.Root>
      </Stack>
    </Container>
  );
}

function RequestList({ userId, tab }: { userId: string; tab: RequestsTab }) {
  const t = useTranslations('fileAccess.requests');
  const tErrors = useTranslations('errors');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<RequestAction | null>(null);
  const { data, isLoading, isFetching, listError, retry, decide, isDeciding } =
    useFileRequests(userId, tab, page);

  // A later page can empty while it is open. Step back, so it does not read
  // as having no requests at all.
  if (page > 1 && !isFetching && data?.items.length === 0) {
    setPage(Math.max(1, Math.min(page - 1, data.meta.totalPages)));
  }

  return (
    <Stack gap="4">
      {listError && (
        <ErrorState
          title={t('loadFailed')}
          message={resolveErrorCode(
            tErrors,
            apiErrorCode(listError),
            t('loadFailedDescription'),
          )}
          onRetry={() => void retry()}
        />
      )}
      {isLoading ? (
        <FileRequestsSkeleton />
      ) : data ? (
        data.items.length === 0 ? (
          <EmptyState title={t(`empty.${tab}`)} />
        ) : (
          <Stack
            as="ul"
            role="list"
            listStyleType="none"
            gap="0"
            borderWidth="1px"
            bg="bg.panel"
          >
            {data.items.map((request) => (
              <FileRequestRow
                key={request.id}
                request={request}
                tab={tab}
                onAction={setAction}
              />
            ))}
          </Stack>
        )
      ) : null}
      {(page > 1 || data?.meta.hasNextPage) && (
        <Flex justify="space-between" align="center" gap="2" wrap="wrap">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            {t('previous')}
          </Button>
          {data && (
            <Text textStyle="sm" color="fg.muted">
              {t('page', { page, total: Math.max(page, data.meta.totalPages) })}
            </Text>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!data?.meta.hasNextPage}
            onClick={() => setPage(page + 1)}
          >
            {t('next')}
          </Button>
        </Flex>
      )}
      {action && (
        <RequestDecisionDialog
          action={action}
          onClose={() => setAction(null)}
          onSubmit={(response) => decide({ action, response })}
          isSubmitting={isDeciding}
        />
      )}
    </Stack>
  );
}
