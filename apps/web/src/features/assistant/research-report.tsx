'use client';

import { Button, Flex, Heading, Link, Stack, Text } from '@chakra-ui/react';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import LocalLink from '@/components/ui/link';
import { entityHref } from '@/features/discovery';
import type { ResearchRunDto, ResearchReferenceDto } from '@/lib/api/models';
import { resolveApiUrl } from '@/lib/api-url';
import { PdfPage } from './assistant-pdf';

type Format = 'md' | 'docx';
async function download(workspaceId: string, runId: string, format: Format) {
  const path = [
    '',
    'assistant',
    'workspaces',
    workspaceId,
    'runs',
    runId,
    'export',
    format,
  ]
    .map(encodeURIComponent)
    .join('/');
  // Binary exports bypass the JSON envelope. Reauthorize each download instead of
  // generating files from a potentially stale copy of the report in React Query.
  const response = await fetch(resolveApiUrl(path)!, {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok || response.headers.get('content-type')?.includes('json'))
    throw new Error('export_unavailable');
  const blob = await response.blob();
  if (!blob.size) throw new Error('empty_export');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'research-review.' + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Citation({
  entry,
  index,
}: {
  entry: ResearchReferenceDto;
  index: number;
}) {
  const label = '[' + index + ']';
  return entry.fileId ? (
    <PdfPage
      source={{
        id: entry.outputId,
        title: entry.title,
        kind: 'OUTPUT',
        page: entry.page,
        fileId: entry.fileId,
        excerpt: '',
      }}
    >
      {label}
    </PdfPage>
  ) : (
    <Link asChild color="blue.fg" fontWeight="medium">
      <LocalLink href={entityHref('OUTPUT', entry.outputId)!} prefetch={false}>
        {label}
      </LocalLink>
    </Link>
  );
}

export function ResearchReport({
  workspaceId,
  run,
  onStale,
}: {
  workspaceId: string;
  run: ResearchRunDto;
  onStale: () => void;
}) {
  const t = useTranslations('assistant.workspace');
  const page = useTranslations('assistant.pdf');
  const exportFile = useMutation({
    mutationFn: (format: Format) => download(workspaceId, run.id, format),
    onError: onStale,
  });
  if (
    run.status !== 'complete' ||
    run.warning === 'changed' ||
    !run.references.length
  )
    return (
      <Text role="status" color="fg.muted">
        {t('unavailable')}
      </Text>
    );
  return (
    <Stack gap="5" minW="0" overflowWrap="anywhere" lang={run.locale}>
      <Flex gap="2" wrap="wrap">
        {(['md', 'docx'] as const).map((format) => (
          <Button
            size="sm"
            variant="outline"
            key={format}
            disabled={exportFile.isPending}
            loading={exportFile.isPending && exportFile.variables === format}
            onClick={() => exportFile.mutate(format)}
          >
            <Download aria-hidden />
            {format === 'md' ? 'Markdown' : 'DOCX'}
          </Button>
        ))}
      </Flex>
      {exportFile.isError && (
        <Text role="alert" color="fg.error">
          {t('exportFailed')}
        </Text>
      )}
      <Text fontSize="sm" color="fg.muted">
        {t('scope')}
      </Text>
      {run.sections.map(({ heading, claims }, i) => (
        <Stack as="section" gap="3" key={i}>
          <Heading size="md" as="h3">
            {heading}
          </Heading>
          {claims.map(({ text, refs }, j) => {
            const valid =
              refs.length > 0 &&
              refs.every(
                (ref) => Number.isInteger(ref) && !!run.references[ref - 1],
              );
            return valid ? (
              <Text key={j} as="div" lineHeight="tall">
                {text}{' '}
                {refs.map((ref, k) => (
                  <Citation
                    key={k}
                    entry={run.references[ref - 1]}
                    index={ref}
                  />
                ))}
              </Text>
            ) : (
              <Text key={j} color="fg.muted">
                {t('missingReference')}
              </Text>
            );
          })}
        </Stack>
      ))}
      <Stack borderTopWidth="1px" pt="4" gap="3">
        <Heading as="h3" size="md">
          {t('sources')}
        </Heading>
        {run.references.map((entry, i) => (
          <Flex key={i} gap="2" align="start">
            <Citation entry={entry} index={i + 1} />
            <Stack gap="1" minW="0">
              <Link asChild color="blue.fg" display="inline">
                <LocalLink
                  href={entityHref('OUTPUT', entry.outputId)!}
                  prefetch={false}
                >
                  {entry.title}
                </LocalLink>
              </Link>
              <Text color="fg.muted" fontSize="sm">
                {[entry.authors, entry.year, page('page', { page: entry.page })]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Stack>
          </Flex>
        ))}
      </Stack>
    </Stack>
  );
}
