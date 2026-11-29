import { Badge, Box, Button, Flex, Link, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import NextLink from '@/components/ui/link';
import type {
  FileRequest,
  RequestAction,
  RequestActionKind,
  RequestsTab,
} from '../types';

const statusPalette = {
  PENDING: 'yellow',
  APPROVED: 'green',
  DECLINED: 'red',
  WITHDRAWN: 'gray',
  CANCELLED: 'gray',
  REVOKED: 'red',
};

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box minW="0" maxW="full">
      <Text as="dt" textStyle="xs" color="fg.muted" fontWeight="medium">
        {label}
      </Text>
      <Text
        as="dd"
        textStyle="sm"
        whiteSpace="pre-wrap"
        overflowWrap="anywhere"
      >
        {children}
      </Text>
    </Box>
  );
}

export function FileRequestRow({
  request,
  tab,
  onAction,
}: {
  request: FileRequest;
  tab: RequestsTab;
  onAction: (action: RequestAction) => void;
}) {
  const t = useTranslations('fileAccess.requests');
  const format = useFormatter();
  const { file, article, grant, requester, owner } = request;
  const received = tab === 'received';
  const status = grant?.revokedAt ? 'REVOKED' : request.status;

  function date(value: string) {
    return (
      <time dateTime={value}>
        {format.dateTime(new Date(value), {
          dateStyle: 'medium',
          timeStyle: 'short',
        })}
      </time>
    );
  }

  function action(kind: RequestActionKind, targetId = request.id) {
    onAction({ kind, request, targetId });
  }

  return (
    <Stack
      as="li"
      gap="3"
      p="4"
      borderBottomWidth="1px"
      _last={{ borderBottomWidth: '0' }}
    >
      <Flex justify="space-between" align="start" gap="2">
        <Text fontWeight="semibold" minW="0" overflowWrap="anywhere">
          {file.fileName ?? t('unknownFile')}
        </Text>
        <Badge colorPalette={statusPalette[status]} flexShrink="0">
          {t(`status.${status}`)}
        </Badge>
      </Flex>
      <Flex
        as="dl"
        direction={{ base: 'column', sm: 'row' }}
        wrap="wrap"
        columnGap="6"
        rowGap="2"
      >
        <Detail label={received ? t('requester') : t('owner')}>
          {received
            ? requester.fullName
            : (owner?.fullName ?? t('unknownOwner'))}
        </Detail>
        <Detail label={t('article')}>
          {article.title !== null ? (
            <Link asChild variant="underline" colorPalette="blue">
              <NextLink href={`/outputs/${article.id}`}>
                {article.title}
              </NextLink>
            </Link>
          ) : (
            t('unknownArticle')
          )}
        </Detail>
        <Detail label={t('sentAt')}>{date(request.createdAt)}</Detail>
        {request.decidedAt && (
          <Detail label={t('decidedAt')}>{date(request.decidedAt)}</Detail>
        )}
      </Flex>
      {(request.message || request.response || request.cancelReason) && (
        <Stack as="dl" gap="2">
          {request.message && (
            <Detail label={t('message')}>{request.message}</Detail>
          )}
          {request.response && (
            <Detail label={t('response')}>{request.response}</Detail>
          )}
          {request.cancelReason && (
            <Detail label={t('cancelReason')}>
              {request.cancelReason === 'FILE_UNAVAILABLE' ||
              request.cancelReason === 'FILE_NOT_PRIVATE'
                ? t(`reason.${request.cancelReason}`)
                : t('reason.unknown')}
            </Detail>
          )}
        </Stack>
      )}
      {status === 'PENDING' ? (
        <Flex gap="2" wrap="wrap">
          {received ? (
            <>
              <Button
                size="sm"
                disabled={!file.isAvailable}
                onClick={() => action('approve')}
              >
                {t('action.approve')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => action('decline')}
              >
                {t('action.decline')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => action('withdraw')}
            >
              {t('action.withdraw')}
            </Button>
          )}
        </Flex>
      ) : received && grant && !grant.revokedAt ? (
        <Button
          size="sm"
          variant="outline"
          alignSelf="start"
          onClick={() => action('revoke', grant.id)}
        >
          {t('action.revoke')}
        </Button>
      ) : null}
    </Stack>
  );
}
