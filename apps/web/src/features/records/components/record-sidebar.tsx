'use client';

import { Box, Flex, Heading, Separator, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import type { RecordDetail, RecordFile } from '../types';

/**
 * The metadata of a finding.
 *
 * It follows the work detail sidebar: a panel of labelled rows, with
 * the audience and the lifecycle where they can be read at a glance.
 */
export function RecordSidebar({ record }: { record: RecordDetail }) {
  const t = useTranslations('records');

  return (
    <Stack as="aside" gap="4" minW="0">
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <Heading as="h2" size="sm" fontWeight="bold" mb="3.5">
          {t('metadataTitle')}
        </Heading>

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

          <Separator />

          <Text textStyle="xs" color="fg.muted">
            {t('filesTitle')}
          </Text>
          {record.files.length === 0 ? (
            <Text textStyle="sm">{t('noFiles')}</Text>
          ) : (
            <Stack gap="2">
              {record.files.map((file) => (
                <RecordFileRow key={file.id} file={file} />
              ))}
            </Stack>
          )}
        </Stack>
      </Box>
    </Stack>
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
