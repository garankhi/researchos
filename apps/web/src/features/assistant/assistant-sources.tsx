'use client';

import { Box, Button, Flex, Link, Stack, Text } from '@chakra-ui/react';
import { useQuery } from '@tanstack/react-query';
import type { SkeletonResult } from 'boneyard-js';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';
import LocalLink from '@/components/ui/link';
import { useSession } from '@/features/identity';
import {
  assistantControllerEvidence,
  assistantControllerSources,
} from '@/lib/api';
import { apiStatusCode } from '@/lib/api-error';
import type { AssistantEvidenceDto } from '@/lib/api/models';
import { AssistantMarkdown, sourceHref } from './assistant-markdown';
import { PdfSelection, PdfPage } from './assistant-pdf';
import { changedSources } from './pdf-selection';
import { AssistantListing } from './assistant-listing';
import { AssistantAnalytics } from './assistant-analytics';
import { AssistantComparison } from './assistant-comparison';
import { comparisonRows } from './pdf-comparison';
import { SavePaper } from './workspace-library';
import { RankedPapers } from './ranked-papers';
import { AssistantThinking, CopyButton } from './assistant-thinking';
import { RecordDraftCard } from './record-draft-card';

// The server stores these replies as complete, so they have no stored retry.
// Only the last question can be asked again.
export const AskAgain = createContext<{
  messageId: string;
  ask: () => void;
} | null>(null);

const sourceLayout: SkeletonResult = {
  name: 'assistant-sources',
  viewportWidth: 640,
  width: 640,
  height: 112,
  bones: [
    [0, 4, 64, 16, 0],
    [0, 28, 96, 16, 0],
    [0, 62, 44, 16, 0],
    [0, 86, 90, 16, 0],
  ],
};

