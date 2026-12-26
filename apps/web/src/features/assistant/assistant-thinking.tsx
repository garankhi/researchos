'use client';

import {
  Badge,
  Box,
  Button,
  Flex,
  IconButton,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  AlertCircle,
  BarChart3,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  FileText,
  List,
  Minus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import type { AssistantStepDto } from '@/lib/api/models';
import type { AssistantStep, Phase, StepKind } from './assistant-client';

const maxSteps = 12;

export function upsertStep(
  steps: AssistantStep[],
  incoming: AssistantStep,
): AssistantStep[] {
  const index = steps.findIndex((item) => item.id === incoming.id);
  if (index >= 0) {
    const next = [...steps];
    next[index] = incoming;
    return next;
  }
  return [...steps.slice(-(maxSteps - 1)), incoming];
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function stepKindKey(step: AssistantStepDto): string {
  if (step.kind === 'reading' && step.detail?.scope === 'metadata') {
    return 'steps.kinds.readingMetadata';
  }
  return 'steps.kinds.' + step.kind;
}

function KindIcon({ kind }: { kind: StepKind }) {
  const props = { size: 13, 'aria-hidden': true as const };
  switch (kind) {
    case 'thinking':
      return <Brain {...props} />;
    case 'searching':
      return <Search {...props} />;
    case 'discovering':
      return <Compass {...props} />;
    case 'listing':
      return <List {...props} />;
    case 'analyzing':
      return <BarChart3 {...props} />;
    case 'reading':
      return <FileText {...props} />;
    case 'synthesizing':
      return <Sparkles {...props} />;
    case 'verifying':
      return <ShieldCheck {...props} />;
    case 'repairing':
      return <RefreshCw {...props} />;
  }
}

function StatusGlyph({ status }: { status: AssistantStepDto['status'] }) {
  if (status === 'running') {
    return (
      <Spinner
        size="xs"
        color="blue.fg"
        aria-hidden
        flexShrink="0"
        _motionReduce={{ animation: 'none' }}
      />
    );
  }
  if (status === 'error') {
    return (
      <Box color="fg.error" flexShrink="0" display="flex">
        <AlertCircle size={13} aria-hidden />
      </Box>
    );
  }
  if (status === 'skipped') {
    return (
      <Box color="fg.muted" flexShrink="0" display="flex">
        <Minus size={13} aria-hidden />
      </Box>
    );
  }
  return (
    <Box color="teal.fg" flexShrink="0" display="flex">
      <Check size={13} aria-hidden />
    </Box>
  );
}

export function CopyButton({ text }: { text: string }) {
  const t = useTranslations('assistant.ui');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <IconButton
      type="button"
      size="xs"
      variant="ghost"
      color={copied ? 'teal.fg' : 'fg.muted'}
      aria-label={copied ? t('copied') : t('copy')}
      title={copied ? t('copied') : t('copy')}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => {},
        );
      }}
    >
      {copied ? (
        <Check size={14} aria-hidden />
      ) : (
        <Copy size={14} aria-hidden />
      )}
    </IconButton>
  );
}

