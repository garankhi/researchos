'use client';

import {
  Box,
  Button,
  Dialog,
  IconButton,
  Link,
  Portal,
  Text,
} from '@chakra-ui/react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import type { SkeletonResult } from 'boneyard-js';
import { outputDownloadControllerDownloadFile } from '@/lib/api';
import type { AssistantSourceDto } from '@/lib/api/models';

export type PdfChoice = { id: string; index: number; title: string };

export const PdfSelection = createContext<{
  messageId: string;
  choices: PdfChoice[];
  limit: number;
  chatLimit?: number;
  toggle: (choice: PdfChoice) => void;
} | null>(null);

export function PdfPage({
  source,
  children,
}: {
  source: AssistantSourceDto;
  children?: ReactNode;
}) {
  const t = useTranslations('assistant');
  const [open, setOpen] = useState(false);
  if (!source.fileId || !source.page || source.kind !== 'OUTPUT') return null;
  const page = t('pdf.page', { page: source.page });
  return (
    <>
      <Button
        type="button"
        variant="plain"
        size="xs"
        color="blue.fg"
        height="auto"
        px="0"
        minWidth="0"
        alignSelf="start"
        fontSize="inherit"
        aria-label={[children, page, source.title].filter(Boolean).join(' ')}
        onClick={() => setOpen(true)}
      >
        {children ?? page}
      </Button>
      {open && (
        <Dialog.Root
          open
          size="xl"
          placement="center"
          onOpenChange={(e) => setOpen(e.open)}
        >
          <Portal>
            <Dialog.Backdrop />
            <Dialog.Positioner>
              <Dialog.Content shadow="overlayPanel" mx="3">
                <Dialog.Header>
                  <Dialog.Title pe="8" overflowWrap="anywhere">
                    {page} · {source.title}
                  </Dialog.Title>
                </Dialog.Header>
                <Dialog.CloseTrigger asChild>
                  <IconButton variant="ghost" aria-label={t('close')}>
                    <X />
                  </IconButton>
                </Dialog.CloseTrigger>
                <Dialog.Body pb="4">
                  <PdfPreview
                    key={source.fileId + ':' + source.page}
                    fileId={source.fileId}
                    page={source.page}
                    title={source.title}
                    highlights={source.ocr ? undefined : source.highlights}
                  />
                </Dialog.Body>
              </Dialog.Content>
            </Dialog.Positioner>
          </Portal>
        </Dialog.Root>
      )}
    </>
  );
}

const pdfLayout: SkeletonResult = {
  name: 'assistant-pdf-preview',
  viewportWidth: 640,
  width: 640,
  height: 240,
  bones: [
    [4, 10, 60, 22, 0],
    [4, 58, 90, 14, 0],
    [4, 86, 88, 14, 0],
    [4, 114, 76, 14, 0],
    [4, 158, 90, 14, 0],
    [4, 186, 86, 14, 0],
  ],
};

function PdfPreview({
  fileId,
  page,
  title,
  highlights,
}: {
  fileId: string;
  page: number;
  title: string;
  highlights?: string[];
}) {
  const t = useTranslations('assistant.pdf');
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<
    'loading' | 'highlighted' | 'original' | 'noHighlight'
  >(highlights?.length ? 'loading' : 'noHighlight');
  const viewer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    // Each click requests a new permission check. Release the PDF when the dialog closes.
    void outputDownloadControllerDownloadFile(
      fileId,
      undefined,
      controller.signal,
    )
      .then(async (file) => {
        const signature = await file.slice(0, 5).text();
        if (controller.signal.aborted) return;
        if (signature !== '%PDF-') throw new Error('invalid_pdf');
        objectUrl = URL.createObjectURL(
          file.slice(0, file.size, 'application/pdf'),
        );
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId]);
  const render = mode === 'loading' || mode === 'highlighted';
  useEffect(() => {
    const container = viewer.current;
    if (!url || !render || !container || !highlights?.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    void import('./assistant-pdf-render')
      .then(({ renderCitation }) =>
        renderCitation(url, page, highlights, container, signal),
      )
      .catch(() => false)
      .then((found) => {
        if (!signal.aborted) setMode(found ? 'highlighted' : 'noHighlight');
      });
    return () => {
      controller.abort();
      container.replaceChildren();
    };
  }, [url, render, highlights, page]);
  if (failed) return <Text role="alert">{t('openError')}</Text>;
  const loading = !url || mode === 'loading';
  return (
    <>
      <Text role="status" color="fg.muted" fontSize="sm" mb="2">
        {loading
          ? t('opening')
          : mode === 'highlighted'
            ? t('highlighted')
            : mode === 'noHighlight'
              ? t('noHighlight')
              : null}
      </Text>
      <Box position="relative" h="60dvh" overflow="hidden">
        {loading && (
          <Box position="absolute" inset="0">
            <DelayedSkeleton layout={pdfLayout} announce={false} />
          </Box>
        )}
        {render && (
          <Box
            ref={viewer}
            role="region"
            aria-label={title}
            tabIndex={0}
            visibility={loading ? 'hidden' : 'visible'}
            overflow="auto"
            position="relative"
            h="full"
            bg="white"
            dir="ltr"
            css={{
              // PDF.js TextLayer computes the position, font and transform for each run.
              '& > div': {
                position: 'absolute',
                inset: '0',
                overflow: 'clip',
                lineHeight: 1,
                letterSpacing: 'normal',
                wordSpacing: 'normal',
                forcedColorAdjust: 'none',
                WebkitTextSizeAdjust: 'none',
              },
              '& span, & br': {
                position: 'absolute',
                whiteSpace: 'pre',
                transformOrigin: '0 0',
                color: 'transparent',
                userSelect: 'text',
              },
              '& span': {
                fontSize:
                  'calc(var(--total-scale-factor) * var(--min-font-size) * var(--font-height))',
                transform:
                  'rotate(var(--rotate, 0deg)) scaleX(var(--scale-x, 1)) scale(calc(1 / var(--min-font-size)))',
              },
              '& mark': {
                color: 'transparent',
                bg: 'rgba(255, 192, 0, 0.42)',
                padding: 0,
              },
            }}
          />
        )}
        {url && !render && (
          <iframe
            src={url + '#page=' + page}
            title={title}
            style={{ width: '100%', height: '60dvh', border: 0 }}
          />
        )}
      </Box>
      {mode === 'highlighted' && (
        <Button
          size="sm"
          variant="outline"
          mt="2"
          me="3"
          onClick={() => setMode('original')}
        >
          {t('original')}
        </Button>
      )}
      {url && (
        <Link
          href={url}
          download={title + '.pdf'}
          color="blue.fg"
          mt="2"
          fontSize="sm"
        >
          {t('download')}
        </Link>
      )}
    </>
  );
}
