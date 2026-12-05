'use client';

import { useState } from 'react';
import { Box, Button, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordLifecycle } from '../hooks/use-record-lifecycle';
import type { RecordDetail } from '../types';

/**
 * The actions that move a finding through its lifecycle.
 *
 * The lifecycle only moves forward: DRAFT → RESEARCHER_CONFIRMED →
 * VALIDATED, and ARCHIVED is reachable from anywhere.
 *
 * A refusal is a **state**, not a notification: the backend refuses a
 * confirm without a claim and a method, and a validate without
 * evidence, so the message appears next to the button that was refused
 * rather than in a snackbar that vanishes.
 */
export function RecordLifecycleActions({ record }: { record: RecordDetail }) {
  const t = useTranslations('records.lifecycle');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const lifecycle = useRecordLifecycle();
  const [refusal, setRefusal] = useState<{ action: string; message: string }>();

  const isOwner = record.isOwner;
  const isArchived = record.recordStatus === 'ARCHIVED';

  async function run(
    action: 'confirm' | 'validate' | 'archive',
    successMessage: string,
  ) {
    setRefusal(undefined);
    try {
      if (action === 'confirm') {
        await lifecycle.confirm(record.id);
      } else if (action === 'validate') {
        await lifecycle.validate(record.id);
      } else {
        await lifecycle.archive(record.id);
      }
      showSnackbar({ severity: 'success', message: successMessage });
    } catch (error) {
      setRefusal({
        action,
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('refused'),
          'domain',
        ),
      });
    }
  }

  if (!isOwner) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <Text textStyle="sm" color="fg.muted">
          {t('ownerOnly')}
        </Text>
      </Box>
    );
  }

  return (
    <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
      <Stack gap="4">
        <Heading as="h2" size="md" fontWeight="bold">
          {t('title')}
        </Heading>

        <Flex gap="2" wrap="wrap">
          {record.recordStatus === 'DRAFT' ? (
            <Button
              onClick={() => void run('confirm', t('confirmed'))}
              loading={lifecycle.isConfirming}
            >
              {t('confirm')}
            </Button>
          ) : null}

          {record.recordStatus === 'RESEARCHER_CONFIRMED' ? (
            <Button
              onClick={() => void run('validate', t('validated'))}
              loading={lifecycle.isValidating}
            >
              {t('validate')}
            </Button>
          ) : null}

          {!isArchived ? (
            <Button
              variant="outline"
              onClick={() => void run('archive', t('archived'))}
              loading={lifecycle.isArchiving}
            >
              {t('archive')}
            </Button>
          ) : null}
        </Flex>

        {refusal ? (
          <Text role="alert" color="fg.error" textStyle="sm">
            {refusal.message}
          </Text>
        ) : null}
      </Stack>
    </Box>
  );
}
