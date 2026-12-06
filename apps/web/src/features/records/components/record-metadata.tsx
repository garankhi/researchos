'use client';

import { Box, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { RecordDetail } from '../types';
import { RecordSection } from './record-section';

/**
 * The metadata of a finding.
 *
 * It is a panel of labelled rows: the status, the audience and where
 * the finding sits in the platform.
 */
export function RecordMetadata({ record }: { record: RecordDetail }) {
  const t = useTranslations('records');

  return (
    <RecordSection title={t('metadataTitle')}>
      <Stack gap="3">
        <Box>
          <Text textStyle="xs" color="fg.muted">
            {t('statusRowLabel')}
          </Text>
          <Text textStyle="sm" fontWeight="medium">
            {t(`badges.${record.recordStatus}`)}
          </Text>
        </Box>

        <Box>
          <Text textStyle="xs" color="fg.muted">
            {t('visibilityRowLabel')}
          </Text>
          <Text textStyle="sm" fontWeight="medium">
            {t(`badges.${record.visibility}`)}
          </Text>
        </Box>

        <Box>
          <Text textStyle="xs" color="fg.muted">
            {t('ownerRowLabel')}
          </Text>
          <Text textStyle="sm" fontWeight="medium" overflowWrap="anywhere">
            {record.ownerId}
          </Text>
        </Box>

        {record.groupId ? (
          <Box>
            <Text textStyle="xs" color="fg.muted">
              {t('groupRowLabel')}
            </Text>
            <Text textStyle="sm" overflowWrap="anywhere">
              {record.groupId}
            </Text>
          </Box>
        ) : null}

        {record.projectId ? (
          <Box>
            <Text textStyle="xs" color="fg.muted">
              {t('projectRowLabel')}
            </Text>
            <Text textStyle="sm" overflowWrap="anywhere">
              {record.projectId}
            </Text>
          </Box>
        ) : null}
      </Stack>
    </RecordSection>
  );
}
