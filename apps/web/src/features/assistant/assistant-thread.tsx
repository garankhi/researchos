'use client';

import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  ThreadPrimitive,
  useAuiState,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import {
  Box,
  Button,
  Flex,
  Heading,
  IconButton,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  FileX2,
  RotateCcw,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ErrorState } from '@/components/ui/feedback';
import {
  assistantClient,
  isPhase,
  recordPhase,
  sendTurn,
  type AssistantStep,
  type Conversation,
  type Message,
  type Phase,
  type Turn,
  type Usage,
} from './assistant-client';
import { PdfSelection, type PdfChoice } from './assistant-pdf';
import {
  composePrompt,
  promptPrefixLength,
  readPrompt,
} from './assistant-prompt';
import { SelectedPapers, validPdfChoices } from './pdf-selection';
import { WorkspaceTransfer } from './workspace-transfer';
import {
  AskAgain,
  AssistantSources,
  useSourceQuery,
  sourceQueryKey,
  sourceAccessLost,
} from './assistant-sources';
import { ListContinuation } from './assistant-listing';
import { AssistantMarkdown } from './assistant-markdown';
import { AssistantSkeleton } from './assistant-skeleton';
import { AssistantAccess } from './assistant-access';
import {
  AssistantThinking,
  CopyButton,
  upsertStep,
} from './assistant-thinking';

function ComposerNotice({
  pdf,
  noPdf,
  search,
  mode,
}: {
  pdf: boolean;
  noPdf: boolean;
  search: boolean;
  mode: Usage['mode'];
}) {
  const t = useTranslations('assistant');
  const manual = useAuiState((s) => /^\s*\/pdf(?:\s|$)/i.test(s.composer.text));
  return (
    <Text
      fontSize="xs"
      color={pdf || manual ? 'blue.fg' : 'fg.muted'}
      aria-live="polite"
      textAlign="center"
      px="2"
    >
      {noPdf
        ? t('noPdfHint')
        : pdf || manual
          ? t('pdf.disclosure')
          : search
            ? t(mode === 'gateway' ? 'planGateway' : 'planLocal')
            : t(mode)}
    </Text>
  );
}

function Bubble() {
  const t = useTranslations('assistant');
  const role = useAuiState((s) => s.message.role);
  const content = useAuiState((s) => s.message.content);
  const status = useAuiState((s) => s.message.metadata.custom.status);
  const id = useAuiState((s) => s.message.id);
  const latest = useAuiState((s) => s.message.isLast);
  const scope = useAuiState((s) => s.message.metadata.custom.searchScope);
  const evidence = useAuiState(
    (s) => s.message.metadata.custom.evidence === true,
  );
  const phases = useAuiState((s) => s.message.metadata.custom.phases);
  const steps = useAuiState((s) => s.message.metadata.custom.steps);
  const analytics = useAuiState(
    (s) => s.message.metadata.custom.analytics === true,
  );
  const pdf = useAuiState((s) => s.message.metadata.custom.pdf === true);
  const own = role === 'user';
  const raw = content
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('');
  const { noPdf, text } = own ? readPrompt(raw) : { noPdf: false, text: raw };
  const isSearch = own && text.startsWith('/search ');
  const pdfRequest = own && /^\/pdf\s/i.test(text);
  const livePhases = Array.isArray(phases) ? phases.filter(isPhase) : [];
  const liveSteps = Array.isArray(steps) ? (steps as AssistantStep[]) : [];
  const showThinking =
    !own &&
    !evidence &&
    (status === 'streaming' || liveSteps.length > 0 || livePhases.length > 0);
  const scopeLabel = !own
    ? pdf
      ? t('pdf.heading')
      : analytics || scope === 'analytics'
        ? t('analysis.heading')
        : scope === 'list'
          ? t('list.heading')
          : scope === 'ranked'
            ? t('rankedSearch')
            : undefined
    : undefined;
  const isPlainComplete =
    !own && !scope && status === 'complete' && Boolean(text);
  return (
    <Stack
      minW="0"
      alignSelf={own ? 'end' : 'stretch'}
      maxW={own ? '85%' : 'full'}
      bg={own ? 'bg.muted' : undefined}
      px={own ? '4' : 0}
      py={own ? '2.5' : 0}
      gap="2"
    >
      {noPdf && (
        <Text fontSize="xs" color="fg.muted">
          {t('noPdf')}
        </Text>
      )}
      {pdfRequest && (
        <Text fontSize="xs" color="fg.muted">
          {t('pdf.heading')}
        </Text>
      )}
      {isSearch && (
        <Text fontSize="xs" color="fg.muted">
          {t('search')}
        </Text>
      )}
      {showThinking && (
        <AssistantThinking
          steps={liveSteps}
          legacyPhases={livePhases}
          running={status === 'streaming'}
        />
      )}
      {scopeLabel ? (
        <Text fontWeight="medium" color="fg">
          {scopeLabel}
        </Text>
      ) : isPlainComplete ? (
        <Stack gap="1" minW="0">
          <AssistantMarkdown text={text} />
          <Flex align="center" justify="start" pt="0.5">
            <CopyButton text={text} />
          </Flex>
        </Stack>
      ) : (!evidence && text) || own ? (
        <Text whiteSpace="pre-wrap" overflowWrap="anywhere" lineHeight="tall">
          {pdfRequest
            ? text.replace(/^\/pdf\s+(?:[a-f0-9-]{36}\s+)?/i, '')
            : isSearch
              ? text.slice(8)
              : typeof scope === 'string'
                ? t('searchTerm', { term: text })
                : text}
        </Text>
      ) : null}
      {typeof scope === 'string' && !own && (
        <AssistantSources id={id} latest={latest} evidence={evidence} />
      )}
      {status === 'failed' || status === 'cancelled' ? (
        <Text role="status" fontSize="sm" color="fg.muted">
          {t(status)}
        </Text>
      ) : status === 'streaming' && text ? (
        <Text role="status" fontSize="xs" color="fg.muted">
          {t('streaming')}
        </Text>
      ) : null}
    </Stack>
  );
}

