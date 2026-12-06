'use client';

import { useRef } from 'react';
import {
  Box,
  Button,
  Input,
  Stack,
  Text,
} from '@chakra-ui/react';
import { Trash2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CreationFileCard } from '@/components/ui/creation-file-card';
import type { RecordUpload } from '../hooks/use-record-upload';
import { isValidRecordFile, RECORD_FILE_ACCEPT } from '../utils/record-file';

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
        <CreationFileCard file={file}>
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
        </CreationFileCard>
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
    </Stack>
  );
}
