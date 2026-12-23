'use client';

import {
  Button,
  Checkbox,
  Flex,
  Heading,
  Progress,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookOpen, RefreshCw, Square } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import {
  FormCheckbox,
  FormSubmitButton,
  FormTextarea,
} from '@/components/ui/form';
import {
  researchWorkspaceControllerCreateRun,
  researchWorkspaceControllerAdvance,
  researchWorkspaceControllerCancel,
} from '@/lib/api';
import type { ResearchRunDto, ResearchWorkspaceDto } from '@/lib/api/models';
import { isLocale, routing } from '@/i18n/routing';
import { libraryKey } from './workspace-library';
import { ResearchReport } from './research-report';
import { usageKey } from './assistant-access';

export function ReviewProgress({ run }: { run: ResearchRunDto }) {
  const t = useTranslations('assistant.workspace');
  const state = [
    'pending',
    'running',
    'failed',
    'complete',
    'cancelled',
    'unavailable',
  ].includes(run.status)
    ? run.status
    : 'failed';
  const warning = run.warning;
  const label = t('progress', { count: run.processed, total: run.total });
  return (
    <Stack gap="2" role="status">
      <Text fontSize="sm" fontWeight="medium">
        {t('state.' + state)} · {label}
      </Text>
      {(state === 'pending' || state === 'running') && (
        <Progress.Root
          value={run.processed}
          max={run.total}
          colorPalette="blue"
          size="xs"
        >
          <Progress.Track>
            <Progress.Range />
          </Progress.Track>
          <Progress.Label>
            {run.processed === run.total ? t('synthesizing') : t('reading')}
          </Progress.Label>
        </Progress.Root>
      )}
      {warning && (
        <Text color="fg.muted">
          {t(
            'warning.' +
              ([
                'incomplete',
                'insufficient',
                'failed',
                'changed',
                'quota',
                'busy',
                'system_limit',
              ].includes(warning)
                ? warning
                : 'failed'),
          )}
        </Text>
      )}
    </Stack>
  );
}

type Request =
  { question: string; outputIds: string[] } | { resume: ResearchRunDto };

function useReview(
  account: string,
  workspaceId: string,
  refresh: () => Promise<void>,
) {
  const client = useQueryClient();
  const selectedLocale = useLocale();
  const locale = isLocale(selectedLocale)
    ? selectedLocale
    : routing.defaultLocale;
  const current = useRef<AbortController | null>(null);
  const [active, setActive] = useState<string>();
  useEffect(() => () => current.current?.abort(), []);
  const key = [...libraryKey(account), workspaceId];
  function update(run: ResearchRunDto) {
    client.setQueryData<ResearchWorkspaceDto>(key, (previous) =>
      previous
        ? {
            ...previous,
            runs: [run, ...previous.runs.filter((row) => row.id !== run.id)],
          }
        : undefined,
    );
  }
  const execute = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (request: Request) => {
      const controller = new AbortController();
      current.current = controller;
      const { signal } = controller;
      let run =
        'resume' in request
          ? request.resume
          : await researchWorkspaceControllerCreateRun(
              workspaceId,
              {
                ...request,
                locale,
                consent: true,
                requestId: crypto.randomUUID(),
              },
              undefined,
              signal,
            );
      signal.throwIfAborted();
      setActive(run.id);
      update(run);
      // Each completed stage advances the durable checkpoint. Stop on a lease
      // held by another tab or a stalled stage rather than looping indefinitely.
      for (;;) {
        const next = await researchWorkspaceControllerAdvance(
          workspaceId,
          run.id,
          undefined,
          signal,
        );
        signal.throwIfAborted();
        update(next);
        if (next.status !== 'pending' || next.processed <= run.processed) break;
        run = next;
      }
    },
    onSettled: async () => {
      current.current = null;
      setActive(undefined);
      await Promise.all([
        refresh(),
        client.invalidateQueries({ queryKey: usageKey(account) }),
      ]);
    },
  });
  const cancel = useMutation({
    mutationFn: async (runId: string) => {
      if (active === runId) current.current?.abort();
      return researchWorkspaceControllerCancel(workspaceId, runId);
    },
    onSuccess: update,
    onSettled: refresh,
  });
  return { execute, cancel, active };
}

