'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  CloseButton,
  Dialog,
  Flex,
  Heading,
  chakra,
  NativeSelect,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import { FieldError } from '@/components/ui/feedback';
import {
  llkhExportsControllerCreate,
  llkhExportsControllerDownload,
  jobsControllerFind,
  getLlkhExportsControllerHistoryQueryKey,
  useLlkhExportsControllerHistory,
} from '@/lib/api';
import type { LlkhDownloadDto } from '@/lib/api/models';

type Format = 'docx' | 'xlsx';

const historyLayout: SkeletonResult = {
  name: 'llkh-export-history',
  viewportWidth: 512,
  width: 460,
  height: 88,
  bones: [
    [3, 10, 27, 16, 0],
    [3, 34, 35, 12, 0],
    [3, 58, 28, 18, 0],
    [72, 26, 25, 30, 0],
  ],
};

function downloadFile(result: LlkhDownloadDto) {
  const link = document.createElement('a');
  link.href = result.downloadUrl;
  link.download = result.fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export function ExportLlkhModal() {
  const t = useTranslations('profile.llkh');
  const date = useFormatter();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [format, setFormat] = useState<Format>('docx');
  const [stage, setStage] = useState<
    'connecting' | 'processing' | 'preparing'
  >();
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState<string>();
  const [downloadError, setDownloadError] = useState<string>();
  const history = useLlkhExportsControllerHistory(
    { page, limit: 5 },
    { query: { enabled: open } },
  );
  const request = useRef<AbortController | null>(null);
  const submission = useRef<{ format: Format; key: string } | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function downloadAgain(jobId: string) {
    setDownloading(jobId);
    setDownloadError(undefined);
    try {
      downloadFile(await llkhExportsControllerDownload(jobId));
    } catch {
      setDownloadError(jobId);
    } finally {
      setDownloading(undefined);
    }
  }

  async function start() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    if (submission.current?.format !== format) {
      submission.current = { format, key: crypto.randomUUID() };
    }
    setFailed(false);
    setStage('connecting');
    try {
      const { jobId } = await llkhExportsControllerCreate(
        { format },
        { 'idempotency-key': submission.current.key },
        undefined,
        signal,
      );
      setStage('processing');
      const deadline = Date.now() + 180_000;
      while (!signal.aborted && Date.now() < deadline) {
        const job = await jobsControllerFind(jobId, { signal });
        if (job.status === 'FAILED') {
          submission.current = null;
          throw new Error('LLKH job failed');
        }
        if (job.status === 'COMPLETED') {
          setStage('preparing');
          submission.current = null;
          setPage(1);
          await client.invalidateQueries({
            queryKey: getLlkhExportsControllerHistoryQueryKey(),
          });
          if (!signal.aborted) await downloadAgain(jobId);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      if (!signal.aborted) setFailed(true);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!signal.aborted) setStage(undefined);
      }
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={({ open: next }) => {
        if (stage) return;
        if (next) {
          setPage(1);
          setFailed(false);
          setDownloadError(undefined);
        }
        setOpen(next);
      }}
      closeOnEscape={!stage}
      closeOnInteractOutside={!stage}
    >
      <Dialog.Trigger asChild>
        <Button size="sm" variant="outline">
          <FileDown />
          {t('title')}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop layerStyle="drawerBackdrop" />
        <Dialog.Positioner>
          <Dialog.Content boxShadow="overlayPanel">
            <Dialog.Header>
              <Dialog.Title>{t('title')}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Dialog.Description mb="4">{t('description')}</Dialog.Description>
              <Stack gap="3" mb="6">
                <Heading as="h3" size="sm">
                  {t('history')}
                </Heading>
                {history.isPending && (
                  <DelayedSkeleton layout={historyLayout} />
                )}
                {history.isError && !history.data && (
                  <Flex gap="3" align="center" wrap="wrap">
                    <FieldError>{t('historyError')}</FieldError>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => void history.refetch()}
                    >
                      {t('retry')}
                    </Button>
                  </Flex>
                )}
                {history.data?.items.length === 0 && (
                  <Text textStyle="sm" color="fg.muted">
                    {t('emptyHistory')}
                  </Text>
                )}
                {Boolean(history.data?.items.length) && (
                  <Stack as="ul" gap="0" borderWidth="1px" divideY="1px">
                    {history.data?.items.map((entry) => (
                      <Stack as="li" key={entry.jobId} p="3" gap="2">
                        <Flex
                          gap="2"
                          align="center"
                          justify="space-between"
                          wrap="wrap"
                        >
                          <Stack gap="1">
                            <Text fontWeight="medium" textStyle="sm">
                              {t(entry.format === 'docx' ? 'word' : 'excel')}
                            </Text>
                            <chakra.time
                              dateTime={entry.exportedAt}
                              textStyle="xs"
                              color="fg.muted"
                            >
                              {date.dateTime(new Date(entry.exportedAt), {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </chakra.time>
                            <Badge
                              w="fit-content"
                              colorPalette={
                                entry.exportLevel === 2 ? 'green' : 'blue'
                              }
                            >
                              {t(
                                entry.exportLevel === 2
                                  ? 'formatted'
                                  : 'fallback',
                              )}
                            </Badge>
                          </Stack>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={Boolean(stage || downloading)}
                            loading={downloading === entry.jobId}
                            onClick={() => void downloadAgain(entry.jobId)}
                          >
                            <FileDown />
                            {t('download')}
                          </Button>
                        </Flex>
                        {downloadError === entry.jobId && (
                          <FieldError>{t('failed')}</FieldError>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                )}
                {history.data && history.data.meta.totalPages > 1 && (
                  <Flex
                    align="center"
                    justify="space-between"
                    gap="2"
                    wrap="wrap"
                  >
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={
                        history.isFetching || !history.data.meta.hasPreviousPage
                      }
                      onClick={() => setPage(page - 1)}
                    >
                      {t('previous')}
                    </Button>
                    <Text textStyle="xs">
                      {t('page', { page, total: history.data.meta.totalPages })}
                    </Text>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={
                        history.isFetching || !history.data.meta.hasNextPage
                      }
                      onClick={() => setPage(page + 1)}
                    >
                      {t('next')}
                    </Button>
                  </Flex>
                )}
              </Stack>
              <Heading as="h3" size="sm" mb="2">
                {t('newExport')}
              </Heading>
              <chakra.label htmlFor="llkh-format" fontSize="sm">
                {t('format')}
              </chakra.label>
              <NativeSelect.Root disabled={!!stage} mt="1">
                <NativeSelect.Field
                  id="llkh-format"
                  value={format}
                  onChange={(event) =>
                    setFormat(event.target.value === 'xlsx' ? 'xlsx' : 'docx')
                  }
                >
                  <option value="docx">{t('word')}</option>
                  <option value="xlsx">{t('excel')}</option>
                </NativeSelect.Field>
                <NativeSelect.Indicator />
              </NativeSelect.Root>
              {stage && (
                <Text role="status" mt="3">
                  {t(stage)}
                </Text>
              )}
              {failed && <FieldError>{t('exportError')}</FieldError>}
            </Dialog.Body>
            <Dialog.Footer>
              <Button
                loading={!!stage}
                disabled={Boolean(downloading)}
                onClick={() => void start()}
              >
                {t('start')}
              </Button>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild>
              <CloseButton disabled={!!stage} />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
