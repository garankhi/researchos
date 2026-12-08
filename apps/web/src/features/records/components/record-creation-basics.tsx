'use client';

import {
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import { Info } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CreationPanel, CreationPanelFooter } from '@/components/ui/creation';
import type { RecordUpload } from '../hooks/use-record-upload';
import { RecordFileField } from './record-file-field';

/**
 * The first step of the record creation flow: the evidence.
 *
 * A record's attachment is the document the claim is written from, so it
 * is attached before the knowledge is written down. The step reads
 * nothing out of the file — no field of the record is filled in from it,
 * and nothing is suggested.
 */
export function RecordCreationBasics({
  upload,
  onContinue,
  onSkip,
}: {
  upload: RecordUpload;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const t = useTranslations('recordBasics');
  return (
    <CreationPanel>
      <Stack gap="6" p={{ base: '5', md: '9' }}>
        <Heading as="h2" size="xl">
          {t('addFile')}
        </Heading>
        <RecordFileField
          upload={upload}
          onUpload={(file) => void upload.upload(file)}
          onRemove={upload.remove}
        />
      </Stack>
      <CreationPanelFooter stack>
        <HStack flex="1" align="start" gap="2" color="fg.muted">
          <Box flexShrink="0" mt="0.5">
            <Info size={18} aria-hidden />
          </Box>
          <Text textStyle="sm">{t('nextHint')}</Text>
        </HStack>
        <Flex gap="2" justify="end" wrap="wrap">
          <Button type="button" variant="ghost" onClick={onSkip}>
            {t('skip')}
          </Button>
          {upload.phase === 'ready' && upload.uploadId ? (
            <Button type="button" onClick={onContinue}>
              {t('next')}
            </Button>
          ) : null}
        </Flex>
      </CreationPanelFooter>
    </CreationPanel>
  );
}
