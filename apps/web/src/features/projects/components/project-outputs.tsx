'use client';

import { Box, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  OutputCard,
  toCardFigures,
  toOutputCardData,
} from '@/features/outputs';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import type { OutputResponseDto } from '@/lib/api/models';
import { ProjectSection } from './project-controls';

/**
 * The works posted into the project.
 *
 * A project work is a work whose scope names the project. The outputs
 * endpoint cannot filter by project, so the read asks for the group's
 * works and keeps the project's own — see `useProjectHub`. A standalone
 * project has no group to ask, and the tab says so rather than showing
 * the group's works as if they were the project's.
 */
export function ProjectOutputs({
  outputs,
  isLoading,
  isError,
  error,
  onRetry,
  hasGroup,
}: {
  outputs: OutputResponseDto[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  /** Whether the project sits in a group. */
  hasGroup: boolean;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');

  return (
    <ProjectSection title={t('outputs')}>
      {!hasGroup ? (
        <Text textStyle="sm" color="fg.muted">
          {t('outputsStandaloneNotice')}
        </Text>
      ) : isLoading ? (
        <Text textStyle="sm" color="fg.muted">
          {t('loadingOutputs')}
        </Text>
      ) : isError ? (
        <ErrorState
          title={t('loadError')}
          message={resolveErrorCode(
            errors,
            apiErrorCode(error),
            errors('unknown'),
          )}
          onRetry={onRetry}
        />
      ) : outputs.length === 0 ? (
        <EmptyState title={t('emptyOutputs')} />
      ) : (
        <Stack gap="4">
          {outputs.map((output) => (
            <Box
              key={output.id}
              borderBottomWidth="1px"
              borderColor="border"
              pb="4"
            >
              <OutputCard
                data={toOutputCardData({
                  id: output.id,
                  title: output.currentRevision?.title ?? output.id,
                  outputType: output.currentRevision?.outputType ?? 'ARTICLE',
                  abstract: output.currentRevision?.abstract,
                  venue: output.currentRevision?.venue,
                  publisher: output.currentRevision?.publisher,
                  releasedAt: output.currentRevision?.releasedAt,
                  firstSharedAt: output.firstSharedAt,
                  publicationYear: output.currentRevision?.publicationYear,
                  doi: output.doi,
                  externalUrl: output.currentRevision?.externalUrl,
                  sharingStatus: output.sharingStatus,
                  audience: output.audience,
                  authors: output.authors,
                  topics: output.topics,
                  figures: toCardFigures(output.figures),
                  downloadablePdf: output.downloadablePdf,
                  group: output.group,
                })}
                showBottomBorder={false}
                flush
              />
            </Box>
          ))}
        </Stack>
      )}
    </ProjectSection>
  );
}
