'use client';

import { useId, useRef, useState } from 'react';
import { Box, Button, Flex, Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { ArticlePdfSection } from './article-pdf-section';
import { OutputFiles } from './output-actions';
import { OutputLinkedWorks } from './output-linked-works';
import type { OutputFile } from '../types';
import type { RequestableFile } from '@/features/file-access';

/**
 * The two tabs of the full-text section.
 *
 * The values are the ids of the tabs themselves, so the panel that is
 * shown and the tab that names it can never drift apart.
 */
const FULL_TEXT = 'full-text';
const LINKED_WORKS = 'linked-works';

/**
 * The full-text section of a work.
 *
 * The section is a tab group of two: the full text of the work — the
 * PDF for an Article, the files otherwise — and the works this one is
 * linked to.
 *
 * The group is written out rather than composed from a second
 * `Tabs.Root`. The detail page already owns a tab list of its own
 * (Overview, References, History), and a tab list inside a tab panel
 * makes the ARIA ownership ambiguous: a `tabpanel` element belongs to
 * exactly one `tablist`, and nesting two `Tabs.Root` elements puts a
 * second `tablist` inside the panel of the first one, so the two
 * groups cannot be told apart by a screen reader.
 *
 * So the group here is a plain `tablist` with its own triggers and
 * panels: the triggers carry `role="tab"` with `aria-selected` and
 * `aria-controls`, the panels carry `role="tabpanel"` with
 * `aria-labelledby`, and the arrow keys move between the triggers the
 * way a tab list is expected to behave.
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
  const baseId = useId();
  const [value, setValue] = useState<string>(FULL_TEXT);
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({});

  const tabs = [
    { value: FULL_TEXT, label: t('detail.fullTextTab') },
    { value: LINKED_WORKS, label: t('detail.linkedWorksTab') },
  ];

  function focusTrigger(next: string) {
    setValue(next);
    requestAnimationFrame(() => triggers.current[next]?.focus());
  }

  /**
   * The arrow keys move between the triggers.
   *
   * The movement follows the order of the tabs, so a right arrow at the
   * last tab wraps around to the first one — the behaviour a tab list
   * is expected to have.
   */
  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.findIndex((tab) => tab.value === value);
    let next: number | undefined;

    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % tabs.length;
        break;
      case 'ArrowLeft':
        next = (index - 1 + tabs.length) % tabs.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    focusTrigger(tabs[next].value);
  }

  return (
    <Stack gap="0">
      <Flex
        role="tablist"
        aria-label={t('detail.fullTextTabListLabel')}
        gap={{ base: '5', md: '7' }}
        borderBottomWidth="1px"
        borderColor="border"
        px={{ base: '4', md: '6' }}
      >
        {tabs.map((tab) => {
          const selected = value === tab.value;
          return (
            <Button
              key={tab.value}
              ref={(element: HTMLButtonElement | null) => {
                triggers.current[tab.value] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.value}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.value}`}
              tabIndex={selected ? 0 : -1}
              variant="ghost"
              height="12"
              px="0"
              fontWeight={selected ? 'bold' : 'medium'}
              color={selected ? undefined : 'fg.muted'}
              onClick={() => setValue(tab.value)}
              onKeyDown={onKeyDown}
            >
              {tab.label}
            </Button>
          );
        })}
      </Flex>
      <Box
        role="tabpanel"
        id={`${baseId}-panel-${FULL_TEXT}`}
        aria-labelledby={`${baseId}-tab-${FULL_TEXT}`}
        hidden={value !== FULL_TEXT}
        pt="0"
      >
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
      </Box>
      <Box
        role="tabpanel"
        id={`${baseId}-panel-${LINKED_WORKS}`}
        aria-labelledby={`${baseId}-tab-${LINKED_WORKS}`}
        hidden={value !== LINKED_WORKS}
        pt="0"
      >
        <OutputLinkedWorks outputId={outputId} />
      </Box>
    </Stack>
  );
}