export function ResearchReview({
  workspace,
  reviewSelection,
  blocked,
  account,
  refresh,
  question,
}: {
  workspace: ResearchWorkspaceDto;
  reviewSelection: boolean;
  blocked: boolean;
  account: string;
  refresh: () => Promise<void>;
  question: string;
}) {
  const t = useTranslations('assistant.workspace');
  const { minPapers, maxPapers, papers, runs } = workspace;
  const form = useForm({ defaultValues: { question, consent: false } });
  const [prompt, consent] = useWatch({
    control: form.control,
    name: ['question', 'consent'],
  });
  const eligible = papers.filter(
    (paper) => !paper.unavailable && paper.pdfAvailable,
  );
  // Initialize once. Refetches must never silently add a new source to a review.
  const [selection, setSelection] = useState<string[]>(() =>
    reviewSelection &&
    eligible.length === papers.length &&
    eligible.length <= maxPapers
      ? eligible.map((paper) => paper.id)
      : [],
  );
  const selected = selection.filter((id) =>
    eligible.some((paper) => paper.id === id),
  );
  const { execute, cancel, active } = useReview(account, workspace.id, refresh);
  const busy = execute.isPending || cancel.isPending;
  const [opened, setOpened] = useState<string>();
  const submit = (request: Request) => {
    if (blocked) return;
    cancel.reset();
    setOpened(undefined);
    form.setValue('consent', false);
    execute.mutate(request);
  };
  return (
    <Stack gap="6">
      <Heading as="h2" size="md">
        {t('review')}
      </Heading>
      {reviewSelection &&
        (eligible.length !== papers.length || eligible.length > maxPapers) && (
          <Text role="status" color="fg.muted">
            {t('selectionChanged')}
          </Text>
        )}
      {eligible.length < minPapers ? (
        <Text bg="bg.subtle" p="4">
          {t('tooFew', { min: minPapers })}
        </Text>
      ) : (
        <form
          onSubmit={form.handleSubmit(({ question, consent }) => {
            if (
              !consent ||
              !question.trim() ||
              selected.length < minPapers ||
              selected.length > maxPapers ||
              busy
            )
              return;
            submit({ question: question.trim(), outputIds: selected });
          })}
        >
          <Stack layerStyle="formFields" gap="4">
            <FormTextarea
              control={form.control}
              name="question"
              label={t('question')}
              maxLength={2000}
              variant="subtle"
              required
              rows={3}
              disabled={busy}
            />
            <Stack as="fieldset" gap="3" minW="0">
              <Text as="legend" fontWeight="medium">
                {t('select', {
                  count: selected.length,
                  min: minPapers,
                  max: maxPapers,
                })}
              </Text>
              {eligible.map((paper) => {
                const checked = selected.includes(paper.id);
                return (
                  <Checkbox.Root
                    key={paper.id}
                    colorPalette="blue"
                    disabled={
                      busy || (!checked && selected.length >= maxPapers)
                    }
                    checked={checked}
                    onCheckedChange={({ checked }) => {
                      form.setValue('consent', false);
                      setSelection(
                        checked === true
                          ? [...selected, paper.id]
                          : selected.filter((id) => id !== paper.id),
                      );
                    }}
                  >
                    <Checkbox.HiddenInput />
                    <Checkbox.Control />
                    <Checkbox.Label overflowWrap="anywhere">
                      {paper.title}
                    </Checkbox.Label>
                  </Checkbox.Root>
                );
              })}
            </Stack>
            <FormCheckbox
              control={form.control}
              name="consent"
              label={t('consent')}
              disabled={busy}
              required
            />
            <FormSubmitButton
              alignSelf="start"
              colorPalette="blue"
              mutation={execute}
              disabled={
                blocked ||
                busy ||
                !consent ||
                selected.length < minPapers ||
                !prompt.trim()
              }
              label={
                <>
                  <BookOpen aria-hidden />
                  {t('start')}
                </>
              }
            />
          </Stack>
        </form>
      )}
      {(cancel.isError ||
        (execute.isError && !cancel.isSuccess && !cancel.isPending)) && (
        <Text color="fg.error" role="alert">
          {t('runError')}
        </Text>
      )}
      {runs.length > 0 && <Heading size="md">{t('reports')}</Heading>}
      {runs.map((run) => {
        const paused =
          run.status === 'pending' ||
          (run.status === 'failed' && run.warning !== 'insufficient');
        const running = run.status === 'running';
        const completed = run.status === 'complete';
        const expanded = run.id === (opened ?? runs[0].id);
        return (
          <Stack key={run.id} as="article" gap="3" borderTopWidth="1px" pt="4">
            <Heading size="md" as="h3" overflowWrap="anywhere">
              {run.question || t('unavailable')}
            </Heading>
            <ReviewProgress run={run} />
            {(paused || running) && (
              <Stack align="start" gap="2">
                <Text fontSize="sm" color="fg.muted">
                  {t('resumeInfo')}
                </Text>
                <Flex gap="2" wrap="wrap">
                  {active !== run.id && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked || busy}
                      onClick={() => submit({ resume: run })}
                    >
                      <RefreshCw aria-hidden />
                      {t(run.status === 'failed' ? 'retry' : 'resume')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    colorPalette="red"
                    variant="ghost"
                    disabled={
                      cancel.isPending ||
                      (execute.isPending && active !== run.id)
                    }
                    onClick={() => cancel.mutate(run.id)}
                  >
                    <Square aria-hidden />
                    {t('cancel')}
                  </Button>
                </Flex>
              </Stack>
            )}
            {completed && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  alignSelf="start"
                  aria-expanded={expanded}
                  onClick={() => setOpened(expanded ? '' : run.id)}
                >
                  {t(expanded ? 'hide' : 'show')}
                </Button>
                {expanded && (
                  <ResearchReport
                    workspaceId={workspace.id}
                    run={run}
                    onStale={() => void refresh()}
                  />
                )}
              </>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}
