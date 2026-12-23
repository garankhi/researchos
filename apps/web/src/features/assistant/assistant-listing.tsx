'use client';

import { Button, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, type ReactNode } from 'react';
import type { AssistantListDto } from '@/lib/api/models';

// A continuation belongs to the most recent result set, even when earlier
// messages have been expanded in the same thread.
export const ListContinuation = createContext<{
  messageId: string;
  send: (content: string) => void;
} | null>(null);

export function AssistantListing({
  messageId,
  listing,
  count,
  children,
}: {
  messageId: string;
  listing: AssistantListDto;
  count: number;
  children: ReactNode;
}) {
  const t = useTranslations('assistant.list');
  const filters = useTranslations('assistant.analysis');
  const statuses = useTranslations(
    listing.entity === 'opportunities'
      ? 'opportunities.statuses'
      : 'projects.statuses',
  );
  const continuation = useContext(ListContinuation);
  const {
    entity,
    order,
    offset,
    limit,
    fromYear,
    toYear,
    keyword,
    status,
    hasPdf,
  } = listing;
  const label = t(
    entity === 'papers'
      ? 'papers'
      : entity === 'groups'
        ? 'groups'
        : entity === 'opportunities'
          ? 'opportunities'
          : 'projects',
    { count },
  );
  const details = [
    t(order === 'random' ? 'random' : order === 'oldest' ? 'oldest' : 'newest'),
    keyword && filters('keyword', { value: keyword }),
    fromYear && toYear === fromYear
      ? filters('inYear', { value: String(fromYear) })
      : fromYear && filters('since', { value: String(fromYear) }),
    toYear &&
      toYear !== fromYear &&
      filters('until', { value: String(toYear) }),
    hasPdf !== undefined && t(hasPdf ? 'withPdf' : 'withoutPdf'),
    status && (statuses.has(status) ? statuses(status) : status),
  ].filter(Boolean);
  return (
    <Stack
      as="section"
      aria-label={label}
      gap="3"
      minW="0"
      overflowWrap="anywhere"
    >
      <Stack gap="1">
        <Text fontWeight="semibold">{label}</Text>
        <Text fontSize="sm" color="fg.muted">
          {details.join(' · ')}
        </Text>
      </Stack>
      {children}
      {count < limit ? (
        <Text role="status" color="fg.muted" fontSize="sm">
          {t(count || offset ? 'end' : 'empty')}
        </Text>
      ) : continuation?.messageId === messageId ? (
        <Button
          type="button"
          alignSelf="start"
          size="sm"
          variant="outline"
          colorPalette="blue"
          onClick={() => continuation.send(t('followUp', { limit }))}
        >
          {t('more', { limit })}
        </Button>
      ) : null}
    </Stack>
  );
}
