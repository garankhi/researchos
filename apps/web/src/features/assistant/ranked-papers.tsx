'use client';

import { Badge, Flex, Heading, Link, Stack, Text } from '@chakra-ui/react';
import { FileText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import LocalLink from '@/components/ui/link';
import { entityHref } from '@/features/discovery';
import type {
  AssistantStepDto,
  ResearchDiscoveryDto,
  ResearchPaperDto,
} from '@/lib/api/models';
import { AssistantThinking } from './assistant-thinking';

export function PaperHeading({ paper }: { paper: ResearchPaperDto }) {
  const t = useTranslations('assistant');
  if (paper.unavailable)
    return <Text color="fg.muted">{t('workspace.unavailable')}</Text>;
  return (
    <Stack gap="1" minW="0">
      <Link
        asChild
        color="blue.fg"
        fontWeight="semibold"
        display="inline"
        overflowWrap="anywhere"
      >
        <LocalLink href={entityHref('OUTPUT', paper.id)!} prefetch={false}>
          {paper.title}
        </LocalLink>
      </Link>
      <Flex gap="2" align="center" wrap="wrap">
        <Text fontSize="sm" color="fg.muted">
          {[paper.year, paper.authors].filter(Boolean).join(' · ')}
        </Text>
        <Badge
          size="xs"
          whiteSpace="nowrap"
          colorPalette={paper.pdfAvailable ? 'teal' : 'gray'}
          title={t(paper.pdfAvailable ? 'workspace.pdf' : 'workspace.metadata')}
        >
          {paper.pdfAvailable && <FileText size={11} aria-hidden />}
          {t(paper.pdfAvailable ? 'ui.pdfShort' : 'ui.metadataShort')}
        </Badge>
      </Flex>
    </Stack>
  );
}

export function RankedPapers({
  discovery: { candidates, steps },
  traceSteps,
  actions,
}: {
  discovery: ResearchDiscoveryDto;
  traceSteps?: AssistantStepDto[];
  actions: (paper: ResearchPaperDto, index: number) => ReactNode;
}) {
  const t = useTranslations('assistant.workspace');
  const hasSteps = steps.length > 0 || (traceSteps?.length ?? 0) > 0;
  return (
    <Stack
      gap="3"
      as="section"
      aria-label={t('candidates')}
      minW="0"
      overflowWrap="anywhere"
    >
      {candidates.length > 0 && (
        <Heading size="md">
          {t('candidates')} · {candidates.length}
        </Heading>
      )}
      {hasSteps && (
        <AssistantThinking
          steps={traceSteps}
          discoverySteps={steps}
          summaryLabel={t('steps')}
          defaultOpen={!candidates.length}
        />
      )}
      {!candidates.length && <Text role="status">{t('emptyCandidates')}</Text>}
      {candidates.map(({ paper, reason, researchers }, index) => (
        <Stack key={paper.id} as="article" borderTopWidth="1px" pt="4" gap="3">
          <Flex gap="3" align="start">
            <Badge colorPalette="blue">[{index + 1}]</Badge>
            <PaperHeading paper={paper} />
          </Flex>
          {!paper.unavailable && (
            <>
              <Stack
                borderInlineStartWidth="2px"
                borderColor="blue.muted"
                ps="3"
                gap="1"
              >
                <Text color="fg.muted" fontSize="xs" fontWeight="medium">
                  {t('reason')}
                </Text>
                <Text fontSize="sm">{reason}</Text>
              </Stack>
              {researchers.length > 0 && (
                <Flex gap="2" align="center" wrap="wrap">
                  <Text color="fg.muted" fontSize="xs">
                    {t('profiles')}
                  </Text>
                  {researchers.map(({ id, name, works }) => (
                    <Link
                      key={id}
                      asChild
                      fontSize="sm"
                      color="blue.fg"
                      display="inline"
                    >
                      <LocalLink
                        href={entityHref('RESEARCHER', id)!}
                        prefetch={false}
                      >
                        {t('author', { name, count: works })}
                      </LocalLink>
                    </Link>
                  ))}
                </Flex>
              )}
              <Flex gap="2" wrap="wrap" align="center">
                {actions(paper, index)}
              </Flex>
            </>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
