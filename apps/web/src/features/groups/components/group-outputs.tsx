'use client';

import { Box, Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  OutputCard,
  toOutputCardData,
  toRequestablePdf,
} from '@/features/outputs';
import type { OutputResponseDto } from '@/lib/api/models';
import { HubList, HubSection } from './hub-controls';

/**
 * One work on the group's showcase.
 *
 * The card itself is shared with the profile page and the home feed — see
 * `features/outputs/components/output-card.tsx`. The group adds nothing to
 * it: a work is on the shelf because it names the group, so there is no
 * link status to badge and no decision to render.
 */
function GroupOutputItem({ output }: { output: OutputResponseDto }) {
  const revision = output.currentRevision;

  // A work with no readable revision has nothing to show. The card needs
  // a title and a type, so the work's id stands in for the missing title.
  const data = toOutputCardData({
    id: output.id,
    title: revision?.title || `Output #${output.id.slice(0, 8)}`,
    outputType: revision?.outputType ?? 'ARTICLE',
    abstract: revision?.abstract,
    venue: revision?.venue,
    publisher: revision?.publisher,
    releasedAt: revision?.releasedAt,
    firstSharedAt: output.firstSharedAt,
    publicationYear: revision?.publicationYear,
    doi: output.doi,
    externalUrl: revision?.externalUrl,
    sharingStatus: output.sharingStatus,
    audience: output.audience,
    authors: output.authors,
    topics: output.topics,
    downloadablePdf: output.downloadablePdf,
    requestablePdf: toRequestablePdf(output.requestableFiles),
    group: output.group,
  });

  return <OutputCard data={data} flush />;
}

/**
 * The group's showcase of works.
 *
 * The list holds every work that names the group: the ones posted into
 * its scope and the ones carrying its banner. The backend owns that rule,
 * so this component only asks for the group's outputs and renders them.
 */
export function GroupOutputs({
  query,
}: {
  query: Parameters<typeof HubList<OutputResponseDto>>[0]['query'];
}) {
  const t = useTranslations('groups');
  return (
    <HubSection title={t('outputs')}>
      <HubList query={query}>
        {(outputs) => (
          <Box>
            <Stack gap="0">
              {outputs.map((output) => (
                <GroupOutputItem key={output.id} output={output} />
              ))}
            </Stack>
          </Box>
        )}
      </HubList>
    </HubSection>
  );
}
