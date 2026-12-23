'use client';

import { useRef } from 'react';
import { Box, Button, Input, Stack, Text } from '@chakra-ui/react';
import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { resolveErrorCode } from '@/utils/error-messages';
import type {
  FigureUploadFailure,
  useOutputFigures,
} from '../hooks/use-output-figures';
import { figureFileTypes, maxFiguresPerOutput } from '../utils/figure-image';

export function FigureUpload({
  manager,
  figureCount,
}: {
  manager: ReturnType<typeof useOutputFigures>;
  figureCount: number;
}) {
  const t = useTranslations('outputs.figures');
  const errors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const input = useRef<HTMLInputElement>(null);
  const { progress, failures } = manager;
  const freePlaces = Math.max(0, maxFiguresPerOutput - figureCount);

  const upload = async (files: File[]) => {
    const added = await manager.upload(files, freePlaces);
    if (added > 0) {
      showSnackbar({
        severity: 'success',
        message: t('uploaded', { count: added }),
      });
    }
  };

  const describeFailure = ({ problem, errorCode }: FigureUploadFailure) =>
    problem
      ? t(`problems.${problem}`)
      : resolveErrorCode(errors, errorCode, t('uploadFailed'));

  return (
    <Stack gap="2" align="start">
      <Button
        variant="outline"
        size="sm"
        layerStyle="researchAccess"
        loading={Boolean(progress)}
        loadingText={t('upload')}
        disabled={freePlaces === 0}
        onClick={() => input.current?.click()}
      >
        <Upload aria-hidden />
        {t('upload')}
      </Button>
      <Input
        hidden
        ref={input}
        type="file"
        multiple
        accept={figureFileTypes.join(',')}
        aria-label={t('select')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) void upload(files);
        }}
      />
      <Text textStyle="sm" color="fg.muted">
        {freePlaces === 0
          ? t('full', { max: maxFiguresPerOutput })
          : t('uploadHint', { max: maxFiguresPerOutput })}
      </Text>
      <Text textStyle="sm" color="fg.muted">
        {t('audienceHint')}
      </Text>
      <Text role="status" textStyle="sm">
        {progress ? t('uploading', { ...progress }) : ''}
      </Text>
      {failures.length > 0 ? (
        <Box role="alert" textStyle="sm" color="fg.error">
          <Text>{t('notAdded', { count: failures.length })}</Text>
          <Box as="ul" ps="4">
            {failures.map((failure, index) => (
              <Box as="li" key={index} overflowWrap="anywhere">
                {failure.fileName}: {describeFailure(failure)}
              </Box>
            ))}
          </Box>
        </Box>
      ) : null}
    </Stack>
  );
}
