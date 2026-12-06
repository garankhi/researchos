'use client';

import { Box, Flex, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import type { RecordDetail, RecordFile } from '../types';
import { RecordSection } from './record-section';

/**
 * The documents attached to a finding.
 *
 * The attachment is the evidence the claim was written from, so the
 * card names each document and says how big it is — nothing is read
 * out of it.
 */
export function RecordFiles({ record }: { record: RecordDetail }) {
  const t = useTranslations('records');

  return (
    <RecordSection title={t('filesTitle')}>
      {record.files.length === 0 ? (
        <Text textStyle="sm">{t('noFiles')}</Text>
      ) : (
        <Stack gap="2">
          {record.files.map((file) => (
            <RecordFileRow key={file.id} file={file} />
          ))}
        </Stack>
      )}
    </RecordSection>
  );
}

/**
 * One attached document.
 */
function RecordFileRow({ file }: { file: RecordFile }) {
  const t = useTranslations('records');
  const format = useFormatter();

  return (
    <Flex gap="2" align="start">
      <Box minW="0">
        <Text textStyle="sm" fontWeight="medium" overflowWrap="anywhere">
          {file.fileName}
        </Text>
        <Text textStyle="xs" color="fg.muted">
          {format.number(file.sizeBytes / 1024, { maximumFractionDigits: 1 })}{' '}
          KiB
          {' · '}
          {t(`badges.${file.visibility}`)}
        </Text>
      </Box>
    </Flex>
  );
}
