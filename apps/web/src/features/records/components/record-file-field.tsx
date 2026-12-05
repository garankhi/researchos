'use client';

import { useRef } from 'react';
import {
  Box,
  Button,
  Flex,
  HStack,
  Input,
  Stack,
  Text,
  VisuallyHidden,
} from '@chakra-ui/react';
import { FileText, Info, Trash2, Upload } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { RecordUpload } from '../hooks/use-record-upload';
import { isValidRecordFile, RECORD_FILE_ACCEPT } from '../utils/record-file';

/**
 * The card that shows the attached document.
 */
export function RecordFileCard({
  file,
  children,
}: {
  file: { name: string; size: number };
  children?: React.ReactNode;
}) {
  const format = useFormatter();
  return (
    <Flex align="center" gap="3" wrap="wrap" borderWidth="1px" p="3">
      <HStack gap="3" flex="1 1 11rem" minW="0">
        <Box flexShrink="0" color="fg.muted">
          <FileText size={24} aria-hidden />
        </Box>
        <Box minW="0">
          <Text fontWeight="semibold" overflowWrap="anywhere">
            {file.name}
          </Text>
          <Text fontSize="sm" color="fg.muted">
            {format.number(file.size / 1024, { maximumFractionDigits: 1 })} KiB
          </Text>
        </Box>
      </HStack>
      {children}
    </Flex>
  );
}

/**
 * The attachment step of the record creation flow.
 *
 * Nothing is read out of the file. A record's attachment is evidence the
 * researcher wrote a claim around by hand, so the step only attaches the
 * document — no field of the record is filled in from it, and no
 * suggestion is offered.
 */
export function RecordFileField({
  upload,
  onUpload,
  onRemove,
}: {
  upload: RecordUpload;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('recordBasics');
  const input = useRef<HTMLInputElement>(null);
  const { file, phase, progress } = upload;
  const busy = phase === 'uploading';

  const status =
    phase === 'uploading'
      ? t('uploading', { percent: progress })
      : phase === 'failed'
        ? t('failed')
        : undefined;

  return (
    <Stack gap="6">
      <Input
        hidden
        type="file"
        accept={RECORD_FILE_ACCEPT}
        ref={input}
        aria-label={t('select')}
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = '';
          if (!next || busy) return;
          if (!isValidRecordFile(next)) return;
          onUpload(next);
        }}
      />

      {file ? (
        <RecordFileCard file={file}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            ms="auto"
            disabled={busy}
            onClick={onRemove}
          >
            <Trash2 aria-hidden />
            {t('remove')}
          </Button>
        </RecordFileCard>
      ) : null}

      {status ? (
        <Text
          role="status"
          color={phase === 'failed' ? 'fg.error' : 'fg.muted'}
          textStyle="sm"
        >
          {status}
        </Text>
      ) : null}

      {phase === 'failed' && file ? (
        <Button type="button" variant="outline" onClick={() => onUpload(file)}>
          {t('retry')}
        </Button>
      ) : null}

      {!file ? (
        <Button
          type="button"
          variant="outline"
          colorPalette="blue"
          w="full"
          minH="12"
          onClick={() => input.current?.click()}
        >
          <Upload aria-hidden />
          {t('select')}
        </Button>
      ) : null}

      {/*
       * The file's audience.
       *
       * The backend refuses a file that is more widely visible than the
       * record that carries it, and a record is created `PRIVATE` — the
       * audience is a separate concern the owner changes later. So the
       * attachment is private, and the row says so rather than offering
       * a choice the API would refuse.
       */}
      <Box borderWidth="1px" p="4" bg="bg.muted">
        <Text as="h3" textStyle="sm" fontWeight="bold">
          {t('fileVisibilityLabel')}
        </Text>
        <Text textStyle="sm" mt="1">
          {t('fileVisibilityPrivate')}
        </Text>
        <Text textStyle="xs" color="fg.muted" mt="1">
          {t('fileVisibilityHint')}
        </Text>
      </Box>

      <HStack align="start" gap="2" color="fg.muted">
        <Box flexShrink="0" mt="0.5">
          <Info size={18} aria-hidden />
        </Box>
        <Text textStyle="sm">{t('nextHint')}</Text>
      </HStack>

      <VisuallyHidden role="status">{status}</VisuallyHidden>
    </Stack>
  );
}