export function AssistantThinking({
  steps,
  legacyPhases,
  discoverySteps,
  running = false,
  defaultOpen,
  summaryLabel,
}: {
  steps?: AssistantStepDto[];
  legacyPhases?: Phase[];
  discoverySteps?: string[];
  running?: boolean;
  defaultOpen?: boolean;
  summaryLabel?: string;
}) {
  const t = useTranslations('assistant');
  const [open, setOpen] = useState(defaultOpen ?? running);
  const [userToggled, setUserToggled] = useState(false);
  const [prevRunning, setPrevRunning] = useState(running);
  const [elapsedMs, setElapsedMs] = useState(0);

  if (running !== prevRunning) {
    setPrevRunning(running);
    if (prevRunning && !running && !userToggled && defaultOpen === undefined) {
      setOpen(false);
    }
  }

  useEffect(() => {
    if (!running) return;
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 200);
    return () => clearInterval(timer);
  }, [running]);

  const structured = steps ?? [];
  const phases = structured.length ? [] : (legacyPhases ?? []);
  const notes = discoverySteps ?? [];
  const hasContent =
    running || structured.length > 0 || phases.length > 0 || notes.length > 0;
  if (!hasContent) return null;

  const totalCount =
    structured.length > 0
      ? structured.length
      : phases.length > 0
        ? phases.length
        : notes.length;

  const totalDurationMs = structured.reduce(
    (sum, item) => sum + (item.durationMs ?? 0),
    0,
  );
  const hasDuration = structured.some((item) => item.durationMs !== undefined);
  const durationLabel = running
    ? elapsedMs > 0
      ? formatDuration(elapsedMs)
      : undefined
    : hasDuration
      ? formatDuration(totalDurationMs)
      : undefined;

  const activeStep = structured.at(-1);
  const activePhase = phases.at(-1);
  const headerLabel = running
    ? activeStep
      ? t(stepKindKey(activeStep))
      : activePhase
        ? t(activePhase)
        : t('preparing')
    : (summaryLabel ??
      (durationLabel
        ? t('steps.summaryWithTime', {
            count: totalCount,
            duration: durationLabel,
          })
        : t('steps.summary', { count: totalCount })));

  return (
    <Box
      minW="0"
      w="full"
      borderWidth="1px"
      borderColor="border.subtle"
      bg="bg.subtle"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        w="full"
        justifyContent="space-between"
        px="3"
        py="2"
        h="auto"
        minH="9"
        fontWeight="medium"
        fontSize="xs"
        color={running ? 'blue.fg' : 'fg.muted'}
        _hover={{ bg: 'bg.muted', color: 'fg' }}
        aria-expanded={open}
        onClick={() => {
          setUserToggled(true);
          setOpen((current) => !current);
        }}
      >
        <Flex
          align="center"
          gap="2"
          minW="0"
          flex="1"
          textAlign="start"
          role={running ? 'status' : undefined}
          aria-live={running ? 'polite' : undefined}
        >
          {running ? (
            <Spinner
              size="xs"
              aria-hidden
              flexShrink="0"
              _motionReduce={{ animation: 'none' }}
            />
          ) : (
            <Box flexShrink="0" display="flex" color="fg.muted">
              <CheckCircle2 size={14} aria-hidden />
            </Box>
          )}
          <Text truncate>{headerLabel}</Text>
          {running && durationLabel && (
            <Text
              fontVariantNumeric="tabular-nums"
              color="fg.muted"
              flexShrink="0"
            >
              {durationLabel}
            </Text>
          )}
        </Flex>
        <Box flexShrink="0" display="flex" ms="2">
          {open ? (
            <ChevronDown size={14} aria-hidden />
          ) : (
            <ChevronRight size={14} aria-hidden />
          )}
        </Box>
      </Button>

      {open && (
        <Stack
          gap="2.5"
          px="3"
          pb="3"
          pt="2"
          borderTopWidth="1px"
          borderColor="border.subtle"
          fontSize="xs"
        >
          {structured.length > 0 && (
            <Stack
              as="ol"
              listStyle="none"
              m="0"
              ps="3"
              gap="2.5"
              borderInlineStartWidth="2px"
              borderColor="border.subtle"
            >
              {structured.map((step) => {
                const detail = step.detail;
                const chips: string[] = [];
                if (detail?.metric) {
                  chips.push(
                    detail.groupBy && detail.groupBy !== 'none'
                      ? `${detail.metric} · ${detail.groupBy}`
                      : detail.metric,
                  );
                }
                return (
                  <Stack as="li" key={step.id} gap="1" minW="0">
                    <Flex
                      align="center"
                      justify="space-between"
                      gap="2"
                      minW="0"
                    >
                      <Flex align="center" gap="1.5" minW="0" color="fg">
                        <StatusGlyph status={step.status} />
                        <Box color="fg.muted" flexShrink="0" display="flex">
                          <KindIcon kind={step.kind} />
                        </Box>
                        <Text fontWeight="medium" truncate>
                          {t(stepKindKey(step))}
                        </Text>
                        {detail?.semantic && (
                          <Badge size="xs" colorPalette="teal" flexShrink="0">
                            {t('steps.semantic')}
                          </Badge>
                        )}
                      </Flex>
                      {step.durationMs !== undefined && (
                        <Text
                          color="fg.muted"
                          fontVariantNumeric="tabular-nums"
                          flexShrink="0"
                        >
                          {formatDuration(step.durationMs)}
                        </Text>
                      )}
                    </Flex>

                    {detail && (
                      <Stack gap="1" ps="5" color="fg.muted">
                        {chips.length > 0 && (
                          <Flex gap="1" wrap="wrap">
                            {chips.map((chip, idx) => (
                              <Badge
                                key={idx}
                                size="xs"
                                variant="subtle"
                                whiteSpace="normal"
                              >
                                {chip}
                              </Badge>
                            ))}
                          </Flex>
                        )}
                        {(detail.resultCount !== undefined ||
                          detail.verifiedClaims !== undefined ||
                          detail.rejectedClaims !== undefined) && (
                          <Flex gap="2" wrap="wrap">
                            {detail.resultCount !== undefined && (
                              <Text>
                                {t('steps.results', {
                                  count: detail.resultCount,
                                })}
                              </Text>
                            )}
                            {detail.verifiedClaims !== undefined && (
                              <Text color="teal.fg">
                                {t('steps.verified', {
                                  count: detail.verifiedClaims,
                                })}
                              </Text>
                            )}
                            {detail.rejectedClaims ? (
                              <Text color="fg.error">
                                {t('steps.rejected', {
                                  count: detail.rejectedClaims,
                                })}
                              </Text>
                            ) : null}
                          </Flex>
                        )}
                      </Stack>
                    )}
                  </Stack>
                );
              })}
            </Stack>
          )}

          {phases.length > 0 && (
            <Stack
              as="ol"
              listStyle="none"
              m="0"
              ps="3"
              gap="1.5"
              borderInlineStartWidth="2px"
              borderColor="border.subtle"
            >
              {phases.map((phase, idx) => (
                <Flex
                  as="li"
                  key={`${phase}-${idx}`}
                  align="center"
                  gap="2"
                  color={
                    running && idx === phases.length - 1
                      ? 'blue.fg'
                      : 'fg.muted'
                  }
                >
                  <StatusGlyph
                    status={
                      running && idx === phases.length - 1 ? 'running' : 'done'
                    }
                  />
                  <Text>{t(phase)}</Text>
                </Flex>
              ))}
            </Stack>
          )}

          {notes.length > 0 && (
            <Stack
              as="ol"
              ps="5"
              m="0"
              gap="1"
              listStyleType="decimal"
              color="fg.muted"
              overflowWrap="anywhere"
            >
              {notes.map((line, i) => (
                <Text key={i} as="li">
                  {line}
                </Text>
              ))}
            </Stack>
          )}
        </Stack>
      )}
    </Box>
  );
}
