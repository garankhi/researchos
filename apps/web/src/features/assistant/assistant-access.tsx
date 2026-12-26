'use client';

import { Button, Stack, Text } from '@chakra-ui/react';
import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { assistantClient, type Usage } from './assistant-client';

export const usageKey = (account: string) =>
  ['assistant', account, 'sidebar', 'usage'] as const;

export function useAssistantUsage(account: string) {
  return useQuery({
    queryKey: usageKey(account),
    queryFn: ({ signal }) => assistantClient.usage(signal),
    gcTime: 0,
    // Recheck only the advisory. Never replay a message or a review.
    refetchInterval: ({ state }) => {
      const seconds = state.data?.gatewayRetryAfterSeconds;
      return state.status === 'success' && seconds && seconds > 0
        ? Math.min(2_147_483_647, Math.ceil(seconds) * 1000)
        : false;
    },
  });
}

export function UsageAdvisory({
  usage,
  workspace = false,
}: {
  usage: Pick<
    Usage,
    | 'blockedReason'
    | 'costAlertReached'
    | 'costAlertUsd'
    | 'gatewayRetryAfterSeconds'
    | 'unknownCalls'
    | 'unpricedCalls'
    | 'estimatedUsd'
  >;
  workspace?: boolean;
}) {
  const t = useTranslations('assistant');
  const format = useFormatter();
  const { costAlertUsd, costAlertReached, gatewayRetryAfterSeconds } = usage;
  const cooldown = !usage.blockedReason && (gatewayRetryAfterSeconds ?? 0) > 0;
  const cost = costAlertReached && costAlertUsd != null;
  const incomplete = !!(usage.unknownCalls || usage.unpricedCalls);
  if (!cost && !cooldown && !(workspace && incomplete)) return null;
  return (
    <Stack
      role="status"
      bg="bg.warning"
      color="fg"
      px="4"
      py="2"
      gap="1"
      fontSize="sm"
    >
      {cost && (
        <Text>
          {t('costAlert', {
            amount: format.number(costAlertUsd, {
              maximumSignificantDigits: 6,
            }),
          })}
        </Text>
      )}
      {incomplete && (cost || workspace) && (
        <Text>
          {t(usage.estimatedUsd == null ? 'missingCost' : 'incompleteCost')}
        </Text>
      )}
      {cooldown && (
        <Text>
          {t('cooldown', { seconds: gatewayRetryAfterSeconds! })}{' '}
          {!workspace && t('keywordHelp')}
        </Text>
      )}
    </Stack>
  );
}

const reasonKey = {
  pilot: 'pilotBlocked',
  monthly_limit: 'monthBlocked',
  system_limit: 'systemBlocked',
} as const;

export function AssistantAccess({
  reason,
  checking,
  onCheck,
}: {
  reason: NonNullable<Usage['blockedReason']>;
  checking: boolean;
  onCheck: () => void;
}) {
  const t = useTranslations('assistant');
  return (
    <Stack align="center" gap="2" bg="bg.subtle" p="3">
      <Text role="status" textAlign="center">
        {t(reasonKey[reason])}
      </Text>
      <Button variant="outline" size="sm" loading={checking} onClick={onCheck}>
        {t('checkAccess')}
      </Button>
    </Stack>
  );
}