type TraceSnapshot = {
  phases?: Phase[];
  steps?: AssistantStep[];
};

type DisplayMessage = Message & TraceSnapshot;

function convertMessage(message: DisplayMessage): ThreadMessageLike {
  return {
    id: message.id,
    role: message.role,
    content: [{ type: 'text', text: message.content }],
    metadata: {
      custom: {
        status: message.status,
        searchScope: message.searchScope,
        evidence: message.evidence,
        analytics: message.analytics,
        pdf: message.pdf,
        phases: message.phases,
        steps: message.steps,
      },
    },
  };
}

export function AssistantThread({
  account,
  conversation,
  usage,
  access,
}: {
  account: string;
  conversation: Conversation;
  usage: Usage;
  access: { checking: boolean; onCheck: () => void };
}) {
  const t = useTranslations('assistant');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const id = conversation.id;
  const key = ['assistant', account, 'messages', id];
  const controller = useRef<AbortController | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [pending, setPending] = useState<DisplayMessage[]>([]);
  const [recentTraces, setRecentTraces] = useState<
    Record<string, TraceSnapshot>
  >({});
  const [error, setError] = useState<
    | 'failure'
    | 'timeout'
    | 'quotaChat'
    | 'busyChat'
    | 'unavailableChat'
    | 'forbiddenChat'
    | 'rateLimited'
  >();
  const [search, setSearch] = useState(false);
  const [noPdf, setNoPdf] = useState(false);
  const [selection, setSelection] = useState<{
    account: string;
    messageId: string;
    choices: PdfChoice[];
  }>();
  const running = pending.length > 0;
  const { data, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => assistantClient.messages(id, signal),
    gcTime: 0,
    enabled: !running,
    staleTime: Infinity,
    refetchInterval: (query) =>
      query.state.data?.at(-1)?.status === 'streaming' ? 2000 : false,
  });
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const last = data?.at(-1);
  const blocked =
    conversation.archived || !usage.enabled || last?.status === 'streaming';
  // A PDF answer can cite several passages from the same paper. Keep the
  // selection anchored to the preceding search, never to passage positions.
  const latestEvidence = data?.findLast(
    (m) =>
      m.role === 'assistant' && m.status === 'complete' && m.evidence && !m.pdf,
  );
  const sourceId =
    !blocked &&
    usage.mode === 'gateway' &&
    usage.pdfWorks > 0 &&
    !latestEvidence?.analytics
      ? latestEvidence?.id
      : undefined;
  // Observe the source card's query without starting a second fetch. The
  // composer and workspace must not act on cached results during a recheck.
  const selected =
    selection?.account === account && selection.messageId === sourceId
      ? selection.choices
      : [];
  const sourceQuery = useSourceQuery(
    account,
    selected.length ? sourceId! : '',
    true,
    false,
  );
  const suspended =
    selected.length > 0 &&
    !sourceAccessLost(sourceQuery.error) &&
    (sourceQuery.fetchStatus !== 'idle' || sourceQuery.isError);
  // Keep the transfer mounted through a transient recheck so a pending
  // request and its retry ID survive. Hide its contents until verified.
  const choices = suspended
    ? selected
    : validPdfChoices(
        sourceQuery.isError ? undefined : sourceQuery.data,
        selected,
      );
  if (selection && !suspended && choices.length !== selection.choices.length) {
    // Forget revoked choices permanently, even if access is restored later.
    setSelection(choices.length ? { ...selection, choices } : undefined);
  }
  const limit = Math.max(usage.pdfWorks, usage.reviewWorks ?? 0);
  const overLimit = choices.length > usage.pdfWorks;
  const remove = (index: number) =>
    setSelection(
      (current) =>
        current && {
          ...current,
          choices: current.choices.filter((choice) => choice.index !== index),
        },
    );
  const prefix =
    choices.length && sourceId
      ? '/pdf ' +
        sourceId +
        ' ' +
        choices.map((c) => '[' + c.index + ']').join(' ') +
        ' '
      : '';
  // A refetch can start before React delivers the observer update. Recheck
  // at submit time for both the composer and the workspace dialog.
  function selectionCurrent() {
    if (!sourceId || !prefix || suspended) return false;
    const live = queryClient.getQueryState(
      sourceQueryKey(account, sourceId, true),
    );
    return (
      live?.fetchStatus === 'idle' &&
      live.status === 'success' &&
      live.data === sourceQuery.data
    );
  }
  async function send(turn: Turn, label?: string) {
    if (controller.current || blocked || overLimit || suspended || !data)
      return;
    if (prefix && !selectionCurrent()) return;
    const current = new AbortController();
    controller.current = current;
    setError(undefined);
    // Keep the visible selection for follow-ups only while its originating
    // search is current. A retry or manual command may target other sources.
    if (!('content' in turn) || !prefix || !turn.content.startsWith(prefix))
      setSelection(undefined);
    const now = new Date().toISOString();
    const incoming: DisplayMessage = {
      id: 'answer',
      role: 'assistant',
      status: 'streaming',
      content: '',
      createdAt: now,
      replyToId: null,
    };
    const outgoing: Message[] =
      'content' in turn
        ? [
            {
              id: 'question',
              role: 'user',
              status: 'complete',
              content: label ?? turn.content,
              createdAt: now,
              replyToId: null,
            },
          ]
        : [];
    const liveTrace: TraceSnapshot = { phases: [], steps: [] };
    setPending([...outgoing, incoming]);
    try {
      await sendTurn(
        id,
        turn,
        current.signal,
        (text) => {
          if (controller.current !== current) return;
          setPending((rows) =>
            rows.map((row) =>
              row.id === 'answer'
                ? { ...row, content: row.content + text }
                : row,
            ),
          );
        },
        (phase) => {
          if (controller.current !== current) return;
          liveTrace.phases = recordPhase(liveTrace.phases, phase);
          setPending((rows) =>
            rows.map((row) =>
              row.id === 'answer'
                ? { ...row, phases: recordPhase(row.phases, phase) }
                : row,
            ),
          );
        },
        locale,
        (step) => {
          if (controller.current !== current) return;
          liveTrace.steps = upsertStep(liveTrace.steps ?? [], step);
          setPending((rows) =>
            rows.map((row) =>
              row.id === 'answer'
                ? { ...row, steps: upsertStep(row.steps ?? [], step) }
                : row,
            ),
          );
        },
      );
    } catch (reason) {
      if (!current.signal.aborted) {
        const code = reason instanceof Error ? reason.message : '';
        if (code === 'assistant_forbidden') setError('forbiddenChat');
        else if (code === 'assistant_rate_limited') setError('rateLimited');
        else if (code === 'assistant_timeout') setError('timeout');
        else if (code === 'assistant_quota') setError('quotaChat');
        else if (code === 'assistant_busy') setError('busyChat');
        else if (code === 'assistant_unavailable') setError('unavailableChat');
        else setError('failure');
      }
    } finally {
      if (controller.current === current) {
        // The server owns both the final text and the retry target, even after Stop.
        const result = await refetch();
        if (controller.current === current) {
          const settled = result.data?.at(-1);
          if (
            settled?.role === 'assistant' &&
            !settled.evidence &&
            (liveTrace.steps?.length || liveTrace.phases?.length)
          ) {
            setRecentTraces((prev) => ({
              ...prev,
              [settled.id]: {
                phases: liveTrace.phases,
                steps: liveTrace.steps,
              },
            }));
          }
          controller.current = null;
          setPending([]);
          if (result.isError) setError('failure');
          void queryClient.invalidateQueries({
            queryKey: ['assistant', account, 'sidebar'],
          });
        }
      }
    }
  }
  const hydrated: DisplayMessage[] = (data ?? []).map((msg) => {
    const trace = !msg.evidence ? recentTraces[msg.id] : undefined;
    return trace ? { ...msg, ...trace } : msg;
  });
  const runtime = useExternalStoreRuntime({
    messages: running ? [...hydrated, ...pending] : hydrated,
    convertMessage,
    isRunning: running,
    onNew: async (message) => {
      const content = message.content
        .find((part) => part.type === 'text')
        ?.text.trim();
      if (content)
        await send({
          content: prefix
            ? prefix + content
            : composePrompt(content, { search, noPdf }),
        });
    },
    onCancel: async () => {
      controller.current?.abort();
    },
  });
  if (!data)
    return isError ? (
      <ErrorState title={t('loadError')} onRetry={() => void refetch()} />
    ) : (
      <AssistantSkeleton />
    );
  // A retry repeats the stored question. Ask it again if PDFs were turned off
  // after it failed.
  const retryTurn = ({ id: retryOf, replyToId }: Message): Turn => {
    const question = data.find((row) => row.id === replyToId)?.content;
    return noPdf && question && !readPrompt(question).noPdf
      ? { content: composePrompt(question, { search: false, noPdf }) }
      : { retryOf };
  };
  const idle = !running && !blocked && !overLimit && !suspended;
  const retry =
    idle && (last?.status === 'cancelled' || last?.status === 'failed');
  // The server retries only failed replies, so a completed one is asked anew.
  // A question about selected PDFs needs its selection, so it is left out.
  const answered =
    idle && last?.status === 'complete' && !last.pdf
      ? data.find((row) => row.id === last.replyToId)?.content
      : undefined;
  const basket = suspended ? (
    <Button
      type="button"
      size="xs"
      variant="outline"
      alignSelf="start"
      onClick={() => setSelection(undefined)}
      disabled={sourceQuery.isFetching}
    >
      {t('pdf.clear')}
    </Button>
  ) : (
    <SelectedPapers
      choices={choices}
      limit={limit}
      chatLimit={usage.pdfWorks}
      disabled={running}
      onRemove={remove}
      onClear={() => setSelection(undefined)}
    />
  );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root asChild>
        <Flex direction="column" flex="1" minH="0">
          <ThreadPrimitive.Viewport asChild>
            <Flex
              ref={viewportRef}
              flex="1"
              minH="0"
              direction="column"
              overflowY="auto"
              px={{ base: 4, md: 8 }}
              onScroll={(event) => {
                const el = event.currentTarget;
                const distance =
                  el.scrollHeight - el.scrollTop - el.clientHeight;
                setShowScrollBottom(distance > 160);
              }}
            >
              {!data.length && !running && (
                <Stack
                  maxW="640px"
                  w="full"
                  gap="6"
                  m="auto"
                  py="8"
                  align="center"
                  textAlign="center"
                >
                  <Stack gap="3" align="center">
                    <Box p="3" color="blue.fg" bg="blue.subtle">
                      <Sparkles aria-hidden size={24} />
                    </Box>
                    <Heading size="xl">{t('welcome')}</Heading>
                    {usage.enabled && (
                      <Text color="fg.muted" maxW="480px">
                        {t('ui.welcomeHint')}
                      </Text>
                    )}
                  </Stack>
                  {usage.enabled && !blocked && (
                    <SimpleGrid
                      columns={{ base: 1, sm: 2 }}
                      gap="2.5"
                      w="full"
                      textAlign="start"
                    >
                      {(
                        [
                          'discover',
                          'analytics',
                          'compound',
                          'methodology',
                        ] as const
                      ).map((key) => (
                        <Button
                          key={key}
                          type="button"
                          variant="outline"
                          bg="bg.panel"
                          borderColor="border.subtle"
                          _hover={{
                            bg: 'bg.subtle',
                            borderColor: 'border.emphasized',
                          }}
                          h="auto"
                          p="3"
                          justifyContent="start"
                          alignItems="start"
                          whiteSpace="normal"
                          textAlign="start"
                          onClick={() =>
                            void send({
                              content: composePrompt(
                                t(`ui.starters.${key}.prompt`),
                                { search: false, noPdf },
                              ),
                            })
                          }
                        >
                          <Stack gap="1" minW="0">
                            <Text
                              fontSize="sm"
                              fontWeight="semibold"
                              color="fg"
                            >
                              {t(`ui.starters.${key}.title`)}
                            </Text>
                            <Text
                              fontSize="xs"
                              fontWeight="normal"
                              color="fg.muted"
                              lineClamp={2}
                            >
                              {t(`ui.starters.${key}.prompt`)}
                            </Text>
                          </Stack>
                        </Button>
                      ))}
                    </SimpleGrid>
                  )}
                </Stack>
              )}
              <Stack gap="6" maxW="720px" w="full" mx="auto" py="5">
                <PdfSelection.Provider
                  value={
                    // No paper can be selected while PDFs are turned off.
                    sourceId && !running && !suspended && !noPdf
                      ? {
                          messageId: sourceId,
                          limit,
                          chatLimit: usage.pdfWorks,
                          choices,
                          toggle: (choice) => {
                            setSearch(false);
                            if (choices.some((c) => c.index === choice.index))
                              remove(choice.index);
                            else if (choices.length < limit)
                              setSelection({
                                account,
                                messageId: sourceId,
                                choices: [...choices, choice],
                              });
                          },
                        }
                      : null
                  }
                >
                  <ListContinuation.Provider
                    value={
                      last?.searchScope === 'list' &&
                      last.status === 'complete' &&
                      !running &&
                      !blocked &&
                      !isError &&
                      !suspended &&
                      !prefix
                        ? {
                            messageId: last.id,
                            send: (label) =>
                              void send(
                                { content: `/more ${last.id} ${label}` },
                                label,
                              ),
                          }
                        : null
                    }
                  >
                    <AskAgain.Provider
                      value={
                        last && answered
                          ? {
                              messageId: last.id,
                              ask: () =>
                                void send({
                                  content: composePrompt(answered, {
                                    search: false,
                                    noPdf,
                                  }),
                                }),
                            }
                          : null
                      }
                    >
                      <ThreadPrimitive.Messages
                        components={{ Message: Bubble }}
                      />
                    </AskAgain.Provider>
                  </ListContinuation.Provider>
                </PdfSelection.Provider>
                {retry && (
                  <Button
                    alignSelf="start"
                    variant="outline"
                    size="sm"
                    onClick={() => void send(retryTurn(last))}
                  >
                    <RotateCcw />
                    {t('retry')}
                  </Button>
                )}
              </Stack>
            </Flex>
          </ThreadPrimitive.Viewport>
          <Stack
            w="full"
            maxW="776px"
            mx="auto"
            px={{ base: 3, md: 7 }}
            pb={{ base: 12, lg: 4 }}
            pt="2"
            gap="2"
            position="relative"
          >
            {showScrollBottom && (
              <IconButton
                type="button"
                size="xs"
                variant="outline"
                bg="bg.panel"
                shadow="overlayPanel"
                aria-label={t('ui.scrollBottom')}
                title={t('ui.scrollBottom')}
                alignSelf="center"
                position="absolute"
                top="-9"
                left="50%"
                transform="translateX(-50%)"
                onClick={() => {
                  viewportRef.current?.scrollTo({
                    top: viewportRef.current.scrollHeight,
                    behavior: 'smooth',
                  });
                }}
              >
                <ArrowDown size={14} aria-hidden />
              </IconButton>
            )}
            {isError ? (
              <ErrorState
                title={t('loadError')}
                onRetry={() => void refetch()}
              />
            ) : error && !usage.blockedReason ? (
              <Text color="fg.error" role="alert">
                {t(error)}
              </Text>
            ) : null}
            {usage.blockedReason && !running && !conversation.archived ? (
              <AssistantAccess
                reason={usage.blockedReason}
                checking={access.checking}
                onCheck={() => {
                  setError(undefined);
                  access.onCheck();
                }}
              />
            ) : blocked && !running ? (
              <Text color="fg.muted" textAlign="center">
                {t(
                  conversation.archived
                    ? 'readOnly'
                    : !usage.enabled
                      ? 'disabled'
                      : 'streaming',
                )}
              </Text>
            ) : overLimit && sourceId && !running ? (
              <Stack
                borderWidth="1px"
                borderColor="border.emphasized"
                gap="3"
                p="3"
              >
                {basket}
                {choices.length <= limit && (
                  <WorkspaceTransfer
                    key={prefix}
                    account={account}
                    messageId={sourceId}
                    choices={choices}
                    suspended={suspended}
                    selectionCurrent={selectionCurrent}
                    title={conversation.title}
                  />
                )}
              </Stack>
            ) : (
              <ComposerPrimitive.Root asChild>
                <Stack gap="1.5">
                  <Box
                    as="form"
                    bg="bg.panel"
                    borderWidth="1px"
                    borderColor="border.emphasized"
                    p="3"
                    _focusWithin={{ borderColor: 'blue.focusRing' }}
                  >
                    {prefix && <Box mb="2">{basket}</Box>}
                    <ComposerPrimitive.Input
                      submitMode={suspended ? 'none' : 'enter'}
                      aria-label={t('prompt')}
                      placeholder={
                        prefix
                          ? t(
                              last?.pdf
                                ? 'pdf.followUp'
                                : choices.length > 1
                                  ? 'pdf.comparePrompt'
                                  : 'pdf.prompt',
                            )
                          : search
                            ? t('searchExample')
                            : last
                              ? t('prompt')
                              : t('analysis.example')
                      }
                      minRows={2}
                      maxRows={6}
                      maxLength={
                        8000 -
                        (prefix.length || promptPrefixLength({ search, noPdf }))
                      }
                      style={{
                        width: '100%',
                        resize: 'none',
                        outline: 'none',
                        background: 'transparent',
                      }}
                    />
                    <Flex justify="space-between" gap="2" align="center" pt="2">
                      {prefix ? (
                        <Box />
                      ) : (
                        <Flex gap="2" wrap="wrap">
                          <Button
                            type="button"
                            size="xs"
                            variant={search ? 'solid' : 'outline'}
                            colorPalette={search ? 'blue' : 'gray'}
                            aria-pressed={search}
                            title={t('forceSearch')}
                            disabled={running}
                            onClick={() => setSearch(!search)}
                          >
                            <Search size={13} aria-hidden />
                            {t('search')}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant={noPdf ? 'solid' : 'outline'}
                            colorPalette={noPdf ? 'blue' : 'gray'}
                            aria-pressed={noPdf}
                            title={t('noPdfHint')}
                            disabled={running}
                            onClick={() => setNoPdf(!noPdf)}
                          >
                            <FileX2 size={13} aria-hidden />
                            {t('noPdf')}
                          </Button>
                        </Flex>
                      )}
                      {running ? (
                        <ComposerPrimitive.Cancel asChild>
                          <IconButton aria-label={t('stop')} size="sm">
                            <Square />
                          </IconButton>
                        </ComposerPrimitive.Cancel>
                      ) : (
                        <ComposerPrimitive.Send asChild>
                          <IconButton
                            aria-label={t('send')}
                            disabled={overLimit || suspended}
                            colorPalette="blue"
                            size="sm"
                          >
                            <ArrowUp />
                          </IconButton>
                        </ComposerPrimitive.Send>
                      )}
                    </Flex>
                  </Box>
                  <ComposerNotice
                    pdf={!!prefix}
                    noPdf={noPdf && !prefix}
                    search={search}
                    mode={usage.mode}
                  />
                </Stack>
              </ComposerPrimitive.Root>
            )}
          </Stack>
        </Flex>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}