export function AssistantSources({
  id,
  latest,
  evidence,
}: {
  id: string;
  latest: boolean;
  evidence: boolean;
}) {
  const t = useTranslations('assistant');
  const containerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(
    () => latest || typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (active) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActive(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [active]);

  return (
    <Box ref={containerRef} minW="0">
      {active ? (
        <LiveSources id={id} evidence={evidence} />
      ) : (
        <Button
          size="xs"
          variant="outline"
          alignSelf="start"
          onClick={() => setActive(true)}
        >
          {t(evidence ? 'showAnswer' : 'showSources')}
        </Button>
      )}
    </Box>
  );
}

export function sourceQueryKey(
  account: string | undefined,
  id: string,
  evidence: boolean,
) {
  return ['assistant', account, evidence ? 'evidence' : 'sources', id] as const;
}

export function useSourceQuery(
  account: string | undefined,
  id: string,
  evidence: boolean,
  enabled: boolean,
) {
  return useQuery<AssistantEvidenceDto>({
    queryKey: sourceQueryKey(account, id, evidence),
    enabled,
    queryFn: async ({ signal }) =>
      evidence
        ? assistantControllerEvidence(id, undefined, signal)
        : {
            sources: await assistantControllerSources(id, undefined, signal),
            answer: '',
          },
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  });
}

export function sourceAccessLost(error: unknown) {
  const status = apiStatusCode(error);
  return status === 401 || status === 403 || status === 404 || status === 410;
}

function LiveSources({ id, evidence }: { id: string; evidence: boolean }) {
  const t = useTranslations('assistant');
  const { user } = useSession();
  const { data, isError, error, isFetching, isPaused, refetch } =
    useSourceQuery(user?.id, id, evidence, !!user);
  if (!user) return null;
  if (!data && !isError && !isPaused)
    return <DelayedSkeleton layout={sourceLayout} />;
  const retry = (
    <Button size="sm" variant="outline" onClick={() => void refetch()}>
      {t('retrySources')}
    </Button>
  );
  if (!data || sourceAccessLost(error)) return retry;
  return (
    <EvidenceResults
      key={user.id + ':' + id}
      pending={
        isFetching ? (
          <Text role="status" color="fg.muted">
            {t('checkingSources')}
          </Text>
        ) : isError || isPaused ? (
          retry
        ) : undefined
      }
      id={id}
      account={user.id}
      data={data}
      evidence={evidence}
    />
  );
}

export function EvidenceResults({
  id,
  account,
  data,
  evidence,
  pending,
}: {
  id: string;
  account: string;
  data: AssistantEvidenceDto;
  pending?: React.ReactNode;
  evidence: boolean;
}) {
  const t = useTranslations('assistant');
  const selection = useContext(PdfSelection);
  const askAgain = useContext(AskAgain);
  const {
    answer,
    sources,
    notice,
    analytics,
    discovery,
    listing,
    pdf,
    partialAnswer,
    steps,
    recordDraft,
  } = data;
  const selectable =
    !!selection &&
    selection.messageId === id &&
    evidence &&
    !pdf &&
    !analytics &&
    sources.some((s) => s.kind === 'OUTPUT' && s.pdfAvailable);
  const hasSynthesizedAnswer = Boolean(answer && sources.length > 0 && !notice);
  const showEmptyAnswer = Boolean(
    answer && notice === 'empty' && !sources.length,
  );
  const collapsibleSources = Boolean(
    !discovery && !listing && hasSynthesizedAnswer,
  );
  const [sourcesOpen, setSourcesOpen] = useState(Boolean(selectable || pdf));
  const comparison =
    pdf && !notice && comparisonRows(sources, data.pdfClaims, data.pdfAspects);
  // Hold the form state in this message only. Unmount it on revocation,
  // and render neither stale evidence nor actionable controls during checks.
  const draft =
    recordDraft &&
    (!notice || notice === 'unsupported' || notice === 'empty') ? (
      <RecordDraftCard
        key={account + ':' + id}
        draft={recordDraft}
        suspended={!!pending}
      />
    ) : null;
  if (pending)
    return (
      <Stack gap="2" minW="0">
        {pending}
        {draft}
      </Stack>
    );
  if (notice === 'noPrevious')
    return (
      <Text role="status" color="fg.muted">
        {t('noPrevious')}
      </Text>
    );
  if (notice === 'pdfInsufficient' || notice === 'pdfUnavailable')
    return (
      <Stack gap="2" minW="0">
        {steps?.length ? <AssistantThinking steps={steps} /> : null}
        <Text role="status" color="fg.muted">
          {t(
            notice === 'pdfInsufficient'
              ? 'pdf.insufficient'
              : 'pdf.unavailable',
          )}
        </Text>
      </Stack>
    );
  if (notice === 'unsupported')
    return (
      <Stack gap="2" minW="0">
        {steps?.length ? <AssistantThinking steps={steps} /> : null}
        <Text role="status" color="fg.muted">
          {t('unsupported')}
        </Text>
        {answer && (
          <Stack gap="1" minW="0">
            <AssistantMarkdown text={answer} />
            <Flex align="center" justify="start" pt="0.5">
              <CopyButton text={answer} />
            </Flex>
          </Stack>
        )}
        {draft}
      </Stack>
    );
  // The position also identifies a PDF for follow-up. Never attach an
  // explanation or a selection button to a different source after reloading.
  if (changedSources(data))
    return (
      <Text role="status" color="fg.muted">
        {t('changed')}
      </Text>
    );
  const note =
    notice === 'quota' ||
    notice === 'unavailable' ||
    notice === 'invalid' ||
    notice === 'draftIncomplete' ||
    notice === 'pdfDisabled' ||
    notice === 'partial' ||
    notice === 'local'
      ? pdf && notice !== 'pdfDisabled' && notice !== 'partial'
        ? t(
            notice === 'quota'
              ? 'pdf.quota'
              : notice === 'invalid'
                ? 'pdf.invalid'
                : 'pdf.failure',
          )
        : analytics && notice !== 'partial'
          ? t(notice === 'quota' ? 'analysis.quota' : 'analysis.local')
          : t(notice)
      : null;
  const labels: Record<string, string> = {
    OUTPUT: t('research'),
    GROUP: t('group'),
    RESEARCHER: t('people'),
    PROJECT: t('project'),
    OPPORTUNITY: t('opportunity'),
    RESEARCH_RECORD: t('record'),
  };
  const actions = (index: number) => {
    const source = sources[index];
    if (!source || source.kind !== 'OUTPUT') return null;
    const selected =
      selection?.choices.some((c) => c.index === index + 1) ?? false;
    return (
      <>
        {selectable &&
          source.pdfAvailable &&
          (!discovery || discovery.candidates[index]?.paper.pdfAvailable) && (
            <Button
              type="button"
              size="xs"
              variant={selected ? 'solid' : 'outline'}
              colorPalette="blue"
              alignSelf="start"
              aria-pressed={selected}
              disabled={
                !selected && selection.choices.length >= selection.limit
              }
              onClick={() =>
                selection.toggle({
                  index: index + 1,
                  id: source.id,
                  title: source.title,
                })
              }
            >
              {t(selected ? 'pdf.remove' : 'pdf.select', { index: index + 1 })}
            </Button>
          )}
        <SavePaper account={account} paperId={source.id} title={source.title} />
      </>
    );
  };
  const cards = discovery ? (
    <RankedPapers
      discovery={discovery}
      traceSteps={steps}
      actions={(_, index) => actions(index)}
    />
  ) : (
    <>
      {sources.map((source, index) => {
        const { id: sourceId, kind, title, excerpt } = source;
        const href = sourceHref(source);
        if (!href) return null;
        return (
          <Stack
            key={kind + sourceId + ':' + index}
            gap="1"
            borderInlineStartWidth="2px"
            borderColor="border.subtle"
            ps="3"
            overflowWrap="anywhere"
          >
            <Text fontSize="xs" color="fg.muted">
              [{index + 1}] {labels[kind]}
              {source.partial && ' · ' + t('pdf.partial')}
              {source.ocr && ' · ' + t('pdf.ocr')}
            </Text>
            <Link asChild color="blue.fg" fontWeight="medium">
              <LocalLink href={href} prefetch={false}>
                {title}
              </LocalLink>
            </Link>
            {pdf && <PdfPage source={source} />}
            {excerpt && (
              <Text fontSize="sm" lineClamp={3}>
                {excerpt}
              </Text>
            )}
            {actions(index)}
          </Stack>
        );
      })}
    </>
  );
  const showSourcesContent = !collapsibleSources || sourcesOpen;
  return (
    <Stack gap="3" minW="0">
      {!discovery && steps?.length ? <AssistantThinking steps={steps} /> : null}
      {notice === 'empty' && sources.length > 0 && (
        <Text fontSize="sm" color="fg.muted" role="status">
          {t('partialSources')}
        </Text>
      )}
      {note && (
        <Text fontSize="sm" color="fg.muted" role="status">
          {note}
        </Text>
      )}
      {askAgain?.messageId === id &&
        (notice === 'invalid' ||
          notice === 'unavailable' ||
          notice === 'quota') && (
          <Button
            size="sm"
            variant="outline"
            alignSelf="start"
            onClick={askAgain.ask}
          >
            <RotateCcw />
            {t('retry')}
          </Button>
        )}
      {pdf && !notice && (
        <Text fontSize="sm" color="fg.muted" role="status">
          {t(partialAnswer ? 'pdf.partialAnswer' : 'pdf.scope')}
        </Text>
      )}
      {analytics && <AssistantAnalytics report={analytics} />}
      {answer &&
        (((!notice || notice === 'draftIncomplete' || notice === 'partial') &&
          (sources.length > 0 || analytics || recordDraft)) ||
          showEmptyAnswer) && (
          <Stack gap="1" minW="0">
            {comparison ? (
              <AssistantComparison rows={comparison} sources={sources} />
            ) : (
              <AssistantMarkdown
                text={answer}
                sources={sources}
                tabs={data.citationTabs}
              />
            )}
            <Flex align="center" justify="start" pt="0.5">
              <CopyButton text={answer} />
            </Flex>
          </Stack>
        )}
      {draft}
      {discovery ? (
        <>
          {selectable && (
            <Text fontSize="sm" color="fg.muted">
              {selection.chatLimit && selection.limit > selection.chatLimit
                ? t('pdf.chooseForReview', {
                    chat: selection.chatLimit,
                    max: selection.limit,
                  })
                : t('pdf.choose', { limit: selection.limit })}
            </Text>
          )}
          {cards}
        </>
      ) : listing ? (
        <>
          {selectable && (
            <Text fontSize="sm" color="fg.muted">
              {selection.chatLimit && selection.limit > selection.chatLimit
                ? t('pdf.chooseForReview', {
                    chat: selection.chatLimit,
                    max: selection.limit,
                  })
                : t('pdf.choose', { limit: selection.limit })}
            </Text>
          )}
          <AssistantListing
            messageId={id}
            listing={listing}
            count={sources.length}
          >
            {cards}
          </AssistantListing>
        </>
      ) : collapsibleSources ? (
        <Stack gap="2" minW="0">
          <Button
            type="button"
            size="xs"
            variant="outline"
            alignSelf="start"
            color="fg.muted"
            _hover={{ color: 'fg' }}
            aria-expanded={sourcesOpen}
            onClick={() => setSourcesOpen((current) => !current)}
          >
            {t('ui.sourcesCount', { count: sources.length })}
            {sourcesOpen ? (
              <ChevronDown size={13} aria-hidden />
            ) : (
              <ChevronRight size={13} aria-hidden />
            )}
          </Button>
          {showSourcesContent && (
            <Stack gap="2.5" minW="0">
              {selectable && (
                <Text fontSize="sm" color="fg.muted">
                  {selection.chatLimit && selection.limit > selection.chatLimit
                    ? t('pdf.chooseForReview', {
                        chat: selection.chatLimit,
                        max: selection.limit,
                      })
                    : t('pdf.choose', { limit: selection.limit })}
                </Text>
              )}
              <Text fontSize="xs" color="fg.muted">
                {pdf
                  ? t('pdf.sources')
                  : evidence
                    ? t('evidenceSources')
                    : t('liveSources')}
              </Text>
              {cards}
            </Stack>
          )}
        </Stack>
      ) : (
        <>
          {selectable && (
            <Text fontSize="sm" color="fg.muted">
              {selection.chatLimit && selection.limit > selection.chatLimit
                ? t('pdf.chooseForReview', {
                    chat: selection.chatLimit,
                    max: selection.limit,
                  })
                : t('pdf.choose', { limit: selection.limit })}
            </Text>
          )}
          {analytics ? (
            sources.length > 0 && (
              <Text fontSize="xs" color="fg.muted">
                {t('analysis.examples', { count: sources.length })}
              </Text>
            )
          ) : pdf ? (
            sources.length > 0 && (
              <Text fontSize="xs" color="fg.muted">
                {t('pdf.sources')}
              </Text>
            )
          ) : !sources.length ? (
            !showEmptyAnswer &&
            !recordDraft &&
            notice !== 'draftIncomplete' && (
              <Text color="fg.muted">{t('noSources')}</Text>
            )
          ) : (
            <Text fontSize="xs" color="fg.muted">
              {evidence ? t('evidenceSources') : t('liveSources')}
            </Text>
          )}
          {cards}
        </>
      )}
    </Stack>
  );
}
