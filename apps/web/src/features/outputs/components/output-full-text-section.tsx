'use client';

import { Box, Tabs } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { ArticlePdfSection } from './article-pdf-section';
import { OutputFiles } from './output-actions';
import { OutputLinkedWorks } from './output-linked-works';
import type { OutputFile } from '../types';
import type { RequestableFile } from '@/features/file-access';

/**
 * The full-text section of a work.
 *
 * The section is a tab group of two: the full text of the work — the
 * PDF for an Article, the files otherwise — and the works this one is
 * linked to.
 *
 * The group uses the same Chakra tabs as the page's own tab list
 * (Overview, References, History), so the two read as one set of
 * controls: the same line variant, the same underline on the selected
 * tab and the same spacing.
 */
export function OutputFullTextSection({
  outputId,
  revisionId,
  files,
  canManageArticle,
  isFilesLoading,
  isFilesFailed,
  onRetryFiles,
  requestableFiles,
  onRequestFileAccess,
  onDownloadError,
}: {
  /** The work the section belongs to. */
  outputId: string;
  /** The revision the files are attached to. */
  revisionId: string;
  /** The files of the work. */
  files?: OutputFile[];
  /** Whether the reader may manage the PDF of an Article. */
  canManageArticle: boolean;
  /** Whether the files are still on their way. */
  isFilesLoading: boolean;
  /** Whether the files could not be fetched. */
  isFilesFailed: boolean;
  /** Fetches the files again. */
  onRetryFiles: () => void;
  /** The files whose access the reader may ask for. */
  requestableFiles: RequestableFile[];
  /** Asks for access to a file. */
  onRequestFileAccess: (fileId: string, message: string) => Promise<void>;
  /** Reports a download that failed. */
  onDownloadError: () => void;
}) {
  const t = useTranslations('outputs');

  return (
    <Tabs.Root defaultValue="full-text" variant="line" colorPalette="blue">
      <Tabs.List gap={{ base: '5', md: '7' }} px={{ base: '4', md: '6' }}>
        <Tabs.Trigger value="full-text" height="12" px="0">
          {t('detail.fullTextTab')}
        </Tabs.Trigger>
        <Tabs.Trigger value="linked-works" height="12" px="0">
          {t('detail.linkedWorksTab')}
        </Tabs.Trigger>
      </Tabs.List>

      <Tabs.Content value="full-text" pt="0">
        {canManageArticle ? (
          <ArticlePdfSection
            key={outputId}
            outputId={outputId}
            revisionId={revisionId}
            files={files ?? []}
          />
        ) : (
          <Box p={{ base: '4', md: '6' }}>
            <OutputFiles
              files={files}
              access={{
                requestableFiles,
                onRequest: onRequestFileAccess,
              }}
              onDownloadError={onDownloadError}
              isLoading={isFilesLoading}
              isFailed={isFilesFailed}
              onRetry={onRetryFiles}
            />
          </Box>
        )}
      </Tabs.Content>

      <Tabs.Content value="linked-works" pt="0">
        <OutputLinkedWorks outputId={outputId} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
