'use client';

import { Flex, Spinner, Stack } from '@chakra-ui/react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Phase } from './assistant-client';

export function AssistantProgress({ history }: { history: Phase[] }) {
  const t = useTranslations('assistant');
  const current = history.at(-1);
  return (
    <Stack gap="1.5" align="start">
      {history.length > 1 && (
        <Flex
          as="ol"
          listStyle="none"
          wrap="wrap"
          color="fg.muted"
          gap="1"
          fontSize="xs"
        >
          {history.slice(0, -1).map((phase, index) => (
            <Flex as="li" key={index} align="center" gap="1">
              {t(phase)}
              <ChevronRight size={13} aria-hidden />
            </Flex>
          ))}
        </Flex>
      )}
      <Flex
        role="status"
        aria-atomic="true"
        align="center"
        gap="2"
        color="blue.fg"
        fontSize="sm"
      >
        <Spinner
          size="xs"
          aria-hidden
          flexShrink="0"
          _motionReduce={{ animation: 'none' }}
        />
        {t(current ?? 'preparing')}
      </Flex>
    </Stack>
  );
}
